import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHarnessCorrelationScatterData,
  classifyCorrelationQuadrant,
  computeLinearRegressionLine,
  filterCorrelationScatterPoints,
} from './harnessCorrelationScatter.ts';
import {
  DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
  DEFAULT_MONTHLY_AD_HISTORY,
  computeHistoricalPerformanceSeries,
} from './etsyProfitRoas.ts';
import { createDefaultSkillHarnessState } from './skillHarnessEngine.ts';

test('classifyCorrelationQuadrant separates High Impact, High Potential, Resource Drain, and Watchlist cleanly', () => {
  assert.equal(
    classifyCorrelationQuadrant(24, 7.2, 16, 5.5).quadrant,
    'high_impact'
  );
  assert.equal(
    classifyCorrelationQuadrant(8, 7.1, 16, 5.5).quadrant,
    'hidden_gem'
  );
  assert.equal(
    classifyCorrelationQuadrant(25, 3.8, 16, 5.5).quadrant,
    'resource_drain'
  );
  assert.equal(
    classifyCorrelationQuadrant(7, 3.9, 16, 5.5).quadrant,
    'low_priority'
  );
});

test('computeLinearRegressionLine returns accurate positive slope for linear coordinates', () => {
  const line = computeLinearRegressionLine([
    { x: 10, y: 3 },
    { x: 20, y: 5 },
    { x: 30, y: 7 },
  ]);
  assert.ok(line);
  assert.equal(line.slope, 0.2);
  assert.equal(line.intercept, 1);
  assert.equal(line.x1, 10);
  assert.equal(line.y1, 3);
  assert.equal(line.x2, 30);
  assert.equal(line.y2, 7);
});

test('buildHarnessCorrelationScatterData identifies High Impact rules vs Resource Drains with positive spread', () => {
  const state = createDefaultSkillHarnessState('2026-12-02T12:00:00.000Z');
  state.totalRuns = 6;
  state.rules = state.rules.map((r, idx) => {
    if (idx < 3) {
      return {
        ...r,
        uses: 6,
        passCount: 6,
        avgScore: 98,
        weight: 0.96,
        status: 'active',
      };
    }
    if (idx >= state.rules.length - 3) {
      return {
        ...r,
        uses: 5,
        passCount: 1,
        avgScore: 58,
        weight: 0.85,
        status: 'pruned',
        text: `${r.text} Extended verbose secondary context clause that consumes extra tokens without improving ROAS.`,
      };
    }
    return { ...r, uses: 2, passCount: 2, avgScore: 89, weight: 0.78 };
  });

  const roasSummary = computeHistoricalPerformanceSeries(
    DEFAULT_MONTHLY_AD_HISTORY,
    DEFAULT_ETSY_PROFIT_ROAS_INPUTS
  );

  const data = buildHarnessCorrelationScatterData({
    harness: state,
    roasPoints: roasSummary.points,
    blendedRoas: roasSummary.blendedRoas,
    roasTrendDeltaPct: roasSummary.trendDeltaPercent,
  });

  assert.equal(data.points.length, state.rules.length);
  assert.ok(data.highImpactCount >= 1, 'Expected at least 1 High Impact rule');
  assert.ok(data.resourceDrainCount >= 1, 'Expected at least 1 Resource Drain rule');
  assert.ok(
    data.highImpactAvgRoas > data.resourceDrainAvgRoas,
    `Expected High Impact ROAS (${data.highImpactAvgRoas}) > Resource Drain ROAS (${data.resourceDrainAvgRoas})`
  );
  assert.ok(data.efficiencySpreadRoas > 0);
  assert.ok(data.trendLine !== null);

  const drainsOnly = filterCorrelationScatterPoints(data.points, {
    quadrant: 'resource_drain',
  });
  assert.equal(drainsOnly.length, data.resourceDrainCount);
  assert.ok(drainsOnly.every((p) => p.quadrant === 'resource_drain'));
});

test('buildHarnessCorrelationScatterData handles null harness safely', () => {
  const empty = buildHarnessCorrelationScatterData({
    harness: null,
    roasPoints: [],
    blendedRoas: 0,
  });
  assert.equal(empty.points.length, 0);
  assert.equal(empty.trendLine, null);
  assert.equal(empty.highImpactCount, 0);
  assert.equal(empty.resourceDrainCount, 0);
});

test('filterCorrelationScatterPoints filters accurately by active vs pruned status', () => {
  const state = createDefaultSkillHarnessState('2026-12-02T12:00:00.000Z');
  state.rules = state.rules.map((r, idx) =>
    idx < 2 ? { ...r, status: 'pruned' } : r
  );
  const roasSummary = computeHistoricalPerformanceSeries(
    DEFAULT_MONTHLY_AD_HISTORY,
    DEFAULT_ETSY_PROFIT_ROAS_INPUTS
  );
  const data = buildHarnessCorrelationScatterData({
    harness: state,
    roasPoints: roasSummary.points,
    blendedRoas: roasSummary.blendedRoas,
    roasTrendDeltaPct: roasSummary.trendDeltaPercent,
  });

  const activeOnly = filterCorrelationScatterPoints(data.points, { status: 'active' });
  const prunedOnly = filterCorrelationScatterPoints(data.points, { status: 'pruned' });
  assert.equal(prunedOnly.length, 2);
  assert.equal(activeOnly.length, data.points.length - 2);
  assert.ok(activeOnly.every((p) => p.status === 'active'));
  assert.ok(prunedOnly.every((p) => p.status === 'pruned'));
});
