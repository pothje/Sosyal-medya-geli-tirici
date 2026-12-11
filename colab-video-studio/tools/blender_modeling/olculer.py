# -*- coding: utf-8 -*-
"""BITMIS yapboz olculeri; BASKI ALANI olculeriyle KARISTIRILMAMALI.

Kaynak: printify.com/custom-puzzles ve ayni blueprint'i kullanan
CedarOrchidGallery ilanlari. Kullanici tarafindan dogrulanan tablo.
Blueprint 1149 dikeydir; yatayda eksenler yer degistirir.
Blueprint 1155 (30 parca) tek beden ve daima yataydir.
"""

# Parca -> (inc_genislik, inc_yukseklik, cm_genislik, cm_yukseklik)
OLCULER = {
    110: (8.0, 10.0, 20.3, 25.4),
    252: (10.6, 13.5, 26.9, 34.3),
    520: (16.0, 20.0, 40.6, 50.8),
    1014: (19.0, 28.5, 48.3, 72.4),
    30: (14.0, 11.0, 35.6, 28.0),
}


# --- Blueprint 532 "Jigsaw Puzzle with Tin" -------------------------------
# AYRI GOVDE: ayni parca sayisi 1149'dan FARKLI olcu verir
# (orn. 252 -> 532'de 14x11 in, 1149'da 10.6x13.5 in). Karistirilmamali.
# Kaynak: Printify catalog API variants.json baslıklarındaki bitmis olculer
# (2026-10-27 okundu). Daima YATAY.
OLCULER_532 = {
    30:   (10.0, 8.0,  25.4, 20.3),
    110:  (10.0, 8.0,  25.4, 20.3),
    252:  (14.0, 11.0, 35.6, 27.9),
    500:  (21.0, 15.5, 53.3, 39.4),
    1000: (30.0, 20.0, 76.2, 50.8),
    2000: (40.0, 28.0, 101.6, 71.1),
}


def olcu_532(parca):
    """Blueprint 532 bitmis olcusu: (inc_g, inc_y, cm_g, cm_y). Daima yatay."""
    return OLCULER_532[int(parca)]


def tam_metin_532(parca):
    iw, ih, cw, ch = olcu_532(parca)
    return f"{iw:g} x {ih:g} in ({cw:g} x {ch:g} cm)"


def olcu(parca, yatay=False):
    """Inc ve cm olculerini dondurur; bilinmeyen parca KeyError verir."""
    parca = int(parca)
    iw, ih, cw, ch = OLCULER[parca]
    if yatay and parca != 30:
        return ih, iw, ch, cw
    return iw, ih, cw, ch


def inc_metni(parca, yatay=False, *, kisa=False):
    """Kisa bicim, eski ciktilardaki tam sayilarin sonuna .0 eklemez."""
    iw, ih, _, _ = olcu(parca, yatay)
    bicim = "g" if kisa else ".1f"
    return f"{iw:{bicim}} x {ih:{bicim}} in"


def cm_metni(parca, yatay=False, *, kisa=False):
    _, _, cw, ch = olcu(parca, yatay)
    bicim = "g" if kisa else ".1f"
    return f"{cw:{bicim}} x {ch:{bicim}} cm"


def tam_metin(parca, yatay=False, *, kisa=False):
    return (f"{inc_metni(parca, yatay, kisa=kisa)} "
            f"({cm_metni(parca, yatay, kisa=kisa)})")


if __name__ == "__main__":
    assert inc_metni(252) == "10.6 x 13.5 in"
    assert inc_metni(252, yatay=True) == "13.5 x 10.6 in"
    assert inc_metni(30) == "14.0 x 11.0 in"
    assert olcu(30, yatay=True) == olcu(30)
    assert tam_metin(252) == "10.6 x 13.5 in (26.9 x 34.3 cm)"
    for parca in OLCULER:
        iw, ih, cw, ch = olcu(parca)
        assert olcu(str(parca)) == olcu(parca)
        if parca != 30:
            assert olcu(parca, yatay=True) == (ih, iw, ch, cw)
    assert tam_metin_532(2000) == "40 x 28 in (101.6 x 71.1 cm)"
    assert olcu_532(252)[:2] == (14.0, 11.0)
    assert olcu_532(252)[:2] != olcu(252)[:2]   # 532 ile 1149 ayni DEGIL
    print("Olcu kontrolleri basarili.")
