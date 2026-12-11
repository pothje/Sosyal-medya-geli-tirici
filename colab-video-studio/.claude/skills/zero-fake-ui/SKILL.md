---
name: zero-fake-ui
description: Enforce zero fake chrome, zero dead buttons, function-first simplification, and live Chrome DevTools visual + click verification before shipping any UI in Colab Video Studio. Use whenever designing, rebuilding, auditing, or modifying any UI screen, component, or layout.
---

# Zero Fake UI & Function-First Studio Architecture

This skill codifies the non-negotiable product & engineering discipline for **Colab Video Studio**.

## 1. Zero Fake Chrome (Absolute Prohibition)
- **NEVER** render decorative SVG rooms, fake cartoon canvases, fake histograms that do not measure real pixels, or toolbar buttons whose click handlers only toggle a local label without executing a real studio operation.
- **Every single button, toggle, slider, and input** visible on screen MUST directly map to a real backend API call (`src/studio/server.py`), a real local state filter/sort, or a real file/media action.
- If a capability does not have a real working backend behavior yet, **do not put a placeholder button for it on screen**.

## 2. True Simplification Over Wrapping
- **NEVER** wrap an old cluttered UI inside a flashy new shell while leaving the old pages untouched underneath.
- When redesigning, **replace** cluttered legacy pages and redundant modals cleanly.
- Keep ONLY the real, high-value model, render, library, Colab run, and AI settings; group advanced/rare knobs behind progressive disclosure (`Details` / `Gelişmiş`) instead of dumping 20 controls onto the primary canvas.

## 3. Proven Patterns First (Mobbin + shadcn/ui + Design Skills)
- Before building a screen, consult **Mobbin** for proven real-world desktop/creative tool workflows, apply **`frontend-design`** + **`ui-ux-pro-max`** for visual hierarchy and design tokens, and build controls on real accessible **Tailwind CSS + shadcn/ui (Radix)** primitives rather than ad-hoc hand-rolled CSS blobs.
- After building, audit with **`impeccable`** criteria: ruthlessly cut visual noise, redundant cards, low-contrast micro-text, and unexplained jargon.

## 4. Mandatory Live Verification Loop (Chrome DevTools)
- **NEVER** package a `.app`/`.dmg` or declare a UI redesign done based only on `tsc` / `vite build`.
- Start the real local studio server (`studio serve --port ...`) against the workspace, open the live app via **Chrome DevTools**, take real screenshots, click every primary flow and button, verify zero console/network errors, and visually inspect the screenshots with `read_file` before presenting to the user.
