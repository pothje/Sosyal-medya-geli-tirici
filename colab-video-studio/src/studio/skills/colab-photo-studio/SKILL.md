---
name: colab-photo-studio
description: Product and lifestyle photo production in Colab Video Studio using FLUX 3 Klein, FLUX 2 Dev, Qwen-Image-Edit, 2D product staging, Soul ID turnaround/LoRA, Blender V3 3D puzzle scenes, and Etsy/Printify 0-CU print & listing asset tooling. Use whenever creating or refining photo shots, mockups, catalogs, or print assets.
---

# Colab Video Studio — Photo, 3D Puzzle & Etsy Studio

Use this skill alongside `colab-video-studio` when creating still product photography, multi-angle/relight variants, brand-kit references, or Etsy/Printify print assets.

---

## 1. Photo Engines & When to Use Each

- **`flux3_klein`** *(default)*: Fast, sharp multi-reference product & lifestyle photography (`variant: "distilled"` for speed, `"base"` for max fidelity; up to 9 refs, `ref_handles`, `layout`, `boxes`, `lock`, `restore`, `base`/`area`, `upsample_prompt`).
- **`flux2_dev`**: High-detail editorial stills and multi-reference lifestyle compositions.
- **`qwen_edit`** *(Apache-2.0)*: Generate 8 consistent camera angles (`left_45`, `right_45`, `side_left`, `side_right`, `top_down`, `low_hero`, `closeup_macro`, `back_view`) or 6 neural relights (`morning_window`, `golden_hour`, `dark_luxury`, `studio_softbox`, `warm_lamp`, `overcast_natural`) from ONE 2D photo via `qwen_edit_variants`.
- **Standalone Photo Project:** Use `create_project(name, model="flux3_klein", width=1024, height=1280)` (4:5 Etsy hero) when no video shots are needed.

---

## 2. Multi-Reference `@handle`, Pixel-Lock (`lock`/`restore`) & Same-Room Rules

```json
{
  "layout": "04_assets/keyframes/b_hero.png",
  "refs": ["04_assets/references/room_style.png"],
  "ref_handles": {"04_assets/references/room_style.png": "@oda"},
  "lock": ["04_assets/keyframes/m0_hero.png"],
  "restore": {"source": "04_assets/keyframes/y_hero.png", "masks": ["04_assets/keyframes/m0_hero.png"]},
  "upscale": 2,
  "prompt": "Create a natural daylight photograph of a warm oak living room table inspired by @oda, soft afternoon window shadows across the clean wood grain, ceramic mug resting to the upper left, shot on 50mm lens with realistic subtle film grain."
}
```

**Critical Pixel-Lock & Prompt Rules:**
1. **NEVER Describe a Locked Product:** When `lock` + `restore` are active, `layout` is the *product-free* background (`b_*`) and the prompt describes ONLY lighting, surface, camera, and environment — NEVER describe the puzzle print, piece count, or box text, or the model will hallucinate a second duplicate product!
2. **Positive Replacement Only (No Negative Spam):** Avoid `"no text, no hands, no watermark"` and buzzwords (`"8k, masterpiece, hyperrealistic, stunning"`). Write positive concrete replacements (`"clear unobstructed walnut tabletop"`).
3. **Etsy Honesty Gate:** For cardboard puzzles, NEVER write `"carved into wood"` or `"engraved"` — ALWAYS write `"printed onto matte cardboard puzzle pieces"`.
4. **Same-Room Variant Swapping (`base` + `area`):** When swapping product variants inside the exact same room, pass the anchor photo as `base` and old-product masks as `area` so the surrounding room remains pixel-identical.
5. **Consistency Chaining:** Reference an earlier photo's output (`04_assets/keyframes/<prev_id>.png`) inside `refs` to keep the same person, hands, or room across a gallery sequence (never create cycles).

---

## 3. Local 0-CU Product Staging, Masking & Soul ID Toolkit

- **Instant 2D Staging (no Blender needed):** `stage_product_2d` auto-cuts out a product image, places it onto a backdrop with directional drop shadow + pixel-lock mask + `<obj_1>` box, and registers a ready `flux3_klein` Photo record.
- **Smart Masking:** `smart_mask_photo` generates edge-aware subject masks (`mode="subject"` or positive/negative click points).
- **Soul ID Consistency:** Keep a brand character or hero product identical across dozens of projects via `prepare_soul_turnaround` → `import_soul_turnaround` → `prepare_soul_lora_kit` → `attach_soul_lora`.

---

## 4. 3D Blender V3 Puzzle & Printify / Etsy 0-CU Pipeline

1. `list_puzzle_blueprints()` → verified Printify (`BP 1149`, `BP 1155`, `BP 532`) & PrintKK physical dimensions (`2.0 mm` Eska blue-grey cardboard + A5 `19.5×13.6×4.0 cm` box).
2. `build_puzzle_scene(...)` → local Blender 5.3+ (Mac METAL, **0 CU**) V3 `.blend` scenes with 16-bit SDF normal/AO/roughness maps and warm PBR props (**monochrome grey-clay props & `ShaderNodeTexWave` forbidden**).
3. `create_box_label(...)` → Printify `m8` rounded matte-black lid label (`1330×1000` RGBA, `#141416`, radius `32`). Never leave tiny box text to diffusion!
4. `prepare_print_file(...)` → 300 DPI print file with Lab L-channel CLAHE contrast recovery so dark regions remain solvable.
5. `create_overlay(...)` → 2× supersampled transparent PNG badges/infographics (min `>=46px` at 1500px).
6. `etsy_mobile_qc(...)` → simulates real `230 px` Etsy mobile search cards to verify legibility & contrast.
7. `export_etsy_pack(...)` → exports 4:5 + 1:1 sRGB (`<=10 MB`) images + `<=15s` listing video into a clean Etsy ZIP.

---

## 5. Delivery Specs & Validation

- **Etsy Listing Gallery:** `4:5` (`1024×1280`, `upscale: 2` → ~2900px) or `1:1` (`1024×1024`).
- **TikTok / Reels Cover & Photo Mode Carousel:** `9:16` (`768×1344` or `1024×1792`, clean top `22%–62%` text zone).
- **Multi-Product Scaling:** Use `apply_catalog(path)` with `katalog.json` instead of hand-creating repetitive single-product projects.
- Always finish with `check_project(project)` and `estimate_plan(project, kind="photo")`.
