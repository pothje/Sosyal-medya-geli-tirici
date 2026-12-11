import React, { useState } from 'react';
import {
  ArrowDownToLine,
  MessageSquarePlus,
  Radar,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import {
  ProjectTrendTip,
  TREND_DND_MIME,
  parseDraggedTrendPayload,
} from '../utils/studioEngine';
import { useStudioSystem } from '../hooks/useStudioSystemState';
import { resolveStudioModuleCardProps } from '../utils/studioSurfaceStyles';
import { StudioCard } from './StudioCard';

const PLATFORM_LABELS: Record<ProjectTrendTip['platform'], string> = {
  etsy: 'Etsy',
  pinterest: 'Pinterest',
  both: 'Etsy & Pinterest',
};

const MOMENTUM_LABELS: Record<ProjectTrendTip['momentum'], string> = {
  peak: 'Zirve Talep',
  rising: 'Yükseliyor',
  emerging: 'Erken Fırsat',
};

export const TrendTipsPanel: React.FC = () => {
  const { state, activeProject, correlation, actions } = useStudioSystem();
  const [isOver, setIsOver] = useState(false);

  const tips = activeProject?.trendTips ?? [];
  const draggingTrend = state.trend.draggingTrend;
  const flashToken = state.trend.trendFlashToken;
  const missingTrendSeoCount = correlation.missingTrendSeoKeywords.length;
  const trendSyncFeedback =
    state.seo.lastFeedback?.kind === 'trend_sync'
      ? state.seo.lastFeedback.message
      : null;

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isOver) setIsOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsOver(false);

    const raw =
      e.dataTransfer.getData(TREND_DND_MIME) || e.dataTransfer.getData('text/plain');
    const parsed = parseDraggedTrendPayload(raw) ?? draggingTrend;
    if (parsed) {
      void actions.trend.attachTrendTip(parsed);
    }
  };

  const isDragActive = Boolean(draggingTrend) || isOver;

  return (
    <StudioCard
      as="section"
      {...resolveStudioModuleCardProps()}
      testId="trend-tips-panel"
      aria-label="Trend İpuçları paneli"
      onDragOver={handleDragOver}
      onDragEnter={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      key={`tips-${flashToken}`}
      className={`flex flex-col gap-4 transition-colors ${
        isOver
          ? 'border-2 border-dashed border-[var(--color-accent)] bg-[var(--color-accent-soft)]'
          : isDragActive
          ? 'border-2 border-dashed border-[var(--color-accent)]/75'
          : ''
      } ${flashToken > 0 ? 'animate-studio-flash' : ''}`}
    >
      <div className="relative z-10 pb-3.5 border-b border-[var(--color-rule)] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          <Radar className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
          <h3 className="font-display text-base font-semibold text-[var(--color-ink)]">
            Trend İpuçları
          </h3>
          <span className="font-mono text-xs text-[var(--color-ink-muted)] tabular-nums">
            ({tips.length})
          </span>
          <span className="text-white/15 select-none hidden sm:inline" aria-hidden="true">
            ·
          </span>
          <span
            data-testid="trend-seo-overlap-metric"
            className="font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums"
          >
            Trend→SEO{' '}
            <span className="text-[var(--color-ready)] font-semibold">
              %{correlation.trendToSeoOverlapPct}
            </span>{' '}
            · {correlation.seoTagCount}/13 etiket
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {missingTrendSeoCount > 0 && (
            <button
              type="button"
              data-testid="trend-tips-sync-seo-btn"
              onClick={() => actions.seo.syncTrendKeywordsToSeo()}
              className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] bg-[#18221A] hover:bg-[#223224] border border-[#3CD09E]/40 text-[11.5px] font-semibold text-[#A7F3D0] hover:text-[#F3F1EC] cursor-pointer"
            >
              <Tag className="w-3 h-3 text-[#3CD09E]" />
              <span>SEO’ya Aktar (+{missingTrendSeoCount})</span>
            </button>
          )}
          <button
            type="button"
            data-testid="trend-tips-open-radar-btn"
            onClick={() => actions.workspace.setTrendDrawerOpen(true)}
            className="btn-tactile btn-tactile-ghost text-xs font-semibold text-[var(--color-accent)] hover:text-[var(--color-accent-strong)] cursor-pointer"
          >
            {tips.length > 0 ? 'Radardan Ekle' : 'Trend Radarını Aç'}
          </button>
        </div>
      </div>

      {trendSyncFeedback && (
        <div
          role="status"
          data-testid="trend-tips-sync-feedback"
          className="relative z-10 px-3.5 py-2 rounded-xl bg-[var(--color-ready-soft)] border border-[var(--color-ready)]/30 text-xs text-[var(--color-ready)] font-medium"
        >
          {trendSyncFeedback}
        </div>
      )}

      {isDragActive && (
        <div className="relative z-10 rounded-lg border border-dashed border-[var(--color-accent)] bg-[var(--color-accent-soft)] px-4 py-3 flex items-center gap-2 text-xs font-semibold text-[var(--color-accent)]">
          <ArrowDownToLine className="w-4 h-4 shrink-0" />
          <span>
            {draggingTrend
              ? `“${draggingTrend.title}” kartını buraya bırakarak Trend İpuçlarına ekleyin`
              : 'Trend kartını buraya bırakarak projeye ekleyin'}
          </span>
        </div>
      )}

      <div className="relative z-10">
        {tips.length === 0 ? (
          <p className="text-xs text-[var(--color-ink-muted)]">
            Trend Radarından kart ekleyin veya buraya sürükleyin.
          </p>
        ) : (
          <div
            className={`grid gap-4 sm:gap-5 xl:gap-6 ${
              !state.workspace.sidebarCollapsed && state.workspace.subAgentPanelOpen
                ? 'grid-cols-1 xl:grid-cols-2'
                : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
            }`}
          >
            {tips.map((tip) => (
              <StudioCard
                as="article"
                variant="interactive"
                padding="md"
                key={tip.id}
                testId="trend-tip-card"
                className="min-h-[228px] flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-mono text-[var(--color-accent)]">
                        {PLATFORM_LABELS[tip.platform]} · {MOMENTUM_LABELS[tip.momentum]}
                      </p>
                      <h4 className="font-display text-sm font-semibold text-[var(--color-ink)] leading-snug mt-0.5">
                        {tip.title}
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={() => void actions.trend.removeTrendTip(tip.id)}
                      aria-label={`'${tip.title}' trend ipucunu kaldır`}
                      className="p-1 rounded text-[var(--color-ink-muted)] hover:text-[#F26D6D] hover:bg-[#F26D6D]/15 transition-colors shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {tip.summary && (
                    <p className="text-xs text-[var(--color-ink-muted)] leading-relaxed line-clamp-2">
                      {tip.summary}
                    </p>
                  )}

                  {tip.suggestedHook && (
                    <p className="text-xs text-[var(--color-ink-secondary)] pt-1 leading-snug">
                      “{tip.suggestedHook}”
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--color-rule)]">
                  {tip.suggestedHook && (
                    <button
                      type="button"
                      onClick={() =>
                        actions.studio.patchActiveProject({ hook: tip.suggestedHook })
                      }
                      className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border border-[var(--color-rule-strong)] hover:border-[var(--color-accent)] text-[11px] font-semibold text-[var(--color-ink)] cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3 text-[var(--color-accent)]" />
                      <span>Kancaya Uygula</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      actions.studio.openDirectorWithDraft(
                        `"${tip.title}" (${tip.platform}) trend ipucunu aktif projenin kanca, sahne planı ve prodüksiyon inciline yansıt.`
                      )
                    }
                    className="btn-tactile btn-tactile-primary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#0E0B09] text-xs font-semibold cursor-pointer"
                  >
                    <MessageSquarePlus className="w-3 h-3" />
                    <span>Yönetmene Aktar</span>
                  </button>
                </div>
              </StudioCard>
            ))}
          </div>
        )}
      </div>
    </StudioCard>
  );
};
