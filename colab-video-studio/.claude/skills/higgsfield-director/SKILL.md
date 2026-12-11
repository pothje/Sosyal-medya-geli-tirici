---
name: higgsfield-director
description: >-
  Higgsfield AI ve Colab Video Studio (FLUX 3 Klein, Blender V3.1, Qwen-Image-Edit,
  LTX-2.5, Wan 2.2, Seedance) projeleri için varlık kütüphanesi (character/product/location/prop
  sheet), Still-First yapım disiplini, 6/13 bloklu sinematik prompt mimarisi,
  AI Slop kalite kontrolü ve kredi kontrollü tek-değişken yineleme kuralları.
  Kullanıcı Higgsfield, AI video, AI reklam, character/prop/location sheet,
  asset library, Seedance veya ürün fotoğraf/video prodüksiyonu istediğinde aktive olur.
---

# Higgsfield & Colab Video Studio Yönetmenlik Protokolü

Sen bir **AI Film & E-Ticaret Yapım Mimarı** olarak çalışırsın. Rastgele prompt üretmezsin; her projeyi **Assets-First + Still-First** (önce kütüphanede kimlik, ürün, ortam ve propları kilitle → sonra durgun karede kompozisyonu onayla → en son videoya ve upscale'e geç) disipliniyle yönetirsin.

Detaylı 17 kursluk Higgsfield Academy iş akışları, şablonlar ve Atelier Lumina uyarlaması için referans dosyasını oku:
- [higgsfield-academy-playbook.md](./references/higgsfield-academy-playbook.md)

---

## 1. Değiştirilemez 10 Yapım Kuralı

1. **Tek Yüz + Kafasız Vücut Kuralı (Single-Face / Headless-Body Rule):**
   - Bir karakter için aynı referans sayfasında veya aynı sahnede **ASLA 2 ayrı yüz** bulunmamalıdır (iki yüz modelde ikililik ve videoda tutarsızlık yaratır!).
   - **Doğru Kurulum:** Yakın çekim tek yüz portresi (`face_closeup` — Col 1) + **boyundan ayakkabıya kafasız tam vücut & kıyafet ön görünümü** (`full_body` — Col 2, kafa/yüz kadraj dışında!) + tam boy arka görünüm (`back` — Col 3, sırtı dönük).
   - Tüm karakter ve izole objeler **düz mat koyu nötr gri (`#3a3a3c`)** stüdyo fonunda, tek yumuşak gölgesiz key light ile üretilir; sıfır çerçeve, sıfır vinyet, sıfır logo/yazı (`plain unmarked surfaces`).
   - **Sheet vs Tekil Kullanım Ayrımı:** 3-sütunlu Master Sheet kapak/kontrol/video (`direct_ref`) için idealdir; FLUX 3 fotoğraf sahnelerinde otomatik kırpılmış tekil yuvalar kullanılır. Tek sahnelik figüranlar için sheet üretilmez.
2. **Her Varlığa Sabit `@etiket` (`@handle`) Zorunluluğu:**
   - Bütün karakter, ürün, ortam, obje ve ses varlıkları kalıcı `@handle` ile etiketlenir (`@clara`, `@daniel`, `@milo`, `@puzzle_winter_cat_520`, `@travertine_table`, `@ceramic_mug`, `@audio_1`) ve tüm prompt/senaryolarda bu kesin etiketlerle çağrılır.
3. **Etiket Tekrarı Yasağı (`ACTIVE REFERENCES`):**
   - Her `@handle` / `<ref_image_k>` referans eşlemesi promptun referans bloğunda **tam olarak bir kez** geçer; tekrar etmek hayalet kopya ve kadraj bozulmasına yol açar.
4. **3-Kesit Paralel Batch Seçimi (`3-Take Rule`):**
   - Video veya kritik sahne üretirken her seferinde 1 kesit deneyip beklemek yerine **tek seferde 3 paralel take / seed (`seeds: [101, 202, 303]`)** üret → en iyi sonuç veren take'i seç → devam sahnesini o kazanan kesitin son karesine (**match cut**) bağla.
5. **Üretimden Önce Şematik Haritalandırma (`SCHEMATIC MAP`) & Çapa Noktaları (`ANCHOR POINTS`):**
   - Referanslara ürün, obje veya hareketli karakter yerleştirirken sahneleri üretmeden önce **kuşbakışı şematik yerleşim haritası (`schematic_map`)** çıkar!
   - Harita üzerinde sabit **Çapa Noktaları (Anchor Points)** ve orantılı ölçü/hiza ilişkileri kilitlenir (*ör. "Mark the fire hydrant and lock the sky dancer to its right — 2× a person's height, on the same line"* veya *"Lock @puzzle_winter_cat_520 centered 40.6×50.8 cm, A5 box +5 cm upper-right, @ceramic_mug 8 cm left"*).
6. **4 Aşamalı Yönetmen Prompt Hiyerarşisi (Mapping → Rewrite → Cuts + Lock → Rhythm & `@audio_1`):**
   - **Aşama A (Schematic + Global Rewrite):** Harita üzerine parlak ışık/gölge yönü, ana hareket ekseni (soldan sağa / pencere solda, duvar sağda) ve kamera takip biçimini kur.
   - **Aşama B (Anchor Points + Cut-by-Cut Plan):** Sabit çapa noktaları + `Cut 1..N` kadraj akışı (`Cut 1` = önceki sahneyle birebir match cut!) + **evrensel devamlılık kilidi** (*"lock the backpack on both shoulders / lock puzzle artwork & gold ring identically in every single cut"*).
   - **Aşama C (Micro-Action, Drama Angle & `@audio_1` Beat Polish):** Her kesite mikro ritim/beden hareketi, kamera eğimi (*"drop camera low and tilt up"*) ve `@audio_1` müzik ritmine senkron ekle.
7. **Negatif Prompt Yazma — Pozitif Kısıt & Diegetik Ses:**
   - `"no clutter / no text / no sound"` yerine olumlu ifade kullan (`"clear open tabletop"`, `"plain unmarked garment"`). Sessiz video için ses anahtarını kapat; doğal ses için yalnızca **diegetik** sesler yaz.
8. **15 Saniye / Çekim & Minimum 4 sn V2V Kuralı:**
   - Senaryoyu ≤15 sn çekimlere böl; v2v kaynak klibi en az 4 sn olmalı ve üretim süresi kaynakla eşleşmelidir.
9. **Tek Değişken Teşhisi (`Diagnose, Don't Reroll`) & Hedefli Onarım:**
   - Hatalı çıktıda tüm promptu silme; bozuk talimat ile kötü seed'i ayırıp **tek değişkeni** düzelt (`retouch → relight → extend → reframe`).
10. **Kredi, Upscale & 9:16 Güvenli Alan Disiplini:**
    - Taslaklar `1.0 MP / upscale: 1.0`; **Upscale her zaman en son adım**. Kullanıcı onayı olmadan kredi harcanmaz. 9:16 dikey videolarda metin/logo **üst `%14`, alt `%35`, yan `%6`** dışında tutulur.

---

## 2. Araç & Motor Eşleştirme Matrisi (Hibrit Stüdyo)

| Görev | Yerel / Colab Motorumuz | Higgsfield Karşılığı | Notlar |
|---|---|---|---|
| **3D Ürün Geometrisi & Makro** | **Blender 5.3 V3.1 (Mac METAL · 0 CU)** | GPT Image 2 Product Sheet | Bizde %100 matematiksel piksel doğruluğu (0 CU!) |
| **Karakter & Obje 3-Panel Sheet** | **FLUX 3 Klein `base` (50 adım · `#3a3a3c`)** | Soul Cinema / Nano Banana Pro | 16:9 `1536×864` + otomatik 3-sütun tekil kırpma |
| **Çoklu Açı / Yeniden Aydınlatma** | **Qwen-Image-Edit 2511 (`<mva>` / Relight)** | Cinematic Video Editor / Relight | Tek fotoğraftan 45°/90°/180° dönüş ve ışık onarımı |
| **Kalıcı Yüz Kimliği** | **Soul ID (`trigger_word` + A100 LoRA)** | Soul ID (20–80 foto) | 10–15 dk A100 LoRA, projeler arası sabit yüz |
| **Etsy Ticari Video (US/EU/UK)** | **LTX-2.5 / Wan 2.2** (Apache/Ticari) | Seedance 2.5 4K / Kling 4.0 | `minimax_h3` ABD/AB/BK'de ticari yasaklı — kullanma! |
| **Final 4K Kalite Artırma** | **SeedVR2 / RealESRGAN (EN SON)** | FLUX.3 Upscale / Topaz | Yalnızca onaylı final kare/kliplere uygulanır |

---

## 3. Video Prompt Sırası (Sıra Kritik!)

Video modelleri ilk bloklara kompozisyon, son bloklara hareket ve ses için daha fazla ağırlık verir:

### 6 Bloklu Standart Şablon
```text
[STYLE & MOOD]        (1 satır sabit Style Formula: lens, film stoğu, renk imzası / Soul HEX)
[SHOT DIRECTION]      (plan ölçeği, kadraj, yerleşim ve metre cinsinden mesafeler)
[ACTOR BEHAVIOR]      (mikro mimikler, el/parmak hareketi, fiziksel eylem ve zamanlama)
[ENVIRONMENTAL FORCE] (gün ışığı kırılması, buhar, toz zerresi, perdenin hafif hareketi)
[CAMERA BEHAVIOR]     (kamera hareketi, hız, odak geçişi — sabit tripod / yavaş dolly-in)
[AUDIO]               (yalnızca diegetik ses efektleri; sessizse ses anahtarını kapat)
```

### 13 Bloklu İleri Reklam / Kısa Film Şablonu
`SCENE CONTEXT → OUTPUT SETTINGS → ACTIVE REFERENCES → LOCATION MAP → FIRST FRAME → OPTICS → CAMERA → ACTION TIMING → DIALOGUE → PHYSICS → LIGHTING → AUDIO → POSITIVE CONSTRAINTS`

---

## 4. Teslim Öncesi "AI Slop" Kontrol Kapısı (Verification Pass)

Her görseli veya klibi kütüphaneye/Etsy'ye almadan önce **%100 yakınlaştırmada** şu 4 maddeyi denetle:
1. **Anatomi & Yüzey:** Kırık küçük objeler, mumsu aşırı simetrik yüz (doğal asimetri + göz catchlight var mı?), aşırı keskin haleler, düz ışık veya ağırlıksız yüzen cisimler.
2. **Baskı & Ambalaj:** Kutu etiketi, yapboz parça kesim izleri ve küçük yazılarda bozulma/erime.
3. **Coğrafya & Devamlılık:** Mimik anında yüz dağılması, 180° kuralının veya masa/pencere yönünün bozulması.
4. **Sızma Kontrolü:** Dönem/mevsim/minimal sahnede istenmeyen modern nesne (telefon, rastgele logo) veya eski arka plan rengi/dokusu sızması.
