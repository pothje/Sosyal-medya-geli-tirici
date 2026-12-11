import React from 'react';
import {
  Clapperboard,
  Compass,
  Film,
  LayoutGrid,
  Rocket,
} from 'lucide-react';
import {
  WORKFLOW_STAGES,
  type WorkflowStageId,
  type WorkflowStageReadiness,
} from '../utils/studioWorkflowEngine';

interface WorkflowStageDockProps {
  activeStage: WorkflowStageId;
  readiness: Record<WorkflowStageId, WorkflowStageReadiness>;
  onSelectStage: (stage: WorkflowStageId) => void;
}

const STAGE_ICONS: Record<
  WorkflowStageId,
  React.ComponentType<{ className?: string }>
> = {
  research: Compass,
  planning: LayoutGrid,
  production: Clapperboard,
  colab: Film,
  post: Rocket,
};

/**
 * Clean, high-contrast Nocturne Wood floating workflow dock for the 5 studio stages:
 * 01 Araştırma -> 02 Planlama -> 03 Prodüksiyon -> 04 Colab Studio -> 05 Post & Yayın
 */
export const WorkflowStageDock: React.FC<WorkflowStageDockProps> = ({
  activeStage,
  readiness,
  onSelectStage,
}) => {
  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onSelectStage(WORKFLOW_STAGES[(idx + 1) % WORKFLOW_STAGES.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSelectStage(
        WORKFLOW_STAGES[
          (idx - 1 + WORKFLOW_STAGES.length) % WORKFLOW_STAGES.length
        ].id
      );
    }
  };

  return (
    <div
      data-testid="workflow-stage-dock"
      className="pointer-events-none absolute inset-x-0 bottom-3.5 sm:bottom-4 z-30 flex justify-center px-2.5 sm:px-4"
    >
      <div className="pointer-events-auto relative max-w-full rounded-[18px] bg-[#15110E] border border-[#F2E8D5]/[0.16] shadow-[0_22px_52px_-8px_rgba(0,0,0,0.96),0_6px_18px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,244,224,0.12)]">
        <nav
          role="tablist"
          aria-label="Stüdyo üretim aşamaları"
          className="relative flex items-center gap-1 p-1.5 overflow-x-auto sm:overflow-visible no-scrollbar"
        >
          {WORKFLOW_STAGES.map((stage, idx) => {
            const Icon = STAGE_ICONS[stage.id];
            const isSelected = activeStage === stage.id;
            const info = readiness[stage.id];

            return (
              <button
                key={stage.id}
                id={`hub-tab-${stage.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls="hub-active-module-stage"
                tabIndex={isSelected ? 0 : -1}
                data-testid={`workflow-dock-${stage.id}`}
                data-active={isSelected ? 'true' : 'false'}
                title={`${stage.stepLabel} · ${stage.label} (${info.metric}) · Alt+${idx + 1}`}
                onClick={() => onSelectStage(stage.id)}
                onKeyDown={(e) => handleKeyDown(e, idx)}
                className={`group btn-tactile btn-tactile-tab relative inline-flex items-center justify-center gap-2 h-10 px-3 sm:px-4 rounded-[12px] border text-[12.5px] sm:text-[13px] whitespace-nowrap shrink-0 cursor-pointer select-none focus-visible:outline-none ${
                  isSelected
                    ? 'btn-tactile-selected bg-[#31261C] border-[#E58D45]/80 text-[#FFFBF4] font-semibold'
                    : 'bg-transparent border-transparent text-[#BEB3A5] font-medium hover:bg-[#272019] hover:border-[#F2E8D5]/[0.24] hover:text-[#FFFBF4]'
                }`}
              >
                <span
                  className={`font-mono text-[10.5px] font-semibold tabular-nums transition-colors duration-75 ${
                    isSelected
                      ? 'text-[var(--color-accent)]'
                      : 'text-[#877C70] group-hover:text-[#DFD5C5]'
                  }`}
                >
                  {stage.stepLabel}
                </span>

                <Icon
                  className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 transition-colors duration-75 ${
                    isSelected
                      ? 'text-[var(--color-accent)]'
                      : 'text-[#A69B8E] group-hover:text-[var(--color-accent)]'
                  }`}
                />

                <span className="tracking-tight">{stage.shortLabel}</span>

                {info.status !== 'idle' && (
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      info.status === 'ready'
                        ? 'bg-[var(--color-ready)]'
                        : 'bg-[var(--color-accent)]/75'
                    }`}
                  />
                )}

                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -bottom-px left-1/2 -translate-x-1/2 w-8 h-[2px] rounded-full bg-[var(--color-accent)]"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
