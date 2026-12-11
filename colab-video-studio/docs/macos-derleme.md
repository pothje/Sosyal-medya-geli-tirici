# macOS'ta derleme ve taşıma rehberi

Windows makinede PyInstaller ve Tauri macOS ikilileri (`aarch64-apple-darwin` / `x86_64-apple-darwin`, `.app` + `.dmg`) çapraz derlenemez; derleme doğrudan Mac üzerinde tek komutla yapılır.

## 1. Windows'tan Mac'e Taşınacak 2 Öğe

1. **Kaynak kod paketi:** `dist/colab-video-studio.bundle` (tüm git geçmişi) **veya** `dist/colab-video-studio-mac-source.zip` (açıp doğrudan derlemek için).
2. **Kişisel projelerin & Varlık Kütüphanen:**
   * Windows: `C:\Users\<kullanici>\Documents\Colab Video Studio`
   * Mac hedefi: `~/Documents/Colab Video Studio`
   * *(İçinde `_library` tüm 7 kategoriyle, `.blend` sahnelerin ve tüm projelerin bulunur; kopyaladığında uygulama açılır açılmaz her şey hazır gelir.)*

## 2. Mac'te Gerekenler (Tek Seferlik Kurulum)

```bash
xcode-select --install
brew install node python@3.12 uv
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

*(Not: Video kurgu, QC, kompozitleme ve post-prodüksiyon artık %100 Google Colab'da çalıştığı için Mac'te `ffmpeg` kurulumu zorunlu değildir.)*

## 3. Tek Komutla `.app` + `.dmg` Derleme

Bundle ile taşıdıysan:
```bash
git clone colab-video-studio.bundle colab-video-studio
cd colab-video-studio
bash tools/build_mac.sh
```

ZIP ile taşıdıysan klasörü açıp içinde çalıştır:
```bash
cd colab-video-studio
bash tools/build_mac.sh
```

Çıktılar:
* `dist/Colab Video Studio_0.1.0_<mimari>.dmg` (çift tıkla → Applications klasörüne sürükle)
* `ui/src-tauri/target/release/bundle/macos/Colab Video Studio.app`

> **Not:** `ui/src-tauri/tauri.macos.conf.json` macOS'ta kendiliğinden birleşir (`app` + `dmg`, kendinden imza `-`). İlk açılışta Gatekeeper uyarısı çıkarsa uygulamaya **sağ tık → Aç** yap veya terminalde çalıştır:
> ```bash
> xattr -cr "/Applications/Colab Video Studio.app"
> ```

## 4. Ücretli Apple Developer Hesabı ile İmzalama (İsteğe Bağlı)

Ücretli Apple Developer Program üyeliğin varsa `ui/src-tauri/tauri.macos.conf.json` içindeki `signingIdentity` değerini `"Developer ID Application: Ad (TAKIMID)"` yapıp `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` ortam değişkenleriyle notarization alabilirsin.

## 5. Mac'te İlk Açılış Kontrol Listesi

1. Uygulama açılıyor, `~/Documents/Colab Video Studio` projelerin ve `_library` varlıkların görünüyor; pencereyi kapatınca `studio-engine` süreci temiz kapanıyor (`pgrep -fl studio-engine`).
2. `Sistem → Hesaplar`: Google Colab girişi + Hugging Face anahtarı bağlantısı (macOS Keychain izni sorabilir — "Her Zaman İzin Ver" seç).
3. `Ayarlar`: Fotoğraf kartını ekonomik kullanım için `L4` (INT8 · 11 GB) veya en yüksek kalite için `A100` (BF16) olarak ayarla.
