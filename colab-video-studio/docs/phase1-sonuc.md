# Phase 1 — yürüyen iskelet: ilk gerçek üretim

Tarih: 2026-11-16 · Komut: `studio run projects\starry_night_promo --only s3_macro`

## Sonuç

`s3_macro` (i2va, 124 kare) gerçek A100-80GB oturumunda uçtan uca üretildi ve
`05_outputs/renders/s3_macro.mp4` olarak indi: 768×1344, 24 fps, 124 kare, h264 + aac, 2.2 MB.
Tarayıcı kullanılmadı; tek komut.

| Aşama | Süre |
|---|---|
| Oturum açma + paket gönderme (1.2 MB) | ~25 sn |
| ComfyUI + node'lar + bağımlılıklar (`uv`, sürüm kilitli) | 11 sn |
| Ağırlıklar, 54 GB (HF → yerel disk) | 369 sn |
| ComfyUI başlatma (model node'u kayıtlı) | 36 sn |
| İlk klip (model yükleme dahil, 10 adım) | 252 sn |
| İndirme + doğrulama + oturumu kapatma | ~15 sn |
| **Toplam** | **740 sn, 1.76 CU** |

Kayıtlı sürümler: ComfyUI `e9afbccc`, rgthree-comfy `bc48c6aa`, KJNodes `70701d2a`;
torch 2.14.1+cu130, numpy 2.4.6 (kilitli, kurulum bunları değiştirmedi).

## Yolda bulunanlar

- **HF 429 (hız sınırı):** ilk denemede `HF_XET_HIGH_PERFORMANCE=1` ile hesapsız indirme 53 sn sonra
  CDN'den 429 aldı. Ayar varsayılandan çıkarıldı; indirme 5 denemeye kadar bekleyip sürdürüyor.
  Hata yolu doğru çalıştı: VM hatayı yazdı, yerel taraf raporlayıp oturumu kapattı (~0 CU).
- **Zincir testi ucuz yapılabiliyor:** `--gpu cpu` ile GPU'suz oturumda tüm akış 60 sn / 0.01 CU;
  VM "GPU yok" deyip duruyor. Gerçek A100'den önce her değişiklikte koşulmalı.
- **Çıktı tamponlaması:** `studio` çıktısı boruya yazılırken satır satır akmıyordu; düzeltildi.
- İlk 21 GB'lık dosya 281 sn, sonraki 27 GB'lık 72 sn sürdü (HF tarafında değişken hız).

## Çoklu shot kuyruğu ve yeniden çalıştırma (aynı gün)

`studio run projects\starry_night_promo` — beş shot'ın tamamı üretildi; üç çalıştırmada.

| Çalıştırma | Üretilen | Süre | CU | Not |
|---|---|---|---|---|
| 1 | s3_macro | 740 sn | 1.76 | ilk uçtan uca üretim |
| 2 | s1_unboxing (+ s2 üretildi ama kayboldu) | 1105 sn | 2.53 | indirme hatası çalıştırmayı düşürdü (aşağıda) |
| 3 | s2_hand_place, s4_wide, s5_hero | 1454 sn | 3.29 | s1 ve s3 "güncel" diye atlandı; 0 indirme hatası |

Klip süreleri (10 adım, 768×1344): ilk klip model yüklemeyle 252–321 sn, sonrakiler **231 sn**.
fl2va (ilk+son kare) ve i2va aynı oturumda art arda çalıştı; model bellekte kaldı.
Beş klip de 768×1344, 24 fps, h264 + aac. Uç uca eklenmiş önizleme: `05_outputs/promo_onizleme.mp4` (26.6 sn).

**Çalıştırma 2'deki hata (düzeltildi):** `s2_hand_place.mp4` VM'de üretildi ama `colab download`
üç kez üst üste başarısız oldu. Orkestratör bunu ölümcül sayıp oturumu kapattı; s2 ve sıradaki
shot'lar kayboldu. Kök neden bilinmiyor (hata metni kaydedilmiyordu). Düzeltme: indirme hatası
çalıştırmayı durdurmaz, her turda yeniden denenir, hata metni saklanır; kuyruk bittikten sonra
10 dk daha denenip ancak o zaman "üretildi ama indirilemedi" diye raporlanır.

**`colab exec` sessizlik sınırı (düzeltildi):** varsayılan 30 sn çıktısız kalınca exec akışı kopuyordu
(VM'deki iş sürüyordu ama `exec.log` kesiliyordu). Artık `--timeout 0`.

## Plandan bilinçli sapmalar (Phase 2'ye)

- comfy-cli + snapshot yerine doğrulanmış reçete (git clone) + commit kaydı kullanıldı.
- OOM'da `VAEDecodeTiled` ile yeniden deneme yok.
- Ağırlık profili her iki VRAM kovası için aynı (`validated-40`); 80 GB profili doğrulanmadı.
- HF token desteği yok (H3 deposu kapalı değil); 429 sürerse eklenecek.
- colab-mcp sürücüsü yazılmadı (Phase 0 kararı: etkileşimli yedek).

## Henüz doğrulanmayanlar

- A100-40GB gelirse davranış (bu oturumlarda hep 80 GB geldi).
- İndirme hatasının kök nedeni ve yeni yeniden-deneme yolunun gerçek VM'de tetiklenmesi (yalnız yerel testte sınandı).
- Yerel süreç çalışma ortasında ölürse toparlanma (VM bekleyip kendini kapatır; çıktılar kaybolur).
- 5'ten fazla shot'lı uzun kuyruk ve `/free` adımı gerçek VM'de.
