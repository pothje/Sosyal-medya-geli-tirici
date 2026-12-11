# Higgsfield Academy Playbook & Atelier Lumina Uyarlama Rehberi

Bu referans dokümanı, Higgsfield Academy'nin 17 kursundan, resmi Enterprise rehberlerinden ve doğrulanmış `#3a3a3c` 3-sütunlu Master Sheet pratiğinden derlenen eksiksiz yapım kılavuzudur.

---

## BÖLÜM 1: Brand / Film Bible & Sabit Stil Formülü

Üretime başlamadan önce 3 maddelik bir **Brand/Film Bible** belirle:
1. **Tema:** El işçiliği hissinde sıcak, aydınlık, huzurlu Avrupa ev estetiği.
2. **Soul HEX Renk & Malzeme İmzası:** Sınırlı nötr zemin paleti (`#FAF6EF` krem keten, `#EAE3D5` Roma traverten, `#C89B5B` bal meşe, `#6B4A32` yağlı ceviz) + ürünün tek güçlü vurgu renkleri (`#1B2A4A` gece laciverti, `#D97A2B` sıcak amber kedi, `#2B5B44` zümrüt yeşil).
3. **Çapa Objeler (Anchor Props):** 2.0 mm mavi-gri Eska karton kesiti, kompakt mat-beyaz A5 kutu (`m8` siyah etiket), benekli seramik fincan ve krem kaşmir örgü.

**Sabit Style Formula (Stil Öneki):** Test edilip onaylanan 1 cümlelik lens/ışık/renk önekini çekim listesindeki (`1a, 1b, 2a...`) tüm sahnelerin başına birebir koy; tek yerden güncellediğinde bütün seri aynı kamera ve renk evreninde kalır.

---

## BÖLÜM 2: 4 Asset Türü İçin Doğrulanmış Master Sheet Şablonları

### 2.1 Karakter Master Sheet (`#3a3a3c` · 16:9 · 3 Dikey Sütun)
- **Zemin:** Düz, mat, koyu nötr gri (`#3a3a3c`), sıfır çerçeve, sıfır vinyet, sıfır kenar süsü.
- **Işık:** Tek büyük yumuşak stüdyo key light + nötr dolgu; renkli rim/jel ışık yok.
- **Kural:** Her sayfada **yalnızca tek yüz**, kıyafet ve arka planda **sıfır yazı/logo** (`plain unmarked surfaces`), aynı kıyafet ve aynı **düz günlük ayakkabı** tüm sütunlarda birebir korunur.
- **Sütun Dağılımı (KESİNLİKLE TEK YÜZ KURALI!):**
  - **COLUMN 1 (Sol · ~%38–40 — TEK YÜZ SÜTUNU):** Göğüs-üstü hafif açılı portre (`slightly off-frontal`), gözlere keskin odak, **iki gözde de yumuşak catchlight** (iris rengi net), **doğal yüz asimetrisi**, tüm baş ve saç kadraj içinde.
  - **COLUMN 2 (Orta — KAFASIZ VÜCUT & KIYAFET ÖN!):** Boyun/köprücük kemiği altından ayakkabıya kadar (`headless neck-to-shoes, head cropped completely out above collarbone`) rahat nötr **A-pose** tam vücut, kıyafet, doğal eller ve düz ayakkabılar. *Neden kafasız?* Aynı referans sayfasında veya aynı sahnede iki ayrı yüz bulunması modelde yüz ikilemi (drift) ve videoda tutarsızlık yaratır!
  - **COLUMN 3 (Sağ — TAM BOY ARKA):** Tam boy arka görünüm (sırtı dönük olduğu için yüz yok); saç arka dökümü, sırt duruşu, kıyafet kalıbı ve Column 2'deki aynı düz ayakkabıların arkası.
- **Sheet 2 (Profil, Kafasız Oturuş & Eller — Master Sheet'e DAG zincirli, Yine Tek Yüz!):**
  - Col 1: 90° yan profil (sayfadaki tek yüz!) | Col 2: Kafasız boyundan bele masa başı oturuş duruşu | Col 3: Kazak manşetli iki doğal el + ince yüzük (ürün tutuşu ve parça yerleştirme yakın çekimleri için).

### 2.5 4 Aşamalı Yönetmen Sahne Planlama Protokolü (Mapping → Anchor → Cuts → Rhythm/Audio)
1. **Adım 1 — Schematic Map + Anchor Points:** Sahnelerden önce kuşbakışı harita çıkar ve sabit objeleri oran/hiza ile kilitle (*ör. "Mark the fire hydrant and lock the sky dancer to its right — 2× a person's height, on the same line"*).
2. **Adım 2 — Global Scene Rewrite on Schematic:** Işık (saat, güneş açısı, gölge boyu), hareket yönü (soldan sağa), çevre sağ/sol konumları ve kamera takip modunu şematik üzerine yaz.
3. **Adım 3 — Cut-by-Cut Plan + Continuity Lock (`Cut 1..6`):**
   - `Cut 1`: Önceki sahnenin kapanış hareketiyle birebir **match cut** (aynı kadraj & poz) → yeni eylem.
   - `Cut 2..N`: Her kesitin plan ölçeği (`tight`, `medium tracking`, `top-down wide`, `wide frontal`, `close-up`) ve hikâye vuruşu.
   - **Evrensel Kilit:** Her kesitte değişmeyecek objeyi açıkça kilitle (*"lock the backpack on both shoulders in every single cut"*).
4. **Adım 4 — Micro-Rhythm, Drama Tilt & `@audio_1` Beat Polish + 3-Take Batch:**
   - Her kesite somut mikro hareket (`slow head-bob`, `sharp footwork`, `gentle fingertip tap`), kamera drama açısı (`drop the camera low and tilt up`) ve `@audio_1` müzik ritmine senkron ekle.
   - Üretimde tek kesit yerine **3 paralel kesit (`3-Take Batch`)** üretip en güçlü olanı seçerek sonraki sahneye geç.
- **Önemli Kullanım Kuralı:** `sync_brand_kit_from_project` hem tam 16:9 Master Sheet'i (`character_sheet` — video/Seedance için) hem de otomatik 3'e kırpılmış tekil açıları (`face_closeup`, `full_body`, `back`, `front`, `side`, `clothing` — FLUX 3 fotoğrafları için) ayrı ayrı kaydeder.

### 2.2 Obje / Prop Master Sheet (`#3a3a3c` · 3-Panel veya 2×2 Ortografik)
- **3D Derinlik Uyarısı:** Gölgesiz, aşırı düz 2D çıktılar video modelinin objeyi kâğıt gibi çizmesine yol açar. Her obje altında **yumuşak zemin temas gölgesi (soft contact shadow)** ve gerçekçi 3D hacim derinliği belirt.
- **Mutlak İzolasyon:** Her obje kendi sheet'inde tek başına (fincan ayrı, battaniye ayrı, kitaplar ayrı, kurdele ayrı).
- **Paneller:**
  - *3-Panel (`16:9` `#3a3a3c`):* Col 1: 35° 3/4 Hero | Col 2: Göz Hizası Yan Profil / Malzeme Makro | Col 3: 70–90° Üstten / Flat-Lay.
  - *2×2 Ortografik (`1:1` `#3a3a3c`):* Sol-Üst: FRONT | Sağ-Üst: SIDE | Sol-Alt: REAR | Sağ-Alt: TOP / BOTTOM.

### 2.3 Ortam / Mekân Location Sheet (Gerçek Mimari Işık · Boş Sahne)
- **Sıfır İnsan, Sıfır Geçici Prop:** Masa ve duvar merkezleri ürün yerleşimine tamamen boş bırakılır.
- **3 Kamera Açısı:** `wide_establishing` (32–38° geniş kuruluş) + `table_surface` (90° üstten yüzey) + `alternate_angle` (karşı köşe / 18–20° alçak açı).
- **Durum Etiketi:** Her ortam referansına kamera açısı + ışık durumu notu düş (`38deg_morning_5200K`, `35deg_winter_4800K`).
- **3D Kesin Mekân Kuralı:** Perspektif ve ölçeğin milimetrik kilitlenmesi gereken sahnelerde (ürün + kutu ölçeği, 4-boyut kıyas, makro 2.0 mm kesit) sadece 2D referansa güvenme — **0 CU Blender V3.1** 3D geometri + `0–1000 boxes` kullan!

### 2.4 Ürün Asset'i (0 CU Blender V3.1 + Master Product Sheet)
- Gerçek baskı/kutu görseli + 0 CU Mac METAL Blender V3.1 12 görünüm (`hero`, `ref_pair`, `ref_puzzle`, `ref_box`, `macro_4x3`, `open_box`, `flatlay_top`, `backside_eska`, `size_comparison_4`) + 16:9 3-panel `product_sheet`.

---

## BÖLÜM 3: Video, Geçiş & Onarım İş Akışları

1. **Match Cut & Start Frame:** Kesintisiz sahne geçişi için Sahne 1'in son karesini dışa aktar (`extend_video_shot`) ve Sahne 2'nin `first` karesi yap.
2. **Blender 3D Previz → V2V:** Karmaşık kamera hareketli tek-plan aksiyonlarda Blender'da basit graybox/proxy kamera previz'i (24fps) alıp kontrol/V2V sürücüsü yap — kamera yolunu 1:1 kilitler.
3. **Hedefli Onarım Sırası (Baştan Üretmek Yerine):**
   - Lokal obje/kusur → `retouch` / Replace Object
   - Işık/renk kayması → `qwen_edit` Relight
   - Süre uzatma → `extend_video_shot` / Extend Video
   - Platform oranı → Reframe (16:9, 9:16, 1:1 — güvenli alanları koru!)
   - **EN SON ADIM:** Upscale (RealESRGAN / SeedVR2 4K) + FPS Boost.
4. **Düşük Kredili Shorts / Etsy Video Formülü:**
   - Tek bir kilitli referans setini her çekimde koru.
   - 15 sn'lik video için yalnızca **2–3 en güçlü onaylı fotoğrafı** hareketlendir (her biri 4–5 sn); montaj/tempo hissini kurgu (`AutoEdit` / crossfade / ses) katmanında ver.
   - Finali **sondan başa** (son okunabilir Pack Shot / ürün kapanışı net olacak şekilde) planla.

---

## BÖLÜM 4: Higgsfield Academy 17 Kurs Özeti (Referans Haritası)

- **Movie Making & VFX (8 Kurs):** *Blockbuster 4K* (asset-first pipeline), *Ultra-Realistic Short Film "Santiago"* (≤15 sn çekimler, tek seferlik karakterde sheet atlama, yaşlandırma/gençleştirme, speed ramp, whip pan, 180° kuralı), *AI VFX to Real Footage* (min 4 sn v2v, Genjutsu Lite 2 cr/sn vs Full 7 cr/sn, zaman damgalı Alchemist prompt), *AI Animated Short* (çapa obje ile stil geçişi), *Evaluate AI Demos* (kamera stabilitesi + coğrafya + teslimat denetimi), *Seedance 4K Realism*, *AI Fight Scenes* (tek değişken teşhisi, pozitif kısıtlar, metre ölçüsü), *AI Creation: First Steps*.
- **UGC, Marka & Reklam (7 Kurs):** *3-Step Realistic AI Ad* (ürün + karakter + lokasyon → connected shotlist + Layout Map Trick), *AI Ad Agency with Claude + MCP*, *Build a Brand's Visuals* (marka → ürün → try-on → ambalaj/unboxing), *Cinematic Ad End-to-End* (Subject/Setting/Light/Camera/Constraints + final Pack Shot), *Cinematic Car Commercial* (clean plate, referansla devamlılık onarımı, finali sondan başa bloklama), *Mix AI with Real Footage*, *Faceless Channel* (~50 cr/Short formülü).
- **Otomasyon & MCP (2 Kurs):** *Automate Faceless Niche Channel* (tek niş şeridi, canlı araştırma, çok dilli yerelleştirme, 20 Shorts türetme), *3D Games with MCP*.
- **Higgsfield MCP Notu:** Resmi uç `https://mcp.higgsfield.ai/mcp` (tarayıcı OAuth, API anahtarı gerekmez) — istenirse Antigravity MCP yapılandırmasına doğrudan eklenebilir; kredi harcayan her çağrıdan önce mutlaka tahmini maliyet onayı alınır.
