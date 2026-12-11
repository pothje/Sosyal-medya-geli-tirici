# Phase 2 — Wan 2.2 (14B) adaptörü

Tarih: 2026-11-16 · Komut: `studio run projects\starry_night_wan`

## Sonuç

Wan 2.2 adaptörü gerçek A100-80GB oturumunda ilk denemede çalıştı. İki mod da doğrulandı
(**hızlı ayar** ile): ilk+son kare (`flf2v`) ve tek kare (`i2v`). Çıktılar 720×1280, 16 fps,
81 kare (5.1 sn), h264, **sessiz** (Wan senkron ses üretmez).

| Aşama | Süre |
|---|---|
| A100 oturumunun atanması (kapasite sıkışıktı) | ~4.5 dk |
| ComfyUI kurulumu (özel node yok) | 10 sn |
| Ağırlıklar, 38 GB (4 temel + 2 LoRA) | 104 sn |
| ComfyUI başlatma | 36 sn |
| `w1_hand_place` (flf2v, hızlı) | 156 sn |
| `w2_macro` (i2v, hızlı) | 150 sn |
| **Toplam** | **939 sn, 1.43 CU** |

Görsel kontrol: `w1`'de el parçayı alıp yerine koyuyor ve verilen son karede (tamamlanmış bulmaca)
bitiyor; `w2`'de kamera kayıyor. ComfyUI commit: `e9afbccc`.

## Graf nereden geldi

H3'ün aksine elde doğrulanmış bir reçete yoktu. Kaynaklar (2026-11-16'da okundu):
- `Comfy-Org/workflow_templates`: `video_wan2_2_14B_flf2v.json`, `video_wan2_2_14B_i2v.json`
- `comfyanonymous/ComfyUI`: `comfy_extras/nodes_wan.py` (`WanImageToVideo`, `WanFirstLastFrameToVideo`)

Yapı: yüksek-gürültü modeli ilk `split_step` adımı, düşük-gürültü modeli kalanını örnekler.

| Mod | Ayar | Adım | cfg | Geçiş | shift | LoRA |
|---|---|---|---|---|---|---|
| i2v | full | 20 | 3.5 | 10 | 5 | — |
| i2v | fast | 4 | 1 | 2 | 5 | lightx2v 4-adım |
| flf2v | full | 20 | 4 | 10 | 8 | — |
| flf2v | fast | 4 | 1 | 2 | 5 | lightx2v 4-adım |

Projede `preset: "fast" | "full"` (varsayılan `full`); `steps`, `cfg`, `shift`, `split_step`,
`negative` proje ya da shot düzeyinde ezilebilir.

## Tam kalite ayarı: doğrulanmadı, maliyet tahmini

Ölçülen adım süresi (720×1280, 81 kare, cfg 1): `w1`'de 15.8 sn/adım, `w2`'de 33 sn/adım
(aradaki farkın nedeni bilinmiyor). Tam ayar 20 adım ve cfg > 1 olduğu için adım başına iki geçiş
yapar: **klip başına kabaca 11–22 dakika, 1.7–3.3 CU** (tahmin; ölçülmedi).
`full` grafı `fast`'ten yalnız LoRA node'larının yokluğu ve sayısal ayarlarla ayrılıyor; yine de
gerçek A100'de bir kez çalıştırılmadan "doğrulandı" sayılmamalı.

## Kontrol videosu (Wan 2.2 Fun Control) — graybox'tan video

Komutlar: `studio graybox projects\wan_control_demo --name demo` → `studio run projects\wan_control_demo`

Shot biçimi:
```json
{"id": "c2", "mode": "control", "control": "demo_depth.mp4", "ref": "cozy_desk.png", "prompt": "..."}
```
`control` → `04_assets/blender_graybox/`, `ref` → `04_assets/references/` altında aranır.

**Akış**
1. `studio graybox` Blender'ı ekransız çalıştırır: graybox sahnesinden `<ad>_graybox.mp4` (gölgeli
   önizleme) ve `<ad>_depth.mp4` (derinlik: yakın beyaz, uzak siyah) üretir. Derinlik aralığı
   kameradan atılan ışınlarla **yalnız görünen yüzeylerden** hesaplanır. `--blend` ile kendi sahnen,
   verilmezse örnek masa sahnesi. Yerelde 81 kare × 2 geçiş, 720×1280: ~85 sn.
2. Plan sırasında kontrol videosu ffmpeg ile modelin beklediği biçime uydurulur (16 fps, 81 kare,
   proje boyutu; kısa ise son kare tutulur) ve `05_outputs/.cache/control/` altına yazılır.
3. VM'de `LoadVideo` → `GetVideoComponents` → `Wan22FunControlToVideo`; model çifti
   `wan2.2_fun_control_high/low_noise_14B_fp8_scaled` (i2v modellerinin yerine iner).

**A100 doğrulaması (2026-11-16, hızlı ayar):** 2 shot, 783 sn; klip başına 159 sn; ağırlıklar 38 GB / 100 sn.

| Shot | Girdi | Sonuç |
|---|---|---|
| `c1_depth` | yalnız derinlik videosu + prompt | **Başarısız:** çıktı derinlik videosunun aynısı (gri derinlik haritası) |
| `c2_depth_ref` | derinlik videosu + referans görsel + prompt | Gerçek sahne; kamera yaklaşması derinlik videosunu izliyor, görünüm referanstan |

Karşılaştırma: `docs/img/wan-fun-control-karsilastirma.jpg` (üst: kontrol, orta: c1, alt: c2; ilk/orta/son kare).

**Çıkan kurallar**
- Hızlı ayarda **`ref` zorunlu**; motor referanssız kontrol shot'ını plan aşamasında reddeder.
  Tam ayarda referanssız üretim denenmedi (engellenmiyor).
- Referans görsel ile graybox **aynı sahne ve kameradan** gelmeli. Denemede referans başka bir
  sahnenin karesiydi: görünüm ve yerleşimin çoğu referanstan geldi, graybox'taki nesnelerin
  konumu ancak kabaca izlendi. Doğru kullanım: aynı Blender sahnesinin dokulu ilk karesi (`ref`)
  + derinlik videosu (`control`). Bu eşleşmiş kullanım **henüz denenmedi**.
- Derinlik dışındaki kontrol türleri (kenar, düz graybox) denenmedi.
- İkinci klipte düşük-gürültü aşaması adım başına ~2 kat yavaş (35 sn'ye karşı 17 sn); nedeni bilinmiyor.

## Bu adımda motorda değişenler

- Şema çok-modelli: modlar `i2v` / `flf2v` / `l2v` (eski `i2va` / `fl2va` takma ad); verilmeyen
  ayarlar ve `fps`/`length` adaptörün model varsayılanından gelir. H3 projelerinin özetleri değişmedi.
- Manifest'te depo yolu ≠ `models/` yolu olabilir (`split_files/…` → `dest`); VM'de taşınır.
- Adaptör, ağırlık listesini shot'lara göre verir (LoRA yalnız hızlı ayar varsa iner).
- Model başına zaman sınırları (`limits`): Wan için iş sınırı 90 dk.

## Kapasite bulgusu

Aynı gece bir deneme `colab new --gpu A100 --high-mem` aşamasında durdu: Colab
`…/tun/m/assign…: Service Unavailable` döndürdü (CLI ~4 dk deneyip vazgeçti). Oturum açılmaz,
harcama olmaz, başka karta kendiliğinden düşülmez. Motor bunu "A100 şu an müsait değil" diye
raporluyor. Otomatik bekleyip yeniden deneme henüz yok.

## Henüz doğrulanmayanlar

- `full` ayar (yukarıda).
- A100-40GB'de Wan (iki 14 GB model + LoRA; bu oturumlarda hep 80 GB geldi).
- 81 kareden uzun klipler ve 16 fps dışı kullanım.
