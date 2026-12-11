import React, { useMemo, useState } from 'react';
import {
  Activity, BarChart3, ChevronDown, ChevronUp, FlaskConical,
  GitCompareArrows, Loader2, RotateCcw, Scissors,
} from 'lucide-react';
import {
  SkillHarnessState, SkillInsightEvent, SkillInsightsFilter,
  computeHarnessContextStats, deriveSkillInsightsFeed, detectPruneCandidates,
} from '../utils/skillHarnessEngine';
import { StudioSubAgentId, getSubAgentMeta } from '../utils/studioSubAgents';
import { HarnessEfficiencyDashboard } from './HarnessEfficiencyDashboard';
import { PruneAssistantBox } from './PruneAssistantBox';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';

interface SkillInsightsFeedProps {
  harness: SkillHarnessState | null;
  pruning?: boolean;
  onPruneRules?: (ruleIds?: string[]) => Promise<void>;
  onRestoreRule?: (ruleId: string) => Promise<void>;
  onSelectSkillDesk?: (skillId: StudioSubAgentId) => void;
  onOpenCompareRules?: () => void;
  onOpenSandbox?: () => void;
  onOpenOptimizationReport?: () => void;
  onOpenInsightsDrawer?: () => void;
  variant?: 'docked' | 'expanded';
  hidePruneAssistant?: boolean;
}

function formatInsightTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Az önce';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} dk önce`;
  try { return new Date(ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}

const KIND_META: Record<SkillInsightEvent['kind'], { label: string; colorClass: string }> = {
  prune: { label: 'Prune · Budandı', colorClass: 'text-[#5CC8FF]' },
  prune_clean: { label: 'Prune · Yalın', colorClass: 'text-[var(--color-ready)]' },
  optimized: { label: 'Optimize Edildi', colorClass: 'text-[var(--color-accent)]' },
  restored: { label: 'Geri Alındı', colorClass: 'text-[#E6E3DC]' },
};

const FILTER_OPTIONS: Array<{ id: SkillInsightsFilter; label: string }> = [
  { id: 'all', label: 'Tümü' }, { id: 'pruned', label: 'Budanan' }, { id: 'optimized', label: 'Optimize' },
];

export const SkillInsightsFeed: React.FC<SkillInsightsFeedProps> = ({
  harness, pruning = false, onPruneRules, onRestoreRule, onSelectSkillDesk,
  onOpenCompareRules, onOpenSandbox, onOpenOptimizationReport, onOpenInsightsDrawer,
  variant = 'docked', hidePruneAssistant = false,
}) => {
  const [filter, setFilter] = useState<SkillInsightsFilter>('all');
  const [collapsed, setCollapsed] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const stats = useMemo(() => (harness ? computeHarnessContextStats(harness) : null), [harness]);
  const feedItems = useMemo(() => deriveSkillInsightsFeed(harness, filter), [harness, filter]);
  const hasPruneCandidates = useMemo(() => detectPruneCandidates(harness).length > 0, [harness]);
  const prunedRuleIdSet = useMemo(
    () => new Set((harness?.rules ?? []).filter((r) => r.status === 'pruned').map((r) => r.id)),
    [harness?.rules]
  );

  const handleRestore = async (ruleId: string) => {
    if (!onRestoreRule || restoringId) return;
    setRestoringId(ruleId);
    try { await onRestoreRule(ruleId); } finally { setRestoringId(null); }
  };

  return (
    <StudioCard as="section" variant="surface" aria-label="Skill Insights bildirim akışı" testId="skill-insights-feed">
      <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-white/[0.06]">
        <div className="flex items-center gap-2 min-w-0">
          {onOpenInsightsDrawer ? (
            <button type="button" onClick={onOpenInsightsDrawer} title="Skill Insights çekmecesini ve 30 günlük verimlilik grafiğini aç" className="font-display text-[13.5px] font-semibold text-[#F3F1EC] hover:text-[#34D399] tracking-[-0.01em] whitespace-nowrap transition-colors cursor-pointer">
              Skill Insights
            </button>
          ) : (
            <h2 className="font-display text-[13.5px] font-semibold text-[#F3F1EC] tracking-[-0.01em] whitespace-nowrap">Skill Insights</h2>
          )}
          {stats && (
            <span data-testid="skill-insights-summary" className="text-[11px] font-mono tabular-nums text-[var(--color-ink-muted)] truncate">
              {stats.prunedRuleCount} budama · {stats.prunedSavedChars} krk tasarruf
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenSandbox && (
            <button type="button" disabled={!harness || harness.rules.length === 0} onClick={onOpenSandbox} data-testid="open-sandbox-btn" className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#211B16] hover:bg-[#332A21] border border-white/[0.08] text-[11px] font-semibold text-[#E6E3DC] hover:text-[#F3F1EC] transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer">
              <FlaskConical className="w-3 h-3 text-[var(--color-accent)]" /><span>Sandbox</span>
            </button>
          )}
          {onOpenCompareRules && (
            <button type="button" disabled={!harness || harness.rules.length < 2} onClick={onOpenCompareRules} data-testid="open-compare-rules-btn" className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#211B16] hover:bg-[#332A21] border border-white/[0.08] text-[11px] font-semibold text-[#E6E3DC] hover:text-[#F3F1EC] transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer">
              <GitCompareArrows className="w-3 h-3 text-[#5CC8FF]" /><span>Karşılaştır</span>
            </button>
          )}
          {onPruneRules && (
            <button type="button" disabled={pruning || !harness} onClick={() => void onPruneRules()} data-testid="skill-insights-prune-btn" className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#29221B] hover:bg-[#352C22] border border-white/[0.08] text-[11px] font-semibold text-[#F3F1EC] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer">
              {pruning ? <Loader2 className="w-3 h-3 animate-spin text-[var(--color-accent)]" /> : <Scissors className="w-3 h-3 text-[var(--color-accent)]" />}
              <span>Buda</span>
            </button>
          )}
          <button
            type="button" aria-expanded={!collapsed} aria-label={collapsed ? 'Skill Insights akışını genişlet' : 'Skill Insights akışını daralt'}
            data-testid="skill-insights-collapse-btn" onClick={() => setCollapsed((v) => !v)}
            className="w-7 h-7 rounded-lg bg-[#211B16] hover:bg-[#332A21] text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="px-4 py-3 space-y-2.5">
          {variant === 'expanded' && harness && (
            <div className="pb-2 border-b border-white/[0.06]">
              <HarnessEfficiencyDashboard harness={harness} onSelectAgentDesk={onSelectSkillDesk} />
            </div>
          )}
          {!hidePruneAssistant && onPruneRules && (
            <PruneAssistantBox harness={harness} pruning={pruning} onApprovePruneRules={(ruleIds) => onPruneRules(ruleIds)} onSelectSkillDesk={onSelectSkillDesk} variant={variant} />
          )}

          <div className="flex items-center justify-between gap-2">
            <StudioTabBar ariaLabel="Skill Insights filtresi" className="gap-1 p-0.5 rounded-lg bg-[#191511] border border-white/[0.06]">
              {FILTER_OPTIONS.map((opt, idx) => (
                <StudioTabButton key={opt.id} idKey={`insights-filter-${opt.id}`} index={idx} size="xs" shape="rounded" selected={filter === opt.id} testId={`skill-insights-filter-${opt.id}`} onClick={() => setFilter(opt.id)}>
                  {opt.label}
                </StudioTabButton>
              ))}
            </StudioTabBar>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenInsightsDrawer && (
                <button type="button" disabled={!harness} onClick={onOpenInsightsDrawer} data-testid="open-skill-insights-drawer-btn" className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#1C1713] hover:bg-[#29221B] border border-[#38BDF8]/30 text-[10.5px] font-semibold text-[#BAE6FD] hover:text-[#F3F1EC] transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer">
                  <Activity className="w-3 h-3 text-[#38BDF8]" /><span>Verimlilik 30g</span>
                </button>
              )}
              {onOpenOptimizationReport && (
                <button type="button" disabled={!harness} onClick={onOpenOptimizationReport} data-testid="open-harness-report-btn" className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#211B16] hover:bg-[#332A21] border border-[#3CD09E]/30 text-[10.5px] font-semibold text-[#A7F3D0] hover:text-[#F3F1EC] transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer">
                  <BarChart3 className="w-3 h-3 text-[#3CD09E]" /><span>ROAS Raporu</span>
                </button>
              )}
            </div>
          </div>

          {feedItems.length === 0 ? (
            <div data-testid="skill-insights-empty" className="py-4 text-center space-y-2 border-t border-white/[0.05]">
              <p className="text-[11.5px] text-[var(--color-ink-secondary)]">Henüz bu filtrede budama veya kural optimizasyonu kaydı yok.</p>
              {onPruneRules && (
                <button type="button" disabled={pruning || !harness} onClick={() => void onPruneRules()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-[11px] font-semibold transition-colors cursor-pointer">
                  <Scissors className="w-3 h-3" /><span>İlk Budamayı Çalıştır</span>
                </button>
              )}
            </div>
          ) : (
            <ol
              data-testid="skill-insights-list"
              className={`divide-y divide-white/[0.06] overflow-y-auto pr-1 ${variant === 'docked' ? (hasPruneCandidates ? 'max-h-[120px]' : 'max-h-[192px]') : 'max-h-[300px]'}`}
            >
              {feedItems.map((event) => {
                const kindMeta = KIND_META[event.kind];
                const timeLabel = formatInsightTime(event.createdAt);
                return (
                  <li key={event.id} data-testid="skill-insight-item" data-kind={event.kind} className="py-2.5 first:pt-1 last:pb-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums">
                      <div className="flex items-center gap-1.5 min-w-0 truncate">
                        <span className={`font-semibold ${kindMeta.colorClass}`}>{kindMeta.label}</span>
                        {event.savedChars > 0 && (
                          <>
                            <span aria-hidden="true" className="text-white/25">·</span>
                            <span className="text-[var(--color-ready)]">-{event.savedChars} krk{event.efficiencyGainPct > 0 ? ` (+%${event.efficiencyGainPct})` : ''}</span>
                          </>
                        )}
                      </div>
                      {timeLabel && <span className="text-[var(--color-ink-muted)] shrink-0">{timeLabel}</span>}
                    </div>
                    <p className="text-[11.5px] text-[#E6E3DC] leading-snug">{event.summary}</p>
                    {event.affectedRules.length > 0 && (
                      <ul className="space-y-1.5 pt-0.5">
                        {event.affectedRules.map((rule) => {
                          const meta = getSubAgentMeta(rule.skillId);
                          const canRestore = rule.action === 'removed' && prunedRuleIdSet.has(rule.ruleId) && Boolean(onRestoreRule);
                          return (
                            <li key={`${event.id}-${rule.ruleId}`} className="flex items-start justify-between gap-2 rounded-lg bg-[#15110D] border border-white/[0.05] px-2.5 py-1.5">
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 text-[10px] font-mono text-[var(--color-ink-muted)]">
                                  {onSelectSkillDesk ? (
                                    <button type="button" onClick={() => onSelectSkillDesk(rule.skillId)} className="text-[var(--color-ink-secondary)] hover:text-[var(--color-accent)] font-semibold transition-colors cursor-pointer">{meta.shortName}</button>
                                  ) : (
                                    <span className="text-[var(--color-ink-secondary)] font-semibold">{meta.shortName}</span>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <span className={rule.action === 'removed' ? 'text-[#5CC8FF]' : rule.action === 'restored' ? 'text-[#E6E3DC]' : 'text-[var(--color-ready)]'}>
                                    {rule.action === 'removed' ? 'Kaldırıldı' : rule.action === 'restored' ? 'Geri Alındı' : 'Optimize'}
                                  </span>
                                </div>
                                <p className={`text-[11px] leading-snug ${rule.action === 'removed' ? 'text-[var(--color-ink-muted)] line-through' : 'text-[#F3F1EC]'}`}>{rule.text}</p>
                                {rule.reason && <p className="text-[10px] text-[var(--color-ink-muted)] leading-snug">{rule.reason}</p>}
                              </div>
                              {canRestore && (
                                <button
                                  type="button" disabled={restoringId === rule.ruleId} onClick={() => void handleRestore(rule.ruleId)} data-testid="skill-insight-restore-btn"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#29221B] hover:bg-[#3A3025] text-[10px] font-medium text-[#F3F1EC] transition-colors shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                >
                                  {restoringId === rule.ruleId ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <RotateCcw className="w-2.5 h-2.5" />}
                                  <span>Geri Al</span>
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </StudioCard>
  );
};
