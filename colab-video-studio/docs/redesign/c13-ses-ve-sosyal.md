# Plan: C13 — Ses ve Sosyal Teslim (dış ses + müzik + altyazı ilk)

## Durum: onaylandı (30 Kas), yalnız belgeler güncellendi
Kod, MVP (C0→C5, C8) bitmeden yazılmaz. Onay sonrası yapılanlar:
1. Plan, `docs/redesign/c13-ses-ve-sosyal.md` olarak kaydedilir.
2. `docs/redesign/README.md` adım listesine C13 eklenir (MVP'den sonra).
3. Karar 5'in tersine döndüğü not edilir (`faz-a-harita.md` §7, README). B23 güncellenir: voiceover artık gizli değil; avatar ise C13c ile açılır.
4. `docs/model-yetenek-matrisi.md` §0.3 "karar verildi: sosyal medya kapsamda" olarak işaretlenir.

**Varsayım:** Kullanıcının "audiostudio" dediği uygulama Mac'te kurulu `VoiceStudio.app`. Kullanıcı sesi uygulamada üretip dosyayı getirebilir ya da program API'yi doğrudan çağırabilir. Temel yol dosya içe aktarmadır (bugün de çalışıyor); API istemcisi ikinci adımdır.

## Context
Kullanıcı konuşma, dudak senkronu ve müzik özelliklerini sosyal medyada da kullanacak. Bu, Faz A'daki 5. kararı ("avatar/voiceover gizli") tersine çeviriyor.

Hedef: tek ürün projesinden iki teslim çıkması.
- **Etsy:** sessiz, 4:5 / 1:1, ≤15 sn.
- **Sosyal:** 9:16, seslendirme + müzik + yakılmış altyazı.

Kullanıcı kararları (30 Kas):
1. İlk senaryo: **dış ses + müzik + altyazı.** Kimse kameraya konuşmaz, dudak senkronu yok, kurgu yerelde, 0 CU.
2. Ses kaynağı: Mac'te kurulu **VoiceStudio** (`/Applications/VoiceStudio.app`).
   - Açık kaynak (AGPL-3.0); ses klonlama, ses tasarımı, transkripsiyon.
   - Yerel API `127.0.0.1:3900`, OpenAI uyumlu:
     - `POST /v1/audio/speech` (model, input, voice, speed, language, response_format);
     - `POST /v1/audio/transcriptions` (srt / vtt / verbose_json, kelime zaman damgası).
   - İsteğe bağlı `OMNIVOICE_API_KEY` (Bearer).
   - Yalnız HTTP ile çağrılır; paketlenmez (AGPL sorunu yok).
3. Sıra: **MVP'den (C0→C5, C8) hemen sonra, yeni adım C13.** Küçük ses hataları MVP sırasında düzeltilebilir.

**H3 kendi sesini üretir mi?** Evet; konuşma da üretebilir.
- Adapter her klipte ses üretiyor: ortam sesi, efekt, müzik.
- Bizim varsayılan prompt konuşmayı bastırıyor: `format_prompt`, ses alanına nötr ortam sesi yazıyor ve müziği `N/A` yapıyor (`adapters/minimax_h3/__init__.py:56-80`). Docstring'e göre boş ses alanı modeli konuşmaya itiyor.
- **Tek klipli bir sosyal video için hiçbir şey kurmadan H3'ün kendi sesi kullanılabilir:** ses alanına replik ya da müzik yazılır. Türkçe kalitesi C13c testinde ölçülür.

Dış ses yine de şu durumlarda gerekli:
- birden çok klipte **aynı anlatıcı**: her klip kendi sesini bağımsız üretir, ses klipten klibe değişir;
- birebir Türkçe metin ve telaffuz;
- klonlanmış marka sesi;
- altyazı zamanlaması;
- belirli bir şarkı.

H3'ün Türkçe konuşma kalitesi bilinmiyor; C13c'de test edilecek.

## Mevcut durum (keşif)
- **TTS:** `src/studio/voiceover.py`.
  - Motorlar: macOS `say` (Yelda) ve edge-tts (çevrimiçi Microsoft).
  - Çıktı: `04_assets/audio/<id>.wav`, 16 kHz mono.
  - HTTP uç noktaları: `GET /api/voiceover/voices`, `POST /api/projects/{name}/voiceover/synthesize` (`server.py:3096-3100`).
  - MCP aracı: `synthesize_voiceover`.
- **Kurgu:** `src/studio/edit.py`.
  - `build_command` (:167): oranlar (`ASPECTS` :28), tek müzik (döngü, `amix`), `loudnorm -16`, bitiş kartı (drawtext).
  - Yok: seslendirme izi, ducking, altyazı, platform ön ayarı.
  - Model: `AutoEdit` (`project.py:114-126`, `extra="forbid"`).
  - Colab'da ikizi var: `remote/media_worker.py run_edit` (:979-1110).
- **Yerel ffmpeg:** libass (`subtitles`/`ass`), `sidechaincompress`, `adelay`, `ebur128` mevcut.
- **Hatalar:**
  - `probe_audio_duration` hata olunca sessizce 5,0 döndürüyor (`voiceover.py:100`).
  - `rate` alanı MCP ve `api.ts`'de string, sunucu sayı bekliyor; string gelince sessizce 180 kullanılıyor.
  - Etsy paketi sesi yalnız kırpma yaparken siliyor (`etsy_export.py:165`).
  - Etsy paketi en yeni kurguyu, oranına bakmadan seçiyor (`etsy_export.py:79`).
  - Click-to-ad seslendirmeyi `edit.music` olarak koyuyor (`click_to_ad.py:759`); seslendirme döngüye giriyor ve müzikle birlikte kullanılamıyor.
- **UI:** `api.ts` içindeki `voSynthesize`, `createTalkingAvatar` ve `clickToAd*` hiçbir yerden çağrılmıyor. `ExportDialog` müzik seçemiyor.
- **Faz C:** B23 (C1), talking-avatar ve voiceover öğelerini `hidden_feature` olarak atlıyor.

## Tasarım

### C13a — Dış ses + müzik + altyazı (0 CU, ilk teslim)

**0. Spike (0 CU, VoiceStudio açıkken, kod yazmadan önce).** Uç noktalar uygulama kapalıyken kaynak koddan okundu. Şunlar doğrulanmalı:
- varsayılan kimlik doğrulama (anahtar gerekiyor mu);
- ses listesi rotası;
- varsayılan motorun Türkçe kalitesi;
- transkripsiyonda kelime zaman damgaları.

**1. Model.** `AutoEdit` genişletilir; ayrı bir yapı kurulmaz. Eski projeler aynen açılmalı.
- `voiceover: VoiceTrack | None`
  - `lines: [{id, text, voice, file?, start_s?}]`; `start_s` boşsa satırlar sırayla dizilir;
  - `file`: içe aktarılmış kayıt (VoiceStudio'da üretilmiş ya da kendi kaydın);
  - `engine: file | voicestudio | macos_say | edge_tts`.
- `captions: {enabled, timing: lines | transcribe}`
  - Altyazı metni her zaman satır metninden gelir.
  - Transkripsiyon yalnız zamanlama için ya da metni olmayan yüklenmiş kayıt için kullanılır.
- `music_duck_db` (varsayılan −12)
- `clip_audio_volume: float | None`
  - `None`: seslendirme yoksa 1,0; varsa 0,3 (klip sesi ortam sesi olarak altta kalır).
  - 0: H3/LTX sesi tamamen kapanır.
- `targets: list["etsy" | "social"] | None`
  - `None`: bugünkü davranış (`aspects` aynen kullanılır).
  - Doluysa oranları hedef belirler: `etsy` = 4:5 (+ `aspects`'te varsa 1:1), `social` = 9:16.
- Mevcut `music`, `music_volume` ve `keep_audio` aynı anlamda kalır.
- **Uyarı:** `AutoEdit` `extra="forbid"`. `/Applications` altındaki eski sürüm yeni alanlı projeleri reddeder; yeni sürüm kurulana kadar bu projeler eski uygulamada açılmaz.

**2. VoiceStudio istemcisi** (`voiceover.py` içine yeni motor; yeni modül yok). Temel yol (`engine=file`, içe aktarma) bundan bağımsız çalışır.
- `engine="voicestudio"` → `POST {url}/v1/audio/speech`. `url` ve isteğe bağlı API anahtarı `settings.py`'de tutulur.
- `list_voices()` VoiceStudio seslerini (klonlanmış profiller dahil) de döndürür. Uygulama kapalıysa "VoiceStudio kapalı" durumu döner ve macOS / edge-tts'e düşülür.
- Çıktı 48 kHz WAV olarak saklanır. Mevcut 16 kHz yolu InfiniteTalk için kalır.
- Hata düzeltmeleri:
  - `probe_audio_duration` hata fırlatır;
  - `rate` sayıya çevrilir (MCP şeması + `api.ts`).
- Kullanıcı kendi kaydını da yükleyebilir; bunun için `add_asset kind=audio` zaten var.

**3. Altyazı** (`edit.py` içinde, yeni yardımcı fonksiyonlar).
- Zamanlama:
  - `source=transcribe`: ses dosyası VoiceStudio `/v1/audio/transcriptions` (verbose_json, kelime zaman damgası) ile çözülür.
  - `source=lines`: zamanlar her satırın sentez süresinden çıkar. VoiceStudio kapalıyken de çalışır.
- SRT/ASS üretilir; ffmpeg `ass` filtresiyle yakılır.
- Stil monokrom: beyaz metin, yarı saydam grafit kutu.
- Font: bitiş kartının kullandığı `edit.system_font()` (macOS'ta Arial; Türkçe karakterleri var).
- 9:16 güvenli alanı: altta platform arayüzü payı.

**4. Kurgu motoru** (`edit.build_command`).
- Ses grafı:
  - klip sesi (`clip_audio_volume`);
  - seslendirme izi (satırlar `adelay` ile yerleştirilir, birleştirilir);
  - müzik (döngü + seslendirmeyle tetiklenen `sidechaincompress`);
  - `loudnorm` (sosyal −14 LUFS, Etsy yok).
- Hedef başına çıktı:
  - `etsy`: 4:5 / 1:1, **her zaman `-an`**, ≤15 sn;
  - `social`: 9:16 1080×1920, ses + altyazı.
- Dosya adı `05_outputs/final/<proj>__<target>__<aspect>.mp4`; `index.json` hedefi de yazar. Eski `<proj>__<aspect>.mp4` dosyaları okunmaya devam eder (`load_final`).
- **Colab ikizi** (`media_worker.run_edit`, spec'i `colab_media.py:219-240` kuruyor):
  - `voiceover`, `captions` ya da `targets` doluysa kurgu **yerelde** çalışır. Faz B'de Teslim zaten yerel ve 0 CU.
  - Bu durumda Colab otomatik kurgusu nedeni yazılı bir mesajla reddeder. Yeni alanların sessizce düşmesi önlenir.
  - İki kurgu kodunun birleştirilmesi ayrı bir iş olarak not edilir.

**5. Etsy paketi** (`etsy_export.py`).
- `_pick_project_video` `etsy` hedefli kurguyu seçer.
- Video her zaman sessizdir.

**6. Click-to-ad (sonraki iş, C13a dışında).** Click-to-ad karar 5'e göre hâlâ gizli. Açıldığında seslendirme `edit.music` yerine `edit.voiceover`'a yazılacak; döngü hatası düzelecek ve müzik eklenebilecek.

**7. API ve MCP** (0 CU, onay kapısı gerekmez).
- `POST /api/projects/{name}/edit` hedefleri ve `project.edit`'i kullanır.
- Yeni MCP aracı `render_edit` (yerel, 0 CU): Claude kurgu ayarını kurup çalıştırabilir.
- `synthesize_voiceover` şemasına `engine` eklenir.

**8. UI** (C5 Proje Masası ve C8 Teslim üzerine).
- **Yapı:** "Ses" bölümü (seslendirme satırları, müzik).
- **İnceleyici:** satır metni, ses seçimi (VoiceStudio sesleri), gerçek `<audio>` önizleme, "Yeniden seslendir".
- **Teslim:** kontrol listesine iki ayrı satır: "Etsy videosu (sessiz)" ve "Sosyal kurgu (9:16, sesli, altyazılı)".
- Zero Fake UI: VoiceStudio kapalıysa seçenek devre dışı görünür ve nedeni yazılır.

**9. Faz C belgeleri.**
- `docs/redesign/README.md` ve `faz-b-revizyon.json` (B23): voiceover ve avatar artık gizli değil.
- Karar 5'e not düşülür.
- C13 adımı eklenir.

### C13b — Şarkıya senkron kurgu (0 CU)
- Vuruş tespiti için yeni `edit_beats.py`. `librosa` opsiyonel bağımlılık olarak eklenir (`studio[audio]`): ağır ama standart. Yoksa özellik kapalı ve nedeni yazılı.
- Shot kesimleri vuruş ızgarasına hizalanır (klip kırpma).
- Ayar: `AutoEdit.beat_sync: bool`.

### C13c — Kameraya konuşan karakter (CU harcar, onaylı test)
- **Önce test (T3):** aynı 15 sn Türkçe replik üç yolla üretilir:
  1. H3'ün kendi konuşması (prompttaki replik);
  2. H3 AudioLock (VoiceStudio sesi);
  3. InfiniteTalk (L4).
- **AudioLock bağlantısı:**
  - `MiniMaxH3NativeAudioLock` node paketinin kaynağı bulunmalı; GOAT JSON'unda kaynak yazmıyor.
  - Graph değişiklikleri: `LoadAudio` eklenir; lock node'u `model`, `av_latent` ve `audio_vae` alır; `BasicGuider.model`, `latent_image` ve `CreateVideo.audio` lock çıktısına bağlanır.
  - Süre sesten hesaplanır (5 + 17k kare).
  - Yeni bir avatar tipi olmaz: H3 ref/control shot'una `audio` + `audio_lock: true` seçeneği eklenir. Böylece B23 çakışması da olmaz.
- **InfiniteTalk düzeltmeleri:**
  - `ref_audios` yedeği çalışmıyor;
  - 30 sn üstü ses sessizce kesiliyor → hata ya da bölme;
  - wav2vec modeli Çince taban; Türkçe dudak kalitesi T3'te ölçülür.

## Kritik dosyalar
`src/studio/project.py` (AutoEdit), `voiceover.py`, `edit.py`, `etsy_export.py`, `colab_media.py` (yeni alanlarda Colab kurgusunu reddet), `server.py` (edit, voiceover rotaları), `mcp_server.py`, `settings.py`, `ui/src/api.ts`, C5/C8 UI bileşenleri, `docs/redesign/*`. C13c: `adapters/minimax_h3/{graph.py,__init__.py,manifest.json}`, `adapters/infinitetalk/__init__.py`.

## Doğrulama
- **pytest:**
  - `build_command` filtre grafı: seslendirme yerleşimi, ducking, altyazı, Etsy'de `-an`, sosyal loudnorm;
  - VoiceStudio istemcisi (HTTP sahte sunucu): ses listesi, sentez, kapalıyken yedeğe düşme;
  - altyazı zamanlaması (satırdan ve transkripsiyondan);
  - eski `project.json` geriye uyumluluğu.
- **Yerel uçtan uca, 0 CU, kopya projede** (gerçek workspace'e `serve` C0 sonrası):
  1. VoiceStudio açık → 3 satır seslendirme sentezlenir.
  2. Mevcut kliplerle Etsy 4:5 ve sosyal 9:16 kurgusu alınır.
  3. `ffprobe` ile kontrol: sosyal çıktıda ses akışı var, `ebur128` ≈ −14 LUFS; Etsy çıktısında ses akışı yok, süre ≤15 sn.
  4. Sosyal kurgudan kare çıkarılır; altyazının güvenli alanda olduğu görsel olarak doğrulanır.
- **UI:** CLAUDE.md kural 4. Canlı tarayıcıda Ses bölümü ve Teslim satırları kontrol edilir, 0 konsol/ağ hatası olmalı, ekran görüntüleri incelenir.
- **C13c:** tek onaylı A100 + L4 test koşusu. CU harcar; ayrı onay gerekir.
