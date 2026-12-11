# Puzzle Studio Playbook — Modelleme, Asset Sheet'ler, Promptlar ve Üretim Mimarisi

Bu belge, `puzzle-studio-director` becerisinin tam teknik başvuru kitabıdır. **Higgsfield Academy**'nin uyarlanmış prodüksiyon disiplini ile **Colab Video Studio (Blender 5.3 V3 + FLUX 3 Klein + LTX-2.5 + Wan 2.2)** mühendisliğini tek standartta birleştirir.

---

## BÖLÜM 1: Film İncili (Film Bible) & Stil Formülü (Style Formula)

Her yeni ürün veya kampanyaya başlamadan önce 3 maddelik bir **Film Bible** yaz:
1. **Tema & Duygu:** Örn. *"Sıcak aile yadigârı yılbaşı gecesi — nostaljik ama modern butik ev"*.
2. **Renk & Malzeme Kuralı:** Örn. *"Koyu yağlı ceviz + krem kireç sıva + yulaf keten + çam yeşili; tek sıcak vurgu rengi: pirinç mum / altın peri ışığı (#D9A441)"*.
3. **Tekrarlayan Görsel Sembol (Anchor Prop):** Örn. *"Tarçın çubuklu benekli seramik kakao kupası + bordo saten kurdele"*.

**Sabit `Style Formula` Öneki (Tüm sahne promptlarına birebir eklenir):**
```text
Shot on medium-format digital camera, 50mm lens, soft golden late-afternoon window light entering from the left casting gentle warm shadows to the right, rich tactile natural materials, warm organic color depth, subtle natural photographic film grain, authentic real-world physical scale, velvety matte-satin physical surfaces.
```

---

## BÖLÜM 2: 6 Kategori İçin Ayrı Asset Sheet Mimarisi ve Hazır Şablonlar

> **Temel İlke:** Her obje türü için **aynı asset sheet yapısı KULLANILMAZ**. Ayrıca çok-panelli sheet'ler doğrulama içindir; FLUX 3 / MiniMax-H3'e ham kolaj değil, `tools/blender_modeling/slice_asset_sheets.py` ile **kırpılmış tekil PNG paneller** verilir (sıfır Grid Bleed!).

### 2.1 Karakterler (`characters`) — Tek-Yüz / Kafasız 3-Panel Master → Kırpılmış Tekiller
- **Kurallar:** Sayfa başına **KESİNLİKLE TEK YÜZ** (tam boy paneli çeneden aşağı **kafasız** bırak, arka panelde zaten yüz yok!) · Düz **orta nötr gri (`#888888`)** gölgesiz 5200K stüdyo fonu (saf beyaz `#FFFFFF` YASAK — açık krem kıyafette kenar eritir!) · **Boş eller (`Empty Hands`)** · Baş/saç tamamen kadraj içinde · Sakin nötr ifade + anti-güzelleştirme kilidi · Yazı/etiket/çerçeve YOK. Tek sahnelik figüran için sheet gerekmez.
- **Kıyafet Varyasyonları:** Temel karakteri sade nötr kıyafetle kilitle; mevsimsel kazak/gömlekleri `_library` `variations` olarak temel sheet'ten türet.
- **Zorunlu Stres Testi:** Kilitlenmeden önce (1) `Qwen-Image 2.1 AnyAngle` ile 45°/90° yan dönüş, (2) farklı ışık yönü ve (3) farklı kıyafet testi yapılır.

**Hazır 3-Panel Tek-Yüz Karakter Sheet Şablonu (`FLUX 3 Klein Base` / `Qwen-Image 2.1 Full`, 16:9):**
```text
Horizontal 16:9 character reference sheet split into three equal vertical panels side by side on a seamless solid medium-neutral gray (#888888) studio backdrop with razor-thin clean dark dividers, soft even shadowless 5200K studio lighting, deep sharp f/11 focus, completely clean with zero text, zero labels, and zero borders. Single face configuration preserving the exact bone structure, jawline, nose, warm hazel eyes, natural skin pores, wavy chestnut hair, and age of <ref_image_0> with authentic unretouched realism.
LEFT PANEL: Full-body standing shot framed from the chin down to the shoes (headless view with head outside top edge), relaxed natural posture, both empty hands resting calmly at her sides, wearing a simple matte neutral oatmeal crew-neck top, fitted medium-blue jeans, and clean neutral sneakers.
CENTER PANEL: Tight frontal head-and-shoulders close-up portrait centered on the face, entire head and all hair fully inside frame, looking directly into the camera with a calm, gentle, natural closed-mouth expression.
RIGHT PANEL: Full-body straight back view from head to toe matching exact height, hair length, and outfit proportions, both empty hands relaxed at her sides.
```
→ *Üretim sonrası `slice_asset_sheets.py --mode 3panel_single_face` ile `full_body.png`, `face_closeup.png`, `back.png` olarak bölünüp `_library/characters/<id>/` altına kaydedilir (`face_closeup` varsayılan yapılır).*

### 2.2 Ürünler (`products` — Yapboz & Kutu) — 6 Katmanlı Blender V3 + Piksel Kilit Paketi
Saf 2D görsel üreticileri 252/520 parça baskıyı ve `2.0 mm` Eska karton derinliğini düzleştirir (yapbozda AI sheet YASAK!). Yapboz ürünleri daima **Blender 5.3 V3** ile 6 katmanda hazırlanır:
1. **`scale_pair` ★ (1:1 Metrik Ölçek Çifti — Varsayılan):** Aynı Blender sahnesinde gerçek oranla yan yana `Puzzle + Kutu` — kutu içeren **tüm sahnelerin** ana `layout` / referansıdır!
2. **`hero_view`:** Blender V3 organik kesimli + `2.0 mm` Eska çentikli pano (`#8E8E8E` / `#EFECE6` nötr stüdyo, 15° açı; her beden ayrı: `110 / 252 / 520`).
3. **`artwork`:** Ham 300 DPI düz baskı master'ı (geniş sahne cerrahi rötuşu + Blender `URUN_BASKI`).
4. **`box` & `box_open`:** İzole kapalı dikdörtgen kutu (`19.5×13.6×4.0 cm` yatay / `13.6×19.5×4.0 cm` dikey, `%50×%54` siyah etiket) + kraft içli açık kutu.
5. **`protect_mask`:** Blender `mask` geçişinden (`DOF=False`) elde edilen saf beyaz/siyah koruma maskesi (`compositing.py` Mode A Piksel Kilidi & Mode B Işık Aktarımı için).
6. **`macro_only` + `blender_scene` (`.blend`):**
   - `macro_only`: Sıfır-boşluklu 4×3 Eska gri-karton 2 mm kesit — **YALNIZCA makro sahnesinde kullanılır, geniş sahnede YASAK!**
   - `blender_scene`: `URUN` koleksiyonlu 3D `.blend` rig — **Kategori B video kilidi** ve **makro `lock + restore`** için zorunlu!

### 2.3 Mekân / Ortamlar (`environments`) — 5 Parçalı "Boş Set" (`Empty Plate`) + `Schematic Map`
- **Altın Kural:** Mekân referanslarında **0 insan, 0 eski yapboz, 0 kutu**! Masa yüzeyi tamamen açık ve temiz olmalıdır.
- **Tek Orijinden Türetme:** Önce **`wide_establishing`** (3/4 geniş boş oda) kilitlenir; ardından aynı odadan **`Qwen-Image 2.1 (AnyAngle / 360° Outpaint)`** ile diğer 3 açı sıfır sapmayla türetilir:
  1. `wide_establishing` ★ (3/4 derinlikli geniş boş oda)
  2. `table_surface` (45° boş masa yüzeyi — ürünün oturacağı ana zemin)
  3. `topdown_surface` (90° tam tepeden boş masa — flat-lay ve 3-boyut kıyas için)
  4. `reverse_wall` (karşı duvar/konsol açısı — çerçeveli ölçek sahneleri için)
  5. `schematic_map` (kuşbakışı yerleşim haritası + metre çapaları + pencere ışık yönü oku — 180° kuralı kilidi!)

### 2.4 Proplar (`props`) — İzole Knolling Kit veya 2×2 3D Ortografik Sheet
- **Kurallar:** Erken aşamada aşırı çizik/kir/küçük yazı basma (videoda leke çamuruna döner); düz 2D değil, hafif doğal temas gölgeli 3D hacim + `f/11` netlik kullan (sıfır bokeh!).
- **Mevsimsel Dekor Seti (`knolling_kit`):** Kupa, pirinç şamdan, bordo saten kurdele, pirinç makas, çam dalı **düz nötr `#B8B8B8` zeminde, birbirine değmeden, gerçek bağıl ölçeklerinde** tek temiz kitte toplanır (eski yapboz/masa arka planı YOK).
- **3D Hacimli Tekil Önemli Prop (`ortho_sheet` — 2×2 Grid → Kırp + gerekirse `BiRefNet`):**
```text
Clean 2x2 four-panel orthographic studio reference sheet of one single [object], arranged evenly on a seamless medium-neutral gray (#888888) studio background with thin clean dividers, even soft diffused 5200K product lighting, realistic three-dimensional volume and soft natural contact shadow directly beneath each view, deep sharp f/11 focus, crisp clean unblemished finish with zero text, zero labels, and zero background props. Top-left: straight front view. Top-right: strict 90-degree side profile view. Bottom-left: straight rear view. Bottom-right: three-quarter elevated perspective view. Identical real-world scale and proportions across all four panels.
```

### 2.5 LTX-2.5 `IC-LoRA-Ingredients` Siyah Zeminli Video Sheet Kuralı
- **Arka Plan & Format:** Kütüphanedeki kırpılmış tekil PNG'lerden (`slice_asset_sheets.py --build-ingredients ... --out sheet.png` veya `Scene Builder direct_ref`) **saf siyah (`#000000`), yazısız, çerçevesiz** tek bir 16:9 sayfa üretilir (`≥ 121 kare`, `ic_lora: "ic_ingredients"`, asla Kare 0'a bağlanmaz).
- **İki Bölümlü Prompt:** `Reference sheet: [panellerdeki karakter, ürün, prop ve mekân özeti] / Generated video: [hareket, kamera ve doğal ses]`.

### 2.6 Işık (`lighting`), Görsel Stil (`visual_styles`) ve Kamera (`camera`)
- **`camera`:** Görsel referans slotu **harcama!** Lens, açı, DOF ve hareketi `identity_anchor` metni + Blender `camera_preset` (`dolly_in`, `table_orbit`, `hero_reveal`, `macro_sweep`) ile sür.
- **`lighting` & `visual_styles`:** Öncelikle `identity_anchor` + HEX `palette` metni kullan (0 görsel slotu, 0 nesne sızıntısı). Görsel şartsa yalnızca **içinde eski ürün veya insan bulunmayan** boş mimari ışık karesi kullan.

---

## BÖLÜM 3: Fiziksel Yapboz & Kutu Ölçüleri (Baskı Alanı ≠ Bitmiş Ürün)

- **Printify BP 1149 (Dikey varsayılan; yatayda X/Y yer değiştirir · Kalınlık kesin `2.0 mm`):**
  - `110 pc`: `8.0 × 10.0 in` (`20.3 × 25.4 cm`, `10×11`, baskı `2550×3150`) ≈ kompakt A4
  - `252 pc`: `10.6 × 13.5 in` (`26.9 × 34.3 cm`, `14×18`, baskı `3450×4395`) ≈ 14" dizüstü (~1.95 cm parça)
  - `520 pc`: `16.0 × 20.0 in` (`40.6 × 50.8 cm`, `20×26`, baskı `5100×6300`) ≈ yetişkin omuz genişliği
  - `1014 pc`: `19.0 × 28.5 in` (`48.3 × 72.4 cm`, `26×39`, baskı `5768×8700`) ≈ geniş yemek masası
- **Printify BP 1155 (30 Parça Çocuk — Daima Yatay):** `14.0 × 11.0 in` (`35.6 × 28.0 cm`, `6×5`, `2.0 mm`, dış köşe `r = min(W,H) × 0.045`, baskı `4500×3600`).
- **Printify BP 532 (Teneke Kutu — Ayrı Gövde, Daima Yatay):** `30/110: 10×8"` · `252: 14×11"` · `500: 21×15.5"` · `1000: 30×20"` · `2000: 40×28" (12075×8520)`.
- **Printify BP 1149 Kutu:** Yatay `19.5 × 13.6 × 4.0 cm` / Dikey `13.6 × 19.5 × 4.0 cm` (`1.43:1`, A5 kitap boyutu). Dış mat beyaz `sRGB (0.965, 0.960, 0.948)` (`Rough 0.56`), açık iç duvar sıcak kraft `sRGB (0.64, 0.52, 0.39)` (`Rough 0.86`, `wall 3.6 mm`). Kapak etiketi: genişliğin `%50` × derinliğin `%54`'ü (`1330×1000 px`, `#141416`, `radius=32`, tek satır bold başlık).

---

## BÖLÜM 4: Blender 5.3 V3 Modelleme & Sahne Standartları

- **Organik Şerit-Kesim (`make_pillow_v2_organic.py`):** Dalga `0.042 sin` + köşe sapması `±0.068`, C1 Bezier kulakçık (`t_mid 0.455–0.545`, `lean ±0.058`, `neck_half 0.092–0.115`, `head_half 0.155–0.190`, `depth 0.205–0.240`), `assert n_pieces == cols * rows`.
- **16-bit SDF Normal + AO + Roughness:** Yarık `d < 0.13 mm`, sıkı presli dudak `R_shoulder = 0.96 mm`, `A = 0.255 mm`, `p = 2.65`, kubbe `0.028 mm`, parça başı mikro-eğim `±0.62°` (`±1.25°` max), kılcal AO yalnızca `d < 0.28 mm`. Stüdyo V3: `Rough 0.26–0.36`, `Spec 0.45`, `Coat 0.26 (0.24)`; Flat-lay anti-glare: `Rough 0.54`, `Spec 0.22`, `Coat 0.05`.
- **Eska Mavi-Gri Karton 2.0 mm Sandviç (`test_greyboard_v3.py`):** 6 dikey halka (`0.00..2.00 mm`), dış kenar 3D V-çentikleri (`0.30/0.34 mm`), `UV.y ∈ [0.84, 0.90]` beyaz kuşe kağıt şeridi `sRGB (0.94, 0.94, 0.92)`, 3D Object uzayı `Noise(3200) + Noise(780) + Voronoi(2600)`. Yan duvar `sRGB (0.50–0.63)` `Rough 0.95` `Bump 0.85`; Arka yüz `sRGB (0.40–0.53)` `Rough 0.86` `Bump 0.42`.
- **Paylaşımlı-Eğri 4×3 Makro (`render_v3_macro_fix.py`):** `0.11 mm` inset = `0.22 mm` yarık, `0.40 mm` 4-seg bevel (`profile 0.60`), `mg.tessellate_polygon`, üst yüz `smooth=False`, `+10.5 mm` kalkık eşleşen parça, sağda `22 mm` ayrık ters Eska parça.
- **6 Yasaklı Hata:** 44-vertex düz levha · kadraj dışı odayı prompta yazmak · tek sert `SUN` + `DOF=False` · düz gri kil & manken kafa · Shadow Catcher eksikliği · `ShaderNodeTexWave` (ahşap/ketende YASAK — sadece uzatılmış 3D `Noise`!).
- **Render & Mac GPU:** `METRIC`, `CYCLES`, GPU sırası `("METAL", "OPTIX", "CUDA")`, `AgX`, `lin4()`, 0 KB prosedürel dünya, tek-yön sol pencere `AREA` ışık rigi (`spread 95°`, `4800–5200K`), `bpy.ops.file.pack_all()`.
- **`.blend` Sözleşmesi:** `URUN` koleksiyonu, `URUN_BASKI`, `KUTU_ETIKET`, `TEL_EKRAN`, `V_110..V_1014`, `KAM*`; 5 geçiş: `beauty`, `graybox`, `depth` (`Raw`), `mask` (DOF kapalı), `shadow` (Cycles Shadow Catcher şeffaf RGBA).

---

## BÖLÜM 5: Prompt Derleme & Cerrahi Onarım Kalıpları

### 5.1 Cerrahi Rötuş (Inpaint)
- **Geniş sahnedeki dağınık parçalar:** Sadece ham `artwork` baskısını referans ver (ASLA `macro_only` verme!), `grow: 0.018`, `denoise: 1.0`, `"~1.8–2.0 cm scale, 2mm thin cardboard profile, 1–2mm flush hairline contact shadow, tiny abstract cropped artwork fragments"`.
- **Bozuk zarf/kart yazısı:** `refs: []`, `grow: 0.012–0.015`, `"completely smooth, clean, blank unprinted warm cotton/kraft cardstock matching surrounding grain"`.
- **Makro karesi (`05_kalite_makro`):** Blender V3 bloğunu `lock + restore + shadow` ile kilitle; FLUX yalnız etrafındaki masayı, çam dallarını ve bokehi üretsin!

### 5.2 LTX-2.5 Video Kalıpları (100% Pozitif Kısıt!)
- **Kategori B Blender Dolly-In (`mode: "control"`, `ic_layout` + `two_stage_hd`, `composite` aktif):**
```text
Smooth cinematic slow dolly push-in across a warm dark-walnut dining table inside a sunlit living room, following the exact camera path of the layout video. Soft warm wisps of steam rise gently from the speckled ceramic mug, golden fairy lights twinkle softly behind fresh evergreen sprigs, and afternoon window light glides naturally across the walnut wood surface while the tabletop scene stays sharp, photorealistic, and filmic. Natural soundscape: cozy quiet room ambiance, subtle warm hearth crackle, gentle acoustic guitar.
```
- **Sabit Masaüstü Atmosfer (`mode: "i2v"`, 73 kare / 3 sn):**
```text
Locked-off stationary tripod camera keeping the entire framing completely still from the first frame to the last frame. The completed jigsaw puzzle and the compact matte-white gift box remain completely flat, crisp, and stationary in their exact positions on the dark walnut tabletop. Delicate wisps of warm steam curl gently upward from the speckled ceramic cocoa mug, warm golden candlelight shimmers softly on the brass candlestick, and late-afternoon winter sunbeams subtly breathe across the wood grain. Natural soundscape: cozy distant fireplace crackle, peaceful room ambiance, soft acoustic guitar notes.
```
- **Sakin İnsan & Sabit Hediye Kutusu (`mode: "i2v"`, 73 kare / 3 sn — %100 pozitif kısıt!):**
```text
Locked-off stationary tripod medium portrait inside a warm sunlit holiday living room. The warmly smiling woman in her chunky cream cable-knit sweater keeps both hands resting calmly against her chest, holding the compact matte-white gift box completely upright, steady, and stationary at chest height in the exact same position and scale from the first frame to the last frame. She blinks naturally, breathes gently, and shares a radiant heartfelt smile with a subtle soft head nod as warm golden fairy lights twinkle softly in creamy bokeh behind her. Natural soundscape: warm cozy winter living room ambiance, subtle fireplace warmth, soft delicate piano chord.
```

### 5.3 Match Cut & Sondan Başa Kurgulama
- **Match Cut:** Klip 1'in son karesini çıkarıp Klip 2'nin `first` karesi yap.
- **Sondan Başa Planlama:** Karmaşık el-yerleştirme veya kutu-açılışı kliplerinde önce kusursuz bitmiş hero kareyi (`01_kapak`) kilitleyip `flf2v` modunda `last` karesi olarak ver.
- **Etsy 230 px & Dürüstlük:** Kapak görseli 230 px aramada net okunur; infografik şeffaf PNG bindirmesi (`overlays`) altnotları `≥ 46 px` (@1500 px); karton baskı için daima `"printed onto"` (asla `"carved/engraved"`); kutudaki ve yapbozdaki kişiselleştirme ismi birebir aynı; düz kar/gökyüzü baskıda `CLAHE (2.5–4.0)`.
