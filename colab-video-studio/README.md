# Colab Video Studio

Colab'da AI modelleriyle ürün fotoğrafı ve çok-shot video üreten masaüstü program (Blender render → fotoğraf → video → yerel FFmpeg kurgu). Tarayıcı sürmez: resmî `google-colab-cli` ile oturum açar, kurulumu yapar, çıktıları indirir ve oturumu kapatır.

Durum: Python motoru + yerel servis + React arayüz + Tauri 2 masaüstü kabuğu + Claude MCP & Skill + çok ürünlü katalog (`katalog.json`). Modeller:

| Model | `model` | Tür / Modlar | Ses | Lisans | Doğrulama |
|---|---|---|---|---|---|
| MiniMax-H3 | `minimax_h3` | video: i2v, flf2v, l2v, ref, control | var | bölge kısıtlı (ABD/AB/BK/KR) | A100'de doğrulandı |
| Wan 2.2 14B | `wan22` | video: i2v, flf2v, control | yok | Apache-2.0 | A100'de `fast` / `full` doğrulandı |
| LTX-2.5 | `ltx25` | video: i2v, flf2v, control (+ temporal) | var | LTX-2.x Community (< $10M) | A100'de doğrulandı (kapalı HF depo) |
| FLUX 3 Image Klein | `flux3_klein` | fotoğraf: yerleşim + referans + kilit + 4x | — | FLUX Kommunity (< $5M) | A100 testi bekliyor (kapalı HF depo) |
| FLUX.2 dev | `flux2_dev` | fotoğraf: yerleşim + referans + kilit + 4x | — | FLUX [dev] **Non-Commercial** | A100 testi bekliyor (ticari lisans gerekir) |

## Kurulum

```powershell
uv venv --python 3.12
uv pip install -e ".[dev]"      # Colab aracı (google-colab-cli) ve anahtarlık desteği birlikte kurulur
```

Google, Hugging Face ve Claude girişleri arayüzdeki **Hesaplar** sayfasından yapılır (ilk açılışta sihirbaz çıkar).
Terminalden giriş yapmak istersen: `.venv\Scripts\colab usage` ilk seferde Google girişini başlatır.

## Arayüz

```powershell
cd ui; npm install; npm run build; cd ..         # bir kez (ui/dist oluşur)
.venv\Scripts\studio serve --open                # http://127.0.0.1:8765
```

Ekranlar: **Projeler** (pano, yeni proje, klasörden ekleme, toplu üretim), **Stüdyo** (önizleme, shot şeridi,
ayar paneli, notlar, Blender çıktıları), **Modeller** (katalog + lisans), **Hesaplar** (Google/Colab, Hugging Face,
Claude girişleri; açık oturumları kapatma), **Ayarlar** (Drive yedeği, boş kart bekleme, kart seçimi).

- **Canlı izleme:** alt çubuk ve iş paneli oturumun aşamasını (oturum, kurulum, ağırlıklar, üretim, teslim), shot/kare
  ilerlemesini ve sanal makinenin VRAM, GPU, RAM, CPU, disk kullanımını gösterir.
- **Uyarılar:** hata ile biten iş açıklamalı bir pencere çıkarır (boş kart yok, kart yetersiz, Hugging Face erişimi…).
- **Toplu üretim:** birden fazla proje tek işte; aynı modeli kullananlar tek Colab oturumunda art arda işlenir.
- **Blender:** her sahneden kare ya da video; görüntü, graybox, derinlik geçişleri; Colab'da Cycles ile.
- Kredi harcayan her işlem önce onay penceresi gösterir. Ayrıntı: `docs/entegre-sistem.md`.

**Claude ile çalışma:** Kurulum ekranındaki "Claude'a bağla" düğmesi Claude'a proje araçlarını (MCP) ve
çalışma kurallarını (skill) ekler. Claude shot tariflerini, kareleri ve ayarları hazırlar; üretimi başlatamaz.
Bir klibi beğenmezsen Stüdyo'da **Notlar** sekmesine yaz ve **Yeniden değerlendir**'e bas: Claude yalnız o
shot'ı günceller (Claude kullanım hakkından harcar, Colab kredisinden değil).

**Masaüstü programı (Tauri):** aynı arayüz kendi penceresinde açılır; motoru program başlatır ve kapanırken durdurur.

```powershell
cd ui; npx tauri dev                              # depodan: .venv içindeki motoru kullanır
.venv\Scripts\python tools\build_engine.py        # motoru tek dosyaya paketler (PyInstaller)
cd ui; npx tauri build --config src-tauri/tauri.bundle.conf.json   # kurulum paketi
```

Kurulum paketi `ui/src-tauri/target/release/bundle/nsis/` altında oluşur; Python ya da Colab CLI kurulumu gerektirmez (ikisi de pakette). Derlemek için Rust
(`rustup`) ve Visual Studio C++ derleme araçları gerekir. Ayrıntı: `docs/arayuz-ve-servis.md`.

Arayüzü geliştirirken: `studio serve --dev` + `cd ui; npm run dev` (http://localhost:5173).
Servis yalnız 127.0.0.1'i dinler; ayrıntı ve API için `docs/arayuz-ve-servis.md`.

## Komut satırı

```powershell
.venv\Scripts\studio doctor                      # CLI + bakiye + açık oturumlar
.venv\Scripts\studio check projects\<proje>      # doğrula, planı göster (GPU açmaz)
.venv\Scripts\studio run projects\<proje>        # üret
.venv\Scripts\studio run projects\<proje> --only s3_macro
.venv\Scripts\studio render projects\<proje>     # Blender sahnelerini Colab'da render et
.venv\Scripts\studio mcp --workspace projects    # Claude için MCP sunucusu (stdio)
```

`run` tekrar çalıştırılabilir: karesi, prompt'u ve ayarı değişmemiş, çıktısı duran shot'lar atlanır.

`render`: projenin Blender çıktıları (`project.json` → `renders`; tanımlı değilse her `.blend`'in 1. karesi) tek T4
oturumunda Cycles (GPU) ile render edilir. Kareler `04_assets/keyframes/`, graybox/derinlik videoları
`04_assets/blender_graybox/`, sahne videoları `05_outputs/blender/` altına iner; değişmeyen çıktılar atlanır. EEVEE Colab'da ekransız
çalışmadığı için varsayılan motor Cycles'tır (bkz. `docs/colab-blender-render.md`).

## Proje klasörü

```
projects/<ad>/
  project.json                  # tek doğruluk kaynağı
  04_assets/keyframes/          # ilk/son kareler (Colab render'ları da buraya iner)
  04_assets/blender_scenes/     # .blend sahneleri (görseller dosyaya gömülü olmalı)
  04_assets/references/  04_assets/blender_graybox/
  05_outputs/renders/           # mp4'ler + index.json (hangi ayarla üretildi)
  05_outputs/logs/<run_id>/     # exec.log, main.log, comfyui.log, status.json, result.json
```

Mevcut bir minimax-h3 projesini içe aktarmak:
`studio import-h3 <shots.json> <kare_klasörü> projects\<ad>`

## Nasıl çalışır

1. Yerelde proje doğrulanır, her shot için ComfyUI grafı üretilir (`adapters/<model>/graph.py`).
2. `colab new --gpu A100 --high-mem` → paket (`run.json` + kareler + VM kodu) yüklenir.
3. VM'de `remote/main.py`: ölü-adam zamanlayıcısı → GPU/RAM/disk/depo ön kontrolü →
   ComfyUI + node'lar → ağırlıklar (HF'den yerel diske) → ComfyUI → kuyruk.
4. Yerel taraf `status.json`'u dosya kanalından izler, biten her klibi hemen indirir
   (boyut + SHA-256 doğrulamasıyla), sonunda `colab stop`.

Kredi koruması üç katmanlı: yanlış donanımda VM kendini kapatır; yerel taraf her çıkış yolunda
oturumu kapatır; yerel taraf ölürse VM bekleme süresi dolunca ya da ölü-adam zamanlayıcısıyla kapanır.

## Test

```powershell
.venv\Scripts\python -m pytest -q
```
GPU gerektirmez: şema, graf, paket, sürücü ayrıştırma/yeniden deneme, sahte ComfyUI'ye karşı
işçi, sahte sürücüyle uçtan uca orkestratör ve render, gerçek HTTP üzerinden yerel servis
(yetki, kaydetme, yükleme, dosya sunumu, iş kuyruğu).

Zinciri gerçek CLI ile ucuza denemek (GPU'suz oturum; VM "GPU yok" deyip kapanır):
`studio run projects\<proje> --only <shot> --gpu cpu`

## Lisans notu

MiniMax-H3 çıktıları ABD, AB, Birleşik Krallık ve Güney Kore'de kullanılamaz/gösterilemez
(MiniMax H3 Community License, Madde V.4). `studio check` bunu her seferinde gösterir.
