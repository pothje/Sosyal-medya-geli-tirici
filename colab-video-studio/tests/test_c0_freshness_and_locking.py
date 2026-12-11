"""C0 tests: truthful photo freshness, zero-write GET, chained partial digests, parent-swap invalidation, locking, and B36 pruning."""
from __future__ import annotations

import json
import threading
from pathlib import Path

from PIL import Image

from studio import etsy_export, photo as photo_mod, server as srv, spec_store
from studio.bundle import file_sha256
from studio.orchestrator import load_index, save_index
from studio.project import DELIVER_DIR, KEYFRAME_DIR, PROJECT_FILE, ensure_layout, load_project


def _make_png(path: Path, size: tuple[int, int] = (256, 256), color: tuple[int, int, int] = (80, 120, 180)) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, color).save(path, "PNG")
    return path


def test_l4_int8_photo_reads_fresh_without_writing_cache(tmp_path: Path):
    ws = srv.Workspace(tmp_path / "ws")
    pdir = ws.root / "l4_proj"
    ensure_layout(pdir)
    # Large input (>1.15 MP) that would trigger conform_input cache write if write_cache=True
    _make_png(pdir / "04_assets/references/big_layout.png", size=(1800, 1800), color=(90, 100, 110))
    _make_png(pdir / KEYFRAME_DIR / "p1.png", size=(1024, 1024), color=(140, 130, 120))
    (pdir / PROJECT_FILE).write_text(json.dumps({
        "project": "l4_proj",
        "model": "flux3_klein",
        "width": 1024,
        "height": 1024,
        "shots": [],
        "photos": [{
            "id": "p1",
            "layout": "04_assets/references/big_layout.png",
            "prompt": "Warm oak tabletop puzzle layout as in <ref_image_0>.",
        }],
    }, indent=2), encoding="utf-8")

    proj = load_project(pdir)
    # Simulate L4 (24 GB -> distilled-int8) generation without touching cache first
    plan_l4 = photo_mod.make_plan(pdir, proj, bucket="24", write_cache=False)
    assert "int8" in plan_l4.profile
    save_index(pdir, {
        "p1": {
            "file": "p1.png",
            "profile": plan_l4.profile,
            "digest": plan_l4.jobs[0].digest,
            "sha256": file_sha256(pdir / KEYFRAME_DIR / "p1.png"),
            "bytes": (pdir / KEYFRAME_DIR / "p1.png").stat().st_size,
        }
    }, photo_mod.OUT_DIR)

    cache_dir = pdir / photo_mod.CACHE_DIR
    assert not cache_dir.exists()

    # Even with default A100 settings, summary() and detail() must report fresh AND create 0 cache files!
    summ = ws.summary("l4_proj")
    det = ws.detail("l4_proj")
    assert summ["pending_photos"] == 0
    assert det["photos"][0]["state"] == "fresh"
    assert det["photos"][0]["stale_reason"] is None
    assert det["photos"][0]["profile"] == plan_l4.profile
    assert not cache_dir.exists(), "Read-only summary/detail must NEVER write to .cache"


def test_partial_chained_digest_matches_full_and_parent_swap_marks_child_stale(tmp_path: Path):
    ws = srv.Workspace(tmp_path / "ws")
    pdir = ws.root / "chain_proj"
    ensure_layout(pdir)
    _make_png(pdir / KEYFRAME_DIR / "hero_layout.png", (256, 256), (100, 100, 100))
    _make_png(pdir / KEYFRAME_DIR / "open_layout.png", (256, 256), (110, 110, 110))
    _make_png(pdir / KEYFRAME_DIR / "hero.png", (256, 256), (200, 50, 50))
    _make_png(pdir / KEYFRAME_DIR / "open.png", (256, 256), (50, 200, 50))
    # Archive an older take of hero in _old
    _make_png(pdir / KEYFRAME_DIR / "_old/hero_1700000000.png", (256, 256), (50, 50, 220))

    (pdir / PROJECT_FILE).write_text(json.dumps({
        "project": "chain_proj",
        "model": "flux3_klein",
        "width": 1024,
        "height": 1024,
        "shots": [],
        "photos": [
            {"id": "hero", "layout": "hero_layout.png", "prompt": "Closed box matching <ref_image_0>."},
            {"id": "open", "layout": "open_layout.png", "refs": [f"{KEYFRAME_DIR}/hero.png"],
             "prompt": "Open box matching <ref_image_0> in same room as <ref_image_1>."},
        ],
    }, indent=2), encoding="utf-8")

    proj = load_project(pdir)
    full_plan = photo_mod.make_plan(pdir, proj, write_cache=False)
    partial_plan = photo_mod.make_plan(pdir, proj, only=["open"], write_cache=False)
    assert len(partial_plan.jobs) == 1
    assert partial_plan.jobs[0].digest == full_plan.jobs[1].digest

    hero_sha = file_sha256(pdir / KEYFRAME_DIR / "hero.png")
    open_sha = file_sha256(pdir / KEYFRAME_DIR / "open.png")
    save_index(pdir, {
        "hero": {"file": "hero.png", "profile": full_plan.profile, "digest": full_plan.jobs[0].digest, "sha256": hero_sha},
        "open": {
            "file": "open.png",
            "profile": full_plan.profile,
            "digest": full_plan.jobs[1].digest,
            "sha256": open_sha,
            "input_shas": {"hero": hero_sha},
        },
    }, photo_mod.OUT_DIR)

    det_before = ws.detail("chain_proj")
    assert [p["state"] for p in det_before["photos"]] == ["fresh", "fresh"]

    # Swap hero to the older take: hero stays fresh, dependent child 'open' becomes pending ('Girdi değişti')!
    det_after = ws.select_photo_version("chain_proj", "hero", f"{KEYFRAME_DIR}/_old/hero_1700000000.png")
    by_id = {p["id"]: p for p in det_after["photos"]}
    assert by_id["hero"]["state"] == "fresh"
    assert by_id["open"]["state"] == "pending"
    assert by_id["open"]["stale_reason"] == "Girdi değişti"


def test_b36_prune_deliverables_moves_stale_jpg_to_trash_and_etsy_uses_keyframe(tmp_path: Path):
    ws = srv.Workspace(tmp_path / "ws")
    pdir = ws.root / "prune_proj"
    ensure_layout(pdir)
    _make_png(pdir / "04_assets/references/layout.png", (256, 256), (100, 100, 100))
    _make_png(pdir / "04_assets/references/ov.png", (256, 256), (255, 255, 255))
    _make_png(pdir / KEYFRAME_DIR / "p1.png", (256, 256), (30, 180, 60))
    stale_jpg = pdir / DELIVER_DIR / "p1.jpg"
    stale_jpg.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (256, 256), (220, 20, 20)).save(stale_jpg, "JPEG")

    (pdir / PROJECT_FILE).write_text(json.dumps({
        "project": "prune_proj",
        "model": "flux3_klein",
        "width": 1024,
        "height": 1024,
        "shots": [],
        "photos": [{"id": "p1", "layout": "04_assets/references/layout.png", "prompt": "Tabletop <ref_image_0>."}],
    }, indent=2), encoding="utf-8")

    # Export Etsy pack: should prune stale gorseller/p1.jpg to _trash and use green keyframes/p1.png!
    res = etsy_export.export_etsy_pack(pdir, include_square=False, include_video=False, make_zip=False)
    assert not stale_jpg.exists()
    trashed = list((pdir / spec_store.TRASH_DIR).rglob("p1.jpg"))
    assert len(trashed) == 1
    assert res["photos"][0]["source"].endswith("keyframes/p1.png")


def test_spec_store_concurrent_update_index_preserves_all_keys(tmp_path: Path):
    pdir = tmp_path / "lock_proj"
    ensure_layout(pdir)
    errors: list[Exception] = []

    def worker(i: int):
        try:
            spec_store.update_index(pdir, KEYFRAME_DIR, {f"p{i}": {"file": f"p{i}.png", "digest": f"d{i}"}})
        except Exception as e:  # noqa: BLE001
            errors.append(e)

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(16)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert errors == []
    idx = load_index(pdir, KEYFRAME_DIR)
    assert len(idx) == 16
    for i in range(16):
        assert idx[f"p{i}"]["digest"] == f"d{i}"
