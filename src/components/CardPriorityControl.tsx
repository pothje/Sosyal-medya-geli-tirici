import React from 'react';
import { ArrowUp, Pin } from 'lucide-react';
import { useCardSortPreferences } from '../hooks/useCardSortPreferences';

interface CardPriorityControlProps {
  cardId: string;
  label: string;
  compact?: boolean;
  onChanged?: (boosted: boolean) => void;
}

/**
 * Quiet, unobtrusive per-card priority toggle that boosts or resets a card's
 * user-defined importance (100 vs default), automatically rearranging the grid.
 */
export const CardPriorityControl: React.FC<CardPriorityControlProps> = ({
  cardId,
  label,
  compact = false,
  onChanged,
}) => {
  const { prefs, toggleCardBoost } = useCardSortPreferences();
  const isBoosted = (prefs.importanceOverrides[cardId] ?? 0) >= 95;

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const boosted = toggleCardBoost(cardId);
    onChanged?.(boosted);
  };

  return (
    <button
      type="button"
      data-testid={`boost-card-${cardId}`}
      aria-pressed={isBoosted}
      aria-label={isBoosted ? `${label} kartının önceliğini normal yap` : `${label} kartını öne çıkar`}
      title={isBoosted ? 'Önceliği normalleştir' : 'Önemini artırıp öne taşı'}
      onClick={handleClick}
      className={`inline-flex items-center justify-center gap-1 rounded-lg transition-all duration-150 cursor-pointer shrink-0 ${
        compact ? 'w-7 h-7' : 'h-7 px-2 text-[11px] font-medium'
      } ${
        isBoosted
          ? 'bg-[var(--color-accent)]/15 border border-[var(--color-accent)]/40 text-[var(--color-accent)]'
          : 'border border-transparent text-[var(--color-ink-muted)]/75 hover:text-[#F4F4F5] hover:bg-white/[0.08]'
      }`}
    >
      {isBoosted ? <Pin className="w-3.5 h-3.5" /> : <ArrowUp className="w-3.5 h-3.5" />}
      {!compact && <span>{isBoosted ? 'Öncelikli' : 'Öne Al'}</span>}
    </button>
  );
};
