import type { EtsySeoAnalysis, EtsySeoTag, ProductPhotoAnchor, StudioProject, StudioScene } from './studioEngine';

export type VisualTagDimensionKey = 'renk' | 'doku' | 'zorluk';
export type SceneDifficultyTier = 'kolay' | 'orta' | 'ileri';

export interface VisualEtsyTagSuggestion {
  tag: string;
  dimension: VisualTagDimensionKey;
  dimensionLabel: string;
  charCount: number;
  searchIntent: string;
}

export interface VisualTagDimensionGroup {
  key: VisualTagDimensionKey;
  label: string;
  traitSummary: string;
  swatches?: string[];
  tags: VisualEtsyTagSuggestion[];
}

export interface SceneVisualEtsyAssistant {
  sceneId: string;
  sceneCode: string;
  difficultyLabel: string;
  difficultyTier: SceneDifficultyTier;
  dimensions: [VisualTagDimensionGroup, VisualTagDimensionGroup, VisualTagDimensionGroup];
  allTags: VisualEtsyTagSuggestion[];
  previewTags: string[];
}

export interface MergeVisualTagsResult {
  nextSeo: EtsySeoAnalysis;
  addedCount: number;
  atCapacity: boolean;
}

export interface Etsy2026AlgorithmScore {
  successPercent: number;
  searchVolumeScore: number;
  searchVolumeLabel: 'Yüksek' | 'Orta-Yüksek' | 'Orta' | 'Düşük';
  competitionScore: number;
  competitionLabel: 'Düşük Rekabet' | 'Dengeli' | 'Yoğun Rekabet';
  selectedTagCount: number;
  longTailRatio: number;
}

const ETSY_MAX_TAG_LEN = 20;
const ETSY_MAX_TAGS = 13;
const HEX_RE = /^#([0-9a-fA-F]{6})$/;

function cleanEtsyTag(raw: string): string {
  const norm = raw.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!norm || norm.length <= ETSY_MAX_TAG_LEN) return norm;
  const sliced = norm.slice(0, ETSY_MAX_TAG_LEN);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace >= 8 ? sliced.slice(0, lastSpace) : sliced).replace(/[- ]+$/, '').trim();
}

function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const m = HEX_RE.exec(hex.trim());
  if (!m) return null;
  const iv = parseInt(m[1], 16);
  const r = ((iv >> 16) & 255) / 255, g = ((iv >> 8) & 255) / 255, b = (iv & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = (max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  }
  return { h, s: s * 100, l: l * 100 };
}

function classifyHexColor(hex: string): { trName: string; etsyTag: string } {
  const hsl = hexToHsl(hex);
  if (!hsl) return { trName: 'Doğal Ton', etsyTag: 'natural wood tone' };
  const { h, s, l } = hsl;
  if (l < 24 && h >= 12 && h <= 48) return { trName: 'Koyu Ceviz', etsyTag: 'dark walnut wood' };
  if (l < 22) return { trName: 'Mürekkep Koyu', etsyTag: 'moody dark decor' };
  if (s < 16 && l > 78) return { trName: 'Keten Krem', etsyTag: 'soft cream neutral' };
  if (s < 18) return { trName: 'Mat Taş', etsyTag: 'minimalist neutral' };
  if (h >= 22 && h <= 48) return l > 52 ? { trName: 'Bal Huş', etsyTag: 'warm birch wood' } : { trName: 'Kehribar Ahşap', etsyTag: 'warm rustic wood' };
  if (h < 22 || h >= 340) return { trName: 'Karmin Kızıl', etsyTag: 'rich crimson accent' };
  if (h >= 85 && h <= 165) return { trName: 'Botanik Yeşil', etsyTag: 'botanical green' };
  if (h >= 185 && h <= 250) return { trName: 'Gece Mavisi', etsyTag: 'slate blue aesthetic' };
  return { trName: 'Sanat Paleti', etsyTag: 'earthy art palette' };
}

function pickTwoTags(
  candidates: Array<{ tag: string; intent: string; trait?: string }>,
  dimension: VisualTagDimensionKey,
  dimensionLabel: string,
  used: Set<string>
): { tags: VisualEtsyTagSuggestion[]; firstTrait: string } {
  const tags: VisualEtsyTagSuggestion[] = [];
  let firstTrait = '';
  for (const item of candidates) {
    const cleaned = cleanEtsyTag(item.tag);
    if (!cleaned || used.has(cleaned)) continue;
    used.add(cleaned);
    if (!firstTrait && item.trait) firstTrait = item.trait;
    tags.push({ tag: cleaned, dimension, dimensionLabel, charCount: cleaned.length, searchIntent: item.intent });
    if (tags.length >= 2) break;
  }
  return { tags, firstTrait };
}

function buildColorDimension(
  sceneIndex: number,
  project: Pick<StudioProject, 'productPhoto'>,
  ctx: string,
  used: Set<string>
): VisualTagDimensionGroup {
  const swatches = (project.productPhoto?.palette ?? []).filter((h) => HEX_RE.test(h)).slice(0, 4);
  const candidates: Array<{ tag: string; intent: string }> = [];
  const trLabels: string[] = [];

  if (swatches.length > 0) {
    const p1 = classifyHexColor(swatches[sceneIndex % swatches.length]);
    const p2 = classifyHexColor(swatches[(sceneIndex + 1) % swatches.length]);
    trLabels.push(p1.trName);
    if (p2.trName !== p1.trName) trLabels.push(p2.trName);
    candidates.push({ tag: p1.etsyTag, intent: 'Sahne baskın ürün rengi' }, { tag: p2.etsyTag, intent: 'Yardımcı kontrast palet tonu' });
  }
  if (/gün batımı|3600k|altın|sıcak|warm|golden/.test(ctx)) {
    candidates.push({ tag: 'warm golden hour', intent: 'Sıcak ışık renk atmosferi' });
    if (trLabels.length < 2) trLabels.push('Sıcak Gün Batımı');
  }
  if (/botanik|doğa|yaprak|orman|yeşil|botanical/.test(ctx)) candidates.push({ tag: 'botanical wood art', intent: 'Botanik renk ve tema uyumu' });
  if (/koyu|ceviz|karanlık|dark|walnut/.test(ctx)) candidates.push({ tag: 'dark aesthetic gift', intent: 'Koyu zemin kontrast sunumu' });
  if (/yılbaşı|christmas|hediye|holiday/.test(ctx)) candidates.push({ tag: 'cozy holiday palette', intent: 'Mevsimsel hediye renk tonu' });

  const fallbacks = [
    { tag: 'earthy wood palette', intent: 'Doğal ahşap renk dengesi' },
    { tag: 'warm natural tones', intent: 'Sıcak galeri renk uyumu' },
    { tag: 'minimalist wood art', intent: 'Sade modern renk stili' },
    { tag: 'artisan color study', intent: 'El yapımı stüdyo renk tonu' },
  ];
  candidates.push(fallbacks[sceneIndex % fallbacks.length], fallbacks[(sceneIndex + 1) % fallbacks.length]);
  const { tags } = pickTwoTags(candidates, 'renk', 'Renk', used);
  return { key: 'renk', label: 'Renk', traitSummary: trLabels.slice(0, 2).join(' · ') || 'Doğal Sıcak Palet', swatches, tags };
}

function buildTextureDimension(scene: StudioScene, sceneIndex: number, ctx: string, used: Set<string>): VisualTagDimensionGroup {
  const rules: Array<[boolean, string, string, string]> = [
    [/5\s*mm|lazer|laser|kesim/.test(ctx), 'laser cut wood', '5 mm lazer kesim yüzey detayı', '5 mm Lazer Kesim'],
    [/huş|birch/.test(ctx), 'natural birch wood', 'Doğal huş ağacı malzeme dokusu', 'Doğal Huş Dokusu'],
    [/gravür|kutu|box|hediye/.test(ctx) && (sceneIndex >= 3 || /kutu|box/.test(scene.visualNote.toLowerCase())), 'engraved wood box', 'Gravürlü ahşap kutu dokusu', 'Gravürlü Kutu'],
    [/baykuş|kuş|figür|whimsy|yaprak/.test(ctx), 'whimsy shaped wood', 'Figürlü özel kesim parça formu', 'Figürlü Kesim'],
    [/mat|keten|kadife|matte|linen/.test(ctx), 'matte wood finish', 'Parlamasız mat yüzey hissi', 'Mat Yüzey'],
    [/makro|macro|doku|yakın/.test(ctx) || scene.cameraAngle === 'macro_closeup', 'tactile wood grain', 'Yakın plan ahşap damar dokusu', 'Ahşap Damar Dokusu'],
    [/ahşap|wooden|wood/.test(ctx), 'wooden jigsaw craft', 'El işçiliği ahşap puzzle kalitesi', 'El Yapımı Ahşap'],
  ];
  const matched = rules.filter(([ok]) => ok).map(([, tag, intent, trait]) => ({ tag, intent, trait }));
  const rotated = matched.length > 2 ? [...matched.slice(sceneIndex % matched.length), ...matched.slice(0, sceneIndex % matched.length)] : matched;
  const combined = [
    ...rotated,
    { tag: 'handmade wood art', intent: 'Zanaat yüzey kalitesi', trait: 'Mat Ahşap Doku' },
    { tag: 'thick wooden pieces', intent: 'Kalın sağlam parça hissi', trait: 'Kalın Ahşap Parça' },
    { tag: 'smooth wood texture', intent: 'Pürüzsüz dokunsal yüzey', trait: 'Pürüzsüz Yüzey' },
  ];
  const { tags, firstTrait } = pickTwoTags(combined, 'doku', 'Doku', used);
  return { key: 'doku', label: 'Doku', traitSummary: firstTrait || 'Mat Doğal Ahşap', tags };
}

function buildDifficultyDimension(scene: StudioScene, sceneIndex: number, ctx: string, used: Set<string>) {
  const sl = `${scene.title} ${scene.visualNote}`.toLowerCase();
  let difficultyTier: SceneDifficultyTier = 'orta';
  let difficultyLabel = 'Orta · Figürlü';
  let primary: Array<{ tag: string; intent: string }>;

  if (/1000|karmaşık|ileri|zor|challenging|detay turu|5 farklı/.test(sl) || (/5 farklı|detay turu/.test(ctx) && sceneIndex === 1)) {
    difficultyTier = 'ileri'; difficultyLabel = 'Orta-Zor · Detaylı';
    primary = [
      { tag: 'challenging puzzle', intent: 'Detaylı zorluk arayan alıcılar' },
      { tag: 'adult wood jigsaw', intent: 'Yetişkin koleksiyonluk puzzle' },
      { tag: 'unique shaped pieces', intent: 'Özel kesim ileri seviye parçalar' },
    ];
  } else if (/hediye|sunum|kapanış|aile|family|gift|fincan|final/.test(sl)) {
    difficultyTier = 'kolay'; difficultyLabel = 'Rahat · Hediye & Aile';
    primary = [
      { tag: 'cozy family puzzle', intent: 'Ailece keyifli puzzle deneyimi' },
      { tag: 'relaxing gift idea', intent: 'Hediye odaklı rahatlatıcı seviye' },
      { tag: 'heirloom wooden gift', intent: 'Kalıcı özel gün hediyesi' },
    ];
  } else if (/son parça|tık|asmr|otur|tatmin/.test(sl)) {
    difficultyTier = 'orta'; difficultyLabel = 'Orta · Mindful ASMR';
    primary = [
      { tag: 'mindful adult puzzle', intent: 'Stres azaltıcı odaklı hobi' },
      { tag: 'satisfying wood fit', intent: 'Tatmin edici son parça hissi' },
      { tag: 'cozy evening hobby', intent: 'Akşam dinlenme aktivitesi' },
    ];
  } else {
    primary = [
      { tag: 'adult wooden puzzle', intent: 'Yetişkin figürlü ahşap puzzle' },
      { tag: 'whimsy jigsaw gift', intent: 'Figürlü özel kesim keşif seviyesi' },
      { tag: 'stress relief hobby', intent: 'Rahatlatıcı dokunsal seviye' },
    ];
  }

  const { tags } = pickTwoTags([...primary, { tag: 'wooden brain teaser', intent: 'Zihin açıcı ahşap yapboz' }, { tag: 'unique puzzle gift', intent: 'Özgün hediye araması' }], 'zorluk', 'Zorluk', used);
  return { difficultyLabel, difficultyTier, group: { key: 'zorluk' as const, label: 'Zorluk', traitSummary: difficultyLabel, tags } };
}

export function deriveSceneVisualEtsyTags(
  scene: StudioScene,
  sceneIndex: number,
  project: Pick<StudioProject, 'title' | 'concept' | 'visualAnchor' | 'productPhoto'>
): SceneVisualEtsyAssistant {
  const photo: ProductPhotoAnchor | null = project.productPhoto ?? null;
  const ctx = [
    scene.title, scene.visualNote, scene.imagePrompt,
    scene.studioPipeline?.agents?.sanat_set?.summary ?? '',
    (scene.studioPipeline?.agents?.sanat_set?.continuityLocks ?? []).join(' '),
    scene.studioPipeline?.agents?.isik_renk?.summary ?? '',
    photo?.materialNotes ?? '', photo?.lightingMood ?? '', photo?.analysisSummary ?? '',
    project.visualAnchor ?? '', project.title ?? '', project.concept ?? '',
  ].join(' ').toLowerCase();

  const used = new Set<string>();
  const colorGroup = buildColorDimension(sceneIndex, project, ctx, used);
  const textureGroup = buildTextureDimension(scene, sceneIndex, ctx, used);
  const { group: difficultyGroup, difficultyLabel, difficultyTier } = buildDifficultyDimension(scene, sceneIndex, ctx, used);

  return {
    sceneId: scene.id,
    sceneCode: `S${String(sceneIndex + 1).padStart(2, '0')}`,
    difficultyLabel, difficultyTier,
    dimensions: [colorGroup, textureGroup, difficultyGroup],
    allTags: [...colorGroup.tags, ...textureGroup.tags, ...difficultyGroup.tags],
    previewTags: [colorGroup.tags[0]?.tag, textureGroup.tags[0]?.tag, difficultyGroup.tags[0]?.tag].filter((t): t is string => Boolean(t)),
  };
}

export function mergeVisualTagsIntoEtsySeo(existingSeo: EtsySeoAnalysis | null, suggestions: VisualEtsyTagSuggestion[], projectTitle: string): MergeVisualTagsResult {
  const currentTags: EtsySeoTag[] = existingSeo?.tags ? [...existingSeo.tags] : [];
  const seen = new Set(currentTags.map((t) => t.tag.trim().toLowerCase()));
  let addedCount = 0;
  for (const item of suggestions) {
    if (currentTags.length >= ETSY_MAX_TAGS) break;
    const cleaned = cleanEtsyTag(item.tag);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    currentTags.push({ tag: cleaned, category: `Görsel · ${item.dimensionLabel}`, searchIntent: item.searchIntent });
    addedCount += 1;
  }
  const nextSeo: EtsySeoAnalysis = existingSeo
    ? { ...existingSeo, tags: currentTags, analyzedAt: new Date().toISOString() }
    : {
        headlineTip: `${projectTitle.slice(0, 115)} — Wooden Jigsaw Puzzle Gift`,
        strategySummary: 'Görsel Tasarımcı storyboard sahnelerinden renk, doku ve zorluk seviyesine göre otomatik derlenen Etsy etiket seti.',
        tags: currentTags,
        analyzedAt: new Date().toISOString(),
      };
  return { nextSeo, addedCount, atCapacity: currentTags.length >= ETSY_MAX_TAGS && addedCount === 0 };
}

const HIGH_VOLUME_2026_TERMS = ['wooden', 'wood', 'puzzle', 'jigsaw', 'gift', 'adult', 'birch', 'laser', 'walnut', 'botanical', 'whimsy', 'family', 'box', 'holiday', 'mindful', 'handmade'];
const NICHE_LOW_COMP_TERMS = ['whimsy', 'birch', 'walnut', 'laser', 'engraved', 'botanical', 'tactile', 'matte', 'mindful', 'heirloom', 'crimson', 'slate', 'grain', 'challenging', 'satisfying'];

export function computeEtsy2026AlgorithmScore(selectedTags: VisualEtsyTagSuggestion[]): Etsy2026AlgorithmScore {
  if (!selectedTags?.length) {
    return { successPercent: 0, searchVolumeScore: 0, searchVolumeLabel: 'Düşük', competitionScore: 0, competitionLabel: 'Yoğun Rekabet', selectedTagCount: 0, longTailRatio: 0 };
  }
  let volumeAcc = 0, compAcc = 0, longTailCount = 0;
  const dims = new Set<VisualTagDimensionKey>();
  for (const item of selectedTags) {
    dims.add(item.dimension);
    const words = item.tag.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length >= 2 && item.tag.length >= 11) longTailCount += 1;
    const volHits = words.filter((w) => HIGH_VOLUME_2026_TERMS.includes(w)).length;
    const nicheHits = words.filter((w) => NICHE_LOW_COMP_TERMS.includes(w)).length;
    volumeAcc += Math.min(98, 46 + volHits * 15 + (words.length >= 3 ? 18 : words.length === 2 ? 12 : 0) + (item.tag.length >= 13 && item.tag.length <= 20 ? 12 : 6));
    compAcc += Math.min(96, Math.max(32, 48 + nicheHits * 16 + (words.length >= 3 ? 16 : words.length === 2 ? 9 : -8)));
  }
  const count = selectedTags.length;
  const searchVolumeScore = Math.round(Math.min(98, (volumeAcc / count) * Math.min(1, 0.72 + Math.min(count, 6) * 0.047)));
  const competitionScore = Math.round(Math.min(96, (compAcc / count) * (0.85 + dims.size * 0.05)));
  const coverageBonus = dims.size === 3 ? 100 : dims.size === 2 ? 78 : 54;
  return {
    successPercent: Math.round(Math.min(98, searchVolumeScore * 0.52 + competitionScore * 0.34 + coverageBonus * 0.14)),
    searchVolumeScore,
    searchVolumeLabel: searchVolumeScore >= 82 ? 'Yüksek' : searchVolumeScore >= 68 ? 'Orta-Yüksek' : searchVolumeScore >= 50 ? 'Orta' : 'Düşük',
    competitionScore,
    competitionLabel: competitionScore >= 78 ? 'Düşük Rekabet' : competitionScore >= 60 ? 'Dengeli' : 'Yoğun Rekabet',
    selectedTagCount: count,
    longTailRatio: Math.round((longTailCount / count) * 100),
  };
}
