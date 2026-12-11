import {
  DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
  calculateEtsyProfitRoas,
  type EtsyProfitRoasInputs,
} from './etsyProfitRoas';
import type { StudioProject } from './studioEngine';
import { PROJECT_STARTER_TEMPLATES, type ProjectStarterTemplate } from './studioProductivity';
import { generatePuzzleHooks, type PuzzleHookTypeId } from './hookGenerator';

export type StudioViewMode = 'easy' | 'pro';
export type EasyStepNumber = 1 | 2 | 3;

export const EASY_MODE_STORAGE_KEY = 'parca_studio_view_mode_v1';

export interface EasyProfitSnapshot {
  salePrice: number;
  unitCost: number;
  shippingCost: number;
  etsyFeesPerUnit: number;
  netProfitPerUnit: number;
  estimatedProfit10Sales: number;
  status: 'healthy' | 'tight' | 'loss';
  verdictTitle: string;
  verdictHint: string;
}

export interface EasyStepReadiness {
  step1Done: boolean;
  step2Done: boolean;
  step3Done: boolean;
  completedCount: number;
  recommendedStep: EasyStepNumber;
  hasPhoto: boolean;
  hasTitle: boolean;
  tagCount: number;
  hasHook: boolean;
  readyPlatformsCount: number;
}

export interface EasyQuickProductPreset {
  id: string;
  label: string;
  shortDesc: string;
  hookType: PuzzleHookTypeId;
  template: ProjectStarterTemplate;
}

export const EASY_QUICK_PRODUCT_PRESETS: readonly EasyQuickProductPreset[] = [
  {
    id: 'botanical_wood_500',
    label: 'Ahşap Doğa Puzzle',
    shortDesc: '500 parça · Lazer kesim hediye',
    hookType: 'botanical_wooden',
    template: PROJECT_STARTER_TEMPLATES[0],
  },
  {
    id: 'gradient_color_1000',
    label: 'Renk Geçişli Puzzle',
    shortDesc: '1000 parça · Rahatlatıcı renkler',
    hookType: 'gradient',
    template: PROJECT_STARTER_TEMPLATES[1],
  },
  {
    id: 'custom_portrait_gift',
    label: 'Fotoğraftan Özel Puzzle',
    shortDesc: 'Aile / evcil hayvan hediyesi',
    hookType: 'pet_portrait',
    template: PROJECT_STARTER_TEMPLATES[2],
  },
  {
    id: 'kids_montessori_wood',
    label: 'Çocuk Ahşap Puzzle',
    shortDesc: 'Ekransız güvenli oyun',
    hookType: 'kid_friendly',
    template: PROJECT_STARTER_TEMPLATES[3],
  },
];

export function resolveInitialStudioViewMode(
  search: string = '',
  stored: string | null = null
): StudioViewMode {
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const modeParam = params.get('mode')?.toLowerCase();
  if (modeParam === 'pro' || modeParam === 'uzman') return 'pro';
  if (modeParam === 'easy' || modeParam === 'kolay') return 'easy';
  if (stored === 'pro') return 'pro';
  return 'easy';
}

export function computeEasyProfitSnapshot(inputs: EtsyProfitRoasInputs): EasyProfitSnapshot {
  const salePrice = Math.max(0, Number(inputs.salePricePerUnit) || 0);
  const unitCost = Math.max(0, Number(inputs.cogsPerUnit) || 0);
  const shippingCost = Math.max(0, Number(inputs.shippingCostPerUnit) || 0);

  // Use a clean 1-sale organic unit-economics check (no ad spend distortion for beginners)
  const unitCalc = calculateEtsyProfitRoas({
    ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
    ...inputs,
    unitsSold: 1,
    adSpend: 0,
    salePricePerUnit: salePrice,
    cogsPerUnit: unitCost,
    shippingCostPerUnit: shippingCost,
  });

  const netProfitPerUnit = Math.round(unitCalc.profitPerUnit * 100) / 100;
  const etsyFeesPerUnit = Math.round(unitCalc.etsyFeesPerUnit * 100) / 100;
  const estimatedProfit10Sales = Math.round(netProfitPerUnit * 10 * 100) / 100;

  let status: EasyProfitSnapshot['status'] = 'healthy';
  let verdictTitle = 'Harika kazanç!';
  let verdictHint = 'Etsy kesintileri ve kargo çıktıktan sonra elinde güvenli bir kâr kalıyor.';

  if (netProfitPerUnit <= 0) {
    status = 'loss';
    verdictTitle = 'Bu fiyatla zarar edersin';
    verdictHint = 'Satış fiyatını biraz yükselt veya kargo/ürün maliyetini düşür.';
  } else if (netProfitPerUnit < 8 || (salePrice > 0 && netProfitPerUnit / salePrice < 0.22)) {
    status = 'tight';
    verdictTitle = 'Kâr biraz dar';
    verdictHint = 'Reklam açarsan başabaş kalabilirsin; satış fiyatına +$5–$8 eklemen rahatlatır.';
  }

  return {
    salePrice,
    unitCost,
    shippingCost,
    etsyFeesPerUnit,
    netProfitPerUnit,
    estimatedProfit10Sales,
    status,
    verdictTitle,
    verdictHint,
  };
}

export function computeEasyStepReadiness(
  project: StudioProject | null,
  profit: EasyProfitSnapshot
): EasyStepReadiness {
  if (!project) {
    return {
      step1Done: false,
      step2Done: false,
      step3Done: false,
      completedCount: 0,
      recommendedStep: 1,
      hasPhoto: false,
      hasTitle: false,
      tagCount: 0,
      hasHook: false,
      readyPlatformsCount: 0,
    };
  }
  const hasPhoto = Boolean(project.productPhoto?.url);
  const titleLen = project.title.trim().length;
  const hasTitle = titleLen >= 10 && titleLen <= 140;
  const tagCount = project.etsySeo?.tags.length ?? 0;
  const hasHook = project.hook.trim().length >= 10;
  const readyPlatformsCount = Object.keys(project.platformBlueprints ?? {}).length;

  const step1Done = hasTitle;
  const step2Done = tagCount >= 10 && hasHook && profit.netProfitPerUnit > 0;
  const step3Done = step1Done && step2Done;

  const completedCount = (step1Done ? 1 : 0) + (step2Done ? 1 : 0) + (step3Done ? 1 : 0);
  const recommendedStep: EasyStepNumber = !step1Done ? 1 : !step2Done ? 2 : 3;

  return {
    step1Done,
    step2Done,
    step3Done,
    completedCount,
    recommendedStep,
    hasPhoto,
    hasTitle,
    tagCount,
    hasHook,
    readyPlatformsCount,
  };
}

export function inferHookTypeFromProject(project: StudioProject | null): PuzzleHookTypeId {
  const text = `${project?.title ?? ''} ${project?.concept ?? ''}`.toLocaleLowerCase('tr');
  if (text.includes('gradient') || text.includes('gradyan') || text.includes('renk')) return 'gradient';
  if (text.includes('child') || text.includes('kid') || text.includes('montessori') || text.includes('çocuk')) return 'kid_friendly';
  if (text.includes('custom') || text.includes('portrait') || text.includes('kişiye özel') || text.includes('portre') || text.includes('pet') || text.includes('evcil')) return 'pet_portrait';
  if (text.includes('landscape') || text.includes('manzara') || text.includes('mountain')) return 'landscape';
  return 'botanical_wooden';
}

export function getEasyHookSuggestions(project: StudioProject | null, variationIndex = 0) {
  const puzzleType = inferHookTypeFromProject(project);
  return generatePuzzleHooks({
    puzzleType,
    language: 'tr',
    productTitle: project?.title ?? '',
    variationIndex,
  }).hooks;
}
