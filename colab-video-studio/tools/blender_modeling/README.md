# Puzzle & Sahne Modelleme Betikleri (Blender 5.3 / macOS + Windows + Colab)

Bu klasör, **Colab Video Studio** için geliştirilen tüm 3D yapboz geometrisi, Eska gri-karton sandviç shader'ı, 16-bit SDF yastık normal haritası, 14 sahnelik marka `.blend` üreticisi ve Printify etiket/bindirme betiklerini içerir.

Tam teknik şartname ve parametre kılavuzu: [docs/puzzle-ve-sahne-modelleme-rehberi.md](../../docs/puzzle-ve-sahne-modelleme-rehberi.md).

## Dosya Haritası

| Betik | Görevi | Çalışma Ortamı |
|---|---|---|
| `olculer.py` | Printify BP 1149, BP 1155 ve BP 532 doğrulanmış bitmiş yapboz ölçüleri (`cm`/`in`) | Saf Python |
| `yapboz_kesim.py` | Vektörel SVG geçmeli kesim deseni (`30 / 110 / 252 / 520 / 1014`) | Saf Python |
| `puzzle3d.py` | Saf-mesh 3D prizma parçalar & yuvarlak köşeli 30-parça çocuk panosu | Blender 5.x |
| `make_pillow_v2_organic.py` | Gerçek fotoğraftan kalibre organik şerit-kesim (Bezier) + 16-bit SDF normal/AO/pürüzlülük haritası | Blender 5.x |
| `test_cardboard_edge.py` | 3D dış kenar V-çentikleri & lifli karton yan duvar üreticisi | Blender 5.x |
| `test_greyboard_v3.py` | V3 serin mavi-gri Eska mukavva + beyaz kuşe kağıt 2.0 mm sandviç kenar & serbest 3D parça | Blender 5.x |
| `render_v3_macro_fix.py` | Sıfır-boşluklu paylaşımlı-eğri 4×3 masaüstü makro (`0.22 mm` yarık, `+10.5 mm` kalkık parça, ters gri-karton) | Blender 5.x |
| `build_all_v3_greyboard_refs.py` | V3 yatay stüdyo referans paketi (`110/252/520` + Printify kutu + ölçek çifti + makro) | Blender 5.x |
| `build_xmas_v3_refs.py` | V3 dikey (BP 1149) stüdyo referans paketi (`110/252/520` + 3-boyut + açık kutu + makro) | Blender 5.x |
| `build_brand_14_scenes.py` | 14 sahnelik "Heirloom Atelier" `.blend` şablon üreticisi (traverten, mermer, ceviz, keten, deri, içi boş kutu) | Blender 5.x |
| `make_v3_assets_pil.py` | Printify `1.33:1` siyah kapak etiketi, temiz telefon ekranı ve `2912×2912` şeffaf RGBA bindirmeler | Python + Pillow |
| `slice_asset_sheets.py` | Çok-panelli Asset Sheet kesici (`3panel` karakter, `2x2` prop, `3x3` storyboard — koyu bölme çizgilerini temizler) | Python + Pillow |
| `inspect_blends.py` | `.blend` dosyalarını (kamera, lens, DOF, ışıklar, malzemeler, koleksiyonlar) JSON olarak denetler | Blender 5.x |

## macOS (Apple Silicon) Hızlı Kullanım

Blender betiklerinin tamamı GPU aygıtını sırasıyla **`METAL` → `OPTIX` → `CUDA` → `CPU`** olarak otomatik seçer.

```bash
# 1) Ölçü doğrulaması
python3 tools/blender_modeling/olculer.py

# 2) Mevcut .blend sahnelerini denetleme
/Applications/Blender.app/Contents/MacOS/Blender --background \
  --python tools/blender_modeling/inspect_blends.py -- path/to/blender_scenes/

# 3) V3 gri-karton stüdyo referanslarını kendi tasarımınla üretme
PUZZLE_ART_PRIMARY=/path/to/tasarim.png \
PUZZLE_OUT_REF=/path/to/proje/04_assets/references \
/Applications/Blender.app/Contents/MacOS/Blender --background \
  --python tools/blender_modeling/build_all_v3_greyboard_refs.py
```

## Ortam Değişkenleri

Sabit Windows yolları kaldırılmıştır; tüm betikler aşağıdaki ortam değişkenlerini okur (verilmezse geçerli dizindeki `_puzzle_work/` altına yazar):
- `PUZZLE_WORK_DIR` — Genel geçici/çıktı çalışma kökü
- `PUZZLE_PROJ_DIR` — Hedef Colab Video Studio proje klasörü
- `PUZZLE_OUT_REF` — Üretilecek referans PNG klasörü
- `PUZZLE_TMP_DIR` — Harita önbelleği (`v3_prod_maps`) ve geçici etiketler
- `PUZZLE_ART_PRIMARY`, `PUZZLE_ART_COUPLE`, `PUZZLE_ART_CAT`, `PUZZLE_ART_XMAS` — Kaynak tasarım baskı dosyaları
