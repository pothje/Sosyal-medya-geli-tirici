import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Plus, Trash2 } from 'lucide-react';
import { computeHistoricalPerformanceSeries, formatCurrencyUsd, normalizeDailyAdEntries, type DailyAdPerformanceEntry, type EtsyProfitRoasInputs } from '../utils/etsyProfitRoas';
import { StudioModal } from './StudioModal';

interface AdDataEntryModalProps {
  open: boolean;
  entries: DailyAdPerformanceEntry[];
  unitEconomics: EtsyProfitRoasInputs;
  onClose: () => void;
  onSave: (nextEntries: DailyAdPerformanceEntry[], syncTotalsToCalculator: boolean) => void;
}

function getNextSuggestedDate(entries: DailyAdPerformanceEntry[]): string {
  if (entries.length === 0) return '2026-12-01';
  const last = [...entries].sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.date ?? '2026-11-30';
  const parsed = new Date(`${last}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return '2026-12-01';
  parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed.toISOString().slice(0, 10);
}

const INPUT_CLS = 'w-full h-9 rounded-xl bg-[var(--color-panel)] border border-white/[0.10] focus:border-[var(--color-accent)] px-2.5 font-mono text-xs text-[#F3F1EC] tabular-nums focus:outline-none';
const CELL_INPUT_CLS = 'h-8 rounded-lg bg-[#120F0C] border border-white/[0.10] focus:border-[var(--color-accent)] px-2 font-mono text-xs text-[#F3F1EC] tabular-nums focus:outline-none';

export const AdDataEntryModal: React.FC<AdDataEntryModalProps> = ({ open, entries, unitEconomics, onClose, onSave }) => {
  const [draftRows, setDraftRows] = useState<DailyAdPerformanceEntry[]>(entries);
  const [newDate, setNewDate] = useState(() => getNextSuggestedDate(entries));
  const [newAdSpend, setNewAdSpend] = useState('35');
  const [newRevenue, setNewRevenue] = useState('220');
  const [syncTotals, setSyncTotals] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraftRows(entries);
    setNewDate(getNextSuggestedDate(entries));
    setNewAdSpend('35');
    setNewRevenue('220');
    setFormError(null);
  }, [open, entries]);

  const previewSummary = useMemo(() => computeHistoricalPerformanceSeries(draftRows, unitEconomics), [draftRows, unitEconomics]);

  const handleAddDailyRow = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanDate = newDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return setFormError('Please enter a valid date (YYYY-MM-DD).');
    const spend = Number(newAdSpend);
    const rev = Number(newRevenue);
    if (!Number.isFinite(spend) || spend < 0 || !Number.isFinite(rev) || rev < 0) {
      return setFormError('Ad spend and attributed sales revenue must be zero or positive.');
    }
    setFormError(null);
    const merged = normalizeDailyAdEntries([...draftRows, { id: `ad-${cleanDate}`, date: cleanDate, adSpend: spend, attributedRevenue: rev }]);
    setDraftRows(merged);
    setNewDate(getNextSuggestedDate(merged));
  };

  const handleUpdateRow = (dateKey: string, field: 'adSpend' | 'attributedRevenue', rawVal: string) => {
    const num = rawVal.trim() === '' ? 0 : Number(rawVal);
    setDraftRows((prev) => prev.map((row) => (row.date === dateKey ? { ...row, [field]: Number.isFinite(num) && num >= 0 ? num : 0 } : row)));
  };

  return (
    <StudioModal
      open={open} onClose={onClose} mode="modal" size="lg" zIndexClass="z-[90]"
      panelClassName="max-w-2xl max-h-[88vh]" ariaLabel="Günlük Reklam Verisi Girişi"
      testId="ad-data-entry-modal" closeTestId="ad-data-close-btn" closeAriaLabel="Reklam verisi penceresini kapat"
      kicker="Canlı ROAS Veri Akışı" icon={<Calendar className="w-4 h-4 text-[var(--color-accent)]" />}
      title="Günlük Reklam Verisi Girişi"
      subtitle="Harcama ve satış kayıtlarınız D3 kâr grafiği, ROAS Raporu ve Korelasyon analizlerini anında günceller."
      subHeader={
        <form onSubmit={handleAddDailyRow} className="px-5 py-3.5 bg-[#1C1713] border-b border-white/[0.08] space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-4 space-y-1">
              <label htmlFor="ad-entry-new-date" className="block text-[11px] font-medium text-[var(--color-ink-secondary)]">Tarih</label>
              <input id="ad-entry-new-date" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} data-testid="ad-entry-new-date" className={INPUT_CLS} />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <label htmlFor="ad-entry-new-spend" className="block text-[11px] font-medium text-[var(--color-ink-secondary)]">Günlük Reklam ($)</label>
              <input id="ad-entry-new-spend" type="number" min="0" step="0.5" value={newAdSpend} onChange={(e) => setNewAdSpend(e.target.value)} data-testid="ad-entry-new-spend" className={INPUT_CLS} />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <label htmlFor="ad-entry-new-revenue" className="block text-[11px] font-medium text-[var(--color-ink-secondary)]">Reklam Satışı ($)</label>
              <input id="ad-entry-new-revenue" type="number" min="0" step="1" value={newRevenue} onChange={(e) => setNewRevenue(e.target.value)} data-testid="ad-entry-new-revenue" className={INPUT_CLS} />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" data-testid="ad-entry-quick-add-btn" className="w-full h-9 inline-flex items-center justify-center gap-1 rounded-full bg-[var(--color-surface)] hover:bg-[#332A21] border border-white/[0.12] text-xs font-semibold text-[#F3F1EC] transition-colors whitespace-nowrap cursor-pointer">
                <Plus className="w-3.5 h-3.5 text-[var(--color-accent)]" /><span>Ekle</span>
              </button>
            </div>
          </div>
          {formError && <p role="alert" className="text-xs text-[#FCA5A5]">{formError}</p>}
        </form>
      }
      bodyClassName="px-5 py-3"
      footerClassName="bg-[#1C1713] space-y-3"
      footer={
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-[var(--color-ink-muted)]">
            <span>
              {previewSummary.totalDays} gün · Harcama: <strong className="text-[#F3F1EC]">{formatCurrencyUsd(previewSummary.totalAdSpend)}</strong> · Satış: <strong className="text-[#F3F1EC]">{formatCurrencyUsd(previewSummary.totalRevenue)}</strong>
            </span>
            <span>
              Ort. ROAS: <strong className="text-[var(--color-ready)]">{previewSummary.blendedRoas !== null ? `${previewSummary.blendedRoas.toFixed(2)}x` : '—'}</strong> · Net:{' '}
              <strong className={previewSummary.totalNetProfit >= 0 ? 'text-[var(--color-ready)]' : 'text-[#F26D6D]'}>{formatCurrencyUsd(previewSummary.totalNetProfit, true)}</strong>
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[var(--color-ink-secondary)] cursor-pointer select-none">
              <input type="checkbox" checked={syncTotals} onChange={(e) => setSyncTotals(e.target.checked)} data-testid="ad-data-sync-totals-checkbox" className="w-3.5 h-3.5 rounded border-white/20 bg-[#1E1914] accent-[var(--color-accent)] cursor-pointer" />
              <span>Aylık toplamları hesaplayıcıya senkronize et</span>
            </label>
            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-full bg-[var(--color-surface)] hover:bg-[#332A21] border border-white/[0.08] text-xs font-semibold text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] transition-colors cursor-pointer">Vazgeç</button>
              <button type="button" onClick={() => onSave(normalizeDailyAdEntries(draftRows), syncTotals)} data-testid="ad-data-save-btn" className="px-4 py-2 rounded-full bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap">
                Kaydet &amp; Tüm Grafikleri Güncelle
              </button>
            </div>
          </div>
        </>
      }
    >
      {previewSummary.points.length === 0 ? (
        <div className="py-10 text-center text-xs text-[var(--color-ink-muted)]">Henüz günlük kayıt yok. Yukarıdan tarih ve harcama ekleyerek D3 grafiğini doldurun.</div>
      ) : (
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-white/[0.08] text-[10.5px] font-mono text-[var(--color-ink-muted)]">
              <th className="py-2 pr-2 font-medium">Tarih</th>
              <th className="py-2 px-2 font-medium">Reklam ($)</th>
              <th className="py-2 px-2 font-medium">Satış ($)</th>
              <th className="py-2 px-2 font-medium text-right">ROAS</th>
              <th className="py-2 px-2 font-medium text-right">Tahm. Kâr</th>
              <th className="py-2 pl-2 font-medium text-right w-9"><span className="sr-only">Sil</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {previewSummary.points.map((point) => (
              <tr key={point.date} data-testid={`ad-entry-row-${point.date}`} className="hover:bg-white/[0.02]">
                <td className="py-2 pr-2 font-mono text-xs text-[#F3F1EC] whitespace-nowrap tabular-nums">{point.date}</td>
                <td className="py-1.5 px-2">
                  <input type="number" min="0" step="0.5" aria-label={`Ad spend for ${point.date}`} value={point.adSpend} onChange={(e) => handleUpdateRow(point.date, 'adSpend', e.target.value)} className={`w-24 ${CELL_INPUT_CLS}`} />
                </td>
                <td className="py-1.5 px-2">
                  <input type="number" min="0" step="1" aria-label={`Attributed sales for ${point.date}`} value={point.attributedRevenue} onChange={(e) => handleUpdateRow(point.date, 'attributedRevenue', e.target.value)} className={`w-28 ${CELL_INPUT_CLS}`} />
                </td>
                <td className="py-2 px-2 font-mono text-xs text-right text-[var(--color-ink-secondary)] tabular-nums whitespace-nowrap">{point.roas !== null ? `${point.roas.toFixed(2)}x` : 'Org'}</td>
                <td className={`py-2 px-2 font-mono text-xs font-semibold text-right tabular-nums whitespace-nowrap ${point.isProfitable ? 'text-[var(--color-ready)]' : 'text-[#F26D6D]'}`}>{formatCurrencyUsd(point.netProfit, true)}</td>
                <td className="py-1.5 pl-2 text-right">
                  <button type="button" onClick={() => setDraftRows((p) => p.filter((r) => r.date !== point.date))} aria-label={`Delete entry for ${point.date}`} className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--color-ink-muted)] hover:text-[#F26D6D] hover:bg-[#F26D6D]/10 transition-colors cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </StudioModal>
  );
};
