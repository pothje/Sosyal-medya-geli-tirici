"""Phase 1 v0.2 backend tests: per-shot MiniMax-H3 hybrid, 2-tier project history, shot/photo notes & deletes, rename & _trash."""
from __future__ import annotations

import json
import time
from pathlib import Path

import pytest

from studio import history as history_mod
from studio.adapters import minimax_h3
from studio.project import Project, Shot, ensure_layout
from studio.server import Workspace


def test_minimax_h3_per_shot_hybrid_no_realism_leak_on_anyflow2():
    """Same project: 4-step AnyFlow2 product shot stays pure (no realism_people leak, no Pass-2)
    while 26-step Face Pro shot gets realism_people + latent_upscaler + regenerate_2k."""
    s_face = Shot(
        id="h01_face",
        mode="ref",
        length=158,
        preset="full",
        steps=26,
        sampler="res_multistep",
        scheduler="simple",
        realism_people=True,
        upscale_2k=True,
        ref="elena.png",
        audio="vo.wav",
        audio_lock=True,
        prompt="<Picture 1> talking naturally",
    )
    s_prod = Shot(
        id="h02_product",
        mode="ref",
        length=124,
        preset="anyflow2",
        steps=4,
        sampler="euler",
        upscale_2k=False,
        ref="puzzle.png",
        prompt="<Picture 1> sunlit table",
    )
    proj = Project(
        project="hybrid_test",
        model="minimax_h3",
        width=768,
        height=1344,
        components=["ref2va", "anyflow2_4step", "realism_people"],
        shots=[s_face, s_prod],
    )
    errs = minimax_h3.validate(proj, "validated-40")
    assert errs == []

    files = minimax_h3.files_for("validated-40", proj, proj.shots)
    dests = {f.get("dest", f["path"]) for f in files}
    assert any("AnyFlow2-H3-Ref2VA-33B-4step.pt" in d for d in dests)
    assert any("h3-realism-people" in d for d in dests)
    assert any("latent_upscaler" in d for d in dests)
    assert any("regenerate_2k" in d for d in dests)

    # Face shot: 26 steps full + realism_people + Pass-2 2K refiner + AudioLock
    g_face = minimax_h3.build_job(proj, s_face, "validated-40", {"ref": "elena.png", "audio": "vo.wav"})
    assert g_face["8"]["class_type"] == "BasicScheduler"
    assert g_face["8"]["inputs"]["steps"] == 26
    assert "20" not in g_face  # no AnyFlow2 LoRA
    assert "22" in g_face and "h3-realism-people" in g_face["22"]["inputs"]["lora_name"]
    assert "80" in g_face and "85" in g_face and "89" in g_face  # 2K Pass-2 + AudioLock re-lock

    # Product shot: 4-step AnyFlow2 ONLY — NO realism_people leak, NO Pass-2!
    g_prod = minimax_h3.build_job(proj, s_prod, "validated-40", {"ref": "puzzle.png"})
    assert g_prod["20"]["class_type"] == "AnyFlow2LoraLoader"
    assert g_prod["8"]["class_type"] == "AnyFlow2Sigmas"
    assert g_prod["8"]["inputs"] == {"steps": 4, "mode": "ref2va"}
    assert "22" not in g_prod  # realism_people MUST NOT leak onto 4-step AnyFlow2!
    assert "80" not in g_prod  # upscale_2k=False skips Pass-2!


def test_shot_history_note_delete_and_enriched_fields(tmp_path: Path):
    pdir = tmp_path / "demo_hist"
    ensure_layout(pdir)
    s1 = Shot(
        id="s01",
        mode="ref",
        length=124,
        preset="full",
        steps=26,
        realism_people=True,
        upscale_2k=True,
        ref="a.png",
        prompt="<Picture 1> crisp face test",
    )
    proj = Project(project="demo_hist", model="minimax_h3", width=768, height=1344, components=["ref2va"], shots=[s1])
    (pdir / "project.json").write_text(proj.model_dump_json(indent=2), encoding="utf-8")

    mp4 = pdir / "05_outputs/renders/s01.mp4"
    mp4.parent.mkdir(parents=True, exist_ok=True)
    mp4.write_bytes(b"fake-mp4-v1")
    sha1 = history_mod._file_sha256(mp4)
    history_mod.record_video_history(
        pdir, proj, "s01", mp4,
        run_id="run_001", model="minimax_h3", profile="validated-40", digest="d1", sha256=sha1, label="4-adım",
    )

    mp4.write_bytes(b"fake-mp4-v2")
    sha2 = history_mod._file_sha256(mp4)
    history_mod.record_video_history(
        pdir, proj, "s01", mp4,
        run_id="run_002", model="minimax_h3", profile="validated-40", digest="d2", sha256=sha2, label="26-adım",
    )

    res_note = history_mod.update_shot_history_note(pdir, "s01", "run_002", "Yüz çok net, kazanan aday")
    assert res_note["note"] == "Yüz çok net, kazanan aday"

    rows = history_mod.list_shot_history(pdir, "s01")
    assert len(rows) == 2
    by_id = {r["run_id"]: r for r in rows}
    assert by_id["run_002"]["note"] == "Yüz çok net, kazanan aday"
    assert by_id["run_002"]["steps"] == 26
    assert by_id["run_002"]["realism_people"] is True
    assert by_id["run_002"]["upscale_2k"] is True
    assert by_id["run_002"]["active"] is True
    assert by_id["run_001"]["active"] is False

    # Restore v1 -> v1 becomes active
    history_mod.restore_history_version(pdir, "s01", "run_001", restore_settings=False)
    rows2 = {r["run_id"]: r for r in history_mod.list_shot_history(pdir, "s01")}
    assert rows2["run_001"]["active"] is True
    assert rows2["run_002"]["active"] is False

    # Delete unwanted v2
    del_res = history_mod.delete_shot_history_version(pdir, "s01", "run_002")
    assert del_res["deleted"] is True
    assert len(history_mod.list_shot_history(pdir, "s01")) == 1


def test_project_timeline_restore_fork_rename_and_trash(tmp_path: Path):
    ws = Workspace(tmp_path)
    ws.create("alpha_proj", "minimax_h3", 768, 1344, components=["ref2va", "anyflow2_4step"])
    pdir = ws.dir("alpha_proj")
    (pdir / "04_assets/references/ref1.png").write_bytes(b"\x89PNG\r\n\x1a\n")

    # Save rev 1 (4-step)
    raw = ws._raw("alpha_proj")
    raw["shots"] = [{
        "id": "s01", "mode": "ref", "length": 124, "preset": "anyflow2", "steps": 4,
        "ref": "04_assets/references/ref1.png", "prompt": "<Picture 1> first prompt",
    }]
    ws.save("alpha_proj", raw)

    # Save rev 2 (26-step Face Pro + prompt change)
    raw2 = ws._raw("alpha_proj")
    raw2["shots"][0]["preset"] = "full"
    raw2["shots"][0]["steps"] = 26
    raw2["shots"][0]["realism_people"] = True
    raw2["shots"][0]["prompt"] = "<Picture 1> upgraded portrait prompt"
    ws.save("alpha_proj", raw2)

    timeline = history_mod.list_project_history(pdir)
    assert len(timeline) >= 3  # initial + rev1 + current
    assert timeline[0]["current"] is True
    assert any("Prompt değişti" in d for d in timeline[0]["diffs"])
    assert any("Yüz Pro açık" in d for d in timeline[0]["diffs"])

    # Fork an older revision into a new project
    older_rev = timeline[1]["rev_id"]
    forked = history_mod.fork_project_revision(tmp_path, "alpha_proj", older_rev, "alpha_fork")
    assert forked["forked"] is True
    assert (tmp_path / "alpha_fork/04_assets/references/ref1.png").is_file()
    fork_raw = ws._raw("alpha_fork")
    assert fork_raw["shots"][0]["steps"] == 4

    # Restore older revision on alpha_proj (auto-backups current first!)
    before_count = len(history_mod.list_project_history(pdir))
    history_mod.restore_project_revision(pdir, older_rev)
    assert ws._raw("alpha_proj")["shots"][0]["steps"] == 4
    assert len(history_mod.list_project_history(pdir)) == before_count + 1

    # Rename project
    ws.rename_project("alpha_proj", "alpha_renamed")
    assert not (tmp_path / "alpha_proj").exists()
    assert (tmp_path / "alpha_renamed/project.json").is_file()
    assert ws._raw("alpha_renamed")["project"] == "alpha_renamed"

    # Trash -> list -> restore -> trash again -> purge
    arch = ws.archive_project("alpha_renamed")
    tid = arch["trash_id"]
    trash = ws.list_trash()
    assert len(trash) == 1 and trash[0]["trash_id"] == tid and trash[0]["name"] == "alpha_renamed"

    restored = ws.restore_trash_project(tid)
    assert restored["restored"] == "alpha_renamed"
    assert (tmp_path / "alpha_renamed/project.json").is_file()
    assert ws.list_trash() == []

    arch2 = ws.archive_project("alpha_renamed")
    ws.purge_trash_project(arch2["trash_id"])
    assert ws.list_trash() == []


def test_list_all_videos_aggregates_versions_renders_and_drafts_across_projects(tmp_path):
    from PIL import Image
    ws = Workspace(tmp_path)
    p1 = tmp_path / "proj_a"
    (p1 / "04_assets" / "keyframes").mkdir(parents=True)
    (p1 / "05_outputs" / "renders").mkdir(parents=True)
    (p1 / "05_outputs" / "drafts").mkdir(parents=True)
    Image.new("RGB", (64, 64), (90, 90, 90)).save(p1 / "04_assets/keyframes/k1.png")
    (p1 / "project.json").write_text(
        json.dumps({
            "project": "proj_a",
            "model": "minimax_h3",
            "width": 768,
            "height": 1344,
            "shots": [{"id": "s1", "name": "Hook 1", "mode": "i2v", "first": "04_assets/keyframes/k1.png", "prompt": "Walk"}],
        }),
        encoding="utf-8",
    )
    shot_obj = Shot(id="s1", name="Hook 1", mode="i2v", first="04_assets/keyframes/k1.png", prompt="Walk")
    proj_a = Project(project="proj_a", model="minimax_h3", width=768, height=1344, shots=[shot_obj])
    clip = p1 / "05_outputs/renders/s1.mp4"
    clip.write_bytes(b"MP4_V1")
    history_mod.record_video_history(
        p1, proj_a, "s1", clip, run_id="r1", model="minimax_h3", profile="validated-40", digest="d1", sha256=history_mod._file_sha256(clip),
    )
    clip.write_bytes(b"MP4_V2")
    history_mod.record_video_history(
        p1, proj_a, "s1", clip, run_id="r2", model="minimax_h3", profile="validated-40", digest="d2", sha256=history_mod._file_sha256(clip),
    )
    (p1 / "05_outputs/drafts/s1__s99.mp4").write_bytes(b"DRAFT_99")

    p2 = tmp_path / "proj_b"
    (p2 / "05_outputs" / "renders").mkdir(parents=True)
    (p2 / "project.json").write_text(
        json.dumps({
            "project": "proj_b",
            "model": "kandinsky6",
            "width": 480,
            "height": 864,
            "shots": [{"id": "k1", "name": "K6 Hero", "mode": "t2v", "prompt": "Sunlight"}],
        }),
        encoding="utf-8",
    )
    (p2 / "05_outputs/renders/k1.mp4").write_bytes(b"MP4_K6")

    videos = ws.list_all_videos()
    # 2 history versions (proj_a/s1) + 1 draft (s1__s99) + 1 active render without history (proj_b/k1) = 4 videos
    assert len(videos) == 4
    kinds = {v["kind"] for v in videos}
    assert kinds == {"version", "draft", "current"}
    assert {v["project"] for v in videos} == {"proj_a", "proj_b"}
    assert all(v["url"].startswith("/files/") for v in videos)

