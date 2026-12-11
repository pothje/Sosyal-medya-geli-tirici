# Colab'da Blender render'ı — deneme sonucu

Tarih: 2026-11-16 · Betikler: `spikes/colab_blender_spike.py` (yerel), `spikes/vm_blender_render.py` (VM) ·
Sahne: `src/studio/blender/puzzle_scene.py` ile kurulan snowman puzzle sahneleri (4 kare, 896×1120).

## Soru

Yerelde kurulan `.blend` sahnesini Colab'a gönderip orada render almak işe yarıyor mu, ne kadar sürüyor, kaç CU harcıyor?

## Sonuç (T4, standart RAM, 1,15 CU/saat)

| Adım | Süre |
|---|---|
| Oturum açma | 12–68 sn |
| 4 sahne yükleme (7,9 MB, görsel `.blend` içine gömülü) | 21–32 sn |
| Blender 5.3.0 indirme (407 MB) | 2,5 sn |
| Arşivi açma | 31 sn |
| Sistem paketleri (apt) | 2–3 sn |
| **Cycles + OptiX, 128 örnek, kare başına** | **33–38 sn** (ilk kare 38 sn) |
| 4 PNG indirme | 20 sn |
| **Toplam oturum** (2 başarısız EEVEE denemesi dahil 6 dk boşa) | 680 sn, **~0,13 CU** |

EEVEE denemeleri olmasaydı aynı iş yaklaşık 5 dakika ve ~0,1 CU tutardı.

- **Cycles (GPU) çalışıyor.** `CYCLES_DEVICES`: Tesla T4 CUDA + OPTIX. Çıktılar yerel EEVEE render'ıyla aynı kadraj ve renkte; gölgeler biraz daha yumuşak.
- **EEVEE ekransız Colab'da kullanılamıyor (şimdilik).** GPU sürücüsünü bulamayıp Mesa yazılım render'ına düşüyor:
  96 örneğin 25'i 2 dk 46 sn sürdü (kare başına ~10 dk), ardından `EGL_BAD_MATCH` hatası. Vulkan da açılamadı
  (`Unable to initialize a Vulkan 1.1 instance`).
  - Neden (kısmen doğrulandı): `ldconfig -p` içinde `libEGL_nvidia` / `libGLX_nvidia` yok, glvnd ICD dosyaları da yok.
  - Denenmedi: NVIDIA kütüphaneleri `/usr/lib64-nvidia` altında olabilir (ldconfig önbelleğinde görünmez); ICD dosyası
    o yolu göstererek yazılırsa EEVEE GPU'da çalışabilir. Bir sonraki denemenin konusu.

## Yerelle karşılaştırma

Aynı dört kare yerelde EEVEE ile **kare başına 9–10 sn** sürüyor. Yani bu tür hafif sahnelerde tek kare için Colab
hız kazandırmıyor (oturum açma + kurulum ≈ 1,5–2 dk sabit maliyet). Colab'ın kazandırdığı durumlar:

- Cycles ile ağır sahneler veya uzun animasyonlar (yüzlerce kare),
- Render'ın zaten açılmış üretim oturumunda, ağırlıklar inerken yapılması (ek oturum maliyeti sıfır),
- Kullanıcının bilgisayarında GPU olmaması.

## İlk denemeden çıkan dersler

1. İlk denemede EEVEE ~10 dk çıktı vermeden çalıştı, `colab exec` akışı "Connection was lost" ile koptu ve yerel betik
   VM'deki işi beklemeden oturumu kapattı. Düzeltme: VM betiği **arka planda** başlatılıyor (`start_new_session`),
   sonuç `results.json` yoklanarak bekleniyor; exec akışına bağımlılık yok.
2. Her render'ın süre sınırı var (EEVEE 180 sn, Cycles 300 sn); ilk dosyada çalışmayan yol sonraki dosyalarda denenmiyor.
3. `results.json` her adımda atomik olarak güncelleniyor; yarıda kalsa bile ölçümler kaybolmuyor.
4. Ölü-adam zamanlayıcısı (30 dk) ve `finally: stop` sayesinde iki denemede de açık oturum kalmadı.

## Ürünleştirme için öneri (`studio render`)

- Motor seçimi: Colab'da varsayılan **Cycles + OptiX**; EEVEE yalnız GPU EGL yolu doğrulanırsa.
  Sahne EEVEE için kurulduysa kullanıcıya "Colab'da Cycles ile render edilecek, görünüm biraz farklı olabilir" notu.
- Tüm sahneler tek oturumda sırayla; Blender kurulumu oturum başına bir kez (~35 sn).
- Tercihen üretim oturumunun içinde: paket açıldıktan sonra, ağırlık indirmesiyle paralel.
- `.blend` dosyalarında görseller gömülü (pack) olmalı; Blender sürümü yereldekiyle aynı olmalı.
