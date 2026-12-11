---
name: colab-video-director
description: Commercial & UGC video direction for Colab Video Studio: MiniMax-H3 per-shot hybrid quality (Yüz Pro 26-step vs AnyFlow 2.0 4-step), Blender Graybox 3D camera control, Real MIT Room Acoustics AudioLock lip-sync, voice engine selection, and physical realism rules. Use whenever designing, scripting, or fixing video shots or dialogue audio.
---

# Colab Video Studio — Video, Hybrid H3 & AudioLock Director

Use this skill alongside `colab-video-studio` whenever creating or refining video shots, dialogue audio, or 3D camera-controlled product clips.

---

## 1. MiniMax-H3 Per-Shot Hybrid Quality Strategy (Single Project · Single A100 Session)

In Studio v0.2, you can mix **maximum-fidelity face shots** and **4×–5× faster AnyFlow 2.0 product/Graybox shots** inside ONE project and ONE Colab A100 session! Set project `components` to include `["fl2va", "ref2va", "hybrid_unet", "realism_people", "latent_upscaler", "regenerate_2k", "anyflow2"]` (add `"controlnet_union"` if any shot uses `mode: "control"`), then configure each shot individually:

| Shot Role | Quality Card | Exact Shot Fields | Why |
|---|---|---|---|
| **Talking Face / Close-Up Person** | `Yüz Pro · 26 adım + 2K` | `preset: "full"`, `steps: 26`, `realism_people: true`, `upscale_2k: true` | Preserves eye micro-details, natural skin pores, and teeth/lip clarity. Never use 4-step on close-up talking faces (4-step softens facial details). |
| **Product Demo / Hands / Graybox Orbit / Hook Test** | `Hızlı Ürün · 4 adım AF2` | `preset: "anyflow2"`, `steps: 4`, `realism_people: false`, `upscale_2k: false` | AnyFlow 2.0 runs 4×–5× faster with crisp object fidelity; `realism_people` auto-disables on `anyflow2` so skin LoRA never leaks onto product shots. |
| **Balanced Mixed Scene** | `Standart · 20 adım Full` | `preset: "full"`, `steps: 20`, `realism_people: false`, `upscale_2k: false` | Official 20-step baseline when you need full reference fidelity without 2K upscaler cost. |

**Hard Preset Rules:**
- For `mode: "ref"` and `mode: "control"`, **NEVER** set `preset: "fast"` (8-step LoRA only exists for `i2v`/`flf2v`/`l2v`).
- Valid frame counts (`length` at 24 fps): `5 + 17*k` → **`124`** (5.17s), **`141`** (5.88s), **`158`** (6.58s), **`175`** (7.29s), **`192`** (8.00s), **`209`** (8.71s), **`243`** (10.12s), **`345`** (14.38s).
- Dimensions must be multiples of 32 (e.g., `768×1344` for 9:16 vertical, `1344×768` for 16:9).

---

## 2. Blender 3D Graybox / Depth Control (`mode: "control"`)

Choose **Graybox / Depth Control** vs **Pure `ref2va`** deliberately:
- **Use `mode: "control"` (Blender depth/graybox + `controlnet_union` + `preset: "anyflow2"`):** Hero product showcases, stained-glass light-sweep reveals, exact 68°→22° crane/orbit arcs, zero geometry morphing on flat puzzles or boxes.
  - Generate synchronized passes with `set_video_render_pack` (0 CU setup) or `set_render` (`pass: "depth"` for MiniMax-H3/Wan; `pass: "graybox"` for LTX-2.5).
  - Always attach BOTH `control: "04_assets/blender_graybox/<clip>.mp4"` AND `ref: "04_assets/keyframes/<frame1>.png"` (matching frame 1 framing) and reference `<Picture 1>` / `@handle` in the prompt.
- **Use pure `mode: "ref"` (NO Graybox):** Handheld iPhone UGC talking heads, unboxing POV, cozy sofa/bedroom lifestyle reactions — Graybox makes casual UGC look too rigid/CG.

---

## 3. Real-Room AudioLock Pipeline (0 CU — Zero "Dry Studio Mic" Sound!)

Raw TTS sounds fake because it lacks room reflections and sounds like a close-mic voice booth. ALWAYS run this 3-step 0-CU pipeline for spoken shots:

### Step A — Choose the Right Voice Engine
- **English UGC (best natural quality):** `synthesize_voiceover(..., lang="en", engine="qwen3_tts")` (MLX local) or `engine="voicestudio"` / `"breeze_tts"`, `sample_rate=48000`.
  - **Anti-Aspiration Writing Rule:** Write smooth, connected conversational clauses. Avoid choppy word-by-word punctuation or repeated hard plosives at clause breaks that cause artificial breath puffs between words.
- **Turkish Natural Acting (best authentic quality):** Standard Turkish TTS often sounds stiff/robotic. For flagship Turkish videos, ask the user for a quick phone voice memo and transform it with **`convert_voice` (Seed-VC v2)** — preserves 100% real Turkish cadence/acting while matching the creator's target timbre!
- **Turkish Direct TTS (when rapid draft is needed):** `engine="chatterbox"` (multilingual v3) or `"breeze_tts"`. Always write circumflex vowels explicitly so TTS doesn't flatten them: **`hâtıra` / `hâtıraya`**, **`hikâye`**, **`rüzgâr`**, **`kâğıt`**, **`kâse`**.

### Step B — Mandatory Physical Room Acoustics (`apply_room_acoustics`)
Convolve EVERY dry TTS WAV with a real MIT Acoustic Survey Impulse Response (**0-sample latency — lip-sync stays 100% locked!**):
- **Presets:** `living_room_phone` *(default for TikTok/UGC)*, `living_room_sunlit`, `bedroom_cozy`, `kitchen_bright`, `office_desk`, `cafe_ambient`, `car_interior`, `outdoor_street`.
- **Recommended UGC Params:**
  ```json
  {
    "preset": "living_room_phone",
    "distance": "arm",
    "mic_profile": "iphone_video",
    "tame_breaths": true,
    "head_motion": true,
    "add_room_tone": true,
    "sample_rate": 48000
  }
  ```

### Step C — Exact AudioLock Timing & Alignment
Attach the room-convolved WAV to `shot.audio` with `shot.audio_lock = true` and verify:
1. **Head Silence (`>= 0.30s`):** Never start mid-syllable at `0.00s` or the first consonant clips.
2. **B-Roll Silence Gaps (`1.2–2.0s`):** Keep clean room-tone silence whenever the speaker's face is out of frame or lips are closed.
3. **Trailing Smile Hold (`~0.8–1.0s`):** End speech ~0.9s before the clip ends so the character settles naturally instead of freezing mid-word.
4. **Match `shot.length`:** Choose the smallest valid `5 + 17*k` length whose duration (`length / 24`) is `>= wav_duration_s`.
5. **Post-Render Tactile Foley (Optional 0 CU):** After rendering, run `add_video_foley` (MMAudio v2) for crisp cardboard snap, table touch, or heavy fabric thud sounds.

---

## 4. Physical Realism & Prompt Structure Guardrails

Audit EVERY shot prompt against real-world physics before calling `check_project`:
- **Loose Jigsaw Puzzles:** Completed loose cardboard puzzles **CANNOT** be lifted, tilted, or held vertically in the air without falling apart. Keep finished puzzles **flat on a solid table at all times** (`resting completely flat on the oak tabletop, never lifted`). Only a **closed rigid gift box** may be held toward camera.
- **Hands & Objects:** One clear primary hand action per shot (e.g., pressing one single bevel-cut piece cleanly into the flat puzzle, or draping a heavy woven blanket onto a sofa).
- **No Stray Extension Shots:** Do not leave unused `*_ext1` shots inside `project.json` unless the user asked for >14.4s continuation.
- **Regional Licensing:** MiniMax-H3 outputs carry regional restrictions (US/EU/UK/KR). Whenever a campaign targets US/EU/UK Etsy or paid ads, recommend **`kandinsky6` (MIT 29B Pro + VSR 2.0 1080p, 44.1 kHz audio, zero regional cap)**, `ltx25`, or `wan22`.

---

## 5. Kandinsky 6.0 Pro / Lite + VSR 2.0 (MIT · Region-Free Audio-Video)

Use `model: "kandinsky6"` when you want **100% MIT open-source 29B video + 44.1 kHz synchronized audio** with zero US/EU/UK/KR licensing restrictions and zero HF gating:
- **Optimal Base Dimensions (`dim_multiple: 16`):** `480×864` (9:16 TikTok/Reels), `864×480` (16:9), `576×720` (4:5 Etsy), `640×640` (1:1). Frames: `4n+1` at 24 fps (`121` = 5.04s).
- **Per-Shot Hybrid Cards inside ONE project:**
  - **Lite Hızlı (`3B INT8 · ~85s`):** `preset: "lite_distill"`, `steps: 10`, `cfg: 1.0`, `upscale_2k: false` → fast drafts & B-roll.
  - **Pro Distill (`29B INT8 · 35 GB`):** `preset: "pro_distill"`, `steps: 10`, `cfg: 1.0`, `upscale_2k: false` → flagship 29B motion & audio.
  - **Pro + VSR 2.0 1080p (`2-Step Full-HD`):** `preset: "pro_distill"`, `steps: 10`, `cfg: 1.0`, `upscale_2k: true` (with `"vsr2_fullhd"` in `components`) → upscales `480×864` → crisp `1080×1920` Full-HD in 2 steps preserving 44.1 kHz audio!
- **Prompt & Speech Tag Rules:**
  - Put exact spoken words directly inside `prompt` wrapped in **`<S>...<E>`** (e.g., `She smiles warmly and says <S>Everyone thought this was real stained glass.<E>`). Never leave unbalanced `<S>`/`<E>` tags!
  - Put voice timbre and room ambience in **`shot.audio_caption`** (e.g., `Clear natural female voice, quiet living room acoustics, soft cardboard piece click on oak table, no music.`).
  - Modes: `mode: "t2v"` (pure text-to-video+audio, no input image required) or `mode: "i2v"` (from `first` keyframe).
  - Leave `beautifier` (`Qwen3.5-9B`, +19.3 GB) OFF when you already authored a rich prompt.

### Structured Multi-Beat Prompt Template (`ref2va`)
```text
subject_definitions:
- @clara: Natural 26-year-old woman in cozy cream knit sweater, natural minimal makeup, warm daylight skin texture.
- @product: Stained-glass puzzle resting completely flat on a solid oak coffee table, crisp matte-satin cardboard piece edges.

summary:
Vertical 9:16 handheld iPhone 16 Pro UGC clip, natural 5200K living-room window daylight, subtle authentic handheld micro-motion, zero studio gloss.

retention_analysis:
- 00:00.000-00:02.800: Pattern-interrupt close-up hook on flat puzzle + casual reaction.
- 00:02.800-00:06.583: Tactile proof & natural smile hold.

detailed_description:
[Shot 1] 00:00.000-00:06.583: @clara leans slightly toward camera beside @product lying flat on the oak table, glances down with a genuine skeptical-turned-surprised smile and says <d>[English] I honestly thought this was real stained glass until I touched the pieces.</d> She holds a warm relaxed smile for the final second as sunlight catches the vibrant surface.

overall_soundscape: Natural quiet sunlit living room air, subtle soft cardboard tap on oak wood, zero studio hiss.
non_diegetic_music: N/A
```
