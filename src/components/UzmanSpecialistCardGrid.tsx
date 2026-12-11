import React from 'react';
import {
  ArrowUpRight,
  Camera,
  Clapperboard,
  Feather,
  Layers,
  Loader2,
  Palette,
  Search,
  Sun,
  Volume2,
} from 'lucide-react';
import type { WorkspaceDeskId } from '../utils/studioSubAgentDesks';
import {
  type UzmanInsightGridCard,
  resolveUzmanGridLayoutSpec,
} from '../utils/subAgentCompetencyCards';

const DESK_ICONS: Record<
  WorkspaceDeskId,
  React.ComponentType<{ className?: string }>
> = {
  senarist: Feather,
  sanat_set: Palette,
  kurgu_hareket: Clapperboard,
  goruntu_kamera: Camera,
  isik_renk: Sun,
  ses_foley: Volume2,
  master_prompt: Layers,
  etsy_seo: Search,
};

interface UzmanSpecialistCardGridProps {
  cards: UzmanInsightGridCard[];
  selectedDeskId: WorkspaceDeskId;
  readyCount: number;
  isDocked: boolean;
  onSelectDesk: (deskId: WorkspaceDeskId) => void;
}

/**
 * Minimalist, tightly padded 2-column specialist card grid for StudioHubView's
 * right-hand 'Uzman Ekip' panel. Eliminates dead vertical whitespace via natural
 * top-down flow (`justify-start`) and weaves a subtle `impasto-organic-sweep`
 * painterly glaze across the grid for serene visual continuity and crisp legibility.
 */
export const UzmanSpecialistCardGrid: React.FC<UzmanSpecialistCardGridProps> = React.memo(({
  cards,
  isDocked,
  onSelectDesk,
}) => {
  const layout = resolveUzmanGridLayoutSpec({ isDocked, focusMode: false });

  return (
    <section
      aria-label="Uzman ekip kart ızgarası"
      data-testid="uzman-card-grid-section"
      data-impasto-sweep="true"
      className="relative"
    >
      {/* Unified Ambient `impasto-organic-sweep` Flow Backing Across the Grid */}
      <div
        aria-hidden="true"
        data-testid="uzman-grid-sweep-backdrop"
        className="impasto-organic-sweep impasto-css-brush-glaze impasto-blend-screen pointer-events-none select-none absolute -inset-1 z-0 rounded-[16px] opacity-[0.22]"
      />

      <div
        role="tablist"
        aria-orientation="horizontal"
        aria-label="Uzman sub-agent çalışma masaları"
        data-testid="subagent-vertical-tablist"
        data-layout="card-grid"
        className={`relative z-10 ${layout.gridClass}`}
      >
        {cards.map((card) => {
          const Icon = DESK_ICONS[card.deskId];
          const isSelected = card.isSelected;
          const ringState = card.state;

          return (
            <button
              key={card.deskId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              data-active={isSelected ? 'true' : 'false'}
              data-impasto-sweep="true"
              data-testid={`subagent-vtab-${card.deskId}`}
              title={`${card.title} — ${card.disciplineLabel}`}
              onClick={() => onSelectDesk(card.deskId)}
              className={`group impasto-card-item relative overflow-hidden rounded-[12px] ${layout.cardPaddingClass} ${layout.cardMinHeightClass} text-left transition-all duration-200 ease-out hover:-translate-y-[1px] cursor-pointer flex flex-col justify-start gap-1.5 border ${
                isSelected
                  ? 'bg-[#262019]/95 text-[#F5F1E8] border-[#F2E8D5]/[0.20] shadow-[0_10px_24px_-14px_rgba(0,0,0,0.88)]'
                  : ringState === 'error'
                    ? 'bg-[#261614]/90 hover:bg-[#301B18] text-[#FCA5A5] border-[#F26D6D]/30'
                    : 'bg-[#1B1612]/82 hover:bg-[#241E18]/94 text-[var(--color-ink-secondary)] hover:text-[#F5F1E8] border-[#F2E8D5]/[0.08] hover:border-[#F2E8D5]/[0.16]'
              }`}
            >
              {/* Tactile `impasto-organic-sweep` Diagonal Pigment Glaze */}
              <div
                aria-hidden="true"
                data-testid={`uzman-card-sweep-${card.deskId}`}
                className={`${layout.sweepOverlayClass} pointer-events-none select-none absolute inset-0 overflow-hidden rounded-[inherit] transition-opacity duration-300 ${
                  isSelected
                    ? 'opacity-[0.82]'
                    : 'opacity-[0.30] group-hover:opacity-[0.70]'
                }`}
              >
                <div
                  className="absolute inset-0"
                  style={{
                    background: `radial-gradient(92% 88% at 96% 4%, ${card.pigmentHex}34 0%, ${card.pigmentHex}12 42%, transparent 74%)`,
                  }}
                />
                <div
                  className="absolute inset-x-0 top-0 h-9 opacity-45"
                  style={{
                    background: `linear-gradient(124deg, transparent 18%, ${card.pigmentHex}1E 64%, ${card.pigmentHex}32 100%)`,
                  }}
                />
              </div>

              {/* Hand-Swept Top Pigment Crest Modulated via `impasto-organic-sweep` */}
              <span
                aria-hidden="true"
                className={`${layout.sweepAccentBarClass} pointer-events-none absolute inset-x-0 top-0 h-[2px] z-10 transition-opacity duration-200 ${
                  isSelected
                    ? 'opacity-100'
                    : 'opacity-[0.38] group-hover:opacity-90'
                }`}
                style={{ backgroundColor: card.pigmentHex }}
              />

              {/* Compact Top Block: Icon + Name + Discipline Subtitle Tightly Paired */}
              <div className="relative z-10 min-w-0">
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                        ringState === 'error'
                          ? 'text-[#F26D6D]'
                          : isSelected
                            ? card.pigmentTextClass
                            : 'text-[var(--color-ink-muted)] group-hover:text-[#F3F1EC]'
                      }`}
                    />
                    <span className="font-display text-[13px] font-semibold leading-tight text-[#F3F1EC] truncate">
                      {card.shortTitle}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {ringState === 'running' ? (
                      <Loader2 className="w-3 h-3 shrink-0 animate-spin text-[var(--color-accent)]" />
                    ) : (
                      <span
                        aria-label={card.stateLabel}
                        title={card.stateLabel}
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          ringState === 'ready'
                            ? 'bg-[var(--color-ready)] shadow-[0_0_6px_rgba(115,184,126,0.68)]'
                            : ringState === 'error'
                              ? 'bg-[#F26D6D]'
                              : 'bg-[#F2E8D5]/[0.20]'
                        }`}
                      />
                    )}
                    <ArrowUpRight className="w-3 h-3 text-[var(--color-ink-muted)] opacity-0 -translate-x-0.5 group-hover:opacity-100 group-hover:translate-x-0 transition-all shrink-0" />
                  </div>
                </div>

                <p className="mt-0.5 text-[10.5px] font-medium leading-snug text-[var(--color-ink-muted)] truncate">
                  {card.disciplineLabel}
                </p>
              </div>

              {/* Clean, High-Contrast 3-Line Excerpt Flowing Directly Below */}
              <p
                className={`relative z-10 text-[11.5px] leading-[1.45] line-clamp-3 ${
                  isSelected
                    ? 'text-[#F5F1E8]'
                    : 'text-[#CFC6B4] group-hover:text-[#F5F1E8]'
                }`}
              >
                {card.insightExcerpt}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
});
