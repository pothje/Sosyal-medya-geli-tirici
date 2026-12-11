import React from 'react';
import { resolveCardTierSpec, type CardHierarchyTier } from '../utils/cardHierarchy';

interface HierarchySectionProps {
  tier: CardHierarchyTier;
  title: string;
  subtitle?: string;
  singular?: boolean;
  meta?: React.ReactNode;
  testId?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Minimal, breathable editorial section header separating studio views by
 * importance tier without verbose lead-in sentence clutter.
 */
export const HierarchySection: React.FC<HierarchySectionProps> = ({
  tier,
  title,
  subtitle: _subtitle,
  singular: _singular = false,
  meta,
  testId,
  className = '',
  children,
}) => {
  const spec = resolveCardTierSpec(tier);

  return (
    <section
      data-testid={testId}
      data-hierarchy-tier={tier}
      className={`${spec.sectionSpacingClass} ${className}`.trim()}
    >
      <div
        className={`flex items-center justify-between gap-4 ${
          tier === 'utility' ? 'pt-3 border-t border-white/[0.05]' : ''
        }`}
      >
        <h2 className={`${spec.sectionTitleClass} truncate`}>{title}</h2>
        {meta && (
          <div className="font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums shrink-0 flex items-center gap-2">
            {meta}
          </div>
        )}
      </div>

      {children}
    </section>
  );
};
