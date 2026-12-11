# Yapılacaklar

Tarih: 2026-11-17. Sıra: önce A–D bölümlerindeki işler yapılır, **bütün denetlemeler en sonda** (E bölümü) tek tek koşulur.
Her iş bitince kutusu işaretlenir; iş sırasında çıkan yeni denetleme E'ye eklenir.

Durum özeti: üç model (MiniMax-H3, Wan 2.2, LTX-2.5) ve yan modelleri bağlı; H3 yan modelleri ve LTX 2026-11-17'de
A100'de doğrulandı. Arayüz, toplu üretim, zamanlama, Claude bağlantısı ve masaüstü kabuğu yazıldı.

## A. Üretim akışı (planın "katma değer" bölümü)

- [x] **A1. Taslaktan tama geçiş.** Taslak klipler `05_outputs/drafts/` altında ayrı tutulur; Stüdyo'da taslağı onaylayınca
  aynı seed ile tam kalite sıraya girer. Şu an kalite shot başına elle değiştiriliyor ve taslak, tam klibin üstüne yazıyor.
- [x] **A2. Seed taraması.** Bir shot için N farklı seed ile taslak üret, yan yana göster, birini seç.
- [x] **A3. Kurgu.** Shot'ları sıraya göre tek videoda birleştir (geçişler, isteğe bağlı müzik, ses seviyesi dengeleme);
  `minimax-h3/scripts/edit_promo.py` taşınacak. Çıktı `05_outputs/final/`.
- [x] **A4. Marka kiti.** Logo, renk ve son kart (mağaza adı, çağrı) bir kez tanımlanır, kurguda otomatik eklenir.
- [x] **A5. Çoklu oran çıktısı.** Kurgu sonucunu 9:16 / 4:5 / 1:1 / 16:9 olarak dışa aktar. ("Başka oranda kopyala" projeyi
  kopyalıyor; bu, bitmiş videonun yeniden kadrajlanması.)
- [x] **A6. Kredi bütçesi.** İş başlamadan tahmini CU (ölçülen sürelerden), ayarlanabilir üst sınır, sınır aşılırsa oturumu kapat.
- [x] **A7. Shot şablonları.** Hazır tarifler (kutu açılışı, el yerleştirme, makro, geniş, hero): yeni shot eklerken seçilir,
  prompt ve mod dolu gelir.

## B. Kurulum ve masaüstü programı

- [x] **B1. ffmpeg.** Pakete gömülmeyecek (GPL'li `libx264`, 100+ MB). Program bulamazsa tek tıkla kurmayı önerir;
  yalnız kontrol videosu ve kurgu için gerekir.
- [x] **B2. İlk açılış sihirbazı.** Sırayla: Google girişi, Hugging Face anahtarı, Blender / ffmpeg durumu, çalışma klasörü.
  Şu an bunlar Hesaplar ve Ayarlar ekranlarına dağılmış.
- [x] **B3. Tek-örnek kilidi.** Program ikinci kez açılırsa yeni motor başlatmak yerine açık pencereyi öne getir.
- [x] **B4. Kalıcı iş kuyruğu.** Program kapanıp açılınca iş geçmişi ve zamanlanmış işler kaybolmasın; çalışan Colab
  oturumuna yeniden bağlanabilsin.
- [ ] **B5. Pencere içi davranışlar.** Dosya indirme, klasör sürükle-bırak ve dış bağlantılar masaüstü penceresinde çalışsın
  (yazıldı, hiç denenmedi; bozuksa düzelt).
- [ ] **B6. Otomatik güncelleme ve imza.** Yeni sürümü program kendisi önersin; Windows "bilinmeyen yayıncı" uyarısı için
  kod imzalama (ücretli sertifika gerekir, karar senin).
- [ ] **B7. macOS paketi.** Bir Mac'te derleme gerekir; Apple geliştirici hesabı yoksa "sağ tık → Aç" ile çalışır.
  Hazırlık yapıldı (macOS paket ayarı, kabukta Unix kapanışı); adımlar ve bakılacak yerler: `docs/macos-derleme.md`.

## C. Modeller

- [x] **C1. LTX zamansal büyütücü** (x2 kare, 0,3 GB): ağır çekim / 48 fps. Küçük iş.
- [ ] **C2. LTX tam model (`dev`)** — **beklemede:** Lightricks ve ComfyUI bu model için açık bir iş akışı yayımlamadı
  (yayımlanan 18 iş akışının ve 4 şablonun hepsi damıtılmış modeli kullanıyor). Adım sayısı, CFG ve zamanlama için
  doğrulanabilir bir kaynak çıkana kadar bağlanmayacak; uydurma ayarlarla bağlamak kredi israfı olur.
- [ ] **C3. LTX kontrol modunu resmî iş akışıyla karşılaştır.** `LTX-2.5_ICLoRA_Layout_To_Render_Two_Stage_Distilled.json`
  kapalı depoda; dosya proje klasörüne konunca grafik onunla hizalanır (referanssız kullanım, iki aşama).
- [ ] **C4. 80 GB kart profilleri** (H3 bf16, Wan fp16): kartın 40 mı 80 mi olduğu oturum açılınca belli olduğundan üretim
  akışında değişiklik ister. Kazancı küçük; en sona.
- [ ] **C5. LTX prompt zenginleştirici**: promptları Claude yazdığı için büyük olasılıkla gereksiz; yapılmayabilir.
- [x] **C6. Eski proje dosyaları.** `starry_night_etsy` ve `starry_night_promo` eski mod adlarını (`i2va`, `fl2va`) kullanıyor;
  ya dönüştür ya da açılışta uyar.

## D. Küçük düzeltmeler

- [x] **D1.** Onay penceresi indirme boyutunu eksik gösteriyor (yan modellerin dosyalarını saymıyor: 53,9 GB dedi, 85,3 GB indi).
- [x] **D2.** Lisans uyarı metinleri Türkçe karakter içermiyor.
- [x] **D3.** Hugging Face depo denetimi şartların gerçekten kabul edilip edilmediğini ayırt etmiyor (anahtar varsa "tamam" diyor).
- [x] **D4.** `docs/entegre-sistem.md` içindeki yan model tablosu eski (LTX ve H3 yan modellerini "denenmedi" gösteriyor).
- [x] **D5.** Hesap değiştirme: Colab aracında çıkış komutu yok; arayüze "hesabı değiştir" yardımı.

## E. Denetlemeler (en sonda, tek tek)

Gerçek Colab oturumu isteyenler kredi harcar.

- [x] **E1.** Toplu üretim: birden fazla proje tek işte, aynı modeli kullananlar tek oturumda.
- [x] **E2.** "Hazırla ve üret" işi: önce Blender render'ı ucuz kartta, sonra videolar A100'de.
- [x] **E3.** Zamanlanmış iş: belirli saatte kendiliğinden başlayıp bitmesi.
- [ ] **E4.** Webhook bildirimi (iş bitince dış adrese haber).
- [ ] **E5.** Google Drive yedeği.
- [ ] **E6.** Google hesabına arayüzden sıfırdan giriş.
- [ ] **E7.** 40 GB'lık A100'de H3 referans / kontrol modları ve LTX (şimdiye dek hep 80 GB kart çıktı; şansa bağlı).
- [x] **E8.** H3 referans ve kontrol modlarında tam kalite: kutudaki yazı taslakta bozuk çıkıyor, tamda düzeliyor mu.
- [x] **E9.** Wan 2.2 kontrol modu, çıktı seçme düzeltmesinden sonra.
- [ ] **E10.** Claude ile uçtan uca: Claude projeyi hazırlar, program üretir, nota göre "Yeniden değerlendir".
- [x] **E11.** Kurulum paketi: yeniden derle, kur, kurulu programdan bir üretim yap; mümkünse Python olmayan temiz bir bilgisayarda.
- [x] **E13.** LTX zamansal büyütücü (48 fps): resmî şablonun sadeleştirilmiş hâli, hiç çalıştırılmadı.
- [x] **E14.** Taslak üretimi, seed taraması ve kredi sınırı gerçek oturumda.
- [ ] **E15.** Masaüstü penceresinde indirme, sürükle-bırak, dış bağlantı (B5).
- [ ] **E12.** A–D'de eklenen her özellik için birer gerçek deneme (iş bittikçe buraya yazılır).

## Önerilen sıra

1. D1–D4 (küçük, hızlı).
2. A1, A2, A6 (taslak akışı ve bütçe: krediyi doğrudan koruyan işler).
3. A3, A4, A5, A7 (kurgu ve marka: videoyu teslim edilebilir hâle getiren işler), B1 bununla birlikte.
4. B2, B3, B4, B5 (programı başkasına verilebilir kılan işler).
5. C1, C2, C3, C6.
6. B6, B7, C4, C5 (isteğe bağlı; karar gerektirenler).
7. E bölümü.

## Denetleme sonuçları (2026-11-17)

Hepsi programın kendi sunucusu üzerinden, gerçek Colab oturumlarıyla. Kart her seferinde A100-SXM4-80GB çıktı.

| # | Ne denendi | Sonuç | Harcama |
|---|---|---|---|
| E1 + E13 | İki LTX projesi tek işte; biri zamansal büyütücüyle | Tek oturum, iki klip. 48 fps klip: 241 kare, 5,02 sn, sesli, kareler tutarlı (üretim 114 sn; 24 fps eşdeğeri 67 sn) | 1,02 CU |
| E14a | Seed taraması (aynı shot, 3 seed, taslak) | Üç taslak `drafts/` altına indi; tam klip ve dizini değişmedi; arayüz verisinde üç taslak "güncel" | 0,69 CU |
| E14b | Kredi sınırı (0,3 CU'ya ayarlanıp iş başlatıldı) | Oturum kendiliğinden kapandı, hata kodu `budget`, inen taslak projede kaldı. Sınırı ~2 dk geç yakaladı → denetim aralığı sınıra yaklaştıkça sıklaşacak şekilde düzeltildi | 0,43 CU |
| — | İş geçmişinin yeniden başlatmadan sonra kalması | Sunucu yeniden başlatıldı; dört iş durumlarıyla geri geldi | — |
| E3 | Zamanlanmış iş (2 dk sonrasına) | Saatinde kendiliğinden başladı, klip indi, oturum kapandı | 0,48 CU |
| E9 | Wan 2.2 kontrol modu (çıktı seçme düzeltmesinden sonra) | Üretilen klip indi (girdi videosu değil); kamera derinlik videosunu izliyor | 0,72 CU |
| E8 | H3 referans ve kontrol, tam kalite | Görüntü taslaktan net. Kutudaki yazı yine uydurma: **referans görselde yazı yok**, model kendi yazıyor. Sorun kalite ayarı değil; yazı isteniyorsa referans görselde gerçek yazı olmalı, istenmiyorsa prompt'ta yazıdan söz edilmemeli | 1,67 CU |
| E2 | "Hazırla ve üret" (Blender + video) | T4'te render (59 sn, 0,02 CU) → kare projeye indi → A100'de Wan klibi | 0,26 CU |
| — | Boş kart bekleme | İki kez gerçek koşulda: A100 yoktu, 2 dk sonra yeniden denendi ve bağlandı | 0 |

| E11 | Kurulum paketi: derle, sessiz kur, kurulu programdan üret | **İlk denemede hata:** paketlenmiş motor sanal makineye gönderilecek betikleri içermiyordu (PyInstaller `--collect-data` `.py` dosyalarını almaz); oturum açılıp hemen kapandı, harcama 0. Betikler pakete eklendi, `studio selfcheck` komutu yazıldı ve derleme artık onu çalıştırıyor (14/14). İkinci denemede kurulu programdan LTX klibi üretildi; kurulu programda kurgu da çalıştı (iki oran). Paketteki `colab.exe` kullanıldı | 0,52 CU |

Toplam 5,79 CU (bakiye 320,56 → 314,77). Her işten sonra açık oturum sayısı 0 olarak doğrulandı.

Kurulum paketi yalnız bu bilgisayarda denendi (Python ve Colab girişi zaten vardı): temiz bir bilgisayarda kurulum hâlâ denenmedi.

**Karar bekleyen:** kurulu program projeleri `%USERPROFILE%\Documents\Colab Video Studio` altında tutuyor. Bu bilgisayarda
"Belgeler" OneDrive'a yönlendirilmiş (`OneDrive\Belgeler`), yani program kullanıcının gördüğü Belgeler klasörünü değil, ayrı bir
klasörü kullanıyor. Gerçek Belgeler'e geçmek videoları OneDrive'a eşitler (istenebilir de, istenmeyebilir de).

Not: bir işte A100 hiç bulunamadı (`no_capacity`, harcama yok); bekleme süresi verilince ikinci denemede bağlandı.
