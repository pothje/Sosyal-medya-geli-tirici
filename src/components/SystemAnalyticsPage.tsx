import React, { Suspense, lazy, useMemo, useState } from 'react';
import { Activity, BarChart3, Crosshair, FlaskConical, GitCompareArrows } from 'lucide-react';
import { computeHarnessContextStats, detectPruneCandidates } from '../utils/skillHarnessEngine';
import { sortStudioCardsByWeight } from '../utils/cardHierarchy';
import { useCardSortPreferences } from '../hooks/useCardSortPreferences';
import { useStudioSystem } from '../hooks/useStudioSystemState';
import { HierarchySection } from './HierarchySection';
import { PruneAssistantBox } from './PruneAssistantBox';
import { SkillInsightsFeed } from './SkillInsightsFeed';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';
import type { UnifiedAnalyticsTab } from '../utils/studioSystemReducer';
import type { WorkspaceDeskId } from '../utils/studioSubAgentDesks';

const HarnessEfficiencyCorrelationScatter = lazy(() =>
  import('./HarnessEfficiencyCorrelationScatter').then((m) => ({ default: m.HarnessEfficiencyCorrelationScatter }))
);
const HarnessEfficiencyDashboard = lazy(() =>
  import('./HarnessEfficiencyDashboard').then((m) => ({ default: m.HarnessEfficiencyDashboard }))
);
const HarnessOptimizationReportPanel = lazy(() =>
  import('./HarnessOptimizationReportPanel').then((m) => ({ default: m.HarnessOptimizationReportPanel }))
);

const ChartFallback = (
  <div className="h-[280px] rounded-2xl bg-[#17120E] border border-[#F2E8D5]/[0.08] animate-pulse" />
);

const ANALYTICS_TABS: Array<{
  id: UnifiedAnalyticsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'scatter', label: 'Verimlilik Korelasyonu', icon: Crosshair },
  { id: 'roas_report', label: 'ROAS Raporu', icon: BarChart3 },
  { id: 'efficiency_prune', label: '30g Trend & Budama', icon: Activity },
];

interface SystemAnalyticsPageProps {
  onJumpToDesk: (deskId: WorkspaceDeskId) => void;
}

export const SystemAnalyticsPage: React.FC<SystemAnalyticsPageProps> = ({ onJumpToDesk }) => {
  const { state, roasSummary, correlation, actions } = useStudioSystem();
  const { prefs } = useCardSortPreferences();
  const harness = state.studio.skillHarness;
  const pruning = state.studio.pruningHarness;
  const [activeTab, setActiveTab] = useState<UnifiedAnalyticsTab>(state.workspace.analyticsDrawer.tab || 'scatter');

  const stats = harness ? computeHarnessContextStats(harness) : null;
  const pruneCandidates = detectPruneCandidates(harness);

  const orderedBands = useMemo(
    () =>
      sortStudioCardsByWeight(
        [
          { id: 'analytics-main', tier: 'primary' as const, category: 'growth' as const, baseImportance: 75, orderIndex: 0 },
          { id: 'analytics-utility', tier: 'utility' as const, category: 'utility' as const, baseImportance: 45, orderIndex: 1 },
        ],
        prefs
      ),
    [prefs]
  );

  return (
    <section data-testid="system-analytics-page" className="mx-auto w-full max-w-[1440px] 2xl:max-w-[1520px] space-y-6 lg:space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F5F1E8] [text-wrap:balance]">
            Sistem &amp; Kural Analizi
          </h1>
          <p className="text-[13px] text-[var(--color-ink-muted)]">
            {stats ? (
              <span className="font-mono text-xs tabular-nums">
                Harness %{stats.averageHarnessScore} · {stats.activeRuleCount} aktif / {stats.prunedRuleCount} budanan kural
                {roasSummary.blendedRoas !== null ? ` · Canlı ROAS ${roasSummary.blendedRoas.toFixed(2)}x` : ''}
                {` · Sistem uyumu %${correlation.crossModuleSyncScorePct}`}
              </span>
            ) : (
              'Üretim kurallarının verimliliği, ROAS korelasyonu ve kural test ortamı.'
            )}
          </p>
        </div>

        {/* Sub-view switcher */}
        <StudioTabBar
          ariaLabel="Sistem analiz sekmeleri"
          scrollable
          className="max-w-full"
        >
          {ANALYTICS_TABS.map((tab, idx) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <StudioTabButton
                key={tab.id}
                idKey={`system-tab-${tab.id}`}
                index={idx}
                size="sm"
                selected={isSelected}
                testId={`insights-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {tab.id === 'efficiency_prune' && pruneCandidates.length > 0 && (
                  <span className="font-mono text-[10.5px] text-[var(--color-accent)] tabular-nums">
                    ({pruneCandidates.length})
                  </span>
                )}
              </StudioTabButton>
            );
          })}
        </StudioTabBar>
      </div>

      {(() => {
        const mainBand = (
          <Suspense key="analytics-main" fallback={ChartFallback}>
            {activeTab === 'scatter' && (
              <HierarchySection
                tier="primary"
                singular
                title="Verimlilik & ROAS Korelasyonu"
                subtitle="Kural performansı ile canlı kârlılık ilişkisi"
                testId="analytics-section-primary"
              >
                <HarnessEfficiencyCorrelationScatter
                  harness={harness}
                  roasPoints={roasSummary.points}
                  blendedRoas={roasSummary.blendedRoas}
                  roasTrendDeltaPct={roasSummary.trendDeltaPercent}
                  pruning={pruning}
                  onOpenSandboxRule={(ruleId) => actions.workspace.openSandboxModal(ruleId)}
                  onPruneRule={async (ruleId) => {
                    await actions.studio.pruneSkillHarness([ruleId]);
                  }}
                  onRestoreRule={actions.studio.restoreSkillRule}
                />
              </HierarchySection>
            )}

            {activeTab === 'roas_report' && (
              <HierarchySection
                tier="primary"
                singular
                title="Kural & ROAS Optimizasyon Raporu"
                subtitle="Gelir etkisi yüksek kurallar ve aksiyon önerileri"
                testId="analytics-section-primary"
              >
                <HarnessOptimizationReportPanel
                  harness={harness}
                  roasSummary={roasSummary}
                  pruning={pruning}
                  onOpenSandboxRule={(ruleId) => actions.workspace.openSandboxModal(ruleId)}
                  onPruneRule={async (ruleId) => {
                    await actions.studio.pruneSkillHarness([ruleId]);
                  }}
                  onRestoreRule={actions.studio.restoreSkillRule}
                />
              </HierarchySection>
            )}

            {activeTab === 'efficiency_prune' && (
              <div className="space-y-7">
                <HierarchySection
                  tier="primary"
                  singular
                  title="Akıllı Kural Budama Asistanı"
                  subtitle="Düşük etkili kuralları temizleyip bağlam bütçesini aç"
                  meta={pruneCandidates.length > 0 ? `${pruneCandidates.length} aday` : 'Sistem dengede'}
                  testId="analytics-section-primary"
                >
                  <PruneAssistantBox
                    harness={harness}
                    pruning={pruning}
                    variant="expanded"
                    onApprovePruneRules={async (ruleIds) => {
                      await actions.studio.pruneSkillHarness(ruleIds);
                    }}
                    onSelectSkillDesk={onJumpToDesk}
                  />
                </HierarchySection>

                <HierarchySection
                  tier="secondary"
                  title="30 Günlük Verimlilik Trendi & Kural Akışı"
                  subtitle="Ajan bazlı puan dağılımı ve canlı içgörüler"
                  testId="analytics-section-secondary"
                >
                  <div className="space-y-5">
                    <HarnessEfficiencyDashboard
                      harness={harness}
                      onSelectAgentDesk={onJumpToDesk}
                    />

                    <SkillInsightsFeed
                      harness={harness}
                      variant="expanded"
                      pruning={pruning}
                      hidePruneAssistant
                      onSelectSkillDesk={onJumpToDesk}
                      onPruneRules={actions.studio.pruneSkillHarness}
                      onOpenCompareRules={() => actions.workspace.setCompareRulesOpen(true)}
                      onOpenSandbox={() => actions.workspace.openSandboxModal()}
                    />
                  </div>
                </HierarchySection>
              </div>
            )}
          </Suspense>
        );

        const utilityBand = (
          <HierarchySection
            key="analytics-utility"
            tier="utility"
            title="Kural Test & Karşılaştırma Araçları"
            subtitle="Kuralları izole sandbox ortamında dene veya yan yana karşılaştır"
            testId="analytics-section-utility"
          >
            <StudioCard tier="utility" impasto={false} padding="sm">
              <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[var(--color-ink-muted)]">
                  Canlı üretim akışını etkilemeden kural davranışını test edebilir veya iki kuralın etkisini karşılaştırabilirsin.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!harness || harness.rules.length === 0}
                    onClick={() => actions.workspace.openSandboxModal()}
                    data-testid="analytics-open-sandbox-btn"
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#F2E8D5]/[0.05] hover:bg-[#F2E8D5]/[0.10] border border-[#F2E8D5]/[0.10] text-xs font-medium text-[#F5F1E8] transition-colors disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    <FlaskConical className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                    <span>Kural Sandbox</span>
                  </button>
                  <button
                    type="button"
                    disabled={!harness || harness.rules.length < 2}
                    onClick={() => actions.workspace.setCompareRulesOpen(true)}
                    data-testid="analytics-open-compare-btn"
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#F2E8D5]/[0.05] hover:bg-[#F2E8D5]/[0.10] border border-[#F2E8D5]/[0.10] text-xs font-medium text-[#F5F1E8] transition-colors disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    <GitCompareArrows className="w-3.5 h-3.5 text-[var(--color-ready)]" />
                    <span>Kuralları Karşılaştır</span>
                  </button>
                </div>
              </div>
            </StudioCard>
          </HierarchySection>
        );

        return orderedBands.map((b) => (b.id === 'analytics-main' ? mainBand : utilityBand));
      })()}
    </section>
  );
};
