# Entegre sistem: hesaplar, canlı izleme, Blender, toplu üretim, yedek

Tarih: 2026-11-16 · Bu belge programın uçtan uca nasıl çalıştığını ve bu turda eklenen parçaların ayrıntısını anlatır.
Arayüz ve servis temeli için: `arayuz-ve-servis.md`. Blender ölçümleri için: `colab-blender-render.md`.

## Akış

```
 1 Claude            2 Program                  3 Colab oturumu                    4 Sonuç
┌───────────────┐   ┌───────────────────────┐   ┌──────────────────────────────┐   ┌───────────────────────┐
│ proje hazırlar│──►│ proje panoda görünür  │──►│ T4: Blender render'ları      │──►│ dosyalar proje        │
│ (MCP araçları │   │ kullanıcı sıraya alır │   │ A100: video üretimi          │   │ klasörüne iner        │
│  ya da klasör)│   │ (tek ya da toplu)     │   │ aşama + ölçümler canlı       │   │ (+ istenirse yedek)   │
└───────────────┘   └───────────────────────┘   └──────────────────────────────┘   └──────────┬────────────┘
        ▲                                                                                      │ not + "Yeniden değerlendir"
        └──────────────────────────────────────────────────────────────────────────────────────┘
```

Bir proje video üretimi, yalnız Blender render'ı (fotoğraf, sahne, graybox) ya da ikisi birden olabilir.
İş türü oturumu belirler: render işi ucuz karta (T4), üretim işi A100'e gider. Kredi harcayan her iş onay penceresinden geçer.

## Hesaplar (`src/studio/accounts.py`, arayüzde "Hesaplar")

Hiçbir şey kullanıcıya özel değildir; programı alan herkes kendi hesaplarını bağlar. İlk açılışta sihirbaz çıkar
(`settings.onboarded` yanlışken); yalnız Google girişi zorunludur.

| Hesap | Nasıl bağlanır | Nerede durur |
|---|---|---|
| Google / Colab | "Google ile giriş yap" → program resmî Colab aracını arka planda çalıştırır, Google onay sayfasını tarayıcıda açar; kullanıcı Google'ın verdiği kodu arayüze yapıştırır. Kod yalnız aracın girdisine yazılır, saklanmaz. | Colab aracının kendi kaydı (işletim sistemi anahtarlığı) |
| Hugging Face | Anahtar sayfasına yönlendirme → kullanıcı "Read" anahtarı oluşturup yapıştırır → `whoami` ile doğrulanır. Katalogdaki her depo için erişim durumu gösterilir; kapalı depoda "şartları kabul et" bağlantısı. | İşletim sistemi anahtarlığı (`colab-video-studio` / `huggingface-token`) |
| Claude | Oturum durumu `claude auth status` ile okunur (e-posta/kurum arayüze verilmez). "Claude'da oturum aç" kullanıcının terminalinde `claude auth login` açar; "Claude'a bağla" araçları ve kuralları ekler. | Claude'un kendi ayarları |

- Colab aracı (`google-colab-cli`) ve `keyring` artık programın bağımlılığıdır; ayrı kurulum adımı yoktur.
- Hugging Face anahtarı oturum sırasında sanal makineye `colab exec --env HF_TOKEN=…` ile iletilir; pakete, proje
  dosyasına ya da günlüğe yazılmaz (testi var). Sanal makinede `hf download` ve depo ön kontrolü bu anahtarı kullanır.
- Açık kalmış Colab oturumu Hesaplar sayfasında listelenir ve tek düğmeyle kapatılır.
- Colab aracında "çıkış yap" komutu yok; Hesaplar ekranındaki "Çıkış yap / hesabı değiştir" düğmesi girişi işletim
  sisteminin anahtarlığından (`google-colab-cli` / `oauth_token`) siler. Açık oturum ya da çalışan iş varken reddedilir.

## Taslak ve seed taraması

Kod: `bundle.draft_project`, `orchestrator.run_projects(draft=, seeds=)`, `server.draft_views`; testler `tests/test_drafts.py`.

- **Taslak üret** (Stüdyo → shot paneli): shot modelin taslak kalitesinde üretilir (manifest `draft_preset`: H3'te `draft`
  = 4 adım, Wan'da `fast`; LTX'te ayrı taslak kalitesi yok, kendi kalitesinde üretir). Klip `05_outputs/drafts/` altına
  `<shot>__s<seed>.mp4` olarak iner: **tam klibin üstüne yazmaz, proje dosyasını değiştirmez**. Taslak kalitesi o shot'ta
  geçersizse (ör. Wan'da referanssız kontrol) shot kendi ayarıyla üretilir. Gereken yan model (ör. `turbo_4step`) projede
  kapalıysa yalnız taslak için açılır.
- **Seed taraması:** aynı shot dört farklı seed ile taslak olarak üretilir (shot'ın kendi seed'i + üç rastgele; en çok 6).
- **Seçim:** önizlemede her taslak ayrı bir sekmedir ("Taslak 42"). Beğenilen taslakta "Bu seed'i kullan" shot'ın seed'ini
  değiştirir; shot'ın seed'iyle aynı olan taslakta "Onayla: tam kalitede üret" o shot'ı kendi kalite ayarıyla sıraya alır.
- Ayarlar (prompt, kare, süre…) değişince eski taslaklar "eski" işaretlenir; aynı taslak yeniden istenirse oturum açılmaz.
- API: `POST /api/projects/<ad>/generate` gövdesinde `draft: true` ve isteğe bağlı `seeds: [..]`.
- Gerçek kartta henüz denenmedi (motor ve arayüz testlerle ve sahte taslak dosyalarıyla sınandı).

## Kurgu, marka kiti ve çoklu oran

Kod: `src/studio/edit.py`; testler `tests/test_edit.py` (komut üretimi + gerçek ffmpeg ile kısa bir uçtan uca deneme).

- **Kurgula** (Stüdyo başlığı): hazır klipler shot sırasıyla tek videoda birleştirilir. Bu bilgisayarda ffmpeg ile yapılır,
  Colab kullanmaz, kredi harcamaz; istek kurgu bitene kadar bekler (dört klip, üç oran ≈ 30 sn). Eksik shot'lar atlanır.
- **Geçiş:** düz kesme ya da çözülme (`xfade` + `acrossfade`, varsayılan 0,4 sn).
- **Ses:** kliplerin kendi sesi (kapatılabilir) + isteğe bağlı müzik (`04_assets/audio/` altındaki dosya; döngüye alınır,
  video süresine kesilir, sonda kısılır). Sonuç EBU R128'e göre dengelenir (−16 LUFS). Sessiz kliplere sessiz iz eklenir.
- **Çoklu oran:** kaynak, 9:16, 4:5, 1:1, 16:9; her seçili oran ayrı dosya. "Ortadan kırp" kaynağın içinden keser
  (768×1344 → 4:5 = 768×960); "bulanık arka planla sığdır" bütün kadrajı korur (768×1344 → 1:1 = 1344×1344).
  Model boyutları oranlara tam oturmadığı için %3'e kadar fark aynı oran sayılır (768×1344 zaten "9:16").
- **Marka kiti** (Ayarlar): ad, slogan, çağrı, vurgu ve arka plan rengi, logo dosyası. Kurguda "Marka kartı ekle" seçilirse
  sona 2,5 sn'lik kart eklenir. Kart ffmpeg `drawtext` ile çizilir; metinler dosyadan okunur (`textfile`, `expansion=none`),
  bu yüzden Türkçe karakter, tırnak ve `%` sorun çıkarmaz. Yazı tipi sistemden alınır (Windows'ta Segoe UI Bold).
- **Çıktı:** `05_outputs/final/<proje>__<oran>.mp4` + `index.json` (kullanılan ayarlar; pencere bir sonraki açılışta hatırlar).
- **ffmpeg** pakete gömülmez (kullandığımız `libx264` GPL'lidir ve dosya 100+ MB). Bulunamazsa kurgu penceresi ve Hesaplar
  ekranı "ffmpeg'i kur" düğmesi gösterir: kullanıcının kendi terminalinde `winget install --id Gyan.FFmpeg` (macOS'ta
  `brew install ffmpeg`) çalışır; kurulumdan sonra program yeniden açılmalıdır.
- Doğrulananlar (2026-11-17, yerel): H3 ve LTX deneme projelerinin gerçek klipleriyle kesme / çözülme, üç oran, son kart,
  programın içinden kurgu. Denenmeyenler: müzik karıştırmanın kulakla denetimi, logolu kart, macOS / Linux yazı tipleri,
  ffmpeg kurulum düğmesi (bu makinede ffmpeg zaten var).

## Shot şablonları

`src/studio/shot_templates.json` (katalog uç noktası `shot_templates` olarak verir). Stüdyo'da shot şeridindeki "şablon"
düğmesi: ürün tarifi bir kez yazılır (İngilizce; proje başına tarayıcıda hatırlanır), şablon seçilir, shot kimliği, adı, modu
ve prompt'u dolu gelir. Altı şablon var: hero, kutu açılışı, el yerleştirme, makro, geniş ortam, Blender'dan (kontrol
videosu). Modelin desteklemediği modlu şablonlar listelenmez; ses cümlesi yalnız sesli modellerde eklenir. Şablon bir
başlangıçtır: kareleri kullanıcı ya da Claude ekler. Yeni şablon eklemek için JSON dosyasına bir kayıt yazmak yeter
(`prompt` içinde tam bir `{product}` olmalı).

## Kredi tahmini ve iş başına sınır

Kod: `src/studio/estimate.py`, `orchestrator._session_spend`, testler `tests/test_estimate.py`.

- **Tahmin:** onay penceresi seçilen shot'lar için süre ve kredi tahmini gösterir: kurulum (200 sn) + indirme
  (GB başına 6 sn) + model yükleme (60 sn) + klip süreleri + kapanış (45 sn), çarpı saatlik hız (A100 için 9 CU).
  Klip süreleri modele ve kaliteye göre ölçülmüş değerlerden gelir (H3 taslak 140 / hızlı 180 / tam 220 sn; Wan hızlı
  150 / tam 420 sn; LTX 80 sn) ve kare sayısıyla ölçeklenir; shot daha önce üretildiyse onun gerçek süresi kullanılır.
  Tahmin ihtiyatlıdır: 2026-11-17'deki dört shot'lık H3 oturumu 22 dk / 2,87 CU sürdü, tahmin ~27 dk / ~4 CU verir.
- **Sınır:** Ayarlar → "İş başına kredi sınırı" (`max_cu_per_job`, 0 = yok). Üretim sırasında 2 dakikada bir harcama
  hesaplanır: oturum süresi × hız (Colab anlık hız bildiriyorsa o) ile bakiye farkından büyük olanı. Sınıra gelince iş
  `butce asildi` hatasıyla durur, oturum kapatılır, o ana kadar inen klipler projede kalır (hata kodu `budget`).
  Birden fazla oturum açan işte (farklı modeller) sınır işin toplamına uygulanır.
- Sınır yalnız video üretimine uygulanır; Blender render'ı ucuz kartta çalışır ve kendi süre sınırına sahiptir.
- Colab'ın `usage` çıktısı gecikmeli güncellendiği için bakiye farkı tek başına güvenilir değildir; bu yüzden süre esas alınır.

## Oturum yaşam döngüsü ve canlı izleme

Aşamalar (arayüzde aşama çubuğu):

| Üretim | Render | Kaynak |
|---|---|---|
| Oturum (aç / boş kart bekle / paketi gönder) | Oturum | yerel |
| Kurulum (donanım denetimi, ComfyUI) | Blender (indir, aç) | sanal makine `status.json` |
| Ağırlıklar (Hugging Face) | — | sanal makine |
| Üretim (shot başına %) | Render (kare sayacı) | sanal makine |
| Teslim (indir, doğrula, kapat) | Teslim | yerel |

- **Ölçümler:** sanal makinede `remote/telemetry.py` 5 saniyede bir CPU %, RAM, disk, GPU % ve VRAM ölçer; durum dosyasına
  yazar. Yerel taraf her yoklamada okur; arayüz göstergeleri, son dakikaların çizgisini ve alt çubukta özetini gösterir.
- **Bağlanılan makine:** kart adı, VRAM (40/80 GB sınıfı), RAM, çekirdek sayısı iş panelinde yazar. Kart yetersizse sanal makine kendini kapatır.
- **Uyarılar:** iş hata ile bitince motor hatayı sınıflandırır (`error_code`) ve arayüz açıklamalı bir pencere gösterir:

| Kod | Pencere | Düğmeler |
|---|---|---|
| `no_capacity` | Şu an boş ekran kartı yok (oturum açılmadı, kredi harcanmadı) | 15 dk boyunca dene · Tekrar dene |
| `gpu_mismatch`, `ram_mismatch`, `disk_mismatch` | Bağlanılan makine yetersiz; kapatıldı | Tekrar dene · Günlük |
| `hf_auth`, `hf_error` | Hugging Face erişimi / indirme sorunu | Hesaplar'a git · Tekrar dene |
| `not_logged_in`, `no_cli` | Google girişi gerekiyor | Hesaplar'a git |
| `session_lost`, `timeout`, `start_failed` | Oturum koptu / süre doldu / iş başlamadı | Tekrar dene · Günlük |
| `out_of_memory`, `claude`, `unknown` | Açıklama + ham hata | Günlük |

  Başarıyla biten işler köşede kısa bir bildirim olarak görünür.
- **Boş kart bekleme:** Ayarlar'dan (ya da uyarı penceresinden) seçilen süre boyunca oturum 2 dakikada bir yeniden denenir;
  beklerken oturum açık değildir, kredi harcanmaz.
- **Kredi koruması:** oturum açma *denendiyse* iş nasıl biterse bitsin kapatma denenir. (2026-11-16'da Colab aracı oturumu
  açıp durumunu okuyamayınca hata dönmüş, oturum açık kalmıştı; artık hem araç sarmalayıcısı durumu yeniden deniyor hem de
  çalıştırıcı her durumda kapatıyor.)
- **Başlamayan iş:** sanal makinedeki iş 150 saniyede durum yazmazsa (ya da Colab aracı "bağlantı koptu" derse) başlatma
  komutu öldürülüp yeniden çalıştırılır; dört denemeden sonra iş hata ile biter ve oturum kapatılır. (2026-11-16'da
  başlatma komutu "Connection was lost" yazıp kapanmadan asılı kaldı; program onu beklediği için A100 oturumu 24 dakika
  boşta açık durdu, ~3,5 CU harcandı. Colab aracı bir başlatıcı zinciri olduğundan süreçler artık ağaç olarak öldürülüyor
  ve araç çağrıları zaman aşımında takılmayan bir çalıştırıcıyla yapılıyor.)

## Blender çıktıları (`project.json` → `renders`)

```json
"renders": [
  {"id": "hero_kare",     "scene": "hero", "type": "still",     "frame": 12},
  {"id": "hero_derinlik", "scene": "hero", "type": "animation", "pass": "depth", "start": 1, "end": 81},
  {"id": "hero_graybox",  "scene": "hero", "type": "animation", "pass": "graybox"}
]
```

| Tür / geçiş | Hedef | Kullanım |
|---|---|---|
| kare (her geçiş) | `04_assets/keyframes/<id>.png` | shot'ta ilk/son kare |
| video, graybox / derinlik | `04_assets/blender_graybox/<id>.mp4` | shot'ta kontrol videosu |
| video, sahnenin kendisi | `05_outputs/blender/<id>.mp4` | son çıktı |

- `renders` boşsa her `.blend`'in 1. karesi alınır (eski davranış).
- Çözünürlük varsayılan olarak projenin boyutu; fps verilmezse modelin fps'i; aralık verilmezse sahnenin kendi aralığı.
- Sanal makinede `remote/blender_setup.py` Blender'ın içinde çalışır: Cycles + OptiX, örnek sayısı, boyut, geçiş
  (graybox = tek gri malzeme; derinlik = görünen yüzeylere göre normalize edilmiş yayıcı malzeme, siyah arka plan, ham renk).
  Video için kare dizisi render edilir, ilerleme "kaydedilen kare / toplam" olarak bildirilir, `ffmpeg` ile MP4'e çevrilir.
- Aynı `.blend` birden fazla çıktıda kullanılsa da pakete bir kez girer. Değişmeyen çıktılar atlanır.

Ölçüm (T4, 720×896, 24 kare): derinlik videosu 12 sn, graybox videosu (32 örnek) 309 sn, tek kare (64 örnek) 17–21 sn;
üç çıktı tek oturumda 452 sn, 0,09 CU. Tek kare işi uçtan uca 79 sn.

## Toplu üretim

Panoda "Toplu üretim" → projeler seçilir → tek iş kuyruğa girer.

- Aynı modeli (ve ağırlık profilini) kullanan projeler **tek oturumda** art arda işlenir: kurulum ve ağırlık indirme bir kez yapılır,
  model bellekte kalır. Farklı modeller ayrı oturumlar olarak art arda çalışır.
- Sanal makinede iş ve girdi adları proje adıyla öneklenir (`etsy__s1`, `etsy__kare.png`); iki projede aynı adlı dosya çakışmaz.
  Yerelde dosyalar öneksiz iner. Shot özeti (digest) önekten bağımsızdır: toplu üretilen shot tek başına çalıştırıldığında yeniden üretilmez.
- Blender render'ları için de aynısı geçerli: seçilen projelerin bütün çıktıları tek T4 oturumunda.
- Sonuç proje bazında raporlanır; her projenin çıktısı kendi klasörüne iner.

## Yedek (`src/studio/backup.py`, arayüzde "Ayarlar")

"Drive'a yedekle" açıksa inen her klip/render seçilen eşitleme klasörüne de kopyalanır:
`<klasör>/<alt klasör>/<proje>/<proje içi yol>`. Google Drive masaüstü uygulamasının klasörü otomatik aranır; yol elle de girilebilir.

Colab'ın kendi Drive bağlaması (`colab drivemount`) **kullanılmıyor**: ölçümde her oturumda tarayıcıda yeniden onay istedi
ve geniş Drive izinleri talep etti; bu, gözetimsiz toplu üretimi durdurur. Yedekleme hatası üretimi düşürmez, günlüğe yazılır.

## Claude ile bütünleşme

- Claude projeyi MCP araçlarıyla hazırlar: `create_project`, `add_asset` (görsel, video, `.blend`), `update_shot`,
  `set_render` / `remove_render`, `update_project`; durumu `get_project` ile okur. Üretim/render başlatan araç yoktur.
- Başka yerde hazırlanmış klasör panodan "Klasörden ekle" ile çalışma alanına kopyalanır.
- Not + "Yeniden değerlendir" döngüsü: `arayuz-ve-servis.md`.

## Pano ve stüdyo eklemeleri (ColabForge incelemesinden alınanlar)

Görsel dil Apple tarzı koyu temaya çevrildi (üst çubuk, cam kartlar, mavi vurgu). İnceleme: `colabforge-analizi.md`.

- **Proje kartı**: Final / Kare / Graybox katmanları arasında geçiş, durum süzgeçleri, arama, "Sıraya al".
- **Hazırla ve üret (`pipeline` işi)**: önce eksik Blender çıktıları ucuz kartta, sonra videolar A100'de; render hata verirse video başlamaz.
  Elle konmuş (kaydı olmayan) kare/video dosyası "hazır" sayılır, yeniden render edilmez.
- **Zamanlama** (`src/studio/schedule.py`): onay penceresinde "Belirli bir saatte". Tek seferliktir, en çok 14 gün sonrası;
  kayıtlar `<ayar klasörü>/schedule.json`. Program o saatte açık olmalı; kapalıyken 15 dakikadan fazla geçen kayıt
  **çalıştırılmaz**, "kaçırıldı" olarak gösterilir (habersiz kredi harcanmasın).
- **Bildirim**: Ayarlar → "İş bitince haber ver". Discord/Slack uyumlu webhook'a proje adları, sonuç ve harcanan CU gider.
  Yalnız herkese açık `https` adresleri kabul edilir; gönderim hatası işi düşürmez.
- **Başka oranda kopyala** (stüdyo başlığı): sahneler, kareler, tarifler kopyalanır; üretilmiş klipler ve proje boyutunda
  alınmış Blender çıktıları kopyalanmaz (yeni oranda yeniden üretilir).
- **Sürükle-bırak**: panoya bırakılan klasör yeni proje olur. `project.json` varsa aynen alınır; dosyalar türüne göre dağıtılır
  (`.blend` → sahneler, video → kontrol, adında `ref`/`style` geçen görsel → referans, diğer görseller → kare).
  `05_outputs` içindekiler taşınmaz. Çok büyük klasörlerde "Klasörden ekle" (yol vererek, disk üstünde kopya) daha hızlıdır.
- **Zaman çizelgesi**: shot'lar süreleriyle orantılı; "Sırayla oynat" üretilmiş klipleri art arda oynatır. Karşılaştırma sürgüsü
  ilk kare ile final klibi üst üste gösterir. Sağ panelde hazırlık listesi (tarif, girdiler, render, klip).

## Yan modeller (`project.json` → `components`)

Her adaptörün `manifest.json` dosyasında `components` listesi vardır: kimlik, ad, ne işe yaradığı, ne zaman seçileceği,
boyut, hazır olup olmadığı ve açtığı mod / kalite seçenekleri. Proje açarken ve stüdyodaki "Yan modeller" düğmesinden seçilir;
Claude `create_project(components=[...])` ile önceden ayarlar.

| Model | Hazır | Listede ama henüz bağlanmamış ("yakında") |
|---|---|---|
| LTX-2.5 | `distilled` (ana model), `ic_layout` (kontrol videosu modu); ikisi de A100'de doğrulandı | `dev`, `prompt_enhancer`, `temporal_upscaler` |
| Wan 2.2 | `i2v` (ana model), `lightx2v` (hızlı kalite), `fun_control` (kontrol videosu modu) | `fp16` |
| MiniMax-H3 | `fl2va` (ana model, kapatılamaz), `turbo_4step` (taslak), `turbo_8step` (hızlı), `ref2va` (referanstan modu), `controlnet_union` (kontrol videosu modu); hepsi A100'de doğrulandı | `bf16` |

- `components` yoksa (eski projeler) hazır olan hepsi kullanılabilir; davranış değişmez.
- **H3 Turbo taslak:** shot'ta `preset: "draft"` → 4 adım + `minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16` LoRA'sı
  (resmî `video_minimax_h3_i2v` şablonundaki gibi `LoraLoaderModelOnly`, güç 1.0; örnekleyici aynı). LoRA (2 GB) yalnız taslak
  shot varken iner. Projenin genel `steps` değeri taslağı etkilemez; shot'a yazılan `steps` etkiler. `preset: "full"` (varsayılan)
  grafiği doğrulanmış hâlinden farksızdır. Taslak yolu 2026-11-17'de A100'de doğrulandı (aşağıda).
- **H3 hızlı final:** `preset: "fast"` → 8 adım + `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16`. Yalnız kareden videoya modlarında
  (`i2v`, `flf2v`, `l2v`); referans/kontrol modlarında 8 adımlık LoRA depoda yok.
- **H3 referanstan video (`mode: "ref"`):** ayrı model `minimax_h3_ref2va_pruned_fp8_scaled` (21 GB) + `MiniMaxH3ReferenceToVideo`.
  Shot'ta `ref` (görsel) zorunlu, ilk kare yok; prompt görseli `<Picture 1>` diye anmalı (anmazsa doğrulama reddeder).
  Taslak için ref2v 4 adım LoRA'sı kullanılır. Yalnız referans modlu iş kuyruğunda fl2va ana modeli inmez.
- **H3 kontrol videosu (`mode: "control"`):** resmî şablondaki gibi ref2va modeli + `ModelPatchLoader`
  (`minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot`, 4,5 GB) + `MiniMaxH3FunControlNetApply` (güç 1.0).
  `control` zorunlu (derinlik videosu önerilir), `ref` isteğe bağlı. Kontrol videosu Wan'daki gibi klibin fps / kare / boyutuna uydurulur.
  `controlnet_union` yan modeli `ref2va`'yı gerektirir (arayüz birlikte açar/kapatır).
- **Dördü de 2026-11-17'de A100'de doğrulandı** (proje `h3_yan_modeller`, 768×1344, 124 kare; kart A100-SXM4-80GB,
  yüksek RAM; arayüzden "Üret" ile başlatıldı). Tek oturumda dört shot: 85,3 GB ağırlık 8 dk'da indi, oturum
  açılıştan kapanışa 22 dk sürdü ve **2,87 CU** harcadı.

  | Shot | Mod / kalite | Üretim süresi | Sonuç |
  |---|---|---|---|
  | `t1_taslak` | `i2v`, taslak (4 adım) | 213 sn (model ilk kez yükleniyor) | doğru, sesli |
  | `t2_hizli` | `flf2v`, hızlı (8 adım) | 210 sn | doğru: el parçayı yerleştiriyor, sesli |
  | `t3_referans` | `ref`, taslak | 111 sn | doğru: kutu yeni sahnede, kamera dönüyor; kutudaki yazı bozuluyor |
  | `t4_kontrol` | `control`, taslak | 138–159 sn | doğru: kamera ve nesne yerleşimi derinlik videosunu izliyor, sesli |

  Görsel: `docs/img/h3-yan-modeller-a100.jpg` (üstten alta dört klip, en altta kontrol girdisi).
  Yanıtlanan bilinmeyenler: Autogrow girdi adı `ref_images.ref_image_0` API grafiğinde kabul ediliyor; ControlNet 2.0 int8
  yaması yükleniyor; fl2va → ref2va model değişimi aynı oturumda sorunsuz (80 GB kartta VRAM 55–57 GB).
  **40 GB kartta ref2va / kontrol hâlâ denenmedi** (bu oturumda 80 GB kart çıktı).
- **Bulunan hata (düzeltildi):** kontrol modunda program üretilen klip yerine girdi olan derinlik videosunu indiriyordu.
  `LoadVideo` girdisini önizleme olarak "çıktı" diye bildiriyor ve `find_output` ilk videoyu alıyordu. Artık `output`
  klasöründeki dosya önceliklidir. Wan ve LTX kontrol modları da aynı koddan geçer.
- **Arayüzde küçük tutarsızlık:** onay penceresi "en az 53,9 GB ağırlık indirilir" dedi, gerçekte 85,3 GB indi
  (pencere yan modellerin dosyalarını saymıyor).
- Kapalı bir parçanın modu ya da kalite ayarı shot'ta kullanılırsa proje doğrulamadan geçmez; arayüzde o seçenek görünmez.
- Seçim neyin *kullanılabileceğini* belirler; oturumda yalnız shot'ların gerçekten kullandığı dosyalar iner.
- "Yakında" olanlar seçilemez: grafikleri yazılıp gerçek kartta bir kez doğrulanmadan açılmayacak.

## Üretim sayfası (`src/studio/stats.py`, arayüzde "Üretim")

- **Şu an**: çalışan işin aşaması, sanal makine ölçümleri, proje proje hazır/toplam çıktı, geçen süre, yaklaşık kredi
  (Colab'ın bildirdiği saatlik hız × süre) ve tahmini kalan süre (geçmiş işlerin çıktı başına ortalamasından).
- **Sayaçlar ve grafik**: biten her iş `<ayar klasörü>/runs.jsonl` dosyasına yazılır (süre, kredi, kart, klip/render sayısı).
  Kayıt bu sürümle başlar; önceki işler sayaçlarda yoktur.
- **Projelerde üretilenler**: diskteki dosyalardan okunur (hazır klip, video süresi, klip başı üretim süresi, Blender çıktıları).
- Notlarda önem derecesi (`low` / `medium` / `high`) ve toplu üretim onayında yaklaşık zaman kazancı da bu turda eklendi.

## Doğrulananlar (2026-11-16)

| Ne | Nasıl |
|---|---|
| 179 otomatik test | Giriş akışı (aracın gerçek istem biçimine göre taklit araçla), anahtar saklama/doğrulama, ayarlar, yedek, toplu üretim, önekleme, anahtarın pakete girmemesi, boş kart bekleme, ölçümler, hata kodları, render planı/paketi/VM betiği, servis uçları |
| Video, graybox, derinlik render'ı | Gerçek T4 oturumu, komut satırından |
| Canlı izleme (aşama çubuğu + göstergeler) | Gerçek T4 oturumu, arayüzden |
| Uyarı penceresi | Gerçek hatalarda kendiliğinden çıktı ("boş ekran kartı yok" dahil) |
| Boş kart bekleme | Gerçek: A100 ilk denemede yoktu, 2 dk sonra yeniden denendi ve bağlandı |
| Toplu üretim | Gerçek A100-80GB: iki Wan projesi (birer shot, hızlı ayar) tek oturumda; klipler kendi klasörlerine indi; bekleme dahil 807 sn, ~0,9 CU; en yüksek VRAM 40,3 GB |
| İlk açılış sihirbazı, ayarlar, toplu seçim, Blender paneli | Tarayıcıda elle |
| Zamanlama, başka oranda kopyalama, sürükle-bırak (tek tek dosyalarla), zaman çizelgesi, sırayla oynatma | Tarayıcıda; Colab oturumu açılmadan |

Doğrulanmayanlar: gerçek hesapla Google girişinin arayüzden tamamlanması (kodu yalnız kullanıcı girebilir), Hugging Face
anahtarının gerçek oturumda kullanılması (anahtar bağlı değil), Drive klasörüne gerçek yedek (bu bilgisayarda Drive
masaüstü uygulaması yok), Mac'te çalıştırma, `pipeline` işinin ve zamanlanmış bir işin gerçek Colab'da koşması,
gerçek bir webhook'a bildirim, Üretim sayfasının gerçek bir oturumla dolması (ekran örnek veriyle denendi), fareyle gerçek klasör bırakma (deneme tarayıcıda yapay bırakma olayıyla yapıldı).

## LTX-2.5 (üçüncü model)

`src/studio/adapters/ltx25/` — Lightricks'in damıtılmış 22B modeli; H3 gibi **senkron sesli** üretir, bölge kısıtı yoktur
(LTX-2.x Community License: yıllık geliri 10 milyon $ altındakilere ticari kullanım ücretsiz).

- **Kapalı depo:** ağırlıklar `Lightricks/LTX-2.5`'te; Hugging Face anahtarı ve depo sayfasında şartların kabulü gerekir.
  Hesaplar sayfası bu depoyu da denetler; model kartında ve yeni proje penceresinde uyarı çıkar.
- **Modlar:** `i2v`, `flf2v` ve `control` (aşağıda). İlk ikisinin grafikleri resmî `video_ltx2_5_i2v` / `video_ltx2_5_flf2v` şablonlarından:
  - `i2v` iki aşamalı: yarı çözünürlükte 8 adım → gizil uzayda x2 büyütme → tam çözünürlükte 3 adım.
  - `flf2v` tek aşamalı: tam çözünürlükte 8 adım; ilk ve son kare `LTXVAddGuide` (güç 0,7) ile bağlanır.
- **Kısıtlar:** 24 fps; kare sayısı 8n+1 (25..241, varsayılan 121 = 5 sn); genişlik ve yükseklik 64'ün katı
  (teslim boyutları: 4:5 → 768×960, 1:1 → 960×960, 9:16 → 768×1344, 16:9 → 1344×768).
- **Kontrol modu (`mode: "control"`, yan model `ic_layout`):** Blender graybox / yerleşim videosundan dokulu sahne.
  IC-LoRA `ltx-2.5-22b-ic-lora-layout-to-render-1.0` (1,3 GB) ana modele `LoraLoaderModelOnly` ile eklenir; kontrol videosu
  `LTXVAddGuide` ile bütün klibe kılavuz olur, LoRA'nın kılavuz ölçeği `GetICLoRAParameters` ile okunur. Tek aşama, tam
  çözünürlük, 8 adım. `ref` zorunludur ve klibin ilk karesi olarak yerleştirilir (güç 0,7). Kontrol videosu Wan ve H3'teki gibi
  yerelde klibin fps / kare / boyutuna uydurulur.
  - LoRA **ayrı ve kapalı** bir depoda (`Lightricks/LTX-2.5-22b-IC-LoRA-Layout-To-Render`): o deponun şartları da kabul
    edilmeli. Hesaplar sayfası bu depoyu da denetler. Sanal makine dosya başına farklı depodan indirebilir
    (dosya kaydında `repo` + `dest`).
  - Kaynak: çekirdek düğümlerle kurulu resmî `video_ltx2_3_ic_lora` şablonu ve Lightricks'in açık
    `LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled` iş akışı. Layout-To-Render'ın kendi iş akışı kapalı depoda olduğu için
    **okunamadı**; ona özel bir ayar (ör. farklı kılavuz gücü, özel prompt kalıbı, girdi videosunun biçimi) varsa burada yok.
- **Zamansal büyütücü (yan model `temporal_upscaler`, 0,26 GB):** açıkça seçilirse `i2v` shot'lara üçüncü bir aşama eklenir:
  gizil uzayda x2 kare büyütme + 4 adımlık toparlama; çıktı aynı sürede iki kat kare ve 48 fps (121 kare → 241). Ses ikinci
  aşamadan alınır ve dondurulur. Kaynak resmî `video_ltx2_5_dfr_i2v` şablonunun son aşaması; şablondaki "üretilmiş ara
  kareler" ve piksel-uzayı IC-LoRA'sı (ayrı kapalı depo) **kullanılmadı**, yani birebir değildir ve hiç çalıştırılmadı.
  Bu yan model `opt_in`'dir: çıktıyı değiştirdiği için proje seçim yapmamışsa devreye girmez. Kurgu en akıcı klibin kare
  hızını kullanır (48 fps klip varsa final 48 fps olur).
- **Tam model (`dev`) bağlanmadı:** depoda ağırlığı var ama açık bir iş akışı yok (yayımlananların hepsi damıtılmış modelle).
- **Ayar yok:** damıtılmış model sabit zamanlama ve CFG 1 ile çalışır; `steps`, `cfg`, `preset` vb. yazılırsa doğrulama reddeder.
  Yalnız `seed` ve `negative` geçerlidir.
- **İndirme:** ~38,7 GB (model 21,5 + metin kodlayıcı 15,4 + VAE'ler 1,8); `i2v` shot varsa 1 GB büyütücü eklenir.
- **Doğrulandı (2026-11-17, A100-SXM4-80GB):** proje `ltx_denemesi`, 768×1344; dört shot tek oturumda, arayüzün
  API'siyle başlatıldı. 41 GB ağırlık 2 dk'da indi (iki kapalı depodan), oturum 10 dk sürdü ve **0,45 CU** harcadı.

  | Shot | Mod | Üretim | Sonuç |
  |---|---|---|---|
  | `l1_ilk_kare` | `i2v`, 121 kare | 67 sn | doğru, sesli |
  | `l2_ilk_son` | `flf2v`, 97 kare | 42 sn | doğru: el parçayı yerleştirip son kareye varıyor |
  | `l3_kontrol` | `control`, referanssız | 87 sn | **işe yaramaz:** yerleşim izleniyor ama sahne gri graybox kalıyor |
  | `l4_kontrol_ref` | `control` + ilk kare referansı | 84 sn | doğru: kamera ve yerleşim graybox'ı izliyor, sahne dokulu |

  Görsel: `docs/img/ltx-a100.jpg` (üstten alta dört klip, en altta kontrol girdisi). VRAM 37–42 GB.
  Bu yüzden kontrol modunda `ref` artık **zorunlu** (doğrulama reddeder). Yanıtlanan bilinmeyenler: int8 dosyalar
  yükleniyor; `GetICLoRAParameters` Colab'a kurulan ComfyUI'da var; `flf2v`'de `ImageScale` sorun çıkarmadı.
  Hâlâ bilinmeyen: 40 GB kartta sığması (VRAM 42 GB'a çıktı), kare üst sınırı, Layout-To-Render'ın kendi iş akışındaki
  olası özel ayarlar (referanssız kullanım belki orada tarif ediliyor).
