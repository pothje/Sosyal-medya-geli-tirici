# Faz A — Kullanıcı İşleri → Gereken Ekranlar (doğrulanmış)

Kaynak: Workflow `wf_d07dd187-d31`, 6 ajan. 4 paralel haritalama yapıldı: backend API, mevcut UI, workspace verisi ve referans kalıplar. Ardından sentez ve kanıt denetimi geldi. Denetim 58 iddiayı kontrol etti: 46'sı doğrulandı, 11'i yanlış çıktı ve düzeltildi, 1'i kanıtsız. Ham veri: `faz-a-raw.json`.
Kod değişikliği yapılmadı. Colab ve CU kullanılmadı.

## 1. Ana teşhis
1. **Durum bilgisine güvenilemiyor.** Üretilmiş her foto "Güncel değil" görünüyor.
   - Kök neden: bucket uyuşmazlığı. `Workspace._photos` ve `photos_pending`, `make_plan(bucket='40')` ile `distilled-bf16` profilini planlıyor. L4 koşuları ise bucket `24` ile `distilled-int8` kullanıyor. `job_digest` profili içerdiği için özetler hiç eşleşmiyor.
   - Kanıt: workspace'teki 33 kaydın 33'ü int8 / L4. Bu teşhis kod ve veriden çıkarıldı, çalıştırılarak denenmedi.
   - Etkisi: tamamen üretilmiş projelerde "Bekleyenleri Üret" boş iş yapıyor. villa (23 foto) ve brand_kit (12 foto) ise gerçekten üretilmemiş; orada tek tık gerçek L4 oturumu açıyor ve CU harcıyor. Liste, GPU bilgisi ve tahmin gösterilmiyor.
2. **CU harcayan hiçbir yolda onay adımı yok.** Backend `estimate` değerini hesaplıyor ama arayüz bunu hiçbir yerde göstermiyor. Eski UI'daki `ConfirmRun` onay penceresi yeniden yazımda kayboldu (bu bir gerileme).
3. **Gerçek iş akışı arayüzden başlatılamıyor.** 12 işin 7'si `pipeline` türündeydi ve hepsini silinen eski UI başlattı: "Tam akış" butonu ve Board toplu çalıştırma. Yeni UI `pipeline`, `media` ve `cloud` türlerini başlatamıyor.
4. **Sonuçlar ekrana geri dönmüyor.** İş bittiğinde proje detayı yeniden yüklenmiyor. Video taslakları CU harcıyor ama hiçbir yerde gösterilmiyor.
5. **Düzenlemeler sessizce kayboluyor.** Tek taslak `ProductionView` içindeki yerel state'te tutuluyor. Proje veya bölüm değiştirince, AI butonu Ayarlar'a yönlendirince ya da bir dialog güncellenince taslak siliniyor.
6. **Son adımlar uygulamada yok.** Baskı dosyası, kutu etiketi, overlay ve mobil QC yalnızca MCP üzerinden yapılabiliyor. Şimdiye kadar hiç Etsy paketi dışa aktarılmadı.
7. **Video kurgu aşaması geç başarısız oluyor ve yedeği yok.** Kurgu L4 `no_capacity` hatasıyla düştü. Oysa yerel, 0 CU'luk kurgu, kompozit, QC ve post işlemleri HTTP'de hazır ama arayüze bağlı değil.
8. **Kütüphanede kullanıcı yönlendirilmiyor.** 7 varlığın referansı yok, ama kaynak sheet'ler hazır: mevcut "Brand Kit Eşitle" butonuyla 0 CU'ya düzeltilebilirler. Arayüz bunu kullanıcıya hiç söylemiyor. Scene Builder yeniden yazımda kayboldu ve hiçbir proje `@handle` kullanmıyor.
9. **Sürüm seçimi yok.** `versions` verisi ve `selectPhotoVersion` hazır ama arayüze bağlı değil.
10. **Çıkmaz yollar var:**
    - foto `Taslak (L4)` butonu HTTP 400 dönüyor (`r_job_start` yalnız `generate` türünde taslağa izin veriyor);
    - FLUX ile açılan bir projeye sonradan video eklenemiyor;
    - uzatılan bir shot zinciri birleştirilemiyor;
    - BYOK anahtarları hiçbir yerde kullanılmıyor;
    - ComfyUI URL'sini kullanan bir yer yok;
    - VideoInspector'daki post ayarları hiç çalıştırılmıyor.
11. **Harcama ancak sonradan görülüyor.** Toplam veya haftalık CU görünümü yok. CU limiti 0, ayrıca render ve media işlerini kapsamıyor.
12. **Ekran aşırı yüklü.**
    - Orta araç çubuğunda 6'ya kadar buton var ve başlık "01·" diye kesiliyor.
    - Uzman parametreler (Seed, Denoise, CFG, Shift, NAG, i2v/flf2v…) birincil yüzeyde duruyor.
    - Foto ve video inspector'ları birbiriyle tutarsız.

## 2. Kullanıcı işleri (öncelik / sıklık)
**Temel (core):**
- J01 Yeni ürün için çekim kurmak: proje, teslim formatı, girdiler, çoğaltma.
- J02 Projeyi uçtan uca tek onayla çalıştırmak: Blender, foto, video, post.
- J03 Çalıştırmadan önce ne olacağını ve maliyetini görüp onaylamak.
- J04 Ürüne sadık listing fotoğrafları üretmek: layout, kilitli piksel, overlay.
- J05 Neyin bittiğini, neyin gerçekten iş beklediğini ve nedenini görmek.
- J06 Doğru take'i seçmek, karşılaştırmak, 0 CU ile geri almak.
- J07 3D puzzle sahnelerini ve render pass'lerini hazırlamak.
- J08 Etsy listing paketini teslim etmek: sıra, video, rozet, mobil QC.
- J09 Baskı dosyasını (300 DPI) ve kutu etiketini hazırlamak.
- J12 Referanslı marka kütüphanesini (`@handle`) tutmak.
- J15 Çalışan işi izlemek, durdurmak veya kurtarmak, CU harcamasını takip etmek.
- **(Denetim ekledi)** Kapasite hatasından kurtulmak: aynı koşuyu başka GPU ya da bekleme süresiyle yeniden denemek, bitmiş aşamaları atlamak. Backend `gpu` ve `wait_capacity_min` parametrelerini zaten destekliyor.

**Destek (supporting):**
- J10 Kısa ürün klipleri üretmek.
- J11 Videoyu bitirmek: kompozit, QC, kurgu.
- J13 Kütüphaneden yeni çekim oluşturmak.
- J16 Hesapları bağlamak.
- J17 GPU seçimi ve CU sınırları.
- J18 Araç zinciri sağlığı.
- J19 Claude Code ile spec yazmak, notları görmek.

**Denetimin eklediği diğer işler:**
- çok projeli Board ile toplu çalıştırma (`POST /api/batch`, `batchPatch`);
- marka kimliği ayarları (`settings.brand`; kullanılıyor ama alanı yok);
- proje notlarını görmek;
- koşu sırasında yapılan spec düzenlemesi için uyarı;
- seed taraması (`seeds[]`, en fazla 6);
- eski işleri temizlemek (backend'de proje silme yolu yok).

**İleri seviye (advanced):**
- J14 Rötuş.
- J20 Toplu ayar.
- J21 Yönetmen ve tarif ön ayarları.
- J22 Karakter tutarlılığı (Soul/LoRA).
- J23 0 CU staging.
- J24 Qwen açı ve ışık varyantı.
- J25 AI prompt yardımı.

**Kesme adayı (cut candidate):**
- J26 Click-to-Ad, voiceover, konuşan avatar.
- J27 BYOK bulut motorları.
- J28 Zamanlayıcı (onaysız CU harcar).

## 3. Gereken ekranlar (minimum set)
| Ekran | Amaç | Bugün neyin yerine geçer |
|---|---|---|
| **Proje çalışma alanı (Üretim)** | Tek ürün: doğru durumlu foto ve shot listesi, önizleme, sürüm seçimi, düzenleme, onaya gönderme | ProductionView sol ray + orta toolbar + Photo/VideoInspector + Yeni Proje |
| **Koşu onayı (dialog)** | CU harcayan her şeyin tek geçiş noktası: ne çalışacak, hangi GPU, tahmini CU, tek kez kuyruğa alma. Kapasite hatasında GPU ya da bekleme seçimi | Doğrudan `api.start` çağrıları (Bekleyenleri Üret, Üret, Taslak, Render, Devam Et) |
| **3D sahneler & render'lar** | Deterministik temel: sahne kurma, 0 CU yerel önizleme, hangi pass'in var olduğu, hangi fotonun hangi pass'i beklediği | Rail footer'daki BlenderToolsDialog |
| **Teslim** | Etsy ve baskı için tek yer: manifest (her slotta hangi dosya), yerel kurgu/kompozit/QC (0 CU), baskı dosyası, kutu etiketi, mobil QC | ExportDialog + yalnız MCP'de olan araçlar + çalışmayan post alanları |
| **Kütüphane** | Hazır olan ve olmayan varlıklar; eksik referansa "kaynak hazır, eşitle" yönlendirmesi | LibraryView + hardcode Brand Kit Eşitle |
| **Kütüphaneden oluştur (dialog)** | Rol bazlı varlık seçimi; derlenmiş prompt ve referans haritası yazılmadan önce görünür | Kaybolan SceneBuilderPane + tek referanslı picker |
| **Fotoğraf düzelt (Rötuş)** | Bölge ve yönerge; onay adımıyla uygulanır, kuyruktaki durum görünür | RetouchDialog |
| **İşler & harcama çekmecesi** | Kuyruk, çalışan, biten ve hata veren işler (nedeniyle), açık oturumlar, toplam/haftalık CU | JobsSheet + footer bar + TopBar badge (üçü aynı veriyi tekrarlıyor) |
| **Ayarlar & kurulum** | Hesaplar, GPU ve CU sınırı, marka kimliği, araç zinciri sağlığı | SettingsView'ın 4 sekmesi |

Aday ekran (kullanıcı cevabına bağlı): **Board**, yani çok projeli toplu çalıştırma.

## 4. Gizlenecek veya kesilecekler
- Tek tıklık "Bekleyenleri Üret" butonu: onay dialog'una taşınacak.
- Foto Taslak butonu: route düzelene kadar gizlenecek.
- AI Yönetmen sohbet çekmecesi birincil yüzeyden kalkacak.
- BYOK anahtarları, ComfyUI URL'si, zamanlayıcı ve webhook, Click-to-Ad, avatar ve voiceover, kütüphane varyasyonları gizlenecek.
- Uzman parametreler "Gelişmiş" seviyesine taşınacak.
- Aynı bilgiyi tekrarlayan durum yüzeyleri (footer + badge) birleştirilecek.

## 5. Yeniden tasarımdan bağımsız hatalar (takip işi)
1. Bucket uyuşmazlığı ve sahte "Güncel değil" (`server.py` `Workspace._photos` / `photos_pending`, `photo.make_plan` bucket). Düzeltme yönü kullanıcının L4/A100 kararına bağlı.
2. Foto taslak route kapısı 400 dönüyor (`r_job_start`, server.py). Backend foto taslağını zaten destekliyor.
3. `edit_project` `project.edit` varsayılanını okumuyor (edit.py:72-73).
4. `no_capacity` mesajı CLI bayrağı (`--gpu`) öneriyor ve çok aşamalı koşularda "harcama yok" diyor (önceki oturumda kısmen düzeltildi).

## 6. Kullanıcıya sorular (Faz B'yi etkileyenler)
Ana metinde kısaltılmış haliyle var. Tam liste `faz-a-raw.json` → `syn.open_questions_for_user`.

## 7. Kullanıcı kararları (25 Kas, Faz A sonrası)
- **Rol: ikisi de.** Projeyi çoğu zaman Claude oluşturur, kullanıcı çalıştırıp denetler. Ama uygulamada her şeyi kendisi de düzenleyebilmeli. Yani birincil akış "çalıştır, incele, teslim et"; tam düzenleme yeteneği de korunacak (progressive disclosure).
- **Koşu: tek onayla uçtan uca.** Onay dialog'u aşamaları, GPU'yu ve tahmini CU'yu gösterecek; kapasite hatasında kalan aşamadan devam edilecek.
- **Esnek proje yapısı:** her projeye, her adımda dosya ve yeni adım eklenebilmeli (foto, shot, render, girdi; foto projesine video dahil). Her şey düzenlenebilmeli, kaldırılabilmeli, silinebilmeli. Bu da backend değişikliği gerektiriyor:
  - photo-only kilidi kaldırılacak;
  - proje silme/arşivleme route'u eklenecek;
  - foto, shot ve render silme işlemleri HTTP'den yapılabilecek (bugün yalnız MCP'de `remove_photo`, `remove_render`, `remove_shot` var).
- **Görünür kalacak ileri özellikler:** karakter tutarlılığı (Soul/LoRA), Qwen açı/ışık varyantı, çok projeli Board, AI yardımcı (kullanıcı anahtar ekleyecek).
- **Gizlenecekler** (backend korunacak): BYOK bulut motorları, zamanlayıcı ve webhook, Click-to-Ad, konuşan avatar ve voiceover, yerel ComfyUI.
  - **Güncelleme (30 Kas):** Kullanıcı konuşma ve dudak senkronunu sosyal medyada da kullanacak. Voiceover, müzik ve altyazı gizli listeden çıktı (C13a). Konuşan avatar C13c ile açılacak. Click-to-Ad, BYOK, zamanlayıcı ve ComfyUI gizli kalıyor. Ayrıntı: `c13-ses-ve-sosyal.md`.
