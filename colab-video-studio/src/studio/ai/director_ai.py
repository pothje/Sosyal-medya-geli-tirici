"""Lumina Director AI: Prompt iyilestirme, Sematik Pin -> Prompt derleme, Multimodal Vision QC ve Yonetmen Sohbeti."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Callable, Optional

from .. import settings as settings_mod
from ..library import AssetLibrary
from .context import build_system_prompt
from .providers import (
    PROVIDERS,
    AIError,
    AIKeyStore,
    complete,
    default_http_json,
    encode_image_b64,
    list_ollama_models,
    mask_key,
    validate_ollama_url,
)

# Master Guide & Higgsfield lint tarayicisi (prompt ciktilari aninda denetlenir)
_BUZZWORDS = (
    "8k",
    "4k ultra",
    "photorealistic",
    "hyperrealistic",
    "hyper-realistic",
    "masterpiece",
    "stunning",
    "award-winning",
    "trending on artstation",
    "ultra detailed",
)
_NEG_PHRASE_RE = re.compile(
    r"\b(?:no\s+(?:text|watermark|logo|blur|people|clutter|sound|audio|music|distortion|extra\s+fingers)|"
    r"without\s+(?:text|watermark|logo|blur|clutter|sound|audio|music)|do\s+not\s+include)\b",
    re.IGNORECASE,
)
_REF_TAG_RE = re.compile(r"<ref_image_(\d+)>")


def lint_prompt_text(prompt: str, media_type: str = "photo") -> list[dict[str, str]]:
    """Uretilen promptu Master Guide kurallarina gore hizlica denetler."""
    text = (prompt or "").strip()
    if not text:
        return [{"code": "empty", "severity": "error", "message": "Prompt boş olamaz."}]
    issues: list[dict[str, str]] = []
    low = text.lower()
    found_buzz = [w for w in _BUZZWORDS if w in low]
    if found_buzz:
        issues.append({
            "code": "buzzwords",
            "severity": "warning",
            "message": f"Yasaklı AI klişeleri tespit edildi: {', '.join(found_buzz)}",
        })
    neg = _NEG_PHRASE_RE.findall(text)
    if neg:
        issues.append({
            "code": "negative_phrasing",
            "severity": "warning",
            "message": f"Negatif ifade yerine pozitif tarif kullan: {', '.join(dict.fromkeys(neg))}",
        })
    tags = _REF_TAG_RE.findall(text)
    dups = sorted({f"<ref_image_{t}>" for t in tags if tags.count(t) > 1})
    if dups:
        issues.append({
            "code": "duplicate_ref_tag",
            "severity": "warning",
            "message": f"Aynı referans etiketi birden fazla kullanılmış: {', '.join(dups)}",
        })
    if media_type == "video" and re.search(r"\b(?:no sound|no audio|no music|silent video)\b", low):
        issues.append({
            "code": "negative_audio",
            "severity": "warning",
            "message": "Video promptunda 'no sound/no music' yerine doğal ortam sesi tarif et.",
        })
    return issues


def _parse_json_lenient(raw: str) -> Optional[dict[str, Any]]:
    text = (raw or "").strip()
    if not text:
        return None
    # Markdown ```json ... ``` blogunu ayikla
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fence:
        text = fence.group(1).strip()
    try:
        val = json.loads(text)
        return val if isinstance(val, dict) else None
    except ValueError:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end > start:
            try:
                val = json.loads(text[start : end + 1])
                return val if isinstance(val, dict) else None
            except ValueError:
                return None
    return None


def _spatial_zone(x: float, y: float) -> str:
    horiz = "left third" if x < 0.36 else ("right third" if x > 0.64 else "center")
    vert = "upper background" if y < 0.34 else ("foreground" if y > 0.66 else "midground")
    return f"{vert} {horiz}"


def _kelvin_phrase(kelvin: int) -> str:
    if kelvin <= 3600:
        return f"warm golden-amber {kelvin}K candlelit and hearth glow"
    if kelvin <= 4500:
        return f"soft warm late-afternoon {kelvin}K raking sunlight"
    if kelvin <= 5600:
        return f"bright diffused {kelvin}K natural Nordic morning window daylight"
    return f"crisp airy {kelvin}K high-key overcast Scandinavian daylight"


class StudioAI:
    """Colab Video Studio gomulu coklu-saglayici Yapay Zeka Yonetmeni."""

    def __init__(
        self,
        workspace: Path,
        library_getter: Callable[[], AssetLibrary],
        *,
        key_store: Optional[AIKeyStore] = None,
        http_call: Callable[..., tuple[int, dict[str, Any]]] = default_http_json,
    ):
        self.workspace = Path(workspace).resolve()
        self._get_library = library_getter
        self.keys = key_store or AIKeyStore()
        self.http_call = http_call

    def config(self) -> dict[str, Any]:
        cfg = settings_mod.load().get("ai")
        return dict(cfg) if isinstance(cfg, dict) else {
            "provider": "gemini",
            "model": "gemini-2.5-flash",
            "vision_provider": "gemini",
            "vision_model": "gemini-2.5-pro",
            "ollama_url": "http://127.0.0.1:11434",
            "language": "tr",
            "auto_lint": True,
        }

    def status(self, probe_ollama: bool = False) -> dict[str, Any]:
        cfg = self.config()
        ollama_url = validate_ollama_url(cfg.get("ollama_url"))
        ollama_ok, ollama_models, ollama_err = (
            list_ollama_models(ollama_url, http_call=self.http_call)
            if probe_ollama
            else (False, [], None)
        )
        providers_out = []
        any_ready = False
        for pid, spec in PROVIDERS.items():
            key, source = self.keys.get(pid)
            configured = (source != "none") if spec.requires_key else (ollama_ok if probe_ollama else True)
            if spec.requires_key and configured:
                any_ready = True
            elif not spec.requires_key and ollama_ok:
                any_ready = True
            models = list(spec.models)
            if pid == "ollama" and ollama_models:
                models = ollama_models
            providers_out.append({
                "id": pid,
                "label": spec.label,
                "short": spec.short,
                "requires_key": spec.requires_key,
                "supports_vision": spec.supports_vision,
                "configured": configured,
                "source": source,
                "key_hint": mask_key(key) if key else None,
                "key_url": spec.key_url,
                "default_model": spec.default_model,
                "default_vision_model": spec.default_vision_model,
                "models": models,
                "ollama_reachable": ollama_ok if pid == "ollama" and probe_ollama else None,
                "ollama_error": ollama_err if pid == "ollama" and probe_ollama else None,
            })
        return {
            "ready": any_ready,
            "config": cfg,
            "providers": providers_out,
        }

    def _resolve_provider(
        self,
        provider: Optional[str],
        model: Optional[str],
        *,
        vision: bool = False,
    ) -> tuple[str, str, Optional[str], str]:
        cfg = self.config()
        pid = (provider or (cfg.get("vision_provider") if vision else cfg.get("provider")) or "gemini").strip().lower()
        if pid not in PROVIDERS:
            raise AIError(f"Bilinmeyen AI sağlayıcısı: {pid}", 400, pid)
        spec = PROVIDERS[pid]
        key, _ = self.keys.get(pid)
        default_m = (
            cfg.get("vision_model") if (vision and pid == cfg.get("vision_provider"))
            else cfg.get("model") if (not vision and pid == cfg.get("provider"))
            else (spec.default_vision_model if vision else spec.default_model)
        )
        model_id = (model or default_m or spec.default_model).strip()
        ollama_url = validate_ollama_url(cfg.get("ollama_url"))
        return pid, model_id, key, ollama_url

    def test_provider(self, provider: Optional[str] = None, model: Optional[str] = None) -> dict[str, Any]:
        pid, model_id, key, ollama_url = self._resolve_provider(provider, model, vision=False)
        if pid == "ollama":
            ok, models, err = list_ollama_models(ollama_url, http_call=self.http_call)
            if not ok:
                raise AIError(err or "Yerel Ollama sunucusuna ulaşılamadı.", 502, "ollama")
            return {"ok": True, "provider": pid, "model": model_id, "available_models": [m["id"] for m in models]}
        res = complete(
            provider=pid,
            model=model_id,
            system_prompt="Reply with exactly: OK",
            messages=[{"role": "user", "content": "Health check"}],
            api_key=key,
            ollama_url=ollama_url,
            temperature=0.0,
            max_tokens=16,
            http_call=self.http_call,
        )
        return {
            "ok": True,
            "provider": pid,
            "model": res["model"],
            "latency_ms": res["latency_ms"],
            "reply": res["text"][:60],
        }

    # -------------------------------------------------------------- 1. Inline Prompt Director (Cmd+J)
    def refine_prompt(
        self,
        *,
        prompt: str,
        instruction: str,
        project_name: Optional[str] = None,
        target_model: str = "flux3_klein",
        media_type: str = "photo",
        asset_handles: Optional[list[str]] = None,
        provider: Optional[str] = None,
        model: Optional[str] = None,
    ) -> dict[str, Any]:
        if not (instruction or "").strip():
            raise AIError("İyileştirme talimatı (instruction) boş olamaz.", 400)
        cfg = self.config()
        pid, model_id, key, ollama_url = self._resolve_provider(provider, model, vision=False)
        sys_prompt, known_handles = build_system_prompt(
            self._get_library(),
            self.workspace,
            project_name=project_name,
            language=cfg.get("language", "tr"),
        )
        handle_notes = []
        for h in asset_handles or []:
            hl = str(h).strip().lower()
            if hl in known_handles:
                info = known_handles[hl]
                handle_notes.append(f"{info['handle']}: {info['identity_anchor']}")
        user_msg = (
            f"TASK: Refine/rewrite this {media_type} prompt for model `{target_model}`.\n"
            f"CURRENT PROMPT:\n{prompt or '(empty — draft from scratch)'}\n\n"
            f"USER DIRECTION:\n{instruction}\n"
        )
        if handle_notes:
            user_msg += "\nREFERENCED ASSETS TO RESPECT:\n" + "\n".join(handle_notes) + "\n"
        user_msg += (
            '\nReturn strict JSON with keys: '
            '{"refined_prompt": "<clean English prompt following all studio rules>", '
            '"changes_summary": "<1-2 concise Turkish sentences explaining what changed>", '
            '"used_handles": ["@handle1"]}'
        )
        res = complete(
            provider=pid,
            model=model_id,
            system_prompt=sys_prompt,
            messages=[{"role": "user", "content": user_msg}],
            api_key=key,
            ollama_url=ollama_url,
            temperature=0.35,
            max_tokens=1500,
            json_mode=True,
            http_call=self.http_call,
        )
        parsed = _parse_json_lenient(res["text"]) or {}
        refined = str(parsed.get("refined_prompt") or res["text"]).strip()
        summary = str(parsed.get("changes_summary") or "Prompt stüdyo kurallarına göre iyileştirildi.").strip()
        used = parsed.get("used_handles") if isinstance(parsed.get("used_handles"), list) else (asset_handles or [])
        lint_warnings = lint_prompt_text(refined, media_type=media_type) if cfg.get("auto_lint", True) else []
        return {
            "refined_prompt": refined,
            "changes_summary": summary,
            "used_handles": [str(x) for x in used],
            "lint_warnings": lint_warnings,
            "provider": res["provider"],
            "model": res["model"],
            "latency_ms": res["latency_ms"],
            "usage": res["usage"],
        }

    # -------------------------------------------------------------- 2. Schematic Pin -> Prompt & Video Cuts
    def compile_schematic(
        self,
        *,
        room_handle: str,
        pins: list[dict[str, Any]],
        camera_lens: str = "35mm f/2.8",
        lighting_kelvin: int = 5200,
        mood: str = "",
        project_name: Optional[str] = None,
        video_cuts: int = 0,
        prefer_ai: bool = True,
        provider: Optional[str] = None,
        model: Optional[str] = None,
    ) -> dict[str, Any]:
        """Sahne kanvasindaki pinleri kesin anchor-point promptuna + opsiyonel video kesitlerine derler.

        API anahtari henuz girilmediyse bile deterministik yerel motorla aninda temiz sonuc uretir!
        """
        cfg = self.config()
        sys_prompt, known_handles = build_system_prompt(
            self._get_library(),
            self.workspace,
            project_name=project_name,
            language=cfg.get("language", "tr"),
        )
        room_info = known_handles.get((room_handle or "").strip().lower())
        room_desc = room_info["identity_anchor"] if room_info else (room_handle or "modern Scandinavian Villa Solhus interior")
        anchor_lines: list[str] = []
        used_handles: list[str] = []
        if room_handle:
            used_handles.append(room_handle)
        for idx, pin in enumerate(pins or []):
            h = str(pin.get("handle") or pin.get("label") or f"subject_{idx + 1}").strip()
            x = max(0.0, min(1.0, float(pin.get("x", 0.5))))
            y = max(0.0, min(1.0, float(pin.get("y", 0.5))))
            note = str(pin.get("note") or "").strip()
            zone = _spatial_zone(x, y)
            info = known_handles.get(h.lower())
            desc = info["identity_anchor"] if info else h
            if h.startswith("@") and h not in used_handles:
                used_handles.append(h)
            line = f"Anchor {idx + 1} ({h} at {zone}, coords {int(x*100)}%, {int(y*100)}%): {desc}"
            if note:
                line += f" — {note}"
            anchor_lines.append(line)

        light_desc = _kelvin_phrase(int(lighting_kelvin or 5200))
        deterministic_prompt = (
            f"Architectural Digest editorial lifestyle photograph inside {room_desc}. "
            + (
                "Spatial anchor layout: " + "; ".join(anchor_lines) + ". "
                if anchor_lines
                else "Open uncluttered central surface ready for hero product placement. "
            )
            + (f"Atmosphere: {mood.strip()}. " if mood.strip() else "")
            + f"Illuminated by {light_desc}, casting soft grounded contact shadows across tactile wood, "
            f"porous stone, and linen surfaces. Captured on a full-frame camera with a {camera_lens} prime lens, "
            "natural editorial color balance, authentic lived-in warmth, and subtle organic film grain."
        )
        deterministic_cuts: list[dict[str, str]] = []
        for i in range(max(0, min(5, int(video_cuts or 0)))):
            if i == 0:
                deterministic_cuts.append({
                    "cut": f"Cut {i + 1}",
                    "motion": "Slow gentle dolly-in glide holding the primary anchor centered, soft natural breathing rhythm.",
                    "audio": "Quiet Scandinavian room tone with gentle distant morning breeze and subtle warm interior stillness.",
                })
            elif i == 1:
                deterministic_cuts.append({
                    "cut": f"Cut {i + 1}",
                    "motion": "Match closing frame continuity of Cut 1; subtle 15-degree lateral slider reveal across tactile surface grain.",
                    "audio": "Soft tactile wood and linen rustle matching the continuous quiet room tone.",
                })
            else:
                deterministic_cuts.append({
                    "cut": f"Cut {i + 1}",
                    "motion": f"Match closing framing of Cut {i}; calm slow pull-back revealing full architectural depth and garden light.",
                    "audio": "Warm continuous natural room acoustics gently resolving.",
                })

        # AI saglayicisi hazirsa ve prefer_ai=True ise tam Yonetmen AI ile zenginlestir
        pid, model_id, key, ollama_url = self._resolve_provider(provider, model, vision=False)
        spec = PROVIDERS[pid]
        can_use_ai = prefer_ai and ((not spec.requires_key) or bool(key))
        if can_use_ai:
            try:
                user_msg = (
                    "TASK: Compile this Stage Canvas spatial schematic into a single studio-grade FLUX 3 photo prompt"
                    + (f" AND a {video_cuts}-cut continuous video sequence." if video_cuts > 0 else ".")
                    + f"\nROOM: {room_handle} -> {room_desc}\n"
                    f"CAMERA: {camera_lens}\nLIGHTING: {light_desc}\nMOOD: {mood or 'calm lived-in Nordic editorial'}\n"
                    f"SPATIAL ANCHOR PINS:\n" + ("\n".join(anchor_lines) or "(open staging surface)") + "\n\n"
                    'Return strict JSON: {"photo_prompt": "...", "schematic_spec": "...", '
                    '"video_cuts": [{"cut": "Cut 1", "motion": "...", "audio": "..."}]}'
                )
                res = complete(
                    provider=pid,
                    model=model_id,
                    system_prompt=sys_prompt,
                    messages=[{"role": "user", "content": user_msg}],
                    api_key=key,
                    ollama_url=ollama_url,
                    temperature=0.35,
                    max_tokens=1600,
                    json_mode=True,
                    http_call=self.http_call,
                )
                parsed = _parse_json_lenient(res["text"]) or {}
                photo_prompt = str(parsed.get("photo_prompt") or deterministic_prompt).strip()
                cuts = parsed.get("video_cuts") if isinstance(parsed.get("video_cuts"), list) else deterministic_cuts
                return {
                    "mode": "ai",
                    "photo_prompt": photo_prompt,
                    "schematic_spec": str(parsed.get("schematic_spec") or "\n".join(anchor_lines)),
                    "video_cuts": cuts,
                    "used_handles": used_handles,
                    "lint_warnings": lint_prompt_text(photo_prompt, "photo"),
                    "provider": res["provider"],
                    "model": res["model"],
                    "latency_ms": res["latency_ms"],
                }
            except AIError:
                # Ollama erisilemezse vb. guvenle deterministik moda dus
                if pid != "ollama":
                    raise

        return {
            "mode": "deterministic_fallback",
            "photo_prompt": deterministic_prompt,
            "schematic_spec": "\n".join(anchor_lines),
            "video_cuts": deterministic_cuts,
            "used_handles": used_handles,
            "lint_warnings": lint_prompt_text(deterministic_prompt, "photo"),
            "provider": "local_deterministic",
            "model": "atelier-schematic-v1",
            "latency_ms": 0,
        }

    # -------------------------------------------------------------- 3. Multimodal Vision QC (Darkroom 3-Take Critic)
    def _resolve_workspace_image(self, raw_path: str) -> Path:
        p = Path(raw_path).expanduser()
        if not p.is_absolute():
            p = (self.workspace / p).resolve()
        else:
            p = p.resolve()
        lib_root = self._get_library().root.resolve()
        allowed = (self.workspace, lib_root)
        if not any(p == base or base in p.parents for base in allowed):
            raise AIError(f"Güvenlik: görsel çalışma alanı veya kütüphane dışında: {raw_path}", 403)
        if not p.is_file():
            raise AIError(f"Görsel bulunamadı: {raw_path}", 404)
        return p

    def vision_qc(
        self,
        *,
        image_paths: list[str],
        target_prompt: str = "",
        criteria: Optional[list[str]] = None,
        project_name: Optional[str] = None,
        provider: Optional[str] = None,
        model: Optional[str] = None,
    ) -> dict[str, Any]:
        if not image_paths or len(image_paths) > 4:
            raise AIError("Vision QC için 1 ile 4 arasında görsel yolu verilmelidir.", 400)
        resolved = [self._resolve_workspace_image(p) for p in image_paths]
        encoded = [encode_image_b64(p) for p in resolved]
        cfg = self.config()
        pid, model_id, key, ollama_url = self._resolve_provider(provider, model, vision=True)
        sys_prompt, _ = build_system_prompt(
            self._get_library(),
            self.workspace,
            project_name=project_name,
            language=cfg.get("language", "tr"),
        )
        crit_txt = ", ".join(criteria or ["anatomy & hands", "face identity", "product print sharpness", "lighting & contact shadows", "material realism"])
        files_list = "\n".join(f"Image {i + 1}: {p.name}" for i, p in enumerate(resolved))
        user_msg = (
            f"TASK: Perform strict AI Slop Quality Control on these {len(resolved)} rendered takes.\n"
            f"IMAGES IN ORDER:\n{files_list}\n"
            f"TARGET PROMPT: {target_prompt or '(not provided)'}\n"
            f"CRITERIA: {crit_txt}\n\n"
            "Score each image 1-10 on overall, anatomy, lighting, product_fidelity, and realism. "
            "Pick best_index (0-based), list specific defects in Turkish, and propose ONE single-variable "
            "English prompt tweak (following all studio rules: zero negative phrasing, zero buzzwords) to fix the top flaw.\n"
            'Return strict JSON: {"best_index": 0, "verdict": "<Turkish verdict>", '
            '"scores": [{"file": "...", "overall": 8.5, "anatomy": 9, "lighting": 8, "product_fidelity": 9, "realism": 8.5, "issues": ["..."]}], '
            '"single_variable_fix_prompt": "<clean English prompt>"}'
        )
        res = complete(
            provider=pid,
            model=model_id,
            system_prompt=sys_prompt,
            messages=[{"role": "user", "content": user_msg}],
            images=encoded,
            api_key=key,
            ollama_url=ollama_url,
            temperature=0.2,
            max_tokens=1800,
            json_mode=True,
            http_call=self.http_call,
        )
        parsed = _parse_json_lenient(res["text"]) or {}
        fix_prompt = str(parsed.get("single_variable_fix_prompt") or "").strip()
        return {
            "best_index": int(parsed.get("best_index") or 0),
            "verdict": str(parsed.get("verdict") or res["text"]).strip(),
            "scores": parsed.get("scores") if isinstance(parsed.get("scores"), list) else [],
            "single_variable_fix_prompt": fix_prompt,
            "fix_lint_warnings": lint_prompt_text(fix_prompt, "photo") if fix_prompt else [],
            "provider": res["provider"],
            "model": res["model"],
            "latency_ms": res["latency_ms"],
            "usage": res["usage"],
        }

    # -------------------------------------------------------------- 4. Director AI Chat Drawer (Cmd+I)
    def chat(
        self,
        *,
        messages: list[dict[str, Any]],
        project_name: Optional[str] = None,
        provider: Optional[str] = None,
        model: Optional[str] = None,
    ) -> dict[str, Any]:
        if not messages:
            raise AIError("Mesaj geçmişi boş olamaz.", 400)
        clean_msgs = [
            {"role": "assistant" if m.get("role") == "assistant" else "user", "content": str(m.get("content") or "")}
            for m in messages[-20:]
            if str(m.get("content") or "").strip()
        ]
        if not clean_msgs:
            raise AIError("En az bir dolu mesaj gerekli.", 400)
        cfg = self.config()
        pid, model_id, key, ollama_url = self._resolve_provider(provider, model, vision=False)
        sys_prompt, _ = build_system_prompt(
            self._get_library(),
            self.workspace,
            project_name=project_name,
            language=cfg.get("language", "tr"),
        )
        res = complete(
            provider=pid,
            model=model_id,
            system_prompt=sys_prompt,
            messages=clean_msgs,
            api_key=key,
            ollama_url=ollama_url,
            temperature=0.45,
            max_tokens=2048,
            json_mode=False,
            http_call=self.http_call,
        )
        return {
            "reply": res["text"],
            "provider": res["provider"],
            "model": res["model"],
            "latency_ms": res["latency_ms"],
            "usage": res["usage"],
        }
