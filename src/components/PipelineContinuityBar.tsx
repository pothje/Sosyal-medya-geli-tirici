import React from 'react';
import { ArrowRight, Check } from 'lucide-react';
import type { ProjectStageId } from '../utils/workspaceArchitecture';
import type {
  NextBestAction,
  PipelineContinuitySnapshot,
  StageContextRibbon,
} from '../utils/pipelineContinuity';

interface PipelineContinuityBarProps {
  activeStage: ProjectStageId;
  continuity: PipelineContinuitySnapshot;
  ribbon: StageContextRibbon;
  onSelectStage: (stage: ProjectStageId) => void;
  onExecuteNextAction: (action: NextBestAction) => void;
  onExecuteForwardHandoff: (ribbon: StageContextRibbon) => void;
}

/**
 * Slim, modern single-row contextual continuity strip.
 * Eliminates duplicating the 4-stage sidebar on desktop while surfacing live
 * inherited context and one calm next-step action. Compact 4-step strip shows on mobile.
 */
export const PipelineContinuityBar: React.FC<PipelineContinuityBarProps> = ({
  activeStage,
  continuity,
  ribbon,
  onSelectStage,
  onExecuteNextAction,
  onExecuteForwardHandoff,
}) => {
  const { stages, nextAction, overallPercent } = continuity;
  const visibleItems = ribbon.inheritedItems.slice(0, 3);

  return (
    <section
      aria-label="Üretim akışı bütünlüğü"
      data-testid="pipeline-continuity-bar"
      className="rounded-xl border border-white/[0.06] bg-[#111115] overflow-hidden"
    >
      {/* Mobile-only compact 4-step switcher (Desktop already has the authoritative Sidebar) */}
      <div className="grid grid-cols-4 lg:hidden border-b border-white/[0.06] divide-x divide-white/[0.06]">
        {stages.map((stage) => {
          const isCurrent = stage.id === activeStage;
          const isCompleted = stage.status === 'completed';
          return (
            <button
              key={stage.id}
              type="button"
              data-testid={`continuity-stage-${stage.id}`}
              aria-current={isCurrent ? 'step' : undefined}
              onClick={() => onSelectStage(stage.id)}
              className={`h-9 px-2 inline-flex items-center justify-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                isCurrent
                  ? 'bg-white/[0.07] text-[#F4F4F5]'
                  : 'text-[var(--color-ink-muted)] hover:text-[#F4F4F5]'
              }`}
            >
              {isCompleted ? (
                <Check className="w-3 h-3 text-[var(--color-ready)] shrink-0" />
              ) : (
                <span className={`font-mono text-[10px] ${isCurrent ? 'text-[var(--color-accent)]' : ''}`}>
                  {stage.stepCode}
                </span>
              )}
              <span className="truncate">{stage.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Single-Row Slim Contextual Action Strip */}
      <div className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div key={activeStage} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs min-w-0 animate-continuity-ribbon">
          <div className="inline-flex items-center gap-2 shrink-0">
            <div className="w-16 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--color-accent)] transition-all duration-300"
                style={{ width: `${overallPercent}%` }}
              />
            </div>
            <span className="font-mono text-[11.5px] font-medium text-[#F4F4F5] tabular-nums">
              %{overallPercent}
            </span>
          </div>

          <span aria-hidden="true" className="text-white/15">·</span>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--color-ink-secondary)] min-w-0">
            {visibleItems.map((item, idx) => (
              <React.Fragment key={`${item}-${idx}`}>
                {idx > 0 && <span aria-hidden="true" className="text-white/20">·</span>}
                <span className="truncate max-w-[220px]">{item}</span>
              </React.Fragment>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 min-w-0">
          {ribbon.forwardTarget.stage !== activeStage && ribbon.forwardTarget.actionKind !== 'copy_pack' && (
            <button
              type="button"
              data-testid="continuity-forward-stage-btn"
              onClick={() => onExecuteForwardHandoff(ribbon)}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium text-[var(--color-ink-secondary)] hover:text-[#F4F4F5] hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap max-w-full"
            >
              <span className="truncate">{ribbon.forwardLabel}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--color-ink-muted)] shrink-0" />
            </button>
          )}

          <button
            type="button"
            data-testid="continuity-next-action-btn"
            onClick={() => onExecuteNextAction(nextAction)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--color-accent)]/15 hover:bg-[var(--color-accent)]/25 border border-[var(--color-accent)]/30 text-[var(--color-accent-strong)] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap max-w-full"
          >
            <span className="truncate">Sıradaki: {nextAction.label}</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>
    </section>
  );
};
