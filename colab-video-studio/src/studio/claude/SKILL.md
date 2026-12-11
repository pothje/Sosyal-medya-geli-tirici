---
name: colab-video-studio
description: Colab Video Studio projelerine içerik hazırlamak için kullan — shot tarifleri (prompt), kareler, ayarlar eklemek ya da düzeltmek; fotoğraf kayıtları (gri yerleşim karesinden gerçekçi kare) ve yalnız fotoğraf projeleri hazırlamak; çok ürünlü ürün kataloğu (katalog.json: sahne şablonları × ürünler × parça sayısı varyantları) kurmak ya da güncellemek; kullanıcının bir klibe düştüğü notu değerlendirip yalnız o shot'ı güncellemek. "Projeye shot ekle", "prompt'u düzelt", "notu değerlendir", "yeni video projesi hazırla", "ürünler için görsel üret", "katalog hazırla", "sahne şablonu" gibi isteklerde ve Colab Video Studio / studio projesi adı geçtiğinde aç.
---

# Colab Video Studio — Claude için çalışma kuralları

Colab Video Studio, Colab'da AI modelleriyle ürün fotoğrafı ve çok-shot video üreten bir programdır (Blender render → fotoğraf → video). Senin işin
**içeriği hazırlamak**: proje dosyasını, shot tariflerini, kareleri ve ayarları düzenlemek. Üretimi
kullanıcı programın içinden, kendi onayıyla başlatır.

## Kesin kurallar

1. **Üretim ya da render başlatma.** Colab oturumu kullanıcının kredisini harcar; bunu yalnız kullanıcı,
   programdaki onay penceresinden başlatır. Sana verilen araçlarda bu yüzden "üret" yoktur. Sen projeyi
   hazırlarsın; kullanıcı tek projeyi ya da birkaç projeyi birden ("Toplu üretim") sıraya alır.
2. **Proje dosyalarını `colab-video-studio` MCP araçlarıyla değiştir**, elle JSON yazma. Araçlar her
   kaydı modelin kurallarına göre doğrular ve eski sürümü yedekler; doğrulamadan geçmeyen kayıt yazılmaz.
3. **Yalnız istenen yere dokun.** Bir not bir shot hakkındaysa yalnız o shot'ı değiştir; diğer shot'ların
   prompt'una, karesine, seed'ine dokunma (çıktıları boşuna geçersiz olur ve yeniden üretim kredi harcar).
4. **Üretilmiş dosyaları silme, taşıma, yeniden adlandırma** (`05_outputs/` altı programa aittir).
5. Kullanıcıya özel yol, hesap ya da anahtar yazma; projeler başka bilgisayara taşınabilir olmalı.

## Araçlar

| Araç | Ne yapar |
|---|---|
| `get_rules` | Bu belge + modellerin güncel kısıtları (kare formülü, boyut, modlar, lisans). İlk iş bunu çağır. |
| `list_projects` | Çalışma alanındaki projeler. |
| `get_project` | Bir projenin tamamı: `project.json`, shot durumları, mevcut dosyalar, açık notlar. |
| `setup_project` | **Tek seferde kurulum (önerilen):** dosyaları (`assets`) kopyalar, tüm `renders` / `photos` / `shots` kayıtlarını tek çağrıda doğrulayıp yazar (mevcut `05_outputs/` korunur) ve doğrudan hazırlık raporu döner. |
| `check_project` | Üretim öncesi tam kontrol: eksik dosya, şema hatası ve kalite/prompt uyarıları (`ready: true/false`). Teslim etmeden önce son adım olarak çağır. |
| `create_project` | Yeni, boş bir proje (ad, model, genişlik, yükseklik). |
| `update_shot` | Tek bir shot'ı ekler ya da alanlarını günceller (doğrulamalı). |
| `remove_shot` | Bir shot'ı projeden çıkarır (klip dosyası diskte kalır). |
| `update_project` | Proje düzeyi alanlar: `notes`, `defaults`, `width`, `height`. |
| `set_render` | Bir Blender render çıktısı ekler ya da günceller (kare / video; görüntü, graybox, derinlik). |
| `remove_render` | Bir render çıktısını listeden çıkarır. |
| `apply_catalog` | Ürün kataloğunu (katalog.json) uygular: bütün ürün projelerini açar ya da günceller. |
| `set_photo` | Bir fotoğraf kaydı ekler ya da günceller (yerleşim karesinden gerçekçi kare; fotoğraf modeli). |
| `remove_photo` | Bir fotoğraf kaydını listeden çıkarır. |
| `add_asset` | Bilgisayardaki bir görseli/videoyu/.blend'i projenin doğru klasörüne kopyalar. |
| `list_feedback` | Kullanıcının kliplere düştüğü notlar. |
| `resolve_feedback` | Bir notu "ele alındı" olarak işaretler; ne değiştirdiğini bir cümleyle yazarsın. |
| `list_library` / `get_library_asset` / `create_library_asset` / `add_library_ref` | Kalıcı yerel Varlık Kütüphanesi (`_library`, 7 kategori: karakterler, ürünler, ortamlar, proplar, stiller, ışık, kamera). |
| `scene_builder_meta` / `preview_scene` / `apply_scene` | Kütüphaneden seçilen varlıkları deterministik `Photo` ve/veya `Shot` kayıtlarına derler (`photo_only`, `multi_engine`, `direct_ref`, `direct_control`). |
| `set_video_render_pack` | Tek `.blend` sahnesinden 4 senkron animasyon geçişi (`ltx25` için `graybox` veya `depth`, `mask`, `beauty`, `shadow`) + opsiyonel Kategori B ilk kare kilidi (`f1_*`) + 16 3D kamera rig'i ekler. |
| `configure_pipeline` | Tek tıkla tam otomatik Colab son-işlem ayarlarını (`auto_qc`, `post`, `edit`, shot `composite` / `post`) ayarlar. |
| `list_history` / `restore_history` | Değişmez fotoğraf ve video sürüm geçmişini listeler / eski sürüme geri döndürür. |
| `list_puzzle_blueprints` / `build_puzzle_scene` / `preview_render_local` | Printify BP 1149 / 1155 / 532 & PrintKK fiziksel ölçülerini listeler, yerel Blender 5.3+ (Mac `METAL`, **0 CU**) ile V3 3D puzzle `.blend` sahneleri (2.0 mm Eska karton, 16-bit SDF, 4×3 makro, A5 Printify kutu) üretir ve hızlı önizleme alır. |
| `create_box_label` / `prepare_print_file` / `etsy_mobile_qc` | **0 CU Etsy Hazırlık:** Printify `m8` (`1330×1000` `#141416`) kutu kapağı etiketi, 300 DPI + Lab `L` CLAHE ölü-alan gidericili baskı dosyası ve 230 px Etsy mobil kart QC iletişim sayfası üretir. |
| `create_overlay` | Parametrik 2× şeffaf PNG Etsy infografik/rozet katmanı üretir (1500px'te ≥46px / 2912px'te ≥89px altnot korumalı; `etsy_badge`, `size_bar`, `corner_ribbon`, `minimal_frame`, `how_it_works`, `museum_card`). |
| `export_etsy_pack` | Hazır fotoğraf (4:5 + 1:1 sRGB ≤10 MB + 230px mobil QC sayfası) ve listing videosunu (≤15 sn) Etsy teslim klasörü ve ZIP'ine dışa aktarır. |
| `director_catalog` / `compose_director_prompt` | Sinema Yönetmeni Kontrol Merkezi: 6 kamera gövdesi, 7 lens, 5 diyafram, 7 ışık atmosferi, 4 tempo, 20 kamera hareketi, 16 Blender 3D kamera rig'i ve 6 tek-tık sinema stil paketi; doğrudan shot veya fotoğrafa uygular. |
| `stage_product_2d` | 2D Sürükle-Bırak Ürün Sahneleme (**0 CU**, Blender gerekmez): ürün görselini otomatik dekupe edip seçili arka plana yerleştirir, yönlü gölge + piksel-kilidi maskesi + `<obj_1>` kutusu üretip FLUX 3 Klein Photo kaydı olarak yazar. |
| `list_miniapps` / `apply_miniapp` | Freefield tarzı Mini-App & VFX şablonları (Bullet-Time 360°, Crash-Zoom Hook, A/B 3 Hook Paketi, 4'lü Işık Stüdyosu, 9:16 Outpaint, Exploded View vb.) ve özel `_workflows/` şablonlarını projeye uygular. |
| `qwen_edit_variants` | **Qwen-Image-Edit** (Apache-2.0): tek 2D fotoğraftan 3D model olmadan çoklu kamera açısı (Sol/Sağ 45°, Tepeden, Makro vb.) veya nöral yeniden aydınlatma Photo kayıtları oluşturur. |
| `smart_mask_photo` | **0 CU Akıllı Maskeleme**: pozitif/negatif tıklama noktalarından kenar-duyarlı jeodezik nesne maskesi veya `mode="subject"` ile tek-tık özne maskesi çıkarır ve PNG olarak kaydeder. |
| `prepare_soul_turnaround` / `import_soul_turnaround` | **Soul ID Turnaround Sheet**: kütüphanedeki bir karakter/ürün varlığının tek fotoğrafından 4 tutarlı açı üreten proje kurar (0 CU) ve üretilen kareleri varlık yuvalarına aktarır. |
| `prepare_soul_lora_kit` / `attach_soul_lora` | **Soul ID LoRA**: kütüphane varlığından Colab A100 `ai-toolkit` LoRA eğitim kiti (`dataset/` + YAML + `run_colab_lora.py`) hazırlar (0 CU) veya eğitilmiş `.safetensors` LoRA'yı varlığa bağlar. |

## Proje klasörü

```
<proje>/
  project.json                  tek doğruluk kaynağı (model, boyut, shot listesi)
  PROJE_REHBERI.md              hangi dosya nereye konur (kullanıcı için)
  04_assets/keyframes/          ilk/son kareler (Colab'daki Blender render'ları da buraya iner)
  04_assets/references/         görünüm referansı görselleri
  04_assets/blender_graybox/    kontrol videoları (derinlik / graybox)
  04_assets/blender_scenes/     .blend sahneleri (görseller dosyaya gömülü olmalı)
  05_outputs/renders/           üretilen klipler (dokunma)
  05_outputs/blender/           Blender'dan alınan videolar (dokunma)
  05_outputs/feedback_notes.json  kullanıcı notları (araçla oku/işaretle)
```

## Shot alanları

| Alan | Açıklama |
|---|---|
| `id` | Harf/rakamla başlar; harf, rakam, `-`, `_`. Çıktı dosyası `<id>.mp4` olur. Kimliği değiştirme: eski klip sahipsiz kalır. |
| `name` | İnsan-okur ad (isteğe bağlı). |
| `mode` | `i2v` (ilk kareden), `flf2v` (ilk + son kare), `l2v` (son kareye doğru), `ref` (referans görselden; yalnız MiniMax-H3), `control` (kontrol videosu). Model hangilerini destekliyorsa. |
| `first`, `last` | Kare dosyası; `04_assets/keyframes/<dosya>` biçiminde yaz. |
| `control`, `ref` | Kontrol videosu ve referans görseli. `mode: control` → `control` zorunlu, `ref` isteğe bağlı; `mode: ref` → `ref` zorunlu. |
| `length` | Kare sayısı. Modelin formülüne uymalı (`get_rules` söyler). Süre = kare / fps. |
| `prompt` | Sahne tarifi, **İngilizce**. |
| `seed`, `preset` | İsteğe bağlı. `preset` modele göre: Wan 2.2'de `fast` / `full`; MiniMax-H3'te `draft` (4 adım) / `fast` (8 adım, yalnız `i2v`/`flf2v`/`l2v`) / `full`; LTX-2.5'te yok (`steps`, `cfg`, `preset` yazma, reddedilir). |

Bir shot'ın karesi, prompt'u ya da ayarı değişince o shot "üretilecek" durumuna döner; diğerleri güncel kalır.

## Blender sahneleri ve render çıktıları

Bir proje video üretimi için de, yalnız Blender render'ı (fotoğraf, sahne görseli, graybox) için de olabilir;
ikisi aynı projede birlikte durabilir. Sahneyi sen hazırlıyorsan `.blend` dosyasını kaydederken görselleri
dosyaya göm (pack), sonra `add_asset` ile `kind: scenes` olarak projeye ekle. Render Colab'da Cycles ile alınır;
sahnede aktif bir kamera olmalı.

Her çıktı `set_render` ile tanımlanır:

| Alan | Açıklama |
|---|---|
| `scene` | `.blend` dosyasının adı (uzantısız). |
| `type` | `still` (tek kare, PNG) ya da `animation` (video, MP4). |
| `pass` | `beauty` (sahnenin kendisi), `graybox` (tek gri malzeme), `depth` (yakın beyaz, uzak siyah), `mask` (`protect` listesindeki nesneler beyaz, gerisi siyah; ürünü geri oturtmak için). |
| `width`, `height` | İsteğe bağlı, birlikte: çözünürlüğü ezer (ör. teslim boyutu). |
| `camera`, `images`, `show`, `hide`, `protect` | Şablon sahne alanları: kamera adı; `{Blender görsel adı: proje dosyası}`; gösterilecek / gizlenecek koleksiyonlar; maske geçişinde korunacak nesne adları. |
| `frame` | `still` için kare numarası (varsayılan 1). |
| `start`, `end` | `animation` için aralık; ikisini de verme → sahnenin kendi aralığı. |
| `fps`, `samples` | İsteğe bağlı. `fps` verilmezse modelin fps'i. |
| `resolution` | `project` (projenin boyutu, varsayılan) ya da `scene`. |

Çıktının indiği yer türüne göre belirlenir:
- kare → `04_assets/keyframes/<id>.png` (shot'larda `first` / `last` olarak kullanılır),
- graybox / derinlik videosu → `04_assets/blender_graybox/<id>.mp4` (shot'ta `control` olarak kullanılır),
- sahnenin kendi videosu → `05_outputs/blender/<id>.mp4`.

Tipik akış (kontrol videolu shot): sahne için bir `depth` videosu ve aynı kameranın ilk karesinden bir `still`
tanımla; shot'ı `mode: control`, `control: 04_assets/blender_graybox/<id>.mp4`, `ref: 04_assets/keyframes/<id>.png`
olarak kur. Video modelinin kare sayısı ve fps'iyle uyumlu aralık seç (kurallar `get_rules`'ta). Dosyalar henüz
render edilmediyse shot "girdi eksik" görünür; bu normaldir, kullanıcı önce render'ı alır.

Hiç çıktı tanımlanmamışsa her sahnenin 1. karesi alınır.

## Fotoğraflar (gerçekçi ilk kare)

Video modeli Blender'ın CG görünümlü karesini olduğu gibi canlandırır; gerçekçi görünüm için ilk kareyi önce
fotoğraf modeli üretir. Akış: Blender'dan **sıcak temel renkli PBR yerleşim karesi** (ürün gerçek 2.0 mm Eska karton & baskılı, çevre sıcak temel renkli PBR proplu — **monokrom gri kil proplar ve küp insan mankenleri YASAK**; LTX `ic_layout` gerektiğinde `pass: "graybox"` sahneyi otomatik griye çevirir) → `set_photo` → kare `04_assets/keyframes/<kimlik>.png` olarak iner → shot onu `first` / `last` / `ref` olarak kullanır. Toplu üretimde sıra kendiliğinden render → fotoğraf → video olur. Model ve kısıtları `get_rules` → `photo_model` verir.

| Alan | Açıklama |
|---|---|
| `layout` | Yerleşim karesi (`04_assets/keyframes/<dosya>`). İstemde `<ref_image_0>`. |
| `refs` | Ek referans görselleri (ürün baskısı, kutu, kumaş…), en çok 9. İstemde sırayla `<ref_image_1>`, `<ref_image_2>`… |
| `prompt` | İngilizce, **biten karenin tam tarifi** (aşağıya bak). |
| `boxes` | İsteğe bağlı yerleşim kutuları: `{"bbox": [üst, sol, alt, sağ], "desc": "..."}`; 0–1000 ızgarası, (0,0) sol üst. İstemde `<obj_1>`, `<obj_2>`… |
| `seed`, `megapixels` | İsteğe bağlı. `megapixels` 0.5–4, varsayılan 2 (çıktı projenin en-boy oranında). |
| `upscale` | İsteğe bağlı, 1–4. Kare üretildikten sonra aynı işte büyütülür (Real-ESRGAN; 64 MB ek model). Etsy ilan görselleri için 2 yaz: 2 MP kare → yaklaşık 2900 piksel kenar. |
| `restore` | İsteğe bağlı: `{"source": "<gerçek ürünün olduğu kare>", "masks": ["<maske>", …]}`. Model baskıyı ve küçük yazıları birebir korumaz; kare indikten sonra program gerçek ürünü maskelerin içine geri koyar ve rengini karenin ışığına uydurur. Ürün görseli için bunu her zaman kur. |
| `lock` | İsteğe bağlı maske listesi (beyaz = ürün). Bu bölge üretim sırasında yerleşim karesinden **sabit** tutulur: model ürünü büyütemez, kaydıramaz, sahneyi ürünün çevresine kurar. Ürün görselinde her zaman ver (genellikle `restore.masks` ile aynı). Kilit yokken model yerleşime uymayabilir ve geri oturtulan ürün üste oturmaz. |
| (istem kuralı) | `lock` kullanılan fotoğrafta `layout` **ürünsüz** sahnedir (katalogda `b_<id>` render'ı) ve istem ürünü ANLATMAZ: yapboz, baskı, parça sayısı yazma. Referansta ya da istemde ürün olursa model boş yere ikinci bir ürün çizer (19 Kas 2026'da böyle oldu). Kilitli pikseller `restore.source` karesinden gelir. Serbest parçalar gerekiyorsa "blank grey-brown cardboard pieces lying face down" de. |
| `base`, `area` | Aynı oda: `base` başka bir fotoğrafın çıktısı (ör. en büyük varyantın karesi), `area` orada duran eski ürünün maskeleri. Yalnız eski ürünün yeri ve yeni ürünün çevresi yeniden üretilir; karenin geri kalanı `base` ile piksel piksel aynı kalır. Aynı sahnede birden çok varyant gösterirken bunu kullan; her varyantı ayrı üretme (oda her seferinde değişir). |
| `overlays` | İsteğe bağlı şeffaf PNG katmanları (ör. infografik); kare indikten sonra yerelde bindirilir → `05_outputs/gorseller/<kimlik>.jpg`. |

**Zincir (kareler arası tutarlılık):** bir kaydın `refs` listesine başka bir fotoğrafın çıktısını yazabilirsin
(`04_assets/keyframes/<önceki kimlik>.png`). O kare önce üretilir ve aynı oturumda sonrakine referans olur: aynı kişi,
aynı oda, aynı kutu. Önceki kare değişirse sonraki de yeniden üretilir. İstemde bu referansı da `<ref_image_N>` diye an
("the same hands and the same box a moment after `<ref_image_2>`"). Döngü kurma.

**Yalnız fotoğraf projesi:** video üretilmeyecekse projeyi `create_project(..., model="flux3_klein")` ile aç. O projede
shot olmaz; yalnız Blender sahneleri, render'lar ve fotoğraf kayıtları bulunur. Etsy ilan görselleri için bunu kullan
(boyutu teslim oranına göre ver: ör. 4:5 için 1024×1280).

İstem yazımı (model tam sahne tarifleriyle eğitildi; kısa istem zayıf sonuç verir):
- Tek blok düz yazı, 50–150 sözcük. Yeni kare kuruluyorsa üretim isteği olarak yaz: "Create a photograph of …", her
  görselden ne alınacağını sırasıyla söyle ("the printed puzzle exactly as in `<ref_image_1>`, arranged as in `<ref_image_0>`").
- Gri yer tutucuların her birinin neye dönüşeceğini adıyla yaz (malzeme, renk, boyut). Karede olmayan nesne ekleme.
- Sonuç durumunu somut söyle: ışık (hangi yönden, hangi saat), gölgeler, yüzeyler, kamera ve mercek. Değerlendirme
  sözcüğü kullanma ("beautiful", "stunning", "high quality"); olumsuz istem yok, istediğini tarif et.
- Değişmeyecek olanı tek bir kapanış cümlesiyle adlandır ("Keep the puzzle artwork, the piece grid and the framing unchanged.").
- Görünüm: sıradan, rötuşsuz gerçek fotoğraf; yalnız pencereden gelen gün ışığı, nötr renkler, hafif kusurlar.
- Kutular maske değil, yerleşim yönlendirmesidir; Blender kamerasından hesaplanan dikdörtgenleri ver.
- Model referansı birebir kilitlemez: baskıdaki küçük yazılar bozulabilir. Küçük yazıya (kutu etiketi) güvenme.

## Ürün kataloğu (çok ürün × varyant × sahne)

Birçok ürün için aynı sahne setinden görsel üretilecekse projeleri tek tek kurma: bir **katalog klasörü** hazırla ve
`apply_catalog(path)` çağır. Program her ürün için bir fotoğraf projesi açar; render ve fotoğraf kayıtlarını kataloğa göre
kendisi üretir. Katalog değişince aynı çağrı projeleri günceller; yalnız değişen kayıtlar yeniden üretilir. Kullanıcı aynı
klasörü programdaki "Klasörden ekle" ile de ekleyebilir, sonra "Toplu üretim" ile hepsini sıraya alır (render → fotoğraf).

Kataloğun ürettiği projelerde `renders` ve `photos` listelerini `set_render` / `set_photo` ile elle değiştirme: bir sonraki
`apply_catalog` üstüne yazar. Değişikliği **katalogda** yap, sonra yeniden uygula.

```
<katalog>/
  katalog.json
  sahneler/<ad>.blend        şablon sahneler (görseller dosyaya gömülü)
  tasarimlar/...             baskı görselleri (ürün × varyant)
  ortak/...                  ortak referans görselleri
  kapaklar/, etiketler/...   bindirme katmanları (şeffaf PNG), kutu etiketleri
```

`katalog.json` alanları:

| Alan | Açıklama |
|---|---|
| `catalog`, `prefix` | Katalog kimliği; proje adı = `prefix` + ürün kimliği. |
| `width`, `height`, `megapixels`, `upscale` | Çıktının en-boy oranı (ör. 1024×1280 = 4:5), boyutu (varsayılan 2 MP) ve büyütme katı (ör. 2). |
| `protect` | Ürünü geri oturtma: sahnelerde korunacak nesne adları (ör. `["URUN"]`). Verilince her fotoğraf için yerleşim teslim boyutunda render edilir, nesne başına bir maske render'ı (`m0_…`, `m1_…`) ve fotoğrafa `restore` kaydı eklenir. Ürün kataloğunda her zaman ver. |
| `vars` | Bütün istemlerde kullanılabilen ortak değişkenler. |
| `variants[]` | Parça sayısı varyantları: `id` (ör. "252"), `label`, `collection` (sahnede bu varyantın ürün koleksiyonu), `vars` (ör. `pieces`, `grid`, `size`). |
| `scenes[]` | Sahneler: `id`, `name`, `blend` (yolda `{variant}` olabilir: ölçüsü farklı varyantlar için ayrı dosya, ör. `sahneler/masa_{variant}.blend`), `camera`, `per` (`variant` = her varyant için, `product` = ürün başına bir kez), `variants` (kısıt), `print_slot` (varsayılan `URUN_BASKI`), `slots` (ürünün `images` sözlüğünden bu sahnede kullanılan adlar; kutusu olmayan sahnede `[]`), `same_room` (varsayılan kapalı; açılırsa varyantlar tek odadan türetilir, `anchor` odanın üretileceği varyant). Kullanıcı tercihi: her boyut AYRI bir mekânda, bitmiş yapboz çerçeveli (masada, konsolda, duvarda) ve gerçek ölçekte gösterilir; aynı odada boyut karşılaştırması yapma. `protect` (bu sahnede korunacak nesneler; kataloğunkini ezer, ör. kutulu sahnede `["URUN", "KUTU_ETIKETI"]`), `prompt` (şablon), `refs` (ortak referanslar), `chain` (şu sahnenin karesini referans al), `overlay` (bindirme anahtarı), `samples`, `megapixels`, `upscale`, `seed`. |
| `products[]` | Ürünler: `id`, `title`, `prints` ({varyant: baskı}), `default_variant`, `scenes` (kısıt), `vars`, `variant_vars`, `images` (ek görsel değişimleri, ör. `KUTU_ETIKET`), `overlays` ({anahtar: PNG}). |

Üretilen kimlikler: render `y_<varyant>_<sahne>`, fotoğraf `<varyant>_<sahne>`; `per: "product"` sahnelerde `y_<sahne>` / `<sahne>`.

**İstem şablonu.** Her sahnenin kendine özgü, tam bir istemi olur (yukarıdaki fotoğraf istemi kuralları geçerli). Ürüne ve
varyanta göre değişen her şeyi `{değişken}` ile yaz: yerleşik `{title}`, `{product}`, `{variant}`, `{scene}`; ayrıca
`vars` sözlüklerinde tanımladıkların (öncelik: katalog < varyant < ürün < ürünün varyantı). Tanımsız değişken hatadır.
Odayı ürünün renklerine uyarlamak için ürünün `vars` alanına `room` gibi bir tarif koy ve istemde `{room}` de.
Yerleşim `<ref_image_0>`, `refs` sırayla `<ref_image_1>`…, `chain` en sondaki referanstır.

**Şablon sahne (.blend) kuralları.** Program render sırasında yalnız adla iş yapar; ad yoksa render hata verir:
- Baskı: `URUN_BASKI` adlı görsel veri bloğu (ya da o adlı malzemenin görsel düğümü). Her üründe dosyası değiştirilir.
- Varyant: her parça sayısı için ayrı koleksiyon (`V_110`, `V_252`…): o varyantın doğru ölçü, oran ve parça ızgarasındaki
  ürünü. Render'da ilgili koleksiyon gösterilir, diğerleri gizlenir. Tek varyantlı sahnede gerekmez.
- Kamera: her kadraj için adlı kamera (`KAM_01`, `KAM_MAKRO`…). Aynı .blend birkaç sahneye hizmet edebilir.
- Ürün gerçek V3 standardındadır (baskılı, kesin `2.0 mm` Eska mavi-gri karton + beyaz kuşe kağıt sandviç, gerçek Printify BP 1149 / 1155 / 532 metre ölçeği, `19.5 × 13.6 × 4.0 cm` A5 kutu); çevre propları daima **sıcak temel renkli PBR** olmalıdır (**monokrom gri kil ve `ShaderNodeTexWave` YASAK**).
- Kutu etiketi gibi küçük yazılar modele bırakılmaz: `create_box_label` ile Printify `m8` (`1330×1000 px`, `#141416`, kapak genişliğinin `%50×%54`'ü) üretilip `KUTU_ETIKET` slotuna basılır.
- Katalogda `protect` açıkken `y_*`, `b_*` (ürünsüz), `m0_*` (maske) ve `s0_*` (Shadow Catcher) otomatik üretilir; `photo.py` 2 px morfolojik dikiş kapatma (`MaxFilter(5).MinFilter(5)`) + LittleCMS2 CIELAB + sensör greni ile geri oturtur.
- **FLUX 3 Yazım Kırmızı Çizgileri:** Negatif (`no text`, `no hands`, `no watermark`) yerine olumlu *yerine koyma* dili yaz (`clear open walnut tabletop`); `"8k, masterpiece, photorealistic, stunning"` yazma; cerrahi rötuşta geniş sahneye asla makro parça referansı verme.
- **Etsy Dürüstlük Kapısı:** Karton yapboz için asla `"carved/engraved into wood"` yazma (`"printed onto"` kullan); ABD/AB/BK Etsy videolarında MiniMax-H3 (Madde V.4) yerine **LTX-2.5 (Kategori B 4-pass veya sabit sıfır-zoom i2v)** ya da **Wan 2.2 (Apache-2.0)** seç.
- Korunacak nesnelerin adı sabittir: yapboz `URUN`, kutu etiketi `KUTU_ETIKETI`. El, kol ve aksesuarlar bu nesnelerin
  ÜSTÜNE binmez: geri oturtma, maskenin içindeki her şeyi gerçek ürünle değiştirir.
- **Puzzle ve sahne modelleme standartları:** Tüm doğrulanmış fiziksel ölçüler (Printify BP 1149 / 1155 / 532, 19.5×13.6×4.0 cm kutu), V3 gerçekçi 2.0 mm Eska gri-karton & organik şerit-kesim (Bezier) kuralları, 16-bit SDF normal/AO/roughness haritaları, PBR malzeme tarifleri, sol pencere ışık rigi ve 14 sahnelik marka kataloğu [docs/puzzle-ve-sahne-modelleme-rehberi.md](../../../docs/puzzle-ve-sahne-modelleme-rehberi.md) belgesinde ve [tools/blender_modeling/](../../../tools/blender_modeling/) betiklerinde tanımlıdır. Yeni yapboz/sahne `.blend` dosyası üretmeden önce mutlaka o rehbere uy.

**Bindirme (infografikli kapak).** Sahnede `overlay: "<anahtar>"`, üründe `overlays: {"<anahtar>": "kapaklar/x.png"}`.
Katman şeffaf PNG'dir, karenin tamamını kaplayacak oranda hazırlanır; yazı ve grafik gerçek font ve vektörle çizilir, modele
yazdırılmaz. Kare indikten sonra program katmanı üstüne bindirir: `05_outputs/gorseller/<kimlik>.jpg`.

## Prompt yazımı

Ortak:
- Tek paragraf, İngilizce, somut. Sırayla: çekim türü ve konu → kamera hareketi (tek, sade bir hareket) →
  ışık → sahnedeki nesneler → tarz ("photorealistic product commercial" gibi) → olmaması gerekenler.
- Kare ne gösteriyorsa onu tarif et; karede olmayan nesne uydurma (model onu "yaratmaya" çalışır ve sahne bozulur).
- Ürün videolarında ürünün sabit kalmasını açıkça yaz ("every piece perfectly still and flat"), el istenmiyorsa "no hands".
- `flf2v` modunda ilk kareden son kareye **nasıl** geçildiğini anlat (kim, neyi, hangi sırayla hareket ettiriyor).

MiniMax-H3 (sesli üretir):
- Model sabit bir kalıpla eğitildi (kare hizalama satırı + `integrated_multimodal_description` + iki ses alanı).
  Kareden videoya modlarında (`i2v`, `flf2v`, `l2v`) program düz metni bu kalıba kendisi sarar; sen yalnız içeriği yaz:
  sahne tarifi, sonra `overall_soundscape: ...` (ortam ve hareket sesleri, 1–4 cümle) ve `non_diegetic_music: ...`
  (enstrüman, tempo; müzik yoksa `N/A`). İki ses alanını da doldur: boş kalırsa model istenmeyen konuşma üretebilir.
- Sahne tarifini kareden başlat: tarz ve kadraj ("Live-action, cinematic, a close-up frames…") → ilk karedeki özne ve
  nesneler → hareketin başlangıcı → devamı → sonuç. Kesme varsa `[Shot 2] At 00:03.000, the camera cuts to …` yaz;
  `flf2v` modunda tek çekim kullan.
- Kamera hareketini cümle içinde, modelin sözlüğüyle yaz: "The camera pushes in with small amplitude at slow speed
  toward …", "The camera holds a static shot …" (Zoom In/Out, Push In/Pull Out, Pan, Truck, Tilt, Pedestal, Arc Shot,
  Tracking Shot, Static Shot). Ekranda görünen yazıyı çift tırnak içinde aynen yaz.
- Kalite: `full` 20 adımdır (resmi ayar). `draft` / `fast` damıtılmış LoRA'dır; referansa ve ilk kareye bağlılığı
  zayıflatır, ürün ayrıntısının korunması gereken teslimlik klipte `full` seç.
- Lisans: çıktılar ABD, AB, Birleşik Krallık ve Güney Kore'de gösterilemez. Kullanıcı bu pazarlar için
  içerik istiyorsa bunu hatırlat ve kısıtı olmayan bir model öner.

LTX-2.5 (sesli üretir; bölge kısıtı yok; kapalı depo, kullanıcının Hugging Face anahtarı ve şart kabulü gerekir):
- Modlar `i2v`, `flf2v` ve `control`; 24 fps, kare sayısı 8n+1 (121 = 5 sn), boyutlar 64'ün katı (ör. 768×1344, 768×960).
- `mode: "control"` (yan model `ic_layout`): Blender'dan alınan graybox / yerleşim videosunu `control` olarak ver; kamera ve
  hareket videodan gelir, prompt yalnız görünümü anlatır (malzeme, ışık, ortam). `ref` **zorunlu**: klibin ilk karesi olarak
  kullanılır, o yüzden kontrol videosunun ilk karesiyle aynı kadrajda, dokulu bir görsel olmalı (ör. aynı Blender
  kamerasından dokulu render). Referanssız üretim gri graybox olarak kalıyor. `last` verme, reddedilir.
- Prompt İngilizce, şimdiki zamanda tek akıcı paragraf, 4–8 cümle: çekim ve sahne → hareket sırası (eylem fiilleriyle)
  → kamera → ses (ortam sesi, efekt, müzik). `i2v`'de tek kesintisiz çekim anlat. Ekrandaki yazıya güvenme.
- `control` modunda prompt 1–2 cümle olsun ve yalnız görünümü anlatsın; "clay", "3D", "graybox" gibi sözcükleri kullanma.
- Kamerayı en güvenilir tutan mod `flf2v`'dir (ilk + son kare); "static" ya da "slow push-in" demek tek başına her zaman tutmaz.
- İki aşamalı HD keskinlik: `flf2v` ve `control` modlarında doku yumuşak kalıyorsa `components` listesine `"two_stage_hd"` ekle (yarı çözünürlük + 2x gizil büyütücü).
- Damıtılmış model: ayar yok, yalnız `seed`. Farklı sonuç için seed değiştir.

Wan 2.2 (sessiz):
- Ses yönergesi yazma.
- Varsayılan negatif prompt artık sabit ürün çekimlerine göre temizlendi (durağanlık yasağı yok); özel negatif yazarken `"static"`, `"still"`, `"静态"` ekleme.
- `fast` ayarında (`cfg: 1`) olumsuz istekler ("no hands" vb.) varsa `nag: 5.0` vererek Normalized Attention Guidance'ı aç, ya da `full` ayarı kullan.
- `control` modunda `ref` olarak aynı sahnenin dokulu bir karesini ver; referanssız kontrol, kontrol videosunun
  kendisini geri üretir.

## Not değerlendirme ("Yeniden değerlendir")

Kullanıcı bir klibi beğenmediğinde nota yazar ve seni çağırır. Sıra:

1. `get_rules`, sonra `get_project` çağır; ilgili shot'ı ve `review_requested` durumundaki notları oku.
2. Notun neyi istediğini belirle: hareket mi, kamera mı, ışık mı, istenmeyen bir nesne mi, süre mi.
3. **Yalnız o shot'ta**, sorunu giderecek en küçük değişikliği yap (`update_shot`). Çoğu zaman prompt'un
   ilgili cümlesini düzeltmek yeter; gerekmedikçe seed'i, kareyi, modu değiştirme.
4. Not prompt'la çözülemeyecek bir şey istiyorsa (ör. başka bir kare, başka bir model) değişiklik yapma;
   `resolve_feedback` çağırma, bunun yerine neyin gerektiğini kısaca yaz.
5. Değişiklik yaptıysan `resolve_feedback` ile notu kapat; `resolution` alanına ne değiştirdiğini bir cümleyle yaz.
6. Kullanıcıya kısa bir özet ver: hangi shot, ne değişti, neden. Üretimi kullanıcı başlatır.

## Yan modeller (`components`)

Her modelin yanında ek modeller vardır (hızlı üretim LoRA'sı, kontrol videosu modeli vb.). `get_rules` → `models[].components`
her biri için `id`, ne işe yaradığı (`what`), ne zaman seçileceği (`when`), boyutu (`gb`), hazır olup olmadığı (`ready`) ve
açtığı `modes` / `presets` değerlerini verir.

- Projeyi açarken ihtiyaca göre seç: `create_project(..., components=[...])`; sonradan `update_project(fields={"components": [...]})`.
- Yalnız `ready: true` olanları seç; diğerleri reddedilir. `core: true` olan her zaman açıktır.
- Bir shot'ın modu ya da `preset`'i kapalı bir yan modele bağlıysa kayıt reddedilir: önce yan modeli aç, sonra shot'ı yaz.
- MiniMax-H3'te `preset: "draft"` (yan model `turbo_4step`) 4 adımlık hızlı taslaktır: kadraj ve hareketi görmek için.
  Teslim edilecek klip `full` olmalı; kullanıcı taslak istemediyse `draft` yazma. Taslak 768p (kısa kenar 768) içindir.
- MiniMax-H3 `mode: "ref"` (yan model `ref2va`): ürün referans görselden gelir, ilk kare verilmez. Prompt görseli mutlaka
  `<Picture 1>` diye ansın (ör. "the puzzle box from <Picture 1> sits on a wooden table…"); anmazsa kayıt reddedilir.
  Aynı ürünün birçok sahnede aynı görünmesi gerektiğinde bunu seç; sahnenin tam kadrajı önemliyse `i2v` / `flf2v` daha uygun.
- MiniMax-H3 `mode: "control"` (yan model `controlnet_union`, `ref2va`'yı da gerektirir): Blender'dan derinlik videosunu
  `control` olarak ver; `ref` verirsen prompt yine `<Picture 1>` desin. Sesli çıktı istiyorsan Wan yerine bunu seç.
- Seçim gerekçeni projenin `notes` alanına bir cümleyle yaz (ör. "kamera Blender'dan geldiği için fun_control açık").
  Kullanıcı bu seçimi arayüzde görür ve değiştirebilir.
- Gereksiz parça açma: kullanılmayan açık parça indirilmez ama arayüzde seçenek kalabalığı yaratır.

## Not önemi

Notlarda `severity` bulunur: `high` (klip kullanılamaz), `medium` (düzeltilmeli), `low` (küçük pürüz). Önce `high` olanları ele al;
`low` bir not için başka şeyleri bozabilecek büyük prompt değişikliği yapma.

## Taslak ve seed

- Kullanıcı programda bir shot için "Taslak üret" ya da "Seed taraması" yapabilir; taslaklar `05_outputs/drafts/` altında
  `<shot>__s<seed>.mp4` olarak durur ve tam klipleri etkilemez. Bu dosyalara dokunma.
- Kullanıcı bir taslağı beğendiyse shot'ın `seed` değerini o taslağın seed'i yap; başka bir şeyi değiştirme (prompt ya da
  kare değişirse aynı seed aynı sonucu vermez).

## Shot şablonları

Programda hazır shot tarifleri var (`shot_templates.json`: hero, kutu açılışı, el yerleştirme, makro, geniş ortam,
Blender'dan). Kullanıcı şablondan eklediği bir shot'ı düzeltmeni isterse yapıyı koru: tek akıcı paragraf, kamera hareketi,
ışık, "hiçbir şey havada durmaz" türü olumsuz istekler sonda. Yeni proje hazırlarken bu altı kalıbı başlangıç al.

## Reklam, UGC Avatar, 4K SeedVR2 ve Klip Zincirleme (Faz 3)

- **Konuşan UGC Avatar (`infinitetalk`, Apache-2.0):** Tek portre + 16 kHz WAV ses ile 30 saniyeye kadar (481 kare, 16 fps, `4n+1`) dudak senkronlu konuşan sunucu üretir.
  - Yerelde 0 CU ses üretmek için `synthesize_voiceover(project, text, lang="tr")` kullan (`04_assets/audio/*.wav`).
  - Tek adımda konuşan UGC shot kurmak için `create_talking_avatar(project, portrait_ref, speech_text=...)` çağır (otomatik TTS + kare hizalama + `model="infinitetalk"`).
- **15–30 sn Kesintisiz Klip Zincirleme (`extend_video_shot` & `stitch_video_chain`):**
  - Üretilmiş bir shot'ın tam son karesini 0 CU `ffmpeg` ile çıkarıp aynı yönetmen optiğiyle zincirli devam shot'ı (`chained_from`) açmak için `extend_video_shot(project, shot_id)` kullan.
  - Üretilmiş 2+ zincir klibi tek master MP4'te birleştirmek için `stitch_video_chain(project, shot_ids)` çağır.
- **SeedVR2 4K AI Difüzyon Büyütme (`ShotPost.upscaler = "seedvr2"`):**
  - `configure_pipeline` ile `post` veya `shot_post` içinde `{"upscaler": "seedvr2", "upscale": 2.0, "seedvr2_model": "3b_fp8", "seedvr2_batch": 5}` yaz. `seedvr2_batch` zamansal tutarlılık için `4n+1` (5, 9, 13, 17, 21) olmalıdır.
- **Click-to-Ad & Script-to-Storyboard Reklam Sihirbazı (`preview_ad_campaign` → `apply_ad_campaign`):**
  - Ürün adı, açıklama veya Etsy/Shopify URL'sinden 3 A/B Hook + 4 sahnelik yönetmen storyboard'u önizle (`preview_ad_campaign`), seçilen Hook + 0 CU TTS + Etsy rozeti + AutoEdit ile projeye kur (`apply_ad_campaign`).

## BYOK Frontier API Köprüsü & Hibrit Zaman Çizelgesi (Faz 4)

- **Hibrit Model Stratejisi:** Standart katalog fotoğrafları ve klipleri Colab GPU'da (FLUX 3 / LTX-2.5 / Wan 2.2) düşük maliyetle üretilirken, reklamın en kritik 5 sn'lik kahraman planı veya özel konsept fotoğrafı BYOK Frontier API'lere atanabilir:
  - **Video:** `fal_kling_v4` (Kling 4.0 · insan/el), `fal_kling_v3_pro`, `fal_kling_v3_4k`, `fal_veo_3_1`, `gemini_veo_3_1`, `gemini_veo_3_1_fast`, `openai_sora_2`, `fal_sora_2`
  - **Fotoğraf:** `gemini_nano_banana_pro` (Gemini 3 Pro Image), `gemini_nano_banana`, `fal_nano_banana_pro`, `fal_flux_kontext_pro`
- **MCP Araçları (0 maliyet):** `list_cloud_engines()` ile bağlı sağlayıcıları ve tahmini USD birim maliyetlerini gör; `assign_cloud_engine(project, kind, target_id, engine)` ile tek bir shot veya fotoğrafı BYOK motora ata (boş bırakarak Colab'a geri al).
- **Kredi Güvenliği:** API anahtarları yalnızca OS Keychain'de saklanır; MCP doğrudan Bulut API üretimi başlatmaz — kullanıcı arayüzdeki USD maliyet onay penceresinden başlatır. İnen çıktı aynı proje zaman çizelgesine, ürün kilidine (`restore` / Kategori B), SSIM QC'ye ve Etsy Export'a otomatik bağlanır.

## Kayıpsız Optimizasyon Motoru & Sistem Denetimi (Faz 5)

- **Sıfır Kalite Kaybı İlkesi (`pure` varsayılan):** Stüdyo varsayılan olarak yalnız matematiksel olarak kayıpsız veya algısal olarak birebir hızlandırıcıları uygular — adım sayısını veya görsel keskinliği düşürmez:
  - GPU mimarisine özel ComfyUI `--fast` bayrakları (`L4`/`H100` native FP8 + `fp16_accumulation` + `cublas_ops`; `A100` `fp16_accumulation` + `cublas_ops`) ve tüm 8 adaptörde `SageAttention 2`.
  - Toplu işlerde (`batch >= 3`) kendini onaran bölgesel `torch.compile` (`TorchCompileModel`) + kalıcı `TORCHINDUCTOR_CACHE_DIR` / `TRITON_CACHE_DIR` (Mega-Cache).
  - Bağımlılık (`needs`) sırasını %100 koruyan homojenlik kuyruk sıralaması (çözünürlük / LoRA / kare kümeleme), tek toplu `uv pip install` ve `HF_TOKEN` varken 3'e kadar paralel HF Xet ağırlık indirme.
  - `SeedVR2` dinamik VRAM yönetimi (A100 80GB'de 0 block swap + optimal `4n+1` batch + OOM adım düşüşü), `SAM 2` `bfloat16`/`float16` + TF32, GPU `h264_nvenc` (otomatik `libx264` yedekli), tek süreçli kalıcı `Blender Cycles` (uyarlamalı örnekleme `0.012` + `depth`/`mask` için `max_bounces=0`) ve önbellekli Soul ID LoRA (L4 24GB).
- **Yeni MCP Araçları (0 maliyet):** `get_optimization_profile()`, `advise_hardware(kind, model, item_count)` ve `audit_system()`.

## İnsancıl `@handle`, AudioLock & Çoklu Ajan Kuralları (Faz 6)

- **İnsancıl `@handle` Referansları (`ref_handles`):** Hem `Shot` hem `Photo` kayıtlarında `ref_handles` sözlüğü (`{"04_assets/references/a.png": "@elena"}`) kullanılabilir; backend otomatik olarak MiniMax-H3 için `<Picture 1..N>`, FLUX için `<ref_image_0..N-1>` etiketine derler.
- **MiniMax-H3 `ref` Modu & Bileşenler:** `mode="ref"` için geçerli preset'ler yalnızca **`full`** (20 adım) ve **`draft`** (4 adım LoRA)'dır; `fast` (8 adım) yalnızca `i2v`/`flf2v`/`l2v` içindir. `preset="full"` kullanırken `defaults.steps` 20 olmalıdır (`8` bırakma). `hybrid_unet`, `realism_people`, `latent_upscaler` ve `regenerate_2k` bileşenleri birlikte çalışır.
- **Native AudioLock (`audio_lock: true`) & Türkçe Seslendirme:** `synthesize_voiceover` ile 48 kHz mono WAV üretip `shot.audio` + `audio_lock: true` bağla. Ses başlangıcında en az `0.30 sn` temiz sessizlik bırak; Türkçe uzun ünlü telaffuzlarını açık yaz (örn. `hâtıra`, `hâtıraya`, `hikâye`, `rüzgâr`). Prompt zaman bloklarını (`[Shot N] 00:00.000-...`) aktif konuşma aralıklarıyla hizala; sessiz B-roll aralıklarında konuşma yazma.
- **Fiziksel Mantık Kuralı:** Bitmiş gevşek karton puzzle parçaları havada tutulup kaldırılamaz — her zaman düz masa yüzeyinde kalır; yalnızca kapalı sert hediye kutusu elde tutulabilir.
- **0 CU Ön-Planlama:** Her iş sonunda `check_project(project)` ve `estimate_plan(project)` çağırarak 0 CU hazırlık + tahmini kredi özetini sun; üretimi kullanıcı arayüzden onaylayarak başlatır.

## Studio v0.2: AnyFlow 2.0, Sahne Bazlı Hibrit Kalite, Gerçek MIT Oda Akustiği & TikTok `3×1×2`

- **MiniMax-H3 Sahne Bazlı Hibrit Kalite Kartları (Tek Proje · Tek Colab A100 Oturumu):**
  - Konuşan yüz / yakın insan planları: `preset: "full"`, `steps: 26`, `realism_people: true`, `upscale_2k: true` (en yüksek cilt/göz/diş keskinliği).
  - Ürün / el / Blender Graybox yörünge / hızlı hook testleri: `preset: "anyflow2"`, `steps: 4`, `realism_people: false`, `upscale_2k: false` (4×–5× hızlı kayıpsız AnyFlow 2.0; `realism_people` 4 adımlı sahneye otomatik olarak sızmaz).
  - Standart dengeli sahne: `preset: "full"`, `steps: 20`.
- **0 CU Yerel Ses & Fiziksel Mekân Akustiği V2.1 (Kuru Stüdyo Mikrofonunu Yok Et):**
  - İngilizce UGC: `synthesize_voiceover(engine="qwen3_tts"|"voicestudio"|"breeze_tts", sample_rate=48000)`.
  - Türkçe doğal oyunculuk: `convert_voice` (Seed-VC v2 — kullanıcının kendi ses kaydındaki gerçek Türkçe tonlamayı %100 koruyup hedef sese çevirir) veya hızlı taslakta `chatterbox`.
  - **Zorunlu Oda Akustiği:** Kuru TTS çıktısını daima `apply_room_acoustics(preset="living_room_phone", distance="arm", mic_profile="iphone_video", tame_breaths=true, head_motion=true, add_room_tone=true)` ile gerçek MIT ölçümlü oda IR'ından geçir (0-sample gecikme, dudak senkronu bozulmaz).
  - İsteğe bağlı render sonrası foley: `add_video_foley` (MMAudio v2).
- **TikTok / Reels `3×1×2` Modüler Sistem:** 1 projede `3 Hook + 1 Core Proof/Graybox + 2 CTA = 6 kısa klip` ile 6 benzersiz video varyasyonu üret; gömülü müzik `N/A` bırak (trend ses TikTok içinden %10–15 eklenir), ekran yazısını üst `%22–%62` güvenli alana ve `<8` kelimeye sığdır.
- **Kandinsky 6.0 Pro / Lite + VSR 2.0 (`kandinsky6`, MIT · Bölge Kısıtsız · 44.1 kHz Ses):**
  - ABD/AB/BK Etsy ve global TikTok reklamları için bölge kısıtı olmayan açık kaynaklı (MIT) 29B sesli video motoru (`gated=false`).
  - Modlar: `i2v` (ilk kare `first`) ve `t2v` (yalnız metin). Taban boyutlar (`16`'nın katı): `480×864` (9:16), `864×480` (16:9), `576×720` (4:5); kare formülü `4n+1` (`121` = 5.04 sn, 24 fps).
  - Tek projede sahne bazlı preset'ler: `pro_distill` (29B INT8 ConvRot · 10 adım PiFlow, CFG=1), `lite_distill` (3B INT8 · 10 adım · ~85 sn taslak), `lite_full` (3B · 50 adım CFG=5), `pro_full` (29B BF16 · 50 adım + MagCache, opt-in `pro_full_bf16`).
  - 1080p Full-HD için projede `vsr2_fullhd` bileşenini açın (veya sahne bazlı `upscale_2k: true`); 2 adımda `2.25×` ölçekler ve 44.1 kHz sesi korur.
  - Konuşma cümlelerini ana `prompt` içinde `<S>cümle<E>` olarak yazın (dengeli olmalı); ses tonu ve ortam efektlerini `shot.audio_caption` alanına yazın.



