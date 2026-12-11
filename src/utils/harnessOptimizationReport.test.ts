import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
  DEFAULT_MONTHLY_AD_HISTORY,
  computeHistoricalPerformanceSeries,
} from './etsyProfitRoas';
import { createDefaultSkillHarnessState, type SkillHarnessState } from './skillHarnessEngine';
import {
  buildHarnessOptimizationReport,
  computePearsonCorrelation,
  filterOptimizationRules,
} from './harnessOptimizationReport';

test('computePearsonCorrelation returns accurate positive, negative, and flat correlations', () => {
  assert.equal(computePearsonCorrelation([1, 2, 3, 4], [2, 4, 6, 8]), 1);
  assert.equal(computePearsonCorrelation([1, 2, 3, 4], [8, 6, 4, 2]), -1);
  assert.equal(computePearsonCorrelation([5, 5, 5, 5], [1, 2, 3, 4]), 0);
  assert.equal(computePearsonCorrelation([1], [2]), 0);
});

test('buildHarnessOptimizationReport identifies high-ROAS drivers vs low-performing rules over time', () => {
  const summary = computeHistoricalPerformanceSeries(
    DEFAULT_MONTHLY_AD_HISTORY,
    DEFAULT_ETSY_PROFIT_ROAS_INPUTS
  );
  const base = createDefaultSkillHarnessState('2026-11-18T10:00:00.000Z');

  // Inject distinct high-performing ROAS driver and low-performing rules
  const customHarness: SkillHarnessState = {
    ...base,
    rules: [
      {
        id: 'rule-star-driver',
        skillId: 'sanat_set',
        text: 'Open on macro tactile wood grain texture with zero distracting props in first 2 seconds.',
        origin: 'learned',
        weight: 0.96,
        uses: 9,
        passCount: 9,
        avgScore: 96,
        status: 'active',
        createdAt: '2026-11-18T10:00:00.000Z',
        updatedAt: '2026-11-30T10:00:00.000Z',
      },
      {
        id: 'rule-weak-active',
        skillId: 'isik_renk',
        text: 'Add heavy neon magenta rim light across matte craft textures.',
        origin: 'user',
        weight: 0.36,
        uses: 6,
        passCount: 2,
        avgScore: 58,
        status: 'active',
        createdAt: '2026-11-18T10:00:00.000Z',
        updatedAt: '2026-11-30T10:00:00.000Z',
      },
      {
        id: 'rule-pruned-drag',
        skillId: 'kurgu_hareket',
        text: 'Use rapid handheld whip pans every 0.5 seconds.',
        origin: 'learned',
        weight: 0.32,
        uses: 4,
        passCount: 1,
        avgScore: 54,
        status: 'pruned',
        prunedReason: 'Düşük skor (54/100)',
        createdAt: '2026-11-18T10:00:00.000Z',
        updatedAt: '2026-11-29T10:00:00.000Z',
      },
      ...base.rules.slice(0, 5),
    ],
  };

  const report = buildHarnessOptimizationReport({
    harness: customHarness,
    roasPoints: summary.points,
    blendedRoas: summary.blendedRoas,
    roasTrendDeltaPct: summary.trendDeltaPercent,
  });

  assert.equal(report.totalRulesAnalyzed, customHarness.rules.length);
  assert.equal(report.timeline.length, summary.points.length);
  assert.ok(report.roasDriversCount >= 1);
  assert.ok(report.underperformersCount >= 2);
  assert.ok(report.roasSpreadDelta > 0);
  assert.ok(report.avgDriverRoas > report.avgLowPerformerRoas);

  const star = report.rules.find((r) => r.ruleId === 'rule-star-driver');
  assert.ok(star);
  assert.equal(star.tier, 'roas_driver');
  assert.equal(star.recommendedAction, 'keep_scale');
  assert.ok(star.roasCorrelation > 0.4);
  assert.ok(star.roasLiftDelta > 0);
  assert.equal(star.timeline.length, summary.points.length);

  const weak = report.rules.find((r) => r.ruleId === 'rule-weak-active');
  assert.ok(weak);
  assert.equal(weak.tier, 'underperforming');
  assert.equal(weak.recommendedAction, 'prune_candidate');
  assert.ok(weak.roasLiftDelta < 0);

  const pruned = report.rules.find((r) => r.ruleId === 'rule-pruned-drag');
  assert.ok(pruned);
  assert.equal(pruned.tier, 'underperforming');
  assert.equal(pruned.recommendedAction, 'restore_review');
  assert.equal(pruned.status, 'pruned');
});

test('filterOptimizationRules filters by impact tier, skill department, and search query', () => {
  const summary = computeHistoricalPerformanceSeries(
    DEFAULT_MONTHLY_AD_HISTORY,
    DEFAULT_ETSY_PROFIT_ROAS_INPUTS
  );
  const harness = createDefaultSkillHarnessState('2026-11-18T10:00:00.000Z');
  harness.rules[0] = { ...harness.rules[0], weight: 0.95, uses: 8, passCount: 8, avgScore: 95 };
  harness.rules[1] = { ...harness.rules[1], weight: 0.35, uses: 5, passCount: 2, avgScore: 60 };

  const report = buildHarnessOptimizationReport({
    harness,
    roasPoints: summary.points,
    blendedRoas: summary.blendedRoas,
  });

  const driversOnly = filterOptimizationRules(report.rules, { tier: 'roas_driver' });
  assert.ok(driversOnly.every((r) => r.tier === 'roas_driver'));

  const lowOnly = filterOptimizationRules(report.rules, { tier: 'underperforming' });
  assert.ok(lowOnly.length >= 1);
  assert.ok(lowOnly.every((r) => r.tier === 'underperforming'));

  const bySkill = filterOptimizationRules(report.rules, { skillId: 'sanat_set' });
  assert.ok(bySkill.length >= 1);
  assert.ok(bySkill.every((r) => r.skillId === 'sanat_set'));

  const byQuery = filterOptimizationRules(report.rules, { query: 'texture' });
  assert.ok(byQuery.length >= 1);
  assert.ok(byQuery.every((r) => r.text.toLowerCase().includes('texture')));
});

test('buildHarnessOptimizationReport handles null/empty harness gracefully', () => {
  const summary = computeHistoricalPerformanceSeries(
    DEFAULT_MONTHLY_AD_HISTORY,
    DEFAULT_ETSY_PROFIT_ROAS_INPUTS
  );
  const emptyReport = buildHarnessOptimizationReport({
    harness: null,
    roasPoints: summary.points,
    blendedRoas: summary.blendedRoas,
  });

  assert.equal(emptyReport.totalRulesAnalyzed, 0);
  assert.equal(emptyReport.rules.length, 0);
  assert.equal(emptyReport.timeline.length, summary.points.length);
});
