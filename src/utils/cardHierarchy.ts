/**
 * 3-Tier Visual Hierarchy, Card Categorization & Weighted Auto-Sort System.
 *
 * Ensures every screen communicates unmistakable visual priority at a single glance
 * AND automatically rearranges all studio cards whenever the user adjusts
 * importance overrides, tier weights, or category weights:
 *   1. `primary`   (Ana Konu)         -> Largest scale, highest contrast, focal anchor
 *   2. `secondary` (Yan Konular)      -> Medium scale, balanced companion modules
 *   3. `utility`   (Yardımcı Araçlar) -> Compact scale, recessed matte surface, quiet helper tools
 */

import type { StudioProject, TrendItem } from './studioEngine';
import { deriveTrendVolumeGrowthPercent } from './etsyProfitRoas';
import type { StudioCardPadding, StudioCardVariant } from './studioSurfaceStyles';

export type CardHierarchyTier = 'primary' | 'secondary' | 'utility';

export type StudioCardCategory =
  | 'strategy'
  | 'production'
  | 'post'
  | 'growth'
  | 'utility';

export type CardSortPresetId =
  | 'balanced'
  | 'production_first'
  | 'growth_first'
  | 'utility_first'
  | 'custom';

export interface CardTierSpec {
  tier: CardHierarchyTier;
  rank: 1 | 2 | 3;
  categoryLabel: string;
  singularLabel: string;
  cardVariant: StudioCardVariant;
  cardPadding: StudioCardPadding;
  impastoEnabled: boolean;
  surfaceClass: string;
  kickerClass: string;
  sectionTitleClass: string;
  sectionSpacingClass: string;
}

export const CARD_TIER_SPECS: Record<CardHierarchyTier, CardTierSpec> = {
  primary: {
    tier: 'primary',
    rank: 1,
    categoryLabel: 'Ana Konu',
    singularLabel: 'Ana Konu',
    cardVariant: 'hero',
    cardPadding: 'lg',
    impastoEnabled: true,
    surfaceClass: 'bg-[#1B1611] border-[#F2E8D5]/[0.12]',
    kickerClass: 'text-[11px] font-medium text-[var(--color-accent)]',
    sectionTitleClass: 'text-sm font-semibold text-[#F5F1E8] tracking-tight',
    sectionSpacingClass: 'space-y-3.5',
  },
  secondary: {
    tier: 'secondary',
    rank: 2,
    categoryLabel: 'Yan Konular',
    singularLabel: 'Yan Konu',
    cardVariant: 'module',
    cardPadding: 'md',
    impastoEnabled: true,
    surfaceClass: 'bg-[#17120E] border-[#F2E8D5]/[0.09]',
    kickerClass: 'text-[11px] font-medium text-[var(--color-ink-muted)]',
    sectionTitleClass: 'text-sm font-medium text-[#EFE7D8] tracking-tight',
    sectionSpacingClass: 'space-y-3.5',
  },
  utility: {
    tier: 'utility',
    rank: 3,
    categoryLabel: 'Yardımcı Araçlar',
    singularLabel: 'Yardımcı Araç',
    cardVariant: 'inset',
    cardPadding: 'sm',
    impastoEnabled: false,
    surfaceClass: 'bg-[#130F0C] border-[#F2E8D5]/[0.07]',
    kickerClass: 'text-[11px] font-medium text-[var(--color-ink-muted)]',
    sectionTitleClass: 'text-[13px] font-medium text-[var(--color-ink-secondary)]',
    sectionSpacingClass: 'space-y-3',
  },
};

export const CARD_CATEGORY_META: Record<
  StudioCardCategory,
  { id: StudioCardCategory; label: string; shortLabel: string; description: string }
> = {
  strategy: {
    id: 'strategy',
    label: 'Tasarım & Kimlik',
    shortLabel: 'Tasarım',
    description: 'Proje kimliği, platform çekim planları ve kanca kartları',
  },
  production: {
    id: 'production',
    label: 'Prodüksiyon & Medya',
    shortLabel: 'Prodüksiyon',
    description: 'FLUX 3 Klein, MiniMax H3 üretim masası ve medya kütüphanesi',
  },
  post: {
    id: 'post',
    label: 'Post-Prodüksiyon & Kurgu',
    shortLabel: 'Kurgu',
    description: 'Sahne bütünlüğü, video röntgeni ve kurgu akışı',
  },
  growth: {
    id: 'growth',
    label: 'Yayın, SEO & Kâr',
    shortLabel: 'Yayın & Kâr',
    description: 'Vitrin SEO, pazar trendleri, ROAS ve kural analizi',
  },
  utility: {
    id: 'utility',
    label: 'Yardımcı Araçlar',
    shortLabel: 'Araçlar',
    description: 'Hazırlık listesi, Colab köprüsü, filtreleme ve dışa aktarım',
  },
};

export const CARD_CATEGORIES_ORDER: readonly StudioCardCategory[] = [
  'strategy',
  'production',
  'post',
  'growth',
  'utility',
];

export const CARD_TIERS_ORDER: readonly CardHierarchyTier[] = [
  'primary',
  'secondary',
  'utility',
];

export interface CardSortPreferences {
  presetId: CardSortPresetId;
  tierWeights: Record<CardHierarchyTier, number>;
  categoryWeights: Record<StudioCardCategory, number>;
  importanceOverrides: Record<string, number>;
}

export const CARD_SORT_PRESETS: Record<
  Exclude<CardSortPresetId, 'custom'>,
  {
    id: Exclude<CardSortPresetId, 'custom'>;
    label: string;
    description: string;
    tierWeights: Record<CardHierarchyTier, number>;
    categoryWeights: Record<StudioCardCategory, number>;
  }
> = {
  balanced: {
    id: 'balanced',
    label: 'Dengeli (Varsayılan)',
    description: 'Ana Konu üstte, Yan Konular ortada, Yardımcı Araçlar altta',
    tierWeights: { primary: 95, secondary: 60, utility: 20 },
    categoryWeights: { strategy: 85, production: 80, post: 72, growth: 68, utility: 25 },
  },
  production_first: {
    id: 'production_first',
    label: 'Prodüksiyon Odaklı',
    description: 'Colab Video Studio, sahne üretimi ve kurguyu en öne taşır',
    tierWeights: { primary: 92, secondary: 64, utility: 24 },
    categoryWeights: { strategy: 55, production: 100, post: 90, growth: 50, utility: 30 },
  },
  growth_first: {
    id: 'growth_first',
    label: 'Yayın & Kâr Odaklı',
    description: 'SEO, pazar trendleri ve ROAS kartlarını önceliklendirir',
    tierWeights: { primary: 92, secondary: 64, utility: 24 },
    categoryWeights: { strategy: 52, production: 60, post: 58, growth: 100, utility: 28 },
  },
  utility_first: {
    id: 'utility_first',
    label: 'Araçlar Üstte',
    description: 'Hazırlık listesi, Colab köprüsü ve hızlı dışa aktarım araçlarını en üste alır',
    tierWeights: { primary: 65, secondary: 45, utility: 100 },
    categoryWeights: { strategy: 60, production: 60, post: 55, growth: 55, utility: 100 },
  },
};

export const DEFAULT_CARD_SORT_PREFERENCES: CardSortPreferences = {
  presetId: 'balanced',
  tierWeights: { ...CARD_SORT_PRESETS.balanced.tierWeights },
  categoryWeights: { ...CARD_SORT_PRESETS.balanced.categoryWeights },
  importanceOverrides: {},
};

const STORAGE_KEY = 'parca_studio_card_sort_v1';

export function clampCardWeight(value: unknown, fallback = 50): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export function resolveCardTierSpec(tier: CardHierarchyTier): CardTierSpec {
  return CARD_TIER_SPECS[tier];
}

export function sortByHierarchyTier<T extends { tier: CardHierarchyTier }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => CARD_TIER_SPECS[a.tier].rank - CARD_TIER_SPECS[b.tier].rank);
}

export interface SortableStudioCard {
  id: string;
  tier: CardHierarchyTier;
  category: StudioCardCategory;
  baseImportance?: number;
  orderIndex?: number;
}

export type WeightedStudioCard<T extends SortableStudioCard> = T & {
  computedWeight: number;
  userImportance: number;
  effectiveTier: CardHierarchyTier;
};

/**
 * Computes a deterministic priority score combining:
 *   - User-defined tier weight (`Ana Konu` / `Yan Konular` / `Yardımcı Araçlar`)
 *   - User-defined category weight (`Tasarım`, `Prodüksiyon`, `Kurgu`, `Yayın & Kâr`, `Araçlar`)
 *   - User-defined per-card importance override (or card base importance)
 */
export function computeWeightedCardScore(
  card: SortableStudioCard,
  prefs: CardSortPreferences = DEFAULT_CARD_SORT_PREFERENCES
): { computedWeight: number; userImportance: number } {
  const tierWeight = clampCardWeight(
    prefs.tierWeights[card.tier],
    DEFAULT_CARD_SORT_PREFERENCES.tierWeights[card.tier]
  );
  const categoryWeight = clampCardWeight(
    prefs.categoryWeights[card.category],
    DEFAULT_CARD_SORT_PREFERENCES.categoryWeights[card.category]
  );
  const override = prefs.importanceOverrides[card.id];
  const userImportance = clampCardWeight(
    override !== undefined ? override : (card.baseImportance ?? 50),
    50
  );

  // Weighted composite (0..500 scale) so tier, category, and per-card overrides interact predictably
  const computedWeight = Math.round(
    tierWeight * 2.0 + categoryWeight * 1.4 + userImportance * 1.6
  );
  return { computedWeight, userImportance };
}

/**
 * Automatically rearranges any list of studio cards by user-defined importance,
 * tier weight, and category weight (descending), with stable tie-breaking.
 */
export function sortStudioCardsByWeight<T extends SortableStudioCard>(
  items: readonly T[],
  prefs: CardSortPreferences = DEFAULT_CARD_SORT_PREFERENCES
): Array<WeightedStudioCard<T>> {
  const decorated = items.map((item, idx) => {
    const { computedWeight, userImportance } = computeWeightedCardScore(item, prefs);
    return {
      item,
      idx,
      computedWeight,
      userImportance,
    };
  });

  decorated.sort((a, b) => {
    if (b.computedWeight !== a.computedWeight) {
      return b.computedWeight - a.computedWeight;
    }
    const orderA = a.item.orderIndex ?? a.idx;
    const orderB = b.item.orderIndex ?? b.idx;
    return orderA - orderB;
  });

  return decorated.map(({ item, computedWeight, userImportance }, sortedIdx) => {
    // Preserve utility styling when utility itself is unchanged, or promote heavily boosted cards
    let effectiveTier: CardHierarchyTier = item.tier;
    if (prefs.importanceOverrides[item.id] !== undefined) {
      if (userImportance >= 85 && sortedIdx === 0) effectiveTier = 'primary';
      else if (userImportance <= 20) effectiveTier = 'utility';
    }
    return {
      ...item,
      computedWeight,
      userImportance,
      effectiveTier,
    };
  });
}

export function applyCardSortPreset(
  presetId: Exclude<CardSortPresetId, 'custom'>,
  keepOverrides: Record<string, number> = {}
): CardSortPreferences {
  const preset = CARD_SORT_PRESETS[presetId];
  return {
    presetId,
    tierWeights: { ...preset.tierWeights },
    categoryWeights: { ...preset.categoryWeights },
    importanceOverrides: { ...keepOverrides },
  };
}

export function hasCustomSortPreferences(prefs: CardSortPreferences): boolean {
  if (prefs.presetId !== 'balanced') return true;
  if (Object.keys(prefs.importanceOverrides).length > 0) return true;
  for (const tier of CARD_TIERS_ORDER) {
    if (prefs.tierWeights[tier] !== DEFAULT_CARD_SORT_PREFERENCES.tierWeights[tier]) return true;
  }
  for (const cat of CARD_CATEGORIES_ORDER) {
    if (prefs.categoryWeights[cat] !== DEFAULT_CARD_SORT_PREFERENCES.categoryWeights[cat]) return true;
  }
  return false;
}

export function sanitizeCardSortPreferences(raw: unknown): CardSortPreferences {
  if (!raw || typeof raw !== 'object') {
    return {
      presetId: 'balanced',
      tierWeights: { ...DEFAULT_CARD_SORT_PREFERENCES.tierWeights },
      categoryWeights: { ...DEFAULT_CARD_SORT_PREFERENCES.categoryWeights },
      importanceOverrides: {},
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawPreset = typeof obj.presetId === 'string' ? obj.presetId : 'balanced';
  const presetId: CardSortPresetId =
    rawPreset === 'balanced' ||
    rawPreset === 'production_first' ||
    rawPreset === 'growth_first' ||
    rawPreset === 'utility_first' ||
    rawPreset === 'custom'
      ? rawPreset
      : 'balanced';

  const rawTierWeights = (obj.tierWeights && typeof obj.tierWeights === 'object'
    ? obj.tierWeights
    : {}) as Record<string, unknown>;
  const tierWeights: Record<CardHierarchyTier, number> = {
    primary: clampCardWeight(rawTierWeights.primary, DEFAULT_CARD_SORT_PREFERENCES.tierWeights.primary),
    secondary: clampCardWeight(rawTierWeights.secondary, DEFAULT_CARD_SORT_PREFERENCES.tierWeights.secondary),
    utility: clampCardWeight(rawTierWeights.utility, DEFAULT_CARD_SORT_PREFERENCES.tierWeights.utility),
  };

  const rawCatWeights = (obj.categoryWeights && typeof obj.categoryWeights === 'object'
    ? obj.categoryWeights
    : {}) as Record<string, unknown>;
  const categoryWeights: Record<StudioCardCategory, number> = {
    strategy: clampCardWeight(rawCatWeights.strategy, DEFAULT_CARD_SORT_PREFERENCES.categoryWeights.strategy),
    production: clampCardWeight(rawCatWeights.production, DEFAULT_CARD_SORT_PREFERENCES.categoryWeights.production),
    post: clampCardWeight(rawCatWeights.post, DEFAULT_CARD_SORT_PREFERENCES.categoryWeights.post),
    growth: clampCardWeight(rawCatWeights.growth, DEFAULT_CARD_SORT_PREFERENCES.categoryWeights.growth),
    utility: clampCardWeight(rawCatWeights.utility, DEFAULT_CARD_SORT_PREFERENCES.categoryWeights.utility),
  };

  const rawOverrides = (obj.importanceOverrides && typeof obj.importanceOverrides === 'object'
    ? obj.importanceOverrides
    : {}) as Record<string, unknown>;
  const importanceOverrides: Record<string, number> = {};
  for (const [k, v] of Object.entries(rawOverrides)) {
    if (typeof k === 'string' && k.trim().length > 0 && v !== undefined && v !== null) {
      importanceOverrides[k] = clampCardWeight(v, 50);
    }
  }

  return {
    presetId,
    tierWeights,
    categoryWeights,
    importanceOverrides,
  };
}

export function loadCardSortPreferences(): CardSortPreferences {
  if (typeof window === 'undefined' || !window.localStorage) {
    return sanitizeCardSortPreferences(null);
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return sanitizeCardSortPreferences(null);
    return sanitizeCardSortPreferences(JSON.parse(raw));
  } catch {
    return sanitizeCardSortPreferences(null);
  }
}

export function saveCardSortPreferences(prefs: CardSortPreferences): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export interface PartitionedProjects {
  primaryProject: StudioProject | null;
  secondaryProjects: StudioProject[];
}

/**
 * Partitions projects by active status and user-defined importance weight so
 * either the active project or a user-prioritized project commands `Ana Konu`.
 */
export function partitionProjectsByImportance(
  projects: readonly StudioProject[],
  activeProjectId: string | null,
  prefs?: CardSortPreferences
): PartitionedProjects {
  if (projects.length === 0) {
    return { primaryProject: null, secondaryProjects: [] };
  }
  if (!prefs) {
    const active = projects.find((p) => p.id === activeProjectId) ?? projects[0];
    const rest = projects.filter((p) => p.id !== active.id);
    return { primaryProject: active, secondaryProjects: rest };
  }

  const sortable = projects.map((project, idx) => {
    const isActive = project.id === activeProjectId;
    const tagCount = project.etsySeo?.tags.length ?? 0;
    const platformCount = Object.keys(project.platformBlueprints ?? {}).length;
    const baseImportance = isActive ? 80 : Math.min(68, 42 + platformCount * 3 + Math.floor(tagCount / 2));
    return {
      id: `project:${project.id}`,
      tier: (isActive ? 'primary' : 'secondary') as CardHierarchyTier,
      category: (tagCount >= 10 ? 'growth' : 'strategy') as StudioCardCategory,
      baseImportance,
      orderIndex: idx,
      project,
    };
  });

  // When a user explicitly boosts a secondary project to >= 90, treat its tier as primary-eligible
  const adjusted = sortable.map((entry) => {
    const override = prefs.importanceOverrides[entry.id];
    if (override !== undefined && override >= 90) {
      return { ...entry, tier: 'primary' as CardHierarchyTier };
    }
    return entry;
  });

  const sorted = sortStudioCardsByWeight(adjusted, prefs);
  return {
    primaryProject: sorted[0]?.project ?? null,
    secondaryProjects: sorted.slice(1).map((s) => s.project),
  };
}

export interface PartitionedTrends {
  primaryTrend: TrendItem | null;
  secondaryTrends: TrendItem[];
}

/**
 * Promotes the strongest trend opportunity (highest growth momentum or user-defined
 * importance override) into `Ana Konu` and sorts remaining opportunities in `Yan Konular`.
 */
export function partitionTrendsByImportance(
  trends: readonly TrendItem[],
  prefs?: CardSortPreferences
): PartitionedTrends {
  if (trends.length === 0) {
    return { primaryTrend: null, secondaryTrends: [] };
  }
  if (!prefs) {
    const ranked = [...trends].sort(
      (a, b) => deriveTrendVolumeGrowthPercent(b) - deriveTrendVolumeGrowthPercent(a)
    );
    return {
      primaryTrend: ranked[0],
      secondaryTrends: ranked.slice(1),
    };
  }

  const sortable = trends.map((trend, idx) => {
    const growth = deriveTrendVolumeGrowthPercent(trend);
    const baseImportance = Math.min(95, Math.max(20, Math.round(growth)));
    return {
      id: `trend:${trend.id}`,
      tier: (growth >= 40 ? 'primary' : 'secondary') as CardHierarchyTier,
      category: 'growth' as StudioCardCategory,
      baseImportance,
      orderIndex: idx,
      trend,
    };
  });

  const adjusted = sortable.map((entry) => {
    const override = prefs.importanceOverrides[entry.id];
    if (override !== undefined && override >= 90) {
      return { ...entry, tier: 'primary' as CardHierarchyTier };
    }
    return entry;
  });

  const sorted = sortStudioCardsByWeight(adjusted, prefs);
  return {
    primaryTrend: sorted[0]?.trend ?? null,
    secondaryTrends: sorted.slice(1).map((s) => s.trend),
  };
}
