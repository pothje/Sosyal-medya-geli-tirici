import React, { useMemo, useState } from 'react';
import {
  BarChart3, ChevronDown, ChevronUp, FlaskConical, GitCompareArrows,
  Loader2, Plus, RotateCcw, Scissors, Sparkles, ThumbsDown, ThumbsUp, Zap,
} from 'lucide-react';
import { HarnessEvaluation, SkillHarnessState, computeHarnessContextStats } from '../utils/skillHarnessEngine';
import { StudioSubAgentId, getSubAgentMeta } from '../utils/studioSubAgents';
import { StudioCard } from './StudioCard';

interface SkillHarnessPanelProps {
  harness: SkillHarnessState | null;
  activeSkillId: StudioSubAgentId;
  activeSceneId: string | null;
  activeSceneLabel: string;
  runningBundle: boolean;
  pruning: boolean;
  submittingFeedback: boolean;
  lastPruneMessage: string | null;
  error?: string | null;
  lastEvaluation: HarnessEvaluation | null;
  onRunUnifiedBundle: () => Promise<void>;
  onPruneRules: () => Promise<void>;
  onSubmitFeedback: (params: { skillId: StudioSubAgentId; rating?: 'up' | 'down'; customRule?: string }) => Promise<void>;
  onRestoreRule: (ruleId: string) => Promise<void>;
  onOpenCompareRules?: () => void;
  onOpenSandbox?: (ruleId?: string) => void;
  onOpenOptimizationReport?: () => void;
}

const ORIGIN_LABELS = { core: 'Çekirdek', learned: 'Öğrenildi', user: 'Özel Kural' } as const;

export const SkillHarnessPanel: React.FC<SkillHarnessPanelProps> = ({
  harness, activeSkillId, activeSceneId, activeSceneLabel, runningBundle, pruning,
  submittingFeedback, lastPruneMessage, error = null, lastEvaluation, onRunUnifiedBundle,
  onPruneRules, onSubmitFeedback, onRestoreRule, onOpenCompareRules, onOpenSandbox, onOpenOptimizationReport,
}) => {
  const [customRule, setCustomRule] = useState('');
  const [showPruned, setShowPruned] = useState(false);

  const stats = useMemo(() => (harness ? computeHarnessContextStats(harness) : null), [harness]);
  const skillMeta = getSubAgentMeta(activeSkillId);
  const activeSkillRules = useMemo(
    () => (harness?.rules ?? []).filter((r) => r.skillId === activeSkillId && r.status === 'active').sort((a, b) => b.weight - a.weight || b.avgScore - a.avgScore),
    [harness?.rules, activeSkillId]
  );
  const prunedRules = useMemo(() => (harness?.rules ?? []).filter((r) => r.status === 'pruned'), [harness?.rules]);
  const latestEval = lastEvaluation ?? harness?.history?.[0] ?? null;

  const handleTeachRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customRule.trim();
    if (trimmed.length < 8 || submittingFeedback) return;
    await onSubmitFeedback({ skillId: activeSkillId, customRule: trimmed });
    setCustomRule('');
  };

  return (
    <StudioCard variant="elevated" padding="sm" testId="skill-harness-panel" className="space-y-3 text-xs">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-display text-[13px] font-semibold text-[#F3F1EC] flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
              <span>Tek Motor · Skill Harness & Prune</span>
            </p>
            <p className="text-[11px] text-[var(--color-ink-muted)] mt-0.5">
              6 ayrı ajan yerine tek stüdyo motoru; her çalışmada öğrenir, gereksiz kuralları budar.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            {onOpenOptimizationReport && (
              <button type="button" disabled={!harness} onClick={onOpenOptimizationReport} data-testid="harness-report-btn" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#29221B] hover:bg-[#3A3025] border border-[#3CD09E]/30 text-[10.5px] font-semibold text-[#A7F3D0] hover:text-[#F3F1EC] transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer">
                <BarChart3 className="w-3 h-3 text-[#3CD09E]" /><span>ROAS Raporu</span>
              </button>
            )}
            {onOpenSandbox && (
              <button type="button" disabled={!harness || harness.rules.length === 0} onClick={() => onOpenSandbox(activeSkillRules[0]?.id)} data-testid="harness-sandbox-btn" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#29221B] hover:bg-[#3A3025] border border-white/[0.08] text-[10.5px] font-semibold text-[#E6E3DC] hover:text-[#F3F1EC] transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer">
                <FlaskConical className="w-3 h-3 text-[var(--color-accent)]" /><span>Sandbox</span>
              </button>
            )}
            {onOpenCompareRules && (
              <button type="button" disabled={!harness || harness.rules.length < 2} onClick={onOpenCompareRules} data-testid="harness-compare-rules-btn" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#29221B] hover:bg-[#3A3025] border border-white/[0.08] text-[10.5px] font-semibold text-[#E6E3DC] hover:text-[#F3F1EC] transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer">
                <GitCompareArrows className="w-3 h-3 text-[#5CC8FF]" /><span>Karşılaştır</span>
              </button>
            )}
          </div>
        </div>

        {stats && (
          <div data-testid="skill-harness-metrics" className="grid grid-cols-4 gap-2 pt-1 border-t border-white/[0.06] font-mono tabular-nums">
            {[
              { label: 'Harness', value: `%${stats.averageHarnessScore}`, tone: 'text-[var(--color-ready)]' },
              { label: 'Aktif Kural', value: stats.activeRuleCount, tone: 'text-[#F3F1EC]' },
              { label: 'Öğrenilen', value: `+${harness?.totalLearned ?? stats.learnedRuleCount}`, tone: 'text-[var(--color-accent)]' },
              { label: 'Budanan', value: stats.prunedRuleCount, tone: 'text-[#5CC8FF]' },
            ].map((kpi) => (
              <div key={kpi.label}>
                <span className="block text-[10px] text-[var(--color-ink-muted)]">{kpi.label}</span>
                <span className={`text-[13px] font-semibold ${kpi.tone}`}>{kpi.value}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button" disabled={!activeSceneId || runningBundle} onClick={() => void onRunUnifiedBundle()} data-testid="skill-bundle-run-btn"
          className="flex-1 min-w-[165px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-[11.5px] font-semibold transition-colors disabled:opacity-55 cursor-pointer"
        >
          {runningBundle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          <span>{runningBundle ? 'Tek Motor Çalışıyor...' : `${activeSceneLabel} · Tek Çağrıda 6 Skill`}</span>
        </button>
        <button
          type="button" disabled={pruning || !harness} onClick={() => void onPruneRules()} data-testid="skill-harness-prune-btn"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#2E261E] hover:bg-[#3A3025] border border-white/[0.10] text-[#F3F1EC] text-[11.5px] font-semibold transition-colors disabled:opacity-55 cursor-pointer shrink-0"
        >
          {pruning ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--color-accent)]" /> : <Scissors className="w-3.5 h-3.5 text-[var(--color-accent)]" />}
          <span>Kuralları Buda (Prune)</span>
        </button>
      </div>

      {error && <p role="alert" data-testid="skill-harness-error" className="text-[11px] text-[#FCA5A5] bg-[#F26D6D]/10 border border-[#F26D6D]/30 rounded-lg px-2.5 py-1.5">{error}</p>}
      {lastPruneMessage && <p data-testid="skill-harness-prune-feedback" className="text-[11px] font-mono text-[var(--color-ready)] bg-[var(--color-ready-soft)] border border-[var(--color-ready)]/30 rounded-lg px-2.5 py-1.5">{lastPruneMessage}</p>}

      {latestEval && (
        <StudioCard variant="inset" testId="skill-harness-last-eval" className="p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--color-ink-secondary)]">
              Son Harness Değerlendirmesi ({latestEval.mode === 'unified_bundle' ? 'Tek Çağrı 6 Skill' : 'Tekil Skill'})
            </span>
            <span className="font-mono text-[11.5px] font-semibold text-[var(--color-ready)] tabular-nums">%{latestEval.overallScore}</span>
          </div>
          <div className="space-y-1">
            {latestEval.checks.map((chk) => (
              <div key={chk.criterion} className="flex items-start justify-between gap-2 text-[11px] leading-snug">
                <span className="text-[var(--color-ink-secondary)]">
                  <span className={chk.passed ? 'text-[var(--color-ready)] mr-1' : 'text-[var(--color-accent)] mr-1'}>{chk.passed ? '✓' : '•'}</span>
                  {chk.criterion}
                </span>
                <span className="font-mono text-[10.5px] text-[var(--color-ink-muted)] tabular-nums shrink-0">%{chk.score}</span>
              </div>
            ))}
          </div>
          {latestEval.learnedRule && (
            <p className="text-[11px] text-[var(--color-accent)] pt-1 border-t border-white/[0.06] leading-snug">
              Öğrenilen kural: “{latestEval.learnedRule.text}”
            </p>
          )}
        </StudioCard>
      )}

      <div className="space-y-2 pt-1 border-t border-white/[0.06]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[var(--color-ink-secondary)] truncate">
            Aktif Skill Kuralları · {skillMeta.shortName} ({activeSkillRules.length})
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button type="button" disabled={submittingFeedback} onClick={() => void onSubmitFeedback({ skillId: activeSkillId, rating: 'up' })} data-testid="skill-feedback-up-btn" title="Bu skill kurallarını güçlendir" className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#29221B] hover:bg-[var(--color-ready-soft)] text-[10.5px] text-[var(--color-ink-secondary)] hover:text-[var(--color-ready)] transition-colors cursor-pointer">
              <ThumbsUp className="w-3 h-3" /><span>Güçlendir</span>
            </button>
            <button type="button" disabled={submittingFeedback} onClick={() => void onSubmitFeedback({ skillId: activeSkillId, rating: 'down' })} data-testid="skill-feedback-down-btn" title="Zayıf kuralları düşür (Prune adayı yap)" className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#29221B] hover:bg-[#F26D6D]/15 text-[10.5px] text-[var(--color-ink-secondary)] hover:text-[#FCA5A5] transition-colors cursor-pointer">
              <ThumbsDown className="w-3 h-3" /><span>Zayıflat</span>
            </button>
          </div>
        </div>

        <ul className="space-y-1.5">
          {activeSkillRules.map((rule) => (
            <li key={rule.id} className="rounded-lg bg-[#15110D] border border-white/[0.05] px-2.5 py-1.5 space-y-0.5">
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--color-ink-muted)] tabular-nums">
                <span className={rule.origin !== 'core' ? 'text-[var(--color-accent)] font-semibold' : ''}>{ORIGIN_LABELS[rule.origin]}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span>Ağırlık %{Math.round(rule.weight * 100)} · Skor %{rule.avgScore}</span>
                  {onOpenSandbox && (
                    <button type="button" onClick={() => onOpenSandbox(rule.id)} data-testid={`harness-rule-sandbox-${rule.id}`} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#241E18] hover:bg-[#352C22] text-[10px] font-sans font-medium text-[var(--color-accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer">
                      <FlaskConical className="w-2.5 h-2.5" /><span>Sandbox</span>
                    </button>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-[#E6E3DC] leading-snug">{rule.text}</p>
            </li>
          ))}
        </ul>

        <form onSubmit={handleTeachRule} className="flex gap-1.5">
          <input
            type="text" value={customRule} onChange={(e) => setCustomRule(e.target.value)} data-testid="skill-teach-rule-input"
            placeholder={`${skillMeta.shortName} için yeni kural öğret...`}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#15110D] border border-white/[0.10] text-[11px] text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]"
          />
          <button type="submit" disabled={submittingFeedback || customRule.trim().length < 8} data-testid="skill-teach-rule-submit" className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#120F0C] text-[11px] font-semibold disabled:opacity-45 cursor-pointer shrink-0">
            <Plus className="w-3 h-3" /><span>Öğret</span>
          </button>
        </form>
      </div>

      {prunedRules.length > 0 && (
        <div className="pt-1 border-t border-white/[0.06]">
          <button type="button" onClick={() => setShowPruned((v) => !v)} data-testid="skill-pruned-toggle-btn" className="w-full flex items-center justify-between text-[11px] text-[var(--color-ink-muted)] hover:text-[#F3F1EC] cursor-pointer">
            <span>Budanan Kurallar ({prunedRules.length}) · {stats?.prunedSavedChars ?? 0} krk bağlam tasarrufu</span>
            {showPruned ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          {showPruned && (
            <ul className="mt-2 space-y-1.5">
              {prunedRules.map((rule) => (
                <li key={rule.id} className="flex items-start justify-between gap-2 rounded-lg bg-[#120F0C] border border-white/[0.05] px-2.5 py-1.5">
                  <div className="min-w-0">
                    <p className="text-[11px] text-[var(--color-ink-muted)] line-through leading-snug">{rule.text}</p>
                    {rule.prunedReason && <p className="text-[10px] font-mono text-[#5CC8FF] mt-0.5">{rule.prunedReason}</p>}
                  </div>
                  <button type="button" onClick={() => void onRestoreRule(rule.id)} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#29221B] hover:bg-[#3D3227] text-[10px] text-[#F3F1EC] shrink-0 cursor-pointer">
                    <RotateCcw className="w-2.5 h-2.5" /><span>Geri Al</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </StudioCard>
  );
};
