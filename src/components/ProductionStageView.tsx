import React, { useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Clapperboard, Layers } from 'lucide-react';
import type { ColabEngineId } from '../utils/colabStudio';
import { useStudioSystem } from '../hooks/useStudioSystemState';
import { HubStoryboardPanel } from './HubStoryboardPanel';
import { SubAgentStatusBoard } from './SubAgentStatusBoard';
import { StudioCard } from './StudioCard';

interface ProductionStageViewProps {
  onSendSceneToColab: (sceneId: string, engine: ColabEngineId) => void;
  onGoToColab: () => void;
}

/**
 * Stage 03 · Prodüksiyon
 * Re-integrates the storyboard scene cards (with 6-department SceneSubAgentDrawer)
 * and an on-demand collapsible SubAgentStatusBoard without permanent sidebar clutter.
 */
export const ProductionStageView: React.FC<ProductionStageViewProps> = ({
  onSendSceneToColab,
  onGoToColab,
}) => {
  const { state, activeProject: project, resolvedSceneId, actions } = useStudioSystem();
  const { studio, seo } = state;
  const [showStatusBoard, setShowStatusBoard] = useState(false);

  if (!project) return null;

  return (
    <section
      aria-label="Prodüksiyon storyboard ve branş yönetimi"
      data-testid="production-stage-view"
      className="space-y-5 pb-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Clapperboard className="w-4 h-4 text-[var(--color-accent)]" />
          <h2 className="font-display text-[17px] sm:text-[18px] font-semibold text-[#F3F1EC] tracking-tight">
            03 · Prodüksiyon & Sahne Akışı
          </h2>
        </div>

        <button
          type="button"
          data-testid="production-next-colab-btn"
          onClick={onGoToColab}
          className="btn-tactile btn-tactile-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#0E0B09] text-xs font-semibold cursor-pointer whitespace-nowrap"
        >
          <span>Colab Studio’ya Geç</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Main Storyboard + 6-Department SceneSubAgentDrawer + Direct Colab Handoff */}
      <HubStoryboardPanel
        project={project}
        runningSubAgent={studio.runningSubAgent}
        runningFullPipelineSceneId={studio.runningFullPipelineSceneId}
        subAgentError={studio.subAgentError}
        onPatchProject={(patch) => actions.studio.patchActiveProject(patch)}
        onAskDirector={(prefill) => actions.studio.openDirectorWithDraft(prefill)}
        onRunSingleSubAgent={actions.studio.runSingleSubAgent}
        onRunFullSubAgentPipeline={actions.studio.runFullSubAgentPipeline}
        onSendToColab={onSendSceneToColab}
      />

      {/* On-Demand Collapsible Branch Readiness Overview (Re-integrated SubAgentStatusBoard) */}
      <StudioCard variant="surface" padding="none" className="overflow-hidden">
        <button
          type="button"
          data-testid="toggle-branch-status-board"
          aria-expanded={showStatusBoard}
          onClick={() => setShowStatusBoard((v) => !v)}
          className="btn-tactile btn-tactile-ghost relative z-10 w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-white/[0.03] cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
            <span className="text-xs font-semibold text-[#F3F1EC]">
              Uzman Masa Durumu (8)
            </span>
          </div>
          {showStatusBoard ? (
            <ChevronUp className="w-4 h-4 text-[var(--color-ink-muted)] shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[var(--color-ink-muted)] shrink-0" />
          )}
        </button>

        {showStatusBoard && (
          <div className="relative z-10 p-3 sm:p-4 border-t border-white/[0.07]">
            <SubAgentStatusBoard
              project={project}
              selectedDeskId={studio.selectedDeskId}
              selectedSceneId={resolvedSceneId}
              sendingChat={studio.sendingChat}
              runningSeo={seo.runningSeo}
              runningSubAgent={studio.runningSubAgent}
              runningFullPipelineSceneId={studio.runningFullPipelineSceneId}
              chatError={studio.chatError}
              seoError={seo.seoError}
              failedSubAgent={studio.failedSubAgent}
              onSelectDesk={(deskId) => actions.studio.selectDesk(deskId)}
              onSelectScene={(sceneId) => actions.studio.selectScene(sceneId)}
            />
          </div>
        )}
      </StudioCard>
    </section>
  );
};
