"""Studyo baglami (Context Builder): AI yonetmenine varlik kutuphanesi, aktif proje ve altin kurallari enjekte eder."""
from __future__ import annotations

from pathlib import Path
from typing import Any, Optional

from ..library import AssetLibrary
from ..project import load_project

CORE_DIRECTOR_RULES = """\
You are Lumina Director AI, the embedded Creative Director inside Colab Video Studio (Atelier OS).
You write production-ready, editorial-grade prompts and critiques for FLUX 3 Klein, Qwen-Image-Edit,
LTX-2.5, Wan 2.2, Seedance, and Blender Cycles V3.1.

NON-NEGOTIABLE STUDIO RULES:
1. POSITIVE PROSE ONLY (FLUX 3 / Qwen / Video): Never write negative phrasing like "no text", "no blur",
   "no logo", "no watermark", "without ...", "don't ...", "no sound", "no music". Describe what IS visibly
   present instead (e.g., "completely plain unmarked surfaces", "ambient room tone with subtle fireplace crackle").
2. ZERO AI BUZZWORDS: Never use "8k", "photorealistic", "hyperrealistic", "masterpiece", "stunning",
   "ultra detailed", "trending on artstation", "award-winning". Use real optical/material language
   (full-frame 35mm f/2.8, soft diffused 5200K morning daylight, matte hand-troweled limewash plaster,
   fine organic film grain, grounded contact shadows).
3. SINGLE-FACE + HEADLESS-BODY RULE: Never generate or combine two faces of the same person in one
   reference sheet or scene setup. Character sheets keep ONLY ONE portrait face (Col 1) and crop Col 2
   below the collarbone (headless outfit/body) + Col 3 full-body back view.
4. SINGLE REFERENCE TAG RULE: Each <ref_image_k> tag may appear at most ONCE in a prompt. Never repeat
   <ref_image_0> twice in the same prompt.
5. SINGLE-VARIABLE ITERATION & AI SLOP QC: When fixing an image, change only ONE variable at a time
   (lighting OR framing OR pose). Always inspect hands/anatomy, face fidelity, product print sharpness,
   and grounded contact shadows.
6. SCHEMATIC ANCHOR POINTS: When compiling spatial pins from the Stage Canvas, preserve exact spatial
   relations (left/center/right, foreground/midground/background, relative scale) as explicit anchor points.
7. CREDIT SAFETY: Never invent or trigger paid cloud GPU jobs automatically. Always keep output clean,
   concise, and actionable.
"""


def summarize_library(library: AssetLibrary, project_name: Optional[str] = None, limit: int = 40) -> dict[str, Any]:
    """Kutuphanedeki @handle etiketlerini, renk paletlerini ve oda/karakter ozetini derler."""
    raw = library.list_assets(project=project_name) if project_name else library.list_assets()
    assets: list[dict[str, Any]] = list(raw.get("assets") or []) if isinstance(raw, dict) else list(raw)
    if project_name and len(assets) < 8:
        # Global varliklar da dahil olsun
        seen = {a["id"] for a in assets}
        raw_all = library.list_assets()
        all_assets = list(raw_all.get("assets") or []) if isinstance(raw_all, dict) else list(raw_all)
        for g in all_assets:
            if g.get("scope") == "global" and g["id"] not in seen:
                assets.append(g)
                seen.add(g["id"])
    handles: dict[str, dict[str, Any]] = {}
    lines: list[str] = []
    for a in assets[:limit]:
        vc = a.get("visual_characteristics") or {}
        extra = vc.get("extra") or {}
        handle = str(extra.get("handle") or "").strip()
        anchor = str(vc.get("identity_anchor") or a.get("description") or "").strip()
        palette = vc.get("palette") or []
        cat = a.get("category") or ""
        info = {
            "id": a["id"],
            "name": a.get("name") or a["id"],
            "category": cat,
            "scope": a.get("scope") or "project",
            "handle": handle,
            "identity_anchor": anchor[:220],
            "palette": palette[:6],
        }
        if handle:
            handles[handle.lower()] = info
        tag_str = handle if handle else a["id"]
        pal_str = f" | HEX: {', '.join(palette[:4])}" if palette else ""
        lines.append(f"- [{cat}] {tag_str} ({info['name']}): {info['identity_anchor']}{pal_str}")
    return {"handles": handles, "summary_text": "\n".join(lines), "count": len(assets)}


def summarize_project(workspace: Path, project_name: Optional[str]) -> str:
    """Aktif projenin kisa yapisal ozetini cikarir."""
    if not project_name:
        return ""
    pdir = workspace / project_name
    if not (pdir / "project.json").is_file():
        return ""
    try:
        proj = load_project(pdir)
    except Exception:  # noqa: BLE001
        return ""
    photo_lines = [f"  - photo:{p.id} ({p.name or p.id})" for p in proj.photos[:16]]
    shot_lines = [f"  - shot:{s.id} [{s.mode}] ({s.name or s.id})" for s in proj.shots[:16]]
    photo_model = getattr(proj, "photo_model", None) or (proj.model if proj.model in ("flux3_klein", "flux2_dev", "qwen_edit") else "flux3_klein")
    delivery = getattr(proj, "delivery", None) or f"{proj.width}x{proj.height}"
    notes = str(getattr(proj, "notes", None) or "").strip()
    parts = [
        f"ACTIVE PROJECT: {proj.project} | model={proj.model} | photo_model={photo_model} | "
        f"size={proj.width}x{proj.height} ({delivery})",
    ]
    if notes:
        parts.append(f"NOTES: {notes[:300]}")
    if photo_lines:
        parts.append("PHOTOS:\n" + "\n".join(photo_lines))
    if shot_lines:
        parts.append("SHOTS:\n" + "\n".join(shot_lines))
    return "\n".join(parts)


def build_system_prompt(
    library: AssetLibrary,
    workspace: Path,
    *,
    project_name: Optional[str] = None,
    language: str = "tr",
) -> tuple[str, dict[str, dict[str, Any]]]:
    lib_ctx = summarize_library(library, project_name=project_name)
    proj_txt = summarize_project(workspace, project_name)
    lang_note = (
        "Explain your reasoning and UI summaries in natural Turkish (Türkçe), "
        "while keeping image/video generation prompts in crisp natural English unless explicitly asked otherwise."
        if language == "tr"
        else "Respond and write prompts in crisp natural English."
    )
    sections = [CORE_DIRECTOR_RULES, lang_note]
    if lib_ctx["summary_text"]:
        sections.append("AVAILABLE STUDIO ASSET LIBRARY (@handles):\n" + lib_ctx["summary_text"])
    if proj_txt:
        sections.append(proj_txt)
    return "\n\n".join(sections), lib_ctx["handles"]
