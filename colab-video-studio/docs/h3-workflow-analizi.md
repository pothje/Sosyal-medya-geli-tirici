# MiniMax H3 Hazır Workflow Analizi (30 Kas 2026)

> **Lisans notu (30 Kas):** Topluluk lisansı ABD, AB, BK ve Kore'yi kapsamaz (Madde V.4). Kullanıcı bu bölgeler için MiniMax'tan ayrı lisans alacak; bu belgedeki öneriler bu varsayımla geçerli. Tüm motorlarla karşılaştırma: `docs/model-yetenek-matrisi.md`.

Kaynak: `~/Downloads/h3 comy ui setup/` (16 workflow + `h3-realistic-skin-resources/` paketi, toplam 17).
Yöntem: Her JSON'un node tiplerini, modellerini, LoRA'larını (aktif mi bypass mı), sampler ayarlarını ve içindeki notları otomatik çıkardım. Bizim `src/studio/adapters/minimax_h3` adapter'ımızla karşılaştırdım. Hiçbirini çalıştırmadım; değerlendirmeler kod okumasına dayanıyor.

## 1. Ortak omurga (hepsinde aynı)
- **Modeller:**
  - Text encoder `qwen3vl_32b_minimax_h3_*`.
  - Video VAE `minimax_h3_video_vae_*`.
  - Audio VAE `minimax_h3_audio_vae_fp32`.
  - Bunların üstüne bir diffusion modeli: fl2va, ref2va veya ikisini birleştiren hybrid.
- **Çekirdek node:** `MiniMaxH3ReferenceToVideo`. 9 görsel + 3 video + 3 ses referansı alır; toplamı en fazla 12 öğe olabilir, video ve ses en fazla 15 sn.
- **Sampler:** `SamplerCustomAdvanced` + `BasicGuider` + `RandomNoise`. Turbo LoRA ile euler kullanılıyor, 6–8 adım.
- **Sık kullanılan iki aşamalı desen:**
  - Pass 1: düşük çözünürlük, 6–8 adım. Ses kalitesi için 8 adım öneriliyor.
  - `SplitSigmas`, ardından `MinimaxH3LatentUpscaler3D` ile ×2 büyütme.
  - Pass 2: 4 adım.
  - Sonuç 1080p / 2K.
- **Ortak custom node paketleri:**
  - T8 (`comfyui-minimax-h3-audio-T8`)
  - KJNodes (SageAttention patch, Get/Set)
  - rgthree
  - VideoHelperSuite
  - Easy-Use
  - `Comfyui_Minimax_h3_latent_Upscaler`

**Bizde bugün olan (adapter):**
- Modlar: i2v / flf2v / l2v (fl2va ailesi) ve ref / control (ref2va ailesi).
- Text encoder `qwen3vl … int8_convrot`, VAE fp16.
- Tek geçiş; full preset 20 adım, draft ve fast presetleri turbo LoRA ile.
- **Latent upscaler, ses kilidi, hybrid model ve karakter LoRA'ları yok.**

> ⚠ **GPU uyumu:** Workflow'ların çoğu `qwen3vl_32b_…_nvfp4_awq` kullanıyor. NVFP4 Blackwell (RTX 50 / B200) içindir. Colab'ın A100, L4 ve T4 kartlarında ya emüle edilir ya da çalışmaz. **Biz int8_convrot sürümünde kalmalıyız.** Zaten öyle ve bu doğru.

## 2. Tek tek workflow'lar

| # | Dosya | Ne yapar | Ana model / LoRA | Bizim için kullanım | Not |
|---|---|---|---|---|---|
| 1 | `BEST+MINIMAX+H3+REF2V+WORKFLOW` | Ref2V: 9 görsel + 3 video + 3 ses, iki geçiş + latent ×2 | hybrid `fl2va_ref2va_b25-49-int8`; aktif LoRA `ref2v_turbo_8step_v1.0_768p` | **Genel amaçlı ürün videosu (önerilen temel).** Ürün foto(lar)ı ref, kamera hareketi için kısa ref video | En temiz referans şablon |
| 2 | `MiniMax+H3+All-In-One` | #1'in aynısı + `UniBlockSwap` (8 GB VRAM modu), `ModelAttentionBackend` | hybrid; `turbo_v4_step600_ema` aktif | T4/L4'te VRAM yetmezse #1'in yerine | `wushu_spatial_physics` (fizik) bypass; `MysticXXX` NSFW LoRA'sı → **kullanma** |
| 3 | `Minimax+H3+ultra+fast+6+steps` | #1, 6 adımlık DualClock sampler | Singularity v2 fine-tune; `ref2v_turbo_4step` | **Hızlı taslak / ön izleme** | Singularity ≈34 GB, insan yüzü ağırlıklı |
| 4 | `Minimax+H3,+most+realistic+skin` + `h3-realistic-skin-resources` | İnsan cildi gerçekçiliği, 3 kademe LoRA tarifi, tek geçiş 8 adım 1 MP | Singularity v1.3; `h3-realism-people` (tetik `r34l1sm`), `turbo_v4_ema`, `ref2v_turbo_8step` | **İnsan / el / model içeren çekimler** (eller yapboz tutarken, karakter sunum). Ürün tek başınaysa gereksiz | Rehber çok değerli: "prompt %60, LoRA %30, çözünürlük %10" |
| 5 | `Minimax-H3+Photorealistic+Character+Rendering` | Tek aşamalı karakter render | `Cobijada…Uncensored` + realism-people | ❌ Kullanma | Sansürsüz model; Etsy için uygun değil, yerine #4 |
| 6 | `MiniMax-H3-1080p-AudioLock-GOAT` | **Ses kilidi:** verilen ses/şarkıya birebir dudak senkronu, iki geçiş 1080p, tiled sampler | Singularity v2; `pika_h3_flex_ref2va` + `dmd_ref2va_8step`; `MiniMaxH3NativeAudioLock`, `GoohaiMinimaxH3TiledSampler` | **Seslendirmeli tanıtım / maskot konuşması** (`synthesize_voiceover` çıktısı → bu workflow). Mevcut talking-avatar (InfiniteTalk) yerine aday | En gelişmiş ses entegrasyonu |
| 7 | `MiniMax+H3+-+Reference+to+Video+Sound+reference+V1` | Ses referansı ile ritim / diyalog / ortam sesi | `ref2va_XUELUO_int8`; DualClock T8; `RunningHub Deepcleaner`, `PT_H3ConcatAVLatent` | Ortam sesi veya müzik ritmine uyan klip | RunningHub'a özel node'lar var; Colab'da eksik node riski |
| 8 | `MiniMax+H3+Movie+Director_Multi-Reference+Audio+Camera Switch` | Çoklu referans + ses + kamera değişimi (çok çekimli sahne), iki geçiş | hybrid; `turbo_v4_ema` | **Hikâyeli reklam / çok açılı ürün tanıtımı** (shot zinciri yerine tek üretim) | RunningHub reklamları içeriyor; mantık #1 ile aynı |
| 9 | `MiniMax+H3+Director+skill+Dual-sample+2K` | `SelfLiftH3Sampler` + `H3SigmaRefiner`, fl2v 4 adım, 2K | fl2va bf16; `fl2v_turbo_4step_v1.2` | **i2v / ilk-son kare** modunda 2K çıktı (bizim i2v / flf2v modlarına doğrudan karşılık) | bf16 model büyük; A100 80 GB |
| 10 | `Minimax+H3+Best+Action+Workflow+turbo+Ref2v+1.8mp` | Hareket ağırlıklı ref2v, 1,8 MP, SelfLift sampler + LMS upscaler | hybrid; `h3_ref2v_turbo_4step_b25-49`, `H3_speed_slider`, `fl2v_lightx2v` | **Hızlı hareket / dinamik kamera** (orbit, crash zoom, unboxing) | Hybrid modelin blok aralıklarına göre ayrılmış turbo LoRA'lar (b0-24 / b25-49) |
| 11 | `MiniMax+H3—2K+Regenerate+Upscaler(benji AI)` | **Var olan videoyu 2K'ya yeniden üretip büyütme**; uzamsal ve zamansal bölme, tiled VAE | `fasth3_omniref_8step`; `open_h3_regenerate_2k_lora`, `dmad…critic`, `MMH3UltimateUpscale` | **Teslim aşamasında son işlem:** LTX/Wan veya H3 çıktısını 2K'ya taşıma (SeedVR2 alternatifi) | Normal model linki notta (HF smhfacct); sansürsüz alternatifi kullanma |
| 12 | `MiniMax+H3_电影质感V2` (sinematik görünüm) | Sinematik görünüm LoRA'sı, 6 görsel + 3 ses + 1 video slotu, 24 fps (17n+5 kare) | `Cobijada…Uncensored` + `H3电影感V2` LoRA | Sinematik renk / ışık hissi; **LoRA'yı normal modelle dene**, sansürsüz modeli kullanma | |
| 13 | `MiniMax+H3+Character+Swap+Video+Editing` | **Videoda karakter değiştirme** (`h3_character_swap_pro`), `MiniMaxH3Unified` | `Cobijada…Uncensored` | Aynı videoyu farklı maskot / modelle yeniden üretme (`@clara` → `@daniel`) | Sansürsüz modeli hybrid ile değiştirmek gerekir |
| 14 | `MiniMax+H3+Image+-+Text+to+Image` | **H3 görsel modeli ile T2I** (6 adım, cfg 1) | `minimax_h3_image_pruned_int8_convrot` + image VAE | **Foto motoru alternatifi** (FLUX 3 Klein'a ek); aynı text encoder, video ile görsel tutarlılık | Pixaroma UI node'ları; çekirdek mantık 6 node |
| 15 | `MINIMAX-H3工作流合集（最新版）` (en son sürüm workflow derlemesi) | 5 / 10 / 15 sn üç ayrı akış + **Çince "yönetmen" sistem prompt şablonları** (9'lu ızgara görsel → video) | fl2va int8; `turbo 4步` (4 adım) LoRA; `MultiRateSamplerEXPT8` | Prompt şablonları → `director.py` / `compose_director_prompt`'a uyarlanabilir | 8/12 GB VRAM notları var |
| 16 | `h3-realistic-skin-resources/workflows/Best…skin realism` | #4'ün Power Lora Loader'lı paket sürümü + README (kurulum komutları) | Singularity v1.3 | #4 ile aynı; **kurulum listesi için başvuru** | |

## 3. Durum → hangi workflow

| İhtiyaç | Workflow | Neden |
|---|---|---|
| Etsy ürün videosu (yapboz / kutu, insan yok) | **#1** (veya düşük VRAM'de #2) | Temiz ref2v, iki geçiş 1080p, ürün fotoğrafları referans |
| Hızlı taslak, CU tasarrufu | **#3** (6 adım) veya #15 (4 adım turbo) | En az adım |
| İlk kare → video (fotoğrafımızı canlandır) | **#9** | fl2v turbo + 2K |
| Dinamik kamera, unboxing, orbit | **#10** | Hareket için ayarlı LoRA'lar |
| El / insan / maskot görünüyor | **#4 / #16** + Skin rehberi (Tier 2 varsayılan) | Cilt gerçekçiliği ile sahne zekâsı dengesi |
| Seslendirme / şarkıya dudak senkronu | **#6** | Native audio lock, sesi birebir korur |
| Ortam sesi / ritim referansı | **#7** | Ses referansı (RunningHub node'ları temizlenmeli) |
| Çok çekimli hikâye tek üretimde | **#8** | Kamera geçişi + çoklu referans |
| Var olan klibi 2K'ya yükseltme | **#11** | Regenerate + uzamsal/zamansal bölme |
| Aynı videoda karakter / maskot değiştirme | **#13** (modeli değiştirerek) | character_swap LoRA |
| H3 ile görsel üretimi | **#14** | Aynı text encoder, video ile tutarlı stil |
| Prompt yazımı | **#15 şablonları + #4 rehberi** | `subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape` yapısı |

## 4. Kullanılmaması gerekenler
- `Cobijada_H3_Hybrid_Uncensored`, `10Eros`, `MysticXXX_MMH3` (#5, #12 ve #13'ün varsayılanları, #2'deki bypass): sansürsüz / NSFW içerik. Etsy politikası ve marka güvenliği açısından risk.
- `nvfp4_awq` text encoder: Colab GPU'larıyla uyumsuz.
- `RunningHub Deepcleaner`, `PT_*` node'ları (#7) ve RunningHub davet / reklam notları (#8): bulut platformuna özgü.

## 5. Uygulamaya taşıma önerisi (öncelik sırasıyla)
1. **Latent upscaler ile iki geçiş:** #1'in deseni. `minimax_h3_latent_upscaler_3d_fp16` ile `graph.py`'ye "Pass 2 ×2" seçeneği eklenir. Etki: 720p yerine 1080p / 2K. En büyük kalite kazancı.
2. **Hybrid `fl2va_ref2va_b25-49-int8` modeli:** iki aile için tek indirme. Profil seçeneği olarak manifest'e eklenir. Etki: daha az indirme ve oturum süresi.
3. **Turbo LoRA'ları güncellemek:** `ref2v_turbo_8step_v1.0_768p`, `fl2v_turbo_4step_v1.2`. Mevcut draft/fast presetlerini besler.
4. **Prompt yapısı:** subject_definitions / retention_analysis / soundscape. `director.py` derleyicisine şablon olarak eklenir.
5. **Ses kilidi (#6)** ve **2K regenerate (#11):** ikinci dalga. Yeni custom node (T8, Goohai, MMH3) kurulumu gerektirir.
6. **İnsan çekimleri için realism LoRA ve tetik token:** isteğe bağlı preset.

Ek custom node'lar (`remote/bootstrap.py` kurulum listesi):
- `T8mars/comfyui-minimax-h3-audio-T8`
- `LBH-123-AI/Comfyui_Minimax_h3_latent_Upscaler`
- `yolain/ComfyUI-Easy-Use`
- `Kosinkadink/ComfyUI-VideoHelperSuite`

rgthree ve KJNodes zaten kurulu. Her yeni ağırlık ve node için bir A100 doğrulama koşusu gerekir; bu koşu CU harcar ve kullanıcı onayı ister.
