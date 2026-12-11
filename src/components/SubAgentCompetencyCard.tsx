import React from 'react';
import type { WorkspaceDeskId } from '../utils/studioSubAgentDesks';
import { getSubAgentCompetencyCard } from '../utils/subAgentCompetencyCards';
import { ImpastoBrushDivider } from './ImpastoSurface';
import impastoChromaGlaze from '../assets/images/impasto_nocturne_glaze_1796156829897.jpg';
import { StudioCard } from './StudioCard';

interface SubAgentCompetencyCardProps {
  deskId: WorkspaceDeskId;
  isDocked?: boolean;
}

/**
 * Brush-textured atelier 'Yetkinlik Kartı' displayed inside every subagent tab pane.
 * Summarizes the specialist's mission definition (Görev Tanımı) and expected deliverable
 * structure (Beklenen Çıktı Formatı) using unboxed editorial typography and organic
 * CSS mask-image impasto brushstrokes that bloom softly on hover.
 */
export const SubAgentCompetencyCard: React.FC<SubAgentCompetencyCardProps> = ({
  deskId,
  isDocked = true,
}) => {
  const card = getSubAgentCompetencyCard(deskId);

  return (
    <StudioCard
      as="section"
      variant="inset"
      impasto="thin"
      impastoVariant="organic"
      aria-label={`${card.cardTitle} — ${card.disciplineLabel}`}
      testId={`subagent-competency-card-${deskId}`}
      data-impasto-sweep="true"
      className={`impasto-competency-card group/card ${
        isDocked ? 'rounded-[14px] px-3 py-2.5' : 'rounded-[18px] p-4'
      }`}
    >
      {/* Brush-Stroked Impasto Oil-Paint Canvas Backdrop tightened via `impasto-organic-sweep` */}
      <div
        aria-hidden="true"
        data-testid={`competency-brush-backdrop-${deskId}`}
        className="impasto-organic-sweep pointer-events-none select-none absolute inset-0 overflow-hidden rounded-[inherit]"
      >
        <div
          className={`impasto-competency-paint-layer absolute inset-[1px] overflow-hidden impasto-blend-screen ${card.brushMaskClass}`}
        >
          <img
            src={impastoChromaGlaze}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className={`w-full h-full object-cover ${card.cropClass}`}
          />
          <div
            className="impasto-competency-pigment-wash absolute inset-0"
            style={{
              background: `linear-gradient(122deg, ${card.pigmentHex}4A 0%, ${card.pigmentHex}1C 48%, transparent 88%)`,
            }}
          />
        </div>

        {/* Calibrated dark gallery veil ensuring WCAG AA text contrast over textured strokes */}
        <div
          className="absolute inset-0 transition-opacity duration-200 group-hover/card:opacity-90"
          style={{
            background:
              'linear-gradient(110deg, rgba(16,20,28,0.89) 0%, rgba(18,22,31,0.92) 48%, rgba(14,18,25,0.82) 100%)',
          }}
        />
      </div>

      {/* Content — Spacious 2-column editorial layout across the wide right insight card */}
      <div className="relative z-10 space-y-2">
        {/* Top Kicker Row: Clean Unboxed Editorial Metadata */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span
              className="font-mono text-[10px] font-semibold tracking-wide shrink-0"
              style={{ color: card.pigmentHex }}
            >
              {card.cardTitle}
            </span>
            <span aria-hidden="true" className="text-white/20 text-[10px]">
              ·
            </span>
            <span className="font-display text-[12.5px] font-semibold text-[var(--color-ink)] truncate">
              {card.disciplineLabel}
            </span>
          </div>

          <span className="font-mono text-[10px] text-[var(--color-ink-muted)] tabular-nums shrink-0">
            {card.deliveryScope}
          </span>
        </div>

        {/* Tactile Hand-Brushed Impasto Seam */}
        <ImpastoBrushDivider
          orientation="horizontal"
          variant={card.dividerVariant}
          className="opacity-70"
        />

        {/* Wide 2-Column Readability Grid: Mission Definition + Expected Deliverable Format */}
        <div className="grid grid-cols-1 sm:grid-cols-[1.25fr_1fr] gap-2.5 sm:gap-3.5 items-start">
          {/* Mission Definition (Görev Tanımı) */}
          <div className="space-y-0.5 min-w-0">
            <p className="font-mono text-[9.5px] text-[var(--color-ink-muted)]">
              Görev Tanımı
            </p>
            <p className="text-[12px] text-[var(--color-ink-secondary)] leading-[1.52]">
              {card.missionSummary}
            </p>
          </div>

          {/* Expected Output Format (Beklenen Çıktı Formatı) */}
          <div className="pt-2 sm:pt-0 sm:pl-3 border-t sm:border-t-0 sm:border-l border-white/[0.08] space-y-1 min-w-0">
            <p className="font-mono text-[9.5px] text-[var(--color-ink-muted)]">
              Beklenen Çıktı ·{' '}
              <span className="font-display text-[11px] font-semibold text-[var(--color-ink)]">
                {card.outputFormatTitle}
              </span>
            </p>

            <p
              data-testid={`competency-output-fields-${deskId}`}
              className="font-mono text-[10.5px] text-[var(--color-ink-secondary)] leading-[1.45]"
            >
              {card.outputFields.map((field, index) => (
                <React.Fragment key={field}>
                  {index > 0 && (
                    <span aria-hidden="true" className="mx-1.5 text-white/25">
                      ·
                    </span>
                  )}
                  <span className="text-[var(--color-ink)]/92">{field}</span>
                </React.Fragment>
              ))}
            </p>
          </div>
        </div>
      </div>
    </StudioCard>
  );
};
