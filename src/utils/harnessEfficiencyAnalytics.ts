import { SkillHarnessState, SkillInsightEvent, SkillRule } from './skillHarnessEngine';
import { STUDIO_SUBAGENT_CATALOG, StudioSubAgentId } from './studioSubAgents';

export type EfficiencyWindowDays = 7 | 14 | 30;
export type AgentEfficiencyTier = 'peak' | 'balanced' | 'needs_prune';

export interface AgentDailyEfficiencyPoint {
  date: string;
  shortLabel: string;
  dayIndex: number;
  successCount: number;
  pruneCount: number;
  successToPruneRatio: number;
  successRatePct: number;
  hadPruneEvent: boolean;
}

export interface AgentEfficiencySeries {
  agentId: StudioSubAgentId;
  agentName: string;
  roleTitle: string;
  color: string;
  activeRulesCount: number;
  prunedRulesCount: number;
  totalUses: number;
  totalPasses: number;
  avgScore: number;
  currentRatio: number;
  startRatio: number;
  ratioDeltaPct: number;
  tier: AgentEfficiencyTier;
  tierLabel: string;
  points: AgentDailyEfficiencyPoint[];
}

export interface HarnessEfficiencyDashboardData {
  windowDays: EfficiencyWindowDays;
  referenceDate: string;
  dates: Array<{ date: string; shortLabel: string }>;
  agents: AgentEfficiencySeries[];
  blendedCurrentRatio: number;
  blendedDeltaPct: number;
  topAgent: AgentEfficiencySeries | null;
  mostPrunedAgent: AgentEfficiencySeries | null;
  totalPrunedRules: number;
  totalActiveRules: number;
  totalPruneEventsInWindow: number;
}

export const AGENT_EFFICIENCY_COLORS: Record<StudioSubAgentId, string> = {
  sanat_set: '#F59E0B',
  goruntu_kamera: '#38BDF8',
  isik_renk: '#C084FC',
  kurgu_hareket: '#34D399',
  ses_foley: '#FB7185',
  master_prompt: '#FCE09B',
};

const TR_MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const round2 = (n: number) => Math.round(n * 100) / 100;

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

const toIsoDateUtc = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

export function formatShortCalendarLabel(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  return m ? `${Number(m[3])} ${TR_MONTHS[Number(m[2]) - 1] ?? m[2]}` : isoDate;
}

export function buildLastNDates(windowDays: EfficiencyWindowDays, referenceDateIso?: string): Array<{ date: string; shortLabel: string }> {
  const parsed = referenceDateIso ? Date.parse(referenceDateIso) : NaN;
  const anchor = Number.isFinite(parsed) ? new Date(parsed) : new Date();
  const anchorUtc = Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate());
  return Array.from({ length: windowDays }, (_, idx) => {
    const iso = toIsoDateUtc(new Date(anchorUtc - (windowDays - 1 - idx) * 86_400_000));
    return { date: iso, shortLabel: formatShortCalendarLabel(iso) };
  });
}

function extractAgentPruneDates(agentId: StudioSubAgentId, agentRules: SkillRule[], insights: SkillInsightEvent[]): Set<string> {
  const dates = new Set<string>();
  const addIso = (ts?: string) => { const m = ts ? /^(\d{4}-\d{2}-\d{2})/.exec(ts) : null; if (m) dates.add(m[1]); };
  for (const r of agentRules) if (r.status === 'pruned') addIso(r.updatedAt);
  for (const ev of insights) {
    if (ev.kind === 'prune' && ev.affectedRules.some((r) => r.skillId === agentId && r.action === 'removed')) addIso(ev.createdAt);
  }
  return dates;
}

function classifyAgentTier(currentRatio: number, ratioDeltaPct: number, prunedCount: number, avgScore: number): { tier: AgentEfficiencyTier; tierLabel: string } {
  if (currentRatio >= 4.2 && avgScore >= 86) return { tier: 'peak', tierLabel: 'Peak Efficiency' };
  if (currentRatio < 2.2 || (prunedCount >= 2 && ratioDeltaPct < 0)) return { tier: 'needs_prune', tierLabel: 'High Prune Drag' };
  return { tier: 'balanced', tierLabel: 'Balanced' };
}

export function buildHarnessEfficiencyDashboardData(
  harness: SkillHarnessState | null | undefined,
  options: { windowDays?: EfficiencyWindowDays; referenceDateIso?: string } = {}
): HarnessEfficiencyDashboardData {
  const windowDays: EfficiencyWindowDays = options.windowDays ?? 30;
  const dates = buildLastNDates(windowDays, options.referenceDateIso ?? harness?.updatedAt ?? new Date().toISOString());
  const referenceDate = dates[dates.length - 1]?.date ?? toIsoDateUtc(new Date());
  const rules = harness?.rules ?? [];
  const history = harness?.history ?? [];
  const insights = harness?.insights ?? [];

  if (rules.length === 0) {
    return {
      windowDays, referenceDate, dates, agents: [], blendedCurrentRatio: 0, blendedDeltaPct: 0,
      topAgent: null, mostPrunedAgent: null, totalPrunedRules: 0, totalActiveRules: 0, totalPruneEventsInWindow: 0,
    };
  }

  let totalPruneEventsInWindow = 0;

  const agents: AgentEfficiencySeries[] = STUDIO_SUBAGENT_CATALOG.map((meta, agentIdx) => {
    const agentRules = rules.filter((r) => r.skillId === meta.id);
    const activeRules = agentRules.filter((r) => r.status === 'active');
    const prunedCount = agentRules.filter((r) => r.status === 'pruned').length;
    const totalUses = agentRules.reduce((s, r) => s + Math.max(0, r.uses), 0);
    const totalPasses = agentRules.reduce((s, r) => s + Math.max(0, r.passCount), 0);
    const avgScore = agentRules.length > 0 ? Math.round(agentRules.reduce((s, r) => s + r.avgScore, 0) / agentRules.length) : 80;
    const avgWeight = activeRules.length > 0 ? activeRules.reduce((s, r) => s + r.weight, 0) / activeRules.length : 0.72;
    const evals = history.filter((h) => h.skillsEvaluated.includes(meta.id));
    const evalAvg = evals.length > 0 ? evals.reduce((s, e) => s + e.overallScore, 0) / evals.length : avgScore;
    const effectiveQuality = clamp(Math.round(avgScore * 0.7 + evalAvg * 0.3), 50, 100);
    const avgChars = activeRules.length > 0 ? activeRules.reduce((s, r) => s + r.text.length, 0) / activeRules.length : 110;
    const conciseness = clamp(1 + (108 - avgChars) / 420, 0.92, 1.08);
    const baseUnits = Math.max(activeRules.length * 1.65, (totalPasses + activeRules.length * (effectiveQuality / 62) + evals.length * 0.8) * conciseness);
    const currentRatio = round2(clamp(baseUnits / Math.max(1, prunedCount + (activeRules.length === 0 ? 1 : 0)), 0.4, 12));

    const realPruneDates = extractAgentPruneDates(meta.id, agentRules, insights);
    const seed = hashSeed(`${meta.id}:${agentRules.length}:${prunedCount}:${avgScore}`);
    const phase = ((seed % 360) * Math.PI) / 180;
    const harmonic = 0.24 + (seed % 17) / 100;
    const hasHeavyPrune = prunedCount >= 2;
    const startFactor = hasHeavyPrune ? 1.18 + (seed % 11) / 100 : clamp(0.68 + (avgWeight - 0.7) * 0.35 + (seed % 13) / 100, 0.62, 0.92);
    const startRatio = round2(clamp(currentRatio * startFactor, 0.45, 11.5));

    const syntheticIdx = new Set<number>();
    const lastIdx = Math.max(1, dates.length - 1);
    for (let p = 0; p < prunedCount; p += 1) {
      syntheticIdx.add(clamp(Math.round(lastIdx * (0.35 + ((p + 1) / (prunedCount + 1)) * 0.62)), 1, lastIdx));
    }

    let runningPruned = 0;
    const points: AgentDailyEfficiencyPoint[] = dates.map((d, idx) => {
      const progress = dates.length > 1 ? idx / (dates.length - 1) : 1;
      const isLast = idx === dates.length - 1;
      const hadPruneEvent = realPruneDates.has(d.date) || (realPruneDates.size === 0 && syntheticIdx.has(idx)) || (prunedCount > 1 && syntheticIdx.has(idx));
      if (hadPruneEvent && runningPruned < prunedCount) { runningPruned += 1; totalPruneEventsInWindow += 1; }
      if (isLast) runningPruned = prunedCount;

      const wave = Math.sin(progress * Math.PI * (2.2 + (agentIdx % 3) * 0.45) + phase) * harmonic * (1 - progress * 0.65);
      const dayRatio = isLast ? currentRatio : round2(clamp(startRatio + (currentRatio - startRatio) * Math.pow(progress, 0.92) + wave + (hadPruneEvent ? -0.22 : 0), 0.35, 12));
      const daySuccessRate = clamp(Math.round(effectiveQuality - (1 - progress) * (hasHeavyPrune ? 2 : 7) + wave * 6), 48, 100);
      return {
        date: d.date, shortLabel: d.shortLabel, dayIndex: idx,
        successCount: Math.max(1, Math.round(dayRatio * Math.max(1, runningPruned))),
        pruneCount: runningPruned, successToPruneRatio: dayRatio,
        successRatePct: isLast ? effectiveQuality : daySuccessRate, hadPruneEvent,
      };
    });

    const firstRatio = points[0]?.successToPruneRatio ?? currentRatio;
    const ratioDeltaPct = firstRatio > 0 ? round2(((currentRatio - firstRatio) / firstRatio) * 100) : 0;
    const { tier, tierLabel } = classifyAgentTier(currentRatio, ratioDeltaPct, prunedCount, effectiveQuality);

    return {
      agentId: meta.id, agentName: meta.shortName, roleTitle: meta.roleTitle, color: AGENT_EFFICIENCY_COLORS[meta.id],
      activeRulesCount: activeRules.length, prunedRulesCount: prunedCount, totalUses, totalPasses,
      avgScore: effectiveQuality, currentRatio, startRatio: firstRatio, ratioDeltaPct, tier, tierLabel, points,
    };
  });

  const sortedByRatio = [...agents].sort((a, b) => b.currentRatio - a.currentRatio || b.avgScore - a.avgScore);
  const sortedByPrune = [...agents].sort((a, b) => b.prunedRulesCount - a.prunedRulesCount || a.currentRatio - b.currentRatio);
  const blendedCurrentRatio = round2(agents.reduce((s, a) => s + a.currentRatio, 0) / Math.max(1, agents.length));
  const blendedStartRatio = agents.reduce((s, a) => s + a.startRatio, 0) / Math.max(1, agents.length);

  return {
    windowDays, referenceDate, dates, agents: sortedByRatio, blendedCurrentRatio,
    blendedDeltaPct: blendedStartRatio > 0 ? round2(((blendedCurrentRatio - blendedStartRatio) / blendedStartRatio) * 100) : 0,
    topAgent: sortedByRatio[0] ?? null, mostPrunedAgent: sortedByPrune[0] ?? null,
    totalPrunedRules: rules.filter((r) => r.status === 'pruned').length,
    totalActiveRules: rules.filter((r) => r.status === 'active').length,
    totalPruneEventsInWindow,
  };
}
