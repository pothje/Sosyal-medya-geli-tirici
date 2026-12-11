import type { StudioProject } from './studioEngine';
import type { StudioSubAgentId } from './studioSubAgents';

export type WorkspaceDeskId = 'senarist' | StudioSubAgentId | 'etsy_seo';

export interface SubAgentDeskConfig {
  id: WorkspaceDeskId;
  order: number;
  title: string;
  shortTitle: string;
  roleBadge: string;
  summary: string;
  promptLabel: string;
  promptPlaceholder: string;
  actionLabel: string;
  rerunLabel: string;
  quickChips: string[];
  /** Vibrant atelier pigment classes for active brush-stroke marker and role badge */
  pigmentBgClass: string;
  pigmentTextClass: string;
  /** Hex tint for the translucent impasto pigment glaze behind each vertical tab */
  impastoPigmentHex: string;
  /** Selects one of 4 organic CSS mask-image brush-stroke silhouettes for tab backgrounds */
  impastoMaskVariant: 0 | 1 | 2 | 3;
  /** Distinct object-position crop so each tab reveals a unique slice of the oil-paint canvas */
  impastoCropClass: string;
  /** True when the desk operates on an individual storyboard scene sub-agent */
  requiresScene: boolean;
}

export const STUDIO_WORKSPACE_DESKS: SubAgentDeskConfig[] = [
  {
    id: 'senarist',
    order: 1,
    title: 'Senarist',
    shortTitle: 'Senarist',
    roleBadge: '01 · Senaryo & Kanca',
    summary: 'İlk 3 saniye kancası, hikaye akışı ve sahne anlatım omurgasını yazar.',
    promptLabel: 'Senarist Aksiyon Direktifi',
    promptPlaceholder: 'Örn. İlk 2 sn merak uyandıran kanca yaz ve 5 sahnelik duygu akışı kur...',
    actionLabel: 'Senaryoyu Yaz',
    rerunLabel: 'Senaryoyu Güncelle',
    quickChips: [
      'İlk 3 sn kancayı keskinleştir',
      'Hediye duygusunu öne çıkar',
      '5 sahnelik akışı sıkılaştır',
    ],
    pigmentBgClass: 'bg-[#D98A46]',
    pigmentTextClass: 'text-[#D98A46]',
    impastoPigmentHex: '#D98A46',
    impastoMaskVariant: 0,
    impastoCropClass: 'object-[12%_18%]',
    requiresScene: false,
  },
  {
    id: 'sanat_set',
    order: 2,
    title: 'Görsel Tasarımcı',
    shortTitle: 'Görsel Tasarımcı',
    roleBadge: '02 · Sanat & Set',
    summary: 'Malzeme fiziği, zemin dokusu, prop katmanları ve renk sürekliliği.',
    promptLabel: 'Set & Doku Direktifi',
    promptPlaceholder: 'Örn. Mat koyu ceviz masa, keten manşet, 5mm lazer ahşap kenar vurgusu...',
    actionLabel: 'Seti Tasarla',
    rerunLabel: 'Tasarımı Yenile',
    quickChips: [
      'Mat ceviz & doğal keten zemin',
      '5mm lazer kesim kenar detayı',
      'Minimalist ön plan derinliği',
    ],
    pigmentBgClass: 'bg-[#73B87E]',
    pigmentTextClass: 'text-[#73B87E]',
    impastoPigmentHex: '#73B87E',
    impastoMaskVariant: 1,
    impastoCropClass: 'object-[78%_24%]',
    requiresScene: true,
  },
  {
    id: 'kurgu_hareket',
    order: 3,
    title: 'Kurgucu',
    shortTitle: 'Kurgucu',
    roleBadge: '03 · Kurgu & Ritim',
    summary: 'Mikro-beat kesme temposu, katı cisim hareketi ve sahne geçiş ritmi.',
    promptLabel: 'Kurgu & Tempo Direktifi',
    promptPlaceholder: 'Örn. 1.5 sn yavaş açılış, 2.5 sn net oturma anı ve match-cut geçiş...',
    actionLabel: 'Kurguyu Kur',
    rerunLabel: 'Kurguyu Yenile',
    quickChips: [
      'Sakin ASMR temposuna çek',
      'Son kareye match-cut ekle',
      'Tek eksen stabil hareket',
    ],
    pigmentBgClass: 'bg-[#C97450]',
    pigmentTextClass: 'text-[#C97450]',
    impastoPigmentHex: '#C97450',
    impastoMaskVariant: 2,
    impastoCropClass: 'object-[36%_48%]',
    requiresScene: true,
  },
  {
    id: 'goruntu_kamera',
    order: 4,
    title: 'Görüntü Yönetmeni',
    shortTitle: 'Yönetmen',
    roleBadge: '04 · Kamera & Optik',
    summary: 'Sinema lensi, diyafram, odak kaydırma ve fiziksel rig hareketi.',
    promptLabel: 'Kamera & Lens Direktifi',
    promptPlaceholder: 'Örn. 85mm makro T2.8, üstten 35° açı, yavaş motorize slider push-in...',
    actionLabel: 'Optik Planı Kur',
    rerunLabel: 'Kamerayı Yenile',
    quickChips: [
      '85mm Makro T2.8 yavaş slider',
      'Üstten 90° dikey flatlay',
      'Kenardan baskıya rack-focus',
    ],
    pigmentBgClass: 'bg-[#8FA977]',
    pigmentTextClass: 'text-[#8FA977]',
    impastoPigmentHex: '#8FA977',
    impastoMaskVariant: 3,
    impastoCropClass: 'object-[84%_56%]',
    requiresScene: true,
  },
  {
    id: 'isik_renk',
    order: 5,
    title: 'Işık & Renk Şefi',
    shortTitle: 'Işık & Renk',
    roleBadge: '05 · Gaffer & LUT',
    summary: 'Kelvin dengesi, raking yan ışık, yansıma kontrolü ve filmik grade.',
    promptLabel: 'Işık & Renk Direktifi',
    promptPlaceholder: 'Örn. 3600K gün batımı yan ışığı, mat yüzeyde sıfır parlama, Kodak 2383...',
    actionLabel: 'Işığı Kur',
    rerunLabel: 'Işığı Yenile',
    quickChips: [
      '3600K sıcak yan pencere ışığı',
      '4:1 kontrast & negative fill',
      'Kodak 2383 sıcak filmik ton',
    ],
    pigmentBgClass: 'bg-[#DFB56E]',
    pigmentTextClass: 'text-[#DFB56E]',
    impastoPigmentHex: '#DFB56E',
    impastoMaskVariant: 0,
    impastoCropClass: 'object-[20%_74%]',
    requiresScene: true,
  },
  {
    id: 'ses_foley',
    order: 6,
    title: 'Ses & Foley',
    shortTitle: 'Ses & Foley',
    roleBadge: '06 · ASMR & Miks',
    summary: 'Yakın mikrofon temas foleyleri, oda tınısı ve sessizlik draması.',
    promptLabel: 'Ses & ASMR Direktifi',
    promptPlaceholder: 'Örn. Kuru huş ahşap oturma tık sesi, müziksiz yakın binaural ASMR...',
    actionLabel: 'Sesi Üret',
    rerunLabel: 'Sesi Yenile',
    quickChips: [
      'Net ahşap tık temas foleyi',
      'Müziksiz ham ASMR doku',
      'Kesme öncesi 0.3 sn sessizlik',
    ],
    pigmentBgClass: 'bg-[#C88261]',
    pigmentTextClass: 'text-[#C88261]',
    impastoPigmentHex: '#C88261',
    impastoMaskVariant: 1,
    impastoCropClass: 'object-[64%_82%]',
    requiresScene: true,
  },
  {
    id: 'master_prompt',
    order: 7,
    title: 'Master Prompt',
    shortTitle: 'Master Prompt',
    roleBadge: '07 · Final Sentez',
    summary: 'Tüm branş kilitlerini üretime hazır İlk Kare, I2V ve Ses promptuna çevirir.',
    promptLabel: 'Final Sentez Direktifi',
    promptPlaceholder: 'Örn. Wan 2.1 için düşük motion sapması, sert ahşap geometrisini koru...',
    actionLabel: 'Master Sentezle',
    rerunLabel: 'Paketi Yenile',
    quickChips: [
      'Wan 2.1 stabil katı fizik',
      'Higgsfield sinema yoğunluğu',
      'Sıfır parlama negatif kilidi',
    ],
    pigmentBgClass: 'bg-[#F5F1E8]',
    pigmentTextClass: 'text-[#F5F1E8]',
    impastoPigmentHex: '#F5F1E8',
    impastoMaskVariant: 2,
    impastoCropClass: 'object-[46%_14%]',
    requiresScene: true,
  },
  {
    id: 'etsy_seo',
    order: 8,
    title: 'SEO & Vitrin',
    shortTitle: 'Etsy SEO',
    roleBadge: '08 · Arama & Etiket',
    summary: '140 karakter Etsy başlığı, 13 satın alma niyetli etiket ve dönüşüm açısı.',
    promptLabel: 'SEO Odak & Hedef Kitle',
    promptPlaceholder: 'Örn. Yılbaşı hediyesi arayanlar, el yapımı ahşap puzzle koleksiyonerleri...',
    actionLabel: 'SEO Üret',
    rerunLabel: 'SEO Yenile',
    quickChips: [
      'Yılbaşı & özel gün hediyesi',
      'El yapımı ahşap zanaat odağı',
      'Koleksiyonluk yetişkin puzzle',
    ],
    pigmentBgClass: 'bg-[#5C9B79]',
    pigmentTextClass: 'text-[#5C9B79]',
    impastoPigmentHex: '#5C9B79',
    impastoMaskVariant: 3,
    impastoCropClass: 'object-[88%_86%]',
    requiresScene: false,
  },
];

export interface DeskImpastoBackdropConfig {
  maskVariant: 0 | 1 | 2 | 3;
  maskClass: string;
  brushSilhouetteClass: string;
  cropClass: string;
  pigmentHex: string;
  dividerVariant: 0 | 1 | 2;
}

export function getWorkspaceDeskMeta(id: WorkspaceDeskId): SubAgentDeskConfig {
  return (
    STUDIO_WORKSPACE_DESKS.find((desk) => desk.id === id) ?? STUDIO_WORKSPACE_DESKS[0]
  );
}

export function getDeskImpastoBackdropConfig(
  id: WorkspaceDeskId
): DeskImpastoBackdropConfig {
  const meta = getWorkspaceDeskMeta(id);
  const dividerVariant = ((meta.order - 1) % 3) as 0 | 1 | 2;
  return {
    maskVariant: meta.impastoMaskVariant,
    maskClass: `impasto-tab-bg-mask-${meta.impastoMaskVariant}`,
    brushSilhouetteClass: `impasto-vtab-silhouette-${meta.impastoMaskVariant}`,
    cropClass: meta.impastoCropClass,
    pigmentHex: meta.impastoPigmentHex,
    dividerVariant,
  };
}

export function isSceneSubAgentDesk(id: WorkspaceDeskId): id is StudioSubAgentId {
  return id !== 'senarist' && id !== 'etsy_seo';
}

/**
 * Merges an optional user focus note with a quick chip without duplicating text.
 */
export function appendDeskQuickChip(currentInput: string, chip: string): string {
  const cleanChip = chip.trim();
  if (!cleanChip) return currentInput;
  const cleanCurrent = currentInput.trim();
  if (!cleanCurrent) return cleanChip;
  if (cleanCurrent.toLowerCase().includes(cleanChip.toLowerCase())) {
    return cleanCurrent;
  }
  const separator = cleanCurrent.endsWith('.') || cleanCurrent.endsWith(',') ? ' ' : ' · ';
  return `${cleanCurrent}${separator}${cleanChip}`;
}

/**
 * Builds a concise, action-oriented prompt for the Senarist sub-agent to rewrite
 * the project hook, narrative concept, and 30-second scene beats via the studio engine.
 */
export function buildSenaristActionMessage(
  project: Pick<StudioProject, 'title' | 'hook' | 'scenes'>,
  userDirective: string
): string {
  const cleanDirective = userDirective.trim();
  const focus =
    cleanDirective ||
    'İlk 3 saniyede merak uyandıran keskin bir ana kanca ve 30 saniyelik akıcı sahne anlatımı oluştur.';
  return `[Senarist Sub-Agent] "${project.title}" projesi için ana kancayı (hook), konsept anlatımını ve ${Math.max(
    project.scenes.length,
    5
  )} sahnelik 30 sn senaryo akışını şu aksiyon direktifine göre güncelle: ${focus}`;
}
