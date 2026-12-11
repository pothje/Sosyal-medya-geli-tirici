# Claude Handoff Brief — Colab Video Studio

**Tarih:** 2026-11-25  
**Durum:** Backend %100 yeşil (**387/387 pytest**), sıfırdan yazılan **Saf Monokrom Antrasit** UI derlendi ve gerçek tarayıcıda (Chrome DevTools CDP, 1440×900 2x) **0 konsol hatası / 0 ağ hatası / 0 kırık görsel** ile doğrulandı.

---

## 1. Şu Ana Kadar Tamamlananlar

### A. Sıfırdan Yeniden Yazılan Sade Arayüz (`ui/`)
- Eski karmaşık 45 dosya (`atelier/`, eski 10 sayfa, 24 eski modal, `styles.css`) tamamen silindi.
- **Altyapı:** Vite 5 + React 18 + TypeScript + **Tailwind CSS v4** (`@tailwindcss/vite`, `@/*` alias) + **shadcn/ui (`radix-nova`)** 19 erişilebilir Radix bileşeni (`ui/src/components/ui/`).
- **Görsel Dil:** Kullanıcının seçtiği **Saf Monokrom Antrasit + Beyaz/Gümüş** (Apple Pro / Linear) tasarım sistemi (`ui/src/styles/tailwind.css`).
- **3 Ana Görünüm + 2 Yan Çekmece + 3 İsteğe Bağlı Proje Aracı:**
  1. **`Üretim` (`ProductionView.tsx` + `PhotoInspector.tsx` + `VideoInspector.tsx`):**
     - Sol ray: Proje seçici, `+ Yeni Proje`, klasör içe aktarma, gerçek önizlemeli Foto/Video listesi, alt araç kısayolları.
     - Orta sahne: Renk-nötr önizleme, sürüm geçmişi, satır içi **AI Görsel QC** (puan + tek tıkla düzeltme promptu), Kütüphaneye Ekle, Toplu Bekleyenleri Üret.
     - Sağ denetçi: Yalnızca gerçek FLUX 3 / Qwen / LTX-2.5 / Wan 2.2 model ayarları, satır içi **AI Geliştir**, canlı `promptLint`, Kütüphaneden tek tıkla referans ekleme, kapalı açılır **Gelişmiş** bölümü ve sabit alt `Kaydet / Taslak / Üret` çubuğu.
  2. **`Kütüphane` (`LibraryView.tsx`):** `_library` altındaki 25 gerçek varlık, 7 kategori, referans yükleme/varsayılan yapma, `identity_anchor`, `LoRA trigger`, **Brand Kit Eşitle** ve **Aktif Projeye Gönder**.
  3. **`Ayarlar` (`SettingsView.tsx`):** Yalnızca gerçek model/motor/hesap ayarları — *GPU ve Modeller*, *Bağlı Hesaplar (Colab / HF / Bulut)*, *Yapay Zeka (Gemini / Claude / OpenAI / Ollama)*, *Çalışma Alanı & Sistem Denetimi (%100, 34/34 geçti)*.
  4. **Yan Çekmeceler:** `JobsSheet.tsx` (canlı Colab kuyruğu, GPU/VRAM telemetrisi, oturum kapatma) ve `AISheet.tsx` (proje + `@handle` bağlamlı sohbet).
  5. **İsteğe Bağlı Araçlar (yalnızca proje içinde tıklanınca açılır):** `RetouchDialog.tsx` (Canvas maske boyama + inpaint), `ExportDialog.tsx` (FFmpeg kurgu + Etsy ZIP paketi), `BlenderToolsDialog.tsx` (3D render pasları + Puzzle V3 sahne üretici).

### B. Backend & Gömülü Yapay Zeka (Tamamlandı — Dokunmadan Korunuyor)
- **Studio AI (`src/studio/ai/`):** `providers.py` (Gemini Multimodal, Claude, OpenAI, loopback-only Ollama, macOS Keychain via `keyring`), `context.py` (`@handle` kütüphane + proje bağlamı), `director_ai.py` (`refine_prompt`, `compile_schematic`, workspace-jailed `vision_qc`, `chat`). `src/studio/server.py` içinde 9 `/api/ai/*` ucu aktif.
- **Kayıpsız Optimizasyon & Sistem Denetimi:** `src/studio/optimizer.py` ve `src/studio/system_audit.py` (%100, 34/34 yeşil).

### C. Çalışma Alanındaki Örnek Varlıklar (`~/Documents/Colab Video Studio`)
- **Colab Durumu:** `418.38 CU` bakiye, `0` aktif oturum.
- **`library_brand_kit_sheets/`:** 13 yüksek çözünürlüklü karakter/prop/mekan sheet görseli (`04_assets/keyframes/`) diskte hazır!
- **`villa_solhus_locations/`:** 8 oda × 3 DAG-zincirli açı = 24 FLUX 3 Base fotoğrafı planlı (`project.json`, 0 hata, 0 uyarı; kat planı `env_005..env_012` bağlı). Kullanıcı onay verdiğinde Colab'da üretilebilir.
- **`_library/`:** 25 kayıtlı kalıcı varlık.

---

## 2. Sıradaki Öncelikler (Claude'da Devam Edilecekler)
1. **Kullanıcı geri bildirimiyle yeni UI ince ayarı:** Kullanıcı yeni kurulan `/Applications/Colab Video Studio.app` uygulamasını açıp test ettikten sonra istediği UX/akış iyileştirmelerini yapmak.
2. **İsteğe bağlı sonraki özellikler (yalnızca kullanıcı isterse):**
   - `library_brand_kit_sheets` içindeki 13 üretilmiş sheet'in `_library` içine eksiksiz eşitlenmesi (`Brand Kit Eşitle` butonu ile veya CLI).
   - `PhotoInspector` / `VideoInspector` içine yönetmen kamera/lens/ışık ön ayarları (`api.directorCatalog` / `api.directorCompose`) veya layout bbox görsel düzenleyici (`boxes`) eklenmesi — *yalnızca kullanıcı gerçekten ihtiyaç duyarsa ve sadeliği bozmadan*.
   - `villa_solhus_locations` 24 mekan karesinin kullanıcı onayıyla Colab'da üretilmesi.
   - Kullanıcı değişiklikleri onayladığında temiz bir `git commit` alınması (şu an tüm yeni UI ve son faz değişiklikleri çalışma dizininde commit edilmemiş durumda — bilerek push yapılmadı).

---

## 3. Claude'a Yapıştırılacak Hazır İlk Komut

Aşağıdaki metni doğrudan Claude Code veya Claude Desktop oturumunun ilk mesajı olarak yapıştırabilirsin:

```text
Bu repo (<repo-root>) üzerindeki geliştirmeye devam ediyoruz.
Başlamadan önce kök dizindeki CLAUDE.md ve HANDOFF_CLAUDE.md dosyalarını oku.
Özellikle şu kurallara sıkı uy:
1) Zero Fake UI (.claude/skills/zero-fake-ui/SKILL.md): sahte grafik, dekoratif araç çubuğu veya boş buton asla ekleme.
2) Tasarım dili: Saf Monokrom Antrasit + Beyaz/Gümüş (Tailwind CSS v4 + shadcn/ui).
3) Onayım olmadan Colab görevi başlatıp CU harcama.
4) Türkçe, kısa ve net yanıt ver.

Hazır olduğunda mevcut durumu 3 maddede özetle ve ne üzerinde çalışmak istediğimi sor.
```

---

## Yeniden Tasarım (Faz C)
Devam için: `docs/redesign/README.md` (şema, kararlar, MVP sırası, ilk prompt).
