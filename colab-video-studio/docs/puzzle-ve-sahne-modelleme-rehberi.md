# Puzzle ve Sahne Modelleme Rehberi (Blender 5.3 + FLUX 3 + Video)

Bu belge, **Colab Video Studio** için geliştirilen tüm **fiziksel yapboz ölçülerini, gerçek fotoğraftan kalibre edilmiş V3 3D karton/Eska mukavva modelleme standartlarını, genel sahne/ışık/kamera/PBR kurallarını, `.blend` şablon sözleşmesini ve AI görüntü/video köprüsünü** tek kaynakta toplar.

Yeniden kullanılabilir Blender Python üretim betikleri [tools/blender_modeling/](../tools/blender_modeling/) klasöründedir.

---

## 1. Doğrulanmış Fiziksel Ölçüler ve Parça Izgaraları

> **Kritik Kural — Baskı Alanı ≠ Bitmiş Ürün:** Baskı dosyaları taşma payı (bleed) içerdiği için piksel boyutunu 300'e bölüp fiziksel ölçü yazmak **yanlıştır** (252 parçada ~1 inç hata yaratır). 3D sahnelerde daima aşağıdaki doğrulanmış **bitmiş ürün** ölçüleri kullanılır (kaynak: `tools/blender_modeling/olculer.py`).

### 1.1 Printify Blueprint 1149 — Standart Karton Yapboz (Yetişkin & Kişiye Özel)
Varsayılan yön **dikeydir**; yatay tasarımlarda genişlik ve yükseklik yer değiştirir. Fiziksel kalınlık kesinlikle **`2.0 mm` (`0.0020 m`)** olarak modellenir.

| Parça | Dikey Bitmiş (inç) | Dikey Bitmiş (cm) | Yatay Bitmiş (cm) | Parça Izgarası (Dikey / Yatay) | Baskı Dosyası @300 DPI (Dikey) |
|---|---|---|---|---|---|
| **110** | `8.0 × 10.0 in` | `20.3 × 25.4 cm` | `25.4 × 20.3 cm` | `10 × 11` / `11 × 10` | `2550 × 3150 px` |
| **252** | `10.6 × 13.5 in` | `26.9 × 34.3 cm` | `34.3 × 26.9 cm` | `14 × 18` / `18 × 14` | `3450 × 4395 px` |
| **520** | `16.0 × 20.0 in` | `40.6 × 50.8 cm` | `50.8 × 40.6 cm` | `20 × 26` / `26 × 20` | `5100 × 6300 px` |
| **1014** | `19.0 × 28.5 in` | `48.3 × 72.4 cm` | `72.4 × 48.3 cm` | `26 × 39` / `39 × 26` | `5768 × 8700 px` |

- **Gerçek Hayat Ölçek Çapaları (AI Sahne Doğrulaması İçin):**
  - `110 pc` (`25.4 × 20.3 cm`) ≈ kompakt A4 kağıdı boyutu
  - `252 pc` (`34.3 × 26.9 cm`) ≈ 14 inç dizüstü bilgisayar ayak izi
  - `520 pc` (`50.8 × 40.6 cm`) ≈ yetişkin omuz genişliği (asla dev duvar posteri değil!)
  - Tek parça ortalama boyutu (`252 pc`): `~1.95 × 1.95 cm` (madeni para / parmak ucu genişliği)

### 1.2 Printify Blueprint 1155 — 30 Parça Çocuk Yapbozu
- **Tek beden ve daima YATAY:** `14.0 × 11.0 in` (`35.6 × 28.0 cm`), **`6 × 5`** büyük parça, kalınlık `2.0 mm`, yuvarlak dış köşe yarıçapı `r = min(W, H) × 0.045` (`~1.26 cm`).
- Baskı dosyası @300 DPI: `4500 × 3600 px`.

### 1.3 Printify Blueprint 532 — Teneke Kutulu Yapboz (Ayrı Gövde — 1149 ile Karıştırma!)
Daima **yataydır**; aynı parça sayısı BP 1149'dan farklı bitmiş ölçü verir:

| Parça | Bitmiş (inç) | Bitmiş (cm) |
|---|---|---|
| **30 / 110** | `10.0 × 8.0 in` | `25.4 × 20.3 cm` |
| **252** | `14.0 × 11.0 in` | `35.6 × 27.9 cm` |
| **500** | `21.0 × 15.5 in` | `53.3 × 39.4 cm` |
| **1000** | `30.0 × 20.0 in` | `76.2 × 50.8 cm` |
| **2000** | `40.0 × 28.0 in` | `101.6 × 71.1 cm` (`12075 × 8520 px`) |

### 1.4 PrintKK Ahşap Yapboz (Gelecek Hat)
- `300 / 500 / 1000` parça, Made-in-USA; lazer kesim yanık ahşap kenar + özel figürlü (whimsy) parçalar + ahşap/keten keseli kutu.

### 1.5 Gerçek Printify BP 1149 Kutu ve Kapak Etiketi Ölçüleri
- **Fiziksel Kutu Boyutu:** Kompakt iki parçalı sert mat-beyaz dikdörtgen kutu (**A5 ciltli kitap boyutunda — asla kare veya büyük masa oyunu kutusu değil!**):
  - **Yatay:** `19.5 × 13.6 × 4.0 cm` (`0.195 × 0.136 × 0.040 m`, en-boy `1.43:1`)
  - **Dikey:** `13.6 × 19.5 × 4.0 cm` (`0.136 × 0.195 × 0.040 m`)
  - **Alt Tepsi & Kapak:** Alt tepsi `0.988×` ölçek, yükseklik `0.54 × BOX_H`, bevel `1.4 mm`; Kapak `1.00×` ölçek, yükseklik `0.54 × BOX_H`, bevel `1.8 mm`.
  - **Açık Kutu Duvarları:** Duvar kalınlığı `3.6 mm`; **dış duvarlar mat beyaz** `sRGB (0.965, 0.960, 0.948)` (`Roughness 0.56`), **iç duvar ve taban sıcak kraft karton** `sRGB (0.64, 0.52, 0.39)` (`Roughness 0.86`).
- **Kapak Etiketi (Printify `m8` oranı):**
  - Kapak üstünde ortalanmış yuvarlak köşeli mat siyah etiket: **genişliğin `%50`'si × derinliğin `%54`'ü** (etrafında cömert temiz mat-beyaz çerçeve payı kalır).
  - Görsel çözünürlüğü: `1330 × 1000 px` RGBA (`radius=32`, zemin `#141416`, üst `%80` keskin fotoğraf penceresi, alt şeritte AI'ın bozamayacağı tek satır kalın beyaz metin: `"252 Piece Puzzle"`).
  - Blender'da `KUTU_ETIKET` slotu olarak kapak yüzeyinin `+0.35 mm` üstüne oturur (`Roughness 0.42`, `Specular 0.25`, `extension='CLIP'`).

---

## 2. V3 3D Puzzle Modelleme Motoru (Gerçek Fotoğraftan Kalibre Edilmiş)

Eski düz 44-vertex kutular ("çıkartma/mouse-pad" görünümü) ve V1'deki aşırı şişkin 1.75 mm "yorgan yastığı" görünümü tamamen terk edilmiştir. Güncel **V3 standardı** doğrudan gerçek Printify müşteri fotoğrafından kalibre edilmiştir (`make_pillow_v2_organic.py`, `test_greyboard_v3.py`, `render_v3_macro_fix.py`).

### 2.1 Organik Şerit-Kesim (Organic Ribbon-Cut) Bezier Bıçak Geometrisi
Gerçek çelik-bıçak (steel-rule die) karton yapbozlar cetvelle çizilmiş robotik karelere sahip değildir:
- **Dalgalanan Izgara Köşeleri:** İç köşelerde makro şerit dalgası `0.042 × dx × sin(...)` + yerel köşe kayması `±0.068 × dx`.
- **4-Segmentli C1 Sürekli Kübik Bezier Kulakçık (`make_organic_edge_points`):**
  - Ofsetli kulakçık merkezi: `t_mid ∈ [0.455, 0.545]`
  - Asimetrik eğimli lob başı: `lean ∈ [-0.058, 0.058]`, `crown_slope ∈ [-0.08, 0.08]`
  - Sağlam karton boyun (asla ince kırılgan değil): `neck_half ∈ [0.092, 0.115]`, `neck_y ∈ [0.048, 0.072]`
  - Dolgun yuvarlak lob: `head_half ∈ [0.155, 0.190]`
  - Çakışmasız güvenli derinlik: `depth ∈ [0.205, 0.240]` (`≤ 0.255 × L` → sıfır kendi kendini kesme)
  - Hafif kavisli omuzlar: `sh_dip_l, sh_dip_r ∈ [-0.032, 0.024]`
  - `B`, `C`, `D` düğümlerinde kesin doğrusal (collinear) C1 teğetler → sıfır bükülme/düğüm.
- **Parça Sayısı Kilidi:** 1 px merkez çizgisinden 4-komşulu bağlı bileşen analizi ile `assert n_pieces == cols * rows` garantisi (`110`, `252`, `520` için kesin sayı).

### 2.2 16-bit SDF Çelik-Bıçak Yastık Normal + AO + Pürüzlülük Haritaları
Bütün kurulu pano (`board`) yüzeyinde yüzlerce parçayı milimetrik taklit eden harita seti (`ensure_v3_maps`):
- **Harita Çözünürlükleri:** `110 pc` → `2400×1920`, `252 pc` → `2600×2042`, `520 pc` → `3200×2560`.
- **Fiziksel Yükseklik Profili `H(d_mm)` (Exact 2D EDT ile kesik çizgisine uzaklık `d_mm`):**
  - Kılcal kesim yarığı (`d < 0.13 mm`): `h_slit = -0.15 × (1 - d / 0.13)²`
  - **Sıkı presli çelik-bıçak dudağı:** `R_shoulder = 0.96 mm`, `A_shoulder = 0.255 mm`, üs `p = 2.65` → `h_shoulder = A × (1 - (1 - u_sh)^2.65)`. Parçanın orta `~%80`'i düz ve pürüzsüz kalır; yalnızca dış `~0.96 mm` yumuşakça yarığa yuvarlanır ve karanlık alanlarda ince gümüşi kenar parıltısı yakalar!
  - Mikro karton kubbesi: `0.028 mm` (`R = 5.5 mm`).
  - Anti-alias yumuşatma: `sigma = max(0.70, 0.11 × px_per_mm)`.
- **Parça Başı Mikro Eğim (Micro-Tilt) ve Kağıt Dokusu:**
  - 3×3 izotropik Scharr gradyanı + her parça için bağımsız eğim `N(0, 0.0110)` clamped `±0.022 rad` (`±0.62°` std, `±1.25°` max) → yan yana duran parçalar pencere ışığını ayrı açılarda kırar!
  - İki ölçekli kuşe kağıt mikro-tanesi (`sigma 0.75` ve `2.40`) eklenir → **16-bit `Non-Color` Tangent-Space Normal Map** (Principled BSDF'de hem `Normal` hem `Coat Normal` girişine bağlanır!).
- **Kılcal Yarık AO Haritası:** Yalnızca `d < 0.28 mm` içinde `0.40 + 0.60 × (1 - (1 - u)^2.4)` → koyu siyah kalın şerit yok, temiz gerçekçi kesik gölgesi.
- **Yüzey Kaplaması (Principled BSDF):**
  - **Stüdyo V3 Yarı-Parlak Fotoğraf Baskısı (`mat_v2_real_cardboard`):** Parça başı `Roughness ~0.305 ± 0.022` (`0.26–0.36`, mikro yarık içinde `0.78`), `Specular IOR Level 0.45`, `Coat Weight 0.26`, `Coat Roughness 0.24`.
  - **Tepeden Flat-Lay Anti-Glare Yüzey (`mat_puzzle_board_top`):** Tavan/tepe yansımasını önlemek için `Roughness 0.54`, `Specular IOR Level 0.22`, `Coat Weight 0.05`, `Coat Roughness 0.44`.

### 2.3 V3 Gerçekçi Eska Gri-Mavi Karton 2.0 mm Sandviç Kenar ve Arka Yüz
Gerçek Printify yapboz kenarları krem/bej değil, **serin mavi-gri geri dönüştürülmüş Eska mukavva** + üstte saç teli inceliğinde **beyaz kuşe kağıt taşıyıcı şerit** + en üstte aşağı kıvrılan baskı dudağından oluşur (`test_greyboard_v3.py`):

- **6 Dikey Halka Profili (`z = 0.00..2.00 mm`):**
  1. `z = 0.00` (inset `0.04 mm`): Masaya sıfır oturan kesilmiş alt kenar
  2. `z = 0.28 T` ve `0.62 T` (`famp = 0.05 mm` lif düzensizliği): Kaba lifli Eska mukavva çekirdeği (`mat_side`, `smooth=False`)
  3. `z = 0.86 T` (`1.72 mm`, `v = 1.0`): **Beyaz kuşe kağıt tabaka hattı** (`UV.y ∈ [0.84, 0.90]` arası `sRGB (0.94, 0.94, 0.92)` karışımı!)
  4. `z = 0.95 T` (inset `0.16 mm`) ve `z = 1.00 T` (inset `0.34 mm`, kesin düzlemsel `z=T`): Aşağı yuvarlanan baskı dudağı (`mat_top`, `smooth=True` yan şerit; düz üst yüz kesinlikle `smooth=False` → sıfır Gouraud çizgisi!)
- **Dış Çevrede Gerçek 3D Parça Çentikleri (`make_greyboard_notched_board`):**
  - Dış kenardaki her parça birleşim noktasında üstteki organik kesim haritasıyla birebir hizalı 3D V-çentik (`notch_half = 0.30 mm`, `notch_depth = 0.34 mm`), parça başı `±0.11 mm` içeri-dışarı ve `±0.04 mm` yükseklik sapması.
- **Eska Gri-Mavi Mukavva Shader'ı (`mat_real_greyboard_core` — 3D Object Metre Uzayı, Sıfır Uzama):**
  - `Noise(Scale=3200, Detail=15, Rough=0.86)` ince izotropik selüloz lifleri + `Noise(Scale=780, Detail=10)` orta beneklenme + `Voronoi(Scale=2600)` koyu geri-dönüşüm mürekkep/pul benekleri.
  - **Yan Duvar Albedo (sRGB):** `(0.50, 0.52, 0.54)` ↔ `(0.63, 0.65, 0.66)`, açık lif `(0.76, 0.78, 0.79)`, koyu benek `(0.30, 0.32, 0.34)`, `Roughness 0.95`, `Specular 0.06`, `Bump Strength 0.85 (Dist 0.50 mm)`, `AO (4 sample, Dist 1.8 mm)`.
  - **Düz Arka Yüz Albedo (sRGB):** Tepe ışığını daha çok aldığı için daha derin serin arduvaz-gri `(0.40, 0.43, 0.46)` ↔ `(0.53, 0.56, 0.58)`, `Roughness 0.86`, `Specular 0.14`, `Bump Strength 0.42 (Dist 0.28 mm)`.

### 2.4 Paylaşımlı-Eğri (Zero-Gap) 3D Makro ve Serbest Parçalar
- **Tekil 3D Parça (`make_organic_loose_piece_3d`):** `mg.tessellate_polygon` ile doğru içbükey üçgenleme (EAR_CLIP konkav girintide ters yüzey üretir → kullanma!), 3 malzeme slotu (`0: Baskı`, `1: Beyaz-şeritli gri yan duvar`, `2: Düz gri arka yüz`), üst kenar bevel `0.30 mm` (`segments=3, profile=0.62`, `material_index=0`, üst yüz `smooth=False`).
- **4×3 Masaüstü Makro Standardı (`render_v3_macro_fix.py`):**
  - Komşu parçalar **aynı Bezier eğrisini paylaşır**; her parça içe `0.11 mm` çekilir → **`0.22 mm` jilet gibi gerçekçi kenetlenme yarığı** + `0.40 mm` 4-segment üst yuvarlama (`profile=0.60`).
  - Oturan 11 parçada `±0.55°` mikro eğim.
  - Kaldırılan eşleşen parça `(r=1, c=2)`: belirleyici alternatif kulakçık düzeni (Üst/Alt dışa, Sol/Sağ içe), **`+10.5 mm` (`z=0.011 m`)** kendi boş yuvasının tam üstünde temiz gün ışığıyla (çift-katman çakışma yanılsaması sıfır!).
  - Ters dönmüş Eska gri-karton parça sağda **`22 mm` temiz boşlukla** konumlandırılır (köşe yapışması sıfır!).
- **Saf-Mesh Çocuk/Hızlı 3D Üretici (`puzzle3d.py`):** IRCSS Geometry Nodes eklentisi Blender 5.3'te kırıldığı için saf `bmesh` prizma (`kerf=0.14 mm`, `thickness=2.0 mm`, `recalc_face_normals`).

---

## 3. Genel Sahne Modelleme Standartları (Blender 5.3 + Cycles)

### 3.1 Eski Sahnelerden Çıkan 6 Yasaklı Hata (ASLA Yapma)
1. **Düz 44-vertex levha `URUN`:** Kesim çizgisi/pahı/kalınlık dokusu olmayan düz kutu çıkartma gibi durur.
2. **Kadraj dışı oda öğesini promptta istemek:** Kamerada görünmeyen pencere/koltuk/halı prompta yazılırsa AI kamerayı 2–3 m geri çeker ve kilitli ürün havada uçar. **Kural:** Promptta anılan her büyük mimari öğenin 3D karşılığı kadrajda yer almalıdır (masanın arka kenarı, yuvarlak sehpa ayağı, duvar, yastık).
3. **Tek sert beyaz `SUN` ışığı + `DOF = False`:** Akşam sahnesini öğle güneşine çevirir, makro çekimde derinlik kaybolur.
4. **Düz gri kil malzeme & küp/küre insan mankenleri:** AI çoklu-modal okuyucusu gri kili kopyalar (gri manken kafa, gri kupa/defter). Çevre propları daima **gerçekçi sıcak temel renkli PBR** olmalıdır; insan elleri/vücudu 3D gri manken olarak **asla modellenmez** (temiz masa boşluğu / "hands runway" bırakılır veya `boxes` ile AI'a yönlendirilir).
5. **Temas gölgesi (`Shadow Catcher`) eksikliği:** Geri oturtma yalnızca maskeyi yapıştırırsa ürün havada süzülür.
6. **`ShaderNodeTexWave` yasak!** Ahşapta çizgili oluklu mukavva, ketende kadife şerit izi bırakır. Ahşap ve kumaşta yalnızca uzatılmış 3D `ShaderNodeTexNoise` kullan.

### 3.2 Standart Render, Renk Yönetimi ve Dünya Ayarı
- **Birimler:** `METRIC`, `scale_length = 1.0` (tüm sahneler gerçek metre cinsinden!).
- **Motor:** `CYCLES`, `max_bounces = 8` (`diffuse 4`, `glossy 4`, `transmission 6`), `use_denoising = True`, `OPENIMAGEDENOISE` GPU hızlandırmalı.
- **Renk Yönetimi:** `view_transform = "AgX"`, `look = "AgX - Medium High Contrast"` (stüdyo referanslarında `"AgX - Base Contrast"`), `exposure = 0.0`. Tüm sRGB sabitleri shader'a girmeden önce `lin4()` ile lineer uzaya çevrilir.
- **Hafif Prosedürel Dünya (`setup_world`):** Her `.blend` içine 1.6 MB HDRI gömmek yerine dikey gradyanlı prosedürel sıcak stüdyo kubbesi (`strength 0.12`, `0 KB` boyut!) → `studio_render.tgz` paketi 14 sahnede bile sadece ~9 MB kalır!

### 3.3 Tek-Yönlü Sol Pencere Işık Rigi (FLUX ile %100 Gölge Uyumu)
Tüm sahnelerde ışık yönü tutarlı tutulur (`add_left_daylight_rig`):
- **Ana Işık (`PencereKey`):** Sol pencere yönü `(-1.15s, -0.18s, +0.92s)`, `AREA RECTANGLE (0.80s × 1.10s)`, `spread = 95°`, `energy = 28` (ölçeğe göre `s²`), sıcak gün ışığı `(1.0, 0.96, 0.90)` (~5000K).
- **Dolgu (`DolguSag`):** Sağ dolgu `(+1.15s, -0.25s, +0.85s)`, `AREA RECTANGLE (1.10s × 1.00s)`, `spread = 120°`, `energy = 9`, hafif serin gökyüzü dolgu `(0.95, 0.97, 1.0)`.
- **Stüdyo V3 Raking Işık (Kesim Oluklarını Okutmak İçin):** Alçak açılı `(-0.68s, +0.28s, +0.42s)`, `energy = 34 s²` + tepe `SkyFill (+0.35s, -0.25s, +0.95s)`, `energy = 22 s²`.

### 3.4 Heirloom Atelier PBR Malzeme Paleti (Hazır Tarifler)

| Malzeme | Temel Renk (sRGB) | Pürüzlülük & Katman | Doku Yöntemi (`build_brand_14_scenes.py`) |
|---|---|---|---|
| **Koyu Ceviz (`DarkWalnut`)** | `(0.25, 0.16, 0.105)` ↔ `(0.14, 0.085, 0.055)` | `Rough 0.35–0.50`, `Coat 0.10 (0.34)` | `Mapping (0.45, 3.8, 1.0)` → `Noise (4.2, Det 8, Dist 0.85)`, `Bump 0.025` (Wave YOK!) |
| **Bal Meşe / Huş (`WarmOak`)** | `(0.68, 0.54, 0.39)` ↔ `(0.54, 0.40, 0.26)` | `Rough 0.48–0.62`, `Spec 0.25` | `Mapping (2.5, 18.0, 2.5)` → `Noise (4.2, Det 8, Dist 0.65)`, `Bump 0.04` |
| **Gözenekli Traverten** | `(0.83, 0.79, 0.72)` ↔ `(0.74, 0.69, 0.61)` | `Rough 0.56`, `Spec 0.36` | `Noise (3.8, Dist 1.6)` + `Voronoi (42.0)` mikro gözenek `Bump 0.038` |
| **Carrara Mermeri** | `(0.91, 0.90, 0.88)` + damar `(0.72, 0.71, 0.70)` | `Rough 0.28`, `Coat 0.20 (0.18)` | `Rot 28°` → `Noise (2.6, Det 9, Dist 2.8)` → 3-duraklı `ColorRamp (0.44 / 0.51 / 0.59)` |
| **Pürüzsüz Keten (`SmoothLinen`)** | `(0.84, 0.80, 0.74)` | `Rough 0.92`, `Sheen 0.45 (0.65)` | `Noise (180.0, Det 8, Rough 0.72)`, `Bump 0.045` (Wave YOK!) |
| **Sıcak Kireç Sıva** | `(0.88, 0.85, 0.80)` | `Rough 0.88` | `Noise (4.5, Det 6)`, `Bump 0.035` |
| **Konyak Deri** | `(0.48, 0.25, 0.12)` ↔ `(0.35, 0.16, 0.075)` | `Rough 0.40`, `Coat 0.16 (0.28)` | `Noise (18.0, Det 8)`, `Bump 0.04` |
| **Kireçtaşı Sweep (`#EFECE6`)** | `(0.89, 0.87, 0.83)` | `Rough 0.88`, `Spec 0.25` | `Noise (140.0, Det 6)` %5 mikro karışım |
| **Benekli Seramik** | `(0.86, 0.82, 0.76)` + benek `(0.48, 0.42, 0.36)` | `Rough 0.38`, `Coat 0.28 (0.24)` | `Voronoi (115.0)` → `ColorRamp (0.0 → 0.16)` |
| **Yumuşak Yastık/Koltuk** | `add_plush_cushion` | `SubSurf level 2` + `smooth=True` | Küp 2 kesim subdivide + merkezde `puff=0.22` şişirme (asla keskin köşeli düşük-poligon küp değil!) |

### 3.5 Kamera, Lens, DOF ve Video Hareket Ön-Ayarları
- **Sensör:** `36 mm` full-frame, `clip_start = 0.005 m` (makro kesilmeyi önler!), `clip_end = 50.0 m`.
- **Çekim Türüne Göre Optik Standartlar:**
  - **Kapak Hero (4:3 mobil-güvenli):** `50–65 mm`, `35–55°` yüksek üç-çeyrek, `f/5.6`, ürün + kutu kadrajın `%65`'i.
  - **Editoryal Yaşam Tarzı:** `50 mm`, `32°`, `f/2.8` (arka planda gerçek flu oda bokeh'i).
  - **Çerçeve / Duvar Ölçek:** `50 mm`, göz hizası yatay düz, `f/4.0`.
  - **2.0 mm Kalite Makrosu:** `78–115 mm`, `18–35°` alçak açı; karton kesit kanıtında `f/9–f/11` (baştan sona jilet netlik) veya sığ bokeh vurgusunda `f/2.8`.
  - **Tepeden Flat-Lay:** `90°` tam dik, `50 mm` `f/5.6` veya `ORTHO` (`ortho_scale = max(W, H) × 1.06`, kenar perspektifi sıfır).
- **Deterministik Video Kamera Ön-Ayarları (`src/studio/remote/blender_setup.py`):**
  Sabit bir `.blend` sahnesine 4 geçişte (`beauty`, `depth`, `mask`, `shadow`) birebir senkronize hareket uygular:
  - `dolly_in`: hedefe `%20` ease-in-out yaklaşma + `%5` alçak kahraman açısı
  - `table_orbit`: hedef etrafında `-9° → +9°` (`18°`) yumuşak yatay yörünge
  - `hero_reveal`: `%78` yakından tam kadraja geriye açılış
  - `macro_sweep`: `%14` yakınlaştırma + soldan sağa yatay süzülme

---

## 4. Colab Video Studio `.blend` Sözleşmesi ve İki Üretim Hattı

### 4.1 Zorunlu `.blend` Adlandırma Sözleşmesi (`blender_setup.py`)
Colab Video Studio render sırasında nesne/slotları **kesin adıyla** arar; ad yoksa hata verip durur:
- **Baskı Slotu:** `URUN_BASKI` (görsel veri bloğu veya bu adlı malzemenin `TEX_IMAGE` düğümü).
- **İkincil Kilitli Görseller:** `KUTU_ETIKET`, `TEL_EKRAN`.
- **Korunan Ürün Koleksiyonu/Nesneleri:** `URUN` (yapboz + çerçeveli sahnede `CERCEVE`), kutulu sahnede `KUTU` / `KUTU_ETIKETI`, telefonlu sahnede `TELEFON`.
- **Varyant Koleksiyonları (Çok Bedenli Şablon):** `V_110`, `V_252`, `V_520`, `V_1014` (`show`/`hide` ile geçiş yapılır).
- **Kamera Adları:** `KAM`, `KAM_01`, `KAM_MAKRO` vb.
- **Paketleme:** Her `.blend` kaydedilirken `bpy.ops.file.pack_all()` çalıştırılır (`compress=True`, `relative_remap=False`), ancak ağır HDRI dosyaları gömülmez.

### 4.2 5 Render Geçişi (`pass`)
1. `beauty`: Sahnenin Cycles + AgX renkli render'ı (ürün + çevre veya `hide: ["URUN"]` ile ürünsüz `b_*` yerleşim karesi).
2. `graybox`: Tek tip mat gri malzeme (`#808080`, `Roughness 0.8`) — LTX-2.5 `ic_layout` kontrol videosu için.
3. `depth`: Normalize ters derinlik (`1/Z`, yakın beyaz = 1, uzak siyah = 0, `view_transform = "Raw"`, siyah dünya) — Wan/MiniMax ControlNet derinlik videosu için.
4. `mask`: `protect` listesindeki nesneler saf beyaz, gerisi saf siyah `Emission` — **DOF otomatik kapatılır**, maske her zaman jilet keskinliğindedir!
5. `shadow`: Cycles **Shadow Catcher** şeffaf RGBA PNG — `protect` nesneleri `visible_camera=False, visible_shadow=True`, çevre `is_shadow_catcher=True` → 2.0 mm kalınlığın masaya düşürdüğü fiziksel temas gölgesini yakalar.

### 4.3 İki Fotoğraf Üretim Hattı: Hangisini Ne Zaman Seçmeli?

| Kriter | **Mod 1: Deterministik Lock + Shadow Catcher + CIELAB Restore V2** | **Mod 2: V3 Hibrit (Blender V3 Stüdyo Ref → FLUX 3 Multi-Ref + `boxes`)** |
|---|---|---|
| **Ne zaman kullan?** | Küçük baskı metni / özel aile fotoğrafı / kutu etiketi **%100 piksel-birebir** korunmalıysa; katalog toplu üretim (`katalog.json`, `custom_photo_puzzle` 14 sahne) | Zengin insan eli / evcil hayvan / açılan kutu / doğal yaşam tarzı vitrinleri (`custom_puzzle_v3_vitrin`, `xmas_village_v3_vitrin`) |
| **Girdiler** | `b_*` (ürünsüz + kilitli ikincil nesnesiz!), `y_*` (ürünlü 2912 px), `m0_*` (maske), `s0_*` (shadow catcher) | Blender V3'te render edilmiş temiz `1456×1456` gerçek Eska-karton referansları (`ref_puzzle_*`, `ref_pair_*`, `ref_rectbox_*`, `ref_macro_*`) + `0–1000` `boxes` |
| **Kritik Kural** | `lock` açıkken promptta **ürünü asla anlatma** (`puzzle/pieces/box` yasak — yoksa ikinci ürün çizer!). `KUTU/TELEFON/CERCEVE` de `b_*`'de gizlenip `s0_*`'de gölgelenir. | Ölçek çifti (`ref_pair_*`) kutu/puzzle oranını kilitler. Geniş sahne cerrahi rötuşunda **asla makro parça referansı verme** (parçaları devasa şişirir — bunun yerine sadece tasarım baskısını ver!). |
| **Son İşlem** | `photo.py`: Shadow Catcher çarpımı → LittleCMS2 CIELAB (L: %100 baskı keskinliği + ortam ışık gradyanı, a/b: %38 ortam rengi) → eşlenmiş kamera sensör greni + 2 px morfolojik dikiş kapatma (`MaxFilter(5).MinFilter(5)`). | Gerekirse `overlays` ile `2912×2912` RGBA şeffaf infografik (Etsy mobil 230 px okunabilirlik kuralı: en küçük altnot `≥ 46 px`, yüksek kontrast). |

---

## 5. Hazır Sahne Katalogları ve Portföy Matrisleri

### 5.1 Custom Photo Puzzle — 14 Master Sahne (`build_brand_14_scenes.py`)
Tümü "Heirloom Atelier x Editorial" görsel DNA'sında, tekrar eden meşe/kupa klişesi olmadan 14 benzersiz `.blend` şablonu:
1. `01_kapak_traverten_hero` — Gözenekli fildişi traverten + 252 pc + Printify kutu + grogren kurdele (4:3 mobil güvenli)
2. `02_mermer_yasanmis_an` — Carrara mermeri + eksik köşeli 252 pc + buzlu latte + pasta tabağı
3. `03_ceviz_aksam_eller` — Koyu ceviz masa (gerçek arka kenar + güneşli oda) + 252 pc + eller için temiz alan
4. `04_kutu_ustunde_capraz` — Carrara mermeri üstünde yapboz köşesine çapraz yaslı Printify kutusu (imza kadraj)
5. `05_fotograftan_yapboza` — Kırışık ekru keten + kilitli akıllı telefon (`TELEFON`) + 252 pc
6. `06_kutu_acilis_dolu` — Traverten + 150+ 3D parçayla ağzına kadar dolu içi boş açık Printify kutusu + kapak + kurdele
7. `07_deri_koltuk_yadigar` — Konyak deri koltuk + yün ekose + koyu ceviz konsol + çerçeveli 252 pc + kutu
8. `08_makro_2mm_kalite` — Carrara mermeri + `f/11` jilet keskinliğinde 2.0–2.2 mm karton kenar + 2 ayrı 3D parça
9. `09_arka_yuz_karton` — Koyu ceviz 90° tepe + 110 pc + 6 yüksek kontrastlı ters dönmüş gri-karton parça + espresso
10. `10_traverten_salon_520` — Yuvarlak traverten sehpa + terakota dokuma halı + keten kanepe + 520 pc
11. `11_cift_paylasim_ceviz` — Geniş koyu ceviz yemek masası + 520 pc + iki kişilik el boşluğu + tam 2 kupa
12. `12_duvar_tablo_520` — Kireç sıva duvar + yumuşak subdivided kanepe + pirinç lambader + gerçek ceviz çerçeveli 520 pc
13. `13_uc_boyut_studyo` — Sıcak kireçtaşı stüdyo (`#EFECE6`) + gerçek 1:1 ölçekte yan yana 110 / 252 / 520 + standart 9 cm kupa
14. `14_hediye_minimal_studyo` — Sıcak kireçtaşı sweep + ortalanmış 252 pc + Printify kutu + kurdele ve boş kart

### 5.2 4+1 Kategori Bazlı Portföy Sahne Matrisi (VillaLush Studio)
Her ürün kategorisi kendi hedef kitlesine uygun sahne ailesiyle çekilir:
- **Set A — 30 Parça Çocuk (BP 1155, Yatay `14×11"` — 10 sahne):** Aydınlık İskandinav oyun masası kapağı, 3–5 yaş çocuk elinde ölçek kanıtı, anne-çocuk elleri, 2 mm yuvarlak köşeli büyük parça makrosu, beyaz kutu + ters parçalar, çocuk odası kayın raf çerçevesi, 90° seek-and-find flat-lay, doğum günü hediye, 30 parça infografik, %75 yarım yapılmış açılış.
- **Set B — Yetişkin İllüstrasyon & Mevsimsel (BP 1149, Dikey `110/252/520/1014` — 10 sahne):** Altın saat sehpa kapağı, mevsime özel atmosfer (kış şömine / sonbahar-botanik pencere), 110/252 masa çerçevesi, 520/1014 koltuk üstü duvar çerçevesi, 85 mm anti-glare kesim makrosu, akşam lambası eller, hediye kutusu, 90° tam sanat flat-lay, yağmurlu pazar pencere önü, 4 beden ölçek karşılaştırması.
- **Set C — Kamu Malı Müze Güzel Sanat (BP 1149 Yatay `520/1014` + BP 532 `2000` — 9 sahne):** Koyu ceviz galeri masası ("No AI · Museum Scan"), müze duvar çerçevesi, deri ciltli kitaplı çalışma masası, fırça dokusu + 3D kesim ortak makrosu, dev yemek masası ölçeği, "0 Low-Contrast Pieces" kanıtı, beyaz/teneke kutu açılışı, figürlü bölgeye el yerleştirme, müze künye kartı.
- **Set D — Kişiye Özel Fotoğraf & İsimli (8 sahne):** Telefon→yapboz dönüşümü, evcil hayvan/aile salonu, isim/tarih bölgesi 85 mm makro, müşterinin kendi fotoğraflı kutusu, 3 adımlı "Nasıl Çalışır" kartı, ortak anı elleri, çerçeveli hatıra, beden + çözünürlük rehberi.
- **Set E — Gelecek Yüksek Marjlı Hatlar:** PrintKK ahşap yapboz (lazer yanık kenar + whimsy parça makrosu), yılbaşı süsü ve fotoğraflı madalyon.

---

## 6. macOS (Apple Silicon) ve Colab Kullanım Notları

1. **Blender GPU Hızlandırma (Mac vs. Colab):**
   - `tools/blender_modeling/` içindeki tüm betikler Cycles aygıtını sırasıyla **`METAL` (Apple Silicon Mac) → `OPTIX` → `CUDA` → `CPU`** olarak otomatik seçer.
   - Mac'te yerel Blender 5.x (Apple Silicon ARM64) ile sahne kurup `.blend` kaydedebilir; ağır render'ları ise Mac'i hiç yormadan doğrudan **Colab Video Studio** üzerinden Colab T4 Cycles+OptiX ile (`~0,10 CU / oturum`) alabilirsin.
2. **Ortam Değişkenleriyle Taşınabilir Yollar:**
   - Betiklerdeki tasarım/çıktı yolları `PUZZLE_ART_DIR`, `PUZZLE_OUT_DIR`, `PUZZLE_SCENE_DIR`, `PUZZLE_TMP_DIR` ortam değişkenleriyle veya CLI parametreleriyle Windows/Mac bağımsız olarak yönlendirilebilir (ayrıntılar: [tools/blender_modeling/README.md](../tools/blender_modeling/README.md)).
3. **Fontlar:**
   - PIL etiket/bindirme betikleri (`make_v3_assets_pil.py`, `make_overlay_3size.py`) hem macOS sistem fontlarını (`/System/Library/Fonts/Supplemental/Georgia*.ttf`, `/System/Library/Fonts/SFNS.ttf`, `HelveticaNeue.ttc`) hem de Windows fontlarını otomatik arar.
