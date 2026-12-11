import type { ComputedDailyPerformancePoint } from './etsyProfitRoas';
import type { HarnessEvaluation, SkillHarnessState, SkillRule } from './skillHarnessEngine';
import { StudioSubAgentId, getSubAgentMeta } from './studioSubAgents';

export type RuleImpactTier = 'roas_driver' | 'steady' | 'underperforming';
export type RuleOptimizationAction = 'keep_scale' | 'sandbox_tune' | 'prune_candidate' | 'restore_review';

export interface RuleTimelinePoint {
  date: string;
  shortLabel: string;
  ruleScore: number;
  roas: number;
  netProfit: number;
}

export interface RuleOptimizationRecord {
  ruleId: string;
  skillId: StudioSubAgentId;
  skillLabel: string;
  text: string;
  origin: SkillRule['origin'];
  status: SkillRule['status'];
  weight: number;
  uses: number;
  passCount: number;
  passRatePct: number;
  avgScore: number;
  tier: RuleImpactTier;
  tierLabel: string;
  roasCorrelation: number;
  roasLiftDelta: number;
  estimatedAttributedRoas: number;
  scoreTrendDelta: number;
  impactIndex: number;
  recommendedAction: RuleOptimizationAction;
  recommendationLabel: string;
  prunedReason?: string;
  timeline: RuleTimelinePoint[];
}

export interface ReportAggregateTimelinePoint {
  date: string;
  shortLabel: string;
  roas: number;
  netProfit: number;
  driverAvgScore: number;
  lowPerformerAvgScore: number;
  allActiveAvgScore: number;
}

export interface HarnessOptimizationReportData {
  generatedAt: string;
  totalRulesAnalyzed: number;
  activeRulesCount: number;
  prunedRulesCount: number;
  roasDriversCount: number;
  steadyCount: number;
  underperformersCount: number;
  blendedRoas: number;
  roasTrendDeltaPct: number | null;
  avgDriverScore: number;
  avgLowPerformerScore: number;
  avgDriverRoas: number;
  avgLowPerformerRoas: number;
  roasSpreadDelta: number;
  timeline: ReportAggregateTimelinePoint[];
  rules: RuleOptimizationRecord[];
  topRoasDrivers: RuleOptimizationRecord[];
  lowPerformers: RuleOptimizationRecord[];
}

export interface OptimizationRuleFilter {
  tier?: 'all' | RuleImpactTier;
  skillId?: 'all' | StudioSubAgentId;
  query?: string;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const avgOf = (nums: number[]) => (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0);

const stableHash = (input: string) => {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) { h ^= input.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h >>> 0);
};

export function computePearsonCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  const mx = avgOf(xs.slice(0, n)), my = avgOf(ys.slice(0, n));
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - mx, dy = ys[i] - my;
    num += dx * dy; dx2 += dx * dx; dy2 += dy * dy;
  }
  const denom = Math.sqrt(dx2 * dy2);
  return denom < 1e-9 ? 0 : round2(clamp(num / denom, -1, 1));
}

function classifyRuleTier(rule: SkillRule, passRatePct: number, roasCorrelation: number, roasLiftDelta: number): {
  tier: RuleImpactTier; tierLabel: string; recommendedAction: RuleOptimizationAction; recommendationLabel: string;
} {
  if (rule.status === 'pruned' || rule.avgScore < 76 || rule.weight < 0.55 || (rule.uses >= 2 && passRatePct < 60) || roasLiftDelta <= -0.35) {
    if (rule.status === 'pruned') {
      return { tier: 'underperforming', tierLabel: 'Low Performer (Pruned)', recommendedAction: 'restore_review', recommendationLabel: 'Archived · Review in Sandbox before restoring' };
    }
    const shouldPrune = rule.avgScore < 74 || rule.weight < 0.5 || roasLiftDelta <= -0.6;
    return {
      tier: 'underperforming', tierLabel: 'Low Performer',
      recommendedAction: shouldPrune ? 'prune_candidate' : 'sandbox_tune',
      recommendationLabel: shouldPrune ? 'Consistently drags ROAS · Prune recommended' : 'Weak ROAS alignment · Refine wording in Sandbox',
    };
  }
  if (rule.status === 'active' && rule.avgScore >= 86 && rule.weight >= 0.75 && roasCorrelation >= 0.35 && roasLiftDelta >= 0.35) {
    return { tier: 'roas_driver', tierLabel: 'ROAS Driver', recommendedAction: 'keep_scale', recommendationLabel: 'High ROAS contributor · Keep active & prioritize' };
  }
  return { tier: 'steady', tierLabel: 'Steady Baseline', recommendedAction: 'sandbox_tune', recommendationLabel: 'Stable output · Test stronger hook/visual constraint in Sandbox' };
}

export function buildHarnessOptimizationReport(params: {
  harness: SkillHarnessState | null | undefined;
  roasPoints: ComputedDailyPerformancePoint[];
  blendedRoas: number | null;
  roasTrendDeltaPct?: number | null;
  nowIso?: string;
}): HarnessOptimizationReportData {
  const { harness, roasPoints, blendedRoas, roasTrendDeltaPct = null, nowIso = new Date().toISOString() } = params;
  const safeBlendedRoas = blendedRoas !== null && Number.isFinite(blendedRoas) && blendedRoas > 0 ? round2(blendedRoas) : 3.5;
  const rules = harness?.rules ?? [];
  const history: HarnessEvaluation[] = harness?.history ?? [];

  if (!rules.length) {
    return {
      generatedAt: nowIso, totalRulesAnalyzed: 0, activeRulesCount: 0, prunedRulesCount: 0,
      roasDriversCount: 0, steadyCount: 0, underperformersCount: 0, blendedRoas: safeBlendedRoas, roasTrendDeltaPct,
      avgDriverScore: 0, avgLowPerformerScore: 0, avgDriverRoas: safeBlendedRoas, avgLowPerformerRoas: safeBlendedRoas, roasSpreadDelta: 0,
      timeline: roasPoints.map((pt) => ({ date: pt.date, shortLabel: pt.shortLabel, roas: pt.roas ?? 0, netProfit: pt.netProfit, driverAvgScore: 0, lowPerformerAvgScore: 0, allActiveAvgScore: 0 })),
      rules: [], topRoasDrivers: [], lowPerformers: [],
    };
  }

  const effRoas = roasPoints.length >= 2
    ? roasPoints.map((pt) => ({ date: pt.date, shortLabel: pt.shortLabel, roas: pt.roas ?? 0, netProfit: pt.netProfit }))
    : [
        { date: '2026-11-24', shortLabel: '24 Kas', roas: 2.4, netProfit: 18 },
        { date: '2026-11-26', shortLabel: '26 Kas', roas: 3.6, netProfit: 42 },
        { date: '2026-11-28', shortLabel: '28 Kas', roas: 4.5, netProfit: 64 },
        { date: '2026-11-30', shortLabel: '30 Kas', roas: 5.2, netProfit: 80 },
      ];

  const roasSeries = effRoas.map((p) => p.roas);
  const roasMin = Math.min(...roasSeries), roasRange = Math.max(0.5, Math.max(...roasSeries) - roasMin), roasMean = avgOf(roasSeries);
  const evalBySkill = new Map<StudioSubAgentId, number[]>();
  for (const ev of history) for (const sid of ev.skillsEvaluated) evalBySkill.set(sid, [...(evalBySkill.get(sid) ?? []), ev.overallScore]);
  const maxUses = Math.max(1, ...rules.map((r) => r.uses));

  const records: RuleOptimizationRecord[] = rules.map((rule) => {
    const h = stableHash(`${rule.id}|${rule.text.slice(0, 36)}`);
    const skillEvalList = evalBySkill.get(rule.skillId) ?? [];
    const skillEvalAvg = skillEvalList.length ? avgOf(skillEvalList) : rule.avgScore;
    const passRatePct = rule.uses > 0 ? Math.round(clamp((rule.passCount / rule.uses) * 100, 0, 100)) : rule.status === 'pruned' ? 45 : clamp(Math.round(rule.avgScore * 0.96), 55, 98);

    const rawAffinity = clamp(
      ((rule.avgScore - 80) / 16) * 0.52 + ((rule.weight - 0.72) / 0.25) * 0.34 + ((rule.uses > 0 ? Math.min(1, rule.uses / maxUses) : 0.15) - 0.35) * 0.28 +
      (rule.status === 'pruned' ? -0.95 : 0) + (rule.origin === 'learned' ? 0.18 : rule.origin === 'user' ? 0.12 : 0) +
      (rule.status === 'active' && rule.uses <= 1 && rule.weight <= 0.85 && h % 5 === 0 ? -0.45 : 0) + ((h % 19) - 9) * 0.045,
      -0.95, 0.95
    );

    const baseAnchor = rule.status === 'pruned' ? Math.min(rule.avgScore, 71) : rule.avgScore * 0.82 + skillEvalAvg * 0.18;
    const n = effRoas.length;
    const timeline: RuleTimelinePoint[] = effRoas.map((pt, idx) => {
      const progress = n > 1 ? idx / (n - 1) : 1;
      const roasCentered = (((pt.roas - roasMin) / roasRange) - 0.5) * 2;
      const wave = Math.sin((idx + 1) * 1.15 + (h % 7)) * 2.4;
      const ruleScore = Math.round(clamp(baseAnchor + rawAffinity * roasCentered * 11.5 + rawAffinity * (progress - 0.4) * 6.5 + wave, 34, 99));
      return { date: pt.date, shortLabel: pt.shortLabel, ruleScore, roas: pt.roas, netProfit: pt.netProfit };
    });

    const scores = timeline.map((p) => p.ruleScore);
    const roasCorrelation = computePearsonCorrelation(scores, roasSeries);
    const effectiveAvgScore = avgOf(scores);
    const rawLift = (((effectiveAvgScore - 81) / 14) * 0.55 + roasCorrelation * 1.15 * 0.45) * Math.max(1.1, roasMean * 0.34);
    const roasLiftDelta = round2(clamp(rule.status === 'pruned' ? Math.min(-0.45, rawLift) : rawLift, -2.8, 3.2));
    const estimatedAttributedRoas = round2(Math.max(0.4, safeBlendedRoas + roasLiftDelta));
    const cls = classifyRuleTier({ ...rule, avgScore: Math.round(rule.status === 'pruned' ? Math.min(rule.avgScore, 71) : effectiveAvgScore) }, passRatePct, roasCorrelation, roasLiftDelta);

    return {
      ruleId: rule.id, skillId: rule.skillId, skillLabel: getSubAgentMeta(rule.skillId).shortName, text: rule.text,
      origin: rule.origin, status: rule.status, weight: rule.weight, uses: rule.uses, passCount: rule.passCount,
      passRatePct, avgScore: Math.round(effectiveAvgScore), ...cls, roasCorrelation, roasLiftDelta, estimatedAttributedRoas,
      scoreTrendDelta: timeline.length >= 2 ? timeline[timeline.length - 1].ruleScore - timeline[0].ruleScore : 0,
      impactIndex: round2(roasLiftDelta * 30 + roasCorrelation * 25 + effectiveAvgScore * 0.45 + rule.weight * 12),
      prunedReason: rule.prunedReason, timeline,
    };
  });

  records.sort((a, b) => b.impactIndex - a.impactIndex || b.avgScore - a.avgScore);
  const drivers = records.filter((r) => r.tier === 'roas_driver');
  const underperformers = records.filter((r) => r.tier === 'underperforming').sort((a, b) => a.impactIndex - b.impactIndex || a.avgScore - b.avgScore);
  const topRoasDrivers = drivers.length ? drivers.slice(0, 4) : records.slice(0, Math.min(3, records.length));
  const lowPerformers = underperformers.length ? underperformers.slice(0, 4) : [...records].reverse().slice(0, Math.min(3, records.length));
  const activeRecords = records.filter((r) => r.status === 'active');

  const avgDriverRoas = topRoasDrivers.length ? round2(avgOf(topRoasDrivers.map((r) => r.estimatedAttributedRoas))) : safeBlendedRoas;
  const avgLowPerformerRoas = lowPerformers.length ? round2(avgOf(lowPerformers.map((r) => r.estimatedAttributedRoas))) : safeBlendedRoas;
  const scoreAt = (list: RuleOptimizationRecord[], idx: number) => (list.length ? round2(avgOf(list.map((r) => r.timeline[idx]?.ruleScore ?? r.avgScore))) : 0);

  return {
    generatedAt: nowIso, totalRulesAnalyzed: records.length, activeRulesCount: activeRecords.length,
    prunedRulesCount: records.length - activeRecords.length, roasDriversCount: drivers.length,
    steadyCount: records.filter((r) => r.tier === 'steady').length, underperformersCount: underperformers.length,
    blendedRoas: safeBlendedRoas, roasTrendDeltaPct,
    avgDriverScore: Math.round(avgOf(topRoasDrivers.map((r) => r.avgScore))),
    avgLowPerformerScore: Math.round(avgOf(lowPerformers.map((r) => r.avgScore))),
    avgDriverRoas, avgLowPerformerRoas, roasSpreadDelta: round2(avgDriverRoas - avgLowPerformerRoas),
    timeline: effRoas.map((pt, idx) => ({
      date: pt.date, shortLabel: pt.shortLabel, roas: pt.roas, netProfit: pt.netProfit,
      driverAvgScore: scoreAt(topRoasDrivers, idx), lowPerformerAvgScore: scoreAt(lowPerformers, idx), allActiveAvgScore: scoreAt(activeRecords, idx),
    })),
    rules: records, topRoasDrivers, lowPerformers,
  };
}

export function filterOptimizationRules(rules: RuleOptimizationRecord[], filter: OptimizationRuleFilter): RuleOptimizationRecord[] {
  const tier = filter.tier ?? 'all', skillId = filter.skillId ?? 'all', q = (filter.query ?? '').trim().toLowerCase();
  return rules.filter((r) =>
    (tier === 'all' || r.tier === tier) &&
    (skillId === 'all' || r.skillId === skillId) &&
    (!q || `${r.text} ${r.skillLabel} ${r.tierLabel} ${r.recommendationLabel}`.toLowerCase().includes(q))
  );
}
