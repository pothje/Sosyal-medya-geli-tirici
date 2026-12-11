const KNOWN_PROJECT_WORDS: Record<string, string> = {
  villalush: "VillaLush",
  ilk: "İlk",
  deneme: "Deneme",
  yasam: "Yaşam",
  vitrin: "Vitrin",
  kopya: "Kopya",
  iskandinav: "İskandinav",
  bebek: "Bebek",
  odasi: "Odası",
  cocuk: "Çocuk",
  kucuk: "Küçük",
  aile: "Aile",
  evi: "Evi",
  bahce: "Bahçe",
  bahcesi: "Bahçesi",
  salon: "Salon",
  mutfak: "Mutfak",
  dunya: "Dünya",
  haritasi: "Haritası",
  kis: "Kış",
  ahsap: "Ahşap",
  tutmali: "Tutmalı",
  yildizli: "Yıldızlı",
  somine: "Şömine",
  giris: "Giriş",
  acilisi: "Açılışı",
  olcek: "Ölçek",
  qwen21: "Qwen 2.1",
  qwen: "Qwen",
  flux3: "FLUX 3",
  flux2: "FLUX 2",
  v1: "v1",
  v2: "v2",
  v3: "v3",
};

export function humanizeProjectName(slug: string): string {
  if (!slug) return "Adsız Proje";
  const parts = slug.split(/[_\-]+/).filter(Boolean);
  if (parts.length === 0) return slug;
  return parts
    .map((w) => {
      const low = w.toLowerCase();
      if (KNOWN_PROJECT_WORDS[low]) return KNOWN_PROJECT_WORDS[low];
      return low.charAt(0).toUpperCase() + low.slice(1);
    })
    .join(" ");
}

export function humanizeId(id: string): string {
  if (!id) return "Öğe";
  return humanizeProjectName(id);
}

const SLOT_LABELS: Record<string, string> = {
  artwork: "Baskı Tasarım",
  box: "Kutu (Kapalı)",
  box_open: "Açık Kutu",
  hero_view: "Ana Vitrin",
  product_sheet: "Kuş Bakışı / Sayfa",
  macro_only: "Makro Doku",
  surface_closeup: "Yakın Detay",
  pieces: "Parçalar",
  packaging: "Hediye Paketi",
  scale_pair: "Boyut Kıyas",
  character_sheet: "Karakter Sayfası",
  full_body: "Boydan Görünüm",
  knolling_kit: "Aksesuar Seti",
  wide_establishing: "Geniş Açı",
  table_surface: "Masa Üstü (45°)",
  topdown_surface: "Kuş Bakışı (90°)",
  reverse_wall: "Karşı Açı",
  schematic_map: "Yerleşim Planı",
  face_closeup: "Yakın Yüz",
  three_quarter: "45° Portre",
  side_profile: "Yan Profil",
  full_body_front: "Boydan Ön",
  full_body_back: "Boydan Arka",
  front_hero: "Ön Görünüm",
  angled_45: "45° Çapraz",
  top_flatlay: "Üstten Düz",
  macro_detail: "Makro Doku",
  back_detail: "Arka Detay",
  open_box: "Açık Kutu",
  closed_box: "Kapalı Kutu",
  scale_hand: "Elde Boyut",
  default: "Ana Görsel",
};

export function humanizeSlotName(slotOrFile: string): string {
  if (!slotOrFile) return "Görsel";
  const clean = slotOrFile.replace(/\.[a-z0-9]+$/i, "").trim();
  const low = clean.toLowerCase();
  if (SLOT_LABELS[low]) return SLOT_LABELS[low];
  for (const [k, label] of Object.entries(SLOT_LABELS)) {
    if (low.includes(k)) return label;
  }
  return clean
    .split(/[_\-]+/)
    .filter(Boolean)
    .slice(-2)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export const CATEGORY_FRIENDLY: Record<string, string> = {
  environments: "Mekan",
  characters: "Karakter",
  products: "Ürün",
  props: "Aksesuar",
  visual_styles: "Stil",
  lighting: "Işık",
  camera: "Kamera",
};
