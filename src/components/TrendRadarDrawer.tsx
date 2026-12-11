import React, { useState } from 'react';
import {
  ArrowRight, Check, Copy, ExternalLink, GripVertical, Loader2, Plus, Radar, RefreshCw, Tag,
} from 'lucide-react';
import { TREND_DND_MIME, TrendItem, VIDEO_ENGINE_META } from '../utils/studioEngine';
import { TREND_OPPORTUNITY_GROWTH_THRESHOLD, deriveTrendVolumeGrowthPercent } from '../utils/etsyProfitRoas';
import { useStudioSystem } from '../hooks/useStudioSystemState';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';
import { StudioModal } from './StudioModal';

const MOMENTUM_LABELS: Record<TrendItem['momentum'], string> = { peak: 'Zirve Talep', rising: 'Yükseliyor', emerging: 'Erken Fırsat' };
const PLATFORM_LABELS: Record<TrendItem['platform'], string> = { etsy: 'Etsy', pinterest: 'Pinterest', both: 'Etsy & Pinterest' };
const SCOPE_TABS = [
  { id: 'both', label: 'Etsy + Pinterest' },
  { id: 'etsy', label: 'Sadece Etsy' },
  { id: 'pinterest', label: 'Sadece Pinterest' },
] as const;

export const TrendRadarDrawer: React.FC = () => {
  const { state, activeProject, correlation, actions } = useStudioSystem();
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [copiedKeywordsId, setCopiedKeywordsId] = useState<string | null>(null);
  const [syncedSeoId, setSyncedSeoId] = useState<string | null>(null);

  const open = state.workspace.trendDrawerOpen;
  const { bulletin, scanningTrends: scanning, trendError: scanError, draggingTrend, scope, nicheFocus } = state.trend;
  const activeProjectTitle = activeProject?.title ?? null;
  const attachedTips = activeProject?.trendTips ?? [];
  const handleClose = () => actions.workspace.setTrendDrawerOpen(false);

  const handleCopyKeywords = (trend: TrendItem) => {
    if (!trend.keywords.length) return;
    void navigator.clipboard?.writeText(trend.keywords.join(', '));
    setCopiedKeywordsId(trend.id);
    window.setTimeout(() => setCopiedKeywordsId((p) => (p === trend.id ? null : p)), 1800);
  };

  const handleSyncCardKeywordsToSeo = (trend: TrendItem) => {
    if (!activeProject || !trend.keywords.length) return;
    actions.seo.syncTrendKeywordsToSeo(trend.keywords);
    setSyncedSeoId(trend.id);
    window.setTimeout(() => setSyncedSeoId((p) => (p === trend.id ? null : p)), 2200);
  };

  const isTrendAttached = (trend: TrendItem) => {
    const norm = trend.title.trim().toLowerCase();
    return attachedTips.some((tip) => tip.id === trend.id || tip.title.trim().toLowerCase() === norm);
  };

  const handleLaunch = async (trend: TrendItem) => {
    setLaunchingId(trend.id);
    try {
      await actions.trend.launchProjectFromTrend(trend);
      handleClose();
    } finally {
      setLaunchingId(null);
    }
  };

  return (
    <StudioModal
      open={open} onClose={handleClose} mode="drawer" side="right" size="lg"
      ariaLabel="Canlı Etsy ve Pinterest Trend Radarı" ariaModal={false} passThroughBackdrop={Boolean(draggingTrend)}
      frameless impastoThickness="medium" impastoClassName="opacity-[0.82]" testId="trend-radar-slide-drawer"
      closeAriaLabel="Trend radarını kapat" panelClassName="max-w-lg"
      kicker="Canlı Pazar Taraması" title="Etsy & Pinterest Trend Radarı"
      subtitle={activeProjectTitle ? (
        <span className="font-mono text-[11px] tabular-nums">
          Trend→SEO %{correlation.trendToSeoOverlapPct} · {correlation.seoTagCount}/13 etiket · Sürükle veya tek tıkla aktar
        </span>
      ) : undefined}
      subHeader={
        <form onSubmit={(e) => { e.preventDefault(); void actions.trend.runTrendScan(scope, nicheFocus); }} className="p-4 border-b border-[var(--color-rule)] space-y-3">
          <StudioTabBar testId="trend-scope-tabs" ariaLabel="Trend kaynak kapsamı">
            {SCOPE_TABS.map((opt, idx) => (
              <StudioTabButton
                key={opt.id} idKey={`trend-scope-${opt.id}`} index={idx} size="sm" selected={scope === opt.id}
                testId={`trend-scope-tab-${opt.id}`}
                onClick={() => { actions.trend.setScope(opt.id); actions.trend.clearScanError(); }}
              >
                {opt.label}
              </StudioTabButton>
            ))}
          </StudioTabBar>
          <div className="flex gap-2">
            <input
              type="text" value={nicheFocus} data-testid="trend-niche-input"
              onChange={(e) => { actions.trend.setNicheFocus(e.target.value); if (scanError) actions.trend.clearScanError(); }}
              placeholder="Ürün veya niş yazın (ör. leather belt, ahşap puzzle, seramik kupa)" aria-label="Trend niş odağı"
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-[var(--color-rule-strong)] bg-[var(--color-surface-subtle)] text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]"
            />
            <button
              type="submit" disabled={scanning} data-testid="trend-scan-submit-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#120F0C] text-xs font-semibold transition-colors disabled:opacity-60 shrink-0 cursor-pointer"
            >
              {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>{scanning ? 'Taranıyor...' : 'Canlı Tara'}</span>
            </button>
          </div>
          {scanError && (
            <p role="alert" data-testid="trend-scan-error" className="flex items-center justify-between gap-2 text-xs text-[#FCA5A5] bg-[#F26D6D]/12 border border-[#F26D6D]/30 rounded-lg px-3 py-2">
              <span>{scanError}</span>
              <button type="button" disabled={scanning} onClick={() => void actions.trend.runTrendScan(scope, nicheFocus)} className="px-2 py-0.5 rounded bg-[#F26D6D]/20 hover:bg-[#F26D6D]/35 text-[#F3F1EC] text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer">
                Tekrar Dene
              </button>
            </p>
          )}
        </form>
      }
      bodyClassName="p-4 space-y-4"
    >
      {!bulletin && !scanning && (
        <StudioCard variant="inset" padding="lg" className="border-dashed border-[var(--color-rule-strong)] text-center space-y-3">
          <Radar className="w-7 h-7 text-[var(--color-accent)] mx-auto" />
          <div>
            <p className="font-display text-base font-semibold text-[var(--color-ink)]">Güncel Ürün &amp; Pazar Trendlerini Tarayın</p>
            <p className="text-xs text-[var(--color-ink-muted)] mt-1 max-w-sm mx-auto">
              Herhangi bir ürün veya niş yazıp Etsy ve Pinterest’teki güncel alıcı aramalarını, etiketleri ve video açılarını anında çıkarın.
            </p>
          </div>
          <button
            type="button" onClick={() => void actions.trend.runTrendScan(scope, nicheFocus)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F3F1EC] text-[#120F0C] text-xs font-semibold hover:bg-[var(--color-accent)] transition-colors cursor-pointer"
          >
            <Radar className="w-3.5 h-3.5" />İlk Taramayı Başlat
          </button>
        </StudioCard>
      )}

      {bulletin && (
        <>
          <StudioCard variant="inset" padding="sm">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--color-ink-muted)] tabular-nums">
              <span className="truncate">Odak: <span className="text-[var(--color-accent)]">{bulletin.nicheFocus}</span></span>
              <span className="shrink-0">{new Date(bulletin.scannedAt).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <h3 className="font-display text-base font-semibold text-[var(--color-ink)] mt-1">{bulletin.headline}</h3>
            <p className="text-xs text-[var(--color-ink-muted)] mt-1 leading-relaxed">{bulletin.editorialSummary}</p>
          </StudioCard>

          <div className="space-y-3">
            {bulletin.trends.map((trend) => {
              const attached = isTrendAttached(trend);
              const beingDragged = draggingTrend?.id === trend.id;
              const volumeGrowth = deriveTrendVolumeGrowthPercent(trend);
              const isOpportunity = volumeGrowth >= TREND_OPPORTUNITY_GROWTH_THRESHOLD;

              return (
                <StudioCard
                  as="article" key={trend.id} variant="interactive" padding="sm" draggable
                  testId="trend-radar-card" data-trend-id={trend.id} data-volume-growth={volumeGrowth}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'copy';
                    const serialized = JSON.stringify(trend);
                    e.dataTransfer.setData(TREND_DND_MIME, serialized);
                    e.dataTransfer.setData('text/plain', serialized);
                    actions.trend.setDraggingTrend(trend);
                  }}
                  onDragEnd={() => actions.trend.setDraggingTrend(null)}
                  className={`space-y-2.5 cursor-grab active:cursor-grabbing ${beingDragged ? 'border-[var(--color-accent)] opacity-65 ring-2 ring-[var(--color-accent)]/30' : ''}`}
                >
                  <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <GripVertical aria-hidden="true" className="w-3.5 h-3.5 text-[var(--color-ink-muted)] shrink-0" />
                      <span className="text-[11px] font-mono text-[var(--color-accent)] whitespace-nowrap">
                        {PLATFORM_LABELS[trend.platform]} · {MOMENTUM_LABELS[trend.momentum]}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 font-mono text-[11px] tabular-nums">
                      <span data-testid="trend-radar-volume-growth" className={isOpportunity ? 'text-[#FCE09B] font-semibold whitespace-nowrap' : 'text-[var(--color-ink-muted)] whitespace-nowrap'}>
                        +%{volumeGrowth} hacim{isOpportunity ? ' · Trend Fırsatı' : ''}
                      </span>
                      <span aria-hidden="true" className="text-white/20">·</span>
                      <span className="text-[var(--color-ink-muted)] whitespace-nowrap">{VIDEO_ENGINE_META[trend.suggestedEngine]?.shortLabel ?? 'Wan 2.1'}</span>
                    </div>
                  </div>

                  <h4 className="relative z-10 font-display text-base font-semibold text-[var(--color-ink)]">{trend.title}</h4>
                  <p className="relative z-10 text-xs text-[var(--color-ink-muted)] leading-relaxed">{trend.summary}</p>

                  {trend.contentAngle && (
                    <div className="relative z-10 rounded-lg bg-[#15110D] border border-white/[0.06] px-3 py-2">
                      <p className="text-[11px] text-[var(--color-ink-muted)]">Çekim / Ürün Açısı</p>
                      <p className="text-xs text-[var(--color-ink-secondary)] mt-0.5 leading-relaxed">{trend.contentAngle}</p>
                    </div>
                  )}

                  {trend.suggestedHook && (
                    <div className="relative z-10 rounded-lg bg-[#15110D] border border-white/[0.06] px-3 py-2">
                      <p className="text-[11px] text-[var(--color-ink-muted)]">Önerilen 3 sn Kanca</p>
                      <p className="text-xs font-medium text-[var(--color-ink)] mt-0.5">“{trend.suggestedHook}”</p>
                    </div>
                  )}

                  {trend.keywords.length > 0 && (
                    <div className="relative z-10 flex items-center justify-between gap-2 pt-0.5">
                      <p className="text-[11px] font-mono text-[var(--color-ink-secondary)] truncate">{trend.keywords.join(' · ')}</p>
                      <div className="flex items-center gap-2.5 shrink-0">
                        {activeProject && (
                          <button type="button" data-testid="trend-radar-sync-seo-btn" onClick={() => handleSyncCardKeywordsToSeo(trend)} className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-ready)] hover:text-[#F3F1EC] transition-colors shrink-0 cursor-pointer">
                            {syncedSeoId === trend.id ? <><Check className="w-3 h-3" /><span>Eşitlendi</span></> : <><Tag className="w-3 h-3" /><span>SEO’ya Aktar</span></>}
                          </button>
                        )}
                        <button type="button" onClick={() => handleCopyKeywords(trend)} className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-accent)] shrink-0 cursor-pointer">
                          {copiedKeywordsId === trend.id ? <><Check className="w-3 h-3 text-[var(--color-ready)]" /><span className="text-[var(--color-ready)]">Kopyalandı</span></> : <><Copy className="w-3 h-3" /><span>Kopyala</span></>}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--color-rule)]">
                    <button
                      type="button" disabled={!activeProjectTitle || attached} onClick={() => void actions.trend.attachTrendTip(trend)}
                      aria-label={attached ? `'${trend.title}' trendi projede ekli` : `'${trend.title}' trendini aktif projeye ekle`}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        attached ? 'border border-[var(--color-ready)]/40 bg-[var(--color-ready-soft)] text-[var(--color-ready)] cursor-default' : 'bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#120F0C] disabled:opacity-50'
                      }`}
                    >
                      {attached ? <><Check className="w-3.5 h-3.5" /><span>Projede</span></> : <><Plus className="w-3.5 h-3.5" /><span>Projeye Ekle</span></>}
                    </button>
                    <button
                      type="button" disabled={launchingId === trend.id} onClick={() => void handleLaunch(trend)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--color-rule-strong)] hover:border-[var(--color-ink)] text-[var(--color-ink)] text-xs font-semibold transition-colors shrink-0 disabled:opacity-60 cursor-pointer"
                    >
                      {launchingId === trend.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
                      <span>Yeni Proje Aç</span>
                    </button>
                  </div>
                </StudioCard>
              );
            })}
          </div>

          {bulletin.sources.length > 0 && (
            <div className="pt-3 border-t border-[var(--color-rule)]">
              <p className="text-xs text-[var(--color-ink-muted)] mb-2">Kaynak Sinyalleri ({bulletin.sources.length})</p>
              <ul className="space-y-1">
                {bulletin.sources.map((src, idx) => (
                  <li key={idx}>
                    <a href={src.uri} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs text-[var(--color-ink-muted)] hover:text-[var(--color-accent)] truncate max-w-full">
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      <span className="truncate">{src.title}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </StudioModal>
  );
};
