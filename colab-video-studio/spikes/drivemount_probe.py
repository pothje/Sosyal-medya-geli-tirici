"""Deneme: `colab drivemount` / `colab auth` ne istiyor? (GPU'suz oturum, ~0.01 CU)

Giris TAMAMLANMAZ: stdin kapali calistirilir, yalniz istemin bicimi ve davranisi gozlenir.
"""
import re
import subprocess
import sys
import time

from studio.colab import CliDriver, ColabError


def probe(d, args, timeout=75):
    t = time.time()
    try:
        cp = subprocess.run([d.exe, *args], capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL,
                            encoding="utf-8", errors="replace", env=d.env)
        out, rc = cp.stdout + cp.stderr, cp.returncode
    except subprocess.TimeoutExpired as e:
        out = "".join(x.decode("utf-8", "replace") if isinstance(x, bytes) else (x or "") for x in (e.stdout, e.stderr))
        rc = "zaman asimi"
    out = re.sub(r"(client_id|state|code_challenge|login_hint)=[^&\s]+", r"\1=<gizli>", out)
    print(f"--- colab {' '.join(args)}  -> {rc} ({time.time() - t:.0f} sn)\n{out[-1800:]}")


def main():
    for s in (sys.stdout, sys.stderr):
        s.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
    d = CliDriver()
    name = "drive-probe-%d" % (int(time.time()) % 100000)
    opened = False
    try:
        st = d.new(name, gpu="cpu", high_mem=False)
        opened = True
        print("oturum:", st.hardware, st.shape)
        probe(d, ["drivemount", "-s", name])
        probe(d, ["ls", "-s", name, "content/drive"], timeout=40)
        probe(d, ["auth", "-s", name])
    except ColabError as e:
        print("HATA:", e)
    finally:
        if opened:
            print("oturum kapatildi." if d.stop(name) else "UYARI: oturum kapatilamadi!")
        print("aktif oturum:", d.usage().active)


main()
