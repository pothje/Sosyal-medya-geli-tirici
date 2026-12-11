# Faz B — Bilgi mimarisi kararı (26 Kas)

Ham veri:
- `faz-b-raw.json`: 3 öneri, 12 hakem oyu, sentez spec ve ilk denetim.
- `faz-b-revizyon.json`: revizyon delta'sı, son denetim ve MVP.

Mockup: https://claude.ai/artifact/7cv55fuqYHB2R8eE6RyC94 (4 artboard; yalnızca sahibine açık).

## Puanlar (4 hakem açısı: işler / CU güvenliği / esneklik / maliyet)
- **project · Proje Masası: 6,38** (7 / 7 / 6,5 / 5). Kazanan.
- review · çapraz proje inceleme kuyruğu: 6,25 (7 / 7 / 7 / 4).
- stage · aşama sayfaları: 5,75 (7 / 6 / 6 / 4).

## Kazanan model
"Bir ürün = bir proje = bir masa." Varsayılan duruş İncele → Çalıştır → Teslim et. Tam düzenleme bir adım ötede, İnceleyici'nin Gelişmiş bölümünde.
- **Üst çubuk:** proje seçici (⌘P), Proje ve Kütüphane sekmeleri, tek "İşler" çipi (bakiye + yaş + durum), Ayarlar.
- **Masa:** başlık (model çipleri, aşama şeridi, Ekle, "Çalıştır… (n öğe)"), kalıcı banner'lar (Claude değişikliği / koşu / hata + devam), üç panel (Yapı / Tuval + Sürümler / İnceleyici).
- **Tek CU kapısı "Çalıştırma Onayı":**
  - sunucu run-plan'i, plan_id ve 428 kapısı;
  - aşama başına GPU ve tahmin (Ölçülen / Model tablosu);
  - koşu başına CU sınırı;
  - "GPU bulunamazsa bekle" (15 dk);
  - "Kalan aşamalardan devam et";
  - Esc ve Enter başlatmaz.
  - tools/check_run_gate.sh, `api.start/batch/resumeSession` çağrılarının yalnızca bu dialog'da olduğunu denetler.
- **Teslim:** kontrol listesi (Etsy fotoğrafları / Video kurgusu / Baskı / Kutu etiketi / Mobil / Paket); hepsi yerel ve 0 CU.

## Revizyon
2 tur yapıldı. Engelleyici kalmadı. 4 önemli boşluk açık; hepsi uygulama ayrıntısı ve Faz C'de çözülecek:
- eski bir take seçildiğinde zincirdeki alt fotoğrafların güncellik durumu;
- oturum sınırını aşan bir zincirin girdileri;
- resume'un iki anlamı (devam vs kurtar);
- karışık profilli runner resolver.

## MVP (ilk sürüm)
C0 → C1 → C2 → C3 → C4 → C5 → C8:
- C0: doğru foto durumu (B1, bucket düzeltmesi).
- C1: run-plan, kapı, aşama sonuçları, dedupe; zamanlayıcı kapalı; dürüst no_capacity mesajı.
- C2: render, foto ve video için tahmin ve tek CU sınırı (media yok).
- C3: Çalıştırma Onayı ve İşler çipi.
- C4: öğe CRUD (POST/PATCH/DELETE), revizyonlar, kilitli kayıt, take seçimi, export koruması.
- C5: Proje Masası.
- C8: Teslim temeli (0 CU).

**Ertelenenler:**
- B16: foto projesine video ekleme ← kullanıcı kararı 3'e aykırı, sorulacak.
- B15: proje arşivi ve silme; B14: çöp ← kullanıcı kararı 3'e aykırı, sorulacak.
- Projeler dizini ve Board (C7).
- Claude değişiklik incelemesi (C9).
- Qwen (B17).
- Kütüphane hazırlık göstergeleri (C11).
- Media'nın Colab'da tahmini.
- Ayarlar temizliği.

Kabul ölçütleri `faz-b-revizyon.json` → `mvp.acceptance` altında. Önemli bir uyarı: C0 merge edilmeden gerçek workspace'e karşı `studio serve` çalıştırılmayacak, çünkü `make_plan` `.cache` yazıyor. Testler bir kopya projede (Çoğalt) yapılacak.
