import React, { useEffect } from 'react';
import { ArrowUpDown, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  CARD_CATEGORIES_ORDER,
  CARD_CATEGORY_META,
  CARD_SORT_PRESETS,
  CARD_TIERS_ORDER,
  CARD_TIER_SPECS,
  type CardSortPresetId,
} from '../utils/cardHierarchy';
import { useCardSortPreferences } from '../hooks/useCardSortPreferences';

interface CardSortDrawerProps {
  onNotify?: (message: string) => void;
}

const PRESET_LIST: Array<Exclude<CardSortPresetId, 'custom'>> = [
  'balanced',
  'production_first',
  'growth_first',
  'utility_first',
];

function formatOverrideLabel(cardId: string): string {
  if (cardId.startsWith('stage-')) {
    const map: Record<string, string> = {
      'stage-design': 'Aşama 01 · Tasarım',
      'stage-production': 'Aşama 02 · Prodüksiyon',
      'stage-post': 'Aşama 03 · Post-Prodüksiyon',
      'stage-publish': 'Aşama 04 · Yayın & Büyüme',
    };
    return map[cardId] ?? cardId;
  }
  if (cardId.startsWith('platform:')) return `Kanal · ${cardId.slice(9)}`;
  if (cardId.startsWith('scene:')) return `Sahne · ${cardId.slice(6)}`;
  if (cardId.startsWith('project:')) return `Proje · ${cardId.slice(8, 22)}`;
  if (cardId.startsWith('trend:')) return `Trend · ${cardId.slice(6, 22)}`;
  return cardId;
}

/**
 * Calm, non-intrusive right slide-over manager for user-defined card importance
 * and category weights. Any slider or preset change automatically rearranges
 * every studio card view in real time.
 */
export const CardSortDrawer: React.FC<CardSortDrawerProps> = ({ onNotify }) => {
  const {
    prefs,
    isCustom,
    drawerOpen,
    setDrawerOpen,
    selectPreset,
    setTierWeight,
    setCategoryWeight,
    clearCardImportance,
    resetPreferences,
  } = useCardSortPreferences();

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, setDrawerOpen]);

  if (!drawerOpen) return null;

  const overrideEntries = Object.entries(prefs.importanceOverrides);

  return (
    <div
      className="fixed inset-0 z-[95] flex justify-end bg-black/55 backdrop-blur-xs"
      onClick={() => setDrawerOpen(false)}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Kart Sıralama ve Ağırlık Ayarları"
        data-testid="card-sort-drawer"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[388px] h-full bg-[#101014] border-l border-white/[0.08] flex flex-col shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-[15px] font-semibold text-[#F4F4F5] leading-tight">
                Öncelik &amp; Sıralama
              </h2>
              <p className="text-[11.5px] text-[var(--color-ink-muted)] mt-0.5">
                Kartlar seçtiğin ağırlıklara göre anında dizilir.
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Sıralama panelini kapat"
            data-testid="card-sort-close-btn"
            onClick={() => setDrawerOpen(false)}
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[var(--color-ink-muted)] hover:text-[#F4F4F5] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Controls */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {/* 1. Quick Presets */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#F4F4F5]">
                Hazır Profiller
              </h3>
              {prefs.presetId === 'custom' && (
                <span className="text-[11px] text-[var(--color-accent)]">Özel</span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-1.5">
              {PRESET_LIST.map((presetId) => {
                const preset = CARD_SORT_PRESETS[presetId];
                const active = prefs.presetId === presetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    data-testid={`sort-preset-${presetId}`}
                    onClick={() => {
                      selectPreset(presetId);
                      onNotify?.(`Sıralama güncellendi: ${preset.label}`);
                    }}
                    className={`text-left rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--color-accent)]/45 bg-[var(--color-accent)]/[0.08]'
                        : 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/[0.12]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#F4F4F5]">{preset.label}</span>
                      {active && (
                        <span className="text-[11px] font-medium text-[var(--color-accent)]">Aktif</span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--color-ink-muted)] mt-0.5 leading-snug">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Tier Weights */}
          <section className="space-y-3 pt-4 border-t border-white/[0.06]">
            <div>
              <h3 className="text-xs font-semibold text-[#F4F4F5]">
                Kademe Ağırlıkları
              </h3>
              <p className="text-[11px] text-[var(--color-ink-muted)] mt-0.5">
                Hangi önem kademesinin üstte yer alacağını belirler.
              </p>
            </div>

            <div className="space-y-3">
              {CARD_TIERS_ORDER.map((tier) => {
                const spec = CARD_TIER_SPECS[tier];
                const val = prefs.tierWeights[tier];
                return (
                  <label key={tier} className="block space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--color-ink-secondary)]">{spec.categoryLabel}</span>
                      <span className="font-mono text-[11px] text-[#F4F4F5] tabular-nums">
                        {val}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={val}
                      data-testid={`tier-weight-slider-${tier}`}
                      aria-label={`${spec.categoryLabel} ağırlığı`}
                      onChange={(e) => setTierWeight(tier, Number(e.target.value))}
                      className="w-full accent-[var(--color-accent)] cursor-pointer"
                    />
                  </label>
                );
              })}
            </div>
          </section>

          {/* 3. Category Weights */}
          <section className="space-y-3 pt-4 border-t border-white/[0.06]">
            <div>
              <h3 className="text-xs font-semibold text-[#F4F4F5]">
                Kategori Ağırlıkları
              </h3>
              <p className="text-[11px] text-[var(--color-ink-muted)] mt-0.5">
                Yüksek ağırlıklı kategoriler aşama ve modüllerde öne geçer.
              </p>
            </div>

            <div className="space-y-3">
              {CARD_CATEGORIES_ORDER.map((cat) => {
                const meta = CARD_CATEGORY_META[cat];
                const val = prefs.categoryWeights[cat];
                return (
                  <label key={cat} className="block space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--color-ink-secondary)]">{meta.label}</span>
                      <span className="font-mono text-[11px] text-[#F4F4F5] tabular-nums">
                        {val}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={val}
                      data-testid={`category-weight-slider-${cat}`}
                      aria-label={`${meta.label} kategori ağırlığı`}
                      onChange={(e) => setCategoryWeight(cat, Number(e.target.value))}
                      className="w-full accent-[var(--color-accent)] cursor-pointer"
                    />
                  </label>
                );
              })}
            </div>
          </section>

          {/* 4. Per-Card User Importance Overrides */}
          {overrideEntries.length > 0 && (
            <section className="space-y-2.5 pt-4 border-t border-white/[0.06]">
              <h3 className="text-xs font-semibold text-[#F4F4F5]">
                Sabitlenen Kartlar ({overrideEntries.length})
              </h3>
              <div className="space-y-1.5">
                {overrideEntries.map(([cardId, score]) => (
                  <div
                    key={cardId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-white/[0.025] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <ArrowUpDown className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                      <span className="text-[#F4F4F5] truncate">{formatOverrideLabel(cardId)}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[11px] text-[var(--color-accent)] tabular-nums">
                        {score}
                      </span>
                      <button
                        type="button"
                        onClick={() => clearCardImportance(cardId)}
                        aria-label={`${formatOverrideLabel(cardId)} önceliğini kaldır`}
                        className="text-[11px] text-[var(--color-ink-muted)] hover:text-red-300 cursor-pointer"
                      >
                        Kaldır
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-white/[0.06] flex items-center justify-between gap-2 shrink-0 bg-[#0D0D10]">
          <button
            type="button"
            disabled={!isCustom}
            data-testid="card-sort-reset-btn"
            onClick={() => {
              resetPreferences();
              onNotify?.('Kart ağırlıkları varsayılana sıfırlandı');
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-[var(--color-ink-secondary)] hover:text-[#F4F4F5] hover:bg-white/[0.06] disabled:opacity-35 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Sıfırla</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="inline-flex items-center justify-center h-8 px-4 rounded-lg bg-[#F4F4F5] hover:bg-white text-[#09090B] text-xs font-semibold transition-colors cursor-pointer"
          >
            Tamam
          </button>
        </div>
      </aside>
    </div>
  );
};
