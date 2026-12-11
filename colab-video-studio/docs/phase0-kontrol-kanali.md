# Phase 0 — kontrol kanalı ölçümü

Tarih: 2026-11-16 · Hesap: Colab Pro (349 CU) · Makine: Windows 11, CLI doğrudan Windows'ta (WSL değil)

## Karar

**Birincil sürücü: `google-colab-cli` (v0.8.0).** Planın gerektirdiği her işlem gerçek bir A100 oturumunda çalıştı.
`colab-mcp` da ölçüldü: yalnız kullanıcı ekran başında ve Colab sekmesi ön plandayken çalışıyor, oturum/GPU/dosya aracı yok. Etkileşimli yedek olarak kalır.

## CliDriver — ölçülenler

| Test | Sonuç |
|---|---|
| Kurulum (Windows, resmî olarak desteklenmiyor) | Çalışıyor. `UV_TOOL_DIR=%USERPROFILE%\.local\share\uv\tools` ile kurulmalı (aşağıda). |
| Giriş | Kopyala-yapıştır OAuth; token Windows Kimlik Bilgisi Yöneticisi'nde kalıcı. |
| `colab new --gpu A100 --high-mem` | 7 sn'de hazır. Gelen: **A100-SXM4-80GB**, 175 GB RAM, 253 GB disk, 12 CPU. |
| `colab exec -f` | Çalışıyor, stdout canlı akıyor; ~14 sn sabit bağlantı yükü. |
| `colab upload` / `download` | Hash'ler eşit. 5 MB: 9 sn; 40 MB: 28–34 sn (~1.3 MB/sn, ~5 sn sabit yük). |
| İş çalışırken durum okuma | `download` kernel meşgulken çalışıyor (4.8 sn; bir kez 35 sn). `status` → `BUSY`. |
| İş çalışırken ikinci `exec` | Sıraya giriyor (kernel tek iş yürütür). |
| Yerel süreç ölünce | **VM'deki iş devam ediyor** (sayaç 32 → 65). |
| VM'in kendini kapatması | `runtime.unassign()` istemci yokken çalıştı; 80 sn sonra oturum yok, harcama 0/saat. |
| `colab usage` | Bakiye, saatlik hız ve aktif oturum sayısını veriyor. A100 yüksek RAM: **8.88 CU/saat**. |
| Kilitli ekran | Tüm testler bilgisayar kilitliyken, kullanıcı uzaktayken geçti. |
| Toplam maliyet | ~12 dk, 1.47 CU. |

## Sürücü tasarımına etkileri

- **Uzak yollar `/` köküne göre.** `upload x.bin` → `/x.bin`. Her zaman `content/...` yaz.
- **Her CLI çağrısına zaman aşımı + yeniden deneme.** `exec` bir kez "Connection was lost" ile hiç başlamadı; `sessions` bir kez 90 sn'den uzun takıldı. İşçi, zaten çalışıyorsa ikinci kez başlamamalı (kilit dosyası).
- **Telemetri dosya kanalından:** işçi `content/…/status.json` yazar, sürücü `download` ile okur. İkinci `exec` ile durum sorulamaz.
- **Ölü-adam zamanlayıcısı kernel'e bağlı değil:** `unassign`, VM içindeki `http://$TBE_RUNTIME_ADDR/unassign` adresine POST. Herhangi bir süreç çağırabilir:
  `nohup sh -c 'sleep N; curl -s -X POST http://$TBE_RUNTIME_ADDR/unassign' &`
- **40/80 GB seçilemiyor;** `--gpu A100` hangisi boşsa onu veriyor. VRAM kovası denetimi şart.
- **Ağırlık transferi için değil:** 1.3 MB/sn yalnız kare, yapılandırma ve mp4 için uygun. Ağırlıklar VM'de HF'den iner.
- **VM imajı:** Python 3.13.16, torch 2.14.1+cu130, numpy 2.4.6, huggingface_hub 1.33.0; `uv`, `hf`, `ffmpeg`, `git` hazır.
- **Log saatleri UTC.**

## Windows kurulum tuzağı

Claude masaüstü uygulaması paketli (MSIX) olduğu için içinden `%APPDATA%` altına yazılanlar
`%LOCALAPPDATA%\Packages\Claude_…\LocalCache\Roaming\` altına düşüyor ve normal terminal göremiyor.
Varsayılan `uv tool install` bu yüzden "uv trampoline failed to canonicalize script path" hatası verdi.
Programın kurulumu hiçbir şeyi `%APPDATA%` altına koymamalı.

## McpDriver — ölçülenler (kullanıcı ekran başındayken, `spikes/mcp_bridge.py` ile)

| Test | Sonuç |
|---|---|
| Bağlantı | Kuruldu. Colab sayfasında **"Connect to a local Colab MCP server" onay penceresi** çıkıyor; "Connect" tıklanmadan bağlanmıyor. Aynı anda tek notebook bağlanabiliyor. |
| Araç yüzeyi | 7 araç: `add_code_cell`, `add_text_cell`, `delete_cell`, `get_cells`, `move_cell`, `run_code_cell`, `update_cell`. **Oturum açma, GPU/RAM seçme, dosya aktarma, oturum kapatma aracı yok.** |
| Scratch notebook'ta hücre çalıştırma | Varsayılan **CPU** makinesine bağlandı (GPU yok, 13.3 GB RAM). "Boş kernel" sorununun kaynağı bu. |
| Sekme arka plandayken | Kullanılamaz: 20 sn'lik hücre için `run_code_cell` 240 sn'de zaman aşımına uğradı; `get_cells` 80 sn sürdü; hücre çıktısı sayfaya dakikalarca geç yansıdı. |
| Sekme ön plandayken | `get_cells` 0.04 sn. |
| Başka notebook URL'si + bağlantı eki | **Çalışıyor.** `…/github/<org>/<repo>/blob/main/x.ipynb#mcpProxyToken=…&mcpProxyPort=…` ile GitHub'daki notebook bağlandı ve hücreleri okundu. Yani A100 metadata'lı kendi notebook'umuz bu yolla sürülebilir (A100 ile denenmedi). |
| Oturumu kapatma | Araç yok; hücreden `runtime.unassign()` gerekir. CLI tarayıcının açtığı oturumu **görüyor** (`colab sessions` → `[?] …`) ama `colab stop` ile kapatamıyor. |

**Sonuç:** colab-mcp, kullanıcı ekran başında ve Colab sekmesi görünürken çalışan etkileşimli bir kanal. Her bağlantıda elle onay, ön planda sekme ve kilidi açık ekran istediği için "kuyruğu bırak, videolar insin" akışına uygun değil. Yedek olarak kalır; birincil sürücü CLI.

### Bağlantı neden daha önce kurulamadı

- Kurulu `colab-mcp` v1.0.1 bağlantı öncesi tek araç sunuyor: `open_colab_browser_connection`.
- İlk 4 denemede bağlantı kurulamadı:
- **Kök neden 1 — kilitli ekran (ölçüldü):** denemeler sırasında bilgisayar kilitliydi (`LogonUI` çalışıyor, kullanıcı uzaktan bağlı). Chrome kilit ekranında sayfayı donduruyor: Colab sekmesinin başlığı ~3 dk'da geldi, ekran görüntüsü "renderer frozen" ile zaman aşımına uğradı, sayfa hiç `document_idle` olmadı ve websocket'e bağlanmadı. colab-mcp **kilidi açık, görünür bir tarayıcı** ister; CLI istemez.
- **Kök neden 2 — colab-mcp'de zamanlama hatası (kısmen kanıtlı):** sunucu, MCP istemcisini tarayıcı bağlanmadan önce başlatıyor ve FastMCP'nin varsayılan başlatma zaman aşımı var. Sunucu açıldıktan 26 dk sonra yapılan denemede günlükte aynı saniyede "connection open" + "connection closed" görüldü. Sunucu açılır açılmaz bağlanınca (15 Kasım, 8 sn) sorun yoktu.
- Çözüm: `spikes/mcp_bridge.py` — `ColabWebSocketServer`'ı kütüphane olarak kullanıp istemciyi **tarayıcı bağlandıktan sonra** başlatıyor. Ekran açıkken iki kez sorunsuz bağlandı.
- **Kök neden 3 — onay penceresi:** bağlantı için Colab arayüzünde "Connect" tıklanmalı; gözetimsiz denemelerde kimse tıklamadı.

## Test edilmeyenler

- ~~A100 boşta yokken `colab new` davranışı~~ → sonradan görüldü: ~4 dk sonra `Service Unavailable` hatası; oturum açılmaz, başka karta düşülmez (bkz. `phase2-wan.md`).
- Boşta zaman aşımı ve saatler süren `exec`.
- macOS'ta kurulum (arkadaşın makinesi) ve WSL yolu (WSL'de anahtarlık yok, token kalıcı olmuyor).
- `colab drivemount`.
- colab-mcp ile A100 metadata'lı notebook'ta GPU'lu hücre çalıştırma ve uzun (dakikalar süren) hücrelerin davranışı.
