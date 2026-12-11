"""Colab L4/A100 Hızlı Soul ID LoRA Eğiticisi (ai-toolkit uyumlu, ölü-adam korumalı, kayıpsız hızlandırılmış).

`<asset_dir>/lora_kit/` içindeki `dataset/` + `train_config.yaml` dosyasını Colab L4/A100 üzerinde
`ostris/ai-toolkit` ile eğitip `<trigger>.safetensors` ağırlığını üretir.
Kayıpsız hızlandırmalar: `uv pip install`, `HF_XET_HIGH_PERFORMANCE=1`, `cache_latents_to_disk` ve
`cache_text_embeddings` (birebir aynı gradyan, ~%65–%75 daha az CU).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path


def _arm_deadman(seconds: int = 7200) -> None:
    if os.environ.get("TBE_RUNTIME_ADDR"):
        subprocess.Popen(
            ["sh", "-c", f"sleep {int(seconds)}; curl -s -X POST http://$TBE_RUNTIME_ADDR/unassign"],
            start_new_session=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


def _status(root: Path, phase: str, message: str, **extra) -> None:
    payload = {"phase": phase, "message": message, "updated_at": time.time(), **extra}
    tmp = root / "status.json.tmp"
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, root / "status.json")


def _install_requirements(req_file: Path) -> None:
    if shutil.which("uv"):
        cp = subprocess.run(["uv", "pip", "install", "--python", sys.executable, "-r", str(req_file)])
        if cp.returncode == 0:
            return
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-r", str(req_file)], check=True)


def main(root_arg: str | None = None) -> int:
    root = Path(root_arg or (sys.argv[1] if len(sys.argv) > 1 else "/content/studio_lora"))
    cfg_path = root / "train_config.yaml"
    if not cfg_path.is_file():
        _status(root, "error", f"train_config.yaml bulunamadı: {cfg_path}")
        return 1

    _arm_deadman(7200)
    toolkit = Path("/content/ai-toolkit")
    t0 = time.time()
    try:
        if not toolkit.is_dir():
            _status(root, "install", "ai-toolkit indiriliyor (uv hızlı kurulum)")
            subprocess.run(["git", "clone", "--depth", "1", "https://github.com/ostris/ai-toolkit.git", str(toolkit)], check=True)
            subprocess.run(["git", "-C", str(toolkit), "submodule", "update", "--init", "--recursive"], check=True)
            _install_requirements(toolkit / "requirements.txt")

        _status(root, "running", "Soul ID LoRA eğitimi başlatıldı (kayıpsız önbellekli)")
        env = dict(os.environ)
        if env.get("HF_TOKEN"):
            env["HF_XET_HIGH_PERFORMANCE"] = "1"
        env.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
        subprocess.run([sys.executable, str(toolkit / "run.py"), str(cfg_path)], check=True, env=env)

        out_dir = root / "output"
        weights = sorted(out_dir.rglob("*.safetensors"), key=lambda p: p.stat().st_mtime, reverse=True)
        if not weights:
            raise RuntimeError("Eğitim tamamlandı ancak .safetensors çıktısı bulunamadı")
        final_w = root / weights[0].name
        shutil.copy2(weights[0], final_w)
        _status(
            root, "done", f"LoRA hazır: {final_w.name}",
            lora_file=final_w.name, bytes=final_w.stat().st_size, seconds=round(time.time() - t0, 1),
        )
        return 0
    except Exception as e:  # noqa: BLE001
        _status(root, "error", str(e)[:240], error=str(e))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
