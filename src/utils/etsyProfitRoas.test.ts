import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
  DEFAULT_MONTHLY_AD_HISTORY,
  TREND_OPPORTUNITY_GROWTH_THRESHOLD,
  buildTrendSignalsFromRadarAndProject,
  calculateEtsyProfitRoas,
  compute30DayProfitProjection,
  computeHistoricalPerformanceSeries,
  computeRoasTrendOpportunities,
  deriveTrendVolumeGrowthPercent,
  formatCurrencyUsd,
  normalizeDailyAdEntries,
} from './etsyProfitRoas';

test('calculateEtsyProfitRoas computes accurate ROAS, Etsy fees, and profit per puzzle unit for default inputs', () => {
  const result = calculateEtsyProfitRoas(DEFAULT_ETSY_PROFIT_ROAS_INPUTS);

  assert.equal(result.grossRevenue, 1056);
  assert.equal(result.roas, 5.87);
  assert.equal(result.etsyFeesPerUnit, 4.63);
  assert.equal(result.adSpendPerUnit, 7.5);
  assert.equal(result.profitBeforeAdsPerUnit, 20.37);
  assert.equal(result.profitPerUnit, 12.87);
  assert.equal(result.totalNetProfit, 308.88);
  assert.equal(result.breakEvenRoas, 2.16);
  assert.equal(result.status, 'profitable');
});

test('calculateEtsyProfitRoas detects loss when ad spend pushes ROAS below break-even and applies 15% Offsite Ads fee', () => {
  const lossResult = calculateEtsyProfitRoas({
    ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
    adSpend: 650,
    unitsSold: 20,
    offsiteAdsEnabled: true,
  });

  assert.equal(lossResult.effectiveFeeRatePercent, 24.5);
  assert.equal(lossResult.grossRevenue, 880);
  assert.equal(lossResult.roas, 1.35);
  assert.ok(lossResult.profitPerUnit < 0);
  assert.ok(lossResult.totalNetProfit < 0);
  assert.equal(lossResult.status, 'loss');
});

test('calculateEtsyProfitRoas handles organic zero-ad-spend, empty zero inputs, and negative sanitation safely', () => {
  const organic = calculateEtsyProfitRoas({
    ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
    adSpend: 0,
    unitsSold: 10,
  });
  assert.equal(organic.roas, null);
  assert.equal(organic.status, 'organic');
  assert.equal(organic.adSpendPerUnit, 0);
  assert.equal(organic.profitPerUnit, 20.37);

  const empty = calculateEtsyProfitRoas({
    ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
    adSpend: -50,
    unitsSold: -2,
  });
  assert.equal(empty.grossRevenue, 0);
  assert.equal(empty.totalNetProfit, 0);
  assert.equal(empty.status, 'empty');

  assert.equal(formatCurrencyUsd(12.87, true), '+$12.87');
  assert.equal(formatCurrencyUsd(-4.5, true), '-$4.50');
  assert.equal(formatCurrencyUsd(1056), '$1,056.00');
});

test('computeHistoricalPerformanceSeries computes daily ROAS, net profit, and profitability trend over time', () => {
  const summary = computeHistoricalPerformanceSeries(
    DEFAULT_MONTHLY_AD_HISTORY,
    DEFAULT_ETSY_PROFIT_ROAS_INPUTS
  );

  assert.equal(summary.totalDays, DEFAULT_MONTHLY_AD_HISTORY.length);
  assert.equal(summary.points.length, DEFAULT_MONTHLY_AD_HISTORY.length);
  // First day: $24 spend, $44 rev (~1 unit) -> $20.37 profit before ads - $24 ads = -$3.63 loss
  assert.equal(summary.points[0].roas, 1.83);
  assert.equal(summary.points[0].netProfit, -3.63);
  assert.equal(summary.points[0].isProfitable, false);

  // Last day: $36 spend, $264 rev (6 units) -> 6 * $20.37 - $36 = $86.22 profit
  const last = summary.points[summary.points.length - 1];
  assert.equal(last.roas, 7.33);
  assert.equal(last.netProfit, 86.22);
  assert.equal(last.isProfitable, true);

  assert.ok(summary.blendedRoas !== null && summary.blendedRoas > 4);
  assert.ok(summary.trendDeltaPercent !== null && summary.trendDeltaPercent > 0);
});

test('normalizeDailyAdEntries deduplicates by ISO date, drops invalid rows, and sorts chronologically', () => {
  const normalized = normalizeDailyAdEntries([
    { id: 'b', date: '2026-12-03', adSpend: 30, attributedRevenue: 150 },
    { id: 'bad', date: 'not-a-date', adSpend: 10, attributedRevenue: 50 },
    { id: 'a1', date: '2026-12-01', adSpend: 20, attributedRevenue: 88 },
    { id: 'a2', date: '2026-12-01', adSpend: 25, attributedRevenue: 132 },
  ]);

  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].date, '2026-12-01');
  assert.equal(normalized[0].adSpend, 25);
  assert.equal(normalized[0].attributedRevenue, 132);
  assert.equal(normalized[1].date, '2026-12-03');
});

test('compute30DayProfitProjection forecasts 30 consecutive damped days from upward historical trend', () => {
  const summary = computeHistoricalPerformanceSeries(
    DEFAULT_MONTHLY_AD_HISTORY,
    DEFAULT_ETSY_PROFIT_ROAS_INPUTS
  );
  const projection = compute30DayProfitProjection(summary.points, 30);

  assert.equal(projection.hasProjection, true);
  assert.equal(projection.horizonDays, 30);
  assert.equal(projection.points.length, 30);
  assert.equal(projection.anchorDate, '2026-11-30');
  assert.equal(projection.points[0].date, '2026-12-01');
  assert.equal(projection.points[0].dayOffset, 1);
  assert.equal(projection.points[29].date, '2026-12-30');
  assert.equal(projection.points[29].dayOffset, 30);
  assert.equal(projection.trajectory, 'upward');
  assert.ok(projection.dailyProfitSlope > 0);
  // Anchored at last actual profit ($86.22) and climbs smoothly with damping
  assert.ok(projection.points[0].projectedNetProfit > projection.anchorNetProfit);
  assert.ok(projection.day30NetProfit > projection.points[0].projectedNetProfit);
  // Confidence bounds strictly bracket the projected curve and widen over time
  const spread1 = projection.points[0].upperNetProfit - projection.points[0].lowerNetProfit;
  const spread30 = projection.points[29].upperNetProfit - projection.points[29].lowerNetProfit;
  assert.ok(spread1 > 0);
  assert.ok(spread30 > spread1);
  assert.ok(projection.projected30DayNetProfit > projection.anchorNetProfit * 30);
  assert.ok(projection.day30Roas !== null && projection.day30Roas > (projection.anchorRoas ?? 0));
});

test('compute30DayProfitProjection reflects downward and flat trends accurately and guards < 2 points', () => {
  const decliningHistory = computeHistoricalPerformanceSeries(
    [
      { id: 'd1', date: '2026-11-25', adSpend: 30, attributedRevenue: 220 },
      { id: 'd2', date: '2026-11-27', adSpend: 45, attributedRevenue: 132 },
      { id: 'd3', date: '2026-11-29', adSpend: 60, attributedRevenue: 88 },
    ],
    DEFAULT_ETSY_PROFIT_ROAS_INPUTS
  );
  const downward = compute30DayProfitProjection(decliningHistory.points, 30);
  assert.equal(downward.hasProjection, true);
  assert.equal(downward.trajectory, 'downward');
  assert.ok(downward.dailyProfitSlope < 0);
  assert.ok(downward.day30NetProfit < downward.anchorNetProfit);
  assert.ok(downward.day30Roas !== null && downward.day30Roas >= 0);

  const flatHistory = computeHistoricalPerformanceSeries(
    [
      { id: 'f1', date: '2026-11-28', adSpend: 25, attributedRevenue: 132 },
      { id: 'f2', date: '2026-11-30', adSpend: 25, attributedRevenue: 132 },
    ],
    DEFAULT_ETSY_PROFIT_ROAS_INPUTS
  );
  const flat = compute30DayProfitProjection(flatHistory.points, 30);
  assert.equal(flat.hasProjection, true);
  assert.equal(flat.trajectory, 'flat');
  assert.equal(flat.dailyProfitSlope, 0);
  assert.equal(flat.day30NetProfit, flat.anchorNetProfit);

  const singlePoint = compute30DayProfitProjection(flatHistory.points.slice(0, 1), 30);
  assert.equal(singlePoint.hasProjection, false);
  assert.equal(singlePoint.points.length, 0);
});

test('deriveTrendVolumeGrowthPercent prioritizes explicit value, extracts text surges, and falls back deterministically by momentum', () => {
  assert.equal(
    deriveTrendVolumeGrowthPercent({
      id: 't1',
      title: 'Minimal Brass Leather Belt',
      momentum: 'emerging',
      searchVolumeGrowthPercent: 28,
    }),
    28
  );

  assert.equal(
    deriveTrendVolumeGrowthPercent({
      id: 't2',
      title: 'Botanical Puzzle (+%34)',
      momentum: 'emerging',
      summary: 'Son 30 günde arama hacmi arttı.',
    }),
    34
  );

  const peakGrowth = deriveTrendVolumeGrowthPercent({
    id: 't-peak',
    title: 'Full-Grain Leather Belt',
    momentum: 'peak',
  });
  assert.ok(peakGrowth >= 32 && peakGrowth <= 46);

  const risingGrowth = deriveTrendVolumeGrowthPercent({
    id: 't-rising',
    title: 'Custom Engraved Gift Belt',
    momentum: 'rising',
  });
  assert.ok(risingGrowth >= 21 && risingGrowth <= 31);

  const emergingGrowth = deriveTrendVolumeGrowthPercent({
    id: 't-emerging',
    title: 'Early Micro Trend',
    momentum: 'emerging',
  });
  assert.ok(emergingGrowth >= 10 && emergingGrowth < TREND_OPPORTUNITY_GROWTH_THRESHOLD);
});

test('computeRoasTrendOpportunities enforces >=20% threshold and maps historical, projection, and fallback windows cleanly', () => {
  const summary = computeHistoricalPerformanceSeries(
    DEFAULT_MONTHLY_AD_HISTORY,
    DEFAULT_ETSY_PROFIT_ROAS_INPUTS
  );
  const projection = compute30DayProfitProjection(summary.points, 30);

  // Strictly below 20% -> 0 opportunity markers
  const belowThreshold = computeRoasTrendOpportunities({
    points: summary.points,
    projection,
    projectionVisible: true,
    trendSignals: [
      {
        id: 'low-1',
        title: 'Slow Trend A',
        platform: 'etsy',
        momentum: 'emerging',
        searchVolumeGrowthPercent: 19,
        detectedAt: '2026-11-26',
      },
      {
        id: 'low-2',
        title: 'Slow Trend B',
        platform: 'pinterest',
        momentum: 'emerging',
        searchVolumeGrowthPercent: 12,
        detectedAt: '2026-12-02',
      },
    ],
  });
  assert.equal(belowThreshold.length, 0);

  // Qualifying >= 20% trends map to exact historical date and staggered non-overlapping projection windows
  const opportunities = computeRoasTrendOpportunities({
    points: summary.points,
    projection,
    projectionVisible: true,
    trendSignals: buildTrendSignalsFromRadarAndProject(
      {
        scannedAt: '2026-12-02T12:00:00.000Z',
        trends: [
          {
            id: 'radar-1',
            title: 'Full-Grain Pirinç Tokalı Kemer',
            platform: 'etsy',
            momentum: 'peak',
            searchVolumeGrowthPercent: 38,
            keywords: ['brass buckle belt'],
          },
          {
            id: 'radar-2',
            title: 'İsim İşlemeli Hediye Kemer',
            platform: 'both',
            momentum: 'rising',
            searchVolumeGrowthPercent: 24,
            keywords: ['engraved leather belt'],
          },
          {
            id: 'radar-low',
            title: 'Düşük Hacimli Stil',
            platform: 'pinterest',
            momentum: 'emerging',
            searchVolumeGrowthPercent: 14,
            keywords: ['minimal strap'],
          },
        ],
      },
      [
        {
          id: 'tip-hist',
          title: 'Botanik Ahşap Lazer Puzzle',
          platform: 'etsy',
          momentum: 'rising',
          searchVolumeGrowthPercent: 20,
          attachedAt: '2026-11-26T09:00:00.000Z',
          keywords: ['botanical wooden puzzle'],
        },
      ]
    ),
  });

  assert.equal(opportunities.length, 3);
  // Sorted by highest search volume growth descending
  assert.equal(opportunities[0].searchVolumeGrowthPercent, 38);
  assert.equal(opportunities[0].label, 'Trend Fırsatı');
  assert.equal(opportunities[0].badgeText, 'Trend Fırsatı · +%38');
  assert.equal(opportunities[0].zone, 'projection');
  assert.equal(opportunities[0].peakIndex, 2); // 2026-12-02 is +2 days from 2026-11-30

  assert.equal(opportunities[1].searchVolumeGrowthPercent, 24);
  assert.equal(opportunities[1].zone, 'projection');
  // Must not overlap with first projection band
  assert.ok(opportunities[1].startIndex > opportunities[0].endIndex);

  // Exact 20% threshold qualifies and lands in historical zone around 2026-11-26
  assert.equal(opportunities[2].searchVolumeGrowthPercent, 20);
  assert.equal(opportunities[2].zone, 'historical');
  assert.equal(summary.points[opportunities[2].peakIndex].date, '2026-11-26');

  // When projection is disabled, forward trends fall back to non-overlapping historical periods
  const histFallback = computeRoasTrendOpportunities({
    points: summary.points,
    projection,
    projectionVisible: false,
    trendSignals: [
      {
        id: 'radar-1',
        title: 'Full-Grain Pirinç Tokalı Kemer',
        platform: 'etsy',
        momentum: 'peak',
        searchVolumeGrowthPercent: 38,
        detectedAt: '2026-12-02T12:00:00.000Z',
      },
    ],
  });
  assert.equal(histFallback.length, 1);
  assert.equal(histFallback[0].zone, 'historical');
  assert.equal(histFallback[0].label, 'Trend Fırsatı');
});
