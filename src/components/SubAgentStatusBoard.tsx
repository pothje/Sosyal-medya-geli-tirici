import React from 'react';
import { CheckCircle2, AlertCircle, Clock, Loader2 } from 'lucide-react';
import type { StudioProject } from '../utils/studioEngine';
import type { StudioSubAgentId } from '../utils/studioSubAgents';
import type { WorkspaceDeskId } from '../utils/studioSubAgentDesks';
import {
  computeStatusBoardSummary,
  computeSubAgentStatusRows,
  type SubAgentErrorTarget,
  type SubAgentRuntimeState,
} from '../utils/subAgentStatusBoard';

interface SubAgentStatusBoardProps {
  project: StudioProject;
  selectedDeskId: WorkspaceDeskId;
  selectedSceneId: string;
  sendingChat: boolean;
  runningSeo: boolean;
  runningSubAgent: { sceneId: string; agentId: StudioSubAgentId } | null;
  runningFullPipelineSceneId: string | null;
  chatError?: string | null;
  seoError?: string | null;
  failedSubAgent?: SubAgentErrorTarget | null;
  onSelectDesk: (deskId: WorkspaceDeskId) => void;
  onSelectScene: (sceneId: string) => void;
}

function renderStateIcon(state: SubAgentRuntimeState) {
  switch (state) {
    case 'running':
      return <Loader2 className="w-3.5 h-3.5 text-[var(--color-accent)] animate-spin shrink-0" />;
    case 'ready':
      return <CheckCircle2 className="w-3.5 h-3.5 text-[var(--color-ready)] shrink-0" />;
    case 'error':
      return <AlertCircle className="w-3.5 h-3.5 text-[#F07A8C] shrink-0" />;
    default:
      return <Clock className="w-3.5 h-3.5 text-[var(--color-ink-muted)] shrink-0" />;
  }
}

export const SubAgentStatusBoard: React.FC<SubAgentStatusBoardProps> = ({
  project,
  selectedDeskId,
  selectedSceneId,
  sendingChat,
  runningSeo,
  runningSubAgent,
  runningFullPipelineSceneId,
  chatError,
  seoError,
  failedSubAgent,
  onSelectDesk,
  onSelectScene,
}) => {
  const rows = computeSubAgentStatusRows({
    project,
    activeSceneId: selectedSceneId,
    sendingChat,
    runningSeo,
    runningSubAgent,
    runningFullPipelineSceneId,
    chatError,
    seoError,
    failedSubAgent,
  });
  const summary = computeStatusBoardSummary(rows);

  return (
    <div data-testid="subagent-status-board" className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-mono text-[var(--color-ink-muted)] tabular-nums">
          <span className="text-[#F3F1EC] font-semibold">
            {summary.readyCount}/{summary.totalCount} Hazır
          </span>
          <span aria-hidden="true">·</span>
          <span>%{summary.overallPercent}</span>
        </div>

        {project.scenes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Sahne seçimi">
            {project.scenes.map((scene, idx) => {
              const active = scene.id === selectedSceneId;
              return (
                <button
                  key={scene.id}
                  type="button"
                  data-active={active ? 'true' : 'false'}
                  onClick={() => onSelectScene(scene.id)}
                  className={`btn-tactile btn-tactile-tab px-2 py-1 rounded-md border text-[11px] font-mono cursor-pointer ${
                    active
                      ? 'btn-tactile-selected border-[var(--color-accent)]/60 bg-[var(--color-accent)]/15 text-[#F3F1EC]'
                      : 'border-white/[0.08] bg-white/[0.02] text-[var(--color-ink-muted)] hover:text-[#F3F1EC]'
                  }`}
                >
                  S{String(idx + 1).padStart(2, '0')}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {rows.map((row) => {
          const isSelected = row.deskId === selectedDeskId;
          return (
            <button
              key={row.deskId}
              type="button"
              data-active={isSelected ? 'true' : 'false'}
              onClick={() => onSelectDesk(row.deskId)}
              className={`btn-tactile btn-tactile-card text-left p-3 rounded-xl border cursor-pointer space-y-2 ${
                isSelected
                  ? 'border-[var(--color-accent)]/60 bg-[var(--color-surface-raised)]'
                  : 'border-white/[0.08] bg-[var(--color-surface)] hover:border-white/[0.16]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: row.ringHex }}
                  />
                  <span className="text-xs font-semibold text-[#F3F1EC] truncate">
                    {row.shortTitle}
                  </span>
                </div>
                {renderStateIcon(row.state)}
              </div>

              <div className="flex items-center justify-between text-[10px] font-mono text-[var(--color-ink-muted)]">
                <span>{row.stateLabel}</span>
                <span className="tabular-nums">{row.metricLabel}</span>
              </div>

              <div className="h-1 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(4, row.progressPercent)}%`,
                    backgroundColor: row.ringHex,
                  }}
                />
              </div>

              <p className="text-[11px] text-[var(--color-ink-secondary)] leading-snug line-clamp-2">
                {row.outputExcerpt}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
};
