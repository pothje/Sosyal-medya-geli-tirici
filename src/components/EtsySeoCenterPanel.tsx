import React, { useState } from 'react';
import { Check, Copy, Flame, Loader2, RefreshCw, Search, Sparkles, Tag } from 'lucide-react';
import { useStudioSystem } from '../hooks/useStudioSystemState';
import { resolveEtsyListingTitle } from '../utils/studioEngine';
import { resolveStudioModuleCardProps } from '../utils/studioSurfaceStyles';
import { StudioCard } from './StudioCard';

const QUICK_SEO_FOCUS_CHIPS = [
  'Yılbaşı & özel gün hediyesi',
  'El yapımı ahşap zanaat odağı',
  'Koleksiyonluk yetişkin puzzle',
  'Anne & sevgiliye anlamlı hediye',
];

export const EtsySeoCenterPanel: React.FC = () => {
  const { state, activeProject: project, correlation, actions } = useStudioSystem();
  const { seo } = state;
  const [focusNote, setFocusNote] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [appliedTitle, setAppliedTitle] = useState(false);

  if (!project) return null;

  const etsySeo = project.etsySeo ?? null;
  const tagCount = etsySeo?.tags.length ?? 0;
  const titleText = resolveEtsyListingTitle(etsySeo, project.title);
  const headlineTipNote = etsySeo?.headlineTip && etsySeo.headlineTip.trim() !== titleText.trim() ? etsySeo.headlineTip.trim() : null;

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    } catch { /* ignore */ }
  };

  const handleApplyTitle = () => {
    if (!titleText.trim()) return;
    actions.studio.patchActiveProject({ title: titleText.trim() });
    setAppliedTitle(true);
    window.setTimeout(() => setAppliedTitle(false), 1800);
  };

  const appendChip = (chip: string) => {
    setFocusNote((prev) => {
      const clean = prev.trim();
      if (!clean) return chip;
      return clean.toLowerCase().includes(chip.toLowerCase()) ? prev : `${clean}, ${chip}`;
    });
  };

  return (
    <StudioCard as="section" {...resolveStudioModuleCardProps()} testId="etsy-seo-center-panel" aria-label="Etsy SEO ve Vitrin Stüdyosu" className="flex flex-col gap-5">
      <div className="relative z-10 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Search className="w-4 h-4 text-[var(--color-ready)] shrink-0" />
            <h2 className="font-display text-lg sm:text-[19px] font-semibold text-[var(--color-ink)]">Etsy SEO & Vitrin Stüdyosu</h2>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11.5px] tabular-nums shrink-0">
            <span className={tagCount >= 13 ? 'text-[var(--color-ready)] font-semibold' : 'text-[var(--color-accent)] font-semibold'}>{tagCount}/13 etiket</span>
            <span aria-hidden="true" className="text-white/20">·</span>
            <span className="text-[var(--color-ink-secondary)]">Trend uyumu <strong className="text-[#F3F1EC]">%{correlation.trendToSeoOverlapPct}</strong></span>
          </div>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); if (!seo.runningSeo) void actions.seo.runEtsySeo(focusNote.trim()); }} className="space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text" value={focusNote} onChange={(e) => setFocusNote(e.target.value)} disabled={seo.runningSeo}
              placeholder="SEO odağı (isteğe bağlı)..."
              data-testid="seo-center-focus-input"
              className="flex-1 min-w-0 h-10 rounded-[10px] bg-[#130F0C] border border-[#F2E8D5]/[0.11] focus:border-[var(--color-accent)] px-3.5 text-[13px] text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none transition-colors"
            />
            <button
              type="submit" disabled={seo.runningSeo} data-testid="seo-center-run-btn"
              className="btn-tactile btn-tactile-primary inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-[10px] bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#0E0B09] text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {seo.runningSeo ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /><span>Optimize Ediliyor...</span></> : (
                <>{etsySeo ? <RefreshCw className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}<span>{etsySeo ? 'SEO Paketini Yenile' : 'SEO Paketi Oluştur'}</span></>
              )}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_SEO_FOCUS_CHIPS.map((chip) => (
              <button key={chip} type="button" disabled={seo.runningSeo} onClick={() => appendChip(chip)}
                className="btn-tactile btn-tactile-secondary px-2.5 py-1 rounded-[8px] bg-[#211B16] hover:bg-[#31261C] border border-[#F2E8D5]/[0.10] text-[11px] font-medium text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] cursor-pointer">
                + {chip}
              </button>
            ))}
          </div>
        </form>

        {seo.seoError && <div className="rounded-[10px] px-3.5 py-2.5 bg-[#F26D6D]/12 border border-[#F26D6D]/30 text-xs text-[#FCA5A5]">{seo.seoError}</div>}
        {seo.lastFeedback && (
          <div className="rounded-[10px] px-3.5 py-2 bg-[#3CD09E]/12 border border-[#3CD09E]/30 text-xs text-[#86EFAC] flex items-center justify-between gap-2">
            <span>{seo.lastFeedback.message}</span>
            <button type="button" onClick={() => actions.seo.setFeedback(null)} className="text-[11px] font-semibold text-[#86EFAC]/80 hover:text-white cursor-pointer">Kapat</button>
          </div>
        )}
      </div>

      {correlation.trendBulletinNicheMismatch && correlation.trendBulletinNicheFocus && (
        <StudioCard variant="inset" padding="sm" testId="seo-trend-niche-mismatch-banner" className="relative z-10 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0 text-xs text-[var(--color-ink-secondary)]">
            <Flame className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
            <span>Trend Radarı farklı bir nişten (<strong className="text-[#F3F1EC]">{correlation.trendBulletinNicheFocus}</strong>) kaldığı için ilgisiz etiketler otomatik filtrelendi.</span>
          </div>
          <button type="button" onClick={() => actions.workspace.setTrendDrawerOpen(true)}
            className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#29221B] hover:bg-[#332A21] border border-white/[0.12] text-[11.5px] font-semibold text-[var(--color-accent)] cursor-pointer whitespace-nowrap">
            <RefreshCw className="w-3 h-3" /><span>Bu Niş İçin Tara</span>
          </button>
        </StudioCard>
      )}

      {(correlation.missingTrendSeoKeywords.length > 0 || correlation.trendToSeoOverlapCount > 0) && (
        <StudioCard variant="inset" padding="sm" className="relative z-10 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Flame className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
              <span className="font-display text-xs font-semibold text-[var(--color-ink)]">Trend → SEO Anahtar Kelime Senkronu</span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--color-ink-muted)]">{correlation.trendToSeoOverlapCount} eşleşen · {correlation.missingTrendSeoKeywords.length} eksik</span>
            </div>
            {correlation.missingTrendSeoKeywords.length > 0 && (
              <button type="button" data-testid="seo-center-sync-trends-btn" onClick={() => actions.seo.syncTrendKeywordsToSeo()}
                className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--color-accent)]/15 hover:bg-[var(--color-accent)]/25 border border-[var(--color-accent)]/40 text-[11.5px] font-semibold text-[var(--color-accent)] cursor-pointer whitespace-nowrap">
                <Sparkles className="w-3 h-3" /><span>Eksik Trendleri Etiketlere Ekle</span>
              </button>
            )}
          </div>
          {correlation.missingTrendSeoKeywords.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
              {correlation.missingTrendSeoKeywords.slice(0, 8).map((kw) => (
                <button key={`missing-${kw}`} type="button" onClick={() => actions.seo.syncTrendKeywordsToSeo([kw])} title="Bu trend anahtar kelimesini Etsy etiketlerine ekle"
                  className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E58D45]/10 hover:bg-[#E58D45]/22 border border-[#E58D45]/35 text-[var(--color-accent)] cursor-pointer">
                  + {kw}
                </button>
              ))}
            </div>
          )}
        </StudioCard>
      )}

      {!etsySeo ? (
        <StudioCard variant="inset" impasto={false} padding="md" className="relative z-10 border-dashed border-white/[0.14] text-center">
          <p className="text-xs text-[var(--color-ink-muted)]">Henüz Etsy SEO paketi üretilmedi.</p>
        </StudioCard>
      ) : (
        <div className="relative z-10 space-y-4">
          <StudioCard variant="inset" padding="sm" className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-display text-xs font-semibold text-[var(--color-ink)]">Etsy Vitrin Başlığı</span>
                <span className={`font-mono text-[11px] tabular-nums ${titleText.length <= 140 ? 'text-[var(--color-ready)]' : 'text-[var(--color-accent)]'}`}>{titleText.length}/140 karakter</span>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={handleApplyTitle}
                  className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#29221B] hover:bg-[#332A21] border border-white/[0.12] text-[11px] font-semibold text-[#F3F1EC] cursor-pointer">
                  {appliedTitle ? <><Check className="w-3 h-3 text-[var(--color-ready)]" /><span className="text-[var(--color-ready)]">Uygulandı</span></> : <span>Proje Başlığına Uygula</span>}
                </button>
                <button type="button" onClick={() => void handleCopy('center-seo-title', titleText)}
                  className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#29221B] hover:bg-[#332A21] border border-white/[0.12] text-[11px] font-semibold text-[var(--color-accent)] cursor-pointer">
                  {copiedKey === 'center-seo-title' ? <><Check className="w-3 h-3 text-[var(--color-ready)]" /><span className="text-[var(--color-ready)]">Kopyalandı</span></> : <><Copy className="w-3 h-3" /><span>Kopyala</span></>}
                </button>
              </div>
            </div>
            <p data-testid="seo-center-listing-title" className="text-[14px] font-medium text-[var(--color-ink)] leading-relaxed">{titleText}</p>
            {headlineTipNote && (
              <p data-testid="seo-center-headline-note" className="pt-2 border-t border-white/[0.06] text-[12px] text-[var(--color-ink-muted)] leading-relaxed">
                <span className="font-semibold text-[var(--color-ink-secondary)]">Başlık Notu: </span>{headlineTipNote}
              </p>
            )}
          </StudioCard>

          <StudioCard variant="inset" padding="sm" className="space-y-3">
            <div className="pb-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tag className="w-3.5 h-3.5 text-[var(--color-ready)] shrink-0" />
                <span className="font-display text-xs font-semibold text-[var(--color-ink)]">Alıcı Arama Etiketleri</span>
                <span className="font-mono text-[11px] tabular-nums text-[var(--color-ink-muted)]">{tagCount} / 13 · ≤20 kr kuralı</span>
              </div>
              <button type="button" data-testid="seo-center-copy-tags-btn" onClick={() => void handleCopy('center-seo-tags', etsySeo.tags.map((t) => t.tag).join(', '))}
                className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#29221B] hover:bg-[#332A21] border border-white/[0.12] text-[11.5px] font-semibold text-[var(--color-accent)] cursor-pointer">
                {copiedKey === 'center-seo-tags' ? <><Check className="w-3.5 h-3.5 text-[var(--color-ready)]" /><span className="text-[var(--color-ready)]">13 Etiket Kopyalandı</span></> : <><Copy className="w-3.5 h-3.5" /><span>Tümünü Kopyala</span></>}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 divide-y divide-[#F2E8D5]/[0.06]">
              {etsySeo.tags.map((item, idx) => (
                <div key={`${item.tag}-${idx}`} className="py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[10.5px] text-[var(--color-ink-muted)] tabular-nums w-5 shrink-0">{String(idx + 1).padStart(2, '0')}</span>
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-medium text-[var(--color-ink)] truncate">{item.tag}</p>
                      {item.searchIntent && <p className="text-[10.5px] text-[var(--color-ink-muted)] truncate">{item.searchIntent}</p>}
                    </div>
                  </div>
                  <span className={`font-mono text-[10.5px] tabular-nums shrink-0 ${item.tag.length <= 20 ? 'text-[var(--color-ready)]' : 'text-[#F26D6D]'}`}>{item.tag.length}/20</span>
                </div>
              ))}
            </div>
          </StudioCard>
        </div>
      )}
    </StudioCard>
  );
};
