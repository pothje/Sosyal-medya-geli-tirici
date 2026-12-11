# ColabForge incelemesi — neyi alırız, neyi almayız

Tarih: 2026-11-16 · İncelenen: `C:\Users\musta\Desktop\colabforge` (AI Studio'da üretilmiş; ~21.000 satır TypeScript).
Yöntem: backend ve üreticiler satır satır okundu; arayüz envanteri çıkarıldı; proje bir kopyada kuruldu, tip denetimi,
kendi testleri ve derlemesi çalıştırıldı; arayüz tarayıcıda açılıp dört ana sekme görüldü. Özgün klasöre dokunulmadı.

## Tek cümleyle

ColabForge, çalışan bir Colab otomasyonu değil; **çok iyi tasarlanmış bir arayüz maketi + Colab'a elle yapıştırılacak
kod/defter üreticisi**. Colab'a bağlanan, oturum açan, iş çalıştıran ya da dosya indiren tek satır kodu yok.
Tasarımının neredeyse tamamı alınabilir; backend'inden alınacak şey fikirler ve birkaç saf mantık parçası.

## Ne var

| Katman | İçerik | Durum |
|---|---|---|
| Arayüz | React 19 + Vite + Tailwind 4; 4 ana sekme (Projeler, Stüdyo, Üretim, Modeller & Kurulum), 20 bileşen | Derleniyor, açılıyor, konsol hatası yok |
| Sunucu (`server.ts`, 490 satır) | Telemetri alıcı + WebSocket yayını, Hugging Face depo doğrulama vekili, webhook testi, "Mac deneme paketi" zip'i | Çalışır, ama Colab'la konuşmaz |
| Üreticiler (`src/utils`) | Colab defteri, ön kontrol Python'u, "MCP sunucusu" Python'u, model kurulum betikleri, Claude skill/kurallar, zip paketi | Metin üretir; üretilen kod hiç çalıştırılmamış |
| Saf mantık | Dosya sınıflandırma, zamanlayıcı, süre tahmini, zaman çizelgesi, Claude paket ayrıştırıcı | 18 testi var, 18'i geçiyor |
| Kalıcılık | Tarayıcının `localStorage`'ı | Proje dosyaları diskte değil; yüklenen medya sayfa yenilenince kaybolur |

Doğrulama: `npm install` bağımlılık çakışmasıyla başarısız (yalnız `--legacy-peer-deps` ile kuruluyor); tip denetimi
temiz; 18/18 test geçiyor; üretim derlemesi başarılı.

## Sahte olanlar (ekranda gerçek gibi görünen ama olmayan şeyler)

| Ekranda görünen | Gerçekte |
|---|---|
| Proje kartındaki "Başlat" | Yalnız yerel kuyruk durumunu "işleniyor" yapar; hiçbir yere istek gitmez |
| "NVMe'ye Kur" / "Drive'a Kur" (model kurulumu) | 220 ms'lik sayaçla %18 → %48 → %80 gösterir, "kuruldu" yazar; hiçbir şey inmez |
| "A100 80GB Bağlan" / "A100 40GB Bağlan" | Kendi sunucusuna uydurma ölçüm paketi gönderir; Colab oturumu açılmaz |
| GPU güvenlik denetimi | Sabit kart listesinden seçilen değerle yerelde hesaplanır |
| Stüdyo'daki oynatma | Sabit görselin üzerinde 24 fps sayaç; gerçek video yalnız kullanıcı elle dosya yüklerse |
| Kartlardaki görseller | Pakete gömülü dört örnek JPG |
| Render verimliliği grafiği | Formül ve sabit örnek değerler (ölçüm değil) |
| "Claude ile değerlendir" | Yerelde bir metin taslağı oluşturur; Claude çağrılmaz |
| Zamanlayıcının tetiklemesi | Yalnız kuyruk durumunu değiştirir |

Gerçek olan ağ işleri: Hugging Face depo doğrulaması, webhook testi, Google Drive'a tarayıcıdan yükleme, telemetri
WebSocket'i (ama veri kaynağı yok).

## Backend'in temel sorunları

1. **Var olmayan araçlara dayanıyor.** Üretilen skill ve MCP sunucusu, resmî `colab-mcp`'de `list_runtimes`,
   `create_runtime`, `execute_code` araçları olduğunu varsayıyor. Ölçtük: `colab-mcp` yalnız 7 hücre aracı sunuyor;
   oturum, GPU, dosya ya da kapatma aracı yok. Mimarinin omurgası bu yüzden çalışmaz.
2. **Telemetri yönü ters.** Colab'daki betik ölçümleri programın sunucusuna `POST` ediyor. Masaüstünde sunucu
   `localhost`'tadır; Colab oraya ulaşamaz. Çalışması için tünel ya da herkese açık sunucu gerekir. Bizde yön doğru:
   sanal makine dosyaya yazar, program dosya kanalından okur.
3. **Telemetri anahtarı korunmuyor.** `GET /api/telemetry/state` anahtarı kimlik sormadan veriyor; sunucu `0.0.0.0`
   dinliyor. Ağdaki herkes sahte ölçüm ve "çıktı hazır" olayı gönderebilir.
4. **Ölü-adam zamanlayıcısı `kill 1` kullanıyor.** Bu, sanal makineyi serbest bırakmaz (kredi akmaya devam edebilir).
   Doğrusu bizdeki `unassign` çağrısı.
5. **`hf_transfer` her yerde.** `huggingface_hub` 1.x'te kaldırıldı. `--highvram` 40 GB profilinde de açılabiliyor
   (21 GB + 27 GB model sığmaz).
6. **Model kataloğu yarı doğru.** Hugging Face'te denetledim:
   - MiniMax-H3 dosya adları gerçek (`fl2va_pruned_int8_convrot`, `qwen3vl_…_nvfp4_awq`, `video_vae_int8_convrot`),
     ama boyutlar yanlış (ör. video VAE 1,6 GB yazıyor, gerçeği 2,8 GB) ve Turbo LoRA adı uydurma
     (`minimax_h3_8step_turbo_lora` yok; gerçeği `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16`).
   - Wan 2.2 için **t2v** (metinden video) dosyaları seçilmiş; bizim iş akışımız i2v (kareden video).
   - Hiçbir set gerçek donanımda denenmemiş.
7. **Drive'a bağımlı akış.** "Drive'a Gönder & Başlat" ana yol; kararın Drive'ın yalnız yedek olmasıydı.
8. **Proje verisi tarayıcıda.** Dosyalar diskte bir proje klasöründe değil; Claude'un dosyalara erişmesi ve
   "çıktılar proje klasörüne insin" kararıyla bağdaşmıyor.
9. **Firebase bağımlılığı.** Google girişi senin AI Studio Firebase projen ve OAuth istemci kimliğin üzerinden.
   Programı arkadaşına verdiğinde onun girişi de senin projene bağlı olur; "kimseye özel değil" ilkesine aykırı.
10. **"Mac uygulaması" bir kısayol.** İndirilen paket, tarayıcıyı uygulama modunda açan bir AppleScript; program değil.

## Tasarım: alınacaklar

Güncel tasarım koyu, Apple tarzı: zemin `#09090B`, panel `#141417`, mavi vurgu `#0A84FF`, yeşil `#30D158`,
yazı tipleri Outfit (başlık) + Manrope (gövde) + JetBrains Mono. Bizimkinden daha sakin ve daha "ürün" hissi veriyor.

| Öncelik | Ne | Nereden | Bizde karşılığı |
|---|---|---|---|
| 1 | **Görsel dil**: renkler, yazı tipleri, hap biçimli düğmeler, cam kartlar, yapışkan üst çubuk | `index.css`, `TopBar`, `ProjectDashboard` | Bütün `styles.css` yeniden yazılır; yazı tipleri CDN yerine gömülür |
| 1 | **Proje kartı**: büyük görsel, üzerinde Final / Graybox / Stil katman seçici, ilerleme çubuğu, "Stüdyoda Aç / Başlat" | `ProjectDashboard` | Pano kartları; "Başlat" gerçek işe bağlanır |
| 1 | **Karşılaştırma sürgüsü**: final ile graybox/referans arasında silme çizgisi | `DesktopWorkbenchView` | Stüdyo önizlemesi (klip ↔ ilk kare ↔ graybox) |
| 1 | **Teslim biçimi düğmeleri**: Etsy 4:3, Etsy 1:1, Reels 9:16, Yatay 16:9 | `claudeBundle` (`DELIVERY_PRESETS`) | Yeni proje ve stüdyo; "Etsy + Reels çift sıra" fikriyle birlikte |
| 2 | **Zaman çizelgesi dok'u**: shot'lar sıralı klipler, oynatma kafası, kare kare ilerleme | `DesktopWorkbenchView`, `studioTimeline` | Shot şeridi yerine; birleşik önizleme için gerçek videolarla |
| 2 | **Hazırlık listesi**: "Sahne tarifi ✓, 3D kamera ✓, Stil referansı ✓, Motor ayarı ✓" | Stüdyo sağ panel | Shot durumunun okunaklı hâli |
| 2 | **Durum süzgeçleri ve arama**: Tümü / Kuyrukta / İşleniyor / Tamamlandı | `ProjectDashboard` | Pano |
| 2 | **Model kartları**: sürüm seçici (40 GB / 80 GB), dosya ayrıntısı, erişim doğrulama | `ComfyModelInstallerView` | Modeller sayfası; "kur" düğmesi olmadan (bizde kurulum oturumda otomatik) |
| 2 | **Sürükle-bırak klasör**: bütün proje klasörünü bırak, dosyalar türüne göre yerine gitsin | `fileImport`, `guardrailEngine` | "Klasörden ekle" penceresinin yerine |
| 3 | **Not şiddeti** (düşük / orta / yüksek) | `RevisionFeedbackNote` | Notlar sekmesi |
| 3 | **Render verimliliği grafiği** | `RenderThroughputPanel` | Gerçek süre ve CU kayıtlarımızla |
| 3 | **Çevrimdışı göstergesi**, iOS tarzı anahtar | `OfflineIndicator`, `AppleToggle` | Küçük cilalar |

Tasarımda düzeltilecekler: iki ayrı görsel dil var (üç pencere eski gri-mavi palette), aynı anahtar bileşeni dört
ayrı adla kopyalanmış, CSS değişkenleri tanımlı ama kullanılmıyor, stüdyo bileşeni 2.227 satır tek dosya.

## Backend: alınacak fikirler (kod değil)

| Fikir | Neden değerli | Bizdeki durum |
|---|---|---|
| **Zamanlanmış toplu üretim** (şu saatte başlat; her gün / hafta içi) | Gece üretimi, A100'ün boş olduğu saatler | Yok. Mantığı (`batchScheduler`) saf ve testli; Python'a taşınabilir |
| **Bildirim** (Discord/Slack webhook: iş bitti / hata) | Başında durmadan toplu üretim | Yok |
| **Claude paketini içe aktarma**: klasördeki dosyaları adına ve türüne göre sınıflandırıp shot'lara bağlama, ilk/son kare rolünü dosya adından çıkarma | Claude'un hazırladığı klasör tek adımda projeye dönüşür | Kısmen: klasörden ekleme var, otomatik sınıflandırma yok |
| **Teslim biçimi kavramı** | Aynı projeden Etsy + Reels sürümü | Yok (yalnız oran seçimi) |
| **Hafif 40 GB model seti** (INT8 + NVFP4: ~40 GB, bizimki 54 GB) | Daha hızlı indirme | Denenmedi; A100'de NVFP4'ün çalışıp çalışmadığı bilinmiyor |
| **Süre ve tasarruf tahmini** ("tek oturumda ~24 dk, ayrı ayrı ~54 dk") | Toplu üretimin faydasını gösterir | Yok; gerçek ölçümlerimizle yapılabilir |
| **Depo erişim doğrulaması** | — | Var |
| **Ön kontrol kuralları** (VRAM sınıfı, RAM, disk) | — | Var, eşik değerleri aynı (≥75 → 80, ≥38 → 40) |

## Alınmayacaklar

- Defter (`.ipynb`) üretip kullanıcıya elle çalıştırtma akışı.
- Sunucuya `POST` eden telemetri köprüsü ve "bağlantıyı test et" sahte ölçümleri.
- GPU simülatörü, sahte model kurulumu, sahte "bağlan" düğmeleri.
- Firebase ile Google girişi ve tarayıcıdan Drive'a yükleme.
- `localStorage` kalıcılığı.
- Var olmayan Colab MCP araçlarına göre yazılmış skill ve MCP sunucusu.
- "Mac'e İndir" kısayol paketi ve PWA kurulumu (yerine gerçek masaüstü kabuğu).

## Önerilen sıra

1. Görsel dili ColabForge'unkiyle değiştir (renk, yazı tipi, düğme ve kart biçimleri) — ekranlar ve işlevler aynı kalır.
2. Pano kartlarını ve stüdyo önizlemesini taşı: katman seçici, karşılaştırma sürgüsü, hazırlık listesi, süzgeçler.
3. Teslim biçimlerini ekle (şema + yeni proje + "Etsy ve Reels için çift sıra").
4. Zaman çizelgesi dok'u ve sürükle-bırak klasör içe aktarma.
5. Zamanlanmış toplu üretim ve bildirim.
