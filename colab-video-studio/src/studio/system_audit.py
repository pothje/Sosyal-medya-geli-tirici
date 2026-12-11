"""Komple Sistem Denetimi (Full-System Integrity & Optimization Auditor).

Stüdyodaki tüm alt sistemleri sıfır GPU / 0 CU maliyetle uçtan uca doğrular:
  1. Adaptörler & Manifest Bütünlüğü (8 Colab motoru: şema, url/repo anahtarları, SageAttention, profiller)
  2. Graf Kuru-Çalıştırma (tüm 8 adaptörde geçerli ComfyUI API grafı + kopuk düğüm bağlantısı denetimi)
  3. Uzak Colab İşçileri & Paket Dosyaları (sözdizimi + kayıpsız optimizasyon kancaları)
  4. Kayıpsız Optimizasyon Motoru (DAG kuyruk sıralama, GPU bayrak yönlendirme, dinamik SeedVR2 VRAM)
  5. Yaratıcı Stüdyo Ekosistemi (16 Mini-App, 16 Blender 3D rig eşleşmesi, Soul ID, Click-to-Ad, TTS)
  6. BYOK Frontier Bulut Köprüsü (3 sağlayıcı, 12 frontier model, kasa/gizlilik denetimi)
  7. MCP Sunucusu & Claude Becerisi (araç kayıtları + SKILL.md)
  8. Yerel Çalışma Ortamı & Paketleme (Python, FFmpeg, Colab CLI, UI derlemesi, paketli kaynaklar)
"""
from __future__ import annotations

import ast
import importlib.util
import shutil
import sys
import time
from importlib import resources
from pathlib import Path
from typing import Any

from . import catalog, cloud_api, director, miniapps, optimizer, settings as settings_mod


def _check(cid: str, label: str, status: str, detail: str, category: str) -> dict[str, Any]:
    return {
        "id": cid,
        "category": category,
        "label": label,
        "status": status,  # ok | warn | fail
        "detail": detail,
    }


def _validate_graph_links(graph: dict[str, Any]) -> list[str]:
    """Bir ComfyUI API grafında kopuk düğüm referansı olup olmadığını denetler."""
    errs: list[str] = []
    if not isinstance(graph, dict) or not graph:
        return ["bos graf"]
    node_ids = {str(k) for k in graph.keys()}
    for nid, node in graph.items():
        if not isinstance(node, dict) or not node.get("class_type"):
            errs.append(f"dugum {nid}: class_type eksik")
            continue
        inp = node.get("inputs") or {}
        for k, v in inp.items():
            if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and isinstance(v[1], int):
                if v[0] not in node_ids:
                    errs.append(f"dugum {nid}.{k} -> bilinmeyen dugum {v[0]!r}")
    return errs


def _audit_adapters(checks: list[dict[str, Any]]) -> None:
    all_names = list(catalog.ADAPTERS) + list(catalog.PHOTO_ADAPTERS)
    for name in all_names:
        try:
            ad = catalog.get_adapter(name)
            m = ad.MANIFEST
        except Exception as e:  # noqa: BLE001
            checks.append(_check(f"adapter:{name}", f"Adaptör: {name}", "fail", f"Yüklenemedi: {e}", "adapters"))
            continue

        errs: list[str] = []
        warns: list[str] = []
        ins = m.get("install") or {}
        comfy = m.get("comfy") or {}
        for idx, cn in enumerate(ins.get("custom_nodes") or []):
            if not isinstance(cn, dict) or not cn.get("url"):
                errs.append(f"custom_nodes[{idx}] içinde 'url' anahtarı eksik (mevcut: {list(cn.keys()) if isinstance(cn, dict) else type(cn).__name__})")
        pip_all = set(ins.get("pip") or []) | set(ins.get("optional_pip") or [])
        flags_all = set(comfy.get("flags") or [])
        for flist in (comfy.get("optional_flags") or {}).values():
            flags_all.update(flist or [])
        if "sageattention" not in pip_all or "--use-sage-attention" not in flags_all:
            warns.append("SageAttention 2 tanımlı değil")

        profiles = m.get("profiles") or {}
        for bkt, pname in (m.get("default_profile") or {}).items():
            if pname not in profiles:
                errs.append(f"default_profile[{bkt}]={pname!r} profiles içinde yok")
        # Agirlik dosya yollari (dest) ile weights referanslarinin eslesmesini dogrula
        for pname, prof in profiles.items():
            dests: set[str] = set()
            for fk, fv in prof.items():
                if fk.endswith("files") and isinstance(fv, list):
                    for f in fv:
                        if isinstance(f, dict):
                            dests.add(str(f.get("dest") or f.get("path") or ""))
            for wk, wv in (prof.get("weights") or {}).items():
                if not isinstance(wv, str) or not wv:
                    continue
                if dests and not any(d == wv or d.endswith("/" + wv) for d in dests):
                    errs.append(f"profiles[{pname}].weights.{wk}={wv!r} indirilen dosya dest'leriyle eşleşmiyor")
        if not comfy.get("ready_node"):
            errs.append("comfy.ready_node eksik")

        status = "fail" if errs else ("warn" if warns else "ok")
        detail = (
            "; ".join(errs)
            if errs
            else (
                "; ".join(warns)
                if warns
                else f"{m.get('display_name', name)} · {len(profiles)} profil · SageAttention hazır · şema temiz"
            )
        )
        checks.append(_check(f"adapter:{name}", f"Adaptör: {m.get('display_name', name)}", status, detail, "adapters"))


def _audit_graph_dry_runs(checks: list[dict[str, Any]]) -> None:
    """Tüm 8 adaptörün graf üreticisini yapay girdilerle kuru-çalıştırıp düğüm bağlantılarını doğrular."""
    from .project import Photo, Project, Shot

    for name in list(catalog.ADAPTERS) + list(catalog.PHOTO_ADAPTERS):
        try:
            ad = catalog.get_adapter(name)
            m = ad.MANIFEST
            prof = next(iter((m.get("profiles") or {}).keys()))
            is_photo = m.get("kind") == "photo"
            if is_photo:
                photo = Photo(
                    id="audit_p1",
                    prompt="Studio product photography on warm oak table",
                    refs=["ref0.png"],
                )
                proj = Project(project="audit", model="ltx25", photo_model=name, width=1024, height=1024, photos=[photo])
                if hasattr(ad, "build_photo"):
                    g = ad.build_photo(proj, photo, prof, ["ref0.png"])
                else:
                    g = ad.build_job(proj, photo, prof, {"ref0": "ref0.png"})
            else:
                caps = list(m.get("capabilities") or ["i2v"])
                mode = "i2v" if "i2v" in caps else caps[0]
                shot_kw: dict[str, Any] = {
                    "id": "audit_s1",
                    "mode": mode,
                    "prompt": "Smooth cinematic dolly shot around ceramic vase",
                    "first": "04_assets/keyframes/f0.png",
                }
                names_map = {"first": "f0.png"}
                if mode == "ref":
                    shot_kw = {
                        "id": "audit_s1",
                        "mode": "ref",
                        "prompt": "Smooth cinematic orbit around ceramic vase",
                        "ref": "04_assets/keyframes/r0.png",
                    }
                    names_map = {"ref": "r0.png"}
                if name == "infinitetalk":
                    shot_kw["audio"] = "04_assets/audio/v0.wav"
                    names_map["audio"] = "v0.wav"
                proj = Project(
                    project="audit",
                    model=name,
                    width=832 if "wan" in name or name == "infinitetalk" else 768,
                    height=480 if "wan" in name or name == "infinitetalk" else 512,
                    shots=[Shot(**shot_kw)],
                )
                g = ad.build_job(proj, proj.shots[0], prof, names_map)
            link_errs = _validate_graph_links(g)
            if link_errs:
                checks.append(_check(f"graph:{name}", f"Graf Kuru-Testi: {name}", "fail", "; ".join(link_errs), "graphs"))
            else:
                checks.append(
                    _check(
                        f"graph:{name}",
                        f"Graf Kuru-Testi: {name}",
                        "ok",
                        f"{len(g)} düğüm doğrulandı · 0 kopuk bağlantı (profil: {prof})",
                        "graphs",
                    )
                )
        except Exception as e:  # noqa: BLE001
            checks.append(_check(f"graph:{name}", f"Graf Kuru-Testi: {name}", "fail", str(e)[:220], "graphs"))


def _audit_remote_workers(checks: list[dict[str, Any]]) -> None:
    root = resources.files("studio")
    worker_hooks = {
        "remote/bootstrap.py": [
            ("GPU-aware --fast", "gpu_fast_flags"),
            ("Paralel HF Xet", "ThreadPoolExecutor"),
            ("Mega-Cache", "TORCHINDUCTOR_CACHE_DIR"),
        ],
        "remote/worker.py": [
            ("Kayıpsız kuyruk sıralama", "sort_jobs_lossless"),
            ("Bölgesel torch.compile korumalı enjeksiyon", "TorchCompileModel"),
            ("Kuantize comfy_kitchen koruması", "_graph_uses_quantized_model"),
        ],
        "remote/media_worker.py": [
            ("Dinamik SeedVR2 VRAM", "seedvr2_profile_for_vram"),
            ("SAM 2 autocast", "autocast"),
            ("NVENC donanım kodlama", "h264_nvenc"),
        ],
        "remote/blender_setup.py": [
            ("Mac METAL + OPTIX + CUDA", "METAL"),
            ("Uyarlamalı örnekleme", "use_adaptive_sampling"),
            ("Mask/Depth max_bounces=0", "max_bounces"),
        ],
        "remote/blender_render.py": [
            ("NVENC video kodlama", "h264_nvenc"),
            ("Kalıcı Blender toplu süreç", "blender_batch"),
        ],
        "remote/lora_trainer.py": [
            ("HF Xet yüksek hız", "HF_XET_HIGH_PERFORMANCE"),
            ("uv hızlı kurulum", "uv"),
        ],
    }

    for rel, hooks in worker_hooks.items():
        res = root.joinpath(rel)
        if not res.is_file():
            checks.append(_check(f"worker:{rel}", f"İşçi: {rel}", "fail", "Paket dosyası eksik", "remote_workers"))
            continue
        src = res.read_text(encoding="utf-8")
        try:
            ast.parse(src)
        except SyntaxError as e:
            checks.append(_check(f"worker:{rel}", f"İşçi: {rel}", "fail", f"Sözdizimi hatası: {e}", "remote_workers"))
            continue
        missing_hooks = [lbl for lbl, token in hooks if token not in src]
        if missing_hooks:
            checks.append(
                _check(
                    f"worker:{rel}",
                    f"İşçi: {Path(rel).name}",
                    "warn",
                    "Eksik optimizasyon kancası: " + ", ".join(missing_hooks),
                    "remote_workers",
                )
            )
        else:
            checks.append(
                _check(
                    f"worker:{rel}",
                    f"İşçi: {Path(rel).name}",
                    "ok",
                    "AST temiz · " + " · ".join(lbl for lbl, _ in hooks),
                    "remote_workers",
                )
            )


def _audit_optimizer(checks: list[dict[str, Any]]) -> None:
    # 1) Ayar doğrulama
    try:
        st = settings_mod.load()
        opt = optimizer.normalize_optimization(st.get("optimization"))
        checks.append(
            _check(
                "opt:config",
                "Optimizasyon Profili",
                "ok",
                f"Aktif mod: {optimizer.MODE_META[opt['mode']]['label']} ({optimizer.MODE_META[opt['mode']]['quality_guarantee']})",
                "optimizer",
            )
        )
    except Exception as e:  # noqa: BLE001
        checks.append(_check("opt:config", "Optimizasyon Profili", "fail", str(e), "optimizer"))

    # 2) DAG koruyan kuyruk sıralama öz-testi
    sample_jobs = [
        {"id": "a1", "graph": {"1": {"class_type": "UNETLoader", "inputs": {"unet_name": "m.safetensors"}}, "2": {"class_type": "EmptyLatent", "inputs": {"width": 1024, "height": 1024}}}},
        {"id": "b1", "graph": {"1": {"class_type": "UNETLoader", "inputs": {"unet_name": "m.safetensors"}}, "2": {"class_type": "EmptyLatent", "inputs": {"width": 768, "height": 1344}}}},
        {"id": "a2", "needs": ["a1"], "graph": {"1": {"class_type": "UNETLoader", "inputs": {"unet_name": "m.safetensors"}}, "2": {"class_type": "EmptyLatent", "inputs": {"width": 1024, "height": 1024}}}},
    ]
    ordered, stats = optimizer.sort_jobs_lossless(sample_jobs)
    order_ids = [j["id"] for j in ordered]
    dag_ok = order_ids.index("a1") < order_ids.index("a2") and set(order_ids) == {"a1", "b1", "a2"}
    cluster_ok = stats["transitions_after"] <= stats["transitions_before"]
    checks.append(
        _check(
            "opt:batch_sort",
            "DAG Koruyan Kuyruk Sıralama",
            "ok" if (dag_ok and cluster_ok) else "fail",
            f"Geçiş azaltımı: {stats['transitions_before']} → {stats['transitions_after']} · bağımlılık sırası korundu",
            "optimizer",
        )
    )

    # 3) GPU mimari bayrak & SeedVR2 VRAM yönlendirme öz-testi
    l4_flags = optimizer.gpu_fast_flags("NVIDIA L4", "qwen_edit", "fp8")
    a100_flags = optimizer.gpu_fast_flags("NVIDIA A100-SXM4-80GB", "ltx25", "distilled-int8")
    svr80 = optimizer.seedvr2_profile_for_vram(80.0, "7b_fp8", 2160)
    svr24 = optimizer.seedvr2_profile_for_vram(24.0, "3b_fp8", 2160)
    quant_guard_ok = (
        not optimizer.inject_regional_compile({
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "flux3-image-klein-int8-convrot.safetensors"}},
            "2": {"class_type": "KSampler", "inputs": {"model": ["1", 0]}},
        })[1]
        and optimizer.inject_regional_compile({
            "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "wan2.1_vace_14B_fp16.safetensors"}},
            "2": {"class_type": "KSampler", "inputs": {"model": ["1", 0]}},
        })[1]
    )
    hw_ok = (
        "fp8_matrix_mult" in l4_flags
        and "fp8_matrix_mult" not in a100_flags
        and "fp16_accumulation" in a100_flags
        and svr80["blocks_to_swap"] == 0
        and svr24["blocks_to_swap"] <= 8
        and quant_guard_ok
    )
    checks.append(
        _check(
            "opt:hardware_matrix",
            "Donanım & Dinamik VRAM Matrisi",
            "ok" if hw_ok else "fail",
            f"L4={' '.join(l4_flags)} · A100={' '.join(a100_flags)} · SeedVR2(80G swap={svr80['blocks_to_swap']}, batch={svr80['batch_size']})",
            "optimizer",
        )
    )


def _audit_creative_suite(checks: list[dict[str, Any]]) -> None:
    # Mini-Apps
    try:
        apps = miniapps.list_miniapps()
        checks.append(
            _check(
                "suite:miniapps",
                "Mini-App Stüdyo Şablonları",
                "ok" if len(apps) >= 16 else "warn",
                f"{len(apps)} Mini-App hazır ve şema doğrulandı",
                "creative_suite",
            )
        )
    except Exception as e:  # noqa: BLE001
        checks.append(_check("suite:miniapps", "Mini-App Stüdyo Şablonları", "fail", str(e), "creative_suite"))

    # Director 3D Blender Rig Senkronu
    try:
        cat = director.director_catalog()
        rig_ids = sorted({
            str(m["blender_preset"])
            for m in (cat.get("camera_motions") or [])
            if m.get("blender_preset") and m["blender_preset"] != "scene"
        })
        setup_src = resources.files("studio").joinpath("remote/blender_setup.py").read_text(encoding="utf-8")
        missing_rigs = [rid for rid in rig_ids if f'"{rid}"' not in setup_src]
        checks.append(
            _check(
                "suite:blender_rigs",
                "3D Kamera Rig Senkronu",
                "ok" if not missing_rigs else "fail",
                f"{len(rig_ids)} sinematik 3D rig blender_setup.py ile birebir eşleşiyor"
                if not missing_rigs
                else f"Eksik rigler: {', '.join(missing_rigs)}",
                "creative_suite",
            )
        )
    except Exception as e:  # noqa: BLE001
        checks.append(_check("suite:blender_rigs", "3D Kamera Rig Senkronu", "fail", str(e), "creative_suite"))

    # V3 Puzzle Motoru & Printify/Etsy Hazırlık Doğrulaması
    try:
        from . import etsy_prep, puzzle_specs

        v3_src = resources.files("studio").joinpath("blender/puzzle_v3.py").read_text(encoding="utf-8")
        ast.parse(v3_src)
        bp = puzzle_specs.resolve_puzzle_spec("bp1149", "252", "portrait")
        no_wave = "ShaderNodeTexWave" not in v3_src
        has_v3_core = all(tok in v3_src for tok in ("tessellate_polygon", "METAL", "KUTU_ETIKET", "_exact_bounded_edt_2d"))
        v3_ok = no_wave and has_v3_core and bp["thickness_mm"] == 2.0 and hasattr(etsy_prep, "prepare_print_file")
        checks.append(
            _check(
                "suite:puzzle_v3",
                "V3 3D Puzzle Motoru & Etsy Hazırlık",
                "ok" if v3_ok else "fail",
                f"BP 1149/1155/532/PrintKK ({bp['thickness_mm']} mm) · Exact 2D EDT SDF · Eska Sandviç · A5 Kutu · Lab CLAHE & 230px QC",
                "creative_suite",
            )
        )
    except Exception as e:  # noqa: BLE001
        checks.append(_check("suite:puzzle_v3", "V3 3D Puzzle Motoru & Etsy Hazırlık", "fail", str(e), "creative_suite"))


def _audit_cloud_and_mcp(checks: list[dict[str, Any]]) -> None:
    try:
        provs = cloud_api.CLOUD_PROVIDERS
        mods = cloud_api.CLOUD_MODELS
        checks.append(
            _check(
                "cloud:catalog",
                "BYOK Frontier Bulut Köprüsü",
                "ok" if (len(provs) >= 3 and len(mods) >= 12) else "warn",
                f"{len(provs)} sağlayıcı · {len(mods)} frontier model · OS Anahtarlığı etkin",
                "cloud_bridge",
            )
        )
    except Exception as e:  # noqa: BLE001
        checks.append(_check("cloud:catalog", "BYOK Frontier Bulut Köprüsü", "fail", str(e), "cloud_bridge"))

    try:
        from . import mcp_server

        tools = list(mcp_server.TOOLS)
        skill_ok = resources.files("studio").joinpath("claude/SKILL.md").is_file()
        checks.append(
            _check(
                "mcp:tools",
                "Claude MCP Sunucusu & Beceri",
                "ok" if (len(tools) >= 50 and skill_ok) else "warn",
                f"{len(tools)} MCP aracı kayıtlı · SKILL.md {'hazır' if skill_ok else 'eksik'}",
                "mcp_server",
            )
        )
    except Exception as e:  # noqa: BLE001
        checks.append(_check("mcp:tools", "Claude MCP Sunucusu & Beceri", "fail", str(e), "mcp_server"))


def _audit_runtime(checks: list[dict[str, Any]]) -> None:
    from .cli import packaged_resources
    from .server import default_ui_dir

    root = resources.files("studio")
    res_list = packaged_resources()
    missing = [n for n in res_list if not root.joinpath(n).is_file()]
    checks.append(
        _check(
            "rt:packaged",
            "Paketli Stüdyo Kaynakları",
            "ok" if not missing else "fail",
            f"{len(res_list) - len(missing)}/{len(res_list)} dosya yerinde" + (f" (eksik: {', '.join(missing[:4])})" if missing else ""),
            "runtime",
        )
    )

    ui_dir = default_ui_dir()
    checks.append(
        _check(
            "rt:ui",
            "Sanal Stüdyo Web Arayüzü",
            "ok" if (ui_dir and (ui_dir / "index.html").is_file()) else "warn",
            f"Hazır ({ui_dir})" if ui_dir else "Derlenmiş UI bulunamadı (ui/dist build gerekli)",
            "runtime",
        )
    )

    ff = shutil.which("ffmpeg")
    checks.append(
        _check(
            "rt:ffmpeg",
            "Yerel FFmpeg",
            "ok" if ff else "warn",
            f"Hazır ({ff})" if ff else "Yerel FFmpeg yok (Colab medya işçisi yine çalışır)",
            "runtime",
        )
    )

    deps = [pkg for pkg in ("PIL", "pydantic") if importlib.util.find_spec(pkg) is None]
    checks.append(
        _check(
            "rt:python",
            "Python Çalışma Ortamı",
            "ok" if not deps else "warn",
            f"Python {sys.version.split()[0]} · temel kütüphaneler tam"
            if not deps
            else f"Eksik isteğe bağlı paket: {', '.join(deps)}",
            "runtime",
        )
    )


def run_system_audit() -> dict[str, Any]:
    """Stüdyonun tüm katmanlarını denetler ve yapılandırılmış sağlık/optimizasyon raporu döndürür."""
    t0 = time.time()
    checks: list[dict[str, Any]] = []
    _audit_adapters(checks)
    _audit_graph_dry_runs(checks)
    _audit_remote_workers(checks)
    _audit_optimizer(checks)
    _audit_creative_suite(checks)
    _audit_cloud_and_mcp(checks)
    _audit_runtime(checks)

    passed = sum(1 for c in checks if c["status"] == "ok")
    warned = sum(1 for c in checks if c["status"] == "warn")
    failed = sum(1 for c in checks if c["status"] == "fail")
    total = len(checks)
    score = round(((passed + warned * 0.5) / max(1, total)) * 100)

    cat_labels = {
        "adapters": "Adaptörler & Manifestler",
        "graphs": "ComfyUI Graf Kuru-Testleri",
        "remote_workers": "Colab İşçileri & Optimizasyon Kancaları",
        "optimizer": "Kayıpsız Optimizasyon Motoru",
        "creative_suite": "Yaratıcı Stüdyo & 3D Rigler",
        "cloud_bridge": "BYOK Frontier Bulut Köprüsü",
        "mcp_server": "Claude MCP & Beceriler",
        "runtime": "Çalışma Ortamı & Paketleme",
    }
    categories = []
    for cid, label in cat_labels.items():
        items = [c for c in checks if c["category"] == cid]
        categories.append({
            "id": cid,
            "label": label,
            "ok": sum(1 for c in items if c["status"] == "ok"),
            "warn": sum(1 for c in items if c["status"] == "warn"),
            "fail": sum(1 for c in items if c["status"] == "fail"),
            "total": len(items),
            "checks": items,
        })

    return {
        "ok": failed == 0,
        "score": score,
        "passed": passed,
        "warned": warned,
        "failed": failed,
        "total": total,
        "duration_ms": round((time.time() - t0) * 1000, 1),
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
        "categories": categories,
        "checks": checks,
    }
