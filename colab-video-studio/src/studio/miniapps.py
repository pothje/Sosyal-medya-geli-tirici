"""Freefield (#OpenSourceHiggsfield) tarzı "App-as-a-Folder" Mini-App & VFX Şablon Motoru.

Her mini-app kendi klasöründe deklaratif bir `app.json` (ve istenirse `comfy_api.json`) taşır:
  - Yerleşik şablonlar: `src/studio/workflows/<id>/app.json` (PyInstaller içine paketlenir)
  - Kullanıcı şablonları: `<workspace>/_workflows/<id>/app.json` (klasör bırak -> anında UI'da görünür)

Bir mini-app uygulandığında (kredi harcamaz; yalnız proje hazırlığı yapar):
  - `photos`          -> 1 veya daha fazla FLUX 3 Klein Photo kaydı ekler (ör. 4'lü ışık seti, yaşam alanı değişimi)
  - `outpaint_aspect` -> 0 CU Pillow genişletme + lock maskesi + FLUX 3 Klein outpaint Photo kaydı üretir
  - `shots`           -> 1 veya daha fazla sinematik video Shot kaydı ekler (ör. A/B 3 Hook Paketi, Crash-Zoom)
  - `render_and_shot` -> 4-pass Blender 3D kamera rig'i + Kategori B ürün-kilitli kontrol Shot'ı ekler
  - `comfy`           -> kardeş `comfy_api.json` içindeki `{{param}}` yer tutucularını doldurup hazır graf üretir
"""
from __future__ import annotations

import json
import re
from importlib import resources
from pathlib import Path
from typing import Any

from PIL import Image, ImageFilter

from . import director as director_mod
from .catalog import ADAPTERS, get_adapter
from .project import (
    CONTROL_DIR,
    KEYFRAME_DIR,
    PROJECT_FILE,
    Project,
    ProjectError,
    ensure_layout,
    load_project,
    resolve_frame,
)

MINIAPP_CATEGORIES: list[dict[str, str]] = [
    {"id": "all", "label": "Tümü"},
    {"id": "vfx", "label": "VFX & Geçiş"},
    {"id": "product", "label": "Ürün & E-Ticaret"},
    {"id": "cinema", "label": "Sinema Kamera"},
    {"id": "social", "label": "Reels / Hook"},
    {"id": "relight", "label": "Işık & Format"},
]

_TOKEN_RE = re.compile(r"\{\{\s*([A-Za-z0-9_]+)\s*\}\}")
_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,63}$")


def builtin_workflow_paths() -> list[str]:
    """PyInstaller selfcheck ve paketleme için yerleşik workflow dosyalarının göreli yolları."""
    root = resources.files("studio").joinpath("workflows")
    out: list[str] = []
    if not root.is_dir():
        return out
    for child in sorted(root.iterdir(), key=lambda p: p.name):
        if child.is_dir():
            for f in sorted(child.iterdir(), key=lambda p: p.name):
                if f.is_file() and f.name.endswith(".json"):
                    out.append(f"workflows/{child.name}/{f.name}")
    return out


def _read_app_json(entry, source: str) -> dict[str, Any] | None:
    try:
        app_file = entry.joinpath("app.json")
        if not app_file.is_file():
            return None
        data = json.loads(app_file.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or not data.get("id"):
            return None
        has_comfy = entry.joinpath("comfy_api.json").is_file()
        return {**data, "source": source, "has_comfy_graph": has_comfy}
    except Exception:
        return None


def list_miniapps(workspace_dir: str | Path | None = None, *, category: str | None = None) -> list[dict[str, Any]]:
    """Yerleşik + kullanıcı (`_workflows/`) tüm mini-app tanımlarını listeler."""
    found: dict[str, dict[str, Any]] = {}
    builtin_root = resources.files("studio").joinpath("workflows")
    if builtin_root.is_dir():
        for child in sorted(builtin_root.iterdir(), key=lambda p: p.name):
            if child.is_dir():
                app = _read_app_json(child, "builtin")
                if app:
                    found[app["id"]] = app

    if workspace_dir is not None:
        user_root = Path(workspace_dir) / "_workflows"
        if user_root.is_dir():
            for child in sorted(user_root.iterdir(), key=lambda p: p.name):
                if child.is_dir():
                    app = _read_app_json(child, "custom")
                    if app:
                        found[app["id"]] = app

    items = list(found.values())
    if category and category != "all":
        items = [a for a in items if a.get("category") == category]
    items.sort(key=lambda a: (int(a.get("order", 99)), a.get("name", "")))
    return items


def get_miniapp(app_id: str, workspace_dir: str | Path | None = None) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """Tek bir mini-app'i ve varsa kardeş `comfy_api.json` grafını döndürür."""
    if not app_id or not _SAFE_ID_RE.match(app_id):
        raise ProjectError(f"geçersiz mini-app kimliği: {app_id!r}")
    if workspace_dir is not None:
        u_dir = Path(workspace_dir) / "_workflows" / app_id
        if u_dir.is_dir():
            app = _read_app_json(u_dir, "custom")
            if app:
                cg = None
                cf = u_dir / "comfy_api.json"
                if cf.is_file():
                    cg = json.loads(cf.read_text(encoding="utf-8"))
                return app, cg
    b_dir = resources.files("studio").joinpath("workflows").joinpath(app_id)
    if b_dir.is_dir():
        app = _read_app_json(b_dir, "builtin")
        if app:
            cg = None
            cf = b_dir.joinpath("comfy_api.json")
            if cf.is_file():
                cg = json.loads(cf.read_text(encoding="utf-8"))
            return app, cg
    raise ProjectError(f"mini-app bulunamadı: {app_id!r}")


def _substitute(value: Any, ctx: dict[str, Any]) -> Any:
    if isinstance(value, str):
        # Tek başına tam yer tutucuysa tipi koru
        m = _TOKEN_RE.fullmatch(value.strip())
        if m and m.group(1) in ctx:
            return ctx[m.group(1)]
        return _TOKEN_RE.sub(lambda mm: str(ctx.get(mm.group(1), "")), value)
    if isinstance(value, list):
        return [_substitute(v, ctx) for v in value]
    if isinstance(value, dict):
        return {k: _substitute(v, ctx) for k, v in value.items()}
    return value


def _unique_id(existing: set[str], base: str) -> str:
    clean = re.sub(r"[^A-Za-z0-9_\-]", "_", base).strip("_") or "app"
    if not clean[0].isalnum():
        clean = "m_" + clean
    clean = clean[:54]
    if clean not in existing:
        existing.add(clean)
        return clean
    n = 2
    while f"{clean}_{n}" in existing:
        n += 1
    out = f"{clean}_{n}"
    existing.add(out)
    return out


def _snap_frames_for_model(model_id: str, duration_s: float) -> int:
    ad = get_adapter(model_id if model_id in ADAPTERS else "ltx25")
    c = ad.MANIFEST["constraints"]
    fps = int(c["fps"])
    raw = max(int(c["min_frames"]), min(int(c["max_frames"]), round(float(duration_s) * fps) + 1))
    step = int(c["frame_step"])
    base = int(c["frame_base"])
    snapped = base + round((raw - base) / step) * step
    return max(int(c["min_frames"]), min(int(c["max_frames"]), snapped))


def _prepare_outpaint_canvas(
    root: Path,
    source_ref: str,
    photo_id: str,
    target_w: int,
    target_h: int,
) -> tuple[str, str]:
    """Mevcut fotoğrafı hedef en/boy oranına (ör. 9:16) yumuşak kenar dolgusuyla yerleştirir + kilit maskesi üretir."""
    src_path = resolve_frame(root, source_ref, "first")
    with Image.open(src_path) as im:
        rgb = im.convert("RGB")
        sw, sh = rgb.size
        # İçine tam sığdır (contain)
        scale = min(target_w / max(1, sw), target_h / max(1, sh))
        nw = max(16, round(sw * scale))
        nh = max(16, round(sh * scale))
        fitted = rgb.resize((nw, nh), Image.LANCZOS)
        # Arka plan olarak bulanık uzatılmış versiyonu koy ki renk/ışık tonu seamless olsun
        bg = rgb.resize((target_w, target_h), Image.BILINEAR).filter(ImageFilter.GaussianBlur(28))
        px = (target_w - nw) // 2
        py = (target_h - nh) // 2
        bg.paste(fitted, (px, py))

        # Kilit maskesi: orijinal görselin iç kısmı beyaz (255), kenarlarda 6px geçiş payı bırak
        mask = Image.new("L", (target_w, target_h), 0)
        inset = max(4, min(14, round(min(nw, nh) * 0.015)))
        inner_w = max(8, nw - 2 * inset)
        inner_h = max(8, nh - 2 * inset)
        white_box = Image.new("L", (inner_w, inner_h), 255)
        mask.paste(white_box, (px + inset, py + inset))

    layout_rel = f"{KEYFRAME_DIR}/{photo_id}_outpaint_layout.png"
    mask_rel = f"{KEYFRAME_DIR}/{photo_id}_outpaint_mask.png"
    for rel, img in ((layout_rel, bg), (mask_rel, mask)):
        dest = root / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(".tmp.png")
        img.save(tmp, "PNG")
        tmp.replace(dest)
    return layout_rel, mask_rel


def apply_miniapp(
    project_dir: str | Path,
    app_id: str,
    inputs: dict[str, Any] | None = None,
    *,
    workspace_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Bir mini-app şablonunu doğrulanmış Photo / Shot / Render kayıtlarına dönüştürüp projeye yazar."""
    root = Path(project_dir)
    ensure_layout(root)
    proj = load_project(root)
    app, comfy_graph = get_miniapp(app_id, workspace_dir=workspace_dir)

    raw_inputs = dict(inputs or {})
    ctx: dict[str, Any] = {}
    missing: list[str] = []
    for field in app.get("inputs", []):
        key = field["key"]
        val = raw_inputs.get(key)
        if val is None or (isinstance(val, str) and not val.strip()):
            if "default" in field and field["default"] is not None:
                val = field["default"]
            elif field.get("required"):
                missing.append(field.get("label") or key)
                continue
            else:
                val = ""
        ctx[key] = val
    if missing:
        raise ProjectError(f"'{app['name']}' için zorunlu alanlar eksik: {', '.join(missing)}")

    # İsteğe bağlı özel yönetmen ayarı
    dir_cfg = director_mod.normalize_director(raw_inputs.get("director") or app.get("director"))

    raw_proj = json.loads((root / PROJECT_FILE).read_text(encoding="utf-8"))
    photos = list(raw_proj.get("photos", []))
    shots = list(raw_proj.get("shots", []))
    renders = list(raw_proj.get("renders", []))

    existing_p = {p["id"] for p in photos}
    existing_s = {s["id"] for s in shots}
    existing_r = {r["id"] for r in renders}

    created_photos: list[str] = []
    created_shots: list[str] = []
    created_renders: list[str] = []
    exported_comfy: str | None = None

    recipe = app.get("recipe") or {}
    rtype = recipe.get("type")

    if rtype == "photos":
        for item in recipe.get("items", []):
            pid = _unique_id(existing_p, str(_substitute(item.get("id_prefix", app_id), ctx)))
            prompt = str(_substitute(item.get("prompt", ""), ctx)).strip()
            item_dir = director_mod.normalize_director(item.get("director") or dir_cfg)
            if item_dir:
                prompt = director_mod.apply_director_prompt(prompt, item_dir, kind="photo")
            layout = _substitute(item.get("layout"), ctx) if item.get("layout") else None
            refs = [r for r in (_substitute(item.get("refs", []), ctx) or []) if r]
            lock = [m for m in (_substitute(item.get("lock", []), ctx) or []) if m]
            p_rec: dict[str, Any] = {
                "id": pid,
                "name": str(_substitute(item.get("name", app["name"]), ctx))[:64],
                "layout": layout or None,
                "refs": refs,
                "prompt": prompt,
            }
            if lock:
                p_rec["lock"] = lock
                if layout:
                    p_rec["restore"] = {"source": layout, "masks": lock, "grain": 0.35}
            if item.get("denoise") is not None:
                p_rec["denoise"] = float(item["denoise"])
            if item.get("variant"):
                p_rec["variant"] = item["variant"]
            if item.get("edit_mode"):
                p_rec["edit_mode"] = item["edit_mode"]
            if item.get("lora"):
                p_rec["lora"] = str(_substitute(item["lora"], ctx))
            if item_dir:
                p_rec["director"] = item_dir
            photos.append(p_rec)
            created_photos.append(pid)

    elif rtype == "outpaint_aspect":
        source_img = str(ctx.get("image") or "")
        aspect = str(ctx.get("target_aspect") or "9:16")
        dims = {"9:16": (768, 1344), "16:9": (1344, 768), "4:5": (896, 1120), "1:1": (1024, 1024)}
        tw, th = dims.get(aspect, (768, 1344))
        pid = _unique_id(existing_p, f"outpaint_{aspect.replace(':', 'x')}")
        layout_rel, mask_rel = _prepare_outpaint_canvas(root, source_img, pid, tw, th)
        prompt = str(_substitute(recipe.get("prompt", ""), ctx)).strip()
        if dir_cfg:
            prompt = director_mod.apply_director_prompt(prompt, dir_cfg, kind="photo")
        p_rec = {
            "id": pid,
            "name": f"Outpaint {aspect} · {Path(source_img).stem}"[:60],
            "layout": layout_rel,
            "refs": [],
            "lock": [mask_rel],
            "restore": {"source": layout_rel, "masks": [mask_rel], "grain": 0.25},
            "prompt": prompt,
            "denoise": 0.96,
            **({"director": dir_cfg} if dir_cfg else {}),
        }
        photos.append(p_rec)
        created_photos.append(pid)

    elif rtype == "shots":
        # Mini-app belirli bir video motoru istiyorsa (or. infinitetalk) veya proje fotograf-ozelse onu ayarla
        req_model = str(_substitute(recipe.get("model", ""), ctx)).strip() if recipe.get("model") else ""
        if req_model and req_model in ADAPTERS:
            raw_proj["model"] = req_model
        elif raw_proj.get("model") not in ADAPTERS:
            raw_proj["model"] = "ltx25"
        video_model = raw_proj["model"]
        model_audio = bool(get_adapter(video_model).MANIFEST.get("audio"))
        for item in recipe.get("items", []):
            sid = _unique_id(existing_s, str(_substitute(item.get("id_prefix", app_id), ctx)))
            prompt = str(_substitute(item.get("prompt", ""), ctx)).strip()
            item_dir = director_mod.normalize_director(item.get("director") or dir_cfg)
            if item_dir:
                prompt = director_mod.apply_director_prompt(prompt, item_dir, kind="video")
            sound = str(_substitute(item.get("sound", ""), ctx)).strip()
            if model_audio and sound:
                prompt = f"{prompt}\n{sound}"
            dur = float(_substitute(item.get("duration_s", 5), ctx) or 5)
            s_rec: dict[str, Any] = {
                "id": sid,
                "name": str(_substitute(item.get("name", app["name"]), ctx))[:64],
                "mode": str(_substitute(item.get("mode", "i2v"), ctx)),
                "length": _snap_frames_for_model(video_model, dur),
                "prompt": prompt,
            }
            for k in ("first", "last", "control", "ref", "mask", "camera_lora", "audio"):
                if item.get(k):
                    v = str(_substitute(item[k], ctx)).strip()
                    if v:
                        s_rec[k] = v
            if isinstance(item.get("post"), dict):
                s_rec["post"] = _substitute(item["post"], ctx)
            if item_dir:
                s_rec["director"] = item_dir
            shots.append(s_rec)
            created_shots.append(sid)

    elif rtype == "render_and_shot":
        scene_name = str(ctx.get("scene") or "").strip()
        if not scene_name:
            raise ProjectError("Blender sahne adı (.blend) gerekli.")
        protect_raw = ctx.get("protect") or "URUN"
        protect = [x.strip() for x in str(protect_raw).split(",") if x.strip()] or ["URUN"]
        cam_preset = str(recipe.get("camera_preset") or ctx.get("camera_preset") or "orbit_360")
        if cam_preset not in director_mod.BLENDER_CAMERA_PRESETS:
            cam_preset = "orbit_360"
        if raw_proj.get("model") not in ADAPTERS:
            raw_proj["model"] = "ltx25"
        video_model = raw_proj["model"]
        dur = float(ctx.get("duration_s") or 5)
        frames = _snap_frames_for_model(video_model, dur)
        fps = int(raw_proj.get("fps") or get_adapter(video_model).MANIFEST["constraints"]["fps"])
        prefix = _unique_id(existing_r, str(ctx.get("prefix") or app_id))
        common = {
            "scene": scene_name,
            "type": "animation",
            "start": 1,
            "end": frames,
            "fps": fps,
            "samples": int(ctx.get("samples") or 48),
            "resolution": "project",
            "camera_preset": cam_preset,
        }
        r_depth = f"{prefix}_depth"
        r_mask = f"{prefix}_mask"
        r_beauty = f"{prefix}_beauty"
        r_shadow = f"{prefix}_shadow"
        for rid in (r_depth, r_mask, r_beauty, r_shadow):
            existing_r.add(rid)
        renders.extend([
            {"id": r_depth, "pass": "depth", **common},
            {"id": r_mask, "pass": "mask", "protect": protect, **common},
            {"id": r_beauty, "pass": "beauty", **common},
            {"id": r_shadow, "pass": "shadow", "protect": protect, **common},
        ])
        created_renders.extend([r_depth, r_mask, r_beauty, r_shadow])

        sid = _unique_id(existing_s, f"s_{prefix}")
        prompt = str(_substitute(recipe.get("prompt", ""), ctx)).strip()
        if dir_cfg:
            prompt = director_mod.apply_director_prompt(prompt, dir_cfg, kind="video")
        ref_img = str(ctx.get("ref") or "").strip()
        s_rec: dict[str, Any] = {
            "id": sid,
            "name": f"{app['name']} ({cam_preset})"[:64],
            "mode": "control",
            "length": frames,
            "control": f"{CONTROL_DIR}/{r_depth}.mp4",
            **({"ref": ref_img} if ref_img else {}),
            "composite": {
                "beauty": f"05_outputs/blender/{r_beauty}.mp4",
                "mask": f"{CONTROL_DIR}/{r_mask}.mp4",
                "shadow": f"05_outputs/blender/{r_shadow}.mp4",
                "shadow_strength": 0.65,
                "grain": 0.35,
                "temporal_smooth": 0.72,
                "relight": True,
            },
            "prompt": prompt,
            **({"director": dir_cfg} if dir_cfg else {}),
        }
        shots.append(s_rec)
        created_shots.append(sid)

    elif rtype == "comfy":
        if not comfy_graph:
            raise ProjectError(f"'{app_id}' için comfy_api.json bulunamadı.")
        filled = _substitute(comfy_graph, ctx)
        out_rel = f"05_outputs/logs/comfy_{app_id}.json"
        out_abs = root / out_rel
        out_abs.parent.mkdir(parents=True, exist_ok=True)
        out_abs.write_text(json.dumps(filled, ensure_ascii=False, indent=2), encoding="utf-8")
        exported_comfy = out_rel

    else:
        raise ProjectError(f"desteklenmeyen mini-app tarif türü: {rtype!r}")

    if rtype != "comfy":
        raw_proj["photos"] = photos
        raw_proj["shots"] = shots
        raw_proj["renders"] = renders
        Project.model_validate(raw_proj)
        tmp = root / (PROJECT_FILE + ".tmp")
        tmp.write_text(json.dumps(raw_proj, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(root / PROJECT_FILE)

    return {
        "app_id": app_id,
        "app_name": app["name"],
        "created_photos": created_photos,
        "created_shots": created_shots,
        "created_renders": created_renders,
        "exported_comfy": exported_comfy,
        "target_tab": "shots" if created_shots else "photos" if created_photos else "scenes",
    }
