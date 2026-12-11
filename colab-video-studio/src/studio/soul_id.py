"""Soul ID Karşılığı: Karakter & Marka Kimlik Kilidi (Turnaround Sheet + Colab A100 LoRA Eğiticisi).

Higgsfield Soul ID deneyimini %100 yerel sahiplik ve açık-ağırlıklı modellerle sunar:
  1. Tek-Tık Turnaround Sheet: Tek bir referans fotoğraftan 4 tutarlı açı (ön, 3/4, yan profil,
     yakın plan veya ürün için 3/4, tepeden, yan, makro) üreten FLUX 3 Klein / Qwen-Image-Edit
     proje akışını 0 CU hazırlar; üretildikten sonra tek tıkla `_library` yuvalarına aktarır.
  2. Colab A100 Hızlı LoRA Eğitim Kiti: Varlığın 4–20 referans fotoğrafından otomatik
     `trigger_word` altyazılı veri seti (`dataset/`), `ai-toolkit` YAML yapılandırması ve
     `run_colab_lora.py` betiği oluşturur (~10–15 dk A100); eğitilen `.safetensors` dosyasını
     doğrudan varlığın `soul_identity` profiline bağlar.
  3. Scene Builder + Photo Otomatik Enjeksiyon: Soul ID bağlı varlık sahnede seçildiğinde
     `trigger_word` prompta, `.safetensors` LoRA dosyası da FLUX 3 / Qwen-Image-Edit grafına
     otomatik eklenir.
"""
from __future__ import annotations

import json
import re
import shutil
from datetime import datetime, timezone
from importlib import resources
from pathlib import Path
from typing import Any

from .library import AssetLibrary, LibraryError, slugify_text
from .project import KEYFRAME_DIR, PROJECT_FILE, Project, ProjectError, ensure_layout, load_project

TURNAROUND_VIEWS: dict[str, list[dict[str, str]]] = {
    "characters": [
        {
            "id": "turn_front",
            "slot": "front",
            "label": "Ön Portre (Front)",
            "edit_mode": "multi_angle",
            "prompt": (
                "Clean neutral studio turnaround sheet view of {trigger}{anchor} matching <ref_image_0>: "
                "straight-on front-facing view, relaxed natural posture with empty hands resting naturally at sides, "
                "plain light gray seamless backdrop, even softbox lighting, exact same face, hair, clothing, colors, and proportions."
            ),
        },
        {
            "id": "turn_34",
            "slot": "three_quarter",
            "label": "Üç Çeyrek Açı (3/4)",
            "edit_mode": "multi_angle",
            "prompt": (
                "<mva> Rotate the camera 45 degrees to the left around {trigger}{anchor} from <ref_image_0>: "
                "clean three-quarter turnaround angle, plain light gray studio backdrop, even softbox lighting, "
                "preserving exact face identity, hairstyle, wardrobe, and natural proportions."
            ),
        },
        {
            "id": "turn_side",
            "slot": "side",
            "label": "Yan Profil (Side Profile)",
            "edit_mode": "multi_angle",
            "prompt": (
                "<mva> Rotate the camera 90 degrees to the left around {trigger}{anchor} from <ref_image_0>: "
                "clean 90-degree side profile view, plain light gray studio backdrop, even softbox lighting, "
                "exact same facial silhouette, hair, and outfit details."
            ),
        },
        {
            "id": "turn_closeup",
            "slot": "face_closeup",
            "label": "Yüz & Doku Yakın Plan",
            "edit_mode": "multi_angle",
            "prompt": (
                "<mva> Move the camera into a crisp close-up portrait of {trigger}{anchor} from <ref_image_0>: "
                "intimate head-and-shoulders framing, authentic skin texture, exact eye color, hair strands, "
                "and collar fabric detail under clean balanced studio light."
            ),
        },
    ],
    "products": [
        {
            "id": "turn_hero",
            "slot": "other",
            "label": "3/4 Vitrin Açısı",
            "edit_mode": "multi_angle",
            "prompt": (
                "<mva> Rotate the camera 45 degrees around {trigger}{anchor} from <ref_image_0>: "
                "clean three-quarter commercial product studio angle on neutral light gray surface, "
                "exact printed artwork, label typography, colors, and proportions."
            ),
        },
        {
            "id": "turn_top",
            "slot": "artwork",
            "label": "Tepeden Kuş Bakışı (90°)",
            "edit_mode": "multi_angle",
            "prompt": (
                "<mva> Turn the camera to a crisp 90-degree overhead flat-lay view of {trigger}{anchor} from <ref_image_0>: "
                "straight top-down commercial studio view, zero lens distortion, exact artwork and edges."
            ),
        },
        {
            "id": "turn_side",
            "slot": "packaging",
            "label": "Yan & Kalınlık Açısı",
            "edit_mode": "multi_angle",
            "prompt": (
                "<mva> Rotate the camera 90 degrees to the side of {trigger}{anchor} from <ref_image_0>: "
                "clean side elevation showing physical depth, material thickness, and packaging edges on neutral studio surface."
            ),
        },
        {
            "id": "turn_macro",
            "slot": "surface_closeup",
            "label": "Yüzey & Baskı Makro",
            "edit_mode": "multi_angle",
            "prompt": (
                "<mva> Move the camera into an intimate macro close-up of {trigger}{anchor} from <ref_image_0>: "
                "sharp tactile surface grain, print fidelity, and finely cut edges under neutral diffused studio light."
            ),
        },
    ],
}

_TARGET_BASE_MODEL = {
    "flux3_klein": "black-forest-labs/flux-3-image-klein-comfy",
    "flux2_dev": "black-forest-labs/FLUX.2-dev",
    "qwen_edit": "Comfy-Org/Qwen-Image-Edit",
    "wan22": "Wan-AI/Wan2.2-I2V-A14B",
    "ltx25": "Lightricks/LTX-2.5",
}


def default_trigger_word(asset: dict) -> str:
    slug = slugify_text(asset.get("name") or asset.get("id") or "subject", 20).replace("-", "_")
    prefix = "sks" if asset.get("category") == "characters" else "prd"
    return f"{prefix}_{slug}"


def prepare_turnaround_sheet(
    library: AssetLibrary,
    workspace_root: Path,
    asset_id: str,
    *,
    project_name: str | None = None,
    ref_id: str | None = None,
    model: str = "flux3_klein",
    trigger_word: str | None = None,
) -> dict[str, Any]:
    """Tek bir varlık referansından 4 tutarlı Turnaround Sheet fotoğrafı içeren projeyi 0 CU hazırlar."""
    asset = library.get_asset(asset_id)
    img_refs = [r for r in asset.get("references", []) if r.get("kind") == "image" and r.get("exists")]
    if not img_refs:
        raise LibraryError(f"'{asset['name']}' varlığında en az bir görsel referansı olmalı.", 400)

    chosen = next((r for r in img_refs if r["id"] == ref_id), None) if ref_id else None
    if chosen is None and asset.get("default_ref_id"):
        chosen = next((r for r in img_refs if r["id"] == asset["default_ref_id"]), None)
    if chosen is None:
        chosen = img_refs[0]

    if model not in ("flux3_klein", "qwen_edit", "flux2_dev"):
        model = "flux3_klein"

    pname = (project_name or f"soul_{slugify_text(asset['name'], 26)}").strip()
    pname = re.sub(r"[^A-Za-z0-9_\-]", "_", pname)[:56]
    if not pname or not pname[0].isalnum():
        pname = f"soul_{asset_id}"

    pdir = (workspace_root / pname).resolve()
    ensure_layout(pdir)
    if not (pdir / PROJECT_FILE).is_file():
        init_proj = {
            "project": pname,
            "model": model,
            "width": 1024,
            "height": 1024,
            "shots": [],
            "renders": [],
            "photos": [],
            "notes": f"Soul ID Turnaround Sheet: {asset['name']} ({asset_id})",
        }
        Project.model_validate(init_proj)
        (pdir / PROJECT_FILE).write_text(json.dumps(init_proj, ensure_ascii=False, indent=2), encoding="utf-8")

    copied = library.copy_ref_to_project(asset_id, chosen["id"], pdir, pname, "04_assets/references")
    ref_rel = copied["path"]

    soul = dict(asset.get("soul_identity") or {})
    trig = (trigger_word or soul.get("trigger_word") or default_trigger_word(asset)).strip()
    vc = asset.get("visual_characteristics") or {}
    anchor_raw = (vc.get("identity_anchor") or asset.get("description") or asset["name"]).strip()
    trig_prefix = f"{trig}, " if trig else ""

    views = TURNAROUND_VIEWS["characters"] if asset["category"] == "characters" else TURNAROUND_VIEWS["products"]

    raw = json.loads((pdir / PROJECT_FILE).read_text(encoding="utf-8"))
    photos = list(raw.get("photos") or [])
    existing = {p["id"] for p in photos}
    created_ids: list[str] = []

    for idx, v in enumerate(views):
        pid = v["id"]
        if pid in existing:
            n = 2
            while f"{pid}_{n}" in existing:
                n += 1
            pid = f"{pid}_{n}"
        existing.add(pid)
        prompt = v["prompt"].format(trigger=trig_prefix, anchor=anchor_raw)
        if model != "qwen_edit":
            prompt = re.sub(r"^\s*<mva>\s*", "", prompt)
        rec: dict[str, Any] = {
            "id": pid,
            "name": f"{asset['name']} · {v['label']}"[:64],
            "layout": ref_rel,
            "refs": [],
            "prompt": prompt,
            "seed": 1042 + idx * 17,
        }
        if model == "qwen_edit":
            rec["edit_mode"] = v["edit_mode"]
        photos.append(rec)
        created_ids.append(pid)

    raw["photos"] = photos
    Project.model_validate(raw)
    tmp = pdir / (PROJECT_FILE + ".tmp")
    tmp.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(pdir / PROJECT_FILE)

    # Varlığın soul_identity alanını güncelle
    soul.update(trigger_word=trig, turnaround_project=pname)
    updated_asset = library.update_asset(asset_id, {"soul_identity": soul})

    return {
        "asset_id": asset_id,
        "project": pname,
        "model": raw["model"],
        "trigger_word": trig,
        "photo_ids": created_ids,
        "source_ref": ref_rel,
        "asset": updated_asset,
    }


def import_turnaround_to_library(
    library: AssetLibrary,
    workspace_root: Path,
    asset_id: str,
    project_name: str | None = None,
) -> dict[str, Any]:
    """Turnaround projesinde üretilmiş kareleri (04_assets/keyframes/turn_*.png) varlığın ilgili yuvalarına aktarır."""
    asset = library.get_asset(asset_id)
    soul = asset.get("soul_identity") or {}
    pname = (project_name or soul.get("turnaround_project") or "").strip()
    if not pname:
        raise LibraryError("Bu varlık için tanımlı bir Turnaround projesi yok.", 400)
    pdir = (workspace_root / pname).resolve()
    proj = load_project(pdir)

    views = TURNAROUND_VIEWS["characters"] if asset["category"] == "characters" else TURNAROUND_VIEWS["products"]
    slot_by_prefix = {v["id"]: (v["slot"], v["label"]) for v in views}
    imported: list[dict[str, str]] = []
    missing: list[str] = []

    for ph in proj.photos:
        kf = pdir / KEYFRAME_DIR / f"{ph.id}.png"
        if not kf.is_file():
            missing.append(ph.id)
            continue
        matched = next(((sl, lb) for pref, (sl, lb) in slot_by_prefix.items() if ph.id.startswith(pref)), ("other", ph.name or ph.id))
        slot, label = matched
        library.add_reference_from_path(asset_id, kf, slot=slot, caption=f"Soul Turnaround · {label}", dedupe_sha=False)
        imported.append({"photo_id": ph.id, "slot": slot, "file": str(kf.name)})

    return {
        "asset_id": asset_id,
        "project": pname,
        "imported": imported,
        "missing": missing,
        "asset": library.get_asset(asset_id),
    }


def prepare_lora_training_kit(
    library: AssetLibrary,
    asset_id: str,
    *,
    trigger_word: str | None = None,
    target: str = "flux3_klein",
    steps: int = 800,
    rank: int = 16,
    lr: float = 1e-4,
) -> dict[str, Any]:
    """Varlığın referans fotoğraflarından Colab A100 `ai-toolkit` LoRA eğitim kitini (0 CU) hazırlar."""
    asset = library.get_asset(asset_id)
    if target not in _TARGET_BASE_MODEL:
        raise LibraryError(f"desteklenmeyen LoRA hedef modeli: {target!r}", 400)

    asset_dir = library.root / asset["category"] / asset_id
    kit_dir = asset_dir / "lora_kit"
    ds_dir = kit_dir / "dataset"
    ds_dir.mkdir(parents=True, exist_ok=True)

    soul = dict(asset.get("soul_identity") or {})
    trig = (trigger_word or soul.get("trigger_word") or default_trigger_word(asset)).strip()
    if not trig:
        trig = default_trigger_word(asset)
    vc = asset.get("visual_characteristics") or {}
    anchor = (vc.get("identity_anchor") or asset.get("description") or asset["name"]).strip()

    # Eski dataset dosyalarını temizle, güncel referansları kopyala + altyazı (.txt) yaz
    for old in ds_dir.iterdir():
        if old.is_file():
            old.unlink()

    img_refs = [r for r in asset.get("references", []) if r.get("kind") == "image" and r.get("exists")]
    if not img_refs:
        raise LibraryError(f"'{asset['name']}' varlığında LoRA eğitimi için görsel referansı yok.", 400)

    count = 0
    for idx, r in enumerate(img_refs, 1):
        src = asset_dir / r["file"]
        if not src.is_file():
            continue
        dst_img = ds_dir / f"{idx:03d}{src.suffix.lower()}"
        shutil.copy2(src, dst_img)
        cap_parts = [trig]
        if anchor:
            cap_parts.append(anchor)
        if r.get("caption"):
            cap_parts.append(r["caption"].strip())
        elif r.get("slot") and r["slot"] != "other":
            cap_parts.append(r["slot"].replace("_", " "))
        (ds_dir / f"{idx:03d}.txt").write_text(", ".join(cap_parts), encoding="utf-8")
        count += 1

    steps_i = max(200, min(4000, int(steps)))
    rank_i = max(4, min(64, int(rank)))
    lora_name = f"{slugify_text(trig, 32)}_{target}_lora"
    base_repo = _TARGET_BASE_MODEL[target]

    yaml_text = f"""# Colab Video Studio — Soul ID LoRA Eğitim Yapılandırması (ostris/ai-toolkit)
job: extension
config:
  name: "{lora_name}"
  process:
    - type: sd_trainer
      training_folder: "/content/studio_lora/output"
      device: cuda:0
      trigger_word: "{trig}"
      network:
        type: lora
        linear: {rank_i}
        linear_alpha: {rank_i}
      save:
        dtype: float16
        save_every: {max(200, steps_i // 2)}
        max_step_saves_to_keep: 2
      datasets:
        - folder_path: "/content/studio_lora/dataset"
          caption_ext: "txt"
          resolution: [768, 1024]
          shuffle_tokens: false
          cache_latents_to_disk: true
      train:
        batch_size: 1
        steps: {steps_i}
        gradient_accumulation_steps: 1
        train_unet: true
        train_text_encoder: false
        cache_text_embeddings: true
        gradient_checkpointing: true
        noise_scheduler: flowmatch
        optimizer: adamw8bit
        lr: {lr}
        dtype: bf16
      model:
        name_or_path: "{base_repo}"
        quantize: true
        low_vram: true
"""
    cfg_path = kit_dir / "train_config.yaml"
    cfg_path.write_text(yaml_text, encoding="utf-8")

    trainer_src = resources.files("studio").joinpath("remote/lora_trainer.py").read_text(encoding="utf-8")
    script_path = kit_dir / "run_colab_lora.py"
    script_path.write_text(trainer_src, encoding="utf-8")

    soul.update(trigger_word=trig, lora_target=target)
    updated_asset = library.update_asset(asset_id, {"soul_identity": soul})

    warnings: list[str] = []
    if count < 4:
        warnings.append(
            f"Şu an {count} görsel var; güçlü Soul ID kimlik kilidi için önce '4-Açılı Turnaround Sheet' üretip "
            "en az 4–8 farklı açıyı kütüphaneye aktarman önerilir."
        )

    est_minutes = round(max(5.0, steps_i / 80.0), 1)
    est_cu = round(est_minutes / 60.0 * 4.20, 2)  # L4 24GB ~4.20 CU/saat (cache_latents + cache_text_embeddings)
    return {
        "asset_id": asset_id,
        "kit_dir": str(kit_dir),
        "dataset_dir": str(ds_dir),
        "config_path": str(cfg_path),
        "script_path": str(script_path),
        "image_count": count,
        "trigger_word": trig,
        "target": target,
        "lora_name": f"{lora_name}.safetensors",
        "steps": steps_i,
        "rank": rank_i,
        "est_minutes": est_minutes,
        "est_cu": est_cu,
        "warnings": warnings,
        "asset": updated_asset,
    }


def attach_lora_to_asset(
    library: AssetLibrary,
    asset_id: str,
    *,
    lora_file: str,
    trigger_word: str | None = None,
    strength: float = 0.85,
    target: str | None = None,
) -> dict[str, Any]:
    """Eğitilmiş bir `.safetensors` Soul ID LoRA dosyasını kütüphane varlığına bağlar."""
    asset = library.get_asset(asset_id)
    raw_val = (lora_file or "").strip()
    if not raw_val:
        raise LibraryError("LoRA dosya adı veya yolu gerekli.", 400)
    if not raw_val.lower().endswith(".safetensors"):
        raise LibraryError("LoRA dosyası '.safetensors' uzantılı olmalıdır.", 400)

    src_p = Path(raw_val).expanduser()
    stored_name = src_p.name
    if src_p.is_file():
        loras_dir = library.root / asset["category"] / asset_id / "loras"
        loras_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src_p, loras_dir / stored_name)

    soul = dict(asset.get("soul_identity") or {})
    soul["lora_file"] = stored_name
    soul["lora_strength"] = max(0.0, min(2.0, float(strength)))
    if trigger_word is not None and trigger_word.strip():
        soul["trigger_word"] = trigger_word.strip()
    elif not soul.get("trigger_word"):
        soul["trigger_word"] = default_trigger_word(asset)
    if target and target in _TARGET_BASE_MODEL:
        soul["lora_target"] = target
    soul["trained_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    updated = library.update_asset(asset_id, {"soul_identity": soul})
    return {"asset_id": asset_id, "lora_file": stored_name, "soul_identity": updated["soul_identity"], "asset": updated}
