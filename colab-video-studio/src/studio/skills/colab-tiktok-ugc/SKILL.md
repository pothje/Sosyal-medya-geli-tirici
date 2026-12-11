---
name: colab-tiktok-ugc
description: Viral TikTok & Reels influencer product marketing playbook ("Creator-OS") for Colab Video Studio: 1.5s Anti-Ad realism, modular 3x1x2 Hook-Body-CTA packs, 6 proven creator archetypes, safe-zone overlays, and end-to-end Claude project generation for puzzles, blankets, and personalized gifts. Use whenever asked to create TikTok, Reels, Shorts, UGC, or viral product video packs.
---

# Colab Video Studio — Viral TikTok & Reels Creator-OS (`3×1×2`)

Use this skill together with `colab-video-studio` and `colab-video-director` whenever building TikTok, Instagram Reels, or YouTube Shorts product videos that must **convert like a real creator instead of looking like an ad**.

---

## 1. The 1.5-Second Ad-Radar Rule (Anti-Ad Checklist)

TikTok viewers spot a brand commercial in **1.5 seconds** and swipe immediately. Audit every concept against these 6 rules:

| Element | Ad / AI Look (AVOID) | Real TikToker / UGC (ALWAYS DO) | Studio Implementation |
|---|---|---|---|
| **Lighting** | Studio softbox, circular ring-light eye glare, heavy cinema LUT | Window daylight (`5200K`), cozy evening lamp, warm natural shadows | Prompt: `natural window daylight, authentic phone exposure, zero studio gloss` |
| **Camera** | Locked tripod, ultra-blurry DSLR bokeh, robotic sweeps | Handheld iPhone (`28mm–35mm` equiv), casual coffee-cup propping, subtle micro-shake | Talking UGC = pure `mode: "ref"`. Use Blender Graybox ONLY for product optical-illusion/orbit proof shots. |
| **Editing** | Swish-pans, glitch FX, slow fade-outs, 12s single static shot | **Hard jump cuts** (`transition: "cut"`), zero dead breaths, angle/scale shift every `2.5–3.5s` | Modular `5–7s` clips (`124` or `158` frames at 24 fps) |
| **Audio** | Dry voice-booth mic + loud stock music | Arm's-length **real room acoustics**, crisp tactile foley, **0% baked music** (add TikTok trending audio in-app at 10–15%) | Mandatory `apply_room_acoustics(preset="living_room_phone", distance="arm", mic_profile="iphone_video")` |
| **Copy Tone** | *"I love this amazing product, buy now!"* | Slightly skeptical, friend-on-FaceTime candor: *"Honestly I thought this would look cheap..."* | Conversational hook starting mid-thought; zero hype buzzwords |
| **Text Overlay** | Corporate fonts hidden under bottom caption or right-side buttons | `<8` words inside **top `22%–62%` safe zone** at `0.0s` (captures the 70% muted scrollers) | Document exact safe-zone copy & timestamps in `PUBLISH_KIT.md` |

---

## 2. Modular `3×1×2` Pack Architecture (6 Variations from 1 Colab Session!)

Never render 6 separate 15-second commercials from scratch. Build **ONE modular project** containing **6 short clips** that assemble into **6 distinct testable TikTok videos** (3 Hooks × 1 Core Proof × 2 CTAs):

| Shot ID | Role | Length (`24 fps`) | Mode & Quality Card | Purpose |
|---|---|---|---|---|
| `h1_skeptic` | Hook 1 — Skeptic / Reaction | `158` (6.58s) | `mode: "ref"` · **Yüz Pro (`26 steps + realism_people + 2K`)** + MIT AudioLock | Pattern-interrupt face hook stopping the scroll in 1.5s |
| `h2_optical` | Hook 2 — Optical Shock / Hands | `124` (5.17s) | `mode: "ref"` · **AnyFlow 2.0 (`4 steps`)** | Immediate visual surprise (hand snapping final piece onto flat stained-glass puzzle / heavy blanket drop) |
| `h3_gift_pov` | Hook 3 — Gift / Relationship POV | `158` (6.58s) | `mode: "ref"` · **Yüz Pro (`26 steps + realism_people + 2K`)** + MIT AudioLock | High DM-Share & Save hook (*"For the person who says 'I don't want anything'"*) |
| `b1_core_proof` | Core Body — Product Proof / Orbit | `124` (5.17s) | `mode: "control"` (Blender depth 68°→22° orbit) or `mode: "ref"` · **AnyFlow 2.0 (`4 steps`)** | Reusable tactile proof of texture, piece cut, weave weight, or sunlight glow |
| `c1_soft_vote` | CTA 1 — Comment Vote / Loop | `124` (5.17s) | `mode: "ref"` · **AnyFlow 2.0 (`4 steps`)** or **Yüz Pro** | Drives comments (*"1, 2, or 3 — which would you frame?"*) & seamless loop |
| `c2_gift_link` | CTA 2 — Soft Gift Save / Bio | `124` (5.17s) | `mode: "ref"` · **Yüz Pro (`26 steps + 2K`)** + MIT AudioLock | Captures Saves (*"Save this before you buy another boring mug"*) |

> **Why Hybrid Cards Win Here:** Putting `Yüz Pro (26-step + 2K)` ONLY on face hooks/CTAs and `AnyFlow 2.0 (4-step)` on product/hands/Graybox body gives flagship human realism while cutting total Colab A100 CU roughly in half inside ONE single run!

---

## 3. Six Proven Creator Archetypes

1. **Skeptic Converted (Highest Trust):** Starts slightly doubtful (*"I thought TikTok was exaggerating..."*), proves quality visually at second 3–4. Best for stained-glass puzzles & heavyweight woven tapestry blankets.
2. **Optical Illusion & Tactile ASMR (Zero Language Barrier · Highest Loop):** Visual trick in first 1.5s (looks like real leaded glass → fingers click a cardboard piece flat onto the table; or heavy woven throw lands with tactile weight). Best with Blender Graybox orbit + close-up hand snap.
3. **Gift / Relationship Crisis POV + Unboxing (Highest Save & DM Share):** Leads with relatable gifting pain (*"Impossible-to-shop-for boyfriend/mom"*), includes **2–3s rigid-box unboxing** before the flat reveal.
4. **Reply-to-Comment Loop (Conversion Engine):** Seed an intentional question in video 1 (*"Can you frame it?" / "Does it shed?"*), then generate 5s `AnyFlow 2.0` (`~0.6 CU`) proof clips answering real buyer objections.
5. **Modular `3×1×2` Hook Matrix:** Test 3 hooks against 1 body; read TikTok Studio `0–3s` retention drop-off and scale only the winning hook.
6. **0-CU Photo Mode Carousel Radar:** Test 6–8 product designs as a swipeable 9:16 photo carousel first; spend video CU ONLY on the top 2 designs by Saves/Comments.

---

## 4. Product Vertical Guardrails & Hook Starters

- **Stained-Glass & Fine-Art Puzzles:** Loose puzzle ALWAYS flat on solid oak/walnut table (NEVER lifted vertically!). Hook: *"Everyone thinks this is real stained glass until they see the edges."*
- **Custom Photo / Pet Puzzles:** Include rigid closed gift-box opening + emotional final-piece click. Hook: *"Turned our favorite dog photo into 500 pieces for my boyfriend who 'doesn't want anything'."*
- **Heavyweight Woven Tapestry / BookTok Blankets:** Prove real textile weight (heavy drape onto sofa + macro woven thread texture, NOT thin printed fleece). Hook: *"I expected a thin printed throw — this is an actual heavyweight woven tapestry."*
- **Personalized Monogram Sherpa Blankets:** Tactile hand-press into plush sherpa + clear monogram + comedy family POV (*"Gifted this to my mom and now nobody's allowed to touch it."*).

---

## 5. End-to-End Claude Execution Checklist (When User Gives a Brief)

When the user says e.g. *"Bu ürün için TikTok paketi oluştur"*:
1. **Audit Library & Assets:** Call `get_rules()`, `list_library()`, and `list_projects()` to reuse existing characters (e.g., Clara/Elena), product art, and rooms.
2. **Pick Model & Market:** If US/EU/UK paid ads or Etsy listing video, warn about MiniMax-H3's regional clause and offer **`kandinsky6` (MIT 29B Pro + VSR 2.0 1080p, 44.1 kHz audio, zero regional cap)**, `ltx25`, or `wan22`.
3. **Build Audio First (0 CU):** Write short, punchy, anti-aspiration spoken hooks; run `synthesize_voiceover` (or `convert_voice` if user provided raw Turkish audio) → ALWAYS pass through `apply_room_acoustics(preset="living_room_phone", distance="arm", mic_profile="iphone_video")` → verify exact duration + `>=0.30s` lead silence + `~0.9s` smile hold.
4. **Assemble Project Atomically:** Call `setup_project` with `9:16` (`768×1344`), hybrid per-shot quality cards (`Yüz Pro` on faces, `AnyFlow 2.0` on product/Graybox), clean `ref_handles`, and `non_diegetic_music: N/A` (0% baked music).
5. **Validate & Estimate (0 CU):** Run `check_project(project)` (0 errors) and `estimate_plan(project)`.
6. **Write `PUBLISH_KIT.md` in the Project Folder:** Include safe-zone overlay text (`22%–62%`), 3 hook captions, SEO hashtags, pinned-comment question bait, and assembly order (`H1+B1+C1`, `H2+B1+C1`, etc.) so the user can post immediately after rendering.
