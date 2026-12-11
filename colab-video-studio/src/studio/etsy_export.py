"""Tek tikla Etsy ilan paketi disa aktarici: fotograflar (4:5 + 1:1 sRGB <=10 MB) + listing videosu (<=15 sn) + ZIP."""
from __future__ import annotations

import io
import json
import shutil
import subprocess
import time
import zipfile
from pathlib import Path
from typing import Optional

from . import edit as edit_mod
from . import etsy_prep
from .project import DELIVER_DIR, KEYFRAME_DIR, RENDER_DIR, ProjectError, load_project

ETSY_PACK_DIR = "05_outputs/etsy_pack"
ETSY_MAX_IMAGE_BYTES = 10 * 1024 * 1024        # 10 MB Etsy gorsel ust siniri
ETSY_MIN_LONG_EDGE = 2000                      # Etsy onerilen en az 2000 px
ETSY_MAX_VIDEO_S = 15.0                        # Etsy listing video ust siniri (15 sn)
ETSY_MAX_VIDEO_BYTES = 100 * 1024 * 1024       # 100 MB Etsy video ust siniri


def _save_srgb_jpeg(img, dst: Path, max_bytes: int = ETSY_MAX_IMAGE_BYTES) -> dict:
    """Gorseli sRGB JPEG olarak kaydeder; 10 MB ustundeyse kaliteyi kademeli indirerek sinir icinde tutar."""
    rgb = img.convert("RGB")
    chosen_q = 93
    buf = b""
    for q in (93, 90, 86, 82, 76, 70):
        bio = io.BytesIO()
        rgb.save(bio, format="JPEG", quality=q, optimize=True, progressive=True)
        buf = bio.getvalue()
        chosen_q = q
        if len(buf) <= max_bytes:
            break
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp.jpg")
    tmp.write_bytes(buf)
    tmp.replace(dst)
    return {
        "file": dst.name,
        "width": rgb.width,
        "height": rgb.height,
        "bytes": len(buf),
        "quality": chosen_q,
        "etsy_ok": len(buf) <= max_bytes and max(rgb.width, rgb.height) >= ETSY_MIN_LONG_EDGE,
    }


def _center_square(img):
    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    return img.crop((left, top, left + side, top + side))


def _probe_video(path: Path) -> Optional[dict]:
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        return None
    try:
        cp = subprocess.run(
            [ffprobe, "-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height,codec_name",
             "-of", "json", str(path)],
            capture_output=True, text=True, timeout=30,
        )
        if cp.returncode != 0:
            return None
        data = json.loads(cp.stdout or "{}")
        dur = float((data.get("format") or {}).get("duration") or 0.0)
        streams = data.get("streams") or []
        v = next((s for s in streams if s.get("width")), {})
        has_audio = any(s.get("codec_type") == "audio" for s in streams)
        return {"duration": round(dur, 2), "width": int(v.get("width") or 0), "height": int(v.get("height") or 0),
                "codec": v.get("codec_name"), "has_audio": has_audio}
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def _pick_project_video(pdir: Path) -> Optional[Path]:
    final_dir = pdir / edit_mod.FINAL_DIR
    if final_dir.is_dir():
        mp4s = sorted(final_dir.glob("*.mp4"), key=lambda p: p.stat().st_mtime, reverse=True)
        if mp4s:
            etsy_vids = [p for p in mp4s if "__etsy__" in p.name]
            if etsy_vids:
                return etsy_vids[0]
            non_social = [p for p in mp4s if "__social__" not in p.name]
            return non_social[0] if non_social else mp4s[0]
    render_dir = pdir / RENDER_DIR
    if render_dir.is_dir():
        mp4s = sorted(
            [p for p in render_dir.glob("*.mp4") if not p.name.endswith("__raw.mp4")],
            key=lambda p: p.stat().st_mtime, reverse=True,
        )
        if mp4s:
            return mp4s[0]
    return None


def export_etsy_pack(
    project_dir: str | Path,
    *,
    include_square: bool = True,
    include_video: bool = True,
    make_zip: bool = True,
    max_video_s: float = ETSY_MAX_VIDEO_S,
) -> dict:
    """Projenin hazir fotograf ve videolarini Etsy ilan standartlarinda teslim paketine cikarir."""
    from PIL import Image, ImageOps

    pdir = Path(project_dir).resolve()
    project = load_project(pdir)
    from . import photo as photo_mod, spec_store
    try:
        spec_store.prune_deliverables(pdir, project)
    except OSError:
        pass

    pack_name = f"{project.project}_etsy_pack"
    pack_root = pdir / ETSY_PACK_DIR / pack_name
    if pack_root.exists():
        shutil.rmtree(pack_root)
    pack_root.mkdir(parents=True, exist_ok=True)

    photos_out: list[dict] = []
    warnings: list[str] = []

    # 1) Fotograflari topla: once project.photos sirasiyla teslimlik JPG (gerekliyse) veya uretilmis PNG; yoksa DELIVER_DIR
    seen_sources: list[tuple[str, Path]] = []
    for ph in project.photos:
        deliv = pdir / DELIVER_DIR / f"{ph.id}.jpg"
        kf = pdir / KEYFRAME_DIR / f"{ph.id}.png"
        if photo_mod.deliverable_needed(ph) and deliv.is_file():
            seen_sources.append((ph.id, deliv))
        elif kf.is_file():
            seen_sources.append((ph.id, kf))
    if not seen_sources and (pdir / DELIVER_DIR).is_dir():
        for f in sorted((pdir / DELIVER_DIR).iterdir()):
            if f.is_file() and f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"):
                seen_sources.append((f.stem, f))
    if not seen_sources and (pdir / KEYFRAME_DIR).is_dir():
        for f in sorted((pdir / KEYFRAME_DIR).iterdir()):
            if f.is_file() and f.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp"):
                seen_sources.append((f.stem, f))

    for idx, (pid, src) in enumerate(seen_sources, 1):
        with Image.open(src) as raw_im:
            im = ImageOps.exif_transpose(raw_im)
            info = _save_srgb_jpeg(im, pack_root / f"{idx:02d}_{pid}.jpg")
            info["id"] = pid
            info["source"] = str(src.relative_to(pdir).as_posix())
            if max(info["width"], info["height"]) < ETSY_MIN_LONG_EDGE:
                warnings.append(f"{info['file']}: en uzun kenar {max(info['width'], info['height'])}px (<2000px Etsy önerisi; upscale=2 önerilir)")
            photos_out.append(info)
            if include_square and idx == 1 and im.width != im.height:
                sq = _save_srgb_jpeg(_center_square(im), pack_root / f"00_{pid}_cover_1x1.jpg")
                sq["id"] = f"{pid}_1x1"
                sq["source"] = info["source"]
                photos_out.insert(0, sq)

    # 2) Listing videosu (varsa)
    video_out: Optional[dict] = None
    if include_video:
        vid_src = _pick_project_video(pdir)
        if vid_src and vid_src.is_file():
            dst_vid = pack_root / f"video_{project.project}_etsy.mp4"
            meta = _probe_video(vid_src)
            trimmed = False
            muted = bool(meta and not meta.get("has_audio"))
            ffmpeg = shutil.which("ffmpeg")
            if meta and meta["duration"] > max_video_s + 0.25 and ffmpeg:
                cp = subprocess.run(
                    [ffmpeg, "-y", "-v", "error", "-i", str(vid_src), "-t", f"{max_video_s:.2f}",
                     "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
                     "-an", "-movflags", "+faststart", str(dst_vid)],
                    capture_output=True, text=True, timeout=180,
                )
                if cp.returncode == 0 and dst_vid.is_file():
                    trimmed = True
                    muted = True
                    meta = _probe_video(dst_vid)
            elif ffmpeg and (meta is None or meta.get("has_audio", True)):
                cp = subprocess.run(
                    [ffmpeg, "-y", "-v", "error", "-i", str(vid_src),
                     "-c:v", "copy", "-an", "-movflags", "+faststart", str(dst_vid)],
                    capture_output=True, text=True, timeout=120,
                )
                if cp.returncode == 0 and dst_vid.is_file():
                    muted = True
                    meta = _probe_video(dst_vid)
            if not dst_vid.is_file():
                shutil.copy2(vid_src, dst_vid)
                if meta and meta.get("has_audio"):
                    warnings.append(f"{dst_vid.name}: Etsy ilan videosu sessiz olmalıdır (ses kaldırmak için ffmpeg gerekli)")
            v_bytes = dst_vid.stat().st_size
            if v_bytes > ETSY_MAX_VIDEO_BYTES:
                warnings.append(f"{dst_vid.name}: {v_bytes / 1e6:.1f} MB (>100 MB Etsy video sınırı)")
            if meta and meta["duration"] > max_video_s + 0.5:
                warnings.append(f"{dst_vid.name}: {meta['duration']:.1f} sn (>15 sn Etsy video sınırı; kırpma için ffmpeg gerekli)")
            video_out = {
                "file": dst_vid.name,
                "source": str(vid_src.relative_to(pdir).as_posix()),
                "bytes": v_bytes,
                "trimmed_to_etsy_limit": trimmed,
                "muted": bool(muted or (meta and not meta.get("has_audio"))),
                **(meta or {}),
            }

    if not photos_out and video_out is None:
        raise ProjectError("Etsy paketi için üretilmiş fotoğraf veya video bulunamadı.")

    # 3) 230 px Etsy mobil önizleme iletişim sayfası (Master Rehber Bölüm 7.1)
    mobile_qc_info: Optional[dict] = None
    if photos_out:
        try:
            thumbs = []
            for p_meta in photos_out:
                p_file = pack_root / p_meta["file"]
                if p_file.is_file():
                    m_info, th = etsy_prep._analyze_mobile_thumb(p_file, thumb_px=230)
                    thumbs.append((p_meta["id"], th, m_info))
            if thumbs:
                sheet = etsy_prep.render_mobile_contact_sheet(thumbs, thumb_px=230)
                sheet_dst = pack_root / "00_MOBILE_230PX_QC.jpg"
                sheet.save(sheet_dst, format="JPEG", quality=92)
                mobile_qc_info = {
                    "file": sheet_dst.name,
                    "thumb_px": 230,
                    "mean_score": round(sum(t[2]["score"] for t in thumbs) / len(thumbs), 1),
                    "items": [{"id": t[0], "score": t[2]["score"], "verdict": t[2]["verdict"], "issues": t[2]["issues"]} for t in thumbs],
                }
        except Exception:  # noqa: BLE001 - istege bagli QC kanit sayfasi
            pass

    manifest = {
        "project": project.project,
        "exported_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "photos": photos_out,
        "video": video_out,
        "mobile_230px_qc": mobile_qc_info,
        "warnings": warnings,
    }
    (pack_root / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    lines = [
        f"Etsy İlan Teslim Paketi — {project.project}",
        f"Tarih: {manifest['exported_at']}",
        "",
        f"Fotoğraflar ({len(photos_out)}):",
        *[f"  - {p['file']} ({p['width']}×{p['height']}, {p['bytes'] / 1e6:.2f} MB)" for p in photos_out],
    ]
    if video_out:
        lines += [
            "",
            f"Video: {video_out['file']} ({video_out.get('width', '?')}×{video_out.get('height', '?')}, "
            f"{video_out.get('duration', '?')} sn, {video_out['bytes'] / 1e6:.2f} MB)",
        ]
    if warnings:
        lines += ["", "Uyarılar:"] + [f"  * {w}" for w in warnings]
    (pack_root / "ETSY_CHECKLIST.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")

    zip_rel: Optional[str] = None
    if make_zip:
        zip_path = pdir / ETSY_PACK_DIR / f"{pack_name}.zip"
        tmp_zip = zip_path.with_suffix(".tmp.zip")
        with zipfile.ZipFile(tmp_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for f in sorted(pack_root.iterdir()):
                if f.is_file():
                    zf.write(f, arcname=f"{pack_name}/{f.name}")
        tmp_zip.replace(zip_path)
        zip_rel = str(zip_path.relative_to(pdir).as_posix())

    return {
        "dir": str(pack_root.relative_to(pdir).as_posix()),
        "abs_dir": str(pack_root),
        "zip": zip_rel,
        "abs_zip": str(pdir / zip_rel) if zip_rel else None,
        "photo_count": len(photos_out),
        "has_video": video_out is not None,
        "photos": photos_out,
        "video": video_out,
        "warnings": warnings,
    }
