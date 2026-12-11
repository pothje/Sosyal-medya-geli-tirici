"""Zamanlanmis isler ve bildirim.

- Zamanlama: "su saatte baslat" (tek sefer). Kayitlar <ev>/.colab-video-studio/schedule.json'da durur; program
  o saatte ACIK olmalidir (kapaliyken zamani gecen kayit, acilista "kacirildi" olarak isaretlenir, calistirilmaz:
  kullanicinin haberi olmadan kredi harcanmasin).
- Bildirim: is bitince Discord/Slack uyumlu bir webhook'a kisa ileti (yalniz herkese acik https adresleri).
"""
from __future__ import annotations

import json
import threading
import time
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path
from typing import Callable, Optional
from urllib.parse import urlsplit

from . import settings as settings_mod

MISSED_AFTER_S = 15 * 60


def allowed_webhook(url: str) -> bool:
    try:
        u = urlsplit(url)
    except ValueError:
        return False
    host = (u.hostname or "").lower()
    if u.scheme != "https" or not host or "." not in host:
        return False
    private = host in ("localhost",) or host.endswith((".local", ".internal")) or host.startswith(("127.", "10.", "192.168.", "169.254.", "0."))
    if host.startswith("172."):
        try:
            private = private or 16 <= int(host.split(".")[1]) <= 31
        except ValueError:
            pass
    return not private


def notify(url: Optional[str], text: str, opener: Callable = urllib.request.urlopen) -> bool:
    """Webhook'a ileti gonderir; adres yoksa/gecersizse ya da hata olursa False (isi asla dusurmez)."""
    if not url or not allowed_webhook(url):
        return False
    body = json.dumps({"content": text, "text": text}).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json", "User-Agent": "colab-video-studio"})
    try:
        opener(req, timeout=10)
        return True
    except Exception:  # noqa: BLE001
        return False


class Scheduler:
    """Tek seferlik zamanlanmis isler. submit(kind, projects) zamani gelince cagrilir."""

    def __init__(self, submit: Callable[[str, list[str]], object], path: Optional[Path] = None,
                 now: Callable[[], float] = time.time, start: bool = True):
        self.submit, self.now = submit, now
        self.path = path or settings_mod.config_dir() / "schedule.json"
        self.lock = threading.Lock()
        self.items: list[dict] = self._load()
        for it in self.items:                                   # program kapaliyken zamani gecenler
            if it["state"] == "waiting" and self.now() - it["at"] > MISSED_AFTER_S:
                it["state"] = "missed"
        self._save()
        if start:
            threading.Thread(target=self._loop, name="studio-schedule", daemon=True).start()

    def _load(self) -> list[dict]:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            return [x for x in data if isinstance(x, dict) and "at" in x and "projects" in x]
        except (OSError, ValueError):
            return []

    def _save(self) -> None:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.items[-50:], ensure_ascii=False, indent=1), encoding="utf-8")
            tmp.replace(self.path)
        except OSError:
            pass

    def add(self, kind: str, projects: list[str], at_iso: str) -> dict:
        try:
            at = datetime.fromisoformat(at_iso).timestamp()      # yerel saat
        except (TypeError, ValueError):
            raise ValueError("geçersiz tarih/saat") from None
        if at <= self.now() + 30:
            raise ValueError("zaman en az bir dakika sonrası olmalı")
        if at > self.now() + 14 * 86400:
            raise ValueError("en fazla 14 gün sonrası zamanlanabilir")
        item = {"id": uuid.uuid4().hex[:10], "kind": kind, "projects": list(projects), "at": at,
                "at_text": datetime.fromtimestamp(at).strftime("%Y-%m-%d %H:%M"), "state": "waiting", "job": None}
        with self.lock:
            self.items.append(item)
            self._save()
        return item

    def cancel(self, item_id: str) -> dict:
        with self.lock:
            it = next((x for x in self.items if x["id"] == item_id), None)
            if it is None:
                raise KeyError(item_id)
            if it["state"] == "waiting":
                it["state"] = "cancelled"
                self._save()
            return it

    def list(self) -> list[dict]:
        with self.lock:
            return [dict(x) for x in self.items[-20:]]

    def tick(self) -> list[dict]:
        """Zamani gelenleri baslatir; baslatilanlari dondurur."""
        fired = []
        with self.lock:
            due = [x for x in self.items if x["state"] == "waiting" and x["at"] <= self.now()]
        for it in due:
            try:
                job = self.submit(it["kind"], it["projects"])
                it.update(state="started", job=(job or {}).get("id") if isinstance(job, dict) else None)
            except Exception as e:  # noqa: BLE001
                it.update(state="failed", error=str(e)[:300])
            fired.append(it)
        if fired:
            with self.lock:
                self._save()
        return fired

    def _loop(self) -> None:
        while True:
            time.sleep(20)
            try:
                self.tick()
            except Exception:  # noqa: BLE001
                pass
