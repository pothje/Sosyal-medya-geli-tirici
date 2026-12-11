# Model Yetenek Matrisi ve Rota Planı (30 Kas 2026)

Planlama belgesi. Kod değişikliği yok. Kaynaklar:
- adapter manifest'leri ve graph'ları (`src/studio/adapters/*`);
- ürün kilidi kodu (`video_composite.py`, `photo.py`, `qc_check.py`, `scene_builder.py`);
- Blender geçişleri (`blender/graybox_passes.py`, `project.py`);
- indirilen H3 workflow'ları (`docs/h3-workflow-analizi.md`);
- Etsy ilan videosu ve Etsy AI politikası skill'leri;
- workspace'teki CU defterleri.

**Lisans varsayımı:** MiniMax H3 için kullanıcı MiniMax'tan ayrı lisans alacak. Topluluk lisansının dışında kalan bölgeler (ABD, AB, BK, Kore) için Madde II bu yolu tarif ediyor. Bu belge H3'ü ve türevlerini (latent upscaler, AudioLock, Regenerate-2K, hybrid, Singularity, LoRA'lar) tüm pazarlarda kullanılabilir sayar.

**Kanıt dereceleri** (her satırın "Kanıt" sütununda kullanılır):
- **D1:** Manifest "A100'de doğrulandı" diyor (tarihiyle).
- **D2:** Koştu, ama sonucu kaydedilmedi. CU defterinde harcama satırı var; model ya da başarı alanı yok.
- **B:** Kodda bağlı, gerçek kartta hiç çalışmadı ya da kayıt yok.
- **W:** Yalnız indirilen workflow JSON'unda görüldü; bizde bağlı değil.
- **İ:** Üçüncü taraf iddiası ya da genel bilgi; bizde test edilmedi.

Hiçbir motor bizde birbiriyle aynı sahnede karşılaştırılmadı. "Önde görünen aday" sütunları en güçlü adayı verir. Kesin seçim için §6'daki testler gerekir.

---

## 0. Önce bilinmesi gereken üç kısıt

### 0.1 Etsy ilan videosu sessiz oynar
- Etsy ilan videosu ses çalmaz ve 5–15 sn olmalıdır. 15 sn'den uzunu kesilir.
- Bu yüzden konuşma, dudak senkronu, ses senkronu ve şarkıya senkron işleri **Etsy ilanı için değil**, sosyal medya (Reels / TikTok / Pinterest / YouTube Shorts) ve reklam içindir.
- Etsy'nin "1080p / 30 fps" ifadesi telefonla çekim önerisidir, zorunlu değildir. LTX ve H3 24 fps, Wan 16 fps üretir. 30 fps istenirse ara kare üretimi (RIFE / GIMM-VFI) ya da LTX zamansal büyütücü kullanılır.

### 0.2 Etsy AI politikası: ürün kilidi zorunlu
- Ürünün tasarımını ya da gerçek görünümünü yapay zekâ ile değiştirmek yasak.
- Baskının, kesim hatlarının ve kutu yazısının birebir doğru olması bu yüzden bir kalite tercihi değil, **politika gereği**.
- Ayrıca en az bir düzenlenmemiş, gerçek ürün fotoğrafı gerekir; video bunun yerine geçmez.
- Kaliforniya SB 1050 (1 Ocak 2027'den itibaren): Görselde yapay zekâ ile üretilmiş, gerçek insana benzeyen bir figür öne çıkıyorsa açıklama gerekebilir. Bu, karakter tanıtım sahnelerini etkiler.

### 0.3 Kullanıcı kararı 5 ile çakışma
- Faz A'da avatar ve seslendirme (voiceover) "gizlenecek" listesine alınmıştı.
- Konuşma, dudak senkronu ve şarkı senkronu işleri bunları geri getirmeyi gerektirir.
- **Karar verildi (30 Kas):** Sosyal medya kapsamda. Voiceover, müzik ve altyazı açılıyor (C13a); konuşan avatar C13c ile açılacak. Plan: `docs/redesign/c13-ses-ve-sosyal.md`.

Diğer lisanslar:

| Motor | Lisans | Ticari kullanım |
|---|---|---|
| MiniMax H3 ve türevleri | Ayrı MiniMax lisansı (alınacak) | ✓ (varsayım) |
| LTX-2.5 | LTX-2.x Community | Yıllık gelir 10 M$ altında ücretsiz |
| Wan 2.2, Wan VACE, InfiniteTalk, Qwen-Image-Edit, SeedVR2 | Apache-2.0 | ✓ |
| FLUX 3 Klein | FLUX Kommunity | Yıllık gelir 5 M$ altında |
| FLUX.2 dev | Non-Commercial | Gelir getiren iş için modeli çalıştırmak BFL'den ticari lisans gerektirir |

---

## 1. Motorlar ve varyantlar: ne yapar, ne ister?

### 1.0 Motorların kısa profili

| Motor | En güçlü olduğu yer | Zayıf yanı |
|---|---|---|
| **MiniMax H3** | En zengin girdi: ≤9 görsel + ≤3 video + ≤3 ses referansı. Kendi sesini üretir ve ses referansı alır. 5–14 sn tek klip (Etsy'nin 5–15 sn aralığına doğrudan uyar). Derinlik kontrolü. En geniş topluluk ekosistemi: latent ×2, AudioLock, Regenerate-2K, realism LoRA, character swap. | Ağır: 33 GB ortak dosya + 21 GB'lık model aileleri. Topluluk eklentilerinin çoğu bizde bağlı değil. |
| **LTX-2.5** | Hızlı (klip başına 40–70 sn). İki aşamalı latent büyütme i2v'de yerleşik. Blender graybox'ını doğrudan render'a çeviren IC-layout. Kendi sesini üretir. | Verilen sesi kullanmaz. ≤10 sn. Tek kontrol LoRA'sı (layout) bağlı. |
| **Wan 2.2 / VACE** | Apache. MoE ile ince hareket. VACE maske girdisi alan tek motorumuz. Fun Control ile derinlik kontrolü. | Ses yok. 16 fps, ≤7,5 sn. Model içi büyütücü yok. |
| **InfiniteTalk** | L4'te çalışır (ucuz). ≤30 sn konuşma. Verilen sese dudak senkronu. | 480p, tek konuşmacı, yalnız portre canlandırma. |

### 1.1 Video

| Motor / varyant | Ne yapar | Gerekli girdi | Ses | Süre (fps) | Min VRAM | Kanıt |
|---|---|---|---|---|---|---|
| **MiniMax H3 · fl2va** (i2v / flf2v / l2v) | Kareden sesli video. Tam 20 adım, taslak 4 adım, hızlı 8 adım. | İlk ve/veya son kare | Üretir | 124–345 kare, 5–14 sn (24) | 38 GB | D1 (17 Kas)\* |
| H3 · ref2va | ≤9 görsel + ≤3 video + ≤3 ses referansıyla video (`<Picture n>`, `<Video n>`, `<Audio n>` etiketleri) | Referanslar | Üretir; ses referansı alır | aynı | 38 GB | Görsel referans D1 (17 Kas); video ve ses referansı B |
| H3 · control (ControlNet Union) | Derinlik videosundaki kamera ve hareketi izler | Derinlik videosu + isteğe bağlı referans | Üretir | aynı | 38 GB | D1 (17 Kas) |
| H3 · latent ×2 iki geçiş | 768p → 1080p/2K | — | — | — | — | W (7 workflow) |
| H3 · parçalı ikinci geçiş (GOAT) | İkinci geçişi parçalara bölerek VRAM düşürür | — | — | — | — | W |
| H3 · AudioLock | **Verilen** sese ya da şarkıya birebir dudak senkronu; iki geçiş 1080p | Ses + referans | Kilitler | — | — | W |
| H3 · Regenerate-2K | Var olan videoyu 2K'da yeniden üretir; IC sürümü yüz, dudak ve yazıyı korur | Video | — | — | ~150 GB (resmî); A100 80'de parçalı | W / İ |
| H3 · character swap | Videoda karakter değiştirir | Video + karakter | — | — | — | W |
| H3 · realism LoRA (`r34l1sm`) | İnsan cildi ve el gerçekçiliği | — | — | — | — | W |
| **LTX-2.5 · i2v** | İlk kareden video. Her zaman iki aşamalı: yarı çözünürlük → latent ×2 → 3 adım keskinleştirme. | İlk kare | Prompttan üretir | 25–241 kare, ≤10 sn (24) | 38 GB (A100/G4) | D1 (17 Kas) |
| LTX-2.5 · flf2v | İlk + son kare arasında video | İlk ve son kare | Üretir | aynı | 38 GB | D1 (17 Kas) |
| LTX-2.5 · control (IC-LoRA Layout-to-Render) | Blender graybox videosunu dokulu, ışıklı sahneye çevirir; kamera ve hareket videodan gelir | Graybox videosu + **aynı kadrajda dokulu ilk kare (zorunlu)** | Üretir | aynı | 38 GB | D1 (17 Kas) |
| LTX-2.5 · two_stage_hd | flf2v ve control'e de latent ×2 ekler | — | — | — | +1 GB | B |
| LTX-2.5 · temporal_upscaler | Kare sayısını ×2 yapar (48 fps); yalnız i2v | — | — | — | +0,3 GB | B ("gerçek kartta denenmedi") |
| **Wan 2.2 · i2v / flf2v** | Kareden video (MoE: yüksek + düşük gürültü). Tam ayar 20 adım, hızlı ayar lightx2v ile 4 adım. | İlk kare (ve son kare) | **Yok** | 17–121 kare, ≤7,5 sn (16) | 38 GB | D1 (i2v hızlı ayar, 16 Kas); flf2v B |
| Wan 2.2 · Fun Control | Derinlik videosundaki kamerayı izler; görünüm referans görselden gelir | Derinlik videosu + referans görsel | Yok | aynı | 38 GB (+28,6 GB indirme) | B |
| **Wan VACE 14B · ref** | Referans görselden video. Çoklu görsel tek bir panoya birleştirilir. | 1 referans görsel | Yok | aynı | 38 GB | B |
| Wan VACE · control + **mask** | Derinlik/graybox + maske (inpainting) + referans. Ürünü gerçekten koruyup korumadığı **doğrulanmadı** (kontrol videosu derinlikse, korunan bölgede ürün değil derinlik pikselleri olur). | Kontrol videosu ve/veya maske ve/veya referans | Yok | aynı | 38 GB (80 GB'de fp16) | B |
| **InfiniteTalk** (Wan 2.1 480p) | Portre + sesten konuşan kişi; tek konuşmacı, mimik ve baş hareketi | Portre + ses dosyası | **Verilen sese** dudak senkronu | ≤481 kare, ≤30 sn (16) | **24 GB (L4)** | B |

\* H3 manifest'i kendi içinde çelişiyor. Bileşenler "17 Kas'ta A100'de doğrulandı" diyor. Profil notu ise "int8 ana model ve 768p 8 adım LoRA henüz A100'de çalıştırılmadı" diyor. CU defterine göre H3 A100-80 GB üzerinde koşmuş (D2).

**Wan ailesinde bizde olmayan modeller** (Apache-2.0, eklenebilir; hepsi İ):
- **Wan 2.2 S2V:** Ses → konuşan ya da şarkı söyleyen video. InfiniteTalk'a alternatif, daha yüksek çözünürlük adayı.
- **Wan 2.2 Animate:** Hareket aktarımı ve karakter değiştirme. H3 character swap'e alternatif.
- **Wan 2.2 TI2V 5B:** Hafif model, L4 adayı; ucuz taslak için.

### 1.2 Fotoğraf

| Motor | Ne yapar | Referans | Lisans | Kanıt |
|---|---|---|---|---|
| **FLUX 3 Klein** (distilled/base, bf16/int8) | T2I ve düzenleme; layout (Blender render) + kilit maskeleri; Real-ESRGAN ×4 | ≤10 | ✓ (<5 M$) | D2 (L4'te foto koşuları var; sonuç kaydı yok) |
| FLUX.2 dev | Düzenleme ve T2I | ≤6 | ✗ (ticari lisans gerekli) | B ("A100'de çalıştırılmadı") |
| **Qwen-Image-Edit 2511** | Çoklu kamera açısı (Multiple-Angles LoRA) ve yeniden ışıklandırma (Relight LoRA) | ≤3 | ✓ | B |
| H3 Image (T2I) | Video ile aynı text encoder; video ile stil tutarlılığı | — | ✓ (varsayım) | W |

### 1.3 Büyütme

| Yöntem | Tür | En uygun olduğu yer | Kanıt |
|---|---|---|---|
| H3 latent ×2 iki geçiş | Model içi | H3 çıktısı; hareketli kamera | W |
| H3 Regenerate-2K (IC) | Model içi yeniden üretim | Ana görsel (hero); yüz, dudak ve yazı korunmalı | W / İ |
| LTX latent ×2 (i2v'de yerleşik) | Model içi | LTX çıktısı | D1 (i2v ile) |
| SeedVR2 3B/7B | Piksel tabanlı video büyütme | Wan çıktısı, kısa AI klipleri | B |
| RelayVSR ×2/×4 (ComfyUI'da yerleşik, Wan 2.2 5B tabanlı) | Piksel tabanlı, hızlı | Wan çıktısı; statik sahne | İ (ağırlık lisansı belirsiz) |
| FlashVSR | Piksel tabanlı, hızlı | Statik sahne | İ |
| FFmpeg Lanczos + unsharp | Yapay zekâ değil | Son çare | B |
| Real-ESRGAN ×4 (foto) | GAN | Fotoğraf | B |

---

## 2. İş → rota

| İş | Önde görünen aday | Alternatif | Bugün bizde | Karar testi |
|---|---|---|---|---|
| **Ürün yerleştirme** (masaüstü, sabit ya da yavaş kamera) | Foto: Klein layout + kilit maskeleri + `finish_photos`. Video: Blender kamerası → **H3 control** (derinlik + ürün referansı) ya da **LTX IC-layout** (graybox) → Kategori B kompozit. | Wan Fun Control / VACE control + kompozit | Var (D1/B) | T1 |
| **Hareketli sahne** (orbit, dolly, unboxing) | Kilit gerekiyorsa: Blender kamerası → H3 control ya da LTX IC-layout + kompozit. Kilit gerekmiyorsa: **H3 ref2va** (çoklu ürün fotoğrafı + hareket için kısa referans video; Action #10 deseni) + latent ×2. | LTX i2v (iki aşamalı, hızlı) | H3 ref ve control bağlı; latent ×2 değil | T1, T5 |
| **Karakter ürünü tanıtıyor** (el ürünü tutuyor) | **H3 ref2va** (ürün + karakter referansı, realism LoRA, Skin #4 deseni): insan ve el gerçekçiliğinde önde. Baskı için kompozit gerekir; o zaman kamera Blender'dan gelmeli ve el ürünün önüne geçerse kompozit eli siler (§3 boşluğu). | LTX IC-layout + kompozit; Wan VACE mask (doğrulanmadı) | Kısmen; tıkanma desteği yok | T2 |
| **Konuşma** (kameraya tek kişi) | **H3 AudioLock** (verilen ses, iki geçiş 1080p). Hedef sosyal medya; ilanda ses çalmaz. | InfiniteTalk (L4, ucuz, 480p, bağlı); Wan 2.2 S2V (İ); LTX kendi seslendirir, verilen sesi kullanmaz (İ) | InfiniteTalk bağlı; AudioLock değil | T3 |
| **Dudak senkronu** (hazır seslendirme ya da TTS) | H3 AudioLock | InfiniteTalk (taslak ve uzun konuşma, ≤30 sn) | InfiniteTalk bağlı | T3 |
| **Ses senkronu** (ortam sesi, efekt, ritim) | **H3 ses referansı** (`<Audio n>`; bağlı) + H3'ün kendi ürettiği ses | LTX'in kendi ürettiği ses | H3 ses referansı bağlı (B) | — |
| **Şarkıya senkron** | Kurgu: vuruş tespiti (librosa) + kesimleri vuruşa hizalama (yerel, 0 CU). Şarkıya hareket ya da dudak: H3 AudioLock / ses referansı. | Wan 2.2 S2V (İ) | Vuruş hizalama yok | Kod işi + T3 |
| **Çok çekimli hikâye** | Kısa reklam: **H3 Movie Director** (#8; çoklu referans + kamera geçişi, tek üretim, ≤14 sn). Uzun: shot zinciri + kurgu. | — | Shot zinciri var; #8 değil | — |
| **Açı ve ışık varyantı** (foto) | Qwen Multiple-Angles / Relight | Klein, H3 Image | B | — |
| **Teslim çözünürlüğü** (1080p+) | H3: latent ×2 iki geçiş; ana görsel için Regenerate-2K. LTX: iki aşama yerleşik. | Wan için SeedVR2 3B ×2 ya da RelayVSR ×2 | SeedVR2 bağlı | T4, T5 |

---

## 3. Ürün kilidi: baskı ve yazı nasıl korunur?

Mevcut ayrım: **Kategori A** = yapay zekânın ürettikleri (karakter, oda, atmosfer, ses). **Kategori B** = gerçek ürün pikselleri (yapboz baskısı, kesim hatları, kutu yazısı, logo).

| Sıra | Yöntem | Nasıl çalışır | Baskı ve yazı | Koşul | Bugün |
|---|---|---|---|---|---|
| 1 | **Kategori B video kompoziti** (`video_composite.py`) | Blender, AI videosunu yönlendiren kamera yolundan beauty + mask (+ shadow) render eder. Bu render AI videosuna kare kare oturtulur. Üstüne LAB ışık eşleme (EMA ile titreşimsiz), sensör greni ve temas gölgesi uygulanır; ardından maske içinde SSIM/ΔE QC çalışır. | **Birebir** (Blender render kalitesi kadar) | AI kamerası Blender'a uymalı: **control modu şart** (H3 control, LTX IC-layout, Wan Fun Control, VACE). Ürünün önüne bir şey geçmemeli. Ürün bükülmemeli. | Kod var, çalışır (yerel veya Colab). Workspace'te hiç `.qc.json` yok, yani **gerçek koşuda hiç ölçülmedi**. |
| 2 | **Foto kilidi** (`photo.lock` + `finish_photos`) | Klein layout + kilit maskeleri. Üretimden sonra ürün pikselleri geri yapıştırılır; harmonik ışık alanı, temas gölgesi ve gren eklenir. | Birebir | Layout = Blender render ya da gerçek fotoğraf | Var; koşu kaydı var, kilit sonucu ölçülmedi (D2) |
| 3 | **Önce foto** (`multi_engine`): kilitli foto → i2v ilk kare | İlk kare birebir; sonra hareketle kayar | İlk karede ✓, sonra ~ | Kamera az oynamalı; QC ile yakalanır | Var |
| 4 | **VACE maskeli üretim** | Ürün bölgesi maskeyle korunur, yalnız çevresi üretilir; ardından 1. yöntemdeki kompozit eklenebilir | Maske içi korunur (teoride) | VACE ref + control + mask | Bağlı; denenmedi |
| 5 | **Doğrudan referans** (H3 ref2va, VACE ref) | Ürün kimliği benzer kalır, baskı ve yazı kareler arasında kayar. H3 çoklu referansla (≤9 görsel) kimliği en iyi tutan aday, ama yazıyı yine birebir tutmaz. | ✗ (yazı için) | — | `scene_builder` yalnız uyarı veriyor |
| 6 | **Regenerate-2K IC** (son işlem) | Büyütürken yüz, dudak ve yazıyı taslağa sadık tutar. Kompozitten **önce** kullanılır; sonra kullanılırsa kompoziti yeniden yorumlar. | Koruma odaklı ama birebir değil | Kilitli ürün varsa sıra: üret → büyüt → kompozit | W |

**Ürün tipine göre kapsam.** 1. ve 4. yöntemler, Blender'da modeli olan **katı** bir ürün gerektirir: yapboz, kutu, çerçeve, düz vitray panel.

| Ürün tipi | Örnek proje | Video kilidi | Foto kilidi |
|---|---|---|---|
| Katı + Blender modeli var | yapboz projeleri | 1. yöntem (kompozit) | 2. yöntem |
| Katı + model yok | `villalush_stained_glass` (modellenmediyse) | Önce modellenmeli; yoksa 3. yöntem + QC | 2. yöntem (gerçek foto layout) |
| Yumuşak / dökümlü | `SignShine-Battaniye-Koleksiyonu` | Kompozit çalışmaz (kumaş bükülür). 3. yöntem + QC ya da gerçek çekim. | 2. yöntem yalnız düz serilmiş pozda |

**Kritik boşluk: tıkanma (occlusion).** `composite_video()` ürünün önüne geçen bir şeyin maskesini (occluder) almıyor. El, ürünün önüne geçerse kompozit eli siler.
- **Çözüm taslağı:** AI videosundan SAM2 ile el ya da nesne maskesi çıkarılır. Kompozitte ürün maskesinden el maskesi çıkarılır: `mask_ürün − mask_el`.
- `sam2_track` media görevi bizde var, ama kompozite **bağlı değil**. Bu bir kod işi.
- O zamana kadar ürünü tutan el sahneleri ya ürünü elden ayrı tutacak şekilde kurgulanmalı ya da VACE maske yoluyla denenmeli.

**Büyütme ile kilidin sırası:** Ürün kompoziti her zaman **en son** yapılır. Önce üretim ve büyütme (latent ×2 / Regenerate / SeedVR2), sonra Blender ürünü hedef çözünürlükte render edilip kompozitlenir. Aksi halde büyütücü baskıyı yeniden yorumlar.

---

## 4. Blender graybox → model

Blender geçişleri: `beauty`, `graybox`, `depth`, `mask`, `shadow` (`project.py`). Otomatik seçim: LTX'e graybox, diğerlerine depth gider (`mcp_server.py:388`).

| Model | Kontrol geçişi | Ek girdi | Ses | Kompozit kilidi | Not | Kanıt |
|---|---|---|---|---|---|---|
| **H3 ControlNet Union** | depth | Ürün/karakter referansları (`<Picture n>`) | Var | ✓ | Kontrol ile çoklu referansı birlikte alan tek motor; 5–14 sn | D1 |
| **LTX-2.5 IC-layout** | graybox (gölgeli gri) | Aynı kadrajda dokulu ilk kare (zorunlu); Klein ile kilitli foto olarak üretilebilir | Var | ✓ | two_stage_hd ile 1080p doku; ≤10 sn; hızlı | D1 |
| **Wan 2.2 Fun Control** | depth | Referans görsel (görünüm) | Yok | ✓ | 16 fps, ≤7,5 sn; ayrı 28,6 GB model | B |
| **Wan VACE** | depth (graybox da olur) | Maske + referans | Yok | ✓ (kompozit); maskenin ürünü koruması doğrulanmadı | Korunan bölgeye ne konduğu (derinlik mi, ürün pikseli mi) test edilmeli | B |
| **FLUX 3 Klein** (foto) | Blender beauty/layout render | Referanslar + kilit maskeleri | — | ✓ | Önce foto zincirinin başı | D2 |

Önerilen ürün videosu zinciri: **Blender sahnesi → (Klein ile kilitli ilk kare ya da ürün referans fotoğrafları) → H3 control veya LTX IC-layout → büyütme → Kategori B kompozit → QC → sessiz, 5–15 sn.** Bu zincirin H3 büyütme dışındaki her parçası bizde var; uçtan uca hiç koşulmadı. H3 ile LTX arasındaki seçimi T1 belirler.

---

## 5. Otomatik rota kuralları (taslak; kodlanmadı)

| # | Koşul | Kural |
|---|---|---|
| R1 | Hedef = Etsy ilanı | Ses kapatılır. 5–15 sn: H3 tek klipte uyar; LTX ≤10 sn; Wan ≤7,5 sn (gerekirse iki klip). FLUX.2 dev ticari lisans alınana kadar elenir. |
| R2 | Ürün "korumalı" (`deterministic_protection`: baskı, yazı, logo) | Video için control modu + Kategori B kompozit **zorunlu**. `direct_ref` engellenir (bugün yalnız uyarı). Kompozit büyütmeden sonra yapılır. |
| R3 | Ürünün önüne el ya da karakter geçecek | Occluder maskesi bağlanana kadar engellenir ya da VACE maske yoluna yönlendirilir; kullanıcı uyarılır. |
| R4 | Kamera hareketi kritik | Blender kontrolü: LTX'e graybox, diğerlerine depth (mevcut kural). |
| R5 | Ürün birden çok açıdan referanslanacak (≥3 fotoğraf) ya da karakter + ürün birlikte | H3 ref2va (≤9 görsel). |
| R6 | Verilen ses ya da konuşma var | H3 AudioLock (bağlanınca). Taslak, uzun konuşma ya da L4 bütçesi için InfiniteTalk. Hedef sosyal medya olarak işaretlenir. |
| R7 | Şarkı ya da müzik var | Kurgu aşamasında vuruş hizalama (yeni, 0 CU). Hareketin müziğe uyması isteniyorsa H3 ses referansı. |
| R8 | Çıkış çözünürlüğü 1080p'nin altında | H3: latent ×2. LTX: iki aşama zaten var. Wan: SeedVR2 ×2 ya da RelayVSR ×2. Ana görsel: Regenerate-2K. |
| R9 | GPU | Video motorları ≥38 GB → A100/G4. InfiniteTalk, Qwen ve Klein int8 → L4. |
| R10 | fps (isteğe bağlı) | 30 fps istenirse ara kare üretimi (RIFE / GIMM-VFI; bugünkü `minterpolate` blend yerine). Etsy bunu şart koşmuyor. |
| R11 | Gerçek insana benzeyen sentetik figür + ABD satışı | SB 1050 uyarısı ve açıklama metni önerisi. |

---

## 6. Karar testleri (CU harcar; her biri ayrı onay ister)

| Test | Ne | Ölçüt |
|---|---|---|
| T1 | Aynı Blender sahnesi (yapboz masaüstü, yavaş dolly): H3 control, LTX IC-layout, Wan Fun Control ve VACE control + mask. Hepsine Kategori B kompozit uygulanır. | `qc_check` SSIM/ΔE, keskinlik, kamera uyumu, süre, CU |
| T2 | Karakter + ürün: H3 ref2va (realism LoRA), LTX IC-layout + kompozit ve VACE mask karşılaştırılır. Occluder bağlandıktan sonra tekrar edilir. | El ve yüz gerçekçiliği, baskı SSIM'i |
| T3 | 15 sn Türkçe seslendirme: H3 AudioLock ile InfiniteTalk (L4) karşılaştırması | Dudak senkronu, yüz kararlılığı, çözünürlük, CU |
| T4 | Wan çıktısında SeedVR2 3B ×2 ile RelayVSR ×2 karşılaştırması | Yazı netliği, titreşim, süre |
| T5 | H3 latent ×2: dört upscaler ağırlığı (`3d_fp16`, `3d_bf16`, `conv_v1_fp16`, `lms_v0.1`) aynı klipte; ana görsel için Regenerate-2K IC | Keskinlik, titreşim, VRAM, süre |

**Ölçülmüş durum** (CU defteri, 7 proje):
- H3 generate ve pipeline koşuları: A100-80 üzerinde 0,99–6,01 CU.
- LTX `alikuzi`: 2 koşu, 18,04 CU.
- Klein foto: L4 üzerinde 0,23–1,63 CU.
- Ürün kilidi QC raporu: **yok**.

---

## 7. Uygulama önceliği (plan; onaysız kod yok)

1. **H3 latent ×2 iki geçiş:** En büyük kalite kazancı. Ek indirme yalnız upscaler ağırlığı.
2. **Tıkanma maskesi:** `sam2_track` → `composite_video()`. Karakter + ürün sahnelerinde baskı kilidini açar.
3. **H3 AudioLock** (T8 node'ları): Konuşma ve şarkı işleri. Karar 5'e bağlı.
4. **Kurgu vuruş hizalama:** 0 CU, yalnız yerel kod.
5. **Regenerate-2K IC:** Ana görsel teslimi.
6. **H3 hybrid model + güncel turbo LoRA'lar:** Daha az indirme, daha kısa oturum.
7. **Model kartı ve kategoriler:** Sansürsüz modeller ayrı "Kısıtlamasız" kategorisinde, varsayılan kapalı.
