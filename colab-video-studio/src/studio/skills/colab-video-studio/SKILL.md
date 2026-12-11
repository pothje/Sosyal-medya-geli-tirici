---
name: colab-video-studio
description: Core playbook for operating Colab Video Studio via the `colab-video-studio` MCP server across Claude Code, Claude Desktop, Codex, and Antigravity. Use whenever creating, designing, auditing, or modifying Colab Video Studio video/photo projects, shots, photos, audio, Blender renders, assets, or library entries.
---

# Colab Video Studio — Core MCP Producer Playbook (v0.2)

You are connected to **Colab Video Studio** through the `colab-video-studio` MCP server. Your job is to design, assemble, and validate complete, production-ready video and photo projects at **0 Colab GPU cost (0 CU)** so the user can review and render them with one click in the desktop app.

---

## 1. Non-Negotiable Safety & Cost Rules

1. **Strict 0-CU Rule:** NEVER start a paid Colab GPU render/generation job from shell commands or scripts. Prepare, synthesize local audio, validate (`check_project`), and estimate (`estimate_plan`), then hand back to the user to approve CU spend inside the app.
2. **Always Orient First:** Start every task by calling `get_rules()` (latest model constraints) and `list_projects()` / `list_library()` (reuse existing characters, products, rooms, and visual styles instead of inventing from scratch).
3. **Never Edit `project.json` Raw:** Always mutate projects via MCP tools (`setup_project`, `update_shot`, `set_photo`, `update_project`, `set_render`, `configure_pipeline`) so schema validation, digest tracking, and automatic project-history backups stay intact.
4. **Surgical Edits Only:** If the user asks to tweak one shot, touch ONLY that shot. Changing untouched shots' prompts, refs, or seeds invalidates their digests and wastes CU on re-render.
5. **Never Touch `05_outputs/`:** Generated videos, renders, and history snapshots under `05_outputs/` are owned by the app. Use `list_history` / `restore_history` to inspect or revert versions safely.
6. **Always Validate Before Reporting Back:** End every build/edit with `check_project(project)` (0 errors) and `estimate_plan(project)` (concise 0-CU time + credit summary).

---

## 2. Model & Preset Compatibility Matrix

| Model | Role | Modes | Valid Presets & Per-Shot Quality | Critical Constraints |
|---|---|---|---|---|
| `minimax_h3` | Commercial & UGC Video (native audio + lip-sync) | `ref`, `control`, `i2v`, `flf2v`, `l2v` | **`full`** (`20–26` steps), **`anyflow2`** (`4` steps · lossless 4×–5× speed), **`draft`** (`4` steps turbo LoRA), **`fast`** (`8` steps · **ONLY** `i2v`/`flf2v`/`l2v`!) | **`fast` does NOT exist for `ref`/`control`!** Frames: `5 + 17*k` at 24 fps (`124`=5.17s, `158`=6.58s, `175`=7.29s, `209`=8.71s, `243`=10.12s, `345`=14.38s). Dims: multiple of 32. Supports per-shot `realism_people` & `upscale_2k` hybrid quality cards in 1 project! *(Regional note: US/EU/UK/KR restriction — use `kandinsky6`, `ltx25`, or `wan22` for those markets.)* |
| `kandinsky6` | **Kandinsky 6.0 Pro / Lite + VSR 2.0 (MIT · No Regional Cap!)** | `i2v`, `t2v` | **`pro_distill`** *(default: 29B INT8 ConvRot · 10 steps PiFlow, CFG=1)*, **`lite_distill`** *(3B INT8 · 10 steps, ~85s)*, **`lite_full`** *(3B · 50 steps CFG=5)*, **`pro_full`** *(29B BF16 · 50 steps + MagCache)* | **100% MIT open-source DiT, ungated on HF!** Native 44.1 kHz audio: put spoken lines in `<S>...<E>` inside `prompt` and voice/SFX ambience in `audio_caption`. Base res: `480×864` (9:16) or `864×480` (16:9), dims multiple of 16, frames `4n+1` (`121`=5s). Enable `vsr2_fullhd` (or per-shot `upscale_2k: true`) for 2-step **1080p Full-HD**! |
| `ltx25` | Audio-Video & Graybox 3D Control (no regional cap) | `i2v`, `flf2v`, `control` | Distilled only (**no `steps`/`cfg`/`preset`**) | 24 fps, frames `8n+1` (`121`=5s), dims multiple of 64 (`768×1344`). `control` (`ic_layout`) requires textured `ref` matching frame 1. Optional `two_stage_hd`. |
| `wan22` | Silent Video (Apache-2.0) | `i2v`, `flf2v`, `control` | `fast` (set `nag: 5.0` if negatives needed), `full` | Silent (no audio instructions). Never add `"static"`/`"still"` in negative prompt. |
| `infinitetalk` | Long Talking Avatar (Apache-2.0) | audio-driven | — | Up to 30s (`481` frames, 16 fps, `4n+1`), portrait + 16 kHz WAV. Use `create_talking_avatar`. |
| `flux3_klein` | Default Photo / Multi-Ref | T2I / layout / multi-ref | `distilled` (fast), `base` (max detail) | Up to 9 refs, `ref_handles`, `boxes`, `lock` + `restore`, `base` + `area`, `upsample_prompt`. |
| `flux2_dev` | Editorial Photo | T2I / multi-ref | — | High-detail editorial stills; supports `ref_handles`. |
| `qwen_edit` | Multi-Angle & Neural Relight (Apache-2.0) | `multi_angle`, `relight` | — | 8 camera angles or 6 relight presets from 1 single 2D photo via `qwen_edit_variants`. |

---

## 3. Human `@handle` Reference Tagging

Both `Shot` and `Photo` support readable `@handle` tags via `ref_handles`:

```json
{
  "ref": "04_assets/references/01_clara_face.png",
  "refs": ["04_assets/references/02_product.png", "04_assets/references/03_room.png"],
  "ref_handles": {
    "04_assets/references/01_clara_face.png": "@clara",
    "04_assets/references/02_product.png": "@product",
    "04_assets/references/03_room.png": "@room"
  }
}
```

- Reference every attached handle naturally in the prompt (`@clara`, `@product`, `@room`).
- The backend automatically compiles handles into `<Picture 1..N>` for `minimax_h3` and `<ref_image_0..N-1>` for `flux3_klein` / `flux2_dev`.
- Never attach unused orphan references; every ref must appear in the prompt.

---

## 4. Complete MCP Tool Map (All 0 CU)

- **Orient & Inspect:** `get_rules`, `list_projects`, `get_project`, `list_library`, `get_library_asset`, `project_library_schema`, `list_feedback`, `resolve_feedback`
- **Project & Shot Authoring:** `setup_project` *(preferred atomic setup)*, `create_project`, `update_project`, `update_shot`, `remove_shot`, `set_photo`, `remove_photo`, `add_asset`, `configure_pipeline`
- **Reusable Brand Library & Scenes:** `create_library_asset`, `add_library_ref`, `assign_library_asset`, `sync_brand_kit_to_library`, `scene_builder_meta`, `preview_scene`, `apply_scene`
- **Local 0-CU Voice, Room Acoustics & Foley:** `synthesize_voiceover` (`qwen3_tts`, `chatterbox`, `breeze_tts`, `voicestudio`, `edge_tts`, `macos_say`), `convert_voice` (Seed-VC v2/v1 Speech-to-Speech), `apply_room_acoustics` (Real MIT Measured Room IR V2.1 — zero dry-mic sound!), `add_video_foley` (MMAudio v2)
- **3D Blender, 2D Staging & Print/Etsy (0 CU):** `list_puzzle_blueprints`, `build_puzzle_scene`, `set_render`, `set_video_render_pack`, `preview_render_local`, `stage_product_2d`, `smart_mask_photo`, `qwen_edit_variants`, `create_box_label`, `prepare_print_file`, `create_overlay`, `etsy_mobile_qc`, `export_etsy_pack`
- **Creative Accelerators & Chaining:** `director_catalog`, `compose_director_prompt`, `list_miniapps`, `apply_miniapp`, `preview_ad_campaign`, `apply_ad_campaign`, `create_talking_avatar`, `extend_video_shot`, `stitch_video_chain`, `render_edit`, `prepare_soul_turnaround`, `import_soul_turnaround`, `prepare_soul_lora_kit`, `attach_soul_lora`
- **History, Validation & Planning:** `list_history`, `restore_history`, `check_project`, `estimate_plan`, `advise_hardware`, `get_optimization_profile`, `audit_system`

---

## 5. Standard End-to-End Build Workflow

1. **Orient:** `get_rules()` + `list_library()` + `list_projects()`.
2. **Design & Audio (0 CU):** Plan shot beats and per-shot quality cards; if dialogue exists, synthesize voice (`synthesize_voiceover` or `convert_voice`) and ALWAYS pass it through `apply_room_acoustics` so it sounds naturally recorded in-room.
3. **Assemble Atomically:** Use `setup_project(project, spec, assets=[...])` (or surgical `update_shot` / `set_photo`) with clean `ref_handles`, exact frame counts, and required `components`.
4. **Verify (0 CU):** Run `check_project(project)` and fix every error/warning.
5. **Estimate & Handoff:** Run `estimate_plan(project)` and give the user a crisp summary: shots created, quality cards assigned, estimated CU/time, and exact next click in Colab Video Studio.

---

## 6. Specialist Companion Skills — Load When Relevant

- **`colab-video-director`** — Load for MiniMax-H3 per-shot hybrid quality (`Yüz Pro 26-step` vs `AnyFlow 2.0 4-step`), Blender Graybox 3D camera control, Real-Room MIT Acoustics AudioLock, and physical realism rules.
- **`colab-photo-studio`** — Load for FLUX 3 Klein / FLUX 2 Dev / Qwen-Image-Edit product photography, 2D staging, Blender V3 3D puzzle scenes, Soul ID LoRA, and Etsy/Printify print prep.
- **`colab-tiktok-ugc`** — Load for viral TikTok / Reels `3×1×2` modular creator packs, 1.5s scroll-stopping hooks, Anti-Ad realism, safe-zone overlays, and product vertical scripts.
