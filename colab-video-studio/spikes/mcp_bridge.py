"""Phase 0: colab-mcp koprusunu kutuphane olarak kur, dosya-tabanli RPC ile sur.

Resmi colab-mcp'den farki: MCP istemcisini tarayici BAGLANDIKTAN SONRA baslatir
(resmi surumde istemci sunucuyla birlikte baslayip zaman asimina ugrayabiliyor).

Kullanim: python bridge.py <calisma_klasoru>
  info.json    -> token, port, url (tarayicida acilacak)
  tools.json   -> baglanti sonrasi arac listesi
  cmd.json     -> {"id": .., "name": .., "args": {..}, "timeout": 120} | {"quit": true}
  result_<id>.json -> cagri sonucu
  bridge.log   -> olay gunlugu
"""
import asyncio
import json
import os
import sys
import time

from fastmcp import Client

from colab_mcp.session import ColabTransport
from colab_mcp.websocket_server import COLAB, SCRATCH_PATH, ColabWebSocketServer

D = sys.argv[1]


def w(name, obj):
    tmp = os.path.join(D, name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(tmp, os.path.join(D, name))


def log(msg):
    with open(os.path.join(D, "bridge.log"), "a", encoding="utf-8") as f:
        f.write(f"{time.strftime('%H:%M:%S')} {msg}\n")


async def main():
    async with ColabWebSocketServer() as wss:
        frag = f"#mcpProxyToken={wss.token}&mcpProxyPort={wss.port}"
        w("info.json", {"token": wss.token, "port": wss.port, "fragment": frag,
                        "url": f"{COLAB}{SCRATCH_PATH}{frag}"})
        log(f"ws sunucusu port {wss.port}; tarayici bekleniyor")
        await asyncio.wait_for(wss.connection_live.wait(), 900)
        log("tarayici baglandi; MCP istemcisi baslatiliyor")
        async with Client(ColabTransport(wss), init_timeout=60) as c:
            log(f"MCP hazir; sunucu bilgisi: {c.initialize_result.serverInfo if c.initialize_result else None}")
            tools = await c.list_tools()
            w("tools.json", [{"name": t.name, "description": t.description, "schema": t.inputSchema}
                             for t in tools])
            log(f"{len(tools)} arac: " + ", ".join(t.name for t in tools))
            end = time.time() + 2400
            n = 0
            while time.time() < end:
                p = os.path.join(D, "cmd.json")
                if os.path.exists(p):
                    with open(p, encoding="utf-8") as f:
                        cmd = json.load(f)
                    os.remove(p)
                    if cmd.get("quit"):
                        log("quit")
                        break
                    n += 1
                    cid = cmd.get("id", n)
                    t0 = time.time()
                    try:
                        if cmd.get("list_tools"):
                            ts = await c.list_tools()
                            out = {"ok": True, "tools": [t.name for t in ts]}
                        else:
                            r = await c.call_tool(cmd["name"], cmd.get("args", {}),
                                                  timeout=cmd.get("timeout", 120), raise_on_error=False)
                            out = {"ok": not r.is_error,
                                   "content": [getattr(x, "text", str(x)) for x in r.content],
                                   "structured": r.structured_content}
                    except Exception as e:  # noqa: BLE001
                        out = {"ok": False, "exc": repr(e)}
                    out["seconds"] = round(time.time() - t0, 2)
                    out["connected"] = wss.connection_live.is_set()
                    w(f"result_{cid}.json", out)
                    log(f"cmd {cid} {cmd.get('name', 'list_tools')} -> ok={out['ok']} {out['seconds']}s")
                if not wss.connection_live.is_set():
                    log("baglanti koptu")
                    break
                await asyncio.sleep(0.4)
    log("cikis")


try:
    asyncio.run(main())
except BaseException as e:  # noqa: BLE001
    log(f"HATA {e!r}")
    raise
