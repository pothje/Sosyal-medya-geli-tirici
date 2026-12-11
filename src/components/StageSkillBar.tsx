import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, FlaskConical } from 'lucide-react';
import type { WorkflowStageId } from '../utils/studioWorkflowEngine';
import {
  FINDING_KIND_META,
  STAGE_LABELS_TR,
  type ProvenPlaybook,
  type StudioFinding,
} from '../utils/experimentLabEngine';

interface StageSkillBarProps {
  stage: WorkflowStageId;
  stageFindings: StudioFinding[];
  activePlaybook: ProvenPlaybook | null;
  onOpenLab: (tab?: 'ab' | 'findings' | 'playbooks') => void;
}

/**
 * Quiet, unboxed contextual strip at the top of each workflow stage showing
 * the active Proven Playbook and stage-specific findings (techniques, hooks, rules, settings)
 * without pill clutter.
 */
export const StageSkillBar: React.FC<StageSkillBarProps> = ({
  stage,
  stageFindings,
  activePlaybook,
  onOpenLab,
}) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      data-testid={`stage-skill-bar-${stage}`}
      className="border-b border-white/[0.07] pb-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0 text-[var(--color-ink-secondary)]">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="btn-tactile btn-tactile-ghost inline-flex items-center gap-1.5 text-[var(--color-ink)] hover:text-[var(--color-accent)] font-medium cursor-pointer"
          >
            <span>{STAGE_LABELS_TR[stage]} Skilleri</span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--color-accent)]">
              ({stageFindings.length})
            </span>
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
            )}
          </button>

          <span aria-hidden="true" className="text-white/20">
            ·
          </span>

          <span className="text-[var(--color-ink-muted)] truncate max-w-[340px]">
            Reçete:{' '}
            <strong className="font-medium text-[var(--color-ink-secondary)]">
              {activePlaybook ? activePlaybook.name : 'Seçilmedi'}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onOpenLab('playbooks')}
            className="btn-tactile btn-tactile-ghost inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            <span>Reçete Seç</span>
          </button>
          <span aria-hidden="true" className="text-white/15">
            /
          </span>
          <button
            type="button"
            onClick={() => onOpenLab('ab')}
            className="btn-tactile btn-tactile-ghost inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--color-ink-secondary)] hover:text-[var(--color-accent)] cursor-pointer whitespace-nowrap"
          >
            <FlaskConical className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            <span>A/B Dene</span>
          </button>
        </div>
      </div>

      {expanded && (
        <div className="pt-1 grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {stageFindings.length === 0 ? (
            <p className="text-xs text-[var(--color-ink-muted)]">
              Henüz aktif bulgu yok.
            </p>
          ) : (
            stageFindings.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-white/[0.07] bg-[var(--color-surface)] px-3.5 py-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--color-ink-muted)]">
                  <span className="font-medium text-[var(--color-accent)]">
                    {FINDING_KIND_META[item.kind].label}
                  </span>
                  <span className="font-mono tabular-nums">Skor %{item.score}</span>
                </div>
                <p className="text-xs font-semibold text-[var(--color-ink)]">{item.title}</p>
                <p className="text-[11.5px] text-[var(--color-ink-secondary)] leading-relaxed">
                  {item.content}
                </p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
