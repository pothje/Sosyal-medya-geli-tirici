import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, GitCompareArrows, Loader2, RotateCcw, Scissors } from 'lucide-react';
import {
  SkillHarnessState, SkillRulePipelineMetrics, compareSkillRuleVersions, getDefaultComparisonRulePair,
} from '../utils/skillHarnessEngine';
import { STUDIO_SUBAGENT_CATALOG, StudioSubAgentId, getSubAgentMeta } from '../utils/studioSubAgents';
import { StudioCard } from './StudioCard';
import { StudioModal } from './StudioModal';

interface CompareSkillRulesModalProps {
  open: boolean;
  harness: SkillHarnessState | null;
  pruning?: boolean;
  onClose: () => void;
  onPruneRules?: (ruleIds?: string[]) => Promise<void>;
  onRestoreRule?: (ruleId: string) => Promise<void>;
}

const ORIGIN_LABELS = { core: 'Çekirdek', learned: 'Öğrenildi', user: 'Özel Kural' } as const;
const formatSigned = (val: number, unit = '') => (val === 0 ? `0${unit}` : `${val > 0 ? '+' : ''}${val}${unit}`);

export const CompareSkillRulesModal: React.FC<CompareSkillRulesModalProps> = ({
  open, harness, pruning = false, onClose, onPruneRules, onRestoreRule,
}) => {
  const [skillFilter, setSkillFilter] = useState<StudioSubAgentId | 'all'>('all');
  const [ruleIdA, setRuleIdA] = useState('');
  const [ruleIdB, setRuleIdB] = useState('');
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);

  const filteredRules = useMemo(() => {
    const all = harness?.rules ?? [];
    return skillFilter === 'all' ? all : all.filter((r) => r.skillId === skillFilter);
  }, [harness?.rules, skillFilter]);

  useEffect(() => {
    if (!open || !harness) return;
    const validIds = new Set(filteredRules.map((r) => r.id));
    if (ruleIdA && ruleIdB && validIds.has(ruleIdA) && validIds.has(ruleIdB) && ruleIdA !== ruleIdB) return;
    if (skillFilter === 'all') {
      const pair = getDefaultComparisonRulePair(harness);
      if (pair) { setRuleIdA(pair[0]); setRuleIdB(pair[1]); return; }
    }
    if (filteredRules.length >= 2) { setRuleIdA(filteredRules[0].id); setRuleIdB(filteredRules[1].id); }
    else if (filteredRules.length === 1) { setRuleIdA(filteredRules[0].id); setRuleIdB(filteredRules[0].id); }
  }, [open, harness, filteredRules, skillFilter, ruleIdA, ruleIdB]);

  const comparison = useMemo(
    () => (ruleIdA && ruleIdB ? compareSkillRuleVersions(harness, ruleIdA, ruleIdB) : null),
    [harness, ruleIdA, ruleIdB]
  );

  const handleRuleAction = async (metrics: SkillRulePipelineMetrics) => {
    if (busyRuleId || pruning) return;
    setBusyRuleId(metrics.ruleId);
    try {
      if (metrics.status === 'active' && onPruneRules) await onPruneRules([metrics.ruleId]);
      else if (metrics.status === 'pruned' && onRestoreRule) await onRestoreRule(metrics.ruleId);
    } finally {
      setBusyRuleId(null);
    }
  };

  const renderRuleOption = (rule: NonNullable<SkillHarnessState['rules']>[number]) =>
    `${getSubAgentMeta(rule.skillId).shortName} · ${ORIGIN_LABELS[rule.origin]} (${rule.status === 'active' ? 'Aktif' : 'Budandı'}) · %${rule.avgScore} — ${rule.text.length > 56 ? `${rule.text.slice(0, 56)}…` : rule.text}`;

  const renderSideCard = (side: 'A' | 'B', metrics: SkillRulePipelineMetrics, isWinner: boolean) => {
    const isBusy = busyRuleId === metrics.ruleId || pruning;
    const activeCountInSkill = (harness?.rules ?? []).filter((r) => r.skillId === metrics.skillId && r.status === 'active').length;
    const canPrune = metrics.status === 'active' && activeCountInSkill > 2 && Boolean(onPruneRules);
    const canRestore = metrics.status === 'pruned' && Boolean(onRestoreRule);
    const sideKey = side.toLowerCase();

    const rows = [
      { label: 'Hat Verimliliği Skoru', value: `%${metrics.pipelineEfficiencyScore}`, pct: metrics.pipelineEfficiencyScore, barColor: isWinner ? 'bg-[var(--color-ready)]' : 'bg-[var(--color-accent)]' },
      { label: 'Harness Başarı Skoru', value: `%${metrics.avgScore}`, pct: metrics.avgScore, barColor: 'bg-[#5CC8FF]' },
      { label: 'Kural Ağırlığı', value: `%${Math.round(metrics.weight * 100)}`, pct: Math.round(metrics.weight * 100), barColor: 'bg-[var(--color-accent)]' },
      { label: 'Başarı Oranı / Kullanım', value: `%${metrics.passRatePct} · ${metrics.uses} kul.`, pct: metrics.passRatePct, barColor: 'bg-white/45' },
    ];

    return (
      <StudioCard
        variant="surface" padding="sm" impasto="thin" impastoVariant={isWinner ? 'organic' : 'hover'}
        testId={`compare-card-${sideKey}`}
        className={`flex flex-col justify-between space-y-3.5 transition-colors ${isWinner ? 'bg-[var(--color-surface)] border-[var(--color-ready)]/40' : 'bg-[#1C1713]'}`}
      >
        <div className="relative z-10 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums min-w-0">
              <span className="font-semibold text-[#F3F1EC]">Sürüm {side}</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span className="text-[var(--color-ink-secondary)]">{metrics.skillName}</span>
              <span aria-hidden="true" className="text-white/25">·</span>
              <span className={metrics.status === 'active' ? 'text-[var(--color-ready)]' : 'text-[#5CC8FF]'}>{metrics.versionTag}</span>
            </div>
            {isWinner && (
              <span data-testid={`compare-winner-${sideKey}`} className="text-[11px] font-mono font-semibold text-[var(--color-ready)] whitespace-nowrap shrink-0">Daha Verimli</span>
            )}
          </div>

          <StudioCard variant="inset" padding="xs" className="bg-[#120F0C]">
            <p className={`text-[12px] leading-relaxed ${metrics.status === 'pruned' ? 'text-[var(--color-ink-secondary)]' : 'text-[#F3F1EC]'}`}>{metrics.text}</p>
          </StudioCard>

          <div className="space-y-2.5 pt-0.5">
            {rows.map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[var(--color-ink-secondary)]">{row.label}</span>
                  <span className="font-mono tabular-nums font-semibold text-[#F3F1EC]">{row.value}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                  <div className={`h-full rounded-full transition-all duration-200 ${row.barColor}`} style={{ width: `${Math.max(4, Math.min(100, row.pct))}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/[0.06] font-mono tabular-nums text-[10.5px]">
            <div><span className="block text-[var(--color-ink-muted)]">Karakter</span><span className="text-[#F3F1EC] font-semibold">{metrics.charCost} krk</span></div>
            <div><span className="block text-[var(--color-ink-muted)]">Bağlam Payı</span><span className="text-[#F3F1EC] font-semibold">~{metrics.estimatedTokens} tok · %{metrics.contextSharePct}</span></div>
            <div><span className="block text-[var(--color-ink-muted)]">Gecikme Yükü</span><span className="text-[#F3F1EC] font-semibold">~{metrics.estimatedLatencyDeltaMs} ms</span></div>
          </div>

          <p className="text-[11.5px] text-[var(--color-ink-secondary)] leading-relaxed">{metrics.pipelineImpactSummary}</p>
        </div>

        <div className="relative z-10 pt-2.5 border-t border-white/[0.06] flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-mono text-[var(--color-ink-muted)]">
            {metrics.status === 'active' ? (canPrune ? 'Aktif kural · budanabilir' : 'Aktif · minimum koruma (≥2)') : 'Budanmış sürüm · geri yüklenebilir'}
          </span>
          {canPrune && (
            <button
              type="button" disabled={isBusy} onClick={() => void handleRuleAction(metrics)} data-testid={`compare-prune-${sideKey}-btn`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#2E261E] hover:bg-[#3D3227] border border-white/[0.08] text-[11px] font-semibold text-[#F3F1EC] transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {isBusy ? <Loader2 className="w-3 h-3 animate-spin text-[var(--color-accent)]" /> : <Scissors className="w-3 h-3 text-[var(--color-accent)]" />}
              <span>Bu Sürümü Buda</span>
            </button>
          )}
          {canRestore && (
            <button
              type="button" disabled={isBusy} onClick={() => void handleRuleAction(metrics)} data-testid={`compare-restore-${sideKey}-btn`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-[11px] font-semibold transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
              <span>Bu Sürümü Geri Al</span>
            </button>
          )}
        </div>
      </StudioCard>
    );
  };

  return (
    <StudioModal
      open={open} onClose={onClose} mode="modal" size="xl" ariaLabel="Kural Karşılaştırma"
      testId="compare-skill-rules-modal" closeTestId="compare-skill-rules-close-btn"
      closeAriaLabel="Kural Karşılaştırma penceresini kapat" kicker="Skill Harness · A / B Verimlilik Analizi"
      icon={<GitCompareArrows className="w-4 h-4 text-[var(--color-accent)]" />} title="Kural Karşılaştırma"
      subtitle="İki farklı stüdyo kuralının genel üretim hattı verimliliğine etkisini yan yana kıyaslayın."
      headerActions={
        <select
          aria-label="Departman filtresi" data-testid="compare-skill-filter" value={skillFilter}
          onChange={(e) => setSkillFilter(e.target.value as StudioSubAgentId | 'all')}
          className="h-8 px-3 rounded-full bg-[var(--color-surface)] border border-white/[0.10] text-xs text-[#F3F1EC] focus:outline-none focus:border-[var(--color-accent)] cursor-pointer"
        >
          <option value="all">Tüm Departmanlar ({harness?.rules.length ?? 0})</option>
          {STUDIO_SUBAGENT_CATALOG.map((meta) => (
            <option key={meta.id} value={meta.id}>{meta.shortName} ({(harness?.rules ?? []).filter((r) => r.skillId === meta.id).length})</option>
          ))}
        </select>
      }
      bodyClassName="p-5 space-y-4"
    >
      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-end gap-2.5">
        {([
          { label: 'Sürüm A (Stüdyo Kuralı)', testId: 'compare-select-a', value: ruleIdA, onChange: setRuleIdA },
          { label: 'Sürüm B (Karşılaştırılan Sürüm)', testId: 'compare-select-b', value: ruleIdB, onChange: setRuleIdB },
        ] as const).map((sel, idx) => (
          <React.Fragment key={sel.testId}>
            {idx === 1 && (
              <button
                type="button" onClick={() => { setRuleIdA(ruleIdB); setRuleIdB(ruleIdA); }}
                title="Sürüm A ve B'yi değiştir" aria-label="Sürüm A ve Sürüm B'yi yer değiştir" data-testid="compare-swap-btn"
                className="h-9 px-3 rounded-xl bg-[#29221B] hover:bg-[#3A3025] border border-white/[0.08] text-[11px] font-semibold text-[#F3F1EC] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                <span>Değiştir</span>
              </button>
            )}
            <label className="space-y-1 min-w-0">
              <span className="block text-[11px] font-medium text-[var(--color-ink-secondary)]">{sel.label}</span>
              <select
                data-testid={sel.testId} value={sel.value} onChange={(e) => sel.onChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#120F0C] border border-white/[0.10] text-[11.5px] text-[#F3F1EC] focus:outline-none focus:border-[var(--color-accent)] cursor-pointer"
              >
                {filteredRules.map((rule) => <option key={rule.id} value={rule.id}>{renderRuleOption(rule)}</option>)}
              </select>
            </label>
          </React.Fragment>
        ))}
      </div>

      {comparison ? (
        <>
          <StudioCard variant="inset" padding="sm" testId="compare-impact-summary" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12.5px] font-medium text-[#F3F1EC] leading-snug">{comparison.recommendation}</p>
              <span className="text-[11px] font-mono tabular-nums text-[var(--color-ink-muted)] whitespace-nowrap">A → B Farkı</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2.5 border-t border-white/[0.06] font-mono tabular-nums">
              {[
                { label: 'Hat Verimliliği Farkı', value: formatSigned(comparison.efficiencyDeltaPts, ' puan'), tone: comparison.efficiencyDeltaPts > 0 ? 'text-[var(--color-ready)]' : comparison.efficiencyDeltaPts < 0 ? 'text-[#FCA5A5]' : 'text-[#F3F1EC]' },
                { label: 'Bağlam Maliyeti', value: `${formatSigned(comparison.charDelta, ' krk')} (${formatSigned(comparison.tokenDelta, ' tok')})`, tone: comparison.charDelta < 0 ? 'text-[var(--color-ready)]' : comparison.charDelta > 0 ? 'text-[var(--color-accent)]' : 'text-[#F3F1EC]' },
                { label: 'Tahmini Gecikme Etkisi', value: formatSigned(comparison.latencyDeltaMs, ' ms'), tone: comparison.latencyDeltaMs < 0 ? 'text-[var(--color-ready)]' : comparison.latencyDeltaMs > 0 ? 'text-[var(--color-accent)]' : 'text-[#F3F1EC]' },
                { label: 'Anlamsal Örtüşme', value: `%${comparison.semanticOverlapPct}`, tone: comparison.semanticOverlapPct >= 55 ? 'text-[var(--color-accent)]' : 'text-[#5CC8FF]' },
              ].map((stat) => (
                <div key={stat.label}>
                  <span className="block text-[10.5px] text-[var(--color-ink-muted)]">{stat.label}</span>
                  <span className={`text-[14px] font-semibold ${stat.tone}`}>{stat.value}</span>
                </div>
              ))}
            </div>
          </StudioCard>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
            {renderSideCard('A', comparison.ruleA, comparison.winner === 'A')}
            {renderSideCard('B', comparison.ruleB, comparison.winner === 'B')}
          </div>
        </>
      ) : (
        <StudioCard variant="inset" padding="lg" className="text-center">
          <p className="text-[12.5px] text-[var(--color-ink-secondary)]">Karşılaştırmak için en az iki farklı stüdyo kuralı gereklidir.</p>
        </StudioCard>
      )}
    </StudioModal>
  );
};
