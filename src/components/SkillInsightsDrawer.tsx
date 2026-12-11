import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Crosshair,
  FlaskConical,
  GitCompareArrows,
} from 'lucide-react';
import {
  computeHarnessContextStats,
  detectPruneCandidates,
} from '../utils/skillHarnessEngine';
import { useStudioSystem } from '../hooks/useStudioSystemState';
import { PruneAssistantBox } from './PruneAssistantBox';
import { SkillInsightsFeed } from './SkillInsightsFeed';
import { StudioTabBar, StudioTabButton } from './StudioCard';
import { StudioModal } from './StudioModal';

const HarnessEfficiencyCorrelationScatter = lazy(() =>
  import('./HarnessEfficiencyCorrelationScatter').then((m) => ({ default: m.HarnessEfficiencyCorrelationScatter }))
);
const HarnessEfficiencyDashboard = lazy(() =>
  import('./HarnessEfficiencyDashboard').then((m) => ({ default: m.HarnessEfficiencyDashboard }))
);
const HarnessOptimizationReportPanel = lazy(() =>
  import('./HarnessOptimizationReportPanel').then((m) => ({ default: m.HarnessOptimizationReportPanel }))
);

const ChartFallback = <div className="h-[280px] rounded-2xl bg-white/[0.03] border border-white/[0.06] animate-pulse" />;

export type UnifiedAnalyticsTab = 'scatter' | 'roas_report' | 'efficiency_prune';

const ANALYTICS_TABS: Array<{
  id: UnifiedAnalyticsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'scatter', label: 'Verimlilik Korelasyonu', icon: Crosshair },
  { id: 'roas_report', label: 'ROAS Raporu', icon: BarChart3 },
  { id: 'efficiency_prune', label: '30g Trend & Budama', icon: Activity },
];

export const SkillInsightsDrawer: React.FC = () => {
  const { state, roasSummary, correlation, actions } = useStudioSystem();
  const open = state.workspace.analyticsDrawer.open;
  const initialTab = state.workspace.analyticsDrawer.tab;
  const harness = state.studio.skillHarness;
  const pruning = state.studio.pruningHarness;

  const [activeTab, setActiveTab] = useState<UnifiedAnalyticsTab>(initialTab);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  const stats = harness ? computeHarnessContextStats(harness) : null;
  const pruneCandidates = detectPruneCandidates(harness);

  const handleClose = () => actions.workspace.closeAnalyticsDrawer();

  const handleOpenSandboxRule = (ruleId?: string) => {
    handleClose();
    actions.workspace.openSandboxModal(ruleId);
  };

  const handleOpenCompare = () => {
    handleClose();
    actions.workspace.setCompareRulesOpen(true);
  };

  return (
    <StudioModal
      open={open}
      onClose={handleClose}
      mode="drawer"
      side="right"
      size="full"
      frameless
      impastoThickness="medium"
      impastoClassName="opacity-[0.82]"
      ariaLabel="Stüdyo Analiz ve Kural Merkezi"
      testId="skill-insights-drawer"
      closeTestId="close-insights-drawer-btn"
      closeAriaLabel="Stüdyo Analiz Merkezini kapat"
      panelClassName="max-w-4xl"
      kicker="Canlı ROAS & Skill Harness Korelasyonu"
      title="Stüdyo Analiz & Kural Merkezi"
      subtitle={
        <span className="font-mono text-[11px] tabular-nums">
          {stats ? (
            <>
              Korelasyon{' '}
              <span className="text-[var(--color-ready)] font-semibold">
                %{correlation.crossModuleSyncScorePct}
              </span>
              {' · '}
              Harness %{stats.averageHarnessScore} ({stats.activeRuleCount} aktif /{' '}
              {stats.prunedRuleCount} budanan)
              {roasSummary.blendedRoas !== null
                ? ` · Canlı ROAS ${roasSummary.blendedRoas.toFixed(2)}x`
                : ''}
              {pruneCandidates.length > 0
                ? ` · ${pruneCandidates.length} budama adayı`
                : ''}
            </>
          ) : (
            'Skill Harness verileri hazırlanıyor...'
          )}
        </span>
      }
      headerActions={
        <>
          <button
            type="button"
            disabled={!harness || harness.rules.length === 0}
            onClick={() => handleOpenSandboxRule()}
            data-testid="analytics-open-sandbox-btn"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#241E18] hover:bg-[#332A21] border border-white/[0.10] text-xs font-medium text-[#E6E3DC] hover:text-[#F3F1EC] transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
          >
            <FlaskConical className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            <span>Sandbox</span>
          </button>
          <button
            type="button"
            disabled={!harness || harness.rules.length < 2}
            onClick={handleOpenCompare}
            data-testid="analytics-open-compare-btn"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#241E18] hover:bg-[#332A21] border border-white/[0.10] text-xs font-medium text-[#E6E3DC] hover:text-[#F3F1EC] transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
          >
            <GitCompareArrows className="w-3.5 h-3.5 text-[#5CC8FF]" />
            <span>Karşılaştır</span>
          </button>
        </>
      }
      subHeader={
        <div className="px-5 py-2.5 border-b border-white/[0.08] bg-[var(--color-panel)]">
          <StudioTabBar
            ariaLabel="Analiz görünümleri"
            scrollable
            className="inline-flex p-1 rounded-full bg-[#1C1713] border border-white/[0.08] max-w-full"
          >
            {ANALYTICS_TABS.map((tab, idx) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              return (
                <StudioTabButton
                  key={tab.id}
                  idKey={`insights-tab-${tab.id}`}
                  index={idx}
                  size="sm"
                  shape="pill"
                  selected={isSelected}
                  testId={`insights-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.id === 'efficiency_prune' &&
                    pruneCandidates.length > 0 && (
                      <span className="font-mono text-[10.5px] text-[var(--color-accent)] tabular-nums">
                        ({pruneCandidates.length})
                      </span>
                    )}
                </StudioTabButton>
              );
            })}
          </StudioTabBar>
        </div>
      }
      bodyClassName="px-5 py-4 space-y-5"
    >
      <Suspense fallback={ChartFallback}>
        {activeTab === 'scatter' && (
          <HarnessEfficiencyCorrelationScatter
            harness={harness}
            roasPoints={roasSummary.points}
            blendedRoas={roasSummary.blendedRoas}
            roasTrendDeltaPct={roasSummary.trendDeltaPercent}
            pruning={pruning}
            onOpenSandboxRule={handleOpenSandboxRule}
            onPruneRule={async (ruleId: string) => {
              await actions.studio.pruneSkillHarness([ruleId]);
            }}
            onRestoreRule={actions.studio.restoreSkillRule}
          />
        )}

        {activeTab === 'roas_report' && (
          <HarnessOptimizationReportPanel
            harness={harness}
            roasSummary={roasSummary}
            pruning={pruning}
            onOpenSandboxRule={handleOpenSandboxRule}
            onPruneRule={async (ruleId: string) => {
              await actions.studio.pruneSkillHarness([ruleId]);
            }}
            onRestoreRule={actions.studio.restoreSkillRule}
          />
        )}

        {activeTab === 'efficiency_prune' && (
          <div className="space-y-5">
            <PruneAssistantBox
              harness={harness}
              pruning={pruning}
              variant="expanded"
              onApprovePruneRules={async (ruleIds) => {
                await actions.studio.pruneSkillHarness(ruleIds);
              }}
              onSelectSkillDesk={(skillId) => {
                actions.workspace.focusSkillDesk(skillId);
                handleClose();
              }}
            />

            <HarnessEfficiencyDashboard
              harness={harness}
              onSelectAgentDesk={(agentId) => {
                actions.workspace.focusSkillDesk(agentId);
                handleClose();
              }}
            />

            <div className="pt-2 border-t border-white/[0.08]">
              <SkillInsightsFeed
                harness={harness}
                variant="expanded"
                pruning={pruning}
                hidePruneAssistant
                onSelectSkillDesk={(skillId) => {
                  actions.workspace.focusSkillDesk(skillId);
                  handleClose();
                }}
                onPruneRules={actions.studio.pruneSkillHarness}
                onOpenCompareRules={handleOpenCompare}
                onOpenSandbox={handleOpenSandboxRule}
              />
            </div>
          </div>
        )}
      </Suspense>
    </StudioModal>
  );
};
