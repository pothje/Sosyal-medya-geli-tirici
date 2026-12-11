"""Deneme (VM'de, ARKA PLANDA calisir): Colab'da Blender kur, /content/*.blend dosyalarini render et.

Olculenler: Blender indirme/acma suresi, EEVEE'nin ekransiz calisip calismadigi (hangi GPU
surucusuyle), kare basina sure, Cycles (GPU) ile ayni karenin suresi.
Sonuc: /content/blend_out/results.json (her adimda guncellenir, bitince "done": true) + PNG'ler.

Ilk denemeden ders: EEVEE render'i ~10 dk cikti vermeden takildi ve exec baglantisi koptu.
Bu yuzden (1) betik exec akisina bagli degil, (2) her render'in sure siniri var,
(3) NVIDIA EGL/Vulkan ICD dosyalari eksikse yazilir (Colab'da surucu APT ile kurulmadigi icin
glvnd NVIDIA'yi bulamaz ve Mesa yazilim render'ina duser).
"""
import glob
import json
import os
import re
import subprocess
import time

VERSION = "5.3.0"                      # yereldeki Blender ile AYNI olmali (.blend uyumu)
URL = "https://download.blender.org/release/Blender5.3/blender-%s-linux-x64.tar.xz" % VERSION
IN, OUT = "/content", "/content/blend_out"
EEVEE_TIMEOUT, CYCLES_TIMEOUT, DEADMAN_S = 180, 300, 1800
EGL_ICD = "/usr/share/glvnd/egl_vendor.d/10_nvidia.json"
VK_ICD = "/usr/share/vulkan/icd.d/nvidia_icd.json"
GPU_LINE = re.compile(r"llvmpipe|softpipe|nvidia|tesla|renderer|vendor|vulkan|opengl|egl|backend", re.I)
CYCLES = ("import bpy; s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.device='GPU'; "
          "s.cycles.samples=128; s.cycles.use_denoising=True; "
          "p=bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type='OPTIX'; "
          "p.get_devices(); [setattr(d,'use',True) for d in p.devices]; "
          "print('CYCLES_DEVICES', [(d.name, d.type, d.use) for d in p.devices])")


def sh(cmd, timeout=900):
    t = time.time()
    try:
        cp = subprocess.run(cmd, shell=isinstance(cmd, str), capture_output=True, text=True, timeout=timeout)
        return cp.returncode, (cp.stdout + cp.stderr), round(time.time() - t, 1)
    except subprocess.TimeoutExpired as e:
        out = "".join(x.decode("utf-8", "replace") if isinstance(x, bytes) else (x or "") for x in (e.stdout, e.stderr))
        return -9, out + "\nSURE_ASIMI %ss" % timeout, round(time.time() - t, 1)


def save(res):
    tmp = OUT + "/results.json.tmp"
    with open(tmp, "w") as fh:
        json.dump(res, fh, indent=1)
    os.replace(tmp, OUT + "/results.json")


def gpu_lines(out, limit=14):
    seen = []
    for line in out.splitlines():
        line = line.strip()
        if GPU_LINE.search(line) and line not in seen:
            seen.append(line[:200])
    return seen[:limit]


def setup_gl(res):
    """NVIDIA EGL/Vulkan suruculerini glvnd'ye tanit (dosya yoksa yaz)."""
    _, libs, _ = sh("ldconfig -p | grep -iE 'libEGL_nvidia|libGLX_nvidia|libnvidia-egl|libnvidia-glcore|libvulkan' | awk '{print $1}' | sort -u")
    info = {"libs": libs.split(), "egl_icd_existed": os.path.isfile(EGL_ICD), "vk_icd_existed": os.path.isfile(VK_ICD)}
    try:
        if not info["egl_icd_existed"] and "libEGL_nvidia.so.0" in info["libs"]:
            os.makedirs(os.path.dirname(EGL_ICD), exist_ok=True)
            with open(EGL_ICD, "w") as fh:
                json.dump({"file_format_version": "1.0.0", "ICD": {"library_path": "libEGL_nvidia.so.0"}}, fh)
            info["egl_icd_written"] = True
        if not info["vk_icd_existed"] and "libGLX_nvidia.so.0" in info["libs"]:
            os.makedirs(os.path.dirname(VK_ICD), exist_ok=True)
            with open(VK_ICD, "w") as fh:
                json.dump({"file_format_version": "1.0.0",
                           "ICD": {"library_path": "libGLX_nvidia.so.0", "api_version": "1.3.0"}}, fh)
            info["vk_icd_written"] = True
    except OSError as e:
        info["error"] = str(e)
    res["gl"] = info
    print("GL:", json.dumps(info), flush=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    # Kredi korumasi: ne olursa olsun DEADMAN_S sonra VM kapanir.
    subprocess.Popen(["sh", "-c", "sleep %d; curl -s -X POST http://$TBE_RUNTIME_ADDR/unassign" % DEADMAN_S],
                     start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    res = {"blender": VERSION, "done": False, "steps": {}, "renders": []}
    _, gpu, _ = sh("nvidia-smi --query-gpu=name,memory.total --format=csv,noheader")
    res["gpu"] = gpu.strip()
    print("GPU:", res["gpu"], flush=True)
    save(res)

    rc, out, sec = sh("wget -q %s -O /content/blender.tar.xz" % URL)
    res["steps"]["download_s"] = sec
    rc2, out2, sec2 = sh("tar -xf /content/blender.tar.xz -C /content")
    res["steps"]["extract_s"] = sec2
    rc3, out3, sec3 = sh("apt-get -qq install -y libegl1 libgl1 libxi6 libxxf86vm1 libxfixes3 libxrender1 "
                         "libxkbcommon0 libsm6 libice6 libvulkan1 > /dev/null 2>&1")
    res["steps"]["apt_s"] = sec3
    setup_gl(res)
    bl = "/content/blender-%s-linux-x64/blender" % VERSION
    rc4, ver, _ = sh([bl, "--version"])
    res["steps"]["version"] = ver.strip().splitlines()[0] if ver.strip() else "?"
    print("kurulum: indirme %ss, acma %ss, apt %ss -> %s" % (sec, sec2, sec3, res["steps"]["version"]), flush=True)
    if rc or rc2 or rc4:
        res["error"] = "Blender kurulamadi: %s %s %s" % (out[-300:], out2[-300:], ver[-300:])
    save(res)

    files = sorted(glob.glob(IN + "/*.blend"))
    eevee_modes = [("eevee", []), ("eevee_vulkan", ["--gpu-backend", "vulkan"])]
    for f in files if "error" not in res else []:
        name = os.path.splitext(os.path.basename(f))[0]
        png = "%s/%s_0001.png" % (OUT, name)
        rec = {"name": name}
        for label, extra in eevee_modes:
            rc, out, sec = sh([bl, "-b", "--debug-gpu"] + extra + [f, "-o", "%s/%s_####" % (OUT, name), "-F", "PNG", "-f", "1"],
                              timeout=EEVEE_TIMEOUT)
            ok = rc == 0 and os.path.isfile(png)
            rec[label] = {"ok": ok, "seconds": sec, "gpu": gpu_lines(out), "tail": "" if ok else out[-900:]}
            print("%s %s: %s (%ss) %s" % (name, label, "OK" if ok else "BASARISIZ", sec, rec[label]["gpu"][:3]), flush=True)
            if ok:
                rec["engine"] = label
                break
        if f == files[0]:
            # Sonraki dosyalarda yalniz calisan EEVEE yolu denenir (hic calismadiysa dogrudan Cycles).
            eevee_modes = [m for m in eevee_modes if m[0] == rec.get("engine")]
        # Cycles: ilk dosyada her durumda (sure karsilastirmasi), digerlerinde yalniz EEVEE basarisizsa.
        if "engine" not in rec or f == files[0]:
            cyc = "%s/%s_cycles_0001.png" % (OUT, name)
            rc, out, sec = sh([bl, "-b", f, "--python-expr", CYCLES, "-o", "%s/%s_cycles_####" % (OUT, name),
                               "-F", "PNG", "-f", "1"], timeout=CYCLES_TIMEOUT)
            ok = rc == 0 and os.path.isfile(cyc)
            dev = [l for l in out.splitlines() if l.startswith("CYCLES_DEVICES")]
            rec["cycles"] = {"ok": ok, "seconds": sec, "devices": dev[-1] if dev else "", "tail": "" if ok else out[-900:]}
            print("%s cycles: %s (%ss)" % (name, "OK" if ok else "BASARISIZ", sec), flush=True)
            rec.setdefault("engine", "cycles" if ok else None)
        res["renders"].append(rec)
        save(res)

    res["done"] = True
    save(res)
    print("STUDIO_BLENDER_SPIKE_DONE", json.dumps(res["steps"]), flush=True)


main()
