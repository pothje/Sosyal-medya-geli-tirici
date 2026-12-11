# Colab Video Studio — Eksiksiz Açık Kaynak Araştırması, Mimari Denetim ve Geliştirme Master Rehberi

**Hazırlanma Tarihi:** 2026-11-25  
**Kapsam:** 117 projelik `#OpenSourceHiggsfield` ekosistemi, kaynak kodu satır satır incelenen **29 açık kaynak GitHub deposu** (resmi `higgsfield-ai/skills` dâhil), **733 gerçek H100/L40S GPU deney günlüğü** (`FreeField`), **128 görsellik kontrollü fotoğraf modeli kıyası** (`Imagination Studio`), **Google Colab GPU/CU optimizasyon araştırması**, **Higgsfield AI ürün/asset standartları** ve mevcut **`colab-video-studio` kod tabanının satır satır adli denetimi**.  
**Hedef:** Bu belge hem **gelecek araştırmalar için kalıcı bir teknik ansiklopedi** hem de **Claude / geliştirici için doğrudan uygulanabilir, "Ne · Neden · Mevcut Kodda Neden Değişiklik Gerekiyor · Nasıl · Kaynaklar" eksenli eksiksiz bir mühendislik yol haritasıdır.**

> [!IMPORTANT]
> **Bu belge hazırlanırken uygulama kodunda hiçbir değişiklik yapılmamıştır.** Tüm öneriler mevcut çalışan mimari (387/387 pytest yeşil, Saf Monokrom Antrasit UI, `Zero Fake UI` disiplini) bozulmadan fazlar hâlinde uygulanacak şekilde tasarlanmıştır.

---

## İçindekiler

1. [Kök Neden Teşhisi: Mevcut Sistemimiz Neden Mükemmel Sonuç Vermiyor?](#1-kök-neden-teşhisi-mevcut-sistemimiz-neden-mükemmel-sonuç-vermiyor)
2. [Fotoğraf Üretimi, Piksel Kilidi ve Ürün Koruma Devrimi](#2-fotoğraf-üretimi-piksel-kilidi-ve-ürün-koruma-devrimi)
3. [Video Üretimi, Blender Graybox ve 3D/360° Sahne Mimarisi](#3-video-üretimi-blender-graybox-ve-3d360-sahne-mimarisi)
4. [Higgsfield Asset Standartları, Prompt Mühendisliği ve 733 GPU Deneyinin 15 Altın Kuralı](#4-higgsfield-asset-standartları-prompt-mühendisliği-ve-733-gpu-deneyinin-15-altın-kuralı)
5. [Altyapı, Performans, VRAM Haritası ve Colab Kredi (CU) Optimizasyonu](#5-altyapı-performans-vram-haritası-ve-colab-kredi-cu-optimizasyonu)
6. [5 Adımlı Blender + Asset + Graybox + Tag Üretim Hattı (Uçtan Uca Blueprint)](#6-5-adımlı-blender--asset--graybox--tag-üretim-hattı-uçtan-uca-blueprint)
7. [Tam HuggingFace Model & LoRA Kataloğu + Etsy (ABD/AB/UK) Ticari Lisans Denetimi](#7-tam-huggingface-model--lora-kataloğu--etsy-abdabuk-ticari-lisans-denetimi)
8. [Fazlı Uygulama Yol Haritası (Claude & Geliştirici İçin Görev Listesi)](#8-fazlı-uygulama-yol-haritası-claude--geliştirici-için-görev-listesi)
9. [Eksiksiz Kaynakça ve Referans İndeksi](#9-eksiksiz-kaynakça-ve-referans-indeksi)

---

## 1. Kök Neden Teşhisi: Mevcut Sistemimiz Neden Mükemmel Sonuç Vermiyor?

Projede çok sayıda model ve özellik eklenmiş olmasına rağmen üretimde tekrar tekrar yaşanan 5 temel sorun vardı:
1. **Ürün/puzzle parçaları yamuluyor, kesim çizgileri ve baskı dokusu bozuluyor.**
2. **Kilitli (maskeli) karelerde bile hafif hareketlenme / piksel kayması oluyor.**
3. **FLUX 3 Klein sahne üretirken kamera açısını neredeyse her zaman değiştiriyor.**
4. **Video tarafında stil 1. saniyeden sonra dağılıyor, graybox/kamera takibi zayıflıyor veya titreme (flicker) çıkıyor.**
5. **Colab GPU kredisi (CU) gereksiz yeniden çalıştırma, ağır varsayılanlar ve erken kesilemeyen bozuk denemelerle eriyor.**

Mevcut kod tabanımızı (`src/studio/`) 29 açık kaynak deponun kaynak kodlarıyla satır satır karşılaştırdığımızda bu 5 belirtinin **tesadüf olmadığı**, doğrudan kodumuzdaki **10 somut mühendislik açığından** kaynaklandığı kanıtlandı:

| # | Yaşanan Sorun | Mevcut Kod Konumu | Neden Değişiklik Gerekiyor? (Kök Neden) | Kesin Çözümü Kanıtlayan Açık Kaynak |
| --- | --- | --- | --- | --- |
| **1** | Kilitli puzzle/ürün yumuşuyor, ince kesim çizgileri eriyor | `src/studio/adapters/flux3_klein/graph.py` (L146–148, L226–315) & `qwen_edit/graph.py` (L81–139) | `_lock_product` maskeli alanı `VAEEncode → SetLatentNoiseMask → KSampler → VAEDecode → SaveImage` ile bitiriyor; **`VAEDecode` sonrasında orijinal ham pikselleri geri yapıştıran `ImageCompositeMasked` düğümü yok!** Kilitli alan bile VAE sıkıştırmasından geçip bozuluyor. | `neuregex/freefield` (`apps/inpaint/workflow.api.json` L259–280), `AInVFX/ainvfx-paintaplate`, `TusharTechs/platelock` |
| **2** | Kilitli karelerde 1–4 px hareketlenme / kayma ve yapıştırma kenar halesi | `src/studio/photo.py` & `src/studio/video_composite.py` | Difüzyon/VAE çıktısındaki 0.5–4 px mikro kaymayı ölçüp geri oturtan **sub-pixel hizalama**, kenar renk eşleme (**seam field**), **Relight Transfer** (ışık oranını ham Blender pikseline çarpma) ve **NCC ürün geri-yapıştırma + SSIM** katmanı yok. | `AInVFX/ainvfx-paintaplate` (`mathops.py` 728 satır), `jhoard/open-ads-studio` (`glyph-paste.ts`), `fixed-42/comfyui-sameface` |
| **3** | FLUX 3 Klein kamera açısını değiştiriyor, nesne kutularını kaçırıyor | `src/studio/adapters/flux3_klein/graph.py` (L31–48, L113, L183–193) | Modeli Black Forest Labs'in eğittiği native **`table` şeması (`from: "ref_image_N"`, `src_bbox`, `tgt_bbox`) + `reconcile()`** olmadan kullanıyoruz. Ayrıca `ReferenceMultiLatent` **`resolution="resize"`** (yerine `"keep resolution"`), upsampler **`sampling_mode="on"`** (deterministik değil) ve **`mtp="off"`** (2× yavaş!). Tek geçiş `denoise=1.0` yerine 2 aşamalı edit (`768px → full 0.35`) yok. | `AInVFX/ainvfx-paintaplate` (`web/upsampler.json`, `web/logic.mjs` L140–255, `tools/build_workflows.py` L220–280) |
| **4** | Blender Graybox → LTX-2.5 videosunda 2. aşamada doku/geometri kayması | `src/studio/adapters/ltx25/graph.py` (L43, L109, L119, L147–176) | `two_stage=True` modunda **Stage 2'de `Layout-To-Render` IC-LoRA'yı ve Blender graybox kontrol videosunu tamamen kapatıyor** (L168: çıplak `["1", 0]`)! Ayrıca yalnızca `frame 0` sabitlenebiliyor (`frame 64, 112, -1` çoklu anahtar kare yok), `CONTROL_STRENGTH=1.0` sabit ve `VAEDecodeTiled` **`temporal_size=64/16`** (56. karede 0.32 stop flicker yaratıyor!). | `MVOlekhno/previz2shot` (`workflows/ltx25_l2r_twostage_kf_api.json`), `neuregex/freefield` (`mixed-media`), `AInVFX/ainvfx-paintaplate` (`cleanup`/`shot`) |
| **5** | LTX-2.5 üzerinde sadece 1 IC-LoRA bağlı; Asset-Sheet→Video ve 1.-Kare-Yayılımı yok | `src/studio/adapters/ltx25/manifest.json` (L50–175) & `src/studio/scene_builder.py` (L92) | Elimizde 39 GB'lık tam LTX-2.5 22B yığını zaten kurulu ama yalnızca `Layout-To-Render` bağlı. Sadece 0.33–1.31 GB'lık LoRA dosyalarıyla açılacak `Ingredients` (Asset Sheet→Video), `LTX-Ripple` (1. kare editini videoya yay), `Union-Control`, `In-Outpaint`, `Clean-Plate`, `Day-to-Night`, `SDR-to-HDR` hiç bağlı değil. | `neuregex/freefield` (9 IC-LoRA uygulaması), `AInVFX/ainvfx-paintaplate` (`LTX25_Ripple_v11`) |
| **6** | Karakter turnaround / 360° oda için yanlış fotoğraf motoru | `src/studio/adapters/qwen_edit/manifest.json` & `flux3_klein/manifest.json` | 128 görsellik kontrollü test kanıtladı ki **FLUX 3 Klein** uzamsal yerleşim (8/8) ve ellerde (8/8) üstünken, portreleri çok sıkı kesiyor ve turnaround sheet'te line-art'a kayıyor; **Qwen-Image 2.1 Full** ise portre, turnaround sheet ve 360° odada kazanıyor. Bizde `Qwen-Image 2.1`, `QI2.1_AnyAngle`, `360 Outpaint` ve `Qwen-Edit Lightning` (4 adım, 5× hız) yok. | `Keys-Wasserman/Imagination-Studio` (`docs/picture-shootout.md`), `nomadoor/ComfyUI-Panorama-Stickers`, `neuregex/freefield` |
| **7** | Etsy ABD/AB/UK ticari lisans riski | `src/studio/adapters/minimax_h3/manifest.json` (L7) | `MiniMax-H3` Madde V.4 çıktıları **ABD, AB, İngiltere ve Güney Kore'de** yasaklıyor. Ticari Etsy mağazası için Reshoot / Referans-Video / Kamera Kontrolü mutlaka **LTX-2.5 + Wan 2.2 + Qwen 2.1 + FLUX 3 Klein** (tam ticari serbest omurga) üzerine kurulmalı. | `Tekholms-LW/ReAngle`, `itsmetamike/reshoot-4d`, `neuregex/freefield` |
| **8** | Colab CU israfı: önbelleksiz tekrarlar, OOM yarış durumu, canlı önizleme yok | `src/studio/remote/comfy.py` (L152–175), `worker.py`, `media_worker.py` | Aynı iş parametreleri için **SHA-256 içerik-hash önbelleği** yok; `comfy.py` `free()` sonrası `/system_stats` beklemeden retry yapamıyor; 50 MB `taeltx2_3` canlı adım önizlemesi yok (bozuk video 8+3 adım sonuna kadar bekleniyor); Stage-1→Stage-2 CPU kalite kapısı (`MotionGuard`) yok; 0-GPU CI workflow doğrulayıcı yok. | `AInVFX/ainvfx-paintaplate` (`web/comfy.mjs`), `neuregex/freefield` (`tools/comfy_validate.py`), `junco3/motion-guard` |
| **9** | Donanım ve post-prodüksiyon darboğazları (2×–15× yavaşlama) | `src/studio/remote/media_worker.py`, `blender_render.py`, `bootstrap.py`, `lora_trainer.py` | `SeedVR2` A100'de bile sabit `blocks_to_swap=16/24` + her klipte yeni alt süreç açıyor; fotoğraf adaptörlerinde `--fast` / `sageattention` yok; `blender_render.py` her pas için Blender'ı sıfırdan açıp CPU `libx264` kullanıyor; `media_worker.py` CPU `minterpolate` ve FP32 SAM 2 çalıştırıyor; `minimax_h3` kullanmadığı 2 custom node (`rgthree`, `KJNodes`) kuruyor. | İç kod tabanı optimizasyon denetimi + `neuregex/freefield` (`docs/vram-map.md`) |
| **10** | Asset kütüphanesinde eski arka plan / ışık sızması ve 3D sahne köprüsü eksikliği | `src/studio/scene_builder.py`, `src/studio/library.py` | Karakter/prop varlıkları oda fonunda üretildiğinde eski masa/ışık yeni sahneye sızıyor. Ayrıca 3D Blender sahnesiyle 360° oda / `Pose Handoff` (`sticker_state`) ve `Protect Mask` entegrasyonu henüz tam zincirlenmemiş. | `higgsfield-ai/skills`, `nomadoor/ComfyUI-Panorama-Stickers`, `codyclack/opensfield`, `roadmaus/ComfyUI-Continuity` |

---

## 2. Fotoğraf Üretimi, Piksel Kilidi ve Ürün Koruma Devrimi

### 2.1. Black Forest Labs'in Gerçek FLUX 3 Image Klein `table` Protokolü ve `reconcile()`

- **Ne yapılmalı?**
  `src/studio/adapters/flux3_klein/graph.py` içindeki düzenleme/yerleştirme hattı, Black Forest Labs'in modeli gerçekten eğittiği **`table` annotation şemasına**, **`reconcile()`** kutu kilidine, **`resolution="keep resolution"`** ayarına ve **greedy + MTP (`mtp="auto"`)** upsampler yapılandırmasına geçirilmelidir.
- **Neden yapılmalı? (Mevcut kodda neden değişiklik gerekiyor?)**
  Mevcut `src/studio/adapters/flux3_klein/graph.py` incelendiğinde 5 kritik eksik saptandı:
  1. Satır 43–48 (`layout_prompt`): Yalnızca basit `[{"id":"obj_1","bbox":[...],"desc":"..."}]` formatı kullanıyor. Oysa BFL'in kendi `src/flux3/pup_prompts.json` (`paintaplate/web/upsampler.json` L3) belgesine göre FLUX 3 Image Klein **`from`**, **`src_bbox`** ve **`tgt_bbox`** alanlarıyla eğitilmiş! Yani modelin *"hangi referans görseldeki (`ref_image_1`) hangi objeyi (`src_bbox`) alıp hedef karede tam hangi koordinata (`tgt_bbox`) oturtacağını veya `tgt_bbox: null` ile sileceğini"* native eğitim formatında anlaması bu tabloya bağlı.
  2. Satır 175–211 (`upsample_prompt`): Upsampler açıkken VLM kendi kafasına göre kutu koordinatlarını veya kimlikleri değiştirebiliyor; BFL'in `reconcile()` koruması yok.
  3. Satır 113 (`ReferenceMultiLatent`): `resolution="resize"` kullanıyor; edit/inpaint sırasında referans görüntüyü yeniden boyutlandırıp keskinlik/piksel hizalamasını bozuyor.
  4. Satır 183 & 193 (`TextGenerateV2`): `sampling_mode="on"` (her çalışmada rastgele farklı prompt!) ve `mtp="off"` (multi-token prediction kapalı — RTX PRO 6000 ölçümüne göre **15 sn yerine 8 sn**, neredeyse 2× yavaş!).
  5. Çoklu dağınık maskelerde tek büyük bounding-box kullanmak, arada kalan sağlam objeleri (ör. karakteri veya başka bir ürünü) yanlışlıkla içine alıp silebiliyor (`paintaplate/web/logic.mjs` L203: 28 Ekim testinde tek kutu aradaki astronotu sildi!).
- **Nasıl yapılmalı?**
  1. **Native `table` şeması (JSON satırları `[y_min, x_min, y_max, x_max]`, `0..1000`):**
     ```json
     [
       {
         "id": "puzzle_1",
         "from": "ref_image_1",
         "src_bbox": [120, 180, 880, 840],
         "tgt_bbox": [340, 260, 760, 740],
         "desc": "Wooden stained-glass cat jigsaw puzzle, exact printed artwork and laser-cut piece edges"
       }
     ]
     ```
     Paragraf içinde her nesne tam 1 kez `<puzzle_1>` ve kaynak görseliyle (`"the wooden puzzle <puzzle_1> from <ref_image_1>"`) anılır.
  2. **`LOCKED BOUNDING-BOX ANNOTATIONS` + `reconcile()` döngüsü (`paintaplate/web/logic.mjs` L148–200):**
     - 9B Prompt Upsampler'a sistem promptu olarak `upsampler.json["table"]` verilir, kullanıcı isteğinin sonuna `LOCKED BOUNDING-BOX ANNOTATIONS` bloğu eklenir.
     - VLM çıktısı geldikten sonra Python tarafında `reconcile(text, locked_rows)` çalıştırılır: tüm kilitli satırların `id`, `from`, `src_bbox`, `tgt_bbox` alanları **bizim kesin değerlerimizle zorla geri yazılır**, VLM'den yalnızca zenginleştirilmiş `desc` ile gölge/yansıma yan etkileri alınır.
  3. **Model kartı altın cümlesi (`KEEP_TOUCHED`, `logic.mjs` L145):** Yüzey üstüne ürün/efekt eklerken prompta şu cümle eklenir:
     `"Where the drawing touches an object, the new element acts on that object itself (it rests on it, lights it); add no props, fuel or supports that were not asked for."` (FLUX 3 Klein'ın ürünün altına kendi kafasından altlık/sehpa/odun uydurmasını keser.)
  4. **Düğüm ayarları (`flux3_klein/graph.py`):**
     - Kilitli/maskeli editte `ReferenceMultiLatent` → `resolution = "keep resolution"`.
     - Upsampler → `sampling_mode = "off"` (greedy, %100 tekrarlanabilir), `mtp = "auto"` (~2× hız).
     - Dağınık maskeler için `paintBoxes()` (`logic.mjs` L206–235): boş alanı >%60 olan büyük kutuyu en fazla 4 sıkı alt kutuya böler.
- **Kaynaklar:**
  - `AInVFX/ainvfx-paintaplate` (`web/upsampler.json` L1–5, `web/logic.mjs` L140–255, `tools/build_workflows.py` L220–280)
  - `black-forest-labs/flux-3-image-klein` (`src/flux3/pup_prompts.json`, `pup.py`, `bbox.py`)

---

### 2.2. Çift Katmanlı Ürün & Piksel Kilidi (3 Açık Kaynak Tekniğin Birleşimi)

- **Ne yapılmalı?**
  Ürün ve puzzle görsellerinde **"asla bozulmayan gerçek Blender pikselleri + %100 doğal AI ortam ışığı/gölgesi"** için **2 katmanlı koruma mimarisi** kurulmalıdır:
  - **Katman A (ComfyUI Graf İçi):** `VAEDecode` sonrası **`ImageCompositeMasked`** düğümü.
  - **Katman B (Yerel Saf CPU VFX Modülü — `src/studio/compositing.py`, GPU maliyeti \$0):** 4 açık kaynak algoritmanın (Apache-2.0 / MIT) birleşimi: **`Open Ads Studio` NCC + ToneRatio + Reflection + SSIM**, **`PaintAPlate` `mathops.py` (Relight Transfer, FFT Alignment, Seam Field, Grain Match, Level Fill)**, **`PlateLock` (`ZERO_SNAP`)** ve **`SameFace` v0.1.1 (RAFT + TPS)**.
- **Neden yapılmalı? (Mevcut kodda neden değişiklik gerekiyor?)**
  - Mevcut `flux3_klein/graph.py` (L146–148, L226–315) ve `qwen_edit/graph.py` (L81–139) `SetLatentNoiseMask` uygular ama `VAEDecode` sonrasında ham kaynak pikseli geri yapıştırmaz. Her `VAEEncode → VAEDecode` döngüsü ince puzzle kesimlerini ve metinleri eritir.
  - Öte yandan `jhoard/open-ads-studio` (`docs/PLAYBOOK.md` L39, L160) kanıtladı ki **düz "kes-yapıştır" (cut-and-drop)** da başarısız oluyor çünkü ürün sahnenin ışığını almıyor ve "sticker" gibi yapay duruyor.
  - Çözüm: **AI sahneyi ve ışığı serbestçe yaratsın (Relight-in-Place), ardından saf matematiksel post-process (CPU, milisaniyede) ham Blender piksellerini sahnenin tam ışık/renk/gren/yansıma oranıyla geri oturtsun ve SSIM ile doğrulasın!**
- **Nasıl yapılmalı? (Tek tek 6 kesin algoritma)**

  1. **ComfyUI Graf İçi `ip_paste` (`ImageCompositeMasked` — `freefield/apps/inpaint/workflow.api.json` L259–280):**
     - `flux3_klein/graph.py` (`_lock_product`) ve `qwen_edit/graph.py` sonuna `VAEDecode` → `ImageCompositeMasked(destination=unencoded_start, source=decoded, mask=feathered_noise_mask)` eklenir (`paste_locked: bool = True`).
     - Değişmeyen iç piksel **VAE'den hiç geçmemiş ham kaynak görüntüden** gelir; yalnızca 4–8 px yumuşak kenar bandı temas gölgesini harmanlar.

  2. **Gradyan NCC Hizalama + Yerel `toneRatio` + Yansıma + SSIM (`jhoard/open-ads-studio/src/lib/server/glyph-paste.ts`):**
     - **Sorun:** AI modeli ürünü sahneye oturturken hafif kaydırabilir (`dx, dy`) veya `%3–10` ölçekleyebilir (`scaleX, scaleY`).
     - **Adım 1 (`alignPackshot`, L24–176):** Hem kaynak ürün hem AI çıktısı üzerinde **Gradyan Büyüklüğü** (`hypot(gx, gy)`) hesaplanır (ışık değişiminden etkilenmez!). 3 turlu koordinat inişi ile Normalized Cross-Correlation (`ncc`) maksimize edilerek ürünün yeni `(scaleX, scaleY, dx, dy)` konumu bulunur.
     - **Adım 2 (`toneRatio`, L245–267):** Korunan alanın (`Protect Mask`) hemen dışındaki ürün yüzeyinden (12 px `FACE_GLYPH_GUARD` boşluğuyla) `edited_luma / source_luma` oranı 3 geçişli separable Gaussian (`sigma=24`) ile hesaplanır ve `[0.35, 1.4]` aralığına kırpılır. Orijinal ürün/desen pikselleri bu yerel oranla çarpılarak yapıştırılır.
     - **Adım 3 (Yansıma Onarımı, L310–348):** Ürünün tabanı altındaki `%18` yükseklikteki yansıma şeridi bulanıklaştırılıp AI'ın uydurduğu bozuk ters desen silinir; yerine ton-eşlemeli gerçek desenin ters çevrilmiş `%25` opaklıklı sönümlenen yansıması basılır.
     - **Adım 4 (Otomatik SSIM Skoru & Video Kare-Kare):** Korunan maske içinde `labelMatch` (SSIM yapı terimi) hesaplanır (`Open Ads Studio` kanıtı: ham model **%58.7** → yapıştırma sonrası fotoğrafta **%99.9**, videoda `clip-paste.ts` ile en kötü karede **%99.1**!). Ayrıca `PLAYBOOK.md` L184'teki ders: maskenin hemen dışındaki şeritte raw vs final kıyaslayan bir **"hayalet çift baskı kontrolü" (ghost check)** eklenmelidir.

  3. **Frekans Ayırmalı `Relight Transfer` (`AInVFX/ainvfx-paintaplate/mathops.py` L459–565, Apache-2.0):**
     - Lineer ışık uzayında (`srgb_to_linear`) AI öncesi (`source`) ve AI sonrası (`relit`) kare arasındaki ışık değişimini iki ayrı frekans katmanına ayırır:
       - Parlaklık değişimi: $\Delta L = G_{\sigma=r}(\ln(Y_{\text{relit}} + \epsilon) - \ln(Y_{\text{src}} + \epsilon))$ (keskin kenarlı gölgeler için dar `radius`)
       - Renk tonu değişimi: $\Delta C = G_{\sigma=4r}\!\left(\ln\frac{C_{\text{relit}} + 0.1 Y_{\text{relit}} + \epsilon}{1.1 Y_{\text{relit}} + \epsilon} - \ln\frac{C_{\text{src}} + 0.1 Y_{\text{src}} + \epsilon}{1.1 Y_{\text{src}} + \epsilon}\right)$ (`CHANNEL_FLOOR = 0.1` koyu gölgelerde renk patlamasını engeller!)
       - Oran: $\text{ratio} = \exp(\text{clip}(\Delta L + \Delta C))$ ve sonuç: `plate * (ratio ** strength)`.
     - **Sonuç:** Blender ürün pikselleri **%100 orijinal geometrisini ve lazer kesimini korurken** üzerine AI odasının tam sıcak ışığı ve pencere gölgesi fiziksel olarak biner!
     - **Gölge Fırçası Düzeltmesi (`shade_frame`, L529–541):** 3 Kasım testi kanıtladı ki FLUX 3 Klein boyalı gölgeleri görmezden gelir; gölge maskesi lineer ışıkta doğrudan `img * (1 - 0.7 * shade_mask)` olarak uygulanır.

  4. **Aydınlatmadan Bağımsız FFT Alt-Piksel Hizalama (`structure` + `phase_shift`, `mathops.py` L22–52):**
     - `structure(img) = log(luma + 1e-3) - gaussian_filter(log(luma), sigma=8.0)` — ışığı tamamen çıkarır, sadece yapısal kenarları bırakır (relight sonrası bile çalışır!).
     - Hanning pencereli 2D FFT çapraz güç spektrumu + 3-nokta parabol interpolasyonu ile `(dy, dx)` kaymasını alt-piksel bulur (`max_shift=8px`) ve `ndimage.shift` ile kilitli karedeki hareketlenmeyi sıfırlar.

  5. **Kenar Dikiş Eşleme (`seam_field` + `push_pull`) & Sensör Gren Eşleme (`noise_sigma` + `add_grain_level`, `mathops.py` L54–83, L170–191, L322–340):**
     - Maske dışındaki dar halkada `10.–90. yüzdelik` aralığındaki log-RGB farkını ölçüp çok-ölçekli Push-Pull piramidiyle (10 ms'de Poisson blend) maske içine yayar → yapıştırma halesi yok olur.
     - AI odasının en sakin %30 düz alanında (`Sobel` gradyanı) MAD (`1.4826 * median(|x - med|)`) ile kanal başı sensör grenini ölçer; Blender render'ının eksik grenini $\sqrt{\max(\sigma_{\text{hedef}}^2 - \sigma_{\text{mevcut}}^2, 0)}$ kadar `sigma=0.6` ile ekler → CGI görüntüsü tamamen gerçek fotoğrafa dönüşür.

  6. **`Level Fill` (`mathops.py` L207–282) & `SameFace` Geometrik Onarım (`fixed-42/comfyui-sameface` v0.1.1, Apache-2.0):**
     - `level_fill`: FLUX 3 Klein bir objeyi sildiğinde arka planda bıraktığı `+4..+6` ton soluk hayalet izini 8×8 blok ızgarasında 5 parlaklık bandında temizler (LTX-2.5'in o izi dumana çevirmesini engeller).
     - `SameFace` (v0.1.1 Apache-2.0 — ⚠️ v0.2.0 PolyForm NC, bu yüzden yalnızca v0.1.1!): 2 geçişli `RAFT (raft_large)` + `1.5 px` gidiş-dönüş filtresi + Umeyama similarity/affine + `scipy.interpolate.RBFInterpolator(thin_plate_spline)` ile **herhangi bir maskeli objede** (yüz veya ürün) geometrik yamulmayı `%0.88 → %0.009` seviyesine geri büker (`0.0033%` gürültü tabanı — MediaPipe'tan 60× hassas!).
     - `PlateLock` (`ZERO_SNAP = 1 / 512.0`): Maske altındaki eşik dışı her pikseli bit-birebir (`lossless`) kopyalar ve PSNR/Fidelity Report üretir.

- **Kaynaklar:**
  - `neuregex/freefield` (`apps/inpaint/workflow.api.json` L175–282)
  - `AInVFX/ainvfx-paintaplate` (`mathops.py` L1–728, `ARCHITECTURE.md`)
  - `jhoard/open-ads-studio` (`src/lib/server/glyph-paste.ts`, `clip-paste.ts`, `docs/PLAYBOOK.md`)
  - `TusharTechs/platelock` (`comfyui-platelock/platelock/core.py` L1–160)
  - `fixed-42/comfyui-sameface` (tag `v0.1.1`, Apache-2.0 — `README.md` L12–141)

---

### 2.3. 2 Aşamalı Keskin Edit, Işık Planı, Bulanık Tuval Outpaint ve MediaPipe Yüz Maskesi

- **Ne yapılmalı?**
  Fotoğraf düzenleme boru hattına (`flux3_klein/graph.py` ve `src/studio/workflows/`) şu 4 kanıtlanmış ComfyUI deseni eklenmelidir:
  1. **2 Aşamalı FLUX 3 Klein Edit (`paintaplate`):** Önce `768 px` (16 adım, `denoise=1.0`) hızlı yapısal geçiş, ardından tam çözünürlükte arıtma geçişi (**8 adım, `denoise=0.35`**).
  2. **Işık Planı (`Light Plan`, `paintaplate/ARCHITECTURE.md` L363):** Yeniden aydınlatmada Klein'a 2 referans verilir: (1) mevcut kare, (2) **nötr gri (`RGB 58, 58, 58`) tuval üstünde boyalı ışık/gölge haritası**; çıkış `Relight Transfer` + `shade_frame` (yoğunluk `0.7`) ile orijinal dokuya aktarılır.
  3. **5 Düğümlü Bulanık Tuval Outpaint (`freefield/apps/expand-image/workflow.api.json` L166–281):**
     - *Neden?* FreeField Run 07–08'de düz gri/siyah padding verildiğinde FLUX 3 Klein kenara **gerçek bir gri resim çerçevesi** çizdi.
     - *Nasıl?* `ImagePadForOutpaint` (maske için) → orijinali hedef tuvale ger (`ImageScale bilinear`) → **`ImageBlur(blur_radius=31, sigma=10.0)`** → keskin orijinali merkeze yapıştır (`ImageCompositeMasked`) → `VAEEncode` + `SetLatentNoiseMask(pad_mask)` → prompt: `"The outer part of this photo is blurred: redraw it sharp, continuing the scene, its objects, light and perspective naturally out to all four edges..."`.
  4. **10 MB `MediaPipe` Yüz Ovali Maskesi (`freefield/apps/face-swap/app.json`):**
     - *Neden?* FreeField Run 01–02'de maskesiz 2-referanslı face-swap 4/4 denemede 1. fotoğrafı değiştirmeden geri verdi.
     - *Nasıl?* `Comfy-Org/mediapipe` (`detection/mediapipe_face_fp32.safetensors`, **0.01 GB**, Apache-2.0) ile yüz ovali maskelenir ve Klein'a referans olarak **yalnızca hedef yüz fotoğrafı** verilir.
- **Kaynaklar:** `AInVFX/ainvfx-paintaplate` (`ARCHITECTURE.md` L290–363), `neuregex/freefield` (`apps/expand-image/workflow.api.json`, `apps/face-swap/app.json`, `docs/lab-runs.md` L31–39).

---

### 2.4. Sıfır Difüzyonlu Deterministik 3-Işık Relight (`EnragedAntelope/comfyui-relight`)

- **Ne yapılmalı?**
  Blender ürününü AI odasına yerleştirdikten sonra son ışık/rim/gölge uyumu için sıfır difüzyonlu (`0` model indirme, `0` piksel bozulması) **`EnragedAntelope/comfyui-relight`** (MIT) algoritması/düğümü entegre edilmelidir.
- **Neden yapılmalı?**
  Her küçük sıcaklık, rim ışığı veya arka plan gölgesi düzeltmesi için FLUX/Qwen'i yeniden çalıştırmak hem CU yakar hem ürün geometrisini riske atar. `comfyui-relight` saf float32 PyTorch/NumPy ile çalışır, **bağımsız 3 ışık kaynağı**, **yönlü pencere/gün batımı gradyanı**, **maske-farkında 3D oklüzyon (arka ışık siluetin üstüne taşmaz!)**, **kenar rim ışığı (`rim_amplification`)**, **arka plana düşen gölge (`shadow_strength`, `shadow_length`)** ve **kare-kare video batch desteği** sunar; üstelik 8-bit kuantalama yapmadan float32 çalıştığı için `effect_strength=0.0` gerçek no-op'tur.
- **Kaynak:** `EnragedAntelope/comfyui-relight` (`README.md`, commit `293ed13`, MIT).

---

### 2.5. Kanıtlı İkili Fotoğraf Motoru Stratejisi (`FLUX 3 Klein` vs `Qwen-Image 2.1` vs `MOSS-Image`)

- **Ne yapılmalı?**
  Tek fotoğraf motoruna yüklenmek yerine, **128 görsellik kontrollü test** (`Imagination Studio`) ve **5-model kafa kafaya yarışı** (`FreeField Run 13` + Artificial Analysis Oct 2026 Arena: FLUX 3 Klein `1043 Elo`, **Qwen-Image 2.1 `1042 Elo`**, Bria Fibo 2.0 `1039 Elo` NC, Krea 2 `1034 Elo`, Z-Image Turbo `936 Elo`) verilerine dayanarak **göreve özel model yönlendirmesi** kurulmalıdır.
- **Neden yapılmalı? (128 Görselin Kesin Kanıtı — `imagination-studio/docs/picture-shootout.md`):**

  | Görev | Kazanan Model | Ölçülen Kanıt & Ayar | Mevcut Kodumuzdaki Durum |
  | --- | --- | --- | --- |
  | **Uzamsal Yerleşim** (*"kırmızı küp mavi kürenin üstünde, yeşil piramidin solunda"*) | **FLUX 3-K Fast (16 adım)** | **8/8 (%100)** doğru vs Qwen 2.1 **2/8** (Fast = Full kadar doğru, 6× hızlı!) | Mevcut (`flux3_klein`), ama BFL `table` şeması eksik |
  | **Eller & 5 Parmak (Üstten Çekim)** | **FLUX 3-K Full (50 adım, CFG 3.5)** | **8/8** doğru iki el & 5 parmak vs Qwen 2.1'de 3/8 karede 3. el/bozulma | Mevcut (`base-bf16`), ama varsayılan değil |
  | **Ürün / Yemek / Prop & Kalabalık Sahne** | **FLUX 3-K Fast / Full** | En gerçekçi malzeme, yansıma ve doğal prop zenginliği | Mevcut |
  | **Karakter Turnaround (Asset Sheet!)** | **Qwen-Image 2.1 Full (40 adım, CFG 4)** | Ön/yan/arka görünümlerde çanta, kemer, kıyafet **en tutarlı** (FLUX 3-K line-art çizmeye eğilimli) | **YOK!** (Bizde sadece eski `Qwen-Edit 2511` var) |
  | **Fotogerçekçi Karakter Portresi** | **Qwen-Image 2.1 Full** | Gerçek cilt dokusu + tam kadraj (FLUX 3-K 8/8 portrede ağzı kadrajdan kesti!) | **YOK!** |
  | **360° Oda + Sıfır Kaymalı Açı Değişimi** | **Qwen-Image 2.1 + `QI2.1_AnyAngle` + `360 Outpaint` + `MoGe 3`** | `KSampler(steps=25, cfg=1.0, euler, simple)` — `"Change the camera angle from <image2> to <image1>."` | **YOK!** |
  | **Hızlı Taslak / Açı Döndürme / 8-Shot Devam** | **Qwen-Edit 2509/2511 + `Lightning 4-step` + `next-scene` LoRA** | 20 adım → **4 adım (5× hız!)**; tek kareden 8 sinematik devam karesi (`What's Next`) | `qwen_edit` 20 adımda sabit; Lightning & `next-scene` eksik |
  | **Kutu & Tipografi Yerleşimli Grafik / Etiket** | **MOSS-Image (Apache-2.0)** veya **Ideogram 4.0** | Native JSON kutu (`abs_centralized yxyx`), gated değil, 13 GB (L4 uyumlu) | **YOK!** |
  | **Şeffaf Asset Kesimi & Gerçek Doku Upscale** | **BiRefNet (0.44 GB, MIT)** & **SeedVR2 3B (3.96 GB, Apache-2.0)** | RealESRGAN'ın plastikleştirmesi yerine difüzyon tabanlı foto & video restorasyon | `flux3_klein`/`qwen_edit` hâlâ eski `RealESRGAN_x4plus` kullanıyor! |

- **Nasıl yapılmalı?**
  - `src/studio/adapters/qwen_edit/` içine `Lightning-4steps` ve `lovis93/next-scene-qwen-image-lora-2509` LoRA'ları + `qwen_image_edit_2511_int8` (daha hafif INT8 profili) eklenir.
  - Yeni `qwen_image21` adaptörü (`Comfy-Org/Qwen-Image-2.1` + `TextEncodeQwenImage21` + `QI2.1_AnyAngle` + `360 Panorama Outpaint` + `MoGe 3`) ve yardımcı çekirdek workflow'lar (`remove-bg` BiRefNet, `upscale`/`upscale-video` SeedVR2 3B, `sam3-mask` SAM 3.1, `moss-image`) eklenir.
- **Kaynaklar:** `Keys-Wasserman/Imagination-Studio` (`docs/picture-shootout.md`), `neuregex/freefield` (`README.md` L166–179, `apps/{angles,shots,zooms,whats-next,moss-image,remove-bg,upscale}`), `nomadoor/ComfyUI-Panorama-Stickers` (`example_workflows/qwen-image-2.1-*.json`), `codyclack/opensfield`, `roadmaus/ComfyUI-Continuity`.

---

## 3. Video Üretimi, Blender Graybox ve 3D/360° Sahne Mimarisi

### 3.1. `src/studio/adapters/ltx25/graph.py` Kritik Hata Düzeltmesi (`previz2shot` + `FreeField` + `PaintAPlate`)

- **Ne yapılmalı?**
  Mevcut `src/studio/adapters/ltx25/graph.py` üzerinde **5 cerrahi düzeltme** yapılmalıdır:
  1. **`two_stage=True` kontrol modunda Stage-2 IC-LoRA ve Graybox kılavuzunu koru.**
  2. **Çoklu anahtar kare (`keyframes: list[tuple[int, str]]`, ör. `frame 0, 64, 112, -1`) çivileme ekle.**
  3. **`VAEDecodeTiled` varsayılanını `temporal_size=128, temporal_overlap=32` yap.**
  4. **Sabit `CONTROL_STRENGTH = 1.0` ve `strength_model = 1.0` yerine IC-LoRA'ya özel parametrik güç tanımla.**
  5. **`FLF2V` son-kare gücünü ürün videoları için `0.9` seçeneğine aç ve tüm LTX kenar boyutlarını zorunlu 64-katı doğrula.**
- **Neden yapılmalı? (Mevcut kodda neden değişiklik gerekiyor?)**
  - `src/studio/adapters/ltx25/graph.py` L21'deki kendi notumuzda *"Layout-To-Render'in resmi iş akışı kapalı depoda olduğu için okunamadı"* yazıyordu. `MVOlekhno/previz2shot/workflows/ltx25_l2r_twostage_kf_api.json` içinden **gerçek resmi Lightricks 2-aşamalı grafı** çıktı:
    - Bizim L167–172'de Stage 2 çıplak model (`["1", 0]`) ile graybox videosuz 3 adım atıyordu → **bu yüzden Blender geometrisi ve ürün dokusu HD büyütmede yumuşayıp kayıyordu!**
    - Resmi graf Stage 2'de de **`LTXICLoRALoaderModelOnly`** (node `"2"`) + graybox videosu (`node "34"`, `latent_downscale_factor=1.0`) + **ara anahtar kareleri (`frame_idx = -1, 64, 112`, düğümler `"35"`, `"s2kg0"`, `"s2kg1"`)** yeniden uyguluyor!
  - Bizim L109'daki `temporal_size=64, temporal_overlap=16` ayarı: `PaintAPlate` ölçümüne göre 64-karelik dilimleme **56. karede 0.32 stop parlaklık sıçraması (flicker)** üretiyor; **`128 / 32`** bu hatayı **0.07 stop** (gözle görülmez) seviyesine indiriyor (`previz2shot` da `128 / 32` kullanıyor!).
  - Bizim L43 & L119'daki sabit `1.0` güç: `FreeField` H100 deneyinde (`mixed-media`, Run 20261023-131909) `Union-Control` LoRA'sı `1.0` gücünde 1. saniyeden sonra stili kaybedip fotoreale döndü; **`0.7` gücü** son kareye kadar stili kilitledi. Tersine `PaintAPlate` `LTX25_Ripple_v11` için **`1.35`** gücünde en temiz sonucu aldı.
  - `Open Ads Studio` (`PLAYBOOK.md` L154, L158): `FLF2V` son kare gücü `0.7 → 0.9` ürün SSIM'ini `0.855 → 0.897` yükseltti; 64'ün katı olmayan `720` genişlik sessizce `704`'e yuvarlanıp maske hizalamasını bozdu!
- **Nasıl yapılmalı?**
  - `ltx25/graph.py` `build_graph()` imzasına `control_lora_strength: float = 1.0`, `control_guide_strength: float = 1.0`, `end_guide_strength: float = 0.9`, `keyframes: list[dict] | None = None` (`[{"frame_idx": 64, "image": "kf64.png"}, ...]`) eklenir.
  - Stage 2 `control` dalında `["50", 0]` (IC-LoRA yüklü model) korunur; `LTXVAddGuide` / `LTXAddVideoICLoRAGuide` düğümü `latent_downscale_factor = 1.0` ile graybox videosunu ve tüm `keyframes` listesini tekrar bağlar.
  - `tail` sabiti `{"tile_size": 512, "overlap": 64, "temporal_size": 128, "temporal_overlap": 32}` yapılır.
- **Kaynaklar:** `MVOlekhno/previz2shot` (`workflows/ltx25_l2r_twostage_kf_api.json`), `AInVFX/ainvfx-paintaplate` (`tools/build_workflows.py` L370–460), `neuregex/freefield` (`docs/lab-runs.md` L24, `apps/mixed-media/app.json`), `jhoard/open-ads-studio` (`docs/PLAYBOOK.md` L154–158).

---

### 3.2. Mevcut LTX-2.5 Yığınına Sadece Küçük LoRA'larla Eklenecek 7 Yeni Süper Güç

- **Ne yapılmalı?**
  Mevcut `src/studio/adapters/ltx25/manifest.json` zaten 39 GB'lık LTX-2.5 22B ana ağırlığını (`ltx-2.5-22b-distilled-transformer-comfy-int8-convrot`, `gemma4-12b`, video/audio VAE, spatial/temporal upscaler) indiriyor. Üzerine **yalnızca 0.33–1.31 GB'lık 7 IC-LoRA** (ve `Lightricks/ComfyUI-LTXVideo` commit `44c8a36` düğümü) bağlanarak 7 tam stüdyo modu açılmalıdır:

  | Yeni Mod | HuggingFace Deposu & Dosya | Boyut | Kalibre Güç & Kural | Kullanım Alanı |
  | --- | --- | ---: | --- | --- |
  | **1. `ic_ingredients` (`Genjutsu`)** | `Lightricks/LTX-2.5-22b-IC-LoRA-Ingredients` → `ltx-2.5-22b-ic-lora-ingredients-0.9.safetensors` | 1.31 GB | `1.0` (`RepeatImageBatch` ile sheet tüm karelere kılavuz, **ilk kare yapılmaz!**) | **Tek Asset Sheet'ten (karakter+ürün+mekân yan yana) tutarlı sesli video!** (`scene_builder.py` L92'de `ltx25.native_ref = True` açılır!) |
  | **2. `ic_ripple` (Frame-1 Edit Yayılımı)** | `WepeNerd/LTX-Ripple` → `LTX25_Ripple_v11.safetensors` | 0.65 GB | **`1.35`** (referans = `[edited_frame_0, original_frames_1..N]`, `euler`, `BasicScheduler 8 steps`) | Videonun 1. karesini FLUX 3 Klein ile düzelt/ışıkla → tüm videoya doğal yay! |
  | **3. `ic_union_control` (Canny/Depth/Pose)** | `Lightricks/LTX-2.3-22b-IC-LoRA-Union-Control` → `ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors` | 0.65 GB | **`0.7`** (**gated değil!** Çekirdek `Canny` düğümüyle çalışır, harici annotator gerektirmez) | Stilize video (`mixed-media`) veya Blender kenar/derinlik kilitli üretim |
  | **4. `ic_in_outpaint` (Reframe & Silme)** | `Lightricks/LTX-2.3-22b-IC-LoRA-In-Outpainting` → `ltx-2.3-22b-ic-lora-in-outpainting-0.9.safetensors` | 1.31 GB | `1.0` + `erased_blocks` (**32 px blok maskesi**, silinen objenin adını promptta ASLA yazma!) | Yatay (16:9) Etsy videosunu dikey (9:16) Reels'e boyayarak dönüştürme + video içi nesne silme |
  | **5. `ic_clean_plate`** | `Lightricks/LTX-2.5-22b-IC-LoRA-Clean-Plate` → `ltx-2.5-22b-ic-lora-clean-plate-1.0.safetensors` | 0.33 GB | `1.0` (yalnız boş sahneyi tarif et) | Videodaki istenmeyen insan/hareketli objeleri temizleme |
  | **6. `ic_day_to_night`** | `Lightricks/LTX-2.5-22b-IC-LoRA-Day-To-Night` → `ltx-2.5-22b-ic-lora-day-to-night-0.9.safetensors` | 0.33 GB | `1.0` (768×448, 97 karede eğitilmiş) | Gündüz çekilmiş ürün/mekân klibini sıcak gece/mum ışığına çevirme |
  | **7. `ic_sdr_to_hdr`** | `Lightricks/LTX-2.5-22b-IC-LoRA-SDR-To-HDR` → `...-1.0.safetensors` + `scene-emb.safetensors` | 1.32 GB | Text encoder gerekmez (`scene-emb` kullanılır) + `Keep Black` + `HDR Match` + `128/32` tile | 10-bit HLG / ACES EXR sinema mastering |

- **Tek Grafta `FLUX 3 Klein → LTX-2.5` Zinciri (`FreeField` `morph` & `cinema-video`):**
  - FreeField'ın `morph` uygulaması, kimliği bozan 11 ayrı 480p Wan efekt LoRA'sını tek bir birleşik grafla değiştirdi: Aynı ComfyUI grafı içinde FLUX 3 Klein ilk veya son kareyi üretip tensörü disk sıkıştırması olmadan doğrudan LTX-2.5'e (`i2v` veya `flf2v` + `joyfox/LTX-2.3-Transition-LORA`) aktarıyor (**8/9 kimlik sadakati**, 128 sn H100).
- **Kaynaklar:** `neuregex/freefield` (`apps/{genjutsu,mixed-media,reframe,vfx-clean-plate,vfx-day-to-night,sdr-hdr,morph,cinema-video}/`), `AInVFX/ainvfx-paintaplate` (`tools/build_workflows.py` L308–461).

---

### 3.3. Blender Graybox, 3D Previs, 360° `Panorama-Stickers` ve `@` Etiketleme Mimarisi

- **Ne yapılmalı?**
  Kullanıcının 4. ve 5. adımı (*"sahneleri graybox ile modellemek + taglarla eşleyip promptlarla canlandırmak"*) için 4 açık kaynak mimarinin en güçlü parçaları birleştirilmelidir:
  1. **360° Oda + `Pose Handoff` + `PanoramaSeamPrep` (`nomadoor/ComfyUI-Panorama-Stickers`, 🏆 \$10.000 Best Overall, MIT):**
     - **Mimari (`CONTEXT.md`):** Sahne iki katmandır: **Sky** (sonsuzdaki 360° equirectangular oda — sadece kamera dönüşü etkiler) ve **World** (gerçek 3D derinlikteki `.ply`/`.glb` Blender ürünleri & sticker'lar — kamera kayınca gerçek paralaks verir).
     - **`Pose Handoff` (`cutout.py`):** Perspektif kameranın `(yaw, pitch, roll, h_fov, v_fov)` matrisi `sticker_state` olarak kaydedilir; kesit AI ile düzenlenip küreye geri projekte edildiğinde **0.00° açı sapması** garantilenir!
     - **`PanoramaSeamPrep` (`seam_prep.py` L115–125):** 360° panoramanın kenar dikişini yok etmek için görseli yatayda ikiye katlayıp `width // 2` kaydırır (dikişi tam ortaya getirir), ortaya 64 px yumuşak şerit maske koyar (`blur=10px`), sadece o şeridi inpaint edip geri kaydırır.
     - **3D + `MoGe 3` + `Qwen-Image 2.1` Reçetesi:**
       - `360 Outpaint`: `#00ff00` yeşil dolgu + `qwen_image_2_1_360_panorama_outpaint_lora_v0_1.safetensors` (`0.8`) + `"Fill the green areas to complete a seamless 360° equirectangular panorama."`
       - `AnyAngle`: `MoGe 3` (`moge_3_vitg_fp16.safetensors`, `resolution_level=9`, `refine_steps=3`) 2D fotoyu yeni açıya `#949494` gri fonda re-projekte eder (`<image1>`), orijinal foto `<image2>`, `QI2.1_AnyAngle.safetensors` (`1.0`), prompt: `"Change the camera angle from <image2> to <image1>."`
       - `3D Ürün Kaynaştırma`: `"Blend the [ürün] naturally into the scene. Match its lighting, shadows, colors, and art style to the surrounding background, and add a soft shadow on the ground beneath it."`
  2. **Blender Köprüleri (`previz2shot` + `obaidiDev/openfield` + `Imagination Studio`):**
     - `MVOlekhno/previz2shot/addon/previz2shot/`: Blender 4.2+ tek tık gri playblast → ComfyUI → VSE geri aktarım.
     - `obaidiDev/openfield` (GPL-3.0): Resmi Higgsfield Blender eklentisinin wire protokolünü (`fnf_sdk-0.25.0`, `:8745`) saf Python stdlib ile yerel ComfyUI'a yönlendiren gateway.
     - `Keys-Wasserman/Imagination-Studio/app/motion_templates/blender_import_{camera,pose,scene}.py`: Çözülmüş kamera hareketlerini/pozları Bezier f-curve keyframe olarak Blender'a aktaran Apache-2.0 betikler.
     - `navarisun1982/comfyui-motion-previs-studio` (MIT, 468 test): 60 FPS tarayıcı 3D sahnesi + 200+ GLB + Mixamo + `TRELLIS.2`/`Hunyuan3D` ile \$0 krediyle sahne bloklama.
  3. **`@ Elements` Çoklu-Açı Varlık Modeli (`codyclack/opensfield/app/assets.py` & `roadmaus/ComfyUI-Continuity`):**
     - `opensfield` deseni: Her varlık (`Character`, `Prop`, `Location`, `Style`, `Product`) birden fazla açı görseli (`images[]`) + `Protect Mask` tutar; araca bağlanırken `uploads/`'a kopyalanarak graf motorunu kütüphaneden tamamen bağımsız tutar.
     - `Continuity` deseni (`creator/blockout.py`): Tarayıcıda kutularla 3D sahne bloklama (CPU `libx264`, GPU kuyruğunu kilitlemez, yanında JSON sahne sidecar'ı saklar) + Pre-Stage (dokunulmamış ilk kareyi tekrar render etmez) + `@karakter @ürün @oda` söz dizimi.
- **Kaynaklar:** `nomadoor/ComfyUI-Panorama-Stickers`, `MVOlekhno/previz2shot`, `obaidiDev/openfield`, `navarisun1982/comfyui-motion-previs-studio`, `roadmaus/ComfyUI-Continuity`, `codyclack/opensfield`, `Alvinvision/360-Scout-to-Film-Consistency`.

---

### 3.4. Ticari Güvenli (Etsy ABD/AB) Video Reshoot, Karakter Değişimi & Post-VFX Ritim

- **Ne yapılmalı?**
  `MiniMax-H3` (ABD/AB/UK ticari yasağı) ve `Cameraman_v2` (non-commercial) yerine tüm ticari Etsy video akışları şu 4 açık ağırlıklı ticari-serbest çözüme dayandırılmalıdır:
  1. **Ticari Güvenli Video Reshoot (`Tekholms-LW/ReAngle`, Apache-2.0):**
     - `Video Depth Anything Small` (**⚠️ yalnız `Small` Apache-2.0'dır; Base ve Large CC-BY-NC ticari yasaktır!**) ile tüm klibin derinliğini çıkarır → z-buffered 3D kamera yolu re-projeksiyonu → **Arka-Plan Duyarlı Boşluk Doldurma** (yeni açılan boşlukları asla ön plandaki üründen değil, uzak arka plandan doldurur!) → **LTX-2.5 + `Layout-To-Render` IC-LoRA** (16 GB kartta `unsloth/LTX-2.5-GGUF Q4_K_M` bile destekler!) → uzun kliplerde her yeni parça **orijinal videonun re-projekte karesine yeniden çapalanır** + LAB renk eşlemesi yapılır (sıfır birikimli kayma!).
  2. **4D Reshoot + Fiziksel Camera FX (`itsmetamike/reshoot-4d`):**
     - 4D sahne yakalama + ComfyUI içinde 4D kamera editörü + LTX fotogerçekçi geçiş + fiziksel post-FX (**f-stop alan derinliği, rack focus, 180° shutter-angle motion blur, RIFE**).
  3. **Follow-Cam Karakter Değişimi + Otomatik QC (`lucataco/open-source-higgsfield` — *Body Double*, Apache-2.0, %100 çekirdek düğüm!):**
     - Geniş çekimde küçük kalan karakterde AI yüzü bozar. `Body Double`, SAM 3.1 ile karakteri takip edip **sanal follow-cam kırpmasıyla** model çözünürlüğünü tam doldurur, ilk kareyi FLUX 3 Klein ile boyar, **81 karelik SCAIL-2 parçaları (5 kare örtüşme) + `qc.py` (dikiş oranı & arka plan kayması ölçümü — kötü parçayı otomatik yeniden çeker!)** çalıştırıp **yalnız karakteri dokunulmamış 1080p/4K sahneye geri yapıştırır!**
  4. **Ticari Serbest Kamera & Hareket Kontrolü + Post-VFX Ritim:**
     - **Wan 2.2 Fun Camera** (`Comfy-Org/Wan_2.2_ComfyUI_Repackaged`, Apache-2.0): pan/zoom/orbit/roll hız kontrolü.
     - **Wan Animate 2** (`Comfy-Org/Wan-Animate-2`, Apache-2.0): rehber videodan hareket aktarımı.
     - **Post-VFX Reklam Ritmi (`Open Ads Studio` `scripts/post-vfx.ts`):** AI'ı gereksiz yere uzun hareketlendirmek yerine FLF2V ürün klibinin ilk karesini `0.6 sn`, son karesini `0.8 sn` dondurup FFmpeg ile pürüzsüz `%100 → %108` dijital push-in ekle.
- **Kaynaklar:** `Tekholms-LW/ReAngle`, `itsmetamike/reshoot-4d`, `lucataco/open-source-higgsfield` (`bodydouble/{graphs,plan,qc,runner}.py`), `neuregex/freefield` (`apps/{camera-moves,motion-transfer}`), `jhoard/open-ads-studio` (`docs/PLAYBOOK.md` L75).

---

## 4. Higgsfield Asset Standartları, Prompt Mühendisliği ve 733 GPU Deneyinin 15 Altın Kuralı

### 4.1. Resmi Higgsfield AI İç Mimarisi (`higgsfield-ai/skills`, MIT)

Higgsfield'ın kendi yayınladığı MIT lisanslı `higgsfield-ai/skills` deposundan (commit `2700040`) çıkarılan üretim taksonomisi ve kuralları:
- **10 Product Photoshoot Modu (`higgsfield-product-photoshoot/SKILL.md`):** `product_shot`, `lifestyle_scene`, `closeup_product_with_person`, `moodboard_pin` (2:3), `hero_banner`, `social_carousel` (3–10 bağlantılı slayt, görsel sistem kilitli), `ad_creative_pack`, `virtual_model_tryout`, `conceptual_product`, `restyle` — tümünde **`2k`** standart.
- **13 Marketplace / Etsy Kart Şablonu (`higgsfield-marketplace-cards/SKILL.md`):**
  - *Ana & İkincil 6'lı Paket:* `main_image`, `infographic`, `multi_angle`, `detail_shot`, `lifestyle`, `whats_in_box`.
  - *7 A+ Modülü:* `aplus_hero_banner`, `aplus_pain_points`, `aplus_features`, `aplus_ingredients`, `aplus_efficacy`, `aplus_how_to_use`, `aplus_endorsement`.
- **9 Marketing Studio Video Modu:** `ugc`, `ugc_how_to`, `ugc_unboxing`, `product_showcase`, `product_review`, `tv_spot`, `wild_card`, `ugc_virtual_try_on`, `virtual_try_on`.
- **Resmi Soul ID Fotoğraf Rehberi (`higgsfield-soul-id/references/photo-guide.md`):** Minimum 5, maksimum 20, **ideal 8–12 fotoğraf**; ≥1024×1024; tek kişi, gözler net, güneş gözlüğü/şapka/ağır filtre/grup fotosu/aynı poz tekrarı YOK; mutlaka ön + sol 3/4 + sağ 3/4 + hafif üst/alt + çeşitli ışık/mesafe (portre + omuz + tam boy).
- **Resmi Prompt Mühendisliği (`higgsfield-generate/references/prompt-engineering.md`):**
  1. **`< 200 token` limiti:** Aşırı uzun promptlar difüzyon modellerini bozar.
  2. **Delta Prompting (Image-to-Image):** Referans görsel varken görseli baştan tarif etme — **yalnızca neyin değişeceğini yaz!**
  3. **Motion-Only Prompting (Image-to-Video):** İlk kare sabit; statik sahneyi baştan yazma — **yalnızca kamera ve obje hareketini fiillerle yaz!**
  4. **Pozitif İfade:** Çoğu modern/damıtılmış model (`CFG 1`) `negative_prompt`'u yok sayar; `"no blur"` yerine `"tack sharp"`, `"no people"` yerine `"uninhabited landscape"` yaz.

### 4.2. Master Sheet & Asset Kütüphanesi Altın Standartları (`higgsfield_asset_standartlari_rehberi`)

1. **Sıfır Arka Plan / Işık Sızması (`Zero Bleed`):**
   - Karakterler ve izole objeler **ASLA** pencere/oda/taş masa fonunda bırakılmaz.
   - **Karakter Master Sheet:** `16:9` (`1536×864`), **`#3a3a3c` koyu nötr gri fon**, 3 dikey sütun — Sol (%38–40): hafif açılı göğüs-üstü portre (doğal yüz asimetrisi + net göz içi catchlight); Orta: Tam Boy Ön rahat A-pose; Sağ: Tam Boy Arka aynalanmış A-pose.
   - **İzole Prop/Obje:** Her obje **tek başına** (birleşik dekor yok!), düz mat `#DCDCDC` veya `#3a3a3c` fonda 2–3 açı (ön / 3/4 / üstten).
   - **Ortam (Location):** Gerçek mimari ve temiz doğal ışıkla ama **0 insan, 0 ürün, 0 geçici prop** — her oda için 3 tutarlı açı (`wide`, `angle_45`, `top_down`) veya `Qwen-Image 2.1` ile tek 360° equirectangular oda.
2. **"Piano Test" (Baz Kıyafet Sadeliği):** Baz karakterde karmaşık desen, yazı, logo veya çoklu takı olmaz (model kıyafeti çözmeye çalışırken yüz tutarlılığından çalar).
3. **`prefer_single_view` Kuralı:** 3-sütunlu Master Sheet video referansı (`LTX-2.5 Ingredients`) için mükemmeldir; ancak **FLUX 3 fotoğraf sahnesinde** tek karede 3-panel kolaj vermek bölünmüş ekran sızdırır — fotoğraf üretiminde otomatik kırpılmış tekil açı (`face_closeup`, `front`, `hero_view`) gönderilmelidir.
4. **9:16 Dikey Video Güvenli Alanı (Reels / TikTok / Etsy Video):** Metin, fiyat ve rozet daima **üst `%14`**, **alt `%35`** ve **sağ/sol `%6`** alanın dışında kalır.

### 4.3. 733 Gerçek H100/L40S GPU Deneyinden Çıkan 15 Doğrulanmış Üretim Kuralı (`freefield/docs/lab-runs.md` + `paintaplate`)

| # | Kural | GPU Deney Kanıtı |
| --- | --- | --- |
| **1** | **Kamera adı değil, optik görünüm yaz!** | `FreeField` Run 20261020/24 (`cinema-studio`): `"shot on ARRI Alexa 35"` yazmak kadrajın içine **fiziksel kamera çizdirdi** (`"no camera in frame"` bile durdurmadı!). Çözüm (`open-higgsfield-ai` MIT sözlüğü): *"the rich detail and fine grain of large-format 70mm film"*, *"subtle anamorphic oval bokeh and horizontal flares"*. |
| **2** | **Çoklu referans en az `1.0 MP` olmalı** | `FreeField` Run 16–17 (`moodboard`, `character-3`): `0.5 MP` referanslarla stil aktarımı çöktü; **`1.0 MP` + promptta önce stil/ışık sonra sahne** yazınca çalıştı. |
| **3** | **Yeni kadrajda boş latent, aynı açıda kaynak latent** | `FreeField` Run 16–18 (`photodump`): Kaynak latent ile başlamak 4 kareden 2–4'ünde eski pozu kilitli bıraktı. Yeni açı/kadraj için **`EmptyFlux2LatentImage`** şart; aynı açıyı korumak için kaynak latent + maske + `ImageCompositeMasked` şart. |
| **4** | **Outpaint'te düz gri yerine bulanık tuval** | `FreeField` Run 07–08 (`expand-image`): Düz gri padding gri çerçeve çizdirdi; gerilmiş `ImageBlur(31, sigma=10)` tuval sorunu sıfırladı. |
| **5** | **Marka logosu halüsinasyon temizliği** | `FreeField` Run 10–12: Modeller promptta yokken Adidas 3 çizgi, Nike swoosh ve Ferrari logosu uydurdu; **`whats-next` arabanın şeklinden logoyu geri çizdi**. Etsy telif güvenliği için temel asset'lerde önce temizlik geçişi şart. |
| **6** | **Ürün videosunda Gemma Enhancer KAPALI, insan yüzünde AÇIK** | `FreeField` `tplx-*` & Run 19 (`cinema-video`): Ürün reklamlarında Gemma enhancer açıkken kamera/ürün oynadı; insan portreli sinematik çekimde açıkken yüz daha iyi tutuldu. |
| **7** | **LTX-2.5'te 1 klip = 1 kamera hareketi** | `FreeField` Run 19: *"crane down, then arc right"* sadece arc yaptı; *"tracking, then whip pan"* ters çıktı. Çoklu hareket için Blender kamera + `Layout-To-Render` veya 2 ayrı klip gerekir. |
| **8** | **Silme / Clean-Plate promptunda silinen objeyi ASLA yazma** | `PaintAPlate` `erasePrompt` & `FreeField` `vfx-clean-plate`: `"remove the umbrella"` demek şemsiyeyi geri çizdiriyor; sadece arkasında kalan boş arka plan tarif edilir (+ `32px` blok maske!). |
| **9** | **IC-LoRA gücü modele özel kalibre edilir** | `LTX Union-Control = 0.7` (1.0'da 1. sn sonra stil düşer), `Layout/Ingredients = 1.0`, `LTX-Ripple = 1.35`, `FLF2V last_frame = 0.9`. |
| **10** | **`VAEDecodeTiled` `128 / 32` zorunludur** | `PaintAPlate` (2 Kasım): `64`-karelik tile 56. karede 0.32 stop flicker yaptı; **`temporal_size=128, overlap=32`** flicker'ı 0.07 stopa düşürdü. |
| **11** | **Çalışma çözünürlüğü max 2K (`1920×1088`), LTX 64-katı** | `PaintAPlate` (3 Kasım): 4K video plate 32–40 GB GPU'da 30+ dk takıldı; 2K (`1920×1088`) tüm kartlarda stabil. `Open Ads Studio`: LTX genişlik/yükseklik 64'ün katı olmazsa sessiz kırpma maskeyi kaydırır. |
| **12** | **`NVFP4` yalnız Blackwell GPU'da çalışır** | `FreeField` `h3-*`: `nvfp4` ağırlıklar RTX 50xx/B200 ister; Colab L4/A100/L40S için **`int8_convrot`** şart. |
| **13** | **6-Kesit Storyboard (`Shot Board`) kuralı** | `kyungmin-cho/shot-board`: Önce 1 mükemmel **Hero Frame** üretip onayla, sonra diğer 5 kesiti (`establishing`, `medium`, `close-up`, `over-shoulder`, `insert`, `low-angle`) o kareden referans edit ile türet. |
| **14** | **Çoklu-Klip Drift Koruması (`Continuity` & `ReAngle`)** | Her devam klibi bir öncekinden daha parlak/sert çıkar; yeni klipleri yalnız son AI karesine değil orijinal referansa/re-projeksiyona çapala ve LAB renk eşle. |
| **15** | **ComfyUI 0.42 Native `TrainLoraNode` ile Soul ID** | `FreeField` `README.md` L188–191: Harici `kohya`/`ai-toolkit` olmadan 10–20 foto → `VAEEncode` → `TrainLoraNode` (FLUX 3 Klein) → `SaveLoRA` ile doğrudan ComfyUI içinde Soul ID / Product LoRA eğitilebilir. |

#### Cinema Studio 4.0 Doğrulanmış Optik Sözlüğü (`freefield/apps/cinema-video/app.json`, MIT — 33 Hareket + Optik Görünümler)
- **6 Kamera Görünümü:** `the crisp, clean detail of 8K digital cinema` · `the full-frame digital cinema look, natural and smooth` · `the rich detail and fine grain of large-format 70mm film` · `the polished Super 35 digital studio look` · `the soft, grainy texture of 16mm film` · `the smooth, wide-latitude large-format digital look`.
- **11 Lens Optiği (Seçme):** `clean, sharp modern rendering` · `extreme macro detail` · `warm-toned cinematic rendering` · `subtle anamorphic oval bokeh and horizontal flares` · `the warm, slightly soft rendering of 1970s cinema glass` · `a halation glow around the highlights` · `tilt-shift selective focus` · `ultra-sharp clinical detail`.
- **3 Diyafram:** `aperture f/1.4, shallow depth of field, creamy bokeh` · `aperture f/4, balanced depth of field` · `aperture f/11, deep focus clarity, sharp foreground to background`.
- **9 Işık Kurulumu:** `soft daylight from a single window at the side` · `lit only by practical lamps visible in the scene` · `two soft lights crossing from opposite sides` · `a strong light behind the subject, a glowing rim and flare` · `low-key lighting, mostly shadow, one small key light` · `a hard light falling from straight above` · `the subject in silhouette against a bright background`.
- **33 Kamera Hareketi (1 klip = 1 hareket):** `Static` · `Dolly in/out` · `Slow zoom in/out` · `Crash zoom` · `Dolly zoom` · `Pan left/right` · `Whip pan` · `Tilt up/down` · `Truck left/right` · `Slider left/right` · `Arc left/right` · `Pedestal up/down` · `Crane up/down` · `Tracking` · `Side tracking` · `Handheld` · `POV` · `Snorricam` · `Robot arm` · `Rack focus` · `Drone orbit` · `Aerial pullback` · `Helicopter shot` · `Bullet time`.

---

## 5. Altyapı, Performans, VRAM Haritası ve Colab Kredi (CU) Optimizasyonu

### 5.1. Google Colab GPU / CU Yönlendirme Matrisi & Gerçek Ölçülmüş VRAM Haritası

Colab'da **1 CU ≈ \$0,10** olduğu için en büyük tasarruf doğru işi doğru GPU'ya göndermektir (`optimizasyon_arastirmasi` + `freefield/docs/vram-map.md`):

| GPU | Mimari | VRAM | Bant Genişliği | Donanımsal FP8 | OptiX RT | ~CU / Saat | En Verimli İşler |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **CPU High-RAM** | x86 | 0 GB | — | Yok | Yok | ~0,07–0,14 | CPU VFX (`compositing.py`), FFmpeg basit işler, CI doğrulama |
| **T4** | Turing (`sm_75`) | 16 GB | 320 GB/s | Yok | 1. Nesil | ~1,6–1,8 | FFmpeg `h264_nvenc`, hafif Blender, SAM, Nunchaku INT4 |
| **L4** *(F/P Kralı)* | **Ada (`sm_89`)** | **24 GB** | 300 GB/s | **VAR (Native!)** | **3. Nesil (58 RT)** | **~3,0–4,8** | **FLUX 3 Klein INT8 (11 GB)**, **MOSS-Image (13 GB)**, **BiRefNet (5 GB)**, **MoGe 2/3 (6.6 GB)**, **SeedVR2 foto (6.5 GB)**, **Krea 2 (19.8 GB)**, **Blender Cycles OptiX**, **Soul ID LoRA** |
| **A100 40/80 GB** | Ampere (`sm_80`) | 40 / 80 GB | 1.55–2.04 TB/s | Yok (emüle) | Yok (CUDA) | ~10,6–15,0 | **LTX-2.5 22B (40.6–46.6 GB pik)**, **FLUX 3 Base BF16 (38 GB)**, **Qwen 2.1 / Qwen-Edit FP8 (29–38 GB)**, **Wan 2.2 / SCAIL-2 / Wan Animate 2 (30–41 GB)**, **SeedVR2 video (26.1 GB)** |
| **H100 80 GB** | Hopper (`sm_90`) | 80 GB | 3.35 TB/s | **VAR (+FP8 Attn)** | Yok | ~18,0+ | Yalnız **10+ kliplik büyük toplu video fabrikaları** (2×–2.8× hızlı → büyük batch'te klip başı CU A100'den düşük) |

**Donanıma Göre Otomatik ComfyUI `--fast` Bayrakları (`src/studio/remote/bootstrap.py`):**
- **L4 (`sm_89`) & H100 (`sm_90`):** `--fast fp16_accumulation fp8_matrix_mult cublas_ops --use-sage-attention` (FP8 modellerde %25–45 bedava hız).
- **A100 (`sm_80`):** `--fast fp16_accumulation cublas_ops --use-sage-attention` (Ampere'de yerel FP8 çekirdeği yok; `int8_convrot` + `bf16` + `fp16_accumulation` %10–20 hız verir).

---

### 5.2. Mevcut Kod Tabanımızda Tespit Edilen 7 Performans Darboğazı

| # | Dosya & Satır | Mevcut Darboğaz | Neden Değişiklik Gerekiyor? | Nasıl Düzeltilmeli? | Beklenen Kazanç |
| --- | --- | --- | --- | --- | --- |
| **1** | `src/studio/remote/media_worker.py` (L657–660, L693) | `SeedVR2` sabit `--blocks_to_swap 16/24` + her klip için yeni alt süreç + `batch=5` | A100 40/80 GB'de bile 16–24 katmanı PCIe'den CPU RAM'e indirip çıkarıyor, her klipte 3B/7B modeli diskten tekrar yüklüyor | VRAM'e göre dinamik `blocks_to_swap` (A100-40/80'de `0`, L4'te `8`) + tek süreçli kalıcı worker + dinamik batch | **2× – 4× hız** |
| **2** | `adapters/{flux3_klein,qwen_edit,flux2_dev}/manifest.json` | Fotoğraf adaptörlerinde `--fast` bayrakları, `Qwen-Edit Lightning (4 adım)` ve `First-Block Cache` yok | Qwen-Edit 20 adım CFG 2.5 ile çalışıyor; L4'ün native FP8 çekirdekleri atıl kalıyor | GPU'ya duyarlı `--fast` + `Qwen-Image-Edit-2509-Lightning-4steps` + `qwen_image_edit_2511_int8` profili | **3× – 6× hız** |
| **3** | `src/studio/remote/blender_render.py` (L204–265) & `blender_setup.py` (L411–435) | Her render pası (`beauty`, `depth`, `mask`, `shadow`) veya varyant için Blender'ı sıfırdan başlatma + CPU `libx264` | BVH ve sahne her pas için baştan kuruluyor; 2 çekirdekli Colab CPU'sunda `libx264` yavaş | Tek Blender sürecinde `Compositor File Output` ile tüm pasları tek renderda al; `depth`/`mask` için `max_bounces=0`; `use_adaptive_sampling=True`; GPU `h264_nvenc` | **2× – 4× hız** |
| **4** | `src/studio/remote/media_worker.py` (L723–744, L956, L1160) | CPU `libx264`, CPU `minterpolate` (60 fps) ve FP32 `SAM 2` | Colab'ın 2 çekirdekli CPU'sunda `minterpolate` 10×–15× yavaş; FP32 SAM gereksiz VRAM/zaman yakar | FFmpeg `h264_nvenc` (`-preset p4`), 60 fps için GPU **`FILM` (`film_net_fp16`, 0.1 GB)** veya `LTX Temporal Upscaler`, SAM için `torch.autocast("cuda", dtype=torch.bfloat16)` | **2× – 15× hız** |
| **5** | `src/studio/remote/bootstrap.py` (L212–260) | Seri `pip_install`, seri `git clone`, seri ağırlık indirme; `minimax_h3/manifest.json` L154–163'te kullanılmayan `rgthree-comfy` & `KJNodes` | Her oturum başında 2–5 dk gereksiz GPU CU boşa akıyor | `uv pip install` + paralel `ThreadPoolExecutor(6)` indirme (`paintaplate/get_models.py` L92 deseni) + `minimax_h3`'ten kullanılmayan 2 custom node'u temizle + `minimax_h3_video_vae_int8_convrot` (5.2→2.81 GB) ekle | **%35 – %55 daha hızlı açılış** |
| **6** | `src/studio/remote/worker.py` (L42–83) | İşler `(çözünürlük, model_varyantı, lora)` anahtarına göre sıralanmıyor | Sürekli LoRA tak-çıkar ve bellek yeniden tahsisi yapılıyor | Toplu iş kuyruğunu `(adapter, profile, lora, width, height)` anahtarına göre grupla | **%20 – %40 batch kazancı** |
| **7** | `src/studio/remote/lora_trainer.py` (L38–42) & `soul_id.py` (L354–373) | Önbelleksiz LoRA eğitimi + varsayılan A100 | L4 24 GB'de 3× ucuza eğitilebilecek Soul ID işi A100'de her epoch'ta latent/text encode tekrarlıyor | `cache_latents_to_disk: true`, `cache_text_embeddings: true`, L4 profili veya ComfyUI 0.42 native `TrainLoraNode` | **%60 – %70 CU tasarrufu** |

---

### 5.3. CU ve Hata Oranını Dramatik Düşüren 5 Yeni Altyapı Mekanizması

1. **SHA-256 İçerik-Hash İş İndeksi (`AInVFX/ainvfx-paintaplate/web/comfy.mjs` L24–40, L121–130 & `logic.mjs` L294–298):**
   - *Ne & Neden?* Aynı proje yeniden açıldığında veya bir parametreyi değiştirip geri aldığında aynı graf GPU'da tekrar çalışıp CU yakmasın.
   - *Nasıl?* Her ComfyUI işine `SHA-256(graph_template_hash + input_files_salt + sorted_semantic_params)` anahtarı üret (`filename_prefix` ve `live_preview` hariç!). Çıktı dosyaları diskte duruyorsa GPU'ya hiç göndermeden **0.01 sn'de** önbellekten döndür.
2. **Yarış Durumsuz OOM Otomatik Kurtarma (`paintaplate/web/comfy.mjs` L45–50, L148–154 vs mevcut `src/studio/remote/comfy.py` L152–156):**
   - *Mevcut kod açığı:* `src/studio/remote/comfy.py` `free()` atıyor ama VRAM'in gerçekten boşalmasını beklemiyor ve OOM'da otomatik retry yapmıyor.
   - *Nasıl?* ComfyUI `POST /free {unload_models: true, free_memory: true}` isteğini **iki prompt arasında** uygular (29 Ekim bug'ı: hemen gönderilen retry yine OOM yedi!). OOM yakalanınca `/free` at → 500 ms arayla `/system_stats` sorgula → `vram_free > vram_total / 2` olunca (max 15 sn) işi 1 kez yeniden gönder. Ayrıca `execution_success` sonrası `/history/{id}` için 100 ms aralıklı `status.completed` beklemesi ekle.
3. **50 MB `taeltx2_3` Canlı Adım Önizlemesi (`paintaplate/get_models.py` L42 & `nodes.py`):**
   - *Ne & Neden?* `Kijai/LTX2.3_comfy :: vae/taeltx2_3.safetensors` (MIT, 50 MB) ile LTX-2.5 henüz 1. ve 3. denoising adımındayken düşük boyutlu WebP önizleme yayını yapılır.
   - *Fayda:* Kamera veya hareket yanlışsa **2. adımda İptal** edip kalan %75 GPU süresini ve CU'yu kurtarırsın!
4. **`MotionGuard` Stage-1 → Stage-2 CPU Kalite Kapısı (`junco3/motion-guard/comfy_nodes/stage_gate.py`, Apache-2.0):**
   - *Ne & Neden?* LTX-2.5 2-aşamalı üretimde ucuz Stage-1 yarı-çözünürlük taslağı bitince CPU'da 3D/kamera referansıyla karşılaştırma yapılır. Taslak `FAIL` ise pahalı Stage-2 HD büyütme aşaması **hiç başlatılmaz** → bozuk klip için 2× CU yakma biter!
5. **0-GPU Çevrimdışı ComfyUI CI Doğrulayıcısı (`neuregex/freefield/tools/comfy_validate.py`, MIT):**
   - *Ne & Neden?* Yeni bir graf/adaptör yazdıktan sonra Colab'da A100 açıp 10 dk model indirip `"wrong input name / node not found"` hatasıyla CU yakmamak için.
   - *Nasıl?* 0-byte sahte `.safetensors` placeholder dosyaları + 64×64 minimal PNG/MP4/WAV üretir, tüm adaptör graflarını ve preset'lerini yerel CPU-only ComfyUI `/prompt` ucuna atıp ComfyUI'ın gerçek şema doğrulayıcısından geçirir ve geçeni anında iptal eder (0 GPU, 0 CU, ~2 dk CI!).

---

## 6. 5 Adımlı Blender + Asset + Graybox + Tag Üretim Hattı (Uçtan Uca Blueprint)

Senin belirlediğin **5 adımlı üretim stratejisinin**, tüm 29 açık kaynak deponun en iyi parçalarıyla birleştirilmiş **sıfır bozulmalı, ticari güvenli (Etsy ABD/AB)** nihai teknik şeması:

```mermaid
flowchart TD
    S1["ADIM 1: Blender 3D Urun Renderi\n(0 CU Mac METAL / L4 OptiX)\nRGB + Alpha + Protect Mask + Depth + Normal"] --> S4
    S2["ADIM 2: Asset Uretimi\nKarakter: Qwen 2.1 Full (#3a3a3c 3-Sutun)\nProp: FLUX 3 Base (#DCDCDC) + BiRefNet\nOda: Qwen 2.1 + 360 Outpaint + SeamPrep"] --> S3["ADIM 3: Asset Sheet ve Temizlik\nMarka Logosu Temizligi + QI2.1_AnyAngle\n@handle + Coklu Aci (_library)"]
    S3 --> S4["ADIM 4: Sahne Yerlesimi (0 Aci Kaymasi)\nBlender Graybox (previz2shot) veya\nPanorama-Stickers (Sky 360 + World 3D + MoGe 3)"]
    S4 --> P1["ADIM 5A: FOTO URETIMI\nFLUX 3 Klein (BFL table + reconcile + 2-Pass 768->Full 0.35)\n+ ImageCompositeMasked Piksel Kilidi"]
    P1 --> P2["CPU VFX Kompozit (0 CU, ms)\nFFT Phase Align + NCC Glyph Paste + Relight Transfer\n+ Seam Push-Pull + Grain Match + ReLight 3-Isik"]
    P2 --> P3["Dogrulama ve Final\nOtomatik SSIM (%99.9) + SameFace TPS\n+ SeedVR2 2x -> Etsy 13-Kart Paketi"]
    S4 --> V1["ADIM 5B: VIDEO URETIMI (Ticari Serbest)\nLTX-2.5 2-Asama (Stage-2 IC-LoRA Korunur)\n+ Coklu Anahtar Kare (0, 64, 112, -1)\n+ Ingredients / Union-Control (0.7) / Ripple (1.35) / FLF2V (0.9)"]
    V1 --> V2["CU Kalkani ve Kalite\ntaeltx2_3 Canli Onizleme + MotionGuard Kapisi\n+ VAEDecodeTiled (128/32) + ReAngle (LTX Reshoot)"]
    V2 --> V3["Post-VFX (Open Ads Studio)\nclip-paste Kare-Kare Koruma + 0.6s/0.8s Hold\n+ %108 Push-In + 9:16 Guvenli Alan -> Etsy/Reels"]
```

| Adım | Model / Araç | GPU & Maliyet | Kalite & Koruma Kapısı |
| --- | --- | --- | --- |
| **1. Blender Ürün Renderları** | Blender V3.1 Tek-Süreçli Çok-Pas (`beauty`, `alpha`, `protect_mask`, `depth`, `normal`) | **Mac METAL (0 CU)** veya L4 OptiX | Matematiksel olarak %100 gerçek puzzle parçaları ve baskı |
| **2. Asset Üretimi** | Karakter: **Qwen-Image 2.1 Full** (`#3a3a3c`); Prop/El: **FLUX 3 Base BF16** (`#DCDCDC`) + **BiRefNet**; Oda: **Qwen 2.1 + 360 Outpaint + `PanoramaSeamPrep`** | L4 (24 GB) / A100 | `Zero Bleed` gri fon, `Piano Test`, sıfır logo temizleme geçişi |
| **3. Asset Sheet & Kütüphane** | `QI2.1_AnyAngle` + `Qwen-Edit Lightning 4-step` + `Shot Board` (6 kesit) + `@ Elements` (`images[]` + `Protect Mask`) | L4 / A100 | `prefer_single_view` (foto için tekil kırpma, video için 3-sütun sheet) |
| **4. Graybox / 3D Sahne** | Blender Graybox (`previz2shot` eklentisi) veya `Panorama-Stickers` (`Pose Handoff` + `MoGe 3`) veya `Continuity` Blockout | **Mac CPU (0 CU)** | Kamera `yaw/pitch/roll/FOV` ve ürün koordinatı matematiksel kilitli |
| **5A. Fotogerçekçi Fotoğraf** | **FLUX 3 Klein** (BFL `table` + `reconcile` + `keep resolution` + 2-Pass `768→Full 0.35`) → CPU `compositing.py` (`FFT Align` + `Open Ads NCC/Tone/Reflection` + `Relight Transfer` + `Seam Field` + `Grain Match`) → **`ReLight`** (0-difüzyon) → **`SeedVR2`** 2× | L4 (11–13 GB) + Mac CPU (**0 CU**) | **Otomatik SSIM %99.9** + Hayalet çift baskı kontrolü + `SameFace` TPS |
| **5B. Sesli Reklam Videosu** | **LTX-2.5 22B** (`Layout-To-Render` 2-Aşama + çoklu keyframe `0,64,112,-1` + `Ingredients` + `Ripple 1.35` + `FLF2V 0.9` + `128/32` tile) + `ReAngle` (LTX Reshoot) + `Body Double` (SCAIL-2) | A100 40/80 GB (veya L4 GGUF) | `taeltx2_3` 2. adım iptal + `MotionGuard` Stage-1→2 kapısı + `clip-paste` SSIM >%99 + `0.6s/0.8s` post-hold & `%108` push-in |

---

## 7. Tam HuggingFace Model & LoRA Kataloğu + Etsy (ABD/AB/UK) Ticari Lisans Denetimi

### 7.1. Katman 1 — Mevcut Adaptörlere Sıfır Yeni Temel Modelle Eklenecekler (Drop-In)

| Bileşen | HuggingFace Deposu → Dosya Yolu | Boyut | Hedef Adaptör | Lisans | Etsy ABD/AB |
| --- | --- | ---: | --- | --- | :---: |
| **LTX-2.5 Ingredients (Asset Sheet→Video)** | `Lightricks/LTX-2.5-22b-IC-LoRA-Ingredients` → `ltx-2.5-22b-ic-lora-ingredients-0.9.safetensors` | 1.31 GB | `ltx25` | LTX-2.x (< \$10M) | ✅ |
| **LTX-2.5 Union Control (Canny/Depth/Pose)** | `Lightricks/LTX-2.3-22b-IC-LoRA-Union-Control` → `ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors` | 0.65 GB | `ltx25` | LTX-2.x (gated değil) | ✅ |
| **LTX-2.5 In-Outpainting (Reframe/Erase)** | `Lightricks/LTX-2.3-22b-IC-LoRA-In-Outpainting` → `ltx-2.3-22b-ic-lora-in-outpainting-0.9.safetensors` | 1.31 GB | `ltx25` | LTX-2.x | ✅ |
| **LTX-2.5 Clean Plate** | `Lightricks/LTX-2.5-22b-IC-LoRA-Clean-Plate` → `ltx-2.5-22b-ic-lora-clean-plate-1.0.safetensors` | 0.33 GB | `ltx25` | LTX-2.x | ✅ |
| **LTX-2.5 Day-To-Night** | `Lightricks/LTX-2.5-22b-IC-LoRA-Day-To-Night` → `ltx-2.5-22b-ic-lora-day-to-night-0.9.safetensors` | 0.33 GB | `ltx25` | LTX-2.x | ✅ |
| **LTX-2.5 SDR-To-HDR** | `Lightricks/LTX-2.5-22b-IC-LoRA-SDR-To-HDR` → `...-1.0.safetensors` + `...-scene-emb.safetensors` | 1.32 GB | `ltx25` | LTX-2.x | ✅ |
| **LTX-2.5 Ripple (Frame-1 Edit Yayılımı)** | `WepeNerd/LTX-Ripple` → `LTX25_Ripple_v11.safetensors` | 0.65 GB | `ltx25` | Açık ağırlık *(kartı kontrol et)* | ⚠️ |
| **LTX Canlı Önizleme Decoder** | `Kijai/LTX2.3_comfy` → `vae/taeltx2_3.safetensors` | 0.05 GB | `ltx25` | **MIT** | ✅ |
| **LTX-2.5 GGUF (16–24 GB L4 Tier)** | `unsloth/LTX-2.5-GGUF` → `ltx-2.5-22b-distilled-Q4_K_M.gguf` (veya Q5/Q8) | ~13–18 GB | `ltx25` | LTX-2.x | ✅ |
| **Qwen-Edit 4-Adım Lightning (5× Hız)** | `lightx2v/Qwen-Image-Lightning` → `Qwen-Image-Edit-2509/Qwen-Image-Edit-2509-Lightning-4steps-V1.0-bf16.safetensors` | 0.85 GB | `qwen_edit` | **Apache-2.0** | ✅ |
| **Qwen-Edit Next-Scene (8-Shot Devam)** | `lovis93/next-scene-qwen-image-lora-2509` → `next-scene_lora-v2-3000.safetensors` | 0.30 GB | `qwen_edit` | **MIT** | ✅ |
| **MediaPipe Yüz Ovali Maskesi** | `Comfy-Org/mediapipe` → `detection/mediapipe_face_fp32.safetensors` | 0.01 GB | `flux3_klein` | **Apache-2.0** | ✅ |
| **FILM 60fps Kare İnterpolasyonu** | `film_net_fp16.safetensors` | 0.10 GB | `media_worker` | **Apache-2.0** | ✅ |

### 7.2. Katman 2 — Yeni Nesil Motorlar & Yardımcı Araçlar

| Motor / Araç | HuggingFace Deposu & Temel Dosyalar | Toplam Boyut | Görevi | Lisans | Etsy ABD/AB |
| --- | --- | ---: | --- | --- | :---: |
| **Qwen-Image 2.1 + AnyAngle + 360 Outpaint** | `Comfy-Org/Qwen-Image-2.1` (`qwen_image_2.1_int8_convrot`, `qwen3vl_8b_int8_convrot`, `qwen_image_2.1_vae_bf16`) + `lilylilith/QI_2.1_AnyAngle` (`QI2.1_AnyAngle.safetensors`) + `nomadoor/qwen-image-2.1-360-panorama-outpaint-lora` | ~18 GB | Portre & Turnaround Asset Sheet (128-render birincisi) + 360° oda + `MoGe 3` ile sıfır kaymalı açı değişimi | **Apache-2.0** | ✅ |
| **BiRefNet** | `Comfy-Org/BiRefNet` → `background_removal/birefnet.safetensors` | 0.44 GB | Foto & video temiz şeffaf arka plan kesimi | **MIT** | ✅ |
| **SeedVR2 3B** | `Comfy-Org/SeedVR2` → `seedvr2_3b_int8_convrot.safetensors` + `seedvr2_ema_vae_fp16.safetensors` | 3.96 GB | RealESRGAN yerine gerçek doku koruyan 2×/4× foto & video upscale | **Apache-2.0** | ✅ |
| **MoGe 2 / MoGe 3** | `Comfy-Org/MoGe` → `geometry_estimation/moge_3_vitg_fp16.safetensors` / `moge_2_vitl_normal_fp16.safetensors` | 0.66–1.2 GB | Tek 2D fotodan gerçek metrik 3D derinlik + yüzey normali | **MIT** | ✅ |
| **SAM 3.1 Multiplex** | `Comfy-Org/sam3.1` → `checkpoints/sam3.1_multiplex_fp16.safetensors` | 1.75 GB | Metin + nokta tek tık ürün maskesi & video nesne takibi | SAM License | ✅ |
| **Video Depth Anything Small** | `depth-anything/Video-Depth-Anything-Small` → `video_depth_anything_vits.pth` | ~0.1 GB | Zamansal tutarlı video derinliği (`ReAngle`) | **Apache-2.0** | ✅ *(Yalnız Small!)* |
| **MOSS-Image** | `Comfy-Org/MOSS-Image` (`moss_image_sft_int8_convrot` + `qwen3.5_9b_w4a8_gptq` + `flux2-vae_small`) | 13.0 GB | Native kutu + metin yerleşimi (gated değil, L4 uyumlu) | **Apache-2.0** | ✅ |
| **Wan 2.2 Fun Camera** | `Comfy-Org/Wan_2.2_ComfyUI_Repackaged` (`wan2.2_fun_camera_{high,low}_noise_14B_fp8_scaled`) | ~33 GB | Kesin pan/zoom/orbit/roll hız kontrollü video | **Apache-2.0** | ✅ |
| **SCAIL-2 & Wan Animate 2** | `Comfy-Org/SCAIL-2` (MIT) & `Comfy-Org/Wan-Animate-2` (Apache-2.0) | 25–29 GB | `Body Double` video karakter değişimi & hareket transferi | **MIT / Apache-2.0** | ✅ |
| **ACE-Step 1.5 XL Turbo** | `audio_ace_step1_5_xl_turbo` (`opensfield`) | ~7 GB | Hızlı telifsiz reklam fon müziği | **Apache-2.0** | ✅ |
| **Hunyuan3D 2.0 / TRELLIS.2** | `3d_hunyuan3d_image_to_model` / `TRELLIS.2` | ~8–12 GB | Tek 2D fotodan 3D `.glb` prop üretimi | Açık ağırlık | ✅ *(kartı kontrol)* |
| **Ideogram 4.0 & Krea 2** | `Comfy-Org/Ideogram-4` & `Comfy-Org/Krea-2` (`krea2_style_reference`) | ~14–19 GB | Tipografi (Ideogram) & stil referansı (Krea 2) | Krea 2 Comm. / Kartı kontrol | ⚠️ |

### 7.3. Etsy (ABD / AB / İngiltere) İçin Kesin Kırmızı Çizgiler (Ticari Kullanım YASAĞI!)

> [!CAUTION]
> Aşağıdaki modeller/sürümler ticari Etsy (ABD/AB/UK) kampanyalarında **KESİNLİKLE KULLANILMAMALIDIR** — her birinin ticari-serbest açık kaynak alternatifi yanındadır:

| Yasaklı / Kısıtlı Bileşen | Lisans Engeli | Ticari-Serbest Birebir Alternatif |
| --- | --- | --- |
| **`MiniMax-H3`** (tüm aile: `fl2va`, `ref2va`, `reshoot`) | Madde V.4: Çıktılar **ABD, AB, İngiltere ve Güney Kore'de** kullanılamaz ve gösterilemez | **LTX-2.5 22B** (`Ingredients` + `Layout-To-Render` + `FLF2V`) + **`ReAngle`** + **Wan 2.2** |
| **`Cseti/LTX2.3-22B_IC-LoRA-Cameraman_v2`** | Model kartı: **"Research only, non-commercial"** | **Blender Kamera + `LTX-2.5 Layout-To-Render`** veya **`Wan 2.2 Fun Camera`** (Apache-2.0) |
| **`Video Depth Anything` Base & Large** | **CC-BY-NC-4.0** (non-commercial) | **`Video Depth Anything Small`** (`video_depth_anything_vits.pth`, **Apache-2.0**) veya **`MoGe 2/3`** (MIT) |
| **`fixed-42/comfyui-sameface` v0.2.0+** | **PolyForm Noncommercial 1.0.0** | **`comfyui-sameface` tag `v0.1.0` / `v0.1.1`** (kalıcı **Apache-2.0**) |
| **`Bria Fibo 2.0`** | Ağırlıklar **non-commercial only** | **FLUX 3 Klein** (BFL `table` JSON) veya **MOSS-Image** (Apache-2.0) |
| **`lightx2v/Minimax-h3-Turbo`** | Model kartında lisans belirtilmemiş (ve H3 zaten bölgesel yasaklı) | LTX-2.5 distilled (8 adım native) + Wan 2.2 `lightx2v` (Apache-2.0) |

---

## 8. Fazlı Uygulama Yol Haritası (Claude & Geliştirici İçin Görev Listesi)

Her faz kendi birim testleriyle (`pytest`) bağımsız teslim edilebilir ve `Zero Fake UI` kuralını korur:

### Faz 1 (P0 — Ürün Bozulmasını ve Açı/Kare Kaymasını Kökten Çözen Paket)
1. **Yeni `src/studio/compositing.py` (Saf NumPy/SciPy CPU VFX Motoru — Apache-2.0 / MIT algoritmaları, 0 GPU):**
   - `relight_transfer(plate, source, relit, radius, strength)` & `shade_frame(...)` (`paintaplate/mathops.py` L459–565).
   - `align_subpixel(ref, img, mask, max_shift=8.0)` (`structure` + FFT `phase_shift`, `mathops.py` L22–52).
   - `seam_match_push_pull(plate, gen, mask, band)` & `match_sensor_grain(plate, gen)` & `level_fill(...)` (`mathops.py` L54–282, L322–340).
   - `align_and_paste_protected(packshot, edited, protect_mask, reflection=True)` → Gradient NCC `(scaleX, scaleY, dx, dy)` + yerel `toneRatio` + yansıma yapıştırma + **SSIM `label_match` & hayalet çift baskı kontrolü** (`open-ads-studio/glyph-paste.ts`).
   - `plate_lock_composite(..., zero_snap=1/512)` (`platelock/core.py`).
   - `tests/test_compositing.py`: sentetik kaydırılmış/karartılmış/gürültülü görsellerde deterministik CPU testleri (SSIM > 0.99, alignment hatası < 0.2 px).
2. **`src/studio/adapters/flux3_klein/graph.py` Yükseltmesi:**
   - `_lock_product()` sonuna `VAEDecode` sonrası **`ImageCompositeMasked`** (`paste_locked: bool = True`) ekle.
   - BFL native **`table` modu** (`from`, `src_bbox`, `tgt_bbox`) + `reconcile(text, locked)` + `paint_boxes()` çoklu kutu bölme ekle.
   - `ReferenceMultiLatent` için `keep_resolution` desteği; `TextGenerateV2` için `sampling_mode="off"` + `mtp="auto"` varsayılanı.
   - Opsiyonel **2 aşamalı edit** (`two_pass: bool = False`, `768px` 16 adım → full 8 adım `denoise=0.35`), **Light Plan** (`light_plan` referansı) ve **bulanık tuval outpaint** (`radius=31, sigma=10`).
3. **`src/studio/adapters/ltx25/graph.py` & `manifest.json` Kritik Düzeltmesi:**
   - `two_stage=True` kontrol modunda **Stage 2'de IC-LoRA + Graybox kılavuzunu koru** (`previz2shot` grafı) ve **çoklu anahtar kare (`keyframes: [{frame_idx, image}]`)** desteği ekle!
   - `VAEDecodeTiled` varsayılanını **`temporal_size=128, temporal_overlap=32`** yap.
   - Parametrik `control_lora_strength` (`0.7` Union-Control, `1.0` Layout/Ingredients, `1.35` Ripple), `end_guide_strength=0.9` (FLF2V) ve zorunlu 64-katı boyut kontrolü.
   - 7 yeni LTX IC-LoRA bileşenini (`ic_ingredients`, `ic_ripple`, `ic_union_control`, `ic_in_outpaint`, `ic_clean_plate`, `ic_day_to_night`, `ic_sdr_to_hdr`) ve `taeltx2_3.safetensors` canlı önizleme ağırlığını ekle.
4. **`src/studio/adapters/qwen_edit/graph.py` & `manifest.json`:**
   - `VAEDecode` sonrası `ImageCompositeMasked` piksel kilidi + 4-adım `Lightning` + `next-scene` LoRA'ları + `qwen_image_edit_2511_int8` profili.

### Faz 2 (P1 — Colab CU Kalkanı, Hız Optimizasyonu & Çevrimdışı Doğrulama)
5. **`src/studio/remote/comfy.py` & `worker.py`:**
   - **SHA-256 içerik-hash iş önbelleği** (aynı iş GPU'da tekrar koşmaz).
   - **OOM otomatik kurtarma:** `POST /free {unload_models: true, free_memory: true}` → `/system_stats` bekle (`vram_free > vram_total / 2`) → 1 kez retry.
   - Toplu kuyruğu `(adapter, profile, lora, width, height)` anahtarına göre sıralama.
6. **`src/studio/remote/bootstrap.py`, `media_worker.py`, `blender_render.py`, `lora_trainer.py`:**
   - GPU mimarisine göre otomatik `--fast` bayrakları (`L4/H100` vs `A100`).
   - `SeedVR2` dinamik `blocks_to_swap` + kalıcı süreç; FFmpeg GPU `h264_nvenc` + `FILM` 60 fps + `bfloat16` SAM; tek süreçli çok-paslı Blender; `ThreadPoolExecutor(6)` paralel indirme; `minimax_h3`'ten kullanılmayan 2 custom node'u kaldırma; LoRA eğitiminde `cache_latents_to_disk` + `cache_text_embeddings`.
7. **`tools/comfy_validate.py` (0-GPU CI Doğrulayıcı):**
   - `freefield/tools/comfy_validate.py` desenini adapte ederek tüm adaptör graflarımızı 0-byte placeholder'larla CPU ComfyUI üzerinde doğrulayan test aracı.

### Faz 3 (P2 — Yeni Nesil Motorlar, Ticari Reshoot & Asset Kütüphanesi Yükseltmesi)
8. **Yeni Adaptörler & Çekirdek Workflow'lar:**
   - `qwen_image21` (`Comfy-Org/Qwen-Image-2.1` + `QI2.1_AnyAngle` + `360 Panorama Outpaint` + `PanoramaSeamPrep` + `MoGe 3`).
   - Çekirdek yardımcı akışlar: `remove-bg` (**BiRefNet** 0.44 GB), `upscale`/`upscale-video` (**SeedVR2 3B** 3.96 GB), `sam3-mask` (**SAM 3.1** 1.75 GB), `moss-image` (**MOSS-Image** Apache-2.0), `relight-3d` (**`comfyui-relight`** 0-difüzyon).
   - Ticari güvenli video araçları: `ReAngle` (LTX-2.5 + `Video Depth Anything Small`), `Body Double` (SAM 3.1 Follow-Cam + SCAIL-2 + `qc.py`), `Wan 2.2 Fun Camera`, `ACE-Step 1.5` (telifsiz müzik).
   - `MotionGuard` Stage-1→Stage-2 CPU kalite kapısı ve `SameFace` v0.1.1 (Apache-2.0) geometrik kayma onarımı.
9. **Asset Kütüphanesi & Yönetmen Sözlüğü (`library.py`, `scene_builder.py`, `director.py`):**
   - Her ürün varlığına `protect_mask` alanı + çoklu açı `images[]` + Higgsfield **13 Marketplace / Etsy Kart** ve **10 Product Photoshoot** reçetesi + `Cinema Studio 4.0` optik sözlüğü (kamera donanım adı yerine optik görünüm!).
   - `scene_builder.py` içinde `ltx25` için `ic_ingredients` desteği (`native_ref: True`).

### Faz 4 (P3 — 3D/360° Sahne, Blender MCP & Opsiyonel Bulut)
10. **Blender & 360° Entegrasyonu:** `previz2shot` Blender 4.2+ playblast eklentisi, `Imagination Studio` `blender_import_{camera,pose,scene}.py` köprüsü, opsiyonel `Panorama-Stickers` (`Pose Handoff`) ve `obaidiDev/openfield` Blender MCP gateway.
11. **Opsiyonel Bulut Sağlayıcısı (`src/studio/cloud_api.py`):** İhtiyaç duyulursa 4. BYOK bulut sağlayıcısı olarak resmi Higgsfield REST API / MCP (`https://api.higgsfield.ai`, `https://mcp.higgsfield.ai/mcp`).
12. **Post-VFX Final Ritim (`src/studio/video_post.py`):** `Open Ads Studio` deseni (`0.6s / 0.8s` baş-son hold + `%100→%108` eased push-in + ortak film greni + 9:16 güvenli alan kontrolü).

---

## 9. Eksiksiz Kaynakça ve Referans İndeksi

### 9.1. Yerel Olarak İndirilip Kaynak Kodu İncelenen 29 Açık Kaynak Depo

*(Tüm depoların klonları geçici analiz klasöründe incelenmiş, aşağıda kalıcı GitHub URL'leri, incelenen kesin commit hash'leri ve ileride tekrar açılacak anahtar dosya yolları verilmiştir.)*

| # | Proje & GitHub URL | İncelenen Commit (Tarih) | Lisans | Kritik Kaynak Dosyalar | Ne İçin Başvurulmalı? |
| --- | --- | --- | --- | --- | --- |
| 1 | **[neuregex/freefield](https://github.com/neuregex/freefield)** | `e29b7c9` (2026-11-19) | MIT | `apps/*/app.json`, `apps/inpaint/workflow.api.json`, `apps/expand-image/workflow.api.json`, `apps/genjutsu/`, `apps/cinema-video/app.json`, `docs/lab-runs.md`, `docs/vram-map.md`, `tools/comfy_validate.py`, `server/runner.ts` | 120 uygulama manifest mimarisi, 733 GPU deney günlüğü, VRAM haritası, Cinema Studio 4.0 optik sözlüğü, LTX IC-LoRA'lar, 0-GPU CI doğrulayıcı |
| 2 | **[AInVFX/ainvfx-paintaplate](https://github.com/AInVFX/ainvfx-paintaplate)** | `d95292c` (2026-11-10) | Apache-2.0 | `mathops.py` (728 satır), `tools/build_workflows.py`, `web/upsampler.json`, `web/logic.mjs`, `web/comfy.mjs`, `get_models.py`, `ARCHITECTURE.md` | **BFL `table` + `reconcile` protokolü**, 7 saf NumPy VFX algoritması (`Relight Transfer`, `FFT Align`, `Seam Push-Pull`, `Grain Match`, `Level Fill`, `Follow Matte`, `HDR Match`), SHA-256 job cache, OOM `/system_stats` retry, `LTX-Ripple`, `taeltx2_3`, `128/32` tile |
| 3 | **[nomadoor/ComfyUI-Panorama-Stickers](https://github.com/nomadoor/ComfyUI-Panorama-Stickers)** | `732146a` (2026-11-23) | MIT | `CONTEXT.md`, `comfyui_pano_suite/core/cutout.py`, `seam_prep.py`, `example_workflows/qwen-image-2.1-*.json`, `pika-h3-flex-moge3-crossview.json` | 🏆 Best Overall (\$10k): `Sky`/`World` 3D sahne, `Pose Handoff`, `PanoramaSeamPrep`, `Qwen-Image 2.1 + QI2.1_AnyAngle + 360 Outpaint + MoGe 3` reçeteleri |
| 4 | **[jhoard/open-ads-studio](https://github.com/jhoard/open-ads-studio)** | `ba11fd2` (2026-10-29) | Apache-2.0 | `src/lib/server/glyph-paste.ts`, `clip-paste.ts`, `label-match.ts`, `docs/PLAYBOOK.md`, `scripts/post-vfx.ts` | **Etiket/ürün %99.9 koruma:** Gradient NCC hizalama, yerel `toneRatio`, yansıma yapıştırma, video `clip-paste`, SSIM doğrulama, LTX `FLF2V 0.9` & 64-katı kuralı, post-VFX hold + push-in |
| 5 | **[MVOlekhno/previz2shot](https://github.com/MVOlekhno/previz2shot)** | `015f010` (2026-10-27) | MIT | `workflows/ltx25_l2r_twostage_kf_api.json`, `workflows/upstream/LTX-2.5_ICLoRA_Layout_To_Render_Two_Stage_Distilled.json`, `addon/previz2shot/` | **Resmi 2-aşamalı + çoklu anahtar kareli (`0, 64, 112, -1`) Stage-2 IC-LoRA korumalı LTX-2.5 `Layout-To-Render` grafı** & Blender 4.2+ eklentisi |
| 6 | **[Keys-Wasserman/Imagination-Studio-by-keys-Wasserman](https://github.com/Keys-Wasserman/Imagination-Studio-by-keys-Wasserman)** *(ve mirror `drowzeys/...`)* | `16f00b4` (2026-11-17) | Apache-2.0 | `docs/picture-shootout.md`, `docs/shootout/results.csv`, `app/motion_templates/blender_import_{camera,pose,scene}.py`, `spark/memory_guard.py`, `mcp/studio-mcp.py` | 🏆 Most Viral: **128 görsellik `Qwen 2.1` vs `FLUX 3-K` bilimsel kıyaslaması**, Blender Python aktarım betikleri, Mac MLX bellek yönetimi |
| 7 | **[roadmaus/ComfyUI-Continuity](https://github.com/roadmaus/ComfyUI-Continuity)** | `8da273d` (2026-11-23) | MIT | `README.md`, `creator/blockout.py`, `creator/castlib.py`, `creator/families/`, `skills/continuity-render/render.py` | `@` mention ile 11 açık model ailesi (`Ideogram 4.0`, `Depth Anything 3`, `SDPose`, `941 Style Atlas`, `MLX-DLSS`), tarayıcı 3D Blockout Bench, multi-shot drift analizi |
| 8 | **[codyclack/opensfield](https://github.com/codyclack/opensfield)** | `a9c762d` (2026-11-02) | MIT | `app/assets.py`, `app/fx.py`, `app/runner.py`, `registry/features.py`, `COVERAGE.md` | `@ Elements` çoklu-açı varlık API'si, 146 araç/83 app kataloğu, `Qwen-Edit 2511 INT8`, `Hunyuan3D`, `ACE-Step 1.5`, yerel CPU `fx.py` |
| 9 | **[fixed-42/comfyui-sameface](https://github.com/fixed-42/comfyui-sameface)** | `6aa4a69` (2026-11-21) | **v0.1.1 Apache-2.0** *(v0.2.0 NC!)* | `README.md`, `sameface/measure.py`, `sameface/smooth_warp.py`, `sameface/geometry.py` | 2-geçişli `RAFT` + Umeyama + Thin-Plate Spline (`RBFInterpolator`) ile her maskeli objede `%0.88 → %0.009` geometrik yamulma onarımı |
| 10 | **[TusharTechs/platelock](https://github.com/TusharTechs/platelock)** | `ae65b52` (2026-10-29) | MIT | `comfyui-platelock/platelock/core.py`, `nodes.py` | `ZERO_SNAP = 1/512` bit-birebir plate koruma, opponent renk hizalama, PSNR Fidelity Report |
| 11 | **[Tekholms-LW/ReAngle](https://github.com/Tekholms-LW/ReAngle)** | `d13a284` (2026-10-16) | Apache-2.0 | `README.md`, `backend/reshoot/{depth,chunked,camerapath}.py`, `comfyui-reshoot-nodes/reshoot_nodes/reproject.py` | Ticari güvenli LTX-2.5 video reshoot, `Video Depth Anything Small` (Apache-2.0) lisans kuralı, arka-plan duyarlı prefill, kaynak-kare re-anchor, 16 GB GGUF |
| 12 | **[itsmetamike/reshoot-4d](https://github.com/itsmetamike/reshoot-4d)** | `2b41596` (2026-11-03) | AGPL-3.0 | `README.md`, `ltx_graph.py`, `camera_fx.py`, `harmonize.py` | 🏆 Honorable mention: LTX tabanlı 4D kamera editörü + fiziksel Camera FX (f-stop DoF, rack focus, 180° shutter motion blur, RIFE) |
| 13 | **[lucataco/open-source-higgsfield](https://github.com/lucataco/open-source-higgsfield)** (*Body Double*) | `864c8de` (2026-10-30) | Apache-2.0 | `bodydouble/{graphs,plan,qc,runner}.py`, `workflows/api/*.api.json` | %100 çekirdek düğümle Follow-Cam virtual crop + SAM 3.1 re-ID + 81-kare SCAIL-2 (5-kare örtüşme) + `qc.py` otomatik yeniden çekim |
| 14 | **[EnragedAntelope/comfyui-relight](https://github.com/EnragedAntelope/comfyui-relight)** | `293ed13` (2026-11-25) | MIT | `README.md`, `example_workflows/relight_basic.json` | 0 difüzyon modeli, float32 3-ışık + yönlü gradyan + maske oklüzyonu + rim ışığı + düşen gölge + video batch |
| 15 | **[higgsfield-ai/skills](https://github.com/higgsfield-ai/skills)** | `2700040` (2026-11-05) | MIT | `higgsfield-product-photoshoot/SKILL.md`, `higgsfield-marketplace-cards/SKILL.md`, `higgsfield-soul-id/references/photo-guide.md`, `higgsfield-generate/references/prompt-engineering.md`, `higgsfield-brandkit/` | Resmi Higgsfield ürün taksonomisi: 10 Product Photoshoot, 13 Marketplace/Etsy A+ kart, 9 Marketing Studio video modu, Soul ID & `<200 token` prompt kuralları |
| 16 | **[junco3/motion-guard](https://github.com/junco3/motion-guard)** | `f7183aa` (2026-10-25) | Apache-2.0 | `comfy_nodes/stage_gate.py`, `core/motionguard_core/{compare,gate}.py` | LTX Stage-1 taslak sonrası CPU 3D hareket/kamera kapısı (bozuksa Stage-2 HD'yi durdurup CU korur) |
| 17 | **[obaidiDev/openfield](https://github.com/obaidiDev/openfield)** | `705b3f9` (2026-10-20) | GPL-3.0 | `openfield/{gateway,backends,catalog}.py`, `vendor/hf_schema.py` | Resmi Higgsfield Blender eklentisini (`fnf_sdk-0.25.0`) yerel ComfyUI'a bağlayan saf Python stdlib gateway |
| 18 | **[navarisun1982/comfyui-motion-previs-studio](https://github.com/navarisun1982/comfyui-motion-previs-studio)** | `953c80f` (2026-11-16) | MIT | `src/adapters/{ltxAdapter,minimaxAdapter}.ts`, `scripts/mocap_nlf_extractor.py` | 60 FPS tarayıcı 3D sahne + 200+ GLB + Mixamo + `TRELLIS.2`/`Hunyuan3D` → LTX-2.5 (468 test) |
| 19 | **[kyungmin-cho/shot-board](https://github.com/kyungmin-cho/shot-board)** | `46c3623` (2026-11-11) | MIT | `README.md`, `examples/greenhouse-continuity/` | 1 sahne → 6 sinematik kesit storyboard (`establishing`, `medium`, `close-up`, `OTS`, `insert`, `low-angle`) + Hero Frame kilidi |
| 20 | **[Alvinvision/360-Scout-to-Film-Consistency](https://github.com/Alvinvision/360-Scout-to-Film-Consistency)** | `be12144` (2026-11-02) | MIT | `custom_nodes/comfyui_location360/core.py` | Tek 2:1 360° panoramadan 115° FOV çoklu lokasyon referans paketi & contact sheet üretimi |
| 21 | **[rhymeas/Creativefield](https://github.com/rhymeas/Creativefield)** | `e8caee9` (2026-11-21) | GPL-3.0 | `native-workflows/flux2-klein-{preserve-edit,angles,relight}/` | 🏆 FLUX \$500 bonusu: gray-block sahneleri gerçeğe çevirme, `preserve-edit` akışı |
| 22 | **[leonardofrito/Directors-Cut](https://github.com/leonardofrito/Directors-Cut)** | `de64220` (2026-11-11) | MIT | `openframe/{assets,asset_presets,board,character_swap}.py`, `directors_cut_mcp.py` | Yerel asset kütüphanesi + onaylı çekimler + DaVinci Resolve timeline export + MCP köprüsü |
| 23 | **[D3voz/openjutsu](https://github.com/D3voz/openjutsu)** | `7fe118b` (2026-10-30) | MIT | `README.md`, `lib/{face,object,picture,color}.ts` | ★2485: Çoklu karakter/obje değişimi, `SolarRenderer` (17 normal-haritalı relight), `FaceRefine` küçük yüz düzeltme |
| 24 | **[Comfy-Org/comfy-openjutsu](https://github.com/Comfy-Org/comfy-openjutsu)** | `70ec62d` (2026-10-26) | MIT | Resmi Comfy şablonu | Comfy.org'un resmi klonlanabilir Openjutsu uygulama şablonu |
| 25 | **[Comfy-Org/comfy-reshoot](https://github.com/Comfy-Org/comfy-reshoot)** | `dc53fc7` (2026-09-29) | MIT | `workflows/generate.api.json` | Comfy.org'un resmi MoGe + CrossViewWarp 3D kamera reshoot referans uygulaması |
| 26 | **[ZhuEvgeny/Character-lock-comfy](https://github.com/ZhuEvgeny/Character-lock-comfy)** | `798d974` (2026-11-01) | MIT | `workflows/character_lock_v1.json` | Düşük VRAM (6 GB) PuLID Flux (`weight=0.85, end=0.75`) tek referans lookdev panosu |
| 27 | **[jutsuhq/open-source-higgsfield](https://github.com/jutsuhq/open-source-higgsfield)** | `8e30048` (2026-11-23) | CC0-1.0 | `README.md`, `data/projects.json` | **117 açık kaynak Higgsfield alternatifinin** tam kataloğu, ödüller, yıldız ve lisans veritabanı |
| 28 | **[omidvarnia/Open-Higgsfield-AI](https://github.com/omidvarnia/Open-Higgsfield-AI)** | `d9f7151` (2026-02-27) | MIT | `src/lib/promptUtils.js` | Cinema Studio kamera/lens optik sözlüğünün orijinal açık kaynak kökeni |
| 29 | **[drowzeys/Imagination-Studio-by-keys-Wasserman](https://github.com/drowzeys/Imagination-Studio-by-keys-Wasserman)** | `16f00b4` (2026-11-17) | Apache-2.0 | `Keys-Wasserman/...` ile aynı commit (`16f00b4`) | Bkz. #6 |

### 9.2. Ek Resmi & Ekosistem Referansları (Web & HuggingFace)
- **ComfyUI & `#OpenSourceHiggsfield`:** [comfy.org/open-source-higgsfield](https://comfy.org/open-source-higgsfield/), [Comfy-Org/ComfyUI](https://github.com/comfyanonymous/ComfyUI), [Lightricks/ComfyUI-LTXVideo](https://github.com/Lightricks/ComfyUI-LTXVideo) (commit `44c8a36`), [comfyrob/ComfyUI-CrossViewWarp](https://github.com/comfyrob/ComfyUI-CrossViewWarp) (commit `fbb1e93`)
- **HuggingFace Ana Ağırlık Depoları:**
  - `https://huggingface.co/black-forest-labs/flux-3-image-klein-comfy`
  - `https://huggingface.co/Lightricks/LTX-2.5` · `LTX-2.5-22b-IC-LoRA-Layout-To-Render` · `LTX-2.5-22b-IC-LoRA-Ingredients` · `LTX-2.3-22b-IC-LoRA-Union-Control` · `LTX-2.3-22b-IC-LoRA-In-Outpainting` · `LTX-2.5-22b-IC-LoRA-Clean-Plate` · `LTX-2.5-22b-IC-LoRA-Day-To-Night` · `LTX-2.5-22b-IC-LoRA-SDR-To-HDR`
  - `https://huggingface.co/WepeNerd/LTX-Ripple` · `https://huggingface.co/Kijai/LTX2.3_comfy` · `https://huggingface.co/unsloth/LTX-2.5-GGUF`
  - `https://huggingface.co/Comfy-Org/Qwen-Image-2.1` · `https://huggingface.co/lilylilith/QI_2.1_AnyAngle` · `https://huggingface.co/nomadoor/qwen-image-2.1-360-panorama-outpaint-lora`
  - `https://huggingface.co/Comfy-Org/Qwen-Image-Edit_ComfyUI` · `https://huggingface.co/lightx2v/Qwen-Image-Lightning` · `https://huggingface.co/lovis93/next-scene-qwen-image-lora-2509` · `https://huggingface.co/dx8152/Qwen-Edit-2509-Multiple-angles`
  - `https://huggingface.co/Comfy-Org/MOSS-Image` · `https://huggingface.co/Comfy-Org/BiRefNet` · `https://huggingface.co/Comfy-Org/SeedVR2` · `https://huggingface.co/Comfy-Org/MoGe` · `https://huggingface.co/Comfy-Org/sam3.1` · `https://huggingface.co/Comfy-Org/mediapipe`
  - `https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged` · `https://huggingface.co/Comfy-Org/SCAIL-2` · `https://huggingface.co/Comfy-Org/Wan-Animate-2` · `https://huggingface.co/depth-anything/Video-Depth-Anything-Small`
- **Higgsfield Resmi API & MCP (Opsiyonel BYOK Bulut İçin):** `https://docs.higgsfield.ai`, `https://api.higgsfield.ai`, `https://mcp.higgsfield.ai/mcp`, [Hikhakk/higgsfield-mcp-unified](https://github.com/Hikhakk/higgsfield-mcp-unified), [jutsuhq/awesome-higgsfield](https://github.com/jutsuhq/awesome-higgsfield)
- **Diğer Değerli Ekosistem Depoları (Liste Taramasından):** [jtydhr88/ComfyArt](https://github.com/jtydhr88/ComfyArt) (🏆 FLUX \$1k), [Hcoder10/blocksfield](https://github.com/Hcoder10/blocksfield) (🏆 Most Innovative), [Burgstall-labs/ComfyUI-SpEdE](https://github.com/Burgstall-labs/ComfyUI-SpEdE) (3DGS obje düzenleme), [Enderfga/SolarRenderer](https://github.com/Enderfga/SolarRenderer) (17 normal-haritalı relight), [iamwavecut/MLX-DLSS](https://github.com/iamwavecut/MLX-DLSS), [Bambushu/redetail](https://github.com/Bambushu/redetail), [hoodtronik/minimax-h3-style-atlas](https://github.com/hoodtronik/minimax-h3-style-atlas) (941 look)

### 9.3. Denetlenen Yerel `colab-video-studio` Kod Dosyaları
- [flux3_klein/graph.py](../src/studio/adapters/flux3_klein/graph.py) · [flux3_klein/manifest.json](../src/studio/adapters/flux3_klein/manifest.json)
- [ltx25/graph.py](../src/studio/adapters/ltx25/graph.py) · [ltx25/manifest.json](../src/studio/adapters/ltx25/manifest.json)
- [qwen_edit/graph.py](../src/studio/adapters/qwen_edit/graph.py) · [qwen_edit/manifest.json](../src/studio/adapters/qwen_edit/manifest.json)
- [minimax_h3/graph.py](../src/studio/adapters/minimax_h3/graph.py) · [minimax_h3/manifest.json](../src/studio/adapters/minimax_h3/manifest.json)
- [wan22/manifest.json](../src/studio/adapters/wan22/manifest.json) · [infinitetalk/manifest.json](../src/studio/adapters/infinitetalk/manifest.json)
- [remote/comfy.py](../src/studio/remote/comfy.py) · [remote/bootstrap.py](../src/studio/remote/bootstrap.py) · [remote/media_worker.py](../src/studio/remote/media_worker.py) · [remote/blender_render.py](../src/studio/remote/blender_render.py) · [remote/worker.py](../src/studio/remote/worker.py) · [remote/lora_trainer.py](../src/studio/remote/lora_trainer.py)
- [scene_builder.py](../src/studio/scene_builder.py) · [HANDOFF_CLAUDE.md](../HANDOFF_CLAUDE.md)
