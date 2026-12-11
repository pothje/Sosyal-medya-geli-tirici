import React from 'react';
import { Calculator, CalendarPlus, RotateCcw } from 'lucide-react';
import {
  ETSY_PROFIT_ROAS_PRESETS,
  OFFSITE_ADS_FEE_PERCENT,
  formatCurrencyUsd,
  type EtsyProfitRoasInputs,
  type RoasHealthStatus,
} from '../utils/etsyProfitRoas';
import { useStudioSystem } from '../hooks/useStudioSystemState';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';
import { RoasPerformanceD3Chart } from './RoasPerformanceD3Chart';
import { AdDataEntryModal } from './AdDataEntryModal';

const PRESET_TR_LABELS: Record<string, string> = {
  standard: 'Standart',
  scale: 'Reklam Ölçekle',
  holiday: 'Sezon Zirvesi',
};

const STATUS_TR_LABELS: Record<RoasHealthStatus, string> = {
  profitable: 'Kârlı ROAS · Ölçeklemeye hazır',
  organic: 'Organik Satış · Reklam maliyeti sıfır',
  tight: 'Başabaş Sınırında · Dönüşüm optimize edilmeli',
  loss: 'Zarar Bölgesi · Reklam veya fiyat revizyonu gerekli',
  empty: 'Veri bekleniyor',
};

function getStatusAccent(status: RoasHealthStatus): {
  textClass: string;
  barClass: string;
} {
  switch (status) {
    case 'profitable':
    case 'organic':
      return {
        textClass: 'text-[var(--color-ready)]',
        barClass: 'bg-[var(--color-ready)]',
      };
    case 'tight':
      return {
        textClass: 'text-[var(--color-accent)]',
        barClass: 'bg-[var(--color-accent)]',
      };
    case 'loss':
      return {
        textClass: 'text-[#F26D6D]',
        barClass: 'bg-[#F26D6D]',
      };
    default:
      return {
        textClass: 'text-[var(--color-ink-muted)]',
        barClass: 'bg-white/25',
      };
  }
}

export const EtsyProfitRoasCalculator: React.FC = () => {
  const {
    state,
    roasMetrics: metrics,
    roasSummary: historySummary,
    trendSignals,
    actions,
  } = useStudioSystem();

  const { inputs, entries: historyEntries, activePresetId, entryModalOpen } = state.roas;
  const accent = getStatusAccent(metrics.status);

  const updateNumericField = (
    field: Exclude<keyof EtsyProfitRoasInputs, 'offsiteAdsEnabled'>,
    rawValue: string
  ) => {
    const parsed = rawValue.trim() === '' ? 0 : Number(rawValue);
    actions.roas.setInputs({
      ...inputs,
      [field]: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
    });
  };

  return (
    <StudioCard
      as="section"
      variant="elevated"
      padding="md"
      aria-label="Etsy Kâr ve ROAS Hesaplayıcı"
      testId="etsy-profit-roas-calculator"
      data-status={metrics.status}
      className="space-y-5"
    >
      {/* 1. Header Row + Primary Actions + Hover-Impasto Scenario Presets */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
              <h2 className="font-display text-[16px] sm:text-[17px] font-semibold text-[var(--color-ink)] tracking-tight">
                Etsy Kâr &amp; ROAS Hesaplayıcı
              </h2>
            </div>
            <p
              data-testid="roas-status-label"
              className={`text-xs font-medium ${accent.textClass}`}
            >
              {STATUS_TR_LABELS[metrics.status] ?? metrics.statusLabel}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => actions.roas.setEntryModalOpen(true)}
              data-testid="open-ad-data-entry-btn"
              className="btn-tactile btn-tactile-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#0B0D10] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              <span>Reklam Verisi Gir</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <StudioTabBar
            role="group"
            ariaLabel="Hesaplayıcı senaryo şablonları"
            className="inline-flex gap-1 p-1 rounded-full bg-[#0E1116] border border-white/[0.08]"
          >
            {ETSY_PROFIT_ROAS_PRESETS.map((preset, idx) => {
              const isSelected = activePresetId === preset.id;
              return (
                <StudioTabButton
                  key={preset.id}
                  idKey={`roas-preset-${preset.id}`}
                  index={idx}
                  selected={isSelected}
                  role="button"
                  size="xs"
                  shape="pill"
                  aria-pressed={isSelected}
                  testId={`roas-preset-${preset.id}`}
                  onClick={() => actions.roas.applyPreset(preset.id, preset.inputs)}
                >
                  {PRESET_TR_LABELS[preset.id] ?? preset.label}
                </StudioTabButton>
              );
            })}
          </StudioTabBar>

          <button
            type="button"
            onClick={() => actions.roas.reset()}
            aria-label="Hesaplayıcı girdilerini sıfırla"
            data-testid="roas-reset-btn"
            className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#12151B] hover:bg-[#222836] border border-white/[0.12] text-xs font-medium text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Sıfırla</span>
          </button>
        </div>
      </div>

      {/* 2. Primary Financial KPI Readout Strip */}
      <StudioCard
        variant="inset"
        className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-0 sm:divide-x sm:divide-white/[0.08] py-3.5 px-1"
      >
        <div className="px-4 space-y-0.5">
          <p className="text-[11px] font-medium text-[var(--color-ink-muted)]">
            Reklam Getirisi (ROAS)
          </p>
          <p
            data-testid="roas-value"
            className={`font-mono text-2xl font-bold tracking-tight tabular-nums ${accent.textClass}`}
          >
            {metrics.roas !== null
              ? `${metrics.roas.toFixed(2)}x`
              : metrics.status === 'organic'
              ? 'Organik'
              : '0.00x'}
          </p>
          <p
            data-testid="breakeven-roas-value"
            className="font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums"
          >
            Başabaş:{' '}
            {metrics.breakEvenRoas !== null
              ? `${metrics.breakEvenRoas.toFixed(2)}x`
              : '—'}
          </p>
        </div>

        <div className="px-4 space-y-0.5">
          <p className="text-[11px] font-medium text-[var(--color-ink-muted)]">
            Tahmini Kâr / Adet
          </p>
          <p
            data-testid="profit-per-unit-value"
            className={`font-mono text-2xl font-bold tracking-tight tabular-nums ${
              metrics.profitPerUnit > 0
                ? 'text-[var(--color-ready)]'
                : metrics.profitPerUnit < 0
                ? 'text-[#F26D6D]'
                : 'text-[var(--color-ink)]'
            }`}
          >
            {formatCurrencyUsd(metrics.profitPerUnit, true)}
          </p>
          <p className="font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums">
            Kâr Marjı: %{metrics.profitMarginPercent.toFixed(1)}
          </p>
        </div>

        <div className="px-4 space-y-0.5">
          <p className="text-[11px] font-medium text-[var(--color-ink-muted)]">
            Toplam Net Kâr
          </p>
          <p
            data-testid="net-profit-value"
            className={`font-mono text-2xl font-bold tracking-tight tabular-nums ${
              metrics.totalNetProfit > 0
                ? 'text-[#F3F1EC]'
                : metrics.totalNetProfit < 0
                ? 'text-[#F26D6D]'
                : 'text-[var(--color-ink-muted)]'
            }`}
          >
            {formatCurrencyUsd(metrics.totalNetProfit, true)}
          </p>
          <p className="font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums">
            Brüt Gelir: {formatCurrencyUsd(metrics.grossRevenue)}
          </p>
        </div>
      </StudioCard>

      {/* 3. Thin ROAS Progress Bar */}
      <div className="space-y-1.5">
        <div className="h-1.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-200 ${accent.barClass}`}
            style={{ width: `${metrics.roasMeterPercent}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--color-ink-muted)] tabular-nums">
          <span>
            Reklam Maliyeti / Adet: {formatCurrencyUsd(metrics.adSpendPerUnit)}
          </span>
          <span>
            Etsy Kesintisi / Adet: {formatCurrencyUsd(metrics.etsyFeesPerUnit)} (%
            {metrics.effectiveFeeRatePercent})
          </span>
        </div>
      </div>

      {/* 4. Ad Spend & Sales Data Inputs Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label
            htmlFor="roas-ad-spend"
            className="block text-[11px] font-medium text-[var(--color-ink-secondary)]"
          >
            Reklam Harcaması ($)
          </label>
          <input
            id="roas-ad-spend"
            type="number"
            min="0"
            step="5"
            value={inputs.adSpend}
            onChange={(e) => updateNumericField('adSpend', e.target.value)}
            className="w-full h-9 rounded-xl bg-[#0E1116] border border-white/[0.10] focus:border-[var(--color-accent)] px-3 font-mono text-[13px] text-[#F3F1EC] tabular-nums focus:outline-none transition-colors"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="roas-units-sold"
            className="block text-[11px] font-medium text-[var(--color-ink-secondary)]"
          >
            Satış Adedi
          </label>
          <input
            id="roas-units-sold"
            type="number"
            min="0"
            step="1"
            value={inputs.unitsSold}
            onChange={(e) => updateNumericField('unitsSold', e.target.value)}
            className="w-full h-9 rounded-xl bg-[#0E1116] border border-white/[0.10] focus:border-[var(--color-accent)] px-3 font-mono text-[13px] text-[#F3F1EC] tabular-nums focus:outline-none transition-colors"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="roas-sale-price"
            className="block text-[11px] font-medium text-[var(--color-ink-secondary)]"
          >
            Satış Fiyatı / Adet ($)
          </label>
          <input
            id="roas-sale-price"
            type="number"
            min="0"
            step="0.5"
            value={inputs.salePricePerUnit}
            onChange={(e) =>
              updateNumericField('salePricePerUnit', e.target.value)
            }
            className="w-full h-9 rounded-xl bg-[#0E1116] border border-white/[0.10] focus:border-[var(--color-accent)] px-3 font-mono text-[13px] text-[#F3F1EC] tabular-nums focus:outline-none transition-colors"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="roas-cogs"
            className="block text-[11px] font-medium text-[var(--color-ink-secondary)]"
          >
            Ürün Maliyeti / Adet ($)
          </label>
          <input
            id="roas-cogs"
            type="number"
            min="0"
            step="0.5"
            value={inputs.cogsPerUnit}
            onChange={(e) => updateNumericField('cogsPerUnit', e.target.value)}
            className="w-full h-9 rounded-xl bg-[#0E1116] border border-white/[0.10] focus:border-[var(--color-accent)] px-3 font-mono text-[13px] text-[#F3F1EC] tabular-nums focus:outline-none transition-colors"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="roas-shipping"
            className="block text-[11px] font-medium text-[var(--color-ink-secondary)]"
          >
            Kargo / Adet ($)
          </label>
          <input
            id="roas-shipping"
            type="number"
            min="0"
            step="0.5"
            value={inputs.shippingCostPerUnit}
            onChange={(e) =>
              updateNumericField('shippingCostPerUnit', e.target.value)
            }
            className="w-full h-9 rounded-xl bg-[#0E1116] border border-white/[0.10] focus:border-[var(--color-accent)] px-3 font-mono text-[13px] text-[#F3F1EC] tabular-nums focus:outline-none transition-colors"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="roas-etsy-fee"
            className="block text-[11px] font-medium text-[var(--color-ink-secondary)]"
          >
            Etsy Komisyonu (%)
          </label>
          <input
            id="roas-etsy-fee"
            type="number"
            min="0"
            max="100"
            step="0.5"
            value={inputs.etsyFeeRatePercent}
            onChange={(e) =>
              updateNumericField('etsyFeeRatePercent', e.target.value)
            }
            className="w-full h-9 rounded-xl bg-[#0E1116] border border-white/[0.10] focus:border-[var(--color-accent)] px-3 font-mono text-[13px] text-[#F3F1EC] tabular-nums focus:outline-none transition-colors"
          />
        </div>
      </div>

      {/* 5. Offsite Ads Toggle + Unit Economics Waterfall */}
      <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5">
        <label className="inline-flex items-center gap-2 text-xs text-[var(--color-ink-secondary)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={inputs.offsiteAdsEnabled}
            onChange={(e) =>
              actions.roas.setInputs({
                ...inputs,
                offsiteAdsEnabled: e.target.checked,
              })
            }
            data-testid="roas-offsite-ads-checkbox"
            className="w-3.5 h-3.5 rounded border-white/20 bg-[#0E1116] accent-[var(--color-accent)] cursor-pointer"
          />
          <span>%{OFFSITE_ADS_FEE_PERCENT} Etsy Offsite Ads komisyonunu dahil et</span>
        </label>

        <p
          data-testid="roas-unit-waterfall"
          className="font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums"
        >
          {formatCurrencyUsd(inputs.salePricePerUnit)} −{' '}
          {formatCurrencyUsd(inputs.cogsPerUnit + inputs.shippingCostPerUnit)}{' '}
          maliyet − {formatCurrencyUsd(metrics.etsyFeesPerUnit)} kesinti −{' '}
          {formatCurrencyUsd(metrics.adSpendPerUnit)} reklam ={' '}
          <span
            className={
              metrics.profitPerUnit >= 0
                ? 'text-[var(--color-ready)] font-semibold'
                : 'text-[#F26D6D] font-semibold'
            }
          >
            {formatCurrencyUsd(metrics.profitPerUnit, true)}/adet
          </span>
        </p>
      </div>

      {/* 6. D3 Historical Profitability & ROAS Performance Chart (Synced to Trend Radar >=20% Opportunities) */}
      <RoasPerformanceD3Chart
        summary={historySummary}
        breakEvenRoas={metrics.breakEvenRoas}
        onOpenAdDataEntry={() => actions.roas.setEntryModalOpen(true)}
        trendSignals={trendSignals}
        onOpenTrendRadar={() => actions.workspace.setTrendDrawerOpen(true)}
      />

      {/* 7. Ad Data Entry Modal */}
      <AdDataEntryModal
        open={entryModalOpen}
        entries={historyEntries}
        unitEconomics={inputs}
        onClose={() => actions.roas.setEntryModalOpen(false)}
        onSave={actions.roas.saveAdData}
      />
    </StudioCard>
  );
};
