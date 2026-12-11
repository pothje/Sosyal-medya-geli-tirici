"""Kurgu: komut uretimi (ffmpeg'siz) ve gercek ffmpeg ile kisa bir uctan uca deneme."""
import shutil
import subprocess
from pathlib import Path

import pytest

from studio import accounts, edit, settings
from studio.edit import Clip
from studio.project import RENDER_DIR, Project, ProjectError

HAVE_FFMPEG = bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))


def opts(**over):
    return edit.normalize_options(over)


def clips(n=2, audio=True):
    return [Clip(Path(f"c{i}.mp4"), 5.0, audio, f"c{i}") for i in range(n)]


def fc(cmd):
    return cmd[cmd.index("-filter_complex") + 1]


def test_target_size_crops_or_pads_from_the_source():
    assert edit.target_size(768, 1344, "source") == (768, 1344)
    assert edit.target_size(768, 1344, "9:16") == (768, 1344)                 # zaten 9:16
    assert edit.target_size(768, 1344, "4:5") == (768, 960)                   # kirparak
    assert edit.target_size(768, 1344, "1:1") == (768, 768)
    assert edit.target_size(768, 1344, "16:9") == (768, 432)
    assert edit.target_size(768, 1344, "1:1", "blur") == (1344, 1344)         # bulanik arka planla sigdirarak
    assert edit.target_size(1344, 768, "9:16") == (432, 768)
    with pytest.raises(ProjectError):
        edit.target_size(768, 1344, "3:2")


def test_options_are_clamped_and_validated():
    o = opts(transition="fade", transition_s=9, music_volume=3, aspects=["4:5", "4:5", "source"], end_card_s=0.1)
    assert o["transition_s"] == 1.5 and o["music_volume"] == 1.0 and o["aspects"] == ["4:5", "source"] and o["end_card_s"] == 1.0
    assert opts(bilinmeyen=1) == edit.normalize_options(None)
    for bad in ({"transition": "wipe"}, {"fit": "stretch"}, {"aspects": ["2:1"]}):
        with pytest.raises(ProjectError):
            opts(**bad)


def test_cut_concatenates_and_normalizes_loudness():
    cmd = edit.build_command(clips(3), Path("out.mp4"), 768, 1344, 24, opts())
    g = fc(cmd)
    assert cmd.count("-i") == 3
    assert "concat=n=3:v=1:a=1[cv][ca]" in g and "xfade" not in g
    assert g.count("scale=768:1344:force_original_aspect_ratio=increase,crop=768:1344") == 3
    assert "loudnorm=I=-16" in g and cmd[cmd.index("-t") + 1] == "15.000"
    assert cmd[-1] == "out.mp4" and "libx264" in cmd and "+faststart" in cmd


def test_fade_chains_xfade_with_running_offsets():
    cmd = edit.build_command(clips(3), Path("o.mp4"), 768, 1344, 24, opts(transition="fade", transition_s=0.5))
    g = fc(cmd)
    assert "xfade=transition=fade:duration=0.500:offset=4.500[xv1]" in g
    assert "xfade=transition=fade:duration=0.500:offset=9.000[xv2]" in g
    assert g.count("acrossfade=d=0.500") == 2 and "concat=" not in g
    assert cmd[cmd.index("-t") + 1] == "14.000"                                # 15 - 2 x 0.5


def test_silent_clips_get_a_silent_track_and_no_loudnorm():
    cmd = edit.build_command(clips(2, audio=False), Path("o.mp4"), 720, 1280, 16, opts())
    g = fc(cmd)
    assert g.count("anullsrc=r=48000:cl=stereo,atrim=0:5.000") == 2 and "loudnorm" not in g
    muted = fc(edit.build_command(clips(2), Path("o.mp4"), 720, 1280, 16, opts(keep_audio=False)))
    assert "[0:a]" not in muted and "loudnorm" not in muted


def test_music_is_looped_trimmed_and_mixed():
    cmd = edit.build_command(clips(2), Path("o.mp4"), 768, 1344, 24, opts(music_volume=0.3), music=Path("m.mp3"))
    g = fc(cmd)
    i = cmd.index("-stream_loop")
    assert cmd[i:i + 4] == ["-stream_loop", "-1", "-i", "m.mp3"]
    assert "[2:a]aresample=48000" in g and "volume=0.300" in g and "atrim=0:10.000" in g
    assert "amix=inputs=2:duration=first:normalize=0[mixed]" in g and "[mixed]loudnorm" in g


def test_end_card_is_drawn_from_text_files(tmp_path):
    brand = {"name": "VillaLush Studio", "tagline": "El yapımı: %20 'indirim'", "cta": "", "color": "#ffd60a"}
    cs = clips(1) + [Clip(None, 2.5, False, "son_kart")]
    logo = tmp_path / "logo.png"
    logo.write_bytes(b"x")
    cmd = edit.build_command(cs, Path("o.mp4"), 768, 1344, 24, opts(end_card=True), brand=brand, logo=logo,
                             text_dir=tmp_path, font=None)
    g = fc(cmd)
    assert "color=c=0x09090B:s=768x1344:r=30:d=2.500[card0]" in g
    assert g.count("drawtext=expansion=none:textfile=") == 2                   # bos 'cta' satiri cizilmez
    assert (tmp_path / "card_tagline.txt").read_text(encoding="utf-8") == "El yapımı: %20 'indirim'"     # kacis yok
    assert "indirim" not in g and "[1:v]scale=" in g and "overlay=(W-w)/2" in g                          # logo ikinci girdi
    assert "concat=n=2" in g and cmd[cmd.index("-t") + 1] == "7.500"


def test_blur_fit_keeps_the_whole_frame():
    g = fc(edit.build_command(clips(1), Path("o.mp4"), 1344, 1344, 24, opts(fit="blur")))
    assert "boxblur" in g and "force_original_aspect_ratio=decrease" in g and "overlay=(W-w)/2:(H-h)/2" in g


def test_brand_settings_are_validated(tmp_path):
    logo = tmp_path / "l.png"
    logo.write_bytes(b"x")
    v = settings.validate({"brand": {"name": "  Villa   Lush ", "color": "#ffd60a", "logo": str(logo)}})
    assert v == {"brand": {"name": "Villa Lush", "color": "#FFD60A", "logo": str(logo)}}
    assert settings.validate({"brand": {"logo": ""}}) == {"brand": {"logo": None}}
    for bad in ({"color": "mavi"}, {"logo": str(tmp_path / "yok.png")}):
        with pytest.raises(ValueError):
            settings.validate({"brand": bad})


def test_ffmpeg_install_opens_a_terminal_with_the_package_manager(monkeypatch):
    calls = []
    monkeypatch.setattr(accounts.sys, "platform", "win32")
    monkeypatch.setattr(accounts.shutil, "which", lambda n: "C:/x/winget.exe" if n == "winget" else None)
    out = accounts.ffmpeg_install_terminal(popen=calls.append)
    assert out["started"] and out["command"].startswith("winget install --id Gyan.FFmpeg")
    assert calls[0][:5] == ["cmd", "/c", "start", "ffmpeg kurulumu", "cmd"]
    monkeypatch.setattr(accounts.shutil, "which", lambda n: None)
    with pytest.raises(accounts.AccountError):
        accounts.ffmpeg_install_terminal(popen=calls.append)


def test_edit_needs_at_least_one_clip(tmp_path, monkeypatch):
    p = Project.model_validate({"project": "p", "model": "wan22", "width": 720, "height": 1280,
                                "shots": [{"id": "a", "mode": "i2v", "first": "a.png", "prompt": "x"}]})
    monkeypatch.setattr(edit, "tool", lambda name: name)
    with pytest.raises(ProjectError, match="once shot'lari uret"):
        edit.edit_project(tmp_path, p)


@pytest.mark.skipif(not HAVE_FFMPEG, reason="ffmpeg yok")
def test_real_edit_with_fade_end_card_and_two_aspects(tmp_path):
    d = tmp_path / "proj"
    (d / RENDER_DIR).mkdir(parents=True)
    for name, color, audio in (("a", "red", True), ("b", "blue", False)):
        cmd = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={color}:s=192x336:r=24:d=1.5"]
        cmd += ["-f", "lavfi", "-i", "sine=frequency=440:duration=1.5"] if audio else []
        cmd += ["-pix_fmt", "yuv420p", "-shortest", str(d / RENDER_DIR / f"{name}.mp4")]
        subprocess.run(cmd, check=True)
    p = Project.model_validate({"project": "proj", "model": "wan22", "width": 192, "height": 336, "shots": [
        {"id": "a", "mode": "i2v", "first": "a.png", "prompt": "x"},
        {"id": "b", "mode": "i2v", "first": "a.png", "prompt": "x"},
        {"id": "eksik", "mode": "i2v", "first": "a.png", "prompt": "x"},
    ]})
    rec = edit.edit_project(d, p, {"transition": "fade", "transition_s": 0.3, "end_card": True, "end_card_s": 1.0,
                                   "aspects": ["source", "1:1"]}, {"name": "Mağaza Şık", "cta": "%50 indirim"})
    assert rec["missing"] == ["eksik"] and rec["clips"] == ["a", "b", "son_kart"]
    outs = {o["aspect"]: o for o in rec["outputs"]}
    assert (outs["source"]["width"], outs["source"]["height"]) == (192, 336) and (outs["1:1"]["width"], outs["1:1"]["height"]) == (192, 192)
    for o in rec["outputs"]:
        f = d / edit.FINAL_DIR / o["file"]
        seconds, has_audio = edit.probe(f)
        assert has_audio and seconds == pytest.approx(1.5 + 1.5 + 1.0 - 2 * 0.3, abs=0.15)
    assert edit.load_final(d)["options"]["transition"] == "fade"
