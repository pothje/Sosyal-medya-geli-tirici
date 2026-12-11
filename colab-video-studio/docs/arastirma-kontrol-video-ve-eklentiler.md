# Araştırma: kontrol videosu (graybox) ve yan eklentiler

Tarih: 2026-11-16 · Kaynak: `comfyanonymous/ComfyUI` master (`comfy_extras/*.py`) ve
`Comfy-Org/workflow_templates` (resmî şablonlar), birinci elden okundu. Hiçbiri henüz A100'de denenmedi.

## Kısa cevap

**Özel node (custom node) kurmaya gerek yok.** Aşağıdakilerin hepsi ComfyUI çekirdeğinde hazır.
Eklenmesi gereken şeyler: model dosyaları, yeni graf varyantları ve başlatma bayrakları.

## Graybox videosunu kontrol olarak kullanmak

| | Wan 2.2 Fun Control | MiniMax H3 Fun ControlNet Union |
|---|---|---|
| Resmî şablon | `video_wan2_2_14B_fun_control` | `video_minimax_h3_fun_controlnet_union` |
| Node (çekirdek) | `Wan22FunControlToVideo` | `MiniMaxH3FunControlNetApply` + `ModelPatchLoader` |
| Ek model | `wan2.2_fun_control_high/low_noise_14B_fp8_scaled` (2×14.3 GB; i2v modellerinin yerine) | `model_patches/minimax_h3_fun_controlnet_union…` (2.3–8.4 GB) **ve** `ref2va` DiT (21 GB; şu anki `fl2va` yerine) |
| Girdiler | `control_video` + isteğe bağlı `ref_image` + prompt | `control_video` (+ `strength`, başlangıç/bitiş yüzdesi) + referans görseller (`<Picture i>` etiketleri) + prompt |
| Şablon ayarı | 20 adım, cfg 3.5, shift 8, geçiş 10; lightx2v 4-adım varyantı var | 20 adım ya da 4-adım Lightning LoRA (`ref2v_turbo_4step`) |
| Ses | yok | var |
| Lisans | Apache-2.0 | bölge kısıtlı |
| Mevcut grafa uzaklık | yakın: doğrulanan iki aşamalı Wan grafında yalnız modeller ve koşullandırma node'u değişir | uzak: farklı DiT, farklı koşullandırma node'u, model yaması |

Kontrol videosu VM'de `LoadVideo` → `GetVideoComponents` (ikisi de çekirdek) ile okunur ve
genişlik/yüksekliğe ölçeklenip VAE ile kodlanır; yani **kontrol videosu ne ise o** kullanılır.

**Kontrol videosunun türü:** Fun Control ailesi kenar (canny), derinlik, poz gibi sinyallerle
eğitilmiş. Düz gölgeli graybox render'ı standart bir kontrol türü değil. Graybox sahnesinden
Blender'da doğrudan **derinlik geçişi** (ya da çizgi/kenar) render etmek en temiz yol: geometri
kesin, ön-işleme modeli gerekmez. Var olan bir RGB videodan türetmek gerekirse çekirdekte
`Canny` ve Depth Anything 3 node'ları da var. Hangi türün en iyi sonucu verdiği ölçülmedi.

## Hız

| Ne | Nerede | Durum |
|---|---|---|
| lightx2v 4-adım LoRA (Wan) | model dosyası | **eklendi, doğrulandı** (`preset: fast`) |
| H3 Turbo 4/8-adım LoRA | model dosyası | planlı (Turbo taslak) |
| SageAttention | `--use-sage-attention` + `pip sageattention` | H3'te açık; Wan'da henüz kapalı |
| `EasyCache` / `LazyCache` | çekirdek node | benzer adımları atlar; yalnız çok adımlı (tam kalite) ayarda anlamlı |
| `TorchCompileModel` | çekirdek node | ilk klipte derleme maliyeti, uzun kuyrukta kazanç |

## Kalite ve diğer

| Ne | Nerede | Neden |
|---|---|---|
| `FrameInterpolate` | çekirdek node + `models/frame_interpolation/` dosyası | Wan 16 fps üretir; 32 fps'e akıcılaştırma |
| SeedVR büyütme (`nodes_seedvr`) | çekirdek | 720p → daha yüksek çözünürlük |
| Video titreme giderme (`nodes_video_deflicker`) | çekirdek | kare arası parlaklık oynaması |
| NAG (`nodes_nag`) | çekirdek | cfg 1'de (hızlı ayar) negatif prompt'un etkili olması |
| `MiniMaxH3AddGuide` | çekirdek | H3'te herhangi bir kareye görsel/klip çapalama (çoklu ara kare) |
| `WanVaceToVideo` | çekirdek | kontrol videosu + maske + referans (Wan 2.2 Fun VACE modelleriyle) |
| `WanCameraImageToVideo`, `nodes_camera_trajectory` | çekirdek | kamera hareketi kontrolü |

## Öneri

1. Graybox kontrolü için önce **Wan 2.2 Fun Control**: lisansı serbest, mevcut doğrulanmış grafa en
   yakın, hızlı ayarı var. Shot'a `control` (video) ve `ref` (görsel) alanları eklenir.
2. Blender tarafına graybox sahnesinden **derinlik videosu** üreten küçük bir render adımı.
3. Wan çıktıları için `FrameInterpolate` (16 → 32 fps) isteğe bağlı son adım.
4. H3 kontrolü ikinci adım: `ref2va` + model yaması; ses gerektiğinde.
