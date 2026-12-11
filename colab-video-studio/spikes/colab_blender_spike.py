"""Deneme (yerelde calisir): .blend dosyalarini Colab'a gonder, orada render et, PNG'leri indir.

  python spikes/colab_blender_spike.py <blend_klasoru> <cikti_klasoru> [--gpu T4]

Ucuz bir GPU oturumu acar (varsayilan T4), spikes/vm_blender_render.py'yi VM'de ARKA PLANDA
baslatir (exec baglantisi kopsa da is surer), results.json'u yoklayarak bekler,
sonuclari indirir ve oturumu HER DURUMDA kapatir.
"""
import argparse
import json
import sys
import tempfile
import time
from pathlib import Path

from studio.colab import CliDriver, ColabError

HERE = Path(__file__).parent
WAIT_S = 1680            # VM'deki olu-adam (1800 sn) dolmadan birak
LAUNCHER = '''import os, subprocess
os.makedirs("/content/blend_out", exist_ok=True)
if os.path.exists("/content/blend_out/vm.log"):
    print("STUDIO_SPIKE_STARTED (zaten calisiyor)")
else:
    log = open("/content/blend_out/vm.log", "w")
    subprocess.Popen(["python3", "-u", "/content/vm_blender_render.py"], stdout=log,
                     stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
    print("STUDIO_SPIKE_STARTED")
'''


def launch(d, name):
    """VM betigini arka planda baslat; exec koparsa bir kez daha dene (kilit cift calismayi onler)."""
    with tempfile.TemporaryDirectory(prefix="studio_") as td:
        script = Path(td) / "launch.py"
        script.write_text(LAUNCHER, encoding="utf-8")
        for attempt in (1, 2, 3):
            h = d.exec_file(name, script)
            t = time.time()
            while h.running and time.time() - t < 90:
                time.sleep(1)
            if h.running:
                h.kill()
            if any("STUDIO_SPIKE_STARTED" in l for l in h.lines):
                return True
            print(f"  baslatma denemesi {attempt} basarisiz: {h.lines[-1] if h.lines else '(cikti yok)'}")
            time.sleep(5)
    return False


def main():
    p = argparse.ArgumentParser()
    p.add_argument("blend_dir")
    p.add_argument("out_dir")
    p.add_argument("--gpu", default="T4")
    a = p.parse_args()
    for s in (sys.stdout, sys.stderr):
        s.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)

    blends = sorted(Path(a.blend_dir).glob("*.blend"))
    out = Path(a.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    d = CliDriver()
    name = "blender-spike-%d" % (int(time.time()) % 100000)
    before = d.usage()
    print(f"bakiye {before.balance:.2f} CU; {a.gpu} oturumu aciliyor; {len(blends)} sahne")
    t0 = time.time()
    opened = False
    try:
        st = d.new(name, gpu=a.gpu, high_mem=False)
        opened = True
        print(f"oturum hazir: {st.hardware} / {st.shape} ({time.time() - t0:.0f} sn)")
        t = time.time()
        for b in blends:
            d.upload(name, b, f"content/{b.name}")
        d.upload(name, HERE / "vm_blender_render.py", "content/vm_blender_render.py")
        print(f"yukleme: {len(blends)} sahne, {sum(b.stat().st_size for b in blends) / 1e6:.1f} MB, {time.time() - t:.0f} sn")

        if not launch(d, name):
            raise ColabError("VM betigi baslatilamadi")
        print("VM betigi arka planda calisiyor; sonuc bekleniyor")
        t = time.time()
        res, shown = {}, -1
        while time.time() - t < WAIT_S:
            time.sleep(15)
            cur = d.read_json(name, "content/blend_out/results.json")
            if cur:
                res = cur
                n = len(res.get("renders", []))
                if n != shown:
                    shown = n
                    last = res["renders"][-1] if n else {}
                    print(f"  [{time.time() - t:4.0f} sn] adimlar={res.get('steps')} render={n} son={last.get('name')}:{last.get('engine')}")
                if res.get("done") or res.get("error"):
                    break
        else:
            print("UYARI: sure doldu, VM betigi bitmedi")
        print(f"VM isi: {time.time() - t:.0f} sn")

        (out / "results.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
        d.download(name, "content/blend_out/vm.log", out / "vm.log", timeout=120, retries=1)
        t = time.time()
        got = 0
        for r in res.get("renders", []):
            for suffix, key in (("", r.get("engine")), ("_cycles", "cycles")):
                if not (r.get(key) or {}).get("ok") or (suffix == "" and key == "cycles"):
                    continue
                fn = f"{r['name']}{suffix}_0001.png"
                if d.download(name, f"content/blend_out/{fn}", out / fn, timeout=300, retries=1):
                    got += 1
        print(f"indirme: {got} PNG, {time.time() - t:.0f} sn")
    except ColabError as e:
        print("HATA:", e)
    finally:
        if opened:
            print("oturum kapatildi." if d.stop(name) else "UYARI: oturum kapatilamadi!")
        after = d.usage()
        print(f"toplam {time.time() - t0:.0f} sn; harcanan ~{before.balance - after.balance:.2f} CU; aktif oturum {after.active}")


main()
