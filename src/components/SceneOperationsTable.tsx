import React from 'react';
import { ArrowRight, Check, Film, Image as ImageIcon, Plus, ScanSearch } from 'lucide-react';
import type { SceneOperationRow } from '../utils/operationsBoard';
import { StudioCard } from './StudioCard';

interface SceneOperationsTableProps {
  rows: SceneOperationRow[];
  onRunSceneAction: (row: SceneOperationRow) => void;
  onAddScene: () => void;
}

/**
 * High-clarity Operations Matrix for tracking and executing every scene
 * from Prompt -> FLUX 3 Keyframe -> MiniMax H3 Video -> Post-Production X-Ray
 * with zero redundant indicators and 1-click handoff.
 */
export const SceneOperationsTable: React.FC<SceneOperationsTableProps> = ({
  rows,
  onRunSceneAction,
  onAddScene,
}) => {
  return (
    <StudioCard
      tier="primary"
      padding="none"
      impasto="medium"
      impastoVariant="organic"
      testId="scene-operations-table"
      className="overflow-hidden"
    >
      {/* Desktop Table Header */}
      <div className="relative z-10 hidden md:grid md:grid-cols-[minmax(0,2.2fr)_92px_108px_118px_156px] items-center gap-3 px-5 py-3 bg-[#14100C]/85 border-b border-[#F2E8D5]/[0.08] text-[11px] font-medium text-[var(--color-ink-muted)]">
        <span>Sahne</span>
        <span>Prompt</span>
        <span>FLUX 3 Kare</span>
        <span>MiniMax H3</span>
        <span className="text-right">Sıradaki İşlem</span>
      </div>

      {rows.length === 0 ? (
        <div className="relative z-10 p-8 text-center space-y-3">
          <p className="text-xs text-[var(--color-ink-secondary)]">
            Bu projede henüz sahne yok. İlk sahneyi ekleyip üretim hattını başlatabilirsin.
          </p>
          <button
            type="button"
            data-testid="ops-add-first-scene-btn"
            onClick={onAddScene}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#F5F1E8] hover:bg-[var(--color-accent)] text-[#120E0B] text-xs font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>İlk Sahneyi Ekle</span>
          </button>
        </div>
      ) : (
        <div className="relative z-10 divide-y divide-[#F2E8D5]/[0.06]">
          {rows.map((row) => {
            const { scene, hasPrompt, hasImage, hasVideo, imageUrl, actionLabel, actionTarget } = row;
            const isComplete = actionTarget === 'post_xray';

            return (
              <div
                key={scene.id}
                data-testid={`ops-scene-row-${scene.id}`}
                className="px-5 py-3.5 hover:bg-[#F2E8D5]/[0.03] transition-colors flex flex-col gap-3 md:grid md:grid-cols-[minmax(0,2.2fr)_92px_108px_118px_156px] md:items-center md:gap-3"
              >
                {/* Scene Identity + Thumbnail */}
                <div className="flex items-center gap-3 min-w-0">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt={scene.title}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-lg object-cover border border-[#F2E8D5]/[0.14] shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-[#120E0B] border border-[#F2E8D5]/[0.09] flex items-center justify-center font-mono text-[11px] font-medium text-[var(--color-accent)] shrink-0">
                      {scene.id}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] text-[var(--color-accent)] shrink-0">
                        {scene.id}
                      </span>
                      <span className="text-[13.5px] font-medium text-[#F5F1E8] truncate">
                        {scene.title}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums shrink-0">
                        · {scene.durationSec} sn
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[var(--color-ink-muted)] truncate mt-0.5">
                      {scene.visualNote || scene.imagePrompt || 'Sahne notu eklenmedi'}
                    </p>
                  </div>
                </div>

                {/* Mobile compact status strip */}
                <div className="flex md:hidden items-center gap-3 text-[11px] font-mono tabular-nums">
                  <span className={hasPrompt ? 'text-[var(--color-ready)]' : 'text-[var(--color-ink-muted)]'}>
                    {hasPrompt ? '✓ Prompt' : '○ Prompt'}
                  </span>
                  <span className={hasImage ? 'text-[var(--color-ready)]' : 'text-[var(--color-ink-muted)]'}>
                    {hasImage ? '✓ FLUX' : '○ FLUX'}
                  </span>
                  <span className={hasVideo ? 'text-[var(--color-ready)]' : 'text-[var(--color-ink-muted)]'}>
                    {hasVideo ? '✓ Video' : '○ Video'}
                  </span>
                </div>

                {/* Desktop Prompt State */}
                <div className="hidden md:flex items-center gap-1.5 text-xs">
                  {hasPrompt ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--color-ready)] shrink-0" />
                      <span className="text-[var(--color-ink-secondary)]">Hazır</span>
                    </>
                  ) : (
                    <span className="text-[var(--color-ink-muted)]">Eksik</span>
                  )}
                </div>

                {/* Desktop FLUX 3 Frame State */}
                <div className="hidden md:flex items-center gap-1.5 text-xs">
                  <ImageIcon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      hasImage ? 'text-[var(--color-ready)]' : 'text-[var(--color-ink-muted)]/60'
                    }`}
                  />
                  <span className={hasImage ? 'text-[var(--color-ready)] font-medium' : 'text-[var(--color-ink-muted)]'}>
                    {hasImage ? 'Hazır' : 'Bekliyor'}
                  </span>
                </div>

                {/* Desktop MiniMax H3 Video State */}
                <div className="hidden md:flex items-center gap-1.5 text-xs">
                  <Film
                    className={`w-3.5 h-3.5 shrink-0 ${
                      hasVideo ? 'text-[var(--color-ready)]' : 'text-[var(--color-ink-muted)]/60'
                    }`}
                  />
                  <span className={hasVideo ? 'text-[var(--color-ready)] font-medium' : 'text-[var(--color-ink-muted)]'}>
                    {hasVideo ? 'Hazır' : 'Bekliyor'}
                  </span>
                </div>

                {/* 1-Click Direct Execution Action */}
                <div className="flex md:justify-end">
                  <button
                    type="button"
                    data-testid={`ops-scene-action-${scene.id}`}
                    onClick={() => onRunSceneAction(row)}
                    className={`inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap w-full md:w-auto ${
                      isComplete
                        ? 'bg-[var(--color-ready-soft)] hover:bg-[var(--color-ready)]/24 text-[var(--color-ready)] border border-[var(--color-ready)]/30'
                        : row.recommendedEngine === 'minimax_h3'
                          ? 'bg-[var(--color-accent)]/18 hover:bg-[var(--color-accent)]/28 text-[#F5D09D] border border-[var(--color-accent)]/35'
                          : 'bg-[#F2E8D5]/[0.07] hover:bg-[var(--color-accent)] hover:text-[#120E0B] text-[#F5F1E8] border border-[#F2E8D5]/[0.12]'
                    }`}
                  >
                    {isComplete ? (
                      <ScanSearch className="w-3.5 h-3.5 shrink-0" />
                    ) : null}
                    <span>{actionLabel}</span>
                    {!isComplete && <ArrowRight className="w-3 h-3 shrink-0 opacity-75" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quiet Footer Action Row */}
      <div className="relative z-10 px-5 py-3 bg-[#14100C]/80 border-t border-[#F2E8D5]/[0.07] flex items-center justify-between gap-3">
        <span className="text-[11.5px] text-[var(--color-ink-muted)]">
          Herhangi bir sahneden tek tıkla Colab Video Studio’ya geçip FLUX 3 kare veya MiniMax H3 video üretebilirsin.
        </span>
        <button
          type="button"
          data-testid="ops-add-scene-btn"
          onClick={onAddScene}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium text-[var(--color-accent)] hover:text-[#F5F1E8] hover:bg-[#F2E8D5]/[0.07] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Sahne Ekle</span>
        </button>
      </div>
    </StudioCard>
  );
};
