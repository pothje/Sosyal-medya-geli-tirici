export interface EtsyProfitRoasInputs {
  adSpend: number;
  unitsSold: number;
  salePricePerUnit: number;
  cogsPerUnit: number;
  shippingCostPerUnit: number;
  etsyFeeRatePercent: number;
  fixedFeePerUnit: number;
  offsiteAdsEnabled: boolean;
}

export type RoasHealthStatus = 'profitable' | 'tight' | 'loss' | 'organic' | 'empty';

export interface EtsyProfitRoasResult {
  grossRevenue: number;
  roas: number | null;
  breakEvenRoas: number | null;
  adSpendPerUnit: number;
  etsyFeesPerUnit: number;
  effectiveFeeRatePercent: number;
  profitBeforeAdsPerUnit: number;
  profitPerUnit: number;
  totalNetProfit: number;
  profitMarginPercent: number;
  status: RoasHealthStatus;
  statusLabel: string;
  roasMeterPercent: number;
}

export interface EtsyProfitRoasPreset {
  id: 'standard' | 'scale' | 'holiday';
  label: string;
  inputs: EtsyProfitRoasInputs;
}

export interface DailyAdPerformanceEntry {
  id: string;
  date: string;
  adSpend: number;
  attributedRevenue: number;
}

export interface ComputedDailyPerformancePoint extends DailyAdPerformanceEntry {
  shortLabel: string;
  estimatedUnits: number;
  roas: number | null;
  netProfit: number;
  profitPerUnit: number;
  isProfitable: boolean;
}

export interface HistoricalPerformanceSummary {
  points: ComputedDailyPerformancePoint[];
  totalAdSpend: number;
  totalRevenue: number;
  totalNetProfit: number;
  blendedRoas: number | null;
  profitableDays: number;
  totalDays: number;
  trendDeltaPercent: number | null;
}

export interface ProjectedDailyPerformancePoint {
  dayOffset: number;
  date: string;
  shortLabel: string;
  projectedNetProfit: number;
  lowerNetProfit: number;
  upperNetProfit: number;
  projectedRoas: number | null;
  isProfitable: boolean;
}

export interface ProfitabilityProjection30Day {
  hasProjection: boolean;
  horizonDays: number;
  anchorDate: string | null;
  anchorNetProfit: number;
  anchorRoas: number | null;
  dailyProfitSlope: number;
  dailyRoasSlope: number;
  projected30DayNetProfit: number;
  day30NetProfit: number;
  day30Roas: number | null;
  trajectory: 'upward' | 'flat' | 'downward';
  points: ProjectedDailyPerformancePoint[];
}

export const OFFSITE_ADS_FEE_PERCENT = 15;
export const TREND_OPPORTUNITY_GROWTH_THRESHOLD = 20;

export const DEFAULT_ETSY_PROFIT_ROAS_INPUTS: EtsyProfitRoasInputs = {
  adSpend: 180, unitsSold: 24, salePricePerUnit: 44, cogsPerUnit: 13.5,
  shippingCostPerUnit: 5.5, etsyFeeRatePercent: 9.5, fixedFeePerUnit: 0.45, offsiteAdsEnabled: false,
};

export const ETSY_PROFIT_ROAS_PRESETS: EtsyProfitRoasPreset[] = [
  { id: 'standard', label: 'Standard', inputs: DEFAULT_ETSY_PROFIT_ROAS_INPUTS },
  { id: 'scale', label: 'Scale Ads', inputs: { ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS, adSpend: 520, unitsSold: 42, salePricePerUnit: 46, cogsPerUnit: 13 } },
  { id: 'holiday', label: 'Holiday Peak', inputs: { ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS, adSpend: 420, unitsSold: 65, salePricePerUnit: 49 } },
];

export const DEFAULT_MONTHLY_AD_HISTORY: DailyAdPerformanceEntry[] = [
  { id: 'ad-2026-11-18', date: '2026-11-18', adSpend: 24, attributedRevenue: 44 },
  { id: 'ad-2026-11-20', date: '2026-11-20', adSpend: 22, attributedRevenue: 88 },
  { id: 'ad-2026-11-22', date: '2026-11-22', adSpend: 26, attributedRevenue: 132 },
  { id: 'ad-2026-11-24', date: '2026-11-24', adSpend: 28, attributedRevenue: 88 },
  { id: 'ad-2026-11-26', date: '2026-11-26', adSpend: 30, attributedRevenue: 176 },
  { id: 'ad-2026-11-28', date: '2026-11-28', adSpend: 34, attributedRevenue: 220 },
  { id: 'ad-2026-11-29', date: '2026-11-29', adSpend: 32, attributedRevenue: 176 },
  { id: 'ad-2026-11-30', date: '2026-11-30', adSpend: 36, attributedRevenue: 264 },
];

const SHORT_MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'] as const;
const PROJECTION_DAMPING_PHI = 0.94;
const nonNeg = (v: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

export function formatShortDateLabel(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate.slice(0, 8);
  return `${Number(m[3])} ${SHORT_MONTHS[Math.max(0, Math.min(11, Number(m[2]) - 1))]}`;
}

export function calculateEtsyProfitRoas(raw: EtsyProfitRoasInputs): EtsyProfitRoasResult {
  const adSpend = nonNeg(raw.adSpend);
  const unitsSold = Math.floor(nonNeg(raw.unitsSold));
  const salePricePerUnit = nonNeg(raw.salePricePerUnit);
  const cogsPerUnit = nonNeg(raw.cogsPerUnit);
  const shippingCostPerUnit = nonNeg(raw.shippingCostPerUnit);
  const effectiveFeeRatePercent = Math.min(100, nonNeg(raw.etsyFeeRatePercent)) + (raw.offsiteAdsEnabled ? OFFSITE_ADS_FEE_PERCENT : 0);
  const fixedFeePerUnit = nonNeg(raw.fixedFeePerUnit);

  const grossRevenue = round2(unitsSold * salePricePerUnit);
  const etsyFeesPerUnit = salePricePerUnit > 0 ? round2(salePricePerUnit * (effectiveFeeRatePercent / 100) + fixedFeePerUnit) : 0;
  const adSpendPerUnit = unitsSold > 0 ? round2(adSpend / unitsSold) : 0;
  const profitBeforeAdsPerUnit = round2(salePricePerUnit - cogsPerUnit - shippingCostPerUnit - etsyFeesPerUnit);
  const profitPerUnit = unitsSold > 0 ? round2(profitBeforeAdsPerUnit - adSpendPerUnit) : round2(profitBeforeAdsPerUnit);
  const totalNetProfit = unitsSold > 0 ? round2(profitBeforeAdsPerUnit * unitsSold - adSpend) : round2(-adSpend);
  const profitMarginPercent = grossRevenue > 0 ? round2((totalNetProfit / grossRevenue) * 100) : 0;
  const roas = adSpend > 0 ? round2(grossRevenue / adSpend) : null;
  const breakEvenRoas = salePricePerUnit > 0 && profitBeforeAdsPerUnit > 0 ? round2(salePricePerUnit / profitBeforeAdsPerUnit) : null;

  let status: RoasHealthStatus = 'empty';
  let statusLabel = 'Enter sales & ad spend';
  if (unitsSold === 0 && adSpend === 0) {
    status = 'empty';
  } else if (adSpend === 0 && grossRevenue > 0) {
    status = totalNetProfit >= 0 ? 'organic' : 'loss';
    statusLabel = totalNetProfit >= 0 ? 'Organic · Zero ad spend' : 'Unit cost exceeds price';
  } else if (totalNetProfit < 0 || (breakEvenRoas !== null && roas !== null && roas < breakEvenRoas)) {
    status = 'loss';
    statusLabel = 'Unprofitable · Below break-even';
  } else if (profitMarginPercent < 15 || (breakEvenRoas !== null && roas !== null && roas < breakEvenRoas * 1.25)) {
    status = 'tight';
    statusLabel = 'Tight margin · Near break-even';
  } else {
    status = 'profitable';
    statusLabel = 'Profitable · Healthy ROAS';
  }

  let roasMeterPercent = 0;
  if (status === 'organic') roasMeterPercent = 100;
  else if (roas !== null && roas > 0) {
    const ceiling = breakEvenRoas ? Math.max(breakEvenRoas * 2.5, 4) : 6;
    roasMeterPercent = Math.min(100, Math.max(4, Math.round((roas / ceiling) * 100)));
  }

  return {
    grossRevenue, roas, breakEvenRoas, adSpendPerUnit, etsyFeesPerUnit,
    effectiveFeeRatePercent: round2(effectiveFeeRatePercent), profitBeforeAdsPerUnit,
    profitPerUnit, totalNetProfit, profitMarginPercent, status, statusLabel, roasMeterPercent,
  };
}

export function computeHistoricalPerformanceSeries(
  entries: DailyAdPerformanceEntry[],
  unitEconomics: Pick<EtsyProfitRoasInputs, 'salePricePerUnit' | 'cogsPerUnit' | 'shippingCostPerUnit' | 'etsyFeeRatePercent' | 'fixedFeePerUnit' | 'offsiteAdsEnabled'>
): HistoricalPerformanceSummary {
  const salePrice = nonNeg(unitEconomics.salePricePerUnit);
  const cogs = nonNeg(unitEconomics.cogsPerUnit);
  const shipping = nonNeg(unitEconomics.shippingCostPerUnit);
  const effectiveFeeRate = Math.min(100, nonNeg(unitEconomics.etsyFeeRatePercent)) + (unitEconomics.offsiteAdsEnabled ? OFFSITE_ADS_FEE_PERCENT : 0);
  const fixedFee = nonNeg(unitEconomics.fixedFeePerUnit);

  const sorted = [...entries].filter((e) => Boolean(e?.date?.trim())).sort((a, b) => a.date.localeCompare(b.date));
  let totalAdSpend = 0, totalRevenue = 0, totalNetProfit = 0, profitableDays = 0;

  const points: ComputedDailyPerformancePoint[] = sorted.map((entry) => {
    const adSpend = round2(nonNeg(entry.adSpend));
    const attributedRevenue = round2(nonNeg(entry.attributedRevenue));
    const estimatedUnits = salePrice > 0 ? round2(attributedRevenue / salePrice) : 0;
    const netProfit = round2(attributedRevenue - adSpend - attributedRevenue * (effectiveFeeRate / 100) - estimatedUnits * (fixedFee + cogs + shipping));
    const roas = adSpend > 0 ? round2(attributedRevenue / adSpend) : null;
    const profitPerUnit = estimatedUnits > 0 ? round2(netProfit / estimatedUnits) : 0;
    const isProfitable = netProfit >= 0;
    totalAdSpend += adSpend; totalRevenue += attributedRevenue; totalNetProfit += netProfit;
    if (isProfitable) profitableDays += 1;
    return { ...entry, adSpend, attributedRevenue, shortLabel: formatShortDateLabel(entry.date), estimatedUnits, roas, netProfit, profitPerUnit, isProfitable };
  });

  totalAdSpend = round2(totalAdSpend); totalRevenue = round2(totalRevenue); totalNetProfit = round2(totalNetProfit);
  let trendDeltaPercent: number | null = null;
  if (points.length >= 2) {
    const mid = Math.floor(points.length / 2);
    const firstAvg = points.slice(0, mid).reduce((a, p) => a + p.netProfit, 0) / mid;
    const secondAvg = points.slice(mid).reduce((a, p) => a + p.netProfit, 0) / (points.length - mid);
    const baseline = Math.abs(firstAvg);
    trendDeltaPercent = baseline >= 1 ? round2(((secondAvg - firstAvg) / baseline) * 100) : secondAvg !== firstAvg ? (secondAvg > firstAvg ? 100 : -100) : 0;
  }

  return {
    points, totalAdSpend, totalRevenue, totalNetProfit,
    blendedRoas: totalAdSpend > 0 ? round2(totalRevenue / totalAdSpend) : null,
    profitableDays, totalDays: points.length, trendDeltaPercent,
  };
}

export function normalizeDailyAdEntries(entries: DailyAdPerformanceEntry[]): DailyAdPerformanceEntry[] {
  const byDate = new Map<string, DailyAdPerformanceEntry>();
  for (const row of entries) {
    const cleanDate = typeof row.date === 'string' ? row.date.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) continue;
    byDate.set(cleanDate, {
      id: row.id || `ad-${cleanDate}`, date: cleanDate,
      adSpend: round2(nonNeg(Number(row.adSpend))),
      attributedRevenue: round2(nonNeg(Number(row.attributedRevenue))),
    });
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

const parseIsoUtcMs = (isoDate: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

const addDaysToIsoDate = (isoDate: string, days: number): string => {
  const baseMs = parseIsoUtcMs(isoDate);
  if (baseMs === null) return isoDate;
  const t = new Date(baseMs + days * 86_400_000);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
};

function fitLinearTrend(xs: number[], ys: number[]) {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return { slope: 0, intercept: ys[0] ?? 0, residualStd: 0 };
  const meanX = xs.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const meanY = ys.slice(0, n).reduce((a, b) => a + b, 0) / n;
  let cov = 0, varX = 0;
  for (let i = 0; i < n; i += 1) { const dx = xs[i] - meanX; cov += dx * (ys[i] - meanY); varX += dx * dx; }
  const slope = varX > 1e-9 ? cov / varX : 0;
  const intercept = meanY - slope * meanX;
  let rss = 0;
  for (let i = 0; i < n; i += 1) { const diff = ys[i] - (intercept + slope * xs[i]); rss += diff * diff; }
  return { slope, intercept, residualStd: Math.sqrt(rss / Math.max(1, n - 2)) };
}

export function compute30DayProfitProjection(points: ComputedDailyPerformancePoint[], horizonDays = 30): ProfitabilityProjection30Day {
  const cleanHorizon = Math.max(1, Math.min(90, Math.floor(horizonDays)));
  if (points.length < 2) {
    return {
      hasProjection: false, horizonDays: cleanHorizon, anchorDate: points[0]?.date ?? null,
      anchorNetProfit: points[0]?.netProfit ?? 0, anchorRoas: points[0]?.roas ?? null,
      dailyProfitSlope: 0, dailyRoasSlope: 0, projected30DayNetProfit: 0,
      day30NetProfit: points[0]?.netProfit ?? 0, day30Roas: points[0]?.roas ?? null, trajectory: 'flat', points: [],
    };
  }

  const firstMs = parseIsoUtcMs(points[0].date);
  const xs = points.map((p, i) => {
    const ms = parseIsoUtcMs(p.date);
    return firstMs !== null && ms !== null ? (ms - firstMs) / 86_400_000 : i;
  });
  const profitFit = fitLinearTrend(xs, points.map((p) => p.netProfit));
  const roasXs: number[] = [], roasYs: number[] = [];
  points.forEach((p, idx) => { if (p.roas !== null && Number.isFinite(p.roas)) { roasXs.push(xs[idx]); roasYs.push(p.roas); } });
  const roasFit = roasXs.length >= 2 ? fitLinearTrend(roasXs, roasYs) : { slope: 0, intercept: roasYs[0] ?? 0, residualStd: 0 };

  const last = points[points.length - 1];
  const anchorNetProfit = last.netProfit;
  const anchorRoas = last.roas ?? (roasYs.length > 0 ? roasYs[roasYs.length - 1] : null);
  const baseBand = Math.max(profitFit.residualStd * 0.9, Math.abs(profitFit.slope) * 1.4, Math.max(4, Math.abs(anchorNetProfit) * 0.08));

  const projectedPoints: ProjectedDailyPerformancePoint[] = [];
  let cumulativeNetProfit = 0;
  for (let d = 1; d <= cleanHorizon; d += 1) {
    const dampedDays = (PROJECTION_DAMPING_PHI * (1 - Math.pow(PROJECTION_DAMPING_PHI, d))) / (1 - PROJECTION_DAMPING_PHI);
    const projectedNetProfit = round2(anchorNetProfit + profitFit.slope * dampedDays);
    const spread = round2(baseBand * Math.sqrt(d / cleanHorizon) * 1.25);
    const isoDate = addDaysToIsoDate(last.date, d);
    cumulativeNetProfit += projectedNetProfit;
    projectedPoints.push({
      dayOffset: d, date: isoDate, shortLabel: formatShortDateLabel(isoDate), projectedNetProfit,
      lowerNetProfit: round2(projectedNetProfit - spread), upperNetProfit: round2(projectedNetProfit + spread),
      projectedRoas: anchorRoas !== null ? round2(Math.max(0, anchorRoas + roasFit.slope * dampedDays)) : null,
      isProfitable: projectedNetProfit >= 0,
    });
  }

  const finalPoint = projectedPoints[projectedPoints.length - 1];
  const roundedSlope = round2(profitFit.slope);
  return {
    hasProjection: true, horizonDays: cleanHorizon, anchorDate: last.date, anchorNetProfit, anchorRoas,
    dailyProfitSlope: roundedSlope, dailyRoasSlope: round2(roasFit.slope),
    projected30DayNetProfit: round2(cumulativeNetProfit), day30NetProfit: finalPoint.projectedNetProfit,
    day30Roas: finalPoint.projectedRoas,
    trajectory: roundedSlope > 0.15 ? 'upward' : roundedSlope < -0.15 ? 'downward' : 'flat',
    points: projectedPoints,
  };
}

export function formatCurrencyUsd(value: number, showPlusSign = false): string {
  const abs = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return value < 0 ? `-$${abs}` : showPlusSign && value > 0 ? `+$${abs}` : `$${abs}`;
}

export interface TrendRadarSignalInput {
  id: string;
  title: string;
  platform: 'etsy' | 'pinterest' | 'both';
  momentum: 'peak' | 'rising' | 'emerging';
  summary?: string;
  keywords?: string[];
  searchVolumeGrowthPercent?: number;
  detectedAt?: string | null;
  source?: 'radar' | 'project_tip';
}

export interface RoasTrendOpportunityWindow {
  id: string;
  trendId: string;
  trendTitle: string;
  platform: 'etsy' | 'pinterest' | 'both';
  momentum: 'peak' | 'rising' | 'emerging';
  searchVolumeGrowthPercent: number;
  label: 'Trend Fırsatı';
  badgeText: string;
  zone: 'historical' | 'projection';
  startDate: string;
  endDate: string;
  periodLabel: string;
  startIndex: number;
  endIndex: number;
  peakIndex: number;
  source: 'radar' | 'project_tip';
  keywords: string[];
}

const stableHashInt = (input: string) => {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) { h ^= input.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h >>> 0);
};
const extractIsoDatePart = (isoLike?: string | null) => (typeof isoLike === 'string' ? /^(\d{4}-\d{2}-\d{2})/.exec(isoLike.trim())?.[1] ?? null : null);
const momentumRank = (m: TrendRadarSignalInput['momentum']) => (m === 'peak' ? 3 : m === 'rising' ? 2 : 1);
const rangesOverlap = (a0: number, a1: number, b0: number, b1: number, pad = 0) => a0 <= b1 + pad && b0 <= a1 + pad;

export function deriveTrendVolumeGrowthPercent(
  signal: Pick<TrendRadarSignalInput, 'id' | 'title' | 'momentum' | 'summary' | 'searchVolumeGrowthPercent'>
): number {
  if (typeof signal.searchVolumeGrowthPercent === 'number' && Number.isFinite(signal.searchVolumeGrowthPercent)) {
    return Math.round(Math.max(-50, Math.min(300, signal.searchVolumeGrowthPercent)));
  }
  const corpus = `${signal.title ?? ''} ${signal.summary ?? ''}`;
  for (const rx of [/\+\s*%\s*(\d{1,3})/, /\+\s*(\d{1,3})\s*%/, /%\s*(\d{1,3})\s*(?:artış|büyüme|yükseliş)/i, /(\d{1,3})\s*%\s*(?:artış|büyüme|yükseliş|growth|surge|increase|lift)/i]) {
    const parsed = Number(rx.exec(corpus)?.[1]);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 300) return Math.round(parsed);
  }
  const h = stableHashInt(`${signal.id || ''}|${signal.title || ''}`.trim().toLowerCase());
  return signal.momentum === 'peak' ? 32 + (h % 15) : signal.momentum === 'rising' ? 21 + (h % 11) : 10 + (h % 9);
}

export function buildTrendSignalsFromRadarAndProject(
  bulletin: { scannedAt?: string | null; trends?: Array<Omit<TrendRadarSignalInput, 'detectedAt' | 'source'>> } | null | undefined,
  projectTrendTips: Array<Omit<TrendRadarSignalInput, 'detectedAt' | 'source'> & { attachedAt?: string }> = []
): TrendRadarSignalInput[] {
  const signals: TrendRadarSignalInput[] = [];
  for (const tip of projectTrendTips) {
    if (tip?.title?.trim()) signals.push({ ...tip, detectedAt: tip.attachedAt ?? null, source: 'project_tip' });
  }
  for (const item of bulletin?.trends ?? []) {
    if (item?.title?.trim()) signals.push({ ...item, detectedAt: bulletin?.scannedAt ?? null, source: 'radar' });
  }
  return signals;
}

export function computeRoasTrendOpportunities(params: {
  points: ComputedDailyPerformancePoint[];
  projection: ProfitabilityProjection30Day | null;
  projectionVisible: boolean;
  trendSignals: TrendRadarSignalInput[];
  thresholdPercent?: number;
  maxWindows?: number;
}): RoasTrendOpportunityWindow[] {
  const { points, projection, projectionVisible, trendSignals, thresholdPercent = TREND_OPPORTUNITY_GROWTH_THRESHOLD, maxWindows = 3 } = params;
  if (!points.length || !trendSignals.length || maxWindows <= 0) return [];

  const deduped = new Map<string, { signal: TrendRadarSignalInput; growth: number; hasExplicit: boolean }>();
  for (const signal of trendSignals) {
    const key = signal.title.trim().toLowerCase();
    if (!key) continue;
    const growth = deriveTrendVolumeGrowthPercent(signal);
    const hasExplicit = typeof signal.searchVolumeGrowthPercent === 'number';
    const ex = deduped.get(key);
    if (!ex || (hasExplicit && !ex.hasExplicit) || (hasExplicit === ex.hasExplicit && growth > ex.growth)) {
      deduped.set(key, { signal, growth, hasExplicit });
    }
  }

  const qualifying = Array.from(deduped.values())
    .filter((e) => e.growth >= thresholdPercent)
    .sort((a, b) => (b.growth - a.growth) || (momentumRank(b.signal.momentum) - momentumRank(a.signal.momentum)) || a.signal.title.localeCompare(b.signal.title))
    .slice(0, maxWindows);
  if (!qualifying.length) return [];

  const firstHistDate = points[0].date;
  const lastHistDate = points[points.length - 1].date;
  const anchorMs = parseIsoUtcMs(projection?.anchorDate ?? lastHistDate);
  const canUseProjection = projectionVisible && Boolean(projection?.hasProjection) && (projection?.points.length ?? 0) >= 3;
  const horizonDays = projection?.points.length ?? 0;
  const usedHist: Array<[number, number]> = [];
  const usedProj: Array<[number, number]> = [];
  const windows: RoasTrendOpportunityWindow[] = [];

  const makeWindow = (
    idx: number, signal: TrendRadarSignalInput, growth: number, zone: 'historical' | 'projection',
    startDate: string, endDate: string, periodLabel: string, startIndex: number, endIndex: number, peakIndex: number
  ): RoasTrendOpportunityWindow => ({
    id: `opp-${signal.id}-${idx}`, trendId: signal.id, trendTitle: signal.title, platform: signal.platform,
    momentum: signal.momentum, searchVolumeGrowthPercent: growth, label: 'Trend Fırsatı',
    badgeText: `Trend Fırsatı · +%${growth}`, zone, startDate, endDate, periodLabel,
    startIndex, endIndex, peakIndex, source: signal.source ?? 'radar', keywords: signal.keywords?.slice(0, 4) ?? [],
  });

  for (let idx = 0; idx < qualifying.length; idx += 1) {
    const { signal, growth } = qualifying[idx];
    const detectedDate = extractIsoDatePart(signal.detectedAt);
    const detectedMs = detectedDate ? parseIsoUtcMs(detectedDate) : null;

    if (detectedDate && detectedDate >= firstHistDate && detectedDate <= lastHistDate && detectedMs !== null) {
      let nearestIdx = 0, minDiff = Number.POSITIVE_INFINITY;
      points.forEach((p, i) => {
        const pMs = parseIsoUtcMs(p.date);
        const diff = pMs !== null ? Math.abs(pMs - detectedMs) : Math.abs(i - nearestIdx);
        if (diff < minDiff) { minDiff = diff; nearestIdx = i; }
      });
      let sIdx = Math.max(0, nearestIdx - 1), eIdx = Math.min(points.length - 1, nearestIdx + 1);
      if (sIdx === eIdx && points.length >= 2) { if (eIdx < points.length - 1) eIdx += 1; else sIdx = Math.max(0, sIdx - 1); }
      if (!usedHist.some(([s, e]) => rangesOverlap(sIdx, eIdx, s, e, 0))) {
        usedHist.push([sIdx, eIdx]);
        const sDate = points[sIdx].date, eDate = points[eIdx].date;
        windows.push(makeWindow(idx, signal, growth, 'historical', sDate, eDate, sDate === eDate ? formatShortDateLabel(sDate) : `${formatShortDateLabel(sDate)} – ${formatShortDateLabel(eDate)}`, sIdx, eIdx, nearestIdx));
        continue;
      }
    }

    if (canUseProjection && projection && (!detectedDate || detectedDate > lastHistDate)) {
      const rawDelta = detectedMs !== null && anchorMs !== null ? Math.round((detectedMs - anchorMs) / 86_400_000) : null;
      const defaultCenters = [4, 15, 25];
      let startDay: number, endDay: number, peakDay: number;
      if (rawDelta !== null && rawDelta >= 1 && rawDelta <= horizonDays) {
        endDay = Math.min(horizonDays, Math.max(1, rawDelta - 1) + 6);
        startDay = Math.max(1, endDay - 6);
        peakDay = Math.min(endDay, Math.max(startDay, rawDelta));
      } else {
        const center = Math.min(horizonDays - 3, Math.max(4, defaultCenters[idx] ?? 4 + idx * 10));
        startDay = Math.max(1, center - 3);
        endDay = Math.min(horizonDays, startDay + 6);
        peakDay = Math.round((startDay + endDay) / 2);
      }
      for (let a = 0; a < 4 && usedProj.some(([s, e]) => rangesOverlap(startDay, endDay, s, e, 2)); a += 1) {
        startDay = usedProj.reduce((acc, [, e]) => Math.max(acc, e), 0) + 3;
        endDay = Math.min(horizonDays, startDay + 6);
        peakDay = Math.min(endDay, Math.round((startDay + endDay) / 2));
      }
      if (startDay <= horizonDays - 2 && endDay <= horizonDays && !usedProj.some(([s, e]) => rangesOverlap(startDay, endDay, s, e, 1))) {
        usedProj.push([startDay, endDay]);
        const sPt = projection.points[startDay - 1], ePt = projection.points[endDay - 1];
        windows.push(makeWindow(idx, signal, growth, 'projection', sPt.date, ePt.date, `${sPt.shortLabel} – ${ePt.shortLabel}`, startDay, endDay, peakDay));
        continue;
      }
    }

    const candidateEnd = points.length - 1 - usedHist.length * 3;
    const candidateStart = Math.max(0, candidateEnd - 2);
    if (candidateEnd >= 0 && !usedHist.some(([s, e]) => rangesOverlap(candidateStart, candidateEnd, s, e, 0))) {
      usedHist.push([candidateStart, candidateEnd]);
      const sDate = points[candidateStart].date, eDate = points[candidateEnd].date;
      windows.push(makeWindow(idx, signal, growth, 'historical', sDate, eDate, sDate === eDate ? formatShortDateLabel(sDate) : `${formatShortDateLabel(sDate)} – ${formatShortDateLabel(eDate)}`, candidateStart, candidateEnd, Math.round((candidateStart + candidateEnd) / 2)));
    }
  }
  return windows;
}
