import React, { useState } from 'react';
import {
  StudioSystemProvider,
  useStudioSystemState,
} from './hooks/useStudioSystemState';
import { useExperimentLab } from './hooks/useExperimentLab';
import { computeLabSummaryStats } from './utils/experimentLabEngine';
import { TopBar } from './components/TopBar';
import { StudioHubView } from './components/StudioHubView';
import { PlatformBibleView } from './components/PlatformBibleView';
import { ProjectsDrawer } from './components/ProjectsDrawer';
import { TrendRadarDrawer } from './components/TrendRadarDrawer';
import { DirectorDrawer } from './components/DirectorDrawer';
import { SkillInsightsDrawer } from './components/SkillInsightsDrawer';
import { CompareSkillRulesModal } from './components/CompareSkillRulesModal';
import { SkillRuleSandboxModal } from './components/SkillRuleSandboxModal';
import { StudioCard } from './components/StudioCard';
import type { ExperimentLabSubTab } from './components/ExperimentLabView';

export default function App() {
  const system = useStudioSystemState();
  const experimentLab = useExperimentLab();
  const [labInitialTab, setLabInitialTab] = useState<ExperimentLabSubTab>('ab');

  const { state, activeProject, activeScene, actions } = system;
  const { studio, seo, workspace } = state;

  const labStats = computeLabSummaryStats(experimentLab.labState);
  const isLabActive = !studio.selectedPlatform && workspace.activeModule === 'lab';

  const handleGoHub = () => {
    actions.studio.selectPlatform(null);
    if (workspace.activeModule === 'lab') {
      actions.workspace.setActiveModule('research');
    }
  };

  const handleOpenLab = (tab: ExperimentLabSubTab = 'ab') => {
    setLabInitialTab(tab);
    actions.studio.selectPlatform(null);
    actions.workspace.setActiveModule('lab');
  };

  return (
    <StudioSystemProvider value={system}>
      <div className="h-[100dvh] overflow-hidden flex flex-col bg-[var(--color-shell)] text-[var(--color-ink)]">
        <TopBar
          projectCount={studio.projects.length}
          creatingProject={studio.creatingProject}
          hasActivePlatform={Boolean(studio.selectedPlatform)}
          labActive={isLabActive}
          activeFindingsCount={labStats.activeFindings}
          onGoHub={handleGoHub}
          onOpenProjects={() => actions.workspace.setProjectsDrawerOpen(true)}
          onOpenDirector={actions.studio.toggleTopBarDirector}
          onOpenLab={() => handleOpenLab('ab')}
          onCreateProject={() => void actions.studio.createProject()}
        />

        {studio.loadingProjects ? (
          <StudioCard
            as="main"
            variant="shell"
            className="flex-1 mx-2.5 sm:mx-3.5 mb-2.5 sm:mb-3.5 flex items-center justify-center p-10"
          >
            <p className="text-sm font-mono text-[var(--color-ink-muted)]">
              Stüdyo hazırlanıyor...
            </p>
          </StudioCard>
        ) : studio.selectedPlatform && activeProject ? (
          <StudioCard
            variant="shell"
            impastoTone="canvas"
            impastoClassName="z-30 opacity-[0.78]"
            impastoTestId="bible-container-impasto-border"
            className="flex-1 min-h-0 mx-2.5 sm:mx-3.5 mb-2.5 sm:mb-3.5"
          >
            <div className="relative z-10 h-full overflow-y-auto">
              <PlatformBibleView
                project={activeProject}
                platformId={studio.selectedPlatform}
                generating={studio.generatingPlatformId === studio.selectedPlatform}
                generationError={studio.blueprintError}
                runningSeo={seo.runningSeo}
                seoError={seo.seoError}
                onBackToHub={() => actions.studio.selectPlatform(null)}
                onSwitchPlatform={(nextPlatform) =>
                  actions.studio.selectPlatform(nextPlatform)
                }
                onGenerateBlueprint={actions.studio.generatePlatformBlueprint}
                onRunEtsySeo={actions.seo.runEtsySeo}
                onAskDirector={(prefill) =>
                  actions.studio.openDirectorWithDraft(prefill)
                }
              />
            </div>
          </StudioCard>
        ) : (
          <StudioHubView
            experimentLab={experimentLab}
            labInitialTab={labInitialTab}
            onOpenLabWithTab={handleOpenLab}
          />
        )}

        {/* Slide-Over Studio Drawers & Modals (Orchestrated by StudioSystemState) */}
        <ProjectsDrawer
          open={workspace.projectsDrawerOpen}
          projects={studio.projects}
          activeProjectId={activeProject?.id ?? null}
          onClose={() => actions.workspace.setProjectsDrawerOpen(false)}
          onSelectProject={actions.studio.selectProject}
          onCreateProject={() => void actions.studio.createProject()}
          onDeleteProject={actions.studio.deleteProject}
        />

        <TrendRadarDrawer />

        <DirectorDrawer
          open={workspace.directorDrawerOpen}
          project={activeProject}
          sendingChat={studio.sendingChat}
          chatError={studio.chatError}
          draftOverride={studio.draftOverride}
          onClose={() => actions.workspace.setDirectorDrawerOpen(false)}
          onConsumeDraftOverride={actions.studio.consumeDraftOverride}
          onSendMessage={actions.studio.sendChat}
        />

        <SkillInsightsDrawer />

        <CompareSkillRulesModal
          open={workspace.compareRulesOpen}
          harness={studio.skillHarness}
          pruning={studio.pruningHarness}
          onClose={() => actions.workspace.setCompareRulesOpen(false)}
          onPruneRules={actions.studio.pruneSkillHarness}
          onRestoreRule={actions.studio.restoreSkillRule}
        />

        {activeProject && (
          <SkillRuleSandboxModal
            open={workspace.sandboxModal.open}
            project={activeProject}
            activeScene={activeScene}
            harness={studio.skillHarness}
            initialRuleId={workspace.sandboxModal.ruleId}
            onClose={actions.workspace.closeSandboxModal}
            onCommitRule={actions.studio.commitSandboxRule}
            onCreateRule={actions.studio.createSandboxRule}
          />
        )}
      </div>
    </StudioSystemProvider>
  );
}
