# Colab Video Studio — Claude Code Operating Manual

> Read `HANDOFF_CLAUDE.md` at the start of your first session for full context on recent work, workspace assets, and next priorities.

## 1. Product Purpose & Architecture
**Colab Video Studio** is a local-first cross-platform (macOS & Windows) desktop application (React + TypeScript + Tailwind CSS v4 + shadcn/ui + Tauri v2 + Python HTTP engine) for AI photo & video production using Google Colab GPUs (FLUX 3 Image Klein, FLUX.2 Dev, Qwen-Image-Edit, LTX-2.5, Wan 2.2, MiniMax-H3, InfiniteTalk, Blender Cycles) and optional BYOK cloud engines.

### Key Paths
- **Repo root:** `<repo-root>` (current working directory)
- **Active user workspace:** `~/Documents/Colab Video Studio` (override with `STUDIO_WORKSPACE`)
  - Persistent `@handle` asset library: `<workspace>/_library`
- **Python backend:** `src/studio/` (HTTP server in `src/studio/server.py`, settings in `src/studio/settings.py`, multi-provider Director AI in `src/studio/ai/`, lossless optimizer in `src/studio/optimizer.py`)
- **Frontend UI (newly rebuilt from scratch):** `ui/src/`
  - API client: `ui/src/api.ts`
  - Prompt linter & templates: `ui/src/utils/promptLint.ts`
  - Monochrome Anthracite design tokens: `ui/src/styles/tailwind.css`
  - Accessible Radix + Tailwind v4 primitives: `ui/src/components/ui/` (19 shadcn/ui `radix-nova` primitives)
  - App shell & drawers: `ui/src/App.tsx`, `ui/src/context/StudioContext.tsx`, `ui/src/components/TopBar.tsx`, `JobsSheet.tsx`, `AISheet.tsx`
  - On-demand project dialogs: `RetouchDialog.tsx`, `ExportDialog.tsx`, `BlenderToolsDialog.tsx`
  - 3 core views: `ui/src/views/ProductionView.tsx` (+ `PhotoInspector.tsx`, `VideoInspector.tsx`), `LibraryView.tsx`, `SettingsView.tsx`

## 2. Hard Non-Negotiable Rules
1. **ZERO FAKE UI / ZERO DEAD BUTTONS (Read `.claude/skills/zero-fake-ui/SKILL.md`):**
   - Never add decorative SVG rooms, fake histograms, fake toolbars, or placeholder buttons that do not execute a real backend API call or real UI filter/action.
   - Never re-introduce cluttered multi-theme pickers or wrap old pages in flashy shells.
   - Keep **Settings** strictly focused on real model, GPU, optimization, account, AI, and workspace settings.
2. **Aesthetic Direction (User-Approved):**
   - **Saf Monokrom Antrasit + Beyaz/Gümüş** (Apple Pro / Linear restraint): color-neutral graphite surfaces (`oklch(0.155 0.004 260)` background, `oklch(0.185 0.004 260)` cards) so generated photos and videos are never visually tinted. Crisp white/silver primary CTA (`--primary`), semantic colors strictly for status indicators paired with icons/text.
   - Typography: `Geist Variable` for UI, `JetBrains Mono Variable` (`tabular-nums`) strictly for metrics/seeds/dimensions/handles.
   - Always check `.claude/skills/frontend-design`, `.claude/skills/impeccable`, and `.claude/skills/ui-ux-pro-max` before making UI changes.
3. **NEVER Spend Colab Credits (CU) Automatically:**
   - Never start Colab render/photo/video jobs without explicit user approval.
   - Never leave orphan Colab GPU sessions running.
4. **Mandatory Live Visual Verification Before Packaging:**
   - Never ship or package an app build based only on `tsc` / `vite build`.
   - Start `studio serve` against a scratch/test workspace, inspect the live UI in Chrome/Playwright, verify 0 console/network errors and visually inspect screenshots, then build.
5. **Single Clean macOS Install:**
   - After building `bash tools/build_mac.sh`, copy `ui/src-tauri/target/release/bundle/macos/Colab Video Studio.app` to `/Applications/Colab Video Studio.app`, remove the duplicate bundle copy inside `ui/src-tauri/target/release/bundle/macos/` (and run `xattr -cr "/Applications/Colab Video Studio.app"`), so Spotlight never shows two copies of the app.
6. **Communication Language:** Respond to the user in clear, concise **Turkish**.

## 3. Essential Commands
```bash
# Backend tests (currently 387/387 passing)
.venv/bin/pytest -q

# Frontend type-check & production build
cd ui && npx tsc --noEmit && npm run build

# Run local studio engine serving the built UI
.venv/bin/python -m studio.cli serve \
  --workspace "$HOME/Documents/Colab Video Studio" \
  --port 8765 \
  --ui ui/dist --dev

# Frontend hot-reload dev mode (proxies /api and /files to 127.0.0.1:8765)
cd ui && npm run dev

# Full macOS .app + .dmg build
bash tools/build_mac.sh --skip-tests
```

## 4. Available Project Skills (`.claude/skills/`)
- `zero-fake-ui`: Hard anti-fake-chrome & Chrome verification discipline.
- `frontend-design`: Intentional visual identity & anti-AI-slop design craft.
- `impeccable`: Operate-mode craft floor, layout/hierarchy/a11y critique & polish.
- `ui-ux-pro-max`: Local searchable design intelligence DB (`python3 .claude/skills/ui-ux-pro-max/scripts/search.py`).
- `higgsfield-director`: Still-First production discipline, 6/13-block prompts, character/prop/location sheets & AI slop QC.
