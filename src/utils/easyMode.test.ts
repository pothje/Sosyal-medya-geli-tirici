import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ETSY_PROFIT_ROAS_INPUTS } from './etsyProfitRoas';
import { INITIAL_SEED_PROJECTS } from './studioEngine';
import {
  EASY_QUICK_PRODUCT_PRESETS,
  computeEasyProfitSnapshot,
  computeEasyStepReadiness,
  getEasyHookSuggestions,
  inferHookTypeFromProject,
  resolveInitialStudioViewMode,
} from './easyMode';

test('resolveInitialStudioViewMode defaults to easy and honors query/storage overrides', () => {
  assert.equal(resolveInitialStudioViewMode('', null), 'easy');
  assert.equal(resolveInitialStudioViewMode('?mode=pro', null), 'pro');
  assert.equal(resolveInitialStudioViewMode('?mode=uzman', 'easy'), 'pro');
  assert.equal(resolveInitialStudioViewMode('?mode=easy', 'pro'), 'easy');
  assert.equal(resolveInitialStudioViewMode('', 'pro'), 'pro');
});

test('computeEasyProfitSnapshot classifies healthy, tight, and loss margins in plain Turkish', () => {
  const healthy = computeEasyProfitSnapshot({
    ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
    salePricePerUnit: 52,
    cogsPerUnit: 12,
    shippingCostPerUnit: 5,
  });
  assert.equal(healthy.status, 'healthy');
  assert.ok(healthy.netProfitPerUnit > 20);
  assert.equal(healthy.estimatedProfit10Sales, Math.round(healthy.netProfitPerUnit * 10 * 100) / 100);

  const tight = computeEasyProfitSnapshot({
    ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
    salePricePerUnit: 26,
    cogsPerUnit: 14,
    shippingCostPerUnit: 5,
  });
  assert.equal(tight.status, 'tight');

  const loss = computeEasyProfitSnapshot({
    ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
    salePricePerUnit: 15,
    cogsPerUnit: 14,
    shippingCostPerUnit: 6,
  });
  assert.equal(loss.status, 'loss');
  assert.ok(loss.netProfitPerUnit <= 0);
});

test('computeEasyStepReadiness tracks 3-step guided completion cleanly', () => {
  const seed = INITIAL_SEED_PROJECTS[0];
  const healthy = computeEasyProfitSnapshot({
    ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
    salePricePerUnit: 48,
    cogsPerUnit: 12,
    shippingCostPerUnit: 5,
  });

  const beforeSeo = computeEasyStepReadiness({ ...seed, etsySeo: null }, healthy);
  assert.equal(beforeSeo.step1Done, true);
  assert.equal(beforeSeo.step2Done, false);
  assert.equal(beforeSeo.recommendedStep, 2);

  const complete = computeEasyStepReadiness(
    { ...seed, etsySeo: EASY_QUICK_PRODUCT_PRESETS[0].template.starterSeo },
    healthy
  );
  assert.equal(complete.step1Done, true);
  assert.equal(complete.step2Done, true);
  assert.equal(complete.step3Done, true);
  assert.equal(complete.recommendedStep, 3);
});

test('inferHookTypeFromProject and getEasyHookSuggestions return 3 ready hooks for any product', () => {
  const hooks = getEasyHookSuggestions({
    ...INITIAL_SEED_PROJECTS[0],
    title: 'Sunset Gradient Puzzle 1000 Piece',
  });
  assert.equal(inferHookTypeFromProject({ ...INITIAL_SEED_PROJECTS[0], title: 'Montessori Çocuk Ahşap Puzzle' }), 'kid_friendly');
  assert.equal(hooks.length, 3);
  for (const h of hooks) {
    assert.ok(h.headline.length >= 10);
  }
});
