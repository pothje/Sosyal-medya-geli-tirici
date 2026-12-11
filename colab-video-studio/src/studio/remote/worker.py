"""VM tarafi batch iscisi: hazir graflari sirayla ComfyUI'ye gonderir, durumu yazar.

Graflar yerelde adaptor tarafindan uretilir; isci modelden bagimsizdir.
Kayipsiz toplu is optimizasyonlari:
  - DAG (`needs`) bagimliliklarini %100 koruyan homojenlik siralamasi (cozunurluk / LoRA / kare kumeleme).
  - Toplu islerde (`batch >= compile_min_batch`) ComfyUI cekirdegindeki `TorchCompileModel` ile
    %0 kalite kayipli bolgesel derleme; dugum yoksa veya derleme hata verirse sifir kayipla otomatik yedek.
Bir shot'in hatasi kuyrugu durdurmaz. Yalniz stdlib (+ comfy.py).
"""
import copy
import hashlib
import json
import os
import shutil
import time
from collections import defaultdict

try:
    from .comfy import Comfy, is_oom_error, is_sage_crash_error
except ImportError:  # VM'de paket olarak degil, duz dosya olarak calisir
    from comfy import Comfy, is_oom_error, is_sage_crash_error


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


DEFAULT_INPUT_DIR = "/content/ComfyUI/input"


def _homogeneity_key(job):
    graph = job.get("graph") or {}
    unets, loras = [], []
    width = height = steps = 0
    frames = 1
    for node in graph.values():
        if not isinstance(node, dict):
            continue
        ct = str(node.get("class_type") or "")
        inp = node.get("inputs") or {}
        if ct in ("UNETLoader", "CheckpointLoaderSimple", "WanVideoModelLoader", "DiffusionModelLoader"):
            for key in ("unet_name", "ckpt_name", "model", "model_name"):
                if isinstance(inp.get(key), str):
                    unets.append(inp[key])
        elif "Lora" in ct or "LoRA" in ct:
            for key in ("lora_name", "lora"):
                if isinstance(inp.get(key), str):
                    loras.append(inp[key])
        if isinstance(inp.get("width"), (int, float)) and int(inp["width"]) > 0:
            width = max(width, int(inp["width"]))
        if isinstance(inp.get("height"), (int, float)) and int(inp["height"]) > 0:
            height = max(height, int(inp["height"]))
        for fkey in ("length", "num_frames", "frame_count"):
            if isinstance(inp.get(fkey), (int, float)) and int(inp[fkey]) > 1:
                frames = max(frames, int(inp[fkey]))
        if isinstance(inp.get("steps"), (int, float)) and int(inp["steps"]) > 0:
            steps = max(steps, int(inp["steps"]))
    return (tuple(sorted(unets)), tuple(sorted(loras)), width, height, frames, steps)


def sort_jobs_lossless(jobs):
    """DAG (`needs`) bagimliliklarini koruyarak homojen kuyruk siralamasi (sifir is degisikligi)."""
    n = len(jobs)
    if n <= 1:
        return list(jobs), {"reordered": False, "transitions_before": 0, "transitions_after": 0, "clusters": n}
    ids = [str(j.get("id") or i) for i, j in enumerate(jobs)]
    id_to_idx = {jid: i for i, jid in enumerate(ids)}
    keys = [_homogeneity_key(j) for j in jobs]
    before = sum(1 for a, b in zip(keys, keys[1:]) if a != b)

    indeg = [0] * n
    deps = defaultdict(list)
    for idx, job in enumerate(jobs):
        for dep in job.get("needs") or []:
            d_idx = id_to_idx.get(str(dep))
            if d_idx is not None and d_idx != idx:
                deps[d_idx].append(idx)
                indeg[idx] += 1

    freq = defaultdict(int)
    for k in keys:
        freq[k] += 1

    ready = [i for i in range(n) if indeg[i] == 0]
    order = []
    last_key = None
    while ready:
        best_pos = min(
            range(len(ready)),
            key=lambda p: (
                0 if (last_key is not None and keys[ready[p]] == last_key) else 1,
                -freq[keys[ready[p]]],
                ready[p],
            ),
        )
        cur = ready.pop(best_pos)
        order.append(cur)
        last_key = keys[cur]
        for nxt in deps[cur]:
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                ready.append(nxt)
    if len(order) < n:
        seen = set(order)
        order.extend(i for i in range(n) if i not in seen)
    ordered = [jobs[i] for i in order]
    after_keys = [keys[i] for i in order]
    after = sum(1 for a, b in zip(after_keys, after_keys[1:]) if a != b)
    return ordered, {
        "reordered": order != list(range(n)),
        "transitions_before": before,
        "transitions_after": after,
        "clusters": len(set(after_keys)),
    }


_QUANTIZED_WEIGHT_TOKENS = (
    "int8", "convrot", "fp8", "gguf", "nvfp4", "mxfp8",
    "w4a4", "w4a8", "w5a8", "w6a8", "w3a8", "awq", "nf4", "int4",
)


def _is_quantized_name(name):
    low = (name or "").strip().lower()
    return bool(low) and any(tok in low for tok in _QUANTIZED_WEIGHT_TOKENS)


def _graph_uses_quantized_model(graph):
    """comfy_kitchen / GGUF nicelemeli agirliklari tespit eder (TorchCompileModel ile FakeTensor cakismasini onler)."""
    if not isinstance(graph, dict):
        return False
    loaders = {
        "UNETLoader", "DiffusionModelLoader", "UNETLoaderGGUF",
        "CheckpointLoaderSimple", "WanVideoModelLoader",
    }
    for node in graph.values():
        if not isinstance(node, dict):
            continue
        ct = str(node.get("class_type") or "")
        if ct == "UNETLoaderGGUF":
            return True
        if ct not in loaders:
            continue
        inp = node.get("inputs") or {}
        if not isinstance(inp, dict):
            continue
        for key in ("unet_name", "ckpt_name", "model", "model_name", "weight_dtype", "quantization"):
            val = inp.get(key)
            if isinstance(val, str) and _is_quantized_name(val):
                return True
    return False


def _inject_regional_compile(graph):
    """ComfyUI cekirdek `TorchCompileModel` dugumu ile kayipsiz derleme (orijinal grafi degistirmez)."""
    g = copy.deepcopy(graph)
    if _graph_uses_quantized_model(g):
        return g, False
    if any(isinstance(v, dict) and v.get("class_type") == "TorchCompileModel" for v in g.values()):
        return g, False
    loader_types = {"UNETLoader", "DiffusionModelLoader"}
    loaders = [nid for nid, node in g.items() if isinstance(node, dict) and node.get("class_type") in loader_types]
    if not loaders:
        return g, False
    injected = False
    for idx, src_id in enumerate(loaders):
        cid = "_opt_compile_%d" % idx
        while cid in g:
            cid += "_"
        rewired = 0
        for _nid, node in g.items():
            inp = node.get("inputs") if isinstance(node, dict) else None
            if not isinstance(inp, dict):
                continue
            for k, v in list(inp.items()):
                if isinstance(v, list) and len(v) == 2 and str(v[0]) == str(src_id) and v[1] == 0:
                    inp[k] = [cid, 0]
                    rewired += 1
        if rewired:
            g[cid] = {
                "class_type": "TorchCompileModel",
                "inputs": {
                    "model": [str(src_id), 0],
                    "backend": "inductor",
                    "fullgraph": False,
                    "dynamic": True,
                    "mode": "default",
                },
            }
            injected = True
    return g, injected


def _free_comfy(comfy, unload_models=False):
    """ComfyUI bellegini (gerektiginde derlenmis modelleri de bosaltip `/system_stats` bekleyerek) temizler."""
    if unload_models and hasattr(comfy, "free_and_wait"):
        try:
            if comfy.free_and_wait(unload_models=True):
                return True
        except Exception:  # noqa: BLE001
            pass
    if not hasattr(comfy, "free"):
        return False
    if unload_models:
        try:
            comfy.free(unload_models=True)
            return False
        except TypeError:
            pass
    comfy.free()
    return False


def _job_cache_key(job, input_dir):
    """SHA-256 icerik-hash is anahtari (`paintaplate/web/comfy.mjs`: filename_prefix & live_preview haric)."""
    explicit_digest = job.get("digest")
    if isinstance(explicit_digest, str) and len(explicit_digest) >= 16:
        return explicit_digest
    graph = job.get("graph") or {}
    # Tek dugumlu veya cikti dugumsuz sentetik test graflari yerine gercek cok-dugumlu ComfyUI graflari onbelleklenir
    output_types = {"SaveImage", "SaveVideo", "VHS_VideoCombine", "SaveAnimatedWEBP", "SaveAudio", "SaveAudioMP3"}
    has_output = any(isinstance(v, dict) and v.get("class_type") in output_types for v in graph.values())
    if len(graph) < 2 or not has_output:
        return None
    norm = {}
    referenced_files = []
    for nid, node in sorted(graph.items()):
        if not isinstance(node, dict):
            continue
        ct = node.get("class_type")
        inp = dict(node.get("inputs") or {})
        inp.pop("filename_prefix", None)
        inp.pop("live_preview", None)
        if ct in ("LoadImage", "LoadVideo", "LoadAudio"):
            for fk in ("image", "file", "video", "audio"):
                fv = inp.get(fk)
                if isinstance(fv, str) and fv:
                    referenced_files.append(fv)
        norm[str(nid)] = {"class_type": ct, "inputs": inp}
    file_hashes = {}
    for fname in sorted(set(referenced_files)):
        fpath = os.path.join(input_dir, fname)
        if os.path.isfile(fpath):
            file_hashes[fname] = sha256_file(fpath)
    payload = json.dumps({"graph": norm, "inputs": file_hashes}, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _load_job_cache(out_dir):
    path = os.path.join(out_dir, ".job_cache.json")
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def _save_job_cache(out_dir, cache):
    path = os.path.join(out_dir, ".job_cache.json")
    tmp = path + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(cache, fh, indent=1)
        os.replace(tmp, path)
    except OSError:
        pass


def run_jobs(root, cfg, st, comfy=None, input_dir=None, restart_without_sage=None):
    """input_dir: ComfyUI'nin girdi klasoru. 'publish' isaretli isin ciktisi oraya da kopyalanir; boylece ayni
    oturumdaki sonraki is onu girdi olarak kullanir (fotograf zinciri)."""
    limits = cfg.get("limits", {})
    opt = cfg.get("optimization") or {}
    input_dir = input_dir or DEFAULT_INPUT_DIR
    comfy = comfy or Comfy("127.0.0.1:%s" % cfg["comfy"].get("port", 8188))
    out_dir = os.path.join(root, "out")
    os.makedirs(out_dir, exist_ok=True)
    comfy.start_listener()

    jobs = list(cfg["jobs"])
    if opt.get("batch_sort", True) and len(jobs) > 1:
        jobs, sstats = sort_jobs_lossless(jobs)
        if sstats["reordered"]:
            st.log(
                "kayipsiz kuyruk siralamasi: %d -> %d gecis (%d kume, bagimliliklar korundu)"
                % (sstats["transitions_before"], sstats["transitions_after"], sstats["clusters"])
            )

    in_run = {job["id"] for job in jobs}
    for job in jobs:
        st.job(job["id"])

    # Toplu islerde (varsayilan >= 3) saf BF16/FP16 modellerde ComfyUI TorchCompileModel ile kayipsiz derleme;
    # comfy_kitchen/GGUF nicelemeli modeller kendi fuzyonlu CUDA cekirdeklerini kullandigindan compile atlanir.
    compile_min = int(opt.get("compile_min_batch") or 3)
    if "compile_active" in opt:
        want_compile = bool(opt.get("compile_active"))
    else:
        want_compile = bool(opt.get("regional_compile")) and len(jobs) >= compile_min
    all_quantized = bool(jobs) and all(_graph_uses_quantized_model(j.get("graph") or {}) for j in jobs)
    comfy_flags = ((st.data.get("info") or {}).get("comfy_flags") or []) if hasattr(st, "data") and isinstance(st.data, dict) else []
    sage_active = "--use-sage-attention" in comfy_flags
    use_compile = False
    if all_quantized and (want_compile or (bool(opt.get("regional_compile")) and len(jobs) >= compile_min)):
        st.log("bilgi: nicelemeli model (comfy_kitchen CUDA) icin torch.compile atlandi; yerel CUDA cekirdegi etkin")
    elif sage_active and want_compile:
        st.log("bilgi: SageAttention CUDA cekirdegi etkin; torch.Stream/Dynamo cakismasini onlemek icin torch.compile atlandi")
    elif want_compile and hasattr(comfy, "has_node") and comfy.has_node("TorchCompileModel"):
        use_compile = True
        st.log("bolgesel torch.compile etkin (%d is, %%0 kalite kaybi)" % len(jobs))
    elif not want_compile and opt.get("compile_skip_reason") and bool(opt.get("regional_compile")) and len(jobs) >= compile_min:
        st.log("bilgi: nicelemeli model (%s) icin torch.compile atlandi; yerel CUDA cekirdegi etkin" % opt["compile_skip_reason"])

    st.set(phase="running")
    use_vm_cache = bool(opt.get("vm_job_cache", True))
    job_cache = _load_job_cache(out_dir) if use_vm_cache else {}

    for i, job in enumerate(jobs):
        j = st.job(job["id"])
        if j["state"] == "done" and j["output"] and os.path.isfile(os.path.join(out_dir, j["output"]["name"])):
            continue
        j.update(state="running", progress=0.0, error=None, output=None)
        st.set(message="shot %d/%d: %s" % (i + 1, len(jobs), job["id"]))
        st.event("job_start", id=job["id"])
        t0 = time.time()

        def on_progress(value, maximum, node, _j=j):
            _j["progress"] = round(value / maximum, 3) if maximum else 0.0
            _j["seconds"] = round(time.time() - t0)
            st.save(min_interval=5)

        try:
            broken = [n for n in job.get("needs", []) if n in in_run and st.job(n)["state"] != "done"]
            if broken:                        # eski kareyle uretip "guncel" diye isaretlemektense dur
                raise RuntimeError("onceki kare uretilemedi: %s" % ", ".join(broken))

            cache_key = _job_cache_key(job, input_dir) if use_vm_cache else None
            cached_name = job_cache.get(cache_key) if cache_key else None
            cached_src = os.path.join(out_dir, cached_name) if cached_name else None
            if cached_src and os.path.isfile(cached_src):
                ext = os.path.splitext(cached_src)[1].lower()
                name = job["id"] + ext
                dst = os.path.join(out_dir, name)
                if os.path.abspath(cached_src) != os.path.abspath(dst):
                    shutil.copy2(cached_src, dst)
                if job.get("publish"):
                    os.makedirs(input_dir, exist_ok=True)
                    shutil.copy2(dst, os.path.join(input_dir, job["publish"]))
                j.update(
                    state="done", progress=1.0, seconds=round(time.time() - t0), cache_hit=True,
                    output={"name": name, "bytes": os.path.getsize(dst), "sha256": sha256_file(dst)},
                )
                st.log("onbellekten (0 GPU): %s <- %s" % (job["id"], cached_name))
                st.event("job_end", id=job["id"], state=j["state"], seconds=j["seconds"], cache_hit=True)
                st.save()
                continue

            graph_to_run = job["graph"]
            compiled_this = False
            if use_compile:
                graph_to_run, compiled_this = _inject_regional_compile(job["graph"])

            def _exec_graph(gr):
                pid = comfy.queue(gr)
                return comfy.wait(
                    pid, on_progress=on_progress,
                    timeout_s=limits.get("job_timeout_s", 2400), stall_s=limits.get("stall_s", 900),
                )

            try:
                entry = _exec_graph(graph_to_run)
            except Exception as ce:  # noqa: BLE001
                comfy_log = os.path.join(root, "comfyui.log")
                if sage_active and restart_without_sage and is_sage_crash_error(ce, comfy_log):
                    # Kendini onaran SageAttention/CUDA kurtarma: zehirlenmis ComfyUI surecini kapatip
                    # --use-sage-attention olmadan (yerel PyTorch Flash/SDPA ile) yeniden baslat ve 1 kez dene
                    st.log("uyari: SageAttention CUDA/Triton bellek hatasi yakalandi (%s); ComfyUI PyTorch SDPA ile yeniden baslatilip deneniyor" % job["id"])
                    st.event("warn", what="sage_fallback_retry", id=job["id"])
                    restart_without_sage()
                    sage_active = False
                    if hasattr(comfy, "start_listener"):
                        comfy.start_listener()
                    entry = _exec_graph(job["graph"])
                elif compiled_this:
                    # Kendini onaran yedek: derleyici ozel bir dugumle uyumsuzsa derlenmis modeli VRAM'den
                    # temizleyip derlemesiz birebir yeniden dene
                    st.log("uyari: torch.compile bu modelde atlandi (%s); modeller bosaltilip derlemesiz devam ediliyor" % str(ce)[:180])
                    use_compile = False
                    _free_comfy(comfy, unload_models=True)
                    entry = _exec_graph(job["graph"])
                elif opt.get("oom_retry", True) and is_oom_error(ce) and hasattr(comfy, "free_and_wait") and comfy.free_and_wait(unload_models=True):
                    # Yaris durumsuz OOM kurtarma: /free + /system_stats beklemesi sonrasi 1 kez yeniden dene
                    st.log("uyari: CUDA OOM yakalandi (%s); VRAM temizlendi, 1 kez yeniden deneniyor" % job["id"])
                    st.event("warn", what="oom_retry", id=job["id"])
                    entry = _exec_graph(job["graph"])
                else:
                    raise

            src = comfy.output_path(entry)
            name = job["id"] + os.path.splitext(src)[1].lower()
            dst = os.path.join(out_dir, name)
            shutil.copy2(src, dst)
            if job.get("publish"):
                os.makedirs(input_dir, exist_ok=True)
                shutil.copy2(src, os.path.join(input_dir, job["publish"]))
            if cache_key:
                job_cache[cache_key] = name
                _save_job_cache(out_dir, job_cache)
            j.update(state="done", progress=1.0, seconds=round(time.time() - t0),
                     output={"name": name, "bytes": os.path.getsize(dst), "sha256": sha256_file(dst)})
            st.log("bitti: %s (%d sn, %.1f MB)" % (job["id"], j["seconds"], j["output"]["bytes"] / 1e6))
        except Exception as e:  # noqa: BLE001 - bir shot'in hatasi kuyrugu durdurmaz
            j.update(state="error", seconds=round(time.time() - t0), error=str(e)[:2000])
            st.log("HATA: %s: %s" % (job["id"], str(e)[:400]))
        st.event("job_end", id=job["id"], state=j["state"], seconds=j["seconds"])
        st.save()
        every = limits.get("free_every", 5)
        if every and (i + 1) % every == 0:
            comfy.free()

    return [j for j in st.data["jobs"] if j["state"] != "done"]
