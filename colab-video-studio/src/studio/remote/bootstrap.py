"""VM tarafi kurulum: on kontrol, olu-adam zamanlayicisi, ComfyUI + node'lar, agirliklar, sunucu.

Sira minimax-h3/colab/gen_notebook.py'deki dogrulanmis recetedir: ozel node'lar ONCE kurulur,
ComfyUI SONRA tek sefer baslatilir (yerel model node'u ilk acilista kaydolur). Yalniz stdlib.
"""
import importlib.metadata
import json
import os
import shutil
import signal
import subprocess
import sys
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

COMFY_DIR = "/content/ComfyUI"
HF_STAGING = "/content/studio_hf"   # depo yolu models/ yolundan farkli dosyalar icin gecici indirme yeri
DEFAULT_INDUCTOR_CACHE = "/content/.studio_inductor_cache"


def gpu_fast_flags(gpu_name, adapter_name="", profile="", allow_fp8_mm=True):
    """GPU mimarisine gore %100 kayipsiz ComfyUI --fast bayraklari (optimizer.py ile birebir ayni)."""
    up = (gpu_name or "").strip().upper()
    if any(t in up for t in ("H100", "H200", "B100", "B200", "RTX 50", "RTX PRO 6000", "GB202", "BLACKWELL")) or up == "G4":
        arch = "hopper"
    elif any(t in up for t in ("L4", "L40", "RTX 40", "ADA")):
        arch = "ada"
    elif any(t in up for t in ("A100", "A10", "A30", "A40", "RTX 30", "AMPERE")):
        arch = "ampere"
    elif any(t in up for t in ("T4", "RTX 20", "TURING")):
        arch = "turing"
    else:
        arch = "unknown"
    fp8_adapters = {"flux2_dev", "qwen_edit", "wan22", "wan_vace", "infinitetalk"}
    uses_fp8 = allow_fp8_mm and (adapter_name in fp8_adapters or "fp8" in (profile or "").lower())
    opts = []
    if arch in ("ada", "hopper"):
        opts.extend(["fp16_accumulation", "cublas_ops"])
        if uses_fp8:
            opts.append("fp8_matrix_mult")
    elif arch == "ampere":
        opts.extend(["fp16_accumulation", "cublas_ops"])
    elif arch == "turing":
        opts.append("cublas_ops")
    return (["--fast"] + opts) if opts else []


class Abort(RuntimeError):
    """Kurulum devam edemez; VM kapatilmali."""


def vram_bucket(vram_gb):
    if vram_gb >= 75:
        return "80"
    if vram_gb >= 38:
        return "40"
    if vram_gb >= 22:
        return "24"
    if vram_gb >= 14:
        return "16"
    return None


DEADMAN_PID = "/content/studio_deadman.pid"


def disarm_deadman():
    """Onceki olu-adam zamanlayicisini durdurur (ayni VM'de yeni is baslarken ya da sure yenilenirken)."""
    try:
        with open(DEADMAN_PID) as f:
            pid = int(f.read().strip())
        os.killpg(pid, signal.SIGTERM)
        return True
    except Exception:  # noqa: BLE001 - dosya yok / surec coktan bitmis
        return False


def arm_deadman(seconds):
    """Sure dolunca VM'i kapatan bagimsiz surec (kernel/istemci olse de calisir).
    Ayni VM'de yeniden kuruldugunda oncekinin yerini alir: VM'de her an TEK zamanlayici vardir."""
    if not os.environ.get("TBE_RUNTIME_ADDR"):
        return False
    disarm_deadman()
    cmd = "sleep %d; curl -s -X POST http://$TBE_RUNTIME_ADDR/unassign" % int(seconds)
    p = subprocess.Popen(["sh", "-c", cmd], start_new_session=True,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        with open(DEADMAN_PID, "w") as f:
            f.write(str(p.pid))
    except OSError:
        pass
    return True


def probe_gpu():
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=60,
        ).stdout.strip().splitlines()
    except FileNotFoundError:
        out = []
    if not out:
        raise Abort("gpu_mismatch: bu makinede GPU yok")
    name, total = [x.strip() for x in out[0].split(",")]
    return {"name": name, "vram_gb": round(int(total) / 1024, 1)}


def probe_ram_gb():
    with open("/proc/meminfo") as f:
        for line in f:
            if line.startswith("MemTotal"):
                return round(int(line.split()[1]) / 1e6, 1)
    return 0.0


def _weight_dest(f):
    return os.path.normpath(os.path.join(COMFY_DIR, "models", f.get("dest", f["path"])))


def _weight_present(f):
    dst = _weight_dest(f)
    return os.path.isfile(dst) and os.path.getsize(dst) == f["bytes"]


def missing_weight_bytes(files):
    """Diskte henuz tam boyutlu olarak bulunmayan agirliklarin toplam bayti."""
    return sum(f["bytes"] for f in files if not _weight_present(f))


def preflight(cfg, st):
    req = cfg["require"]
    gpu = probe_gpu()
    gpu["bucket"] = vram_bucket(gpu["vram_gb"])
    gpu["ram_gb"] = probe_ram_gb()
    du = shutil.disk_usage("/content")
    gpu["disk_free_gb"] = round(du.free / 1e9)
    st.set(gpu=gpu)
    gpu["cpu_count"] = os.cpu_count()
    st.log("GPU: %(name)s, %(vram_gb)s GB VRAM (kova %(bucket)s), RAM %(ram_gb)s GB, bos disk %(disk_free_gb)s GB" % gpu)
    st.log("Hugging Face: %s" % ("hesapla (anahtar var)" if os.environ.get("HF_TOKEN") else "hesapsiz indirme"))

    if gpu["bucket"] is None or gpu["vram_gb"] < req["min_vram_gb"]:
        raise Abort("gpu_mismatch: %s %.0f GB VRAM; en az %s GB gerekli" % (gpu["name"], gpu["vram_gb"], req["min_vram_gb"]))
    if gpu["ram_gb"] < req["min_ram_gb"]:
        raise Abort("ram_mismatch: %.0f GB RAM; en az %s GB gerekli (yuksek RAM secilmemis)" % (gpu["ram_gb"], req["min_ram_gb"]))
    # Yeniden kullanilan oturumda daha once inmis agirliklar diskten ikinci kez dusulmez.
    need_gb = missing_weight_bytes(cfg["weights"]["files"]) / 1e9 + req["disk_margin_gb"]
    if gpu["disk_free_gb"] < need_gb:
        raise Abort("disk_mismatch: %s GB bos; %.0f GB gerekli" % (gpu["disk_free_gb"], need_gb))
    check_weights_exist(cfg, st)
    return gpu


def check_weights_exist(cfg, st):
    """GPU suresi harcamadan once: depo erisilebilir mi, dosyalar var mi."""
    try:
        from huggingface_hub import HfApi
    except ImportError:
        st.log("huggingface_hub yok; depo on kontrolu atlandi")
        return
    by_repo = {}                                 # bir dosya ana depodan baska bir depoda olabilir (orn. IC-LoRA)
    for f in cfg["weights"]["files"]:
        by_repo.setdefault(f.get("repo") or cfg["weights"]["repo"], []).append(f)
    api = HfApi(token=os.environ.get("HF_TOKEN") or None)
    for repo, files in by_repo.items():
        try:
            info = api.model_info(repo, files_metadata=True)
        except Exception as e:  # noqa: BLE001
            text = repr(e)
            if "401" in text or "403" in text or "Gated" in text:
                raise Abort("hf_auth: %s deposuna erisim yok. Hugging Face hesabini bagla ve deponun sartlarini kabul et." % repo) from None
            raise Abort("hf_repo_error: %s erisilemedi: %s" % (repo, text)) from None
        sizes = {s.rfilename: s.size for s in info.siblings}
        missing = [f["path"] for f in files if f["path"] not in sizes]
        if missing:
            raise Abort("hf_file_missing: %s icinde yok: %s" % (repo, ", ".join(missing)))
        for f in files:
            if sizes[f["path"]] and sizes[f["path"]] != f["bytes"]:
                st.log("uyari: %s boyutu degismis (%s != %s)" % (f["path"], sizes[f["path"]], f["bytes"]))
                f["bytes"] = sizes[f["path"]]


def _sh(cmd, st, cwd=None, env=None, check=True):
    st.log("$ " + " ".join(cmd))
    cp = subprocess.run(cmd, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    tail = "\n".join(cp.stdout.strip().splitlines()[-12:])
    if cp.returncode != 0:
        st.log(tail)
        if check:
            raise Abort("komut basarisiz (%d): %s\n%s" % (cp.returncode, " ".join(cmd), tail))
    return cp.returncode


def write_constraints(path):
    """Colab'in CUDA uyumlu torch/numpy surumlerini kilitler (node bagimliliklari ezmesin)."""
    lines = []
    for pkg in ("torch", "torchvision", "torchaudio", "numpy"):
        try:
            lines.append("%s==%s" % (pkg, importlib.metadata.version(pkg)))
        except importlib.metadata.PackageNotFoundError:
            pass
    with open(path, "w") as f:
        f.write("\n".join(lines) + "\n")
    return lines


def pip_install(args, constraints, st):
    """uv (hizli) -> pip -> kisitsiz pip (dogrulanmis recete) sirasiyla dener."""
    attempts = []
    if shutil.which("uv"):
        attempts.append(["uv", "pip", "install", "--python", sys.executable, "-c", constraints] + args)
    attempts.append([sys.executable, "-m", "pip", "install", "-q", "-c", constraints] + args)
    attempts.append([sys.executable, "-m", "pip", "install", "-q"] + args)
    for i, cmd in enumerate(attempts):
        if _sh(cmd, st, check=False) == 0:
            if i == len(attempts) - 1:
                st.event("warn", what="pip_unconstrained", args=args)
            return
    raise Abort("paket kurulamadi: %s" % " ".join(args))


def git_head(path):
    try:
        return subprocess.run(["git", "-C", path, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    except Exception:  # noqa: BLE001
        return None


def install(cfg, st, root):
    ins = cfg["install"]
    opt = cfg.get("optimization") or {}
    parallel = bool(opt.get("parallel_bootstrap", True))
    sage_enabled = bool(opt.get("sage_attention", True))
    constraints = os.path.join(root, "constraints.txt")
    st.data["info"]["constraints"] = write_constraints(constraints)

    if not os.path.isdir(COMFY_DIR):
        _sh(["git", "clone", "--depth", "1", ins["comfy_repo"], COMFY_DIR], st)
        if ins.get("comfy_ref"):
            _sh(["git", "-C", COMFY_DIR, "fetch", "--depth", "1", "origin", ins["comfy_ref"]], st)
            _sh(["git", "-C", COMFY_DIR, "checkout", "FETCH_HEAD"], st)

    nodes_dir = os.path.join(COMFY_DIR, "custom_nodes")
    os.makedirs(nodes_dir, exist_ok=True)
    node_entries = []
    for node in ins.get("custom_nodes", []):
        url = node.get("url") or node.get("repo")
        if not url:
            continue
        name = str(node.get("name") or url.rstrip("/").split("/")[-1]).strip()
        if name.endswith(".git"):
            name = name[:-4]
        branch = str(node.get("branch") or "").strip() or None
        subdir = str(node.get("subdir") or "").strip().strip("/") or None
        dst = os.path.join(nodes_dir, name)
        node_entries.append((node, url, name, dst, branch, subdir))

    # Ozel dugumleri once (paralel) klonla ki tum requirements.txt dosyalari tek toplu uv pip cagrisina girsin
    to_clone = [(url, name, dst, branch, subdir) for _, url, name, dst, branch, subdir in node_entries if not os.path.isdir(dst)]
    subdir_commits = {}

    def _clone_one(url: str, name: str, dst: str, branch: str | None, subdir: str | None) -> None:
        def _cmd(target: str) -> list[str]:
            if branch:
                return ["git", "clone", "-b", branch, "--single-branch", "--depth", "1", url, target]
            return ["git", "clone", "--depth", "1", url, target]

        if not subdir:
            _sh(_cmd(dst), st)
            return
        stage = os.path.join("/tmp/_studio_node_src", name)
        shutil.rmtree(stage, ignore_errors=True)
        os.makedirs(os.path.dirname(stage), exist_ok=True)
        try:
            _sh(_cmd(stage), st)
            subdir_commits[name] = git_head(stage)
            src_sub = os.path.join(stage, subdir)
            if not os.path.isdir(src_sub):
                raise Abort("ozel dugum alt klasoru bulunamadi: %s/%s" % (name, subdir))
            shutil.copytree(src_sub, dst)
        finally:
            shutil.rmtree(stage, ignore_errors=True)

    if to_clone:
        if parallel and len(to_clone) > 1:
            with ThreadPoolExecutor(max_workers=min(4, len(to_clone))) as pool:
                futs = [pool.submit(_clone_one, url, name, dst, branch, subdir) for url, name, dst, branch, subdir in to_clone]
                for fut in futs:
                    fut.result()
        else:
            for url, name, dst, branch, subdir in to_clone:
                _clone_one(url, name, dst, branch, subdir)

    # Tek toplu uv pip install denemesi (ComfyUI + zorunlu pip + custom_nodes requirements); olmazsa tekil yedek
    req_args = ["-r", os.path.join(COMFY_DIR, "requirements.txt")]
    req_pkgs = [p for p in ins.get("pip", []) if sage_enabled or "sageattention" not in p.lower()]
    node_reqs = []
    for node, _url, _name, dst, _branch, _subdir in node_entries:
        req = os.path.join(dst, "requirements.txt")
        if node.get("requirements") and os.path.isfile(req):
            node_reqs.append(req)
    batched = list(req_args) + req_pkgs
    for nr in node_reqs:
        batched.extend(["-r", nr])

    batched_ok = False
    if parallel and (req_pkgs or node_reqs):
        try:
            pip_install(batched, constraints, st)
            batched_ok = True
        except Abort:
            st.log("toplu paket kurulumu basarisiz; tekil kurulum yedegine geciliyor")

    if not batched_ok:
        pip_install(req_args, constraints, st)
        for pkg in req_pkgs:
            pip_install([pkg], constraints, st)
        for nr in node_reqs:
            pip_install(["-r", nr], constraints, st)

    for pkg in ins.get("optional_pip", []):
        if not sage_enabled and "sageattention" in pkg.lower():
            continue
        try:
            pip_install([pkg], constraints, st)
        except Abort:
            st.log("istege bagli paket kurulamadi, atlandi: %s" % pkg)

    commits = {"ComfyUI": git_head(COMFY_DIR)}
    for _node, _url, name, dst, _branch, _subdir in node_entries:
        commits[name] = subdir_commits.get(name) or git_head(dst)
    st.data["info"]["commits"] = commits
    st.save()


def _try_link_cached_weight(f, cache_root, dst, st):
    """Kalici onbellek klasorunde (orn. Drive/GCS) birebir boyutlu dosya varsa indirmeden symlink bagla."""
    if not cache_root or not os.path.isdir(cache_root):
        return False
    dest_rel = f.get("dest", f["path"])
    for cand in (
        os.path.join(cache_root, "models", dest_rel),
        os.path.join(cache_root, dest_rel),
        os.path.join(cache_root, os.path.basename(dst)),
    ):
        if os.path.isfile(cand) and os.path.getsize(cand) == f["bytes"]:
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            if os.path.lexists(dst):
                os.remove(dst)
            try:
                os.symlink(cand, dst)
            except OSError:
                try:
                    os.link(cand, dst)
                except OSError:
                    shutil.copy2(cand, dst)
            st.log("kalici onbellekten baglandi (0 sn): %s" % dest_rel)
            return True
    return False


def download_weights(cfg, st):
    all_files = cfg["weights"]["files"]
    opt = cfg.get("optimization") or {}
    cache_root = opt.get("persistent_cache_dir") or os.environ.get("STUDIO_CACHE_DIR")
    parallel = bool(opt.get("parallel_bootstrap", True)) and bool(os.environ.get("HF_TOKEN"))
    models = os.path.join(COMFY_DIR, "models")
    total = sum(f["bytes"] for f in all_files) or 1
    done = 0
    done_lock = threading.Lock()
    rate_limited = threading.Event()
    t0 = time.time()

    pending = []
    for i, f in enumerate(all_files):
        dest_rel = f.get("dest", f["path"])
        dst = _weight_dest(f)
        if _weight_present(f):
            st.log("var, atlandi: %s" % dest_rel)
            done += f["bytes"]
        elif _try_link_cached_weight(f, cache_root, dst, st):
            done += f["bytes"]
        else:
            pending.append((i, f))

    st.data["info"]["weights_progress"] = round(done / total, 3)
    st.save()

    def _fetch_one(item):
        nonlocal done
        i, f = item
        w = dict(cfg["weights"], repo=f["repo"]) if f.get("repo") else cfg["weights"]
        dest_rel = f.get("dest", f["path"])
        dst = _weight_dest(f)
        st.set(message="agirlik %d/%d: %s (%.1f GB)" % (i + 1, len(all_files), dest_rel, f["bytes"] / 1e9))
        if dest_rel == f["path"]:
            _call_download_one(w, f["path"], models, dst, st, rate_limited)
        else:
            src = os.path.join(HF_STAGING, f["path"])
            _call_download_one(w, f["path"], HF_STAGING, src, st, rate_limited)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.move(src, dst)
        with done_lock:
            done += f["bytes"]
            st.data["info"]["weights_progress"] = round(done / total, 3)
            st.save()

    # HF_TOKEN varken en fazla 3 eszamanli dosya indirimi (429 gorulurse geri kalanlar seri moda iner)
    if parallel and len(pending) > 1:
        st.log("paralel HF Xet indirme etkin (%d dosya, en fazla 3 eszamanli)" % len(pending))
        batch_size = 3
        pos = 0
        while pos < len(pending):
            if rate_limited.is_set():
                for item in pending[pos:]:
                    _fetch_one(item)
                break
            chunk = pending[pos:pos + batch_size]
            with ThreadPoolExecutor(max_workers=len(chunk)) as pool:
                futs = [pool.submit(_fetch_one, item) for item in chunk]
                for fut in as_completed(futs):
                    fut.result()
            pos += len(chunk)
    else:
        for item in pending:
            _fetch_one(item)

    st.data["info"]["weights_seconds"] = round(time.time() - t0)
    st.log("agirliklar hazir (%.0f GB, %d sn)" % (total / 1e9, time.time() - t0))


HF_RETRY_WAITS = (20, 45, 90, 180)


def _call_download_one(w, path, models, dst, st, rate_limited):
    """5-argumanli download_one arayuzunu bozmadan hiz siniri bilgisini iletir."""
    if download_one is _DEFAULT_DOWNLOAD_ONE:
        return download_one(w, path, models, dst, st, rate_limited=rate_limited)
    return download_one(w, path, models, dst, st)


def download_one(w, path, models, dst, st, rate_limited=None):
    """Tek dosyayi indirir; HF hiz siniri (429) gibi gecici hatalarda bekleyip surdurur.

    HF_XET_HIGH_PERFORMANCE varsayilan KAPALI: 2026-11-16'da hesapsiz indirmede 53 sn sonra
    CDN'den 429 aldirdi. Dogrulanmis recete duz `hf download` idi (54 GB, 3-5 dk).
    """
    for attempt in range(len(HF_RETRY_WAITS) + 1):
        env = dict(os.environ, HF_HUB_DISABLE_PROGRESS_BARS="1")
        # Anahtar varken ilk denemede hizli XET aktarimi acilir; 429/hata olursa sonraki denemede duz indirmeye duser.
        use_fast = w.get("high_performance") if "high_performance" in w else bool(os.environ.get("HF_TOKEN"))
        if use_fast and attempt == 0 and not (rate_limited and rate_limited.is_set()):
            env["HF_XET_HIGH_PERFORMANCE"] = "1"
        rc = _sh(["hf", "download", w["repo"], path, "--local-dir", models], st, env=env, check=False)
        if rc == 0 and os.path.isfile(dst):
            return
        if rate_limited is not None:
            rate_limited.set()
        if attempt < len(HF_RETRY_WAITS):
            wait = HF_RETRY_WAITS[attempt]
            st.event("warn", what="hf_retry", path=path, attempt=attempt + 1, wait=wait)
            st.log("indirme basarisiz (deneme %d); %d sn sonra surdurulecek" % (attempt + 1, wait))
            time.sleep(wait)
    raise Abort("agirlik indirilemedi (%d deneme): %s" % (len(HF_RETRY_WAITS) + 1, path))


_DEFAULT_DOWNLOAD_ONE = download_one


def stage_inputs(cfg, st, root):
    src = os.path.join(root, "inputs")
    dst = os.path.join(COMFY_DIR, "input")
    os.makedirs(dst, exist_ok=True)
    for name in cfg.get("inputs", []):
        shutil.copy2(os.path.join(src, name), os.path.join(dst, name))
    st.log("%d girdi dosyasi ComfyUI/input'a kopyalandi" % len(cfg.get("inputs", [])))


def start_comfy(cfg, st, root, timeout=420, force_restart=False, disable_sage=False):
    c = cfg["comfy"]
    opt = cfg.get("optimization") or {}
    port = str(c.get("port", 8188))
    log_path = os.path.join(root, "comfyui.log")
    # Acik tutulan oturumda onceki isin ComfyUI'si hala calisiyorsa yeniden kullan: model bellekte kalir.
    if not force_restart:
        try:
            with urllib.request.urlopen("http://127.0.0.1:%s/object_info/%s" % (port, c["ready_node"]), timeout=5) as r:
                if r.status == 200 and c["ready_node"] in json.loads(r.read().decode()):
                    st.log("ComfyUI zaten calisiyor; yeniden kullaniliyor")
                    return None
        except Exception:  # noqa: BLE001 - calismiyor: asagida baslatilir
            pass
    logf = open(log_path, "w")
    flags = list(c.get("flags", []))
    sage_enabled = bool(opt.get("sage_attention", True)) and not disable_sage
    if not sage_enabled:
        flags = [fl for fl in flags if fl != "--use-sage-attention"]
        skip_reason = opt.get("sage_skip_reason") or ("auto_fallback" if disable_sage else "disabled")
        st.log("bilgi: SageAttention kapali (%s); kararli PyTorch Flash/SDPA kullaniliyor" % skip_reason)
    for pkg, extra in (c.get("optional_flags") or {}).items():
        if not sage_enabled and "sageattention" in pkg.lower():
            continue
        try:
            importlib.metadata.version(pkg)
            for fl in extra:
                if fl not in flags:
                    flags.append(fl)
        except importlib.metadata.PackageNotFoundError:
            pass

    # Donanima ozel %100 kayipsiz --fast bayraklari (L4 native FP8, A100 fp16_accumulation+cublas_ops)
    if opt.get("hardware_fast_flags", True) and "--fast" not in flags:
        gpu_name = (st.data.get("gpu") or {}).get("name", "")
        hw_flags = gpu_fast_flags(
            gpu_name,
            adapter_name=cfg.get("adapter", ""),
            profile=cfg.get("profile", ""),
            allow_fp8_mm=bool(opt.get("allow_fp8_matrix_mult", True)),
        )
        if hw_flags:
            flags.extend(hw_flags)
            st.log("GPU kayipsiz hizlandirma bayraklari: %s (%s)" % (" ".join(hw_flags), gpu_name or "GPU"))

    # PyTorch Inductor / Triton Mega-Cache + CUDA parcalanma korumasi (%0 kalite kaybi)
    comfy_env = dict(os.environ)
    cache_base = opt.get("persistent_cache_dir") or os.environ.get("STUDIO_CACHE_DIR")
    inductor_dir = (
        os.path.join(cache_base, "inductor")
        if (cache_base and os.path.isdir(cache_base))
        else DEFAULT_INDUCTOR_CACHE
    )
    triton_dir = os.path.join(os.path.dirname(inductor_dir), "triton")
    try:
        os.makedirs(inductor_dir, exist_ok=True)
        os.makedirs(triton_dir, exist_ok=True)
        comfy_env.setdefault("TORCHINDUCTOR_CACHE_DIR", inductor_dir)
        comfy_env.setdefault("TRITON_CACHE_DIR", triton_dir)
        comfy_env.setdefault("TORCHINDUCTOR_FX_GRAPH_CACHE", "1")
    except OSError:
        pass
    comfy_env.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")

    st.data["info"]["comfy_flags"] = flags
    st.save()
    proc = subprocess.Popen(
        [sys.executable, "main.py", "--listen", "127.0.0.1", "--port", port] + flags,
        cwd=COMFY_DIR, stdout=logf, stderr=subprocess.STDOUT, env=comfy_env,
    )
    url = "http://127.0.0.1:%s/object_info/%s" % (port, c["ready_node"])
    end = time.time() + timeout
    while time.time() < end:
        if proc.poll() is not None:
            raise Abort("ComfyUI baslarken cikti (kod %s):\n%s" % (proc.returncode, _tail(log_path)))
        try:
            with urllib.request.urlopen(url, timeout=10) as r:
                if r.status == 200 and c["ready_node"] in json.loads(r.read().decode()):
                    st.log("ComfyUI hazir; %s kayitli" % c["ready_node"])
                    return proc
        except Exception:  # noqa: BLE001 - sunucu henuz kalkmadi
            pass
        time.sleep(3)
    proc.kill()
    raise Abort("ComfyUI %d sn'de hazir olmadi ya da %s node'u kaydolmadi:\n%s" % (timeout, c["ready_node"], _tail(log_path)))


def restart_comfy_without_sage(cfg, st, root, prev_proc=None, timeout=420):
    """Zehirlenmis CUDA/SageAttention oturumunda ComfyUI'yi temizleyip PyTorch SDPA ile yeniden baslatir."""
    if prev_proc is not None and prev_proc.poll() is None:
        try:
            prev_proc.terminate()
            prev_proc.wait(timeout=8)
        except Exception:  # noqa: BLE001
            try:
                prev_proc.kill()
            except Exception:  # noqa: BLE001
                pass
    try:
        subprocess.run(["pkill", "-f", "ComfyUI/main.py"], capture_output=True, timeout=5, check=False)
    except Exception:  # noqa: BLE001
        pass
    time.sleep(2)
    return start_comfy(cfg, st, root, timeout=timeout, force_restart=True, disable_sage=True)


def _tail(path, n=25):
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            return "".join(f.readlines()[-n:])
    except OSError:
        return "(gunluk okunamadi)"
