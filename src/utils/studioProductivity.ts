import type { EtsyProfitRoasInputs, EtsyProfitRoasResult } from './etsyProfitRoas';
import { PLATFORM_CATALOG, type PlatformId } from './productionBible';
import type { EtsySeoAnalysis, StudioProject, StudioScene } from './studioEngine';
import { STUDIO_WORKSPACE_DESKS, type WorkspaceDeskId } from './studioSubAgentDesks';

export type ReadinessStepId = 'photo' | 'title' | 'seo' | 'hook' | 'platforms' | 'scenes' | 'roas';

export interface LaunchReadinessStep {
  id: ReadinessStepId;
  label: string;
  done: boolean;
  detail: string;
  actionLabel: string;
  target:
    | { kind: 'upload_photo' }
    | { kind: 'module'; module: 'platforms' | 'seo' | 'roas' | 'trends' }
    | { kind: 'desk'; deskId: WorkspaceDeskId }
    | { kind: 'platform'; platformId: PlatformId };
}

export interface LaunchReadinessSummary {
  completedCount: number;
  totalCount: number;
  isLaunchReady: boolean;
  steps: LaunchReadinessStep[];
  nextStep: LaunchReadinessStep | null;
}

export interface ProjectStarterTemplate {
  id: string;
  name: string;
  subtitle: string;
  pieceCountLabel: string;
  title: string;
  concept: string;
  hook: string;
  visualAnchor: string;
  suggestedRoas: Pick<EtsyProfitRoasInputs, 'salePricePerUnit' | 'cogsPerUnit' | 'shippingCostPerUnit'>;
  starterSeo: EtsySeoAnalysis;
  starterScenes: StudioScene[];
}

export type QuickCopyKind = 'etsy_listing' | 'tags_csv' | 'video_prompts' | 'full_pack';

export interface CommandPaletteItem {
  id: string;
  group: 'copy' | 'module' | 'platform' | 'project' | 'desk' | 'tool';
  groupLabel: string;
  title: string;
  subtitle: string;
  keywords: string;
  shortcut?: string;
}

const mkScene = (
  id: string,
  title: string,
  durationSec: number,
  cameraAngle: StudioScene['cameraAngle'],
  visualNote: string,
  imagePrompt: string,
  motionPrompt: string,
  audioCue: string
): StudioScene => ({ id, title, durationSec, cameraAngle, visualNote, imagePrompt, motionPrompt, audioCue });

export const PROJECT_STARTER_TEMPLATES: readonly ProjectStarterTemplate[] = [
  {
    id: 'botanical_wood_500',
    name: 'Botanik Ahşap 500 Parça',
    subtitle: 'ASMR lazer kesim · doğa & hediye odaklı',
    pieceCountLabel: '500 parça · Ahşap',
    title: 'Botanical Wooden Puzzle 500 Piece | Laser Cut Floral Jigsaw | Mindful Gift',
    concept: 'Koyu mat ceviz masa üzerinde altın saat ışığında yerine oturan lazer kesim botanik ahşap parçaların sakin, dokunsal kısa videosu.',
    hook: 'Telefonu 20 saniyeliğine bırak: son ahşap parçanın tık diye oturuşunu izle.',
    visualAnchor: 'Warm golden-hour side window light, matte oiled dark walnut tabletop, 5mm laser-cut Baltic birch wooden puzzle with sage green and terracotta botanical illustration, zero glare, 35mm tactile editorial film aesthetic.',
    suggestedRoas: { salePricePerUnit: 48, cogsPerUnit: 13.5, shippingCostPerUnit: 5.5 },
    starterSeo: {
      listingTitle: 'Botanical Wooden Puzzle 500 Piece | Laser Cut Floral Jigsaw | Mindful Gift',
      headlineTip: 'İlk 40 karakterde ürün tipi, malzeme ve parça sayısı netleşerek Etsy mobil aramasında yüksek tıklama sağlar.',
      strategySummary: 'Hediye, zanaat ve yetişkin ahşap puzzle aramalarına odaklanan 13 benzersiz uzun kuyruk başlangıç etiketi.',
      analyzedAt: '2026-12-08T00:00:00.000Z',
      tags: [
        { tag: 'wooden puzzle adult', category: 'Ürün', searchIntent: 'Yüksek alım niyeti' },
        { tag: 'botanical jigsaw', category: 'Tema', searchIntent: 'Niş estetik arama' },
        { tag: '500 piece puzzle', category: 'Ölçü', searchIntent: 'Parça sayısı filtresi' },
        { tag: 'laser cut puzzle', category: 'Zanaat', searchIntent: 'El yapımı farkı' },
        { tag: 'unique gift for her', category: 'Hediye', searchIntent: 'Hediye niyeti' },
        { tag: 'nature lover gift', category: 'Hedef', searchIntent: 'İlgi alanı araması' },
        { tag: 'mindful hobby gift', category: 'Yaşam', searchIntent: 'Sakin aktivite' },
        { tag: 'floral wood art', category: 'Dekor', searchIntent: 'Duvar/masa dekoru' },
        { tag: 'whimsy piece puzzle', category: 'Özellik', searchIntent: 'Figürlü parça arayan' },
        { tag: 'cozy evening gift', category: 'Mevsim', searchIntent: 'Kış/ev hediyesi' },
        { tag: 'heirloom wooden toy', category: 'Kalite', searchIntent: 'Uzun ömürlü ürün' },
        { tag: 'screen free hobby', category: 'Trend', searchIntent: 'Dijital detoks' },
        { tag: 'handmade wood gift', category: 'Etsy', searchIntent: 'El işçiliği' },
      ],
    },
    starterScenes: [
      mkScene('sc-1', 'Altın Işıkta Ahşap Doku Açılışı', 6, 'macro_closeup', 'Lazer kesim kenar kalınlığını ve mat baskıyı gösteren yakın açılış.', 'Extreme macro 85mm vertical 9:16 editorial photo of 5mm laser-cut wooden botanical puzzle pieces on matte dark walnut desk, warm golden-hour window raking light, crisp bevel edge.', 'Slow motorized slider push-in 6cm across rigid wooden pieces, gentle rack focus onto laser-cut bevel, 24fps.', 'Kuru huş ahşap parça dokunuşu ASMR'),
      mkScene('sc-2', 'Son Parçanın Kilitlenme Anı', 8, 'dolly_push', 'Parmak uçlarının son parçayı yuvaya net tık sesiyle yerleştirmesi.', 'Macro 45-degree 9:16 photo of natural fingertips lowering final botanical wooden jigsaw piece into center cavity on matte puzzle, soft amber sunlight.', 'Smooth slow lowering of solid wooden piece clicking flush into cavity, subtle hold, zero warping.', 'Net tok ahşap oturma tık sesi'),
    ],
  },
  {
    id: 'gradient_color_1000',
    name: 'Gradyan Renk 1000 Parça',
    subtitle: 'Renk terapisi · Pinterest kaydetme & TikTok tatmin',
    pieceCountLabel: '1000 parça · Mat',
    title: 'Sunset Gradient Puzzle 1000 Piece | Color Therapy Jigsaw | Modern Art Gift',
    concept: 'Pastel gün batımı tonlarından derin gece mavisine kesintisiz geçiş yapan mat 1000 parçalık gradyan puzzle’ın hipnotik sıralama süreci.',
    hook: 'Bu 1000 parçada tek bir çizgi bile yok — sadece renk geçişiyle nasıl çözülür?',
    visualAnchor: 'Bright diffused north-facing studio daylight on pale travertine table, matte linen-finish 1000-piece color gradient jigsaw puzzle transitioning terracotta to misty cobalt, crisp minimalist aesthetic.',
    suggestedRoas: { salePricePerUnit: 36, cogsPerUnit: 9.5, shippingCostPerUnit: 5 },
    starterSeo: {
      listingTitle: 'Sunset Gradient Puzzle 1000 Piece | Color Therapy Jigsaw | Modern Art Gift',
      headlineTip: 'Gradyan ve 1000 parça ikilisi Pinterest + Etsy görsel aramalarında en yüksek kaydetme oranına sahiptir.',
      strategySummary: 'Renk terapisi, modern dekor ve zorlu 1000 parça aramalarını hedefleyen 13 benzersiz etiket.',
      analyzedAt: '2026-12-08T00:00:00.000Z',
      tags: [
        { tag: 'gradient puzzle', category: 'Ürün', searchIntent: 'Doğrudan ürün araması' },
        { tag: '1000 piece jigsaw', category: 'Ölçü', searchIntent: 'Standart yetişkin boy' },
        { tag: 'color therapy gift', category: 'Fayda', searchIntent: 'Rahatlama / odak' },
        { tag: 'rainbow ombre art', category: 'Estetik', searchIntent: 'Görsel stil' },
        { tag: 'hard adult puzzle', category: 'Zorluk', searchIntent: 'Meydan okuma arayan' },
        { tag: 'aesthetic puzzle', category: 'Trend', searchIntent: 'TikTok/Pinterest trendi' },
        { tag: 'modern wall art', category: 'Dekor', searchIntent: 'Çerçeveleme niyeti' },
        { tag: 'relaxing night gift', category: 'Yaşam', searchIntent: 'Akşam rutini' },
        { tag: 'matte finish jigsaw', category: 'Kalite', searchIntent: 'Parlamasız yüzey' },
        { tag: 'housewarming gift', category: 'Hediye', searchIntent: 'Ev hediyesi' },
        { tag: 'minimalist puzzle', category: 'Stil', searchIntent: 'Sade tasarım' },
        { tag: 'sunday hobby adult', category: 'Rutin', searchIntent: 'Hafta sonu aktivitesi' },
        { tag: 'unique art jigsaw', category: 'Etsy', searchIntent: 'Özgün tasarım' },
      ],
    },
    starterScenes: [
      mkScene('sc-1', 'Renk Yelpazesi Üstten Dizilim', 6, 'overhead_flatlay', 'Tonlara göre ayrılmış parçaların temiz 90° flatlay açılışı.', 'Overhead 90-degree flatlay 9:16 editorial photo of matte color-sorted gradient jigsaw pieces arranged in smooth spectrum arc on pale travertine stone, soft natural daylight.', 'Gentle slow top-down descent toward glowing terracotta-to-cobalt color seam, crisp matte finish, 24fps.', 'Kartondan mat parça kayma fısıltısı'),
      mkScene('sc-2', 'Renk Köprüsü Birleşme Anı', 7, 'macro_closeup', 'İki renk geçişinin tek parça ile kusursuz tamamlanması.', 'Macro 9:16 close-up of hand placing single matte sunset-coral jigsaw piece bridging two color zones seamlessly, soft studio light.', 'Delicate steady hand placement clicking cleanly into grid, calm micro push-in.', 'Yumuşak mat parça kilitlenme sesi'),
    ],
  },
  {
    id: 'custom_portrait_gift',
    name: 'Kişiye Özel Portre / Anı',
    subtitle: 'Duygusal hediye · yıldönümü, evcil hayvan, aile',
    pieceCountLabel: '300–500 parça · Özel',
    title: 'Custom Photo Wooden Puzzle | Personalized Family Portrait Gift | Keepsake Box',
    concept: 'Müşterinin kendi fotoğrafının ahşap kutuda kişiye özel puzzle’a dönüşmesi ve sevdikleriyle birlikte tamamlama anı.',
    hook: 'Fotoğrafı çerçevelemek yerine parça parça yeniden yaşatan bir hediye düşün.',
    visualAnchor: 'Warm natural afternoon sunlight in cozy living room, personalized matte photo wooden puzzle inside engraved birch keepsake box, linen tablecloth, authentic documentary warmth.',
    suggestedRoas: { salePricePerUnit: 58, cogsPerUnit: 16, shippingCostPerUnit: 6 },
    starterSeo: {
      listingTitle: 'Custom Photo Wooden Puzzle | Personalized Family Portrait Gift | Keepsake Box',
      headlineTip: 'Custom Photo + Personalized kombinasyonu yüksek marjlı hediye aramalarında dönüşüm oranını artırır.',
      strategySummary: 'Kişiselleştirme, yıldönümü ve anı kutusu niyetini kapsayan 13 Etsy etiketi.',
      analyzedAt: '2026-12-08T00:00:00.000Z',
      tags: [
        { tag: 'custom photo puzzle', category: 'Ürün', searchIntent: 'Doğrudan sipariş niyeti' },
        { tag: 'personalized gift', category: 'Hediye', searchIntent: 'Yüksek dönüşüm' },
        { tag: 'anniversary gift', category: 'Özel Gün', searchIntent: 'Çift hediyesi' },
        { tag: 'family portrait art', category: 'Tema', searchIntent: 'Aile anısı' },
        { tag: 'keepsake wood box', category: 'Ambalaj', searchIntent: 'Premium sunum' },
        { tag: 'pet photo jigsaw', category: 'Niş', searchIntent: 'Evcil hayvan sahibi' },
        { tag: 'gift for mom dad', category: 'Hedef', searchIntent: 'Ebeveyn hediyesi' },
        { tag: 'wedding photo gift', category: 'Özel Gün', searchIntent: 'Düğün hediyesi' },
        { tag: 'wooden photo jigsaw', category: 'Malzeme', searchIntent: 'Kalıcı ahşap' },
        { tag: 'memory keepsake', category: 'Duygu', searchIntent: 'Anı değeri' },
        { tag: 'custom gift box', category: 'Sunum', searchIntent: 'Hediye paketi' },
        { tag: 'unique couple gift', category: 'Hedef', searchIntent: 'Çift araması' },
        { tag: 'handmade photo gift', category: 'Etsy', searchIntent: 'El yapımı özel' },
      ],
    },
    starterScenes: [
      mkScene('sc-1', 'Ahşap Anı Kutusu Açılışı', 6, 'macro_closeup', 'İsim kazılı ahşap kutunun kapağının açılıp kişiye özel parçaların görünmesi.', 'Warm editorial 9:16 close-up of artisan hands opening a natural birch keepsake wooden box filled with custom printed matte wooden puzzle pieces, soft afternoon sunlight on linen table.', 'Smooth steady lid lift revealing neatly nestled wooden pieces, soft warm focus shift, 24fps.', 'Ahşap kutu kapağı kayma ve hafif parça tıkırtısı'),
      mkScene('sc-2', 'Anı Tablosu Tamamlanma', 7, 'wide_establishing', 'Tamamlanan özel fotoğraf puzzle’ının sıcak masada geniş final karesi.', 'Wide 3/4 editorial 9:16 shot of completed personalized wooden photo puzzle centered on sunlit wooden dining table beside engraved keepsake box, serene negative space above.', 'Slow calm pull-back reveal showcasing completed keepsake puzzle and box together.', 'Sıcak akustik tını ve sakin oda ambiyansı'),
    ],
  },
  {
    id: 'kids_montessori_wood',
    name: 'Çocuk & Montessori Ahşap',
    subtitle: 'Ebeveyn güveni · ekransız oyun & doğal boya',
    pieceCountLabel: '48–100 parça · Çocuk',
    title: 'Montessori Wooden Animal Puzzle | Screen Free Kids Toy | Eco Natural Gift',
    concept: 'Kalın, yuvarlatılmış kenarlı, su bazlı doğal boyalı Montessori ahşap hayvan puzzle’ının güvenli ve eğitici oyun akışı.',
    hook: 'Ekran açmadan 30 dakika odaklanan çocuk oyununu 5 mm doğal ahşapta gör.',
    visualAnchor: 'Soft morning sunlit Scandinavian playroom oak table, chunky smooth rounded 6mm natural beechwood Montessori animal puzzle in muted sage, mustard, and sky tones, tactile safe craftsmanship.',
    suggestedRoas: { salePricePerUnit: 34, cogsPerUnit: 9, shippingCostPerUnit: 5.5 },
    starterSeo: {
      listingTitle: 'Montessori Wooden Animal Puzzle | Screen Free Kids Toy | Eco Natural Gift',
      headlineTip: 'Montessori + Screen Free ifadeleri ebeveyn ve hediye aramalarında güven sinyali verir.',
      strategySummary: 'Eğitici, güvenli ve doğal ahşap çocuk oyuncağı aramalarına yönelik 13 Etsy etiketi.',
      analyzedAt: '2026-12-08T00:00:00.000Z',
      tags: [
        { tag: 'montessori puzzle', category: 'Eğitim', searchIntent: 'Yüksek ebeveyn talebi' },
        { tag: 'wooden kids toy', category: 'Ürün', searchIntent: 'Doğrudan arama' },
        { tag: 'screen free play', category: 'Fayda', searchIntent: 'Ekransız aktivite' },
        { tag: 'toddler wood gift', category: 'Hedef', searchIntent: 'Yaş grubu hediyesi' },
        { tag: 'eco friendly toy', category: 'Güven', searchIntent: 'Doğal malzeme' },
        { tag: 'animal jigsaw kids', category: 'Tema', searchIntent: 'Hayvan temalı' },
        { tag: 'fine motor skill', category: 'Gelişim', searchIntent: 'Eğitici fayda' },
        { tag: 'first birthday gift', category: 'Özel Gün', searchIntent: 'Doğum günü' },
        { tag: 'waldorf wooden toy', category: 'Stil', searchIntent: 'Doğal pedagoji' },
        { tag: 'nursery decor gift', category: 'Dekor', searchIntent: 'Oda dekoru' },
        { tag: 'safe non toxic toy', category: 'Güven', searchIntent: 'Su bazlı boya' },
        { tag: 'preschool learning', category: 'Eğitim', searchIntent: 'Okul öncesi' },
        { tag: 'heirloom kids gift', category: 'Kalite', searchIntent: 'Kalıcı oyuncak' },
      ],
    },
    starterScenes: [
      mkScene('sc-1', 'Yuvarlatılmış Doğal Ahşap Detayı', 5, 'macro_closeup', 'Kalın 6 mm güvenli kenar işçiliği ve doğal ahşap damarlarının yakın planı.', 'Bright soft daylight macro 9:16 photo of smooth chunky 6mm natural beechwood Montessori animal puzzle piece held gently in adult hand over light oak playroom table, muted non-toxic matte paint.', 'Gentle slow tilt showing smooth rounded safe wood edges in soft morning window light, 24fps.', 'Yumuşak doğal kayın ahşap teması'),
      mkScene('sc-2', 'Kolay Yerleşen Parçalar', 6, 'overhead_flatlay', 'Üstten hayvan silüetlerinin yuvaya zahmetsizce oturması.', 'Overhead 9:16 editorial flatlay of wooden Montessori forest animal puzzle board on light oak table, final fox piece aligning cleanly into carved slot.', 'Steady smooth top-down view as wooden fox piece glides smoothly into its carved tray slot.', 'Tatmin edici yumuşak ahşap yerleşim sesi'),
    ],
  },
];

export function computeLaunchReadiness(
  project: StudioProject | null,
  roasMetrics: EtsyProfitRoasResult | null
): LaunchReadinessSummary {
  if (!project) {
    return { completedCount: 0, totalCount: 7, isLaunchReady: false, steps: [], nextStep: null };
  }
  const hasPhoto = Boolean(project.productPhoto?.url);
  const titleLen = project.title.trim().length;
  const titleReady = titleLen >= 18 && titleLen <= 140;
  const tagCount = project.etsySeo?.tags.length ?? 0;
  const seoReady = tagCount >= 13;
  const hookReady = project.hook.trim().length >= 12;
  const readyPlatforms = Object.keys(project.platformBlueprints ?? {}).length;
  const platformsReady = readyPlatforms >= 1;
  const hasPrompts = project.scenes.some((s) => Boolean(s.studioPipeline?.masterPack?.firstFramePrompt || s.imagePrompt?.trim()));
  const roasProfitable = Boolean(
    roasMetrics &&
    roasMetrics.profitPerUnit > 0 &&
    roasMetrics.roas !== null &&
    roasMetrics.breakEvenRoas !== null &&
    roasMetrics.roas >= roasMetrics.breakEvenRoas
  );

  const steps: LaunchReadinessStep[] = [
    {
      id: 'photo',
      label: 'Ürün Fotoğrafı',
      done: hasPhoto,
      detail: hasPhoto ? 'Renk ve doku analizi bağlı' : 'Gerçek ürün fotoğrafı yüklenmedi',
      actionLabel: 'Fotoğraf Yükle',
      target: { kind: 'upload_photo' },
    },
    {
      id: 'title',
      label: 'Etsy Başlık',
      done: titleReady,
      detail: titleReady ? `${titleLen}/140 karakter sınırında` : titleLen > 140 ? `${titleLen}/140 karakter — kısalt` : '18–140 karakter arası başlık yaz',
      actionLabel: 'Başlığı Düzenle',
      target: { kind: 'module', module: 'seo' },
    },
    {
      id: 'seo',
      label: '13 Etsy Etiketi',
      done: seoReady,
      detail: `${tagCount}/13 benzersiz etiket`,
      actionLabel: 'SEO Etiketlerini Üret',
      target: { kind: 'module', module: 'seo' },
    },
    {
      id: 'hook',
      label: 'Viral Kanca',
      done: hookReady,
      detail: hookReady ? 'İlk 2 saniye açılış kancası hazır' : 'Kısa video açılış kancası eksik',
      actionLabel: 'Kanca Oluştur',
      target: { kind: 'module', module: 'platforms' },
    },
    {
      id: 'platforms',
      label: 'Çekim İncili',
      done: platformsReady,
      detail: `${readyPlatforms}/6 platform planı hazır`,
      actionLabel: 'Instagram Planı Aç',
      target: { kind: 'platform', platformId: 'instagram' },
    },
    {
      id: 'scenes',
      label: 'Video Promptları',
      done: hasPrompts,
      detail: hasPrompts ? `${project.scenes.length} sahne promptu bağlı` : 'Sahne & Master Prompt bekleniyor',
      actionLabel: 'Uzman Ekibi Aç',
      target: { kind: 'desk', deskId: 'master_prompt' },
    },
    {
      id: 'roas',
      label: 'Kâr & ROAS',
      done: roasProfitable,
      detail: roasMetrics
        ? `${roasMetrics.roas !== null ? `${roasMetrics.roas.toFixed(2)}x` : '—'} ROAS · ${roasMetrics.profitPerUnit >= 0 ? '+' : ''}$${roasMetrics.profitPerUnit.toFixed(2)}/adet`
        : 'Kâr marjını kontrol et',
      actionLabel: 'ROAS Hesapla',
      target: { kind: 'module', module: 'roas' },
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  return {
    completedCount,
    totalCount: steps.length,
    isLaunchReady: completedCount === steps.length,
    steps,
    nextStep: steps.find((s) => !s.done) ?? null,
  };
}

export function buildEtsyQuickCopyPack(project: StudioProject, kind: QuickCopyKind): string {
  const listingTitle = (project.etsySeo?.listingTitle || project.title || '').trim().slice(0, 140);
  const tags = (project.etsySeo?.tags ?? []).map((t) => t.tag).filter(Boolean);
  const tagsCsv = tags.join(', ');

  if (kind === 'tags_csv') {
    return tagsCsv || 'Henüz Etsy etiketi oluşturulmadı.';
  }

  if (kind === 'etsy_listing') {
    return [
      `ETSY BAŞLIK (${listingTitle.length}/140):`,
      listingTitle,
      '',
      `ETSY ETİKETLERİ (${tags.length}/13):`,
      tagsCsv || '(SEO modülünden 13 etiket üretin)',
      '',
      'VİDEO KANCASI:',
      project.hook || '(Kanca tanımlanmadı)',
    ].join('\n');
  }

  if (kind === 'video_prompts') {
    if (project.scenes.length === 0) {
      return `GÖRSEL ÇAPA:\n${project.visualAnchor}\n\nNEGATİF PROMPT:\n${project.negativePrompt}`;
    }
    const blocks = project.scenes.map((scene, idx) => {
      const mp = scene.studioPipeline?.masterPack;
      return [
        `=== SAHNE ${idx + 1}: ${scene.title} (${scene.durationSec} sn) ===`,
        `[T2I / İLK KARE]: ${mp?.firstFramePrompt || scene.imagePrompt || '-'}`,
        `[I2V / HAREKET]: ${mp?.videoMotionPrompt || scene.motionPrompt || '-'}`,
        `[SES / ASMR]: ${mp?.audioPrompt || scene.audioCue || '-'}`,
      ].join('\n');
    });
    return [...blocks, '', `NEGATİF PROMPT:\n${project.negativePrompt}`].join('\n\n');
  }

  // full_pack
  return [
    `PROJE: ${project.title} (${project.id})`,
    `KONSEPT: ${project.concept}`,
    '',
    buildEtsyQuickCopyPack(project, 'etsy_listing'),
    '',
    buildEtsyQuickCopyPack(project, 'video_prompts'),
  ].join('\n');
}

export function parseImportedProjectJson(rawText: string): {
  ok: true;
  payload: {
    title: string;
    concept: string;
    hook: string;
    visualAnchor: string;
    targetEngine: StudioProject['targetEngine'];
    aspectRatio: StudioProject['aspectRatio'];
    etsySeo?: EtsySeoAnalysis | null;
    scenes?: StudioScene[];
    trendTips?: StudioProject['trendTips'];
    platformBlueprints?: StudioProject['platformBlueprints'];
  };
} | { ok: false; error: string } {
  const trimmed = rawText.trim();
  if (!trimmed) return { ok: false, error: 'Boş JSON dosyası seçildi.' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'Geçerli bir JSON proje yedeği değil.' };
  }
  const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  const candidate = obj && obj.project && typeof obj.project === 'object' ? (obj.project as Record<string, unknown>) : obj;
  if (!candidate || typeof candidate.title !== 'string' || candidate.title.trim().length < 2) {
    return { ok: false, error: 'JSON içinde geçerli bir proje başlığı (title) bulunamadı.' };
  }
  const validEngines: StudioProject['targetEngine'][] = ['wan', 'minimax', 'ltx'];
  const validRatios: StudioProject['aspectRatio'][] = ['9:16', '16:9'];
  return {
    ok: true,
    payload: {
      title: candidate.title.trim().slice(0, 140),
      concept: typeof candidate.concept === 'string' ? candidate.concept.trim().slice(0, 600) : '',
      hook: typeof candidate.hook === 'string' ? candidate.hook.trim().slice(0, 260) : '',
      visualAnchor: typeof candidate.visualAnchor === 'string' ? candidate.visualAnchor.trim().slice(0, 800) : '',
      targetEngine: validEngines.includes(candidate.targetEngine as StudioProject['targetEngine'])
        ? (candidate.targetEngine as StudioProject['targetEngine'])
        : 'wan',
      aspectRatio: validRatios.includes(candidate.aspectRatio as StudioProject['aspectRatio'])
        ? (candidate.aspectRatio as StudioProject['aspectRatio'])
        : '9:16',
      etsySeo: candidate.etsySeo && typeof candidate.etsySeo === 'object' ? (candidate.etsySeo as EtsySeoAnalysis) : null,
      scenes: Array.isArray(candidate.scenes) ? (candidate.scenes as StudioScene[]).slice(0, 12) : [],
      trendTips: Array.isArray(candidate.trendTips) ? (candidate.trendTips as StudioProject['trendTips']) : [],
      platformBlueprints: candidate.platformBlueprints && typeof candidate.platformBlueprints === 'object'
        ? (candidate.platformBlueprints as StudioProject['platformBlueprints'])
        : {},
    },
  };
}

export function buildCommandPaletteItems(params: {
  projects: StudioProject[];
  activeProject: StudioProject | null;
}): CommandPaletteItem[] {
  const { projects, activeProject } = params;
  const items: CommandPaletteItem[] = [];

  if (activeProject) {
    items.push(
      { id: 'copy:etsy_listing', group: 'copy', groupLabel: 'Hızlı Kopyala', title: 'Etsy Başlık + 13 Etiket Kopyala', subtitle: 'Etsy Seller Manager’a yapıştırmaya hazır paket', keywords: 'kopyala copy etsy baslik etiket listing tags seo', shortcut: '⌘⇧E' },
      { id: 'copy:tags_csv', group: 'copy', groupLabel: 'Hızlı Kopyala', title: 'Sadece 13 Etsy Etiketi (Virgüllü) Kopyala', subtitle: `${activeProject.etsySeo?.tags.length ?? 0}/13 etiket tek satır`, keywords: 'etiket tags csv kopyala copy seo' },
      { id: 'copy:video_prompts', group: 'copy', groupLabel: 'Hızlı Kopyala', title: 'Tüm Sahne Video Promptlarını Kopyala', subtitle: 'Wan 2.1 / Kling / Veo için T2I + I2V + ASMR ses', keywords: 'video prompt kopyala copy wan kling veo sahne master' },
      { id: 'copy:full_pack', group: 'copy', groupLabel: 'Hızlı Kopyala', title: 'Tam Yayın Paketini Kopyala', subtitle: 'Başlık, 13 etiket, kanca ve tüm sahne promptları', keywords: 'tam paket full copy kopyala yayin' }
    );
  }

  items.push(
    { id: 'module:platforms', group: 'module', groupLabel: 'Modüller', title: 'İçerik & Platform Planları', subtitle: '6 platform kartı ve Viral Hook Generator', keywords: 'icerik platform hook kanca hub studyo', shortcut: 'Alt+1' },
    { id: 'module:seo', group: 'module', groupLabel: 'Modüller', title: 'Etsy SEO & 2026 Algoritma Radarı', subtitle: '140kr başlık, 13 etiket ve canlı algoritma uyarıları', keywords: 'seo etsy etiket baslik algoritma', shortcut: 'Alt+2' },
    { id: 'module:roas', group: 'module', groupLabel: 'Modüller', title: 'Etsy Kâr Marjı & ROAS Hesaplayıcı', subtitle: 'Birim kâr, başabaş ROAS ve 30 günlük D3 grafiği', keywords: 'roas kar marj reklam butce finans d3', shortcut: 'Alt+3' },
    { id: 'module:trends', group: 'module', groupLabel: 'Modüller', title: 'Projeye Bağlı Trend İpuçları', subtitle: 'Yükselen niş sinyalleri ve SEO eşitleme', keywords: 'trend ipucu radar nis', shortcut: 'Alt+4' },
    { id: 'tool:new_wizard', group: 'tool', groupLabel: 'Stüdyo Araçları', title: 'Hızlı Proje Başlatıcı (Şablonla Yeni Proje)', subtitle: 'Hazır ürün şablonu ve fiyat/ROAS ile 5 saniyede başla', keywords: 'yeni proje sablon olustur wizard new create', shortcut: 'Alt+N' },
    { id: 'tool:duplicate', group: 'tool', groupLabel: 'Stüdyo Araçları', title: 'Aktif Projeyi Kopyala (Çoğalt)', subtitle: 'Mevcut plan, SEO ve sahnelerle yeni varyant oluştur', keywords: 'kopyala cogalt duplicate clone varyant' },
    { id: 'tool:trend_radar', group: 'tool', groupLabel: 'Stüdyo Araçları', title: 'Trend Radarını Aç', subtitle: 'Canlı Etsy / TikTok / Pinterest trend tarayıcı', keywords: 'trend radar tara canli' },
    { id: 'tool:video_xray', group: 'tool', groupLabel: 'Stüdyo Araçları', title: 'Video Röntgeni (İzleyici Tutma & Ses Analizi)', subtitle: 'Video yükle veya link yapıştır — ilk 3 sn kanca ve düşüş anlarını gör', keywords: 'video rontgen röntgen xray analiz izleyici tutma retention ses hook kanca' },
    { id: 'tool:analytics', group: 'tool', groupLabel: 'Stüdyo Araçları', title: 'Analiz & Kurallar Paneli', subtitle: 'Skill Harness verimlilik ve ROAS korelasyon grafiği', keywords: 'analiz harness kural grafik scatter' },
    { id: 'tool:sandbox', group: 'tool', groupLabel: 'Stüdyo Araçları', title: 'Kural Sandbox Simülatörü', subtitle: 'Uzman kurallarını canlı test et ve düzenle', keywords: 'sandbox kural test simulator' },
    { id: 'tool:director', group: 'tool', groupLabel: 'Stüdyo Araçları', title: 'Yaratıcı Yönetmen Sohbeti', subtitle: 'Projeyi doğal Türkçe talimatlarla anında revize et', keywords: 'yonetmen chat sohbet revize director' },
    { id: 'tool:settings', group: 'tool', groupLabel: 'Stüdyo Araçları', title: 'Ayarlar & Masaüstü AI Köprüsü', subtitle: 'Gemini, OpenAI, Claude API veya API’siz masaüstü köprüsü', keywords: 'ayarlar settings api claude chatgpt gemini kopru cli' },
    { id: 'tool:toggle_inspector', group: 'tool', groupLabel: 'Stüdyo Araçları', title: 'Sağ Paneli Aç / Gizle', subtitle: 'Uzman Ekip ve Yönetmen sağ sütununu daralt/genişlet', keywords: 'panel gizle genislet sag sutun inspector', shortcut: 'Alt+\\' }
  );

  for (const plat of PLATFORM_CATALOG) {
    const ready = Boolean(activeProject?.platformBlueprints?.[plat.id]);
    items.push({
      id: `platform:${plat.id}`,
      group: 'platform',
      groupLabel: 'Platform Çekim İncilleri',
      title: `${plat.name} Prodüksiyon İncili`,
      subtitle: ready ? `Hazır · ${plat.aspectRatios} · ${plat.runtimeLabel}` : `Plan oluştur · ${plat.aspectRatios}`,
      keywords: `platform incil ${plat.id} ${plat.name.toLowerCase()} cekim plan`,
    });
  }

  for (const desk of STUDIO_WORKSPACE_DESKS) {
    items.push({
      id: `desk:${desk.id}`,
      group: 'desk',
      groupLabel: 'Uzman Ekip Masaları',
      title: `${desk.shortTitle} — ${desk.roleBadge}`,
      subtitle: desk.summary,
      keywords: `uzman masa desk ${desk.id} ${desk.shortTitle.toLowerCase()} ${desk.roleBadge.toLowerCase()}`,
    });
  }

  for (const proj of projects) {
    items.push({
      id: `project:${proj.id}`,
      group: 'project',
      groupLabel: 'Projeler',
      title: proj.title,
      subtitle: `${proj.id}${proj.id === activeProject?.id ? ' · Aktif Proje' : ''} · ${Object.keys(proj.platformBlueprints ?? {}).length}/6 platform`,
      keywords: `proje project ${proj.id.toLowerCase()} ${proj.title.toLowerCase()} ${proj.concept.toLowerCase()}`,
    });
  }

  return items;
}

export function filterCommandPaletteItems(items: CommandPaletteItem[], query: string): CommandPaletteItem[] {
  const q = query.trim().toLocaleLowerCase('tr');
  if (!q) return items;
  const tokens = q.split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const haystack = `${item.title} ${item.subtitle} ${item.groupLabel} ${item.keywords}`.toLocaleLowerCase('tr');
    return tokens.every((t) => haystack.includes(t));
  });
}

export async function copyTextReliably(text: string): Promise<boolean> {
  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) return true;
    } catch {
      // Fall through to async Clipboard API
    }
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Clipboard unavailable
  }
  return false;
}

