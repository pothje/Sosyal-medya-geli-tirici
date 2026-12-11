import {
  STUDIO_WORKSPACE_DESKS,
  type WorkspaceDeskId,
  getDeskImpastoBackdropConfig,
} from './studioSubAgentDesks';
import type {
  SubAgentRuntimeState,
  SubAgentStatusRow,
} from './subAgentStatusBoard';

export interface SubAgentCompetencyCardSpec {
  deskId: WorkspaceDeskId;
  cardTitle: string;
  disciplineLabel: string;
  /** Concise mission statement summarizing what this specialist subagent owns */
  missionSummary: string;
  /** Concise headline naming the expected deliverable format */
  outputFormatTitle: string;
  /** Ordered concrete artifacts expected in the agent's output (rendered unboxed with typographic separators) */
  outputFields: string[];
  /** Scope and delivery structure summary */
  deliveryScope: string;
  /** Organic brush-stroke mask class for the card's impasto texture layer */
  brushMaskClass: string;
  /** Accent pigment matching the subagent's vertical tab */
  pigmentHex: string;
  /** Oil-paint canvas slice matching the subagent's desk */
  cropClass: string;
  /** Divider variant for the hand-brushed seam */
  dividerVariant: 0 | 1 | 2;
}

export interface UzmanInsightGridCard {
  deskId: WorkspaceDeskId;
  orderLabel: string;
  title: string;
  shortTitle: string;
  roleBadge: string;
  disciplineLabel: string;
  deliveryScope: string;
  outputFormatTitle: string;
  insightExcerpt: string;
  state: SubAgentRuntimeState;
  stateLabel: string;
  progressPercent: number;
  isSelected: boolean;
  pigmentHex: string;
  pigmentTextClass: string;
  cropClass: string;
  sweepClass: 'impasto-organic-sweep';
}

export interface UzmanGridLayoutSpec {
  gridClass: string;
  cardMinHeightClass: string;
  cardPaddingClass: string;
  sweepOverlayClass: string;
  sweepAccentBarClass: string;
  isCompactFocus: boolean;
}

interface CompetencyCopy {
  disciplineLabel: string;
  missionSummary: string;
  outputFormatTitle: string;
  outputFields: string[];
  deliveryScope: string;
}

const COMPETENCY_COPY: Record<WorkspaceDeskId, CompetencyCopy> = {
  senarist: {
    disciplineLabel: 'Anlatı & Kanca Mimarı',
    missionSummary:
      'İlk 3 saniyede izleyiciyi durduran ana kancayı, duygu konseptini ve 30 saniyelik sahne akışının hikâye omurgasını kurgular.',
    outputFormatTitle: '30 sn Senaryo & Kanca Paketi',
    outputFields: [
      'Ana Kanca (İlk 3 sn)',
      'Anlatım Konsepti',
      'Zaman Kodlu Sahne Akışı',
    ],
    deliveryScope: 'Proje Geneli · Metin & Sahne Planı',
  },
  sanat_set: {
    disciplineLabel: 'Görsel Dünya & Doku Tasarımcısı',
    missionSummary:
      'Ürünün malzeme fiziğini, zemin dokusunu, prop hiyerarşisini ve fotoğraf kaynaklı stil referanslarını storyboard karelerine sabitler.',
    outputFormatTitle: 'Storyboard Stil & Set Paketi',
    outputFields: [
      'Görsel Keyframe Çerçevesi',
      'Malzeme & Zemin Kilitleri',
      'Renk Sürekliliği & Set Direktifi',
    ],
    deliveryScope: 'Sahne Bazlı · 5 Teknik Kilit + Prompt',
  },
  kurgu_hareket: {
    disciplineLabel: 'Ritim, Kesme & Hareket Kurgucusu',
    missionSummary:
      'Sahne içi mikro-beat temposunu, ahşap/katı cisim hareket kurallarını ve kareler arası kesintisiz geçiş ritmini planlar.',
    outputFormatTitle: 'Mikro-Beat Kurgu & Fizik Planı',
    outputFields: [
      'Saniye Bazlı Beat Akışı',
      'Katı Cisim Hareket Kuralı',
      'Match-Cut Geçiş Direktifi',
    ],
    deliveryScope: 'Sahne Bazlı · 5 Teknik Kilit + Prompt',
  },
  goruntu_kamera: {
    disciplineLabel: 'Sinema Optiği & Kamera Yönetmeni',
    missionSummary:
      'Sahnenin odak uzaklığını, diyafram derinliğini, fiziksel kamera rig hareketini ve izleyici bakış yönünü optik olarak netleştirir.',
    outputFormatTitle: 'Kamera, Lens & Rig Reçetesi',
    outputFields: [
      'Lens & Diyafram (mm / T-Stop)',
      'Açı & Motorize Rig Vektörü',
      'Odak Kaydırma & Optik Kilitler',
    ],
    deliveryScope: 'Sahne Bazlı · 5 Teknik Kilit + Prompt',
  },
  isik_renk: {
    disciplineLabel: 'Gaffer & Renk Derecelendirme Şefi',
    missionSummary:
      'Kelvin renk sıcaklığını, yanal doku ışığını, parlama önleyici negatif dolguyu ve filmik renk kontrastını dengeler.',
    outputFormatTitle: 'Işık Kurulumu & LUT Rehberi',
    outputFields: [
      'Kelvin & Ana Işık Yönü',
      'Kontrast & Yansıma Kontrolü',
      'Filmik Renk Grade Direktifi',
    ],
    deliveryScope: 'Sahne Bazlı · 5 Teknik Kilit + Prompt',
  },
  ses_foley: {
    disciplineLabel: 'ASMR & Yakın Foley Tasarımcısı',
    missionSummary:
      'Ürüne temas anlarındaki yakın mikrofon foley dokularını, oda tınısını ve kesme öncesi sessizlik vurgularını tasarlar.',
    outputFormatTitle: 'ASMR Foley & Miks Katmanı',
    outputFields: [
      'Temas Foley Zamanlaması',
      'Mikrofon Mesafesi & Oda Tınısı',
      'Miks & Sessizlik Direktifi',
    ],
    deliveryScope: 'Sahne Bazlı · 5 Teknik Kilit + Prompt',
  },
  master_prompt: {
    disciplineLabel: 'Final Prodüksiyon Sentez Uzmanı',
    missionSummary:
      'Önceki beş branşın teknik kilitlerini tek tutarlı çekim paketinde birleştirerek seçili video motoruna hazır promptlara dönüştürür.',
    outputFormatTitle: '4’lü Final Üretim Paketi',
    outputFields: [
      'İlk Kare (T2I)',
      'Hareket (I2V)',
      'Ses & Foley',
      'Negatif Kilit Promptu',
    ],
    deliveryScope: 'Sahne Bazlı · 4 Kopyalanabilir Prompt',
  },
  etsy_seo: {
    disciplineLabel: 'Etsy Arama & Vitrin Stratejisti',
    missionSummary:
      'Ürünün hediye ve zanaat değerini yüksek satın alma niyetli Etsy arama terimlerine ve dönüşüm odaklı listeleme yapısına çevirir.',
    outputFormatTitle: 'Etsy Vitrin & Etiket Paketi',
    outputFields: [
      '140 Karakter Başlık',
      '13 Alıcı Etiketi (≤20 kr)',
      'Dönüşüm & Arama Açısı',
    ],
    deliveryScope: 'Proje Geneli · Başlık & 13 Etiket',
  },
};

export function getSubAgentCompetencyCard(
  deskId: WorkspaceDeskId
): SubAgentCompetencyCardSpec {
  const copy = COMPETENCY_COPY[deskId] ?? COMPETENCY_COPY.senarist;
  const backdrop = getDeskImpastoBackdropConfig(deskId);
  return {
    deskId,
    cardTitle: 'Yetkinlik Kartı',
    disciplineLabel: copy.disciplineLabel,
    missionSummary: copy.missionSummary,
    outputFormatTitle: copy.outputFormatTitle,
    outputFields: copy.outputFields,
    deliveryScope: copy.deliveryScope,
    brushMaskClass: `impasto-competency-brush-${backdrop.maskVariant}`,
    pigmentHex: backdrop.pigmentHex,
    cropClass: backdrop.cropClass,
    dividerVariant: backdrop.dividerVariant,
  };
}

export function getAllSubAgentCompetencyCards(): SubAgentCompetencyCardSpec[] {
  return STUDIO_WORKSPACE_DESKS.map((desk) => getSubAgentCompetencyCard(desk.id));
}

function resolveStateLabel(state: SubAgentRuntimeState): string {
  switch (state) {
    case 'ready':
      return 'Hazır';
    case 'running':
      return 'İşleniyor';
    case 'queued':
      return 'Sırada';
    case 'error':
      return 'Hata';
    default:
      return 'Bekliyor';
  }
}

/**
 * Builds the structured specialist insight card grid model for StudioHubView's
 * right-hand 'Uzman Ekip' panel, merging live SubAgentStatusRow excerpts with
 * competency metadata and the `impasto-organic-sweep` organic edge modulation token.
 */
export function buildUzmanInsightGridCards(
  statusRows: SubAgentStatusRow[],
  selectedDeskId: WorkspaceDeskId
): UzmanInsightGridCard[] {
  const rowMap = new Map(statusRows.map((row) => [row.deskId, row]));

  return STUDIO_WORKSPACE_DESKS.map((desk) => {
    const row = rowMap.get(desk.id);
    const competency = getSubAgentCompetencyCard(desk.id);
    const backdrop = getDeskImpastoBackdropConfig(desk.id);
    const state: SubAgentRuntimeState = row?.state ?? 'idle';
    const rawExcerpt = row?.outputExcerpt?.trim() ?? '';
    const lowerExcerpt = rawExcerpt.toLowerCase();
    const hasMeaningfulExcerpt =
      rawExcerpt.length > 0 &&
      !lowerExcerpt.includes('henüz çalışmadı') &&
      !lowerExcerpt.includes('bekleniyor') &&
      !lowerExcerpt.includes('önce sahne akışı') &&
      !lowerExcerpt.includes('henüz etsy');

    return {
      deskId: desk.id,
      orderLabel: String(desk.order).padStart(2, '0'),
      title: desk.title,
      shortTitle: desk.shortTitle,
      roleBadge: desk.roleBadge,
      disciplineLabel: competency.disciplineLabel,
      deliveryScope: competency.deliveryScope,
      outputFormatTitle: competency.outputFormatTitle,
      insightExcerpt: hasMeaningfulExcerpt ? rawExcerpt : competency.missionSummary,
      state,
      stateLabel: resolveStateLabel(state),
      progressPercent: row?.progressPercent ?? 0,
      isSelected: desk.id === selectedDeskId,
      pigmentHex: backdrop.pigmentHex,
      pigmentTextClass: desk.pigmentTextClass,
      cropClass: backdrop.cropClass,
      sweepClass: 'impasto-organic-sweep',
    };
  });
}

/**
 * Resolves minimalist, high-readability card-grid layout tokens for the right-panel
 * 'Uzman Ekip' workspace using `impasto-organic-sweep` organic edge modulation
 * and reduced padding to eliminate redundant whitespace while maximizing text clarity.
 */
export function resolveUzmanGridLayoutSpec(options: {
  isDocked: boolean;
  focusMode: boolean;
}): UzmanGridLayoutSpec {
  const { isDocked, focusMode } = options;
  return {
    gridClass: isDocked
      ? 'grid grid-cols-1 sm:grid-cols-2 gap-1.5'
      : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2',
    cardMinHeightClass: isDocked ? 'min-h-[96px]' : 'min-h-[108px]',
    cardPaddingClass: isDocked ? 'px-2.5 py-2' : 'px-3 py-2.5',
    sweepOverlayClass:
      'impasto-organic-sweep impasto-css-canvas-grain impasto-blend-screen',
    sweepAccentBarClass: 'impasto-organic-sweep',
    isCompactFocus: focusMode,
  };
}
