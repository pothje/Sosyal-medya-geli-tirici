# Devir Planı — Colab Video Studio Yeniden Tasarımı (Faz C'ye geçiş)

## Context
Haftalık kota doldu ve iş başka bir oturuma taşınacak. Faz A (analiz) ve Faz B (bilgi mimarisi + MVP) tamamlandı. Sıradaki adım Faz C, yani uygulama. Bu plan iki şeyi tanımlıyor: yeni oturumun ihtiyaç duyduğu dosya şemasını ve oradan başlayacak iş planının taslağını.

## 1. Taşınacak dosyalar (şema)

Notlar şu an repo dışında duruyor: `~/Library/Application Support/Claude/side-session-notes/local_0864ae0c-…/`. Yeni oturum bu klasörü göremeyebilir. Plan onaylanınca **ilk iş**: notları repoya kopyalamak.

```
docs/redesign/
├── README.md               ← bu planın özeti + yeni oturum için ilk prompt
├── faz-a-harita.md         ← teşhis, 28+ kullanıcı işi, ekranlar, §7 KULLANICI KARARLARI (bağlayıcı)
├── faz-a-raw.json          ← API/UI/workspace/referans haritaları (≈260 KB)
├── faz-b-ozet.md           ← kazanan IA, puanlar, MVP özeti
├── faz-b-raw.json          ← 3 öneri, 12 hakem oyu, sentez spec, ilk eleştiri
└── faz-b-revizyon.json     ← delta (B1..B37 backend değişiklikleri), son eleştiri, MVP + kabul ölçütleri
```

Repoda zaten olanlar, bunlar korunacak:
- `CLAUDE.md` ve `HANDOFF_CLAUDE.md`. HANDOFF dosyasına "Yeniden tasarım → docs/redesign/README.md" satırı eklenecek.
- `.mcp.json`: shadcn MCP. Yeni oturumda kullanıcı onayı gerekir.
- Mockup'lar: https://claude.ai/artifact/7cv55fuqYHB2R8eE6RyC94. 4 artboard: Proje Masası, Çalıştırma Onayı, Teslim, İşler.

## 2. Mevcut durum (yeni oturumun bilmesi gerekenler)
- **Git:** `main` dalında commit edilmemiş çok sayıda değişiklik var (yeni UI, backend fazları, önceki oturumdaki iki düzeltme). Kullanıcı onayı olmadan commit atılmayacak.
- **Önceki oturumda düzeltilenler** (commit edilmedi):
  - `JobsSheet.tsx` en yeni 12 işi gösteriyor;
  - `server.py` içindeki `_run_pipeline`/`run_stage` geç aşama hatasında sonucu ve CU bilgisini koruyor;
  - test eklendi; pytest 388/388.
- **`/Applications` altındaki uygulama eski sürüm.**
- **Bilinen hatalar** (MVP C0/C1 kapsamında):
  - bucket uyuşmazlığı yüzünden sahte "Güncel değil" durumu (`Workspace._photos`/`photos_pending`, `make_plan` varsayılan bucket'ı `'40'`);
  - foto taslağı 400 dönüyor (`r_job_start`).
- **Uyarı:** C0 bitmeden gerçek workspace'e karşı `studio serve` çalıştırılmayacak, çünkü `make_plan` `05_outputs/.cache` yazıyor. Testler bir kopya proje üzerinde yapılacak.

## 3. Kullanıcı kararları (bağlayıcı, özet)
1. Projeyi çoğu zaman Claude kurar, kullanıcı çalıştırıp denetler. Ama uygulamada her şey tam olarak düzenlenebilmeli.
2. Tek onayla uçtan uca koşu: aşamalar, GPU ve tahmini CU görünür; kapasite hatasında devam edilebilir.
3. Her adımda ekleme, düzenleme ve silme olabilmeli; foto projesine video eklenebilmeli.
4. Görünür kalacak ileri özellikler: Soul/LoRA, Qwen, Board, AI yardımcı.
5. Gizlenecekler: BYOK, zamanlayıcı, Click-to-Ad, ComfyUI. **Güncelleme (30 Kas):** voiceover, müzik ve altyazı artık gizli değil; sosyal medya teslimi kapsama girdi. Konuşan avatar C13c ile açılacak. Click-to-Ad hâlâ gizli. Ayrıntı: `c13-ses-ve-sosyal.md`.
6. Onay olmadan asla CU harcanmayacak.
7. Yanıtlar Türkçe olacak.
- **Açık karar:** B16 (foto projesine video ekleme) ve B14/B15 (çöp, arşiv, proje silme) MVP'ye girsin mi? Önerim: evet, çünkü karar 3 bunları açıkça istiyor. Yeni oturumun ilk sorusu bu olacak.

## 4. Faz C iş planı (MVP sırası)
Her adım sonunda pytest, `tsc`, build ve 0 CU canlı kontrol çalıştırılacak; ancak ondan sonra bir sonraki adıma geçilecek.

| Adım | İçerik | Ana dosyalar |
|---|---|---|
| C0 | Doğru foto durumu (B1): foto başına resolver, kaydedilen profille güncellik, `write_cache=False` | `src/studio/photo.py`, `server.py`, `orchestrator.py` |
| C1 | `run_plan.py` + `POST /api/run-plan` (plan_id), JobManager kapısı (428/409), `stages[]`/`gpus`, `stage_results`, dedupe, zamanlayıcı kapalı (jobs.json kalır), dürüst no_capacity mesajı | yeni `src/studio/run_plan.py`, `jobs.py`, `server.py` |
| C2 | Foto ve render tahmini (basis ile), tek `max_cu_per_job` sınırı (render dahil), defter | `estimate.py`, `orchestrator.py`, `render.py`, `stats.py` |
| C3 | `RunApprovalDialog.tsx`, İşler çipi, kapı açık, `tools/check_run_gate.sh` | `ui/src/components/`, `StudioContext.tsx`, `api.ts` |
| C4 | Öğe CRUD (POST/PATCH/DELETE), item_rev, `.studio.lock`, take seçimi + koşu koruması, `/api/projects/revs`, export koruması | `server.py`, yeni `spec_store.py`, `etsy_export.py` |
| C5 | Proje Masası (Yapı / Tuval + Sürümler / İnceleyici); `ProductionView`, `PhotoInspector` ve `VideoInspector`'ın yerini alır | `ui/src/views/` |
| C8 | Teslim temeli (0 CU): Etsy paketi, yerel kurgu, baskı dosyası, kutu etiketi, mobil QC | `ui/src/views/`, `edit.py` |
| (+C6/C10?) | Açık karara bağlı: B16 video ekle/kaldır, B14/B15 çöp/arşiv/silme | `project.py`, `photo.py`, `lint.py`, `server.py` |
| **C13** (MVP'den sonra) | Ses ve sosyal teslim. C13a: dış ses + müzik + altyazı, Etsy (sessiz) ve sosyal (9:16) çıktıları, 0 CU. C13b: şarkıya senkron kurgu. C13c: kameraya konuşan karakter (onaylı test). Plan: `c13-ses-ve-sosyal.md` | `project.py` (AutoEdit), `voiceover.py`, `edit.py`, `etsy_export.py`, `colab_media.py`, C5/C8 UI |

Ayrıntılı B-değişiklikleri, kabul ölçütleri ve çözülmemiş 4 önemli boşluk `faz-b-revizyon.json` içinde: anahtarlar `delta.backend_changes`, `mvp.acceptance`, `critique.gaps`.

Paketleme: CLAUDE.md'nin 4. ve 5. kuralı. Önce canlı Chrome doğrulaması, ardından `bash tools/build_mac.sh`, `/Applications` altında tek kopya ve `xattr -cr`.

## 5. Yeni oturum için ilk prompt (taslak)
```text
Colab Video Studio yeniden tasarımına devam. Önce oku: CLAUDE.md, docs/redesign/README.md,
docs/redesign/faz-a-harita.md (§7 kararlar), docs/redesign/faz-b-ozet.md. Mockup: https://claude.ai/artifact/7cv55fuqYHB2R8eE6RyC94
Kurallar: onaysız Colab/CU yok; C0 bitmeden gerçek workspace'e serve yok; Türkçe, kısa yanıt.
İlk soru bana: B16 (foto projesine video) ve B14/B15 (silme/arşiv) MVP'ye girsin mi?
Sonra Faz C'yi C0'dan başlat; her adımda pytest + tsc + build + 0 CU canlı kontrol.
```

## Verification (devir)
- `docs/redesign/` altındaki 6 dosya var, JSON'lar `python3 -m json.tool` ile parse ediliyor.
- `git status` yalnızca `docs/redesign/` eklemesini ve `HANDOFF_CLAUDE.md` satırını gösteriyor.
- Yeni oturumda `ls docs/redesign` çalışıyor ve mockup linki açılıyor.
