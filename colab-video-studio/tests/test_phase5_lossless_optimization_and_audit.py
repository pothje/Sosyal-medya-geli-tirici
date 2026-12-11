"""Faz 5 Testleri: Kayıpsız (Zero-Degradation) Optimizasyon Motoru, Uzak İşçiler, 100/100 Sistem Denetimi,
REST API ve 54 MCP Aracı uçtan uca doğrulaması."""
from __future__ import annotations

import json
import threading
import urllib.request
from pathlib import Path

from studio import bundle, catalog, cli, mcp_server, optimizer, settings as settings_mod, soul_id, system_audit
from studio.library import AssetLibrary
from studio.remote import blender_render, bootstrap, comfy as comfy_mod, media_worker, statusfile, worker
from studio.server import App, Workspace, make_server


def test_gpu_fast_flags_architecture_aware():
    # Ada L4: donanımsal FP8 var -> FP8 adaptörlerde fp8_matrix_mult açılır, non-FP8'de açılmaz
    l4_fp8 = optimizer.gpu_fast_flags("NVIDIA L4", "qwen_edit", "fp8")
    assert l4_fp8 == ["--fast", "fp16_accumulation", "cublas_ops", "fp8_matrix_mult"]

    l4_bf16 = optimizer.gpu_fast_flags("NVIDIA L4", "flux3_klein", "distilled-bf16")
    assert "fp8_matrix_mult" not in l4_bf16 and "fp16_accumulation" in l4_bf16

    # Ampere A100: donanımsal FP8 yok -> fp8_matrix_mult asla eklenmez
    a100_fp8 = optimizer.gpu_fast_flags("NVIDIA A100-SXM4-80GB", "wan22", "fp8")
    assert a100_fp8 == ["--fast", "fp16_accumulation", "cublas_ops"]

    # Hopper H100: donanımsal FP8 var
    h100_fp8 = optimizer.gpu_fast_flags("NVIDIA H100 80GB HBM3", "wan22", "fp8")
    assert "fp8_matrix_mult" in h100_fp8

    # Turing T4: yalnız güvenli cublas_ops
    t4 = optimizer.gpu_fast_flags("Tesla T4", "flux3_klein", "distilled-int8")
    assert t4 == ["--fast", "cublas_ops"]

    # Remote bootstrap aynası birebir uyumlu olmalı
    assert bootstrap.gpu_fast_flags("NVIDIA L4", "qwen_edit", "fp8") == l4_fp8
    assert bootstrap.gpu_fast_flags("NVIDIA A100-SXM4-80GB", "wan22", "fp8") == a100_fp8


def test_lossless_batch_sort_preserves_dag_and_reduces_transitions():
    def _job(jid: str, w: int, h: int, lora: str | None = None, needs: list[str] | None = None) -> dict:
        g = {
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "m.safetensors"}},
            "2": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": w, "height": h, "batch_size": 1}},
        }
        if lora:
            g["3"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": lora}}
        return {"id": jid, "graph": g, **({"needs": needs} if needs else {})}

    # Karışık çözünürlük + LoRA + zincirli bağımlılık (p1 -> p2 -> p3)
    jobs = [
        _job("p1", 1024, 1024, "a.safetensors"),
        _job("q1", 768, 1344, "b.safetensors"),
        _job("p2", 1024, 1024, "a.safetensors", needs=["p1"]),
        _job("q2", 768, 1344, "b.safetensors"),
        _job("p3", 1024, 1024, "a.safetensors", needs=["p2"]),
    ]
    ordered, stats = optimizer.sort_jobs_lossless(jobs)
    ids = [j["id"] for j in ordered]
    assert set(ids) == {"p1", "p2", "p3", "q1", "q2"}
    assert ids.index("p1") < ids.index("p2") < ids.index("p3")
    assert stats["transitions_before"] == 4
    assert stats["transitions_after"] == 1
    assert stats["clusters"] == 2

    # Remote worker aynası birebir aynı sırayı üretir
    w_ord, w_stats = worker.sort_jobs_lossless(jobs)
    assert [j["id"] for j in w_ord] == ids
    assert w_stats["transitions_after"] == 1


def test_regional_compile_injection_is_pure_and_idempotent():
    orig = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "u.safetensors"}},
        "2": {"class_type": "KSampler", "inputs": {"model": ["1", 0], "steps": 20}},
    }
    compiled, ok = optimizer.inject_regional_compile(orig)
    assert ok is True
    # Orijinal graf asla bozulmaz
    assert orig["2"]["inputs"]["model"] == ["1", 0]
    assert "_opt_compile_0" in compiled
    assert compiled["_opt_compile_0"]["class_type"] == "TorchCompileModel"
    assert compiled["_opt_compile_0"]["inputs"]["model"] == ["1", 0]
    assert compiled["2"]["inputs"]["model"] == ["_opt_compile_0", 0]
    # İdempotent: ikinci çağrıda tekrar sarmaz
    again, ok2 = optimizer.inject_regional_compile(compiled)
    assert ok2 is False and again == compiled


def test_seedvr2_dynamic_vram_profiles_and_4n1_invariant():
    p80 = optimizer.seedvr2_profile_for_vram(80.0, "7b_fp8", 2160)
    assert p80["blocks_to_swap"] == 0 and p80["swap_io"] is False and (p80["batch_size"] - 1) % 4 == 0

    p40_3b = optimizer.seedvr2_profile_for_vram(40.0, "3b_fp8", 2160)
    assert p40_3b["blocks_to_swap"] == 0 and p40_3b["swap_io"] is False and p40_3b["batch_size"] >= 13

    p24_3b = optimizer.seedvr2_profile_for_vram(24.0, "3b_fp8", 2160)
    assert p24_3b["blocks_to_swap"] == 4 and p24_3b["batch_size"] >= 9

    p16 = optimizer.seedvr2_profile_for_vram(16.0, "3b_fp8", 2160)
    assert p16["batch_size"] == 5 and p16["swap_io"] is True

    # media_worker aynası birebir uyumlu
    mw80 = media_worker.seedvr2_profile_for_vram(80.0, "7b_fp8", 2160)
    assert mw80["blocks_to_swap"] == p80["blocks_to_swap"] and mw80["batch_size"] == p80["batch_size"]


def test_worker_self_healing_compile_fallback(tmp_path):
    """TorchCompileModel bir dugumle uyumsuzsa worker.py modelleri bosaltip derlemesiz birebir yeniden dener."""
    out_file = tmp_path / "out.png"
    out_file.write_bytes(b"PNG_DATA")
    queued_graphs: list[dict] = []
    free_calls: list[bool] = []

    class FakeComfy:
        def start_listener(self):
            return None

        def has_node(self, name):
            return name == "TorchCompileModel"

        def queue(self, g):
            queued_graphs.append(g)
            has_comp = any(v.get("class_type") == "TorchCompileModel" for v in g.values() if isinstance(v, dict))
            if has_comp:
                raise RuntimeError("inductor unsupported custom op")
            return f"pid_{len(queued_graphs)}"

        def wait(self, pid, **kw):
            return {"outputs": {"out": {"images": [{"filename": "out.png"}]}}}

        def output_path(self, entry):
            return str(out_file)

        def free(self, unload_models=False):
            free_calls.append(bool(unload_models))
            return None

    base_graph = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "flux3-image-klein-bf16.safetensors"}},
        "2": {"class_type": "KSampler", "inputs": {"model": ["1", 0], "steps": 16}},
    }
    cfg = {
        "comfy": {"port": 8188},
        "limits": {"free_every": 0},
        "optimization": {"regional_compile": True, "compile_active": True, "batch_sort": True},
        "jobs": [
            {"id": "j1", "graph": base_graph},
            {"id": "j2", "graph": base_graph},
            {"id": "j3", "graph": base_graph},
        ],
    }
    st = statusfile.Status(str(tmp_path))
    failed = worker.run_jobs(str(tmp_path), cfg, st, comfy=FakeComfy(), input_dir=str(tmp_path / "in"))
    assert failed == []
    # İlk iş compile ile denendi (hata), modeller boşaltılıp (unload_models=True) derlemesiz geçti; 2. ve 3. iş doğrudan derlemesiz geçti -> toplam 4 queue
    assert len(queued_graphs) == 4
    assert free_calls == [True]
    assert any(v.get("class_type") == "TorchCompileModel" for v in queued_graphs[0].values())
    assert not any(v.get("class_type") == "TorchCompileModel" for v in queued_graphs[1].values())
    assert not any(v.get("class_type") == "TorchCompileModel" for v in queued_graphs[2].values())


def test_quantized_comfy_kitchen_skips_torch_compile_and_comfy_free_payload(tmp_path):
    """comfy_kitchen INT8 ConvRot / FP8 / GGUF ağırlıklarında TorchCompileModel ASLA enjekte edilmez."""
    quant_graphs = [
        {
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "flux3-image-klein-int8-convrot.safetensors"}},
            "2": {"class_type": "KSampler", "inputs": {"model": ["1", 0]}},
        },
        {
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors"}},
            "2": {"class_type": "KSampler", "inputs": {"model": ["1", 0]}},
        },
        {
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "qwen_image_edit_2511_fp8mixed.safetensors"}},
            "2": {"class_type": "KSampler", "inputs": {"model": ["1", 0]}},
        },
        {
            "1": {"class_type": "UNETLoaderGGUF", "inputs": {"unet_name": "model_Q8_0.gguf"}},
            "2": {"class_type": "KSampler", "inputs": {"model": ["1", 0]}},
        },
    ]
    for g in quant_graphs:
        assert optimizer.graph_uses_quantized_model(g) is True
        assert worker._graph_uses_quantized_model(g) is True
        g_out, injected = optimizer.inject_regional_compile(g)
        assert injected is False and g_out == g
        wg_out, w_injected = worker._inject_regional_compile(g)
        assert w_injected is False and wg_out == g

    # build_run_optimization & merge_configs: nicelemeli profilde compile_active=False kalır
    opt_q = optimizer.build_run_optimization(
        {"regional_compile": True, "compile_min_batch": 3},
        adapter_name="flux3_klein",
        profile="int8",
        job_count=5,
        graphs=[quant_graphs[0]] * 5,
    )
    assert opt_q["compile_supported"] is False
    assert opt_q["compile_active"] is False
    assert opt_q["compile_skip_reason"] == "quantized_comfy_kitchen"

    merged = bundle.merge_configs([
        {"project": "a", "profile": "int8", "weights": {"files": []}, "inputs": [], "optimization": opt_q, "jobs": [{"id": "a1", "graph": quant_graphs[0]}]},
        {"project": "b", "profile": "int8", "weights": {"files": []}, "inputs": [], "optimization": opt_q, "jobs": [{"id": "b1", "graph": quant_graphs[0]}, {"id": "b2", "graph": quant_graphs[0]}]},
    ])
    assert merged["optimization"]["compile_active"] is False

    # Saf BF16 / FP16 profilde compile_active=True olur
    bf16_graph = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "flux3-image-klein-bf16.safetensors"}},
        "2": {"class_type": "KSampler", "inputs": {"model": ["1", 0]}},
    }
    opt_bf16 = optimizer.build_run_optimization(
        {"regional_compile": True, "compile_min_batch": 3},
        adapter_name="flux3_klein",
        profile="bf16",
        job_count=5,
        graphs=[bf16_graph] * 5,
    )
    assert opt_bf16["compile_supported"] is True and opt_bf16["compile_active"] is True

    # worker.run_jobs: 5 adet INT8 ConvRot işinde compile_active=True verilse bile TorchCompileModel enjekte etmez
    out_file = tmp_path / "out.png"
    out_file.write_bytes(b"PNG_OK")
    seen_graphs: list[dict] = []

    class FakeComfyNoCompile:
        def start_listener(self):
            return None

        def has_node(self, name):
            return name == "TorchCompileModel"

        def queue(self, g):
            seen_graphs.append(g)
            return f"pid_{len(seen_graphs)}"

        def wait(self, pid, **kw):
            return {"outputs": {"out": {"images": [{"filename": "out.png"}]}}}

        def output_path(self, entry):
            return str(out_file)

        def free(self, unload_models=False):
            return None

    st = statusfile.Status(str(tmp_path))
    cfg = {
        "comfy": {"port": 8188},
        "limits": {"free_every": 0},
        "optimization": {"regional_compile": True, "compile_active": True, "batch_sort": True},
        "jobs": [{"id": f"p{i}", "graph": quant_graphs[0]} for i in range(5)],
    }
    failed = worker.run_jobs(str(tmp_path), cfg, st, comfy=FakeComfyNoCompile(), input_dir=str(tmp_path / "in"))
    assert failed == []
    assert len(seen_graphs) == 5
    assert all(not any(v.get("class_type") == "TorchCompileModel" for v in g.values() if isinstance(v, dict)) for g in seen_graphs)

    # Comfy.free() payload kontrolü
    sent: list[tuple[str, dict]] = []
    c = comfy_mod.Comfy("127.0.0.1:8188")
    c._req = lambda path, payload=None, timeout=30: sent.append((path, payload)) or {}
    c.free()
    c.free(unload_models=True)
    assert sent == [
        ("/free", {"unload_models": False, "free_memory": True}),
        ("/free", {"unload_models": True, "free_memory": True}),
    ]


def test_bootstrap_persistent_cache_symlink_and_all_adapters_integrity(tmp_path, monkeypatch):
    # 1) Kalıcı önbellek varsa sıfır indirmeyle symlink bağlar
    comfy = tmp_path / "ComfyUI"
    cache = tmp_path / "drive_cache"
    cached_file = cache / "models" / "vae" / "v.safetensors"
    cached_file.parent.mkdir(parents=True)
    cached_file.write_bytes(b"ABCDEFGH")
    monkeypatch.setattr(bootstrap, "COMFY_DIR", str(comfy))

    downloaded = []
    monkeypatch.setattr(bootstrap, "download_one", lambda *a, **k: downloaded.append(a))
    st = statusfile.Status(str(tmp_path))
    cfg = {
        "optimization": {"persistent_cache_dir": str(cache), "parallel_bootstrap": True},
        "weights": {"repo": "r", "files": [{"path": "vae/v.safetensors", "bytes": 8}]},
    }
    bootstrap.download_weights(cfg, st)
    assert downloaded == []
    dst = comfy / "models" / "vae" / "v.safetensors"
    if dst.is_symlink():
        assert dst.resolve() == cached_file.resolve()
    else:
        assert dst.is_file() and dst.read_bytes() == cached_file.read_bytes()

    # 2) Tüm 8 adaptör manifestinde SageAttention + geçerli custom_nodes.url (infinitetalk bug fix!)
    for name in list(catalog.ADAPTERS) + list(catalog.PHOTO_ADAPTERS):
        m = catalog.get_adapter(name).MANIFEST
        ins = m["install"]
        for cn in ins.get("custom_nodes", []):
            assert "url" in cn and cn["url"].startswith("https://"), f"{name}: custom_nodes.url eksik"
        pip_all = set(ins.get("pip", [])) | set(ins.get("optional_pip", []))
        assert "sageattention" in pip_all, f"{name}: sageattention eksik"


def test_soul_lora_kit_uses_lossless_caches_and_l4_estimate(tmp_path):
    from PIL import Image

    lib = AssetLibrary(tmp_path / "_lib")
    asset = lib.create_asset("characters", "Ece")
    img_p = tmp_path / "ece.png"
    Image.new("RGB", (256, 256), (120, 140, 160)).save(img_p)
    lib.add_reference_from_path(asset["id"], img_p, slot="front")

    kit = soul_id.prepare_lora_training_kit(lib, asset["id"], steps=800)
    yaml_txt = Path(kit["config_path"]).read_text(encoding="utf-8")
    assert "cache_latents_to_disk: true" in yaml_txt
    assert "cache_text_embeddings: true" in yaml_txt
    assert "low_vram: true" in yaml_txt
    assert kit["est_cu"] < 1.5  # L4 24GB ekonomik tahmin (eski A100 ~2.4 CU yerine ~0.7 CU)


def test_blender_setup_spec_and_nvenc_fallback():
    spec = blender_render.setup_spec({"id": "b1", "file": "a.blend", "pass": "beauty"}, "", {"optimization": {"blender_adaptive": True}})
    assert spec["adaptive_sampling"] is True
    enc = media_worker._video_encode_args(cq=15, prefer_nvenc=False)
    assert enc[0:2] == ["-c:v", "libx264"] and "15" in enc


def test_full_system_audit_cli_http_and_54_mcp_tools(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_HOME", str(tmp_path / "studio_home"))

    # 1) Doğrudan sistem denetimi: 100/100 ve 0 hata!
    rep = system_audit.run_system_audit()
    assert rep["ok"] is True
    assert rep["failed"] == 0
    assert rep["warned"] == 0
    assert rep["score"] == 100
    assert len(rep["categories"]) == 8

    # 2) CLI `studio audit --json`
    assert cli.main(["audit", "--json"]) == 0

    # 3) REST API uçtan uca
    app = App(tmp_path / "ws")
    srv = make_server(app, port=0)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()

    def req(method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {
            "X-Studio-Token": app.token,
            "Origin": f"http://127.0.0.1:{port}",
            **({"Content-Type": "application/json"} if data is not None else {}),
        }
        r = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=data, headers=headers, method=method)
        with urllib.request.urlopen(r, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))

    try:
        st, opt_res = req("GET", "/api/system/optimization")
        assert st == 200 and opt_res["optimization"]["mode"] == "pure"
        assert len(opt_res["engines"]) == 14

        st, saved = req("PUT", "/api/system/optimization", {
            "optimization": {"mode": "smart", "compile_min_batch": 4},
            "studio_theme": "golden_hour",
        })
        assert st == 200 and saved["optimization"]["mode"] == "smart"
        assert saved["optimization"]["compile_min_batch"] == 4
        assert saved["studio_theme"] == "golden_hour"
        assert settings_mod.load()["studio_theme"] == "golden_hour"

        st, adv = req("POST", "/api/system/optimization/advise", {"kind": "photo", "model": "qwen_edit", "item_count": 8})
        assert st == 200 and adv["recommended_gpu"] == "L4" and adv["compile_supported"] is False and adv["compile_will_activate"] is False

        st, adv2 = req("POST", "/api/system/optimization/advise", {"kind": "video", "model": "wan_vace", "item_count": 8})
        assert st == 200 and adv2["recommended_gpu"] == "A100" and adv2["compile_supported"] is True and adv2["compile_will_activate"] is True

        st, aud = req("GET", "/api/system/audit")
        assert st == 200 and aud["ok"] is True and aud["score"] == 100
    finally:
        srv.shutdown()
        srv.server_close()

    # 4) 66 MCP aracı (Faz 5 + Faz 6 V3 Puzzle & Etsy + Proje Varlık Şeması + C13a render_edit + estimate_plan + convert_voice + room_acoustics + video_foley)
    tools = mcp_server.Tools(Workspace(tmp_path / "ws"), library_dir=tmp_path / "_lib")
    listed = mcp_server.handle(tools, {"jsonrpc": "2.0", "id": 1, "method": "tools/list"})["result"]["tools"]
    names = [t["name"] for t in listed]
    assert len(names) == 66
    assert {"render_edit", "estimate_plan", "convert_voice", "apply_room_acoustics", "add_video_foley"} <= set(names)
    assert {"get_optimization_profile", "advise_hardware", "audit_system"} <= set(names)
    assert {"list_puzzle_blueprints", "create_box_label", "prepare_print_file", "etsy_mobile_qc"} <= set(names)
    assert {"project_library_schema", "assign_library_asset", "sync_brand_kit_to_library"} <= set(names)
    assert not any(bad in n.lower() for n in names for bad in ("generate", "start", "run", "batch"))

    ok1, prof = mcp_server.call_tool(tools, "get_optimization_profile", {})
    assert ok1 and len(prof["engines"]) == 14
    ok2, adv_m = mcp_server.call_tool(tools, "advise_hardware", {"kind": "video", "model": "wan22", "item_count": 5})
    assert ok2 and adv_m["recommended_gpu"] == "A100"
    ok3, aud_m = mcp_server.call_tool(tools, "audit_system", {})
    assert ok3 and aud_m["ok"] is True and aud_m["score"] == 100
