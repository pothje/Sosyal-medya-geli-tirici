"""0-GPU Cevrimdisi ComfyUI Graf ve Manifest CI Dogrulayicisi (`freefield/tools/comfy_validate.py` deseni).

Colab'da A100/L4 acip CU yakmadan once tum 9 adaptoru (5 video + 4 fotograf) ve tum mod/preset graflarini
0 GPU / 0 CU ile yerel olarak dogrular:
  1. Manifest sema, profil, `weights -> *_files` eslesmesi ve dosya boyut tutarliligi
  2. Tum modlarda (i2v, flf2v, ref, control, two_stage, smooth, t2i, lock, retouch, two_pass, outpaint,
     any_angle, pano_360, lightning, birefnet, moge3) JSON serilestirme, kopuk dugum ve dongu denetimi
  3. Opsiyonel `--comfy-url http://127.0.0.1:8188` ile yerel CPU-only ComfyUI `/prompt` ucu uzerinden
     gercek dugum sema dogrulamasi (gecen isi aninda `/interrupt` + kuyruktan iptal eder).

Kullanim:
  python tools/comfy_validate.py
  python tools/comfy_validate.py --json
  python tools/comfy_validate.py --comfy-url http://127.0.0.1:8188
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

# Repo kokunden `src/` yolunu ekle
ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from studio import catalog  # noqa: E402
from studio.adapters import flux3_klein, ltx25, qwen_edit, qwen_image21  # noqa: E402
from studio.project import Photo, Project, Shot  # noqa: E402


def _check_graph(name: str, graph: dict[str, Any]) -> list[str]:
    errs: list[str] = []
    if not isinstance(graph, dict) or not graph:
        return [f"{name}: bos graf"]
    try:
        json.dumps(graph)
    except Exception as e:  # noqa: BLE001
        errs.append(f"{name}: JSON serilestirme hatasi: {e}")

    nodes = {str(k) for k in graph.keys()}
    adj: dict[str, list[str]] = {n: [] for n in nodes}
    for nid, node in graph.items():
        if not isinstance(node, dict) or not node.get("class_type"):
            errs.append(f"{name}: dugum {nid!r} class_type eksik")
            continue
        inp = node.get("inputs") or {}
        if not isinstance(inp, dict):
            errs.append(f"{name}: dugum {nid!r} inputs sozluk degil")
            continue
        for k, v in inp.items():
            if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and isinstance(v[1], int):
                if v[0] not in nodes:
                    errs.append(f"{name}: dugum {nid}.{k} -> bilinmeyen dugum {v[0]!r}")
                else:
                    adj[str(nid)].append(v[0])

    # Dongu (cycle) denetimi (DAG zorunlu)
    state: dict[str, int] = {}

    def _dfs(u: str) -> bool:
        state[u] = 1
        for dep in adj.get(u, []):
            st = state.get(dep, 0)
            if st == 1:
                return True
            if st == 0 and _dfs(dep):
                return True
        state[u] = 2
        return False

    for n in nodes:
        if state.get(n, 0) == 0 and _dfs(n):
            errs.append(f"{name}: grafta dongusel baglanti tespit edildi ({n})")
            break

    return errs


def _check_manifest(ad_name: str, manifest: dict[str, Any]) -> list[str]:
    errs: list[str] = []
    profiles = manifest.get("profiles") or {}
    if not profiles:
        return [f"manifest:{ad_name}: profiles bos"]
    for bkt, pname in (manifest.get("default_profile") or {}).items():
        if pname not in profiles:
            errs.append(f"manifest:{ad_name}: default_profile[{bkt}]={pname!r} profiles icinde yok")
    for pname, prof in profiles.items():
        dests: set[str] = set()
        for fk, fv in prof.items():
            if fk.endswith("files") and isinstance(fv, list):
                for f in fv:
                    if isinstance(f, dict):
                        dests.add(str(f.get("dest") or f.get("path") or ""))
                        if not f.get("bytes") or int(f["bytes"]) <= 0:
                            errs.append(f"manifest:{ad_name}.{pname}.{fk}: gecersiz bytes ({f.get('path')})")
        for wk, wv in (prof.get("weights") or {}).items():
            if isinstance(wv, str) and wv and dests:
                if not any(d == wv or d.endswith("/" + wv) for d in dests):
                    errs.append(f"manifest:{ad_name}.{pname}.weights.{wk}={wv!r} indirilen dosya dest'leriyle eslesmiyor")
    return errs


def build_validation_suite() -> list[tuple[str, dict[str, Any]]]:
    """Tum adaptorlerin kritik mod ve preset graflarini uretir."""
    suite: list[tuple[str, dict[str, Any]]] = []

    # 1) Her adaptorun varsayilan kuru-calistirma grafi
    for name in list(catalog.ADAPTERS) + list(catalog.PHOTO_ADAPTERS):
        ad = catalog.get_adapter(name)
        m = ad.MANIFEST
        prof = next(iter((m.get("profiles") or {}).keys()))
        if m.get("kind") == "photo":
            ph = Photo(id="ci_p", prompt="Studio tabletop product photo", refs=["r0.png"])
            proj = Project(project="ci", model="ltx25", photo_model=name, width=1024, height=1024, photos=[ph])
            g = ad.build_photo(proj, ph, prof, ["r0.png"]) if hasattr(ad, "build_photo") else ad.build_job(proj, ph, prof, {"ref0": "r0.png"})
            suite.append((f"{name}:default", g))
        else:
            caps = list(m.get("capabilities") or ["i2v"])
            mode = "i2v" if "i2v" in caps else caps[0]
            if mode == "ref":
                skw = {"id": "ci_s", "mode": "ref", "ref": "r0.png", "prompt": "smooth dolly"}
                nmap = {"ref": "r0.png"}
            else:
                skw = {"id": "ci_s", "mode": mode, "first": "f0.png", "prompt": "smooth dolly"}
                nmap = {"first": "f0.png"}
            if name == "infinitetalk":
                skw["audio"] = "v0.wav"
                nmap["audio"] = "v0.wav"
            w = 832 if ("wan" in name or name == "infinitetalk") else 768
            h = 480 if ("wan" in name or name == "infinitetalk") else 512
            proj = Project(project="ci", model=name, width=w, height=h, shots=[Shot(**skw)])
            suite.append((f"{name}:{mode}", ad.build_job(proj, proj.shots[0], prof, nmap)))

    # 2) FLUX 3 Klein genisletilmis modlar (table, lock+ip_paste, two_pass, outpaint, light_plan, seedvr2)
    wf = flux3_klein.MANIFEST["profiles"]["distilled-int8"]["weights"]
    suite.append(("flux3_klein:lock_ip_paste", flux3_klein.build_graph("room", wf, ["y.png"], 1024, 1024, lock=["m0.png"])))
    suite.append(("flux3_klein:relight_in_place", flux3_klein.build_graph("room", wf, ["y.png"], 1024, 1024, lock=["m0.png"], relight_in_place=True)))
    suite.append(("flux3_klein:two_pass_light_plan", flux3_klein.build_graph("relight", wf, ["y.png"], 1536, 1024, two_pass=True, light_plan="lp.png", upscale=2.0, upscaler_kind="seedvr2")))
    suite.append(("flux3_klein:blurred_outpaint", flux3_klein.build_graph("expand", wf, ["y.png"], 1280, 768, outpaint={"left": 128, "right": 128, "top": 0, "bottom": 0})))

    # 3) Qwen-Image-Edit Lightning + next_scene + lock ip_paste
    wq = qwen_edit.MANIFEST["profiles"]["fp8"]["weights"]
    suite.append(("qwen_edit:lightning_lock", qwen_edit.build_graph("edit", wq, ["y.png"], 1024, 1024, steps=4, cfg=1.0, lightning_lora=wq["lightning_lora"], edit_lora=wq["next_scene_lora"], lock=["m0.png"])))

    # 4) Qwen-Image 2.1 Full / Turbo / AnyAngle / 360 / BiRefNet / MoGe 3
    w21 = qwen_image21.MANIFEST["profiles"]["int8"]["weights"]
    suite.append(("qwen_image21:t2i_turbo", qwen_image21.build_graph("portrait", w21, [], 1024, 1024, turbo=True, steps=8, cfg=1.0)))
    suite.append(("qwen_image21:any_angle", qwen_image21.build_graph("Change angle", w21, ["moge.png", "orig.png"], 1024, 1024, edit_lora=w21["any_angle_lora"], steps=25, cfg=1.0)))
    suite.append(("qwen_image21:pano_360", qwen_image21.build_graph("Fill green", w21, ["erp.png"], 1536, 768, edit_lora=w21["pano_360_lora"], edit_lora_strength=0.8, steps=25, cfg=1.0)))
    suite.append(("qwen_image21:birefnet", qwen_image21.build_remove_bg_graph("prod.png")))
    suite.append(("qwen_image21:moge3", qwen_image21.build_moge3_depth_graph("room.png")))

    # 5) LTX-2.5 kritik modlar (control two_stage + keyframes, ingredients two_stage, ripple, union_control, flf2v two_stage + camera_lora)
    wl = ltx25.MANIFEST["profiles"]["distilled-int8"]["weights"]
    suite.append(("ltx25:control_twostage_kf", ltx25.build_graph("kitchen", "", wl, first_frame="f0.png", control_video="g.mp4", control_lora=wl["control_lora"], keyframes=[{"frame_idx": 64, "image": "k64.png"}], two_stage=True, width=768, height=512)))
    suite.append(("ltx25:ingredients_twostage", ltx25.build_graph("sheet scene", "", wl, ingredients_sheet="sheet.png", control_lora=wl["ingredients_lora"], two_stage=True, width=768, height=512)))
    suite.append(("ltx25:ripple_1_35", ltx25.build_graph("warm night", "", wl, first_frame="e0.png", control_video="src.mp4", control_lora=wl["ripple_lora"], control_lora_strength=1.35, width=768, height=512)))
    suite.append(("ltx25:union_0_7", ltx25.build_graph("stylized", "", wl, control_video="c.mp4", control_lora=wl["union_control_lora"], control_lora_strength=0.7, width=768, height=512)))
    suite.append(("ltx25:flf2v_twostage_cam", ltx25.build_graph("dolly", "", wl, first_frame="a.png", last_frame="b.png", end_guide_strength=0.9, camera_lora="cam.safetensors", two_stage=True, width=768, height=512)))

    return suite


def _probe_live_comfy(url: str, name: str, graph: dict[str, Any]) -> list[str]:
    base = url.rstrip("/")
    req = urllib.request.Request(
        f"{base}/prompt",
        data=json.dumps({"prompt": graph, "client_id": "ci-validate"}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            resp = json.loads(r.read().decode("utf-8", "replace"))
        if resp.get("node_errors"):
            return [f"{name}: ComfyUI node_errors={resp['node_errors']}"]
        # Geceni aninda iptal et (GPU/CPU yurutmeyi bekleme)
        try:
            urllib.request.urlopen(urllib.request.Request(f"{base}/interrupt", data=b"{}", headers={"Content-Type": "application/json"}), timeout=5)
        except Exception:  # noqa: BLE001
            pass
        return []
    except urllib.error.HTTPError as e:
        return [f"{name}: ComfyUI HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:400]}"]
    except Exception as e:  # noqa: BLE001
        return [f"{name}: ComfyUI baglanti hatasi: {e}"]


def run_validation(*, comfy_url: str | None = None) -> dict[str, Any]:
    errors: list[str] = []
    manifests_checked = 0
    for name in list(catalog.ADAPTERS) + list(catalog.PHOTO_ADAPTERS):
        ad = catalog.get_adapter(name)
        manifests_checked += 1
        errors.extend(_check_manifest(name, ad.MANIFEST))

    suite = build_validation_suite()
    for label, graph in suite:
        errors.extend(_check_graph(label, graph))
        if comfy_url:
            errors.extend(_probe_live_comfy(comfy_url, label, graph))

    return {
        "ok": not errors,
        "manifests_checked": manifests_checked,
        "graphs_checked": len(suite),
        "errors": errors,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="0-GPU cevrimdisi ComfyUI manifest & graf dogrulayici")
    ap.add_argument("--json", action="store_true", help="JSON cikti ver")
    ap.add_argument("--comfy-url", default=None, help="Opsiyonel canli CPU ComfyUI sunucu adresi (orn. http://127.0.0.1:8188)")
    args = ap.parse_args(argv)

    rep = run_validation(comfy_url=args.comfy_url)
    if args.json:
        print(json.dumps(rep, ensure_ascii=False, indent=2))
    else:
        status = "OK" if rep["ok"] else "FAIL"
        print(f"[{status}] {rep['manifests_checked']} manifest · {rep['graphs_checked']} graf doğrulandı · {len(rep['errors'])} hata")
        for err in rep["errors"]:
            print(f"  - {err}")
    return 0 if rep["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
