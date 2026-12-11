import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CARD_SORT_PREFERENCES,
  applyCardSortPreset,
  computeWeightedCardScore,
  hasCustomSortPreferences,
  partitionProjectsByImportance,
  partitionTrendsByImportance,
  resolveCardTierSpec,
  sanitizeCardSortPreferences,
  sortByHierarchyTier,
  sortStudioCardsByWeight,
} from './cardHierarchy';
import type { StudioProject, TrendItem } from './studioEngine';

test('resolveCardTierSpec defines strictly decreasing priority ranks and disables heavy impasto on utility tools', () => {
  const primary = resolveCardTierSpec('primary');
  const secondary = resolveCardTierSpec('secondary');
  const utility = resolveCardTierSpec('utility');

  assert.equal(primary.rank, 1);
  assert.equal(secondary.rank, 2);
  assert.equal(utility.rank, 3);
  assert.equal(primary.categoryLabel, 'Ana Konu');
  assert.equal(secondary.categoryLabel, 'Yan Konular');
  assert.equal(utility.categoryLabel, 'Yardımcı Araçlar');

  assert.equal(primary.impastoEnabled, true);
  assert.equal(secondary.impastoEnabled, true);
  assert.equal(utility.impastoEnabled, false);
});

test('sortByHierarchyTier deterministically orders primary -> secondary -> utility', () => {
  const sorted = sortByHierarchyTier([
    { id: 'u1', tier: 'utility' as const },
    { id: 's1', tier: 'secondary' as const },
    { id: 'p1', tier: 'primary' as const },
    { id: 'u2', tier: 'utility' as const },
  ]);

  assert.deepEqual(
    sorted.map((x) => x.id),
    ['p1', 's1', 'u1', 'u2']
  );
});

test('sortStudioCardsByWeight rearranges sections automatically when user raises utility tier weight above primary', () => {
  const sections = [
    { id: 'hero', tier: 'primary' as const, category: 'strategy' as const, baseImportance: 70, orderIndex: 0 },
    { id: 'stages', tier: 'secondary' as const, category: 'production' as const, baseImportance: 60, orderIndex: 1 },
    { id: 'checklist', tier: 'utility' as const, category: 'utility' as const, baseImportance: 50, orderIndex: 2 },
  ];

  const balanced = sortStudioCardsByWeight(sections, DEFAULT_CARD_SORT_PREFERENCES);
  assert.deepEqual(balanced.map((s) => s.id), ['hero', 'stages', 'checklist']);

  const utilityFirst = applyCardSortPreset('utility_first');
  const reordered = sortStudioCardsByWeight(sections, utilityFirst);
  assert.equal(reordered[0].id, 'checklist');
  assert.ok(reordered[0].computedWeight > reordered[1].computedWeight);
});

test('sortStudioCardsByWeight rearranges stage cards automatically by category weight and per-card importance overrides', () => {
  const stages = [
    { id: 'stage-design', tier: 'secondary' as const, category: 'strategy' as const, baseImportance: 60, orderIndex: 0 },
    { id: 'stage-production', tier: 'secondary' as const, category: 'production' as const, baseImportance: 60, orderIndex: 1 },
    { id: 'stage-post', tier: 'secondary' as const, category: 'post' as const, baseImportance: 60, orderIndex: 2 },
    { id: 'stage-publish', tier: 'secondary' as const, category: 'growth' as const, baseImportance: 60, orderIndex: 3 },
  ];

  const growthPrefs = applyCardSortPreset('growth_first');
  const byGrowth = sortStudioCardsByWeight(stages, growthPrefs);
  assert.equal(byGrowth[0].id, 'stage-publish');

  const prodPrefs = applyCardSortPreset('production_first');
  const byProd = sortStudioCardsByWeight(stages, prodPrefs);
  assert.equal(byProd[0].id, 'stage-production');
  assert.equal(byProd[1].id, 'stage-post');

  // Per-card user importance override lifts stage-post straight to #1 even under balanced preset
  const overridePrefs = {
    ...DEFAULT_CARD_SORT_PREFERENCES,
    importanceOverrides: { 'stage-post': 100 },
  };
  const byOverride = sortStudioCardsByWeight(stages, overridePrefs);
  assert.equal(byOverride[0].id, 'stage-post');
  assert.equal(byOverride[0].effectiveTier, 'primary');
});

test('partitionProjectsByImportance respects active project by default and promotes user-boosted project when overridden', () => {
  const p1 = { id: 'p1', title: 'Birinci', scenes: [] } as unknown as StudioProject;
  const p2 = { id: 'p2', title: 'İkinci', scenes: [] } as unknown as StudioProject;
  const p3 = { id: 'p3', title: 'Üçüncü', scenes: [] } as unknown as StudioProject;

  const res = partitionProjectsByImportance([p1, p2, p3], 'p2');
  assert.equal(res.primaryProject?.id, 'p2');
  assert.deepEqual(
    res.secondaryProjects.map((p) => p.id),
    ['p1', 'p3']
  );

  const boosted = partitionProjectsByImportance([p1, p2, p3], 'p2', {
    ...DEFAULT_CARD_SORT_PREFERENCES,
    importanceOverrides: { 'project:p3': 100 },
  });
  assert.equal(boosted.primaryProject?.id, 'p3');
  assert.equal(boosted.secondaryProjects[0].id, 'p2');
});

test('partitionTrendsByImportance promotes highest-growth opportunity and honors user importance overrides', () => {
  const trends: TrendItem[] = [
    {
      id: 't1',
      title: 'Emerging Craft',
      platform: 'etsy',
      momentum: 'emerging',
      summary: 'Early trend',
      contentAngle: 'Makro el işçiliği açısı',
      suggestedHook: '',
      keywords: ['a'],
      suggestedEngine: 'wan',
    },
    {
      id: 't2',
      title: 'Peak Holiday Gift',
      platform: 'both',
      momentum: 'peak',
      summary: 'High surge',
      contentAngle: 'Hediye kutusu açılışı',
      suggestedHook: '',
      keywords: ['a', 'b', 'c', 'd', 'e'],
      suggestedEngine: 'minimax',
    },
    {
      id: 't3',
      title: 'Rising Decor',
      platform: 'pinterest',
      momentum: 'rising',
      summary: 'Growing steadily',
      contentAngle: 'Doğal masa üstü yerleşim',
      suggestedHook: '',
      keywords: ['a', 'b'],
      suggestedEngine: 'ltx',
    },
  ];

  const { primaryTrend, secondaryTrends } = partitionTrendsByImportance(trends);
  assert.equal(primaryTrend?.id, 't2');
  assert.equal(secondaryTrends.length, 2);
  assert.equal(secondaryTrends[0].id, 't3');

  const overridden = partitionTrendsByImportance(trends, {
    ...DEFAULT_CARD_SORT_PREFERENCES,
    importanceOverrides: { 'trend:t1': 100 },
  });
  assert.equal(overridden.primaryTrend?.id, 't1');
});

test('sanitizeCardSortPreferences clamps out-of-range weights and detects custom configurations', () => {
  const cleaned = sanitizeCardSortPreferences({
    presetId: 'unknown_preset',
    tierWeights: { primary: 999, secondary: -50, utility: '42' },
    categoryWeights: { strategy: 120, production: 'bad', post: 33, growth: 77, utility: -5 },
    importanceOverrides: { 'card-a': 150, 'card-b': -10 },
  });

  assert.equal(cleaned.presetId, 'balanced');
  assert.equal(cleaned.tierWeights.primary, 100);
  assert.equal(cleaned.tierWeights.secondary, 0);
  assert.equal(cleaned.tierWeights.utility, 42);
  assert.equal(cleaned.categoryWeights.strategy, 100);
  assert.equal(cleaned.categoryWeights.utility, 0);
  assert.equal(cleaned.importanceOverrides['card-a'], 100);
  assert.equal(cleaned.importanceOverrides['card-b'], 0);
  assert.equal(hasCustomSortPreferences(cleaned), true);
  assert.equal(hasCustomSortPreferences(DEFAULT_CARD_SORT_PREFERENCES), false);

  const score = computeWeightedCardScore(
    { id: 'card-a', tier: 'primary', category: 'strategy' },
    cleaned
  );
  assert.equal(score.computedWeight, 500);
});
