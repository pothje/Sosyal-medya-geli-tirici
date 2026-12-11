"""VM giris noktasi:  python main.py /content/studio

Akis: olu-adam zamanlayicisi -> on kontrol -> kurulum -> agirliklar -> ComfyUI -> kuyruk ->
bekleme (yerel taraf ciktilari indirip oturumu kapatir) -> kendi kendini kapatma.
Her durumda VM'in acik kalmamasi garanti edilir.
"""
import json
import os
import sys
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bootstrap  # noqa: E402
import worker  # noqa: E402
from statusfile import Status, unassign  # noqa: E402


def main(root):
    with open(os.path.join(root, "run.json"), encoding="utf-8") as f:
        cfg = json.load(f)
    limits = cfg["limits"]
    st = Status(root)
    st.data["info"]["run_id"] = cfg.get("run_id")
    st.save()
    st.start_telemetry()
    grace = limits.get("error_grace_s", 180)
    finished_ok = False
    try:
        armed = bootstrap.arm_deadman(limits["max_session_s"])
        st.log("olu-adam zamanlayicisi: %s (%d dk)" % ("kuruldu" if armed else "Colab disi, yok", limits["max_session_s"] // 60))

        st.set(phase="preflight", message="GPU ve depo kontrolu")
        bootstrap.preflight(cfg, st)

        st.set(phase="install", message="ComfyUI ve node'lar kuruluyor")
        t0 = time.time()
        bootstrap.install(cfg, st, root)
        st.data["info"]["install_seconds"] = round(time.time() - t0)

        st.set(phase="weights", message="agirliklar indiriliyor")
        bootstrap.download_weights(cfg, st)
        bootstrap.stage_inputs(cfg, st, root)

        st.set(phase="starting_comfy", message="ComfyUI baslatiliyor")
        comfy_proc = [bootstrap.start_comfy(cfg, st, root)]

        def _restart_no_sage():
            comfy_proc[0] = bootstrap.restart_comfy_without_sage(cfg, st, root, prev_proc=comfy_proc[0])

        failed = worker.run_jobs(
            root,
            cfg,
            st,
            input_dir=os.path.join(bootstrap.COMFY_DIR, "input"),
            restart_without_sage=_restart_no_sage,
        )
        st.set(phase="done", message="%d shot bitti, %d hatali" % (len(cfg["jobs"]) - len(failed), len(failed)))
        grace = limits.get("done_grace_s", 900)
        finished_ok = True
    except Exception as e:  # noqa: BLE001
        st.log("DURDU: %s" % e)
        st.set(phase="error", error=str(e)[:3000], message="kurulum/isleme durdu")
        st.event("fatal", error=str(e)[:3000], trace=traceback.format_exc()[-3000:])
    finally:
        # Yerel taraf ciktilari/gunlukleri indirip `colab stop` cagirir; cagirmazsa VM kendini kapatir.
        st.log("kapanmadan once %d sn bekleniyor" % grace)
        end = time.time() + grace
        keep = os.path.join(root, "keep_now")
        while time.time() < end and not os.path.exists(os.path.join(root, "stop_now")) and not os.path.exists(keep):
            time.sleep(2)
        if finished_ok and os.path.exists(keep):
            # Yerel taraf oturumu siradaki is icin acik tutmak istiyor. VM kendini KAPATMAZ; ama yerel program
            # olurse bos kalmasin diye kisa bir olu-adam kurulur. Siradaki is kendi zamanlayicisini yeniden kurar.
            try:
                with open(keep, encoding="utf-8") as f:
                    idle = int(json.load(f).get("idle_s", 180))
            except Exception:  # noqa: BLE001
                idle = 180
            idle = max(30, min(idle, 1800))
            bootstrap.arm_deadman(idle + 240)
            st.log("oturum %d sn acik tutuluyor (yeni is gelmezse VM %d sn sonra kendini kapatir)" % (idle, idle + 240))
            st.save()
            with open(os.path.join(root, "kept.json"), "w", encoding="utf-8") as f:
                json.dump({"t": time.time(), "idle_s": idle, "run_id": cfg.get("run_id")}, f)
            sys.stdout.flush()
            os._exit(0)                      # telemetri is parcacigi beklenmeden cik; ComfyUI calismaya devam eder
        st.log("VM serbest birakiliyor")
        unassign()


if __name__ == "__main__":
    main(sys.argv[1])
