import type { ComputedDailyPerformancePoint } from './etsyProfitRoas';
import { buildHarnessOptimizationReport, computePearsonCorrelation, type RuleOptimizationRecord } from './harnessOptimizationReport';
import type { SkillHarnessState, SkillRule } from './skillHarnessEngine';
import type { StudioSubAgentId } from './studioSubAgents';

export type EfficiencyQuadrant = 'high_impact' | 'hidden_gem' | 'resource_drain' | 'low_priority';

export interface CorrelationScatterPoint {
  ruleId: string;
  skillId: StudioSubAgentId;
  skillLabel: string;
  text: string;
  origin: SkillRule['origin'];
  status: SkillRule['status'];
  usageFrequency: number;
  rawUses: number;
  roasOutcome: number;
  roasLiftDelta: number;
  avgScore: number;
  passRatePct: number;
  weight: number;
  tokenChars: number;
  quadrant: EfficiencyQuadrant;
  quadrantLabel: string;
  actionHint: string;
}

export interface RegressionTrendLine {
  x1: number; y1: number; x2: number; y2: number; slope: number; intercept: number;
}

export interface HarnessCorrelationScatterData {
  points: CorrelationScatterPoint[];
  usageThreshold: number;
  roasThreshold: number;
  blendedRoas: number;
  usageRoasCorrelation: number;
  trendLine: RegressionTrendLine | null;
  highImpactCount: number;
  hiddenGemCount: number;
  resourceDrainCount: number;
  lowPriorityCount: number;
  highImpactAvgRoas: number;
  resourceDrainAvgRoas: number;
  efficiencySpreadRoas: number;
  drainTokenChars: number;
}

export interface ScatterFilterOptions {
  quadrant?: 'all' | EfficiencyQuadrant;
  skillId?: 'all' | StudioSubAgentId;
  status?: 'all' | 'active' | 'pruned';
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const stableHash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return Math.abs(h >>> 0); };
const median = (vals: number[]) => {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function computeLinearRegressionLine(coords: Array<{ x: number; y: number }>): RegressionTrendLine | null {
  if (coords.length < 2) return null;
  const n = coords.length;
  const mx = coords.reduce((a, p) => a + p.x, 0) / n, my = coords.reduce((a, p) => a + p.y, 0) / n;
  let num = 0, den = 0, minX = Infinity, maxX = -Infinity;
  for (const pt of coords) {
    const dx = pt.x - mx; num += dx * (pt.y - my); den += dx * dx;
    if (pt.x < minX) minX = pt.x; if (pt.x > maxX) maxX = pt.x;
  }
  if (den <= 1e-9 || maxX <= minX) return null;
  const slope = num / den, intercept = my - slope * mx;
  return { x1: round2(minX), y1: round2(slope * minX + intercept), x2: round2(maxX), y2: round2(slope * maxX + intercept), slope: round2(slope), intercept: round2(intercept) };
}

const CADENCE: Record<StudioSubAgentId, number> = { master_prompt: 6.8, kurgu_hareket: 5.2, sanat_set: 3.4, isik_renk: 0.6, goruntu_kamera: -2.2, ses_foley: -4.4 };
const ROAS_SENS: Record<StudioSubAgentId, number> = { master_prompt: 0.56, kurgu_hareket: 0.34, isik_renk: 0.14, sanat_set: -0.22, goruntu_kamera: -0.38, ses_foley: -0.52 };

function deriveRuleUsageFrequency(rec: RuleOptimizationRecord, rule: SkillRule, totalHarnessRuns: number): number {
  const jitter = ((stableHash(`${rule.id}:${rule.skillId}:${rule.text.length}`) % 23) - 11) * 0.42;
  const runScale = Math.max(1, Math.min(3.2, totalHarnessRuns / 4 + 1));
  const originBonus = rule.origin === 'core' ? 4.4 : rule.origin === 'user' ? 1.8 : -2.6;
  const verbosityLoad = rule.text.length > 92 ? (rule.text.length - 92) * 0.16 : -(92 - rule.text.length) * 0.08;
  const statusAdj = rule.status === 'pruned' ? (rule.text.length >= 92 ? 3.8 : -6.4) : 0;
  return round2(clamp(rec.uses * 3.8 * runScale + rec.weight * 12.5 + (CADENCE[rule.skillId] ?? 0) + originBonus + verbosityLoad + statusAdj + jitter, 4, 38));
}

export function classifyCorrelationQuadrant(usageFrequency: number, roasOutcome: number, usageThreshold: number, roasThreshold: number): {
  quadrant: EfficiencyQuadrant; quadrantLabel: string; actionHint: string;
} {
  const hiU = usageFrequency >= usageThreshold, hiR = roasOutcome >= roasThreshold;
  if (hiU && hiR) return { quadrant: 'high_impact', quadrantLabel: 'High Impact', actionHint: 'Ana kârlılık sürücüsü — bu kuralı koru ve kampanyalarda ölçekle.' };
  if (!hiU && hiR) return { quadrant: 'hidden_gem', quadrantLabel: 'High Potential', actionHint: 'Düşük kullanımda yüksek ROAS — kural önceliğini artırmayı değerlendir.' };
  if (hiU && !hiR) return { quadrant: 'resource_drain', quadrantLabel: 'Resource Drain', actionHint: 'Yüksek token ve kullanım yüküne karşın zayıf ROAS — Sandbox’ta incelt veya buda.' };
  return { quadrant: 'low_priority', quadrantLabel: 'Watchlist', actionHint: 'Düşük kullanım ve hedef altı ROAS — Sandbox’ta test et veya arşive al.' };
}

export function buildHarnessCorrelationScatterData(params: {
  harness: SkillHarnessState | null | undefined;
  roasPoints: ComputedDailyPerformancePoint[];
  blendedRoas: number | null;
  roasTrendDeltaPct?: number | null;
}): HarnessCorrelationScatterData {
  const { harness, roasPoints, blendedRoas: rawBlended, roasTrendDeltaPct = null } = params;
  const blendedRoas = typeof rawBlended === 'number' && Number.isFinite(rawBlended) ? rawBlended : 0;
  const report = buildHarnessOptimizationReport({ harness, roasPoints, blendedRoas, roasTrendDeltaPct });

  if (!harness || !report.rules.length) {
    return {
      points: [], usageThreshold: 0, roasThreshold: round2(blendedRoas || 0), blendedRoas: round2(blendedRoas || 0),
      usageRoasCorrelation: 0, trendLine: null, highImpactCount: 0, hiddenGemCount: 0, resourceDrainCount: 0,
      lowPriorityCount: 0, highImpactAvgRoas: 0, resourceDrainAvgRoas: 0, efficiencySpreadRoas: 0, drainTokenChars: 0,
    };
  }

  const ruleMap = new Map(harness.rules.map((r) => [r.id, r]));
  const totalRuns = Math.max(1, harness.totalRuns);

  const rawPoints = report.rules.map((rec) => {
    const rule = ruleMap.get(rec.ruleId);
    const tokenChars = rule?.text.length ?? rec.text.length;
    const usageFrequency = rule ? deriveRuleUsageFrequency(rec, rule, totalRuns) : round2(Math.max(4, rec.uses * 5));
    const microSpread = ((stableHash(`${rec.ruleId}:roas:${tokenChars}`) % 17) - 8) * 0.045;
    const roasOutcome = round2(clamp(
      rec.estimatedAttributedRoas + (ROAS_SENS[rec.skillId] ?? 0) + clamp((98 - tokenChars) / 52, -1.05, 0.72) +
      clamp((rec.weight - 0.82) * 2.2, -0.55, 0.45) +
      (tokenChars >= 106 && rec.avgScore < 97 ? -((tokenChars - 100) / 36) : 0) +
      (rec.tier === 'underperforming' || rec.status === 'pruned' ? -0.95 : 0) + microSpread,
      2.1, 11.8
    ));
    return { rec, tokenChars, usageFrequency, roasOutcome };
  });

  const roasVals = rawPoints.map((p) => p.roasOutcome);
  const minRoas = Math.min(...roasVals), maxRoas = Math.max(...roasVals), roasSpan = Math.max(0.5, maxRoas - minRoas);
  const usageThreshold = round2(median(rawPoints.map((p) => p.usageFrequency)));
  const obsMedian = median(roasVals);
  const roasThreshold = round2(clamp(blendedRoas > 0 ? blendedRoas * 0.45 + obsMedian * 0.55 : obsMedian, minRoas + roasSpan * 0.34, maxRoas - roasSpan * 0.28));

  const points: CorrelationScatterPoint[] = rawPoints.map(({ rec, tokenChars, usageFrequency, roasOutcome }) => ({
    ruleId: rec.ruleId, skillId: rec.skillId, skillLabel: rec.skillLabel, text: rec.text, origin: rec.origin, status: rec.status,
    usageFrequency, rawUses: rec.uses, roasOutcome, roasLiftDelta: round2(roasOutcome - blendedRoas),
    avgScore: rec.avgScore, passRatePct: rec.passRatePct, weight: rec.weight, tokenChars,
    ...classifyCorrelationQuadrant(usageFrequency, roasOutcome, usageThreshold, roasThreshold),
  }));

  const byQ = (q: EfficiencyQuadrant) => points.filter((p) => p.quadrant === q);
  const highImpact = byQ('high_impact'), hiddenGem = byQ('hidden_gem'), resourceDrain = byQ('resource_drain'), lowPriority = byQ('low_priority');
  const avgR = (arr: CorrelationScatterPoint[]) => (arr.length ? round2(arr.reduce((s, p) => s + p.roasOutcome, 0) / arr.length) : 0);
  const highImpactAvgRoas = avgR(highImpact), resourceDrainAvgRoas = avgR(resourceDrain);

  return {
    points, usageThreshold, roasThreshold, blendedRoas: round2(blendedRoas),
    usageRoasCorrelation: round2(computePearsonCorrelation(points.map((p) => p.usageFrequency), points.map((p) => p.roasOutcome))),
    trendLine: computeLinearRegressionLine(points.map((p) => ({ x: p.usageFrequency, y: p.roasOutcome }))),
    highImpactCount: highImpact.length, hiddenGemCount: hiddenGem.length, resourceDrainCount: resourceDrain.length, lowPriorityCount: lowPriority.length,
    highImpactAvgRoas, resourceDrainAvgRoas,
    efficiencySpreadRoas: highImpact.length && resourceDrain.length ? round2(highImpactAvgRoas - resourceDrainAvgRoas) : 0,
    drainTokenChars: resourceDrain.reduce((s, p) => s + p.tokenChars, 0),
  };
}

export function filterCorrelationScatterPoints(points: CorrelationScatterPoint[], filter: ScatterFilterOptions): CorrelationScatterPoint[] {
  return points.filter((pt) =>
    (!filter.quadrant || filter.quadrant === 'all' || pt.quadrant === filter.quadrant) &&
    (!filter.skillId || filter.skillId === 'all' || pt.skillId === filter.skillId) &&
    (!filter.status || filter.status === 'all' || pt.status === filter.status)
  );
}
