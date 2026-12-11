# Arayüz ve yerel servis

Tarih: 2026-11-16 · Kod: `src/studio/server.py`, `ui/` · Testler: `tests/test_server.py`

## Mimari

```
 ui/ (React + Vite, derlenmiş: ui/dist)          studio serve (Python, yalnız 127.0.0.1:8765)
┌───────────────────────────────┐   aynı kaynak  ┌───────────────────────────────────────────┐
│ Projeler · Stüdyo · Modeller  │◄──────────────►│ /            derlenmiş arayüz              │
│ Hesaplar · Ayarlar · izleme   │   JSON + dosya │ /api/...     projeler, katalog, işler      │
└───────────────────────────────┘                │ /files/...   kareler, klipler (Range)      │
                                                 │ iş kuyruğu → run_project / render_project  │
                                                 └───────────────────────────────────────────┘
```

Masaüstü kabuğu (Tauri 2, `ui/src-tauri/`) bu ikisini sarar: motoru yan süreç olarak başlatıp aynı adresi
kendi penceresinde açar. Bkz. aşağıda "Masaüstü kabuğu".

## Arayüz

Görsel dil: "karanlık oda" — sıcak siyah zemin, amber emniyet ışığı vurgusu, film şeridi ve kontak baskı
motifleri. Yazı tipleri uygulamaya gömülü (çevrimdışı çalışır): Fraunces (başlık), Instrument Sans (gövde),
IBM Plex Mono (sayılar, kimlikler).

| Ekran | Yol | İçerik |
|---|---|---|
| Projeler | `/` | Kontak baskı panosu; kart: küçük resim, model, boyut, klip sayacı. Yeni proje: ad, model, oran. |
| Stüdyo | `/p/<ad>` | Önizleme (çıktı / ilk kare / son kare…), ayar paneli (mod, girdiler, prompt, süre, seed, kalite), alt şerit (shot'lar, Blender sahneleri). |
| Modeller | `/modeller` | Katalog: modlar, süre/boyut kısıtları, donanım, lisans uyarısı. |
| Hesaplar | `/hesaplar` | Google/Colab, Hugging Face, Claude girişleri; Blender ve ffmpeg denetimi; açık oturumları kapatma. |
| Ayarlar | `/ayarlar` | Drive yedeği, boş kart bekleme süresi, kart seçimi. |
| Kuyruk | alt çubuk | Çalışan iş: aşama, shot başına ilerleme, günlük, durdur. |

Davranış kuralları:
- Kredi harcayan her işlem (üret, render) onay penceresinden geçer: ne çalışacak, hangi oturum, bakiye, lisans uyarısı.
- Kaydedilmemiş değişiklik varken "Üret" önce kaydeder; kayıt doğrulamadan geçmezse üretim başlamaz.
- Süre düğmeleri modelin kare formülüne göre atlar (H3: 17n+5, Wan: 4n+1); geçersiz süre girilemez.
- H3 projelerinde bölge kısıtı etiketi başlıkta sürekli görünür.
- Bir iş biterken inen her klip/kare anında ekrana yansır; taslaktaki düzenlemeler korunur.

## API

| Yöntem | Yol | Açıklama |
|---|---|---|
| GET | `/api/state` | sürüm, çalışma alanı, kuyruk meşgul mü |
| GET | `/api/doctor[?fresh=1]` | Colab CLI/hesap, Blender, ffmpeg (önbellekli; eskiyse arka planda yenilenir) |
| GET | `/api/catalog` | modeller: modlar, kısıtlar, lisans, ağırlık boyutu |
| GET/POST | `/api/projects` | liste / yeni proje `{name, model, width, height}` |
| GET/PUT | `/api/projects/<ad>` | ayrıntı (shot durumları, girdi/çıktı adresleri, sahneler, dosyalar) / `project.json` kaydet |
| POST | `/api/projects/<ad>/generate` | üretim işi `{only?, force?, gpu?}` |
| POST | `/api/projects/<ad>/render` | Blender render işi `{only?, force?, samples?}` |
| GET | `/api/jobs`, `/api/jobs/<id>?since=N` | kuyruk / tek iş (durum, günlük satırları) |
| POST | `/api/jobs/<id>/cancel` | sıradaysa çıkarır; çalışıyorsa oturumu kapatıp durdurur |
| POST | `/api/projects/<ad>/assets/<tür>/<dosya>` | ham gövdeyle yükleme; tür: `keyframes`, `references`, `control`, `scenes` |
| GET | `/files/<ad>/<yol>` | proje dosyası (png/jpg/webp/mp4/mov/webm/json/log); `Range` desteklenir |

Hata gövdesi her zaman `{"error": "...", "details": ["..."]}`. Kaydetme iki aşamalı doğrulanır (şema + modelin
kısıtları); geçmezse 422 döner ve dosyaya dokunulmaz. Geçerse eski `project.json`
`05_outputs/logs/project_backups/` altına yedeklenir.

## Claude bağlantısı

Claude içeriği hazırlar (shot tarifleri, kareler, ayarlar); üretimi kullanıcı programdan başlatır.

| Parça | Yer | Görev |
|---|---|---|
| Kurallar (skill) | `src/studio/claude/SKILL.md` → `~/.claude/skills/colab-video-studio/` | Proje yapısı, alanlar, modele göre prompt yazımı, not değerlendirme adımları, kesin kurallar |
| MCP sunucusu | `studio mcp --workspace <klasör>` (`src/studio/mcp_server.py`, stdio) | Projelere doğrulamalı erişim |
| Proje rehberi | `<proje>/PROJE_REHBERI.md` (proje açılırken yazılır) | Hangi dosya hangi klasöre konur |
| Notlar | `<proje>/05_outputs/feedback_notes.json` | Kullanıcının kliplere düştüğü notlar |

MCP araçları: `get_rules`, `list_projects`, `get_project`, `create_project`, `update_shot`, `remove_shot`,
`update_project`, `add_asset`, `list_feedback`, `resolve_feedback`. **Üretim/render başlatan araç bilerek yok**:
Colab kredisini yalnız kullanıcı, onay penceresinden harcar. Her kayıt şema + model kısıtlarıyla doğrulanır;
geçmeyen kayıt yazılmaz ve hata Claude'a araç sonucu olarak döner (düzeltip yeniden deneyebilir).

Bağlama: Hesaplar ekranındaki **Claude'a bağla** düğmesi skill dosyasını kopyalar ve
`claude mcp add -s user colab-video-studio -- <python> -m studio.mcp_server --workspace <klasör>` çalıştırır.
Düğmeye basılmadan kullanıcının Claude ayarlarına dokunulmaz.

### Yeniden değerlendir

1. Stüdyo → shot → **Notlar** sekmesi: not yazılır (`open`).
2. **Yeniden değerlendir** → onay penceresi (Claude kullanım hakkından harcar, Colab kredisi harcamaz).
3. Notlar `review_requested` olur ve kuyruğa bir "değerlendirme" işi girer: `claude -p` başlıksız çalışır,
   yalnız bu MCP sunucusu yüklenir (`--strict-mcp-config`) ve yalnız beş araca izin verilir
   (`get_rules`, `get_project`, `list_feedback`, `update_shot`, `resolve_feedback`); dosya/komut araçları kapalıdır.
4. Claude yalnız o shot'ı günceller, notu ne değiştirdiğini yazarak kapatır; shot "üretilecek" durumuna döner.
5. Kullanıcı değişikliği görür, isterse **Üret** ile yeniden üretir.

Claude komut satırı aracı yoksa notlar yine işaretlenir ve Claude'a yapıştırılacak hazır istek gösterilir.

API ekleri: `POST /api/projects/<ad>/notes`, `POST /api/projects/<ad>/notes/<id>`, `POST /api/projects/<ad>/review`,
`GET /api/claude`, `POST /api/claude/connect`.

## Masaüstü kabuğu

Kod: `ui/src-tauri/src/main.rs` (tek dosya), açılış ekranı `ui/src-tauri/splash/index.html`,
motor paketleme `tools/build_engine.py`.

- **Akış:** kabuk boş bir geri-döngü portu seçer → `studio serve --port <p> --workspace <klasör>` başlatır →
  port dinlenene kadar açılış ekranını gösterir (en çok 90 sn) → pencereyi `http://127.0.0.1:<p>/` adresine
  yönlendirir. Arayüz ile motor yine yalnız HTTP konuşur; Tauri IPC ve yetki (capability) dosyası kullanılmaz,
  bu yüzden servisin Host / Origin / anahtar denetimleri aynen geçerlidir.
- **Motoru bulma sırası:** `STUDIO_ENGINE` ortam değişkeni → kabuğun yanındaki `studio-engine(.exe)` (kurulum
  paketi) → depodan çalışıyorsa `.venv` içindeki Python (`-m studio.cli`).
- **Çalışma alanı:** `STUDIO_WORKSPACE` → depodan çalışırken `projects/` → kurulu programda
  `Belgeler\Colab Video Studio`.
- **Kapanış:** pencere kapanınca motor süreç ağacıyla birlikte durdurulur (Windows'ta `taskkill /T`; sanal
  ortamın `python.exe`'si ve PyInstaller önyükleyicisi asıl süreci alt süreç olarak başlatır).
- **Dış bağlantılar** (lisans sayfaları vb.) pencerede değil varsayılan tarayıcıda açılır.
- **Hata:** motor bulunamaz ya da açılırken kapanırsa açılış ekranı nedeni ve `~/.colab-video-studio/engine.log`
  dosyasının son satırlarını gösterir.
- **Paketlenmiş motor:** PyInstaller tek dosya (≈17 MB); manifestler, Blender betikleri, Claude kuralları ve
  derlenmiş arayüz içindedir. `mcp_command` paketlenmiş motorda `studio-engine mcp --workspace …` üretir.
- **Colab CLI pakette:** `google-colab-cli` (Apache-2.0) ayrı bir tek dosya (`colab.exe`, ≈56 MB) olarak motorun
  yanına kurulur; `find_colab_exe()` önce oraya baktığı için kullanıcının ayrıca bir şey kurması gerekmez.
  Her çağrı sistemdeki kopyadan yaklaşık 1 sn yavaştır (7,5 sn / 6,5 sn). Google girişi yine ilk açılışta yapılır.

Doğrulananlar (2026-11-17, Windows 11): depodan ve paketlenmiş motorla açılış, arayüzün pencerede görünmesi,
kapanışta motorun durması, motor bulunamadığında hata ekranı, NSIS kurulum paketinin üretilmesi (71 MB),
sistemde `colab` yokken paketteki kopyanın bulunup bakiyeyi okuması.
2026-11-17'de kurulum paketi bu makineye sessiz kipte kuruldu (`setup.exe /S`, kullanıcıya özel:
`%LOCALAPPDATA%\Colab Video Studio`) ve kurulu programdan bir LTX klibi üretildi, kurgu yapıldı. İlk denemede paketlenmiş
motorun `remote/*.py` betiklerini içermediği görüldü; `tools/build_engine.py` artık `remote` ve `blender` klasörlerini
ekliyor ve derleme sonunda `studio-engine selfcheck --need-ui` çalıştırıyor.
Denenmeyenler: kurulum paketini temiz bir makineye kurmak, macOS derlemesi, pencere içinden klasör
sürükle-bırak, dış bağlantıların tarayıcıda açılması ve dosya indirme.

## Güvenlik

Servis kullanıcının kredisini harcayabilen işlemler başlatabildiği için yerel olsa da korunur:

- Yalnız `127.0.0.1` dinlenir.
- `Host` başlığı `127.0.0.1:<port>` / `localhost:<port>` değilse 403 (DNS rebinding).
- Her `/api` ve `/files` isteği anahtar taşımalıdır: `index.html` sunulurken verilen `HttpOnly; SameSite=Strict`
  çerez ya da `X-Studio-Token` başlığı. Anahtar her açılışta yeniden üretilir.
- `Origin` başlığı varsa ve izinli değilse 403 (başka sitelerin localhost'a istek atması).
- Dosya yolları proje klasörüne hapsedilir; yalnız izinli uzantılar sunulur ve yüklenir; yükleme 500 MB ile sınırlı.
- `--dev` yalnız geliştirme içindir: anahtar istenmez, Vite (5173) kaynağına izin verilir.

## Doğrulananlar (2026-11-16)

- `pytest`: 136 test (servis 12; notlar, MCP araçları, tek-shot düzenleme, Claude bağlantısı 13).
- Gerçek projelerle elle: pano, stüdyo (video oynatma, sekmeler, sahneler), onay pencereleri, modeller, kurulum.
- Arayüzden uçtan uca: yeni proje açıldı, bir `.blend` sahnesi için Colab render işi başlatıldı ve kuyruk panelinden izlendi.
- Yeniden değerlendir, gerçek Claude ile: not yazıldı, Claude yalnız ilgili shot'ın tarifini değiştirdi, notu
  gerekçesiyle kapattı, eski `project.json` yedeklendi (yaklaşık 40 sn).

## Bilinen eksikler

- Masaüstü kabuğu var ama kurulum paketi imzasız (Windows SmartScreen uyarır) ve otomatik güncelleme yok.
  Program ikinci kez açılırsa yeni motor başlamaz, açık pencere öne gelir (`tauri-plugin-single-instance`; 2026-11-17'de denendi).
- Hesap girişleri, canlı izleme, uyarı pencereleri, toplu üretim, Blender video render'ı ve Drive yedeği sonradan
  eklendi: bkz. `entegre-sistem.md`.
- Ayrı bir "A100'e bağlan ve bekle" düğmesi yok: oturum her işte açılıp iş bitince kapanır (açık bekleyen oturum kredi
  harcar). Kart bulunamazsa uyarı penceresi çıkar ve istenirse belirli süre yeniden denenir.
- Arayüzden üretim (A100) akışı gerçek oturumla denenmedi; aynı kuyruk ve aynı `run_project` kullanılıyor.
- İş geçmişi `~/.colab-video-studio/jobs.json` dosyasında saklanır (son 50 iş, iş başına son 200 satır) ve program yeniden
  açılınca geri gelir. Kapanış sırasında çalışan ya da sırada bekleyen iş "yarıda kaldı" olarak işaretlenir ve **kendiliğinden
  yeniden başlatılmaz** (habersiz kredi harcanmasın). Çalışan Colab oturumuna yeniden bağlanma yok: oturum VM tarafındaki
  zamanlayıcıyla kapanır, açık kaldıysa Hesaplar ekranından kapatılır.
- Taslak→tam, seed taraması, kurgu, marka kiti, çoklu oran ve CU bütçe sınırı henüz arayüzde yok.
- Lisans uyarı metinleri manifestten geliyor ve Türkçe karakter içermiyor.
