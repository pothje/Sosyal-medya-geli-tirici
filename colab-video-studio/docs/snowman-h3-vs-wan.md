# Snowman puzzle — MiniMax H3 ile Wan 2.2 karşılaştırması

Tarih: 2026-11-16 · Projeler: `projects/snowman_etsy` (H3), `projects/snowman_etsy_wan` (Wan) ·
Kareler: Colab'da Blender (Cycles) ile render edilen aynı dört PNG (bkz. `colab-blender-render.md`).

![H3 solda, Wan sağda: hero son kare, el yerleştirme ortası, geniş çekim](img/snowman-h3-vs-wan.jpg)

Yan yana video: `projects/snowman_etsy/05_outputs/karsilastirma/h3_vs_wan.mp4` (repo dışında).

## Koşullar (eşit değil — sonucu buna göre oku)

| | MiniMax H3 | Wan 2.2 14B |
|---|---|---|
| Çözünürlük / fps / kare | 896×1120 / 24 / 124 (5,2 sn) | 720×896 / 16 / 81 (5,1 sn) |
| Örnekleme | 10 adım, tam model | **`fast`: 4 adım, lightx2v LoRA** |
| Ses | var (Etsy siler) | yok |
| Klip başına üretim | 222–243 sn | 84–93 sn |
| Oturum maliyeti (3 klip) | 2,89 CU | ~1,2 CU (bakiye farkından) |
| Lisans | çıktı ABD/AB/UK/Kore'de gösterilemez | Apache-2.0, kısıt yok |

Prompt'lar aynı (H3'te ek olarak ses yönergeleri), seed 42. Wan'ın `full` ayarı (20 adım) bu sahnede **denenmedi**;
aşağıdaki kusurların bir kısmı 4 adımlı hızlandırılmış ayardan kaynaklanıyor olabilir.

## Shot shot gözlem

| Shot | H3 | Wan (fast) |
|---|---|---|
| s1 hero (tepeden, ışık süzülmesi) | Pencere ışığı/gölge bantları doğal, yavaş yaklaşma var. Puzzle resmi korunuyor. **Kusur:** kupa, içi dolu bir fincana dönüşüyor. | Kupa ve diğer eşyalar sabit kalıyor. **Kusur:** puzzle resminin renkleri kayıyor (doygunluk/kontrast artıyor, kızın montu ve ağaç koyulaşıyor) — ürün görseli için sakıncalı. |
| s2 el yerleştirme (ilk+son kare) | Tek el girer, parçayı oturtur, doğru son kareyle biter. El doğal. | El parçayı oturtur ve doğru son kareyle biter; sonlara doğru **ikinci bir elin parmakları** kadraja giriyor. |
| s3 geniş yılbaşı masası | Kupadan buhar, ışıklar kırpışıyor, hafif yaklaşma; puzzle sabit. Prompt'a uyuyor. | Prompt'ta "no hands" olmasına rağmen **bir el girip kupayı tutuyor**; kupa şekil değiştiriyor. Puzzle sabit. |

## Değerlendirme

- Bu test için **H3 daha iyi**: üç shot'ın üçünde prompt'a uydu, ürün resmi bozulmadı, çözünürlük ve akıcılık daha yüksek.
- **Wan (fast) 2,5–3 kat daha hızlı ve ucuz**, lisans kısıtı yok; ama iki shot'ta istenmeyen el ekledi ve hero'da ürün renklerini kaydırdı.
- Etsy için pratik sonuç: H3 çıktısı lisans gereği ABD/AB/UK/Kore'de gösterilemediğinden, **yayınlanacak sürüm için Wan tarafını
  iyileştirmek gerekiyor**. Wan `full` ayarı denendi (aşağıdaki ek): tek başına çözüm olmadı; sıradaki adım ürün çekimine
  özel negatif prompt ve ilk+son kare ile kamera kilidi.

## Ek: Wan `full` ayarı (20 adım) — hero shot

![Hero son kare: H3, Wan fast, Wan full](img/snowman-hero-wan-full.jpg)

Aynı kare, aynı prompt, seed 42; `preset: full` (20 adım, cfg 3,5, shift 5, resmî şablonun varsayılan negatifi).
Üretim **736 sn** (hızlı ayarın ~8 katı), oturum 1,94 CU. `full` ayarı ilk kez gerçek A100'de doğrulandı: çalışıyor.

| | Wan fast (4 adım) | Wan full (20 adım) |
|---|---|---|
| Ürün renkleri | kayıyor (doygunluk/kontrast artıyor) | **korunuyor** |
| Eşyalar | sabit | sabit |
| Kamera | tepeden kalıyor, hafif yaklaşma | **tepeden kalmıyor**: alçak üç-çeyrek açıya eğiliyor (prompt "holds a top-down view" diyor) |
| Puzzle geometrisi | düz ve sağlam | **bozuluyor**: alt kenar bükülüyor, parça dikişleri kayıyor, kardan adamın yüzü deforme |

Sonuç: `full` ayarı bu shot'ı iyileştirmedi; renk kaymasını giderdi ama yerine kamera sapması ve puzzle deformasyonu getirdi.
Hero için sıralama: **H3 > Wan fast > Wan full**.

Olası neden (doğrulanmadı): `full` ayarında cfg 3,5 olduğu için negatif prompt devreye giriyor ve varsayılan negatif
"静态 / 静止" (durağan) içeriyor; bu, sabit kameralı ürün çekiminde modeli fazla harekete itiyor olabilir. `fast` ayarında
cfg 1 olduğundan negatif prompt hiç etkili değil — "no hands" isteğinin orada tutmamasının nedeni de bu olabilir.
Denenecekler: ürün çekimleri için negatiften "durağan" terimlerini çıkarıp "camera tilt, hands" eklemek; hareketi azaltmak
için ilk+son kare modunu (aynı kadrajın hafif yakınlaştırılmış hali son kare) kullanmak.

## Bu koşudan teknik notlar

- İlk Wan denemesi açılmadı: Colab o anda A100 veremedi ("Service Unavailable", harcama yok). Birkaç dakika sonra aynı komut çalıştı.
  Arka arkaya iki projeyi koşan betiklerde A100 yokluğu için yeniden deneme şart.
- Wan 720×896'da klip başına 84–93 sn (önceki 150–159 sn ölçümü daha yüksek çözünürlükteydi).
- `colab usage` sayacı gecikmeli: Wan koşusu bittiğinde 0,44 CU gösterdi, birkaç dakika sonra bakiye farkı ~1,2 CU çıktı.
