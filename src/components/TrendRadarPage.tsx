import React, { useMemo, useState } from 'react';
import {
  ArrowRight, Check, Copy, ExternalLink, Loader2, Plus, Radar, RefreshCw, Tag,
} from 'lucide-react';
import { TrendItem, VIDEO_ENGINE_META } from '../utils/studioEngine';
import { TREND_OPPORTUNITY_GROWTH_THRESHOLD, deriveTrendVolumeGrowthPercent } from '../utils/etsyProfitRoas';
import { partitionTrendsByImportance, sortStudioCardsByWeight } from '../utils/cardHierarchy';
import { useCardSortPreferences } from '../hooks/useCardSortPreferences';
import { useStudioSystem } from '../hooks/useStudioSystemState';
import { CardPriorityControl } from './CardPriorityControl';
import { HierarchySection } from './HierarchySection';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';

const MOMENTUM_LABELS: Record<TrendItem['momentum'], string> = {
  peak: 'Zirve Talep',
  rising: 'Yükseliyor',
  emerging: 'Erken Fırsat',
};

const PLATFORM_LABELS: Record<TrendItem['platform'], string> = {
  etsy: 'Etsy',
  pinterest: 'Pinterest',
  both: 'Etsy & Pinterest',
};

const SCOPE_TABS = [
  { id: 'both', label: 'Etsy + Pinterest' },
  { id: 'etsy', label: 'Sadece Etsy' },
  { id: 'pinterest', label: 'Sadece Pinterest' },
] as const;

interface TrendRadarPageProps {
  onProjectLaunched: () => void;
  onNotify: (msg: string) => void;
}

export const TrendRadarPage: React.FC<TrendRadarPageProps> = ({
  onProjectLaunched,
  onNotify,
}) => {
  const { state, activeProject, actions } = useStudioSystem();
  const { prefs } = useCardSortPreferences();
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [copiedKeywordsId, setCopiedKeywordsId] = useState<string | null>(null);
  const [syncedSeoId, setSyncedSeoId] = useState<string | null>(null);

  const { bulletin, scanningTrends: scanning, trendError: scanError, scope, nicheFocus } = state.trend;
  const attachedTips = activeProject?.trendTips ?? [];

  const { primaryTrend, secondaryTrends } = useMemo(
    () => partitionTrendsByImportance(bulletin?.trends ?? [], prefs),
    [bulletin, prefs]
  );

  const orderedBands = useMemo(
    () =>
      sortStudioCardsByWeight(
        [
          { id: 'trend-band-primary', tier: 'primary' as const, category: 'growth' as const, baseImportance: 75, orderIndex: 0 },
          { id: 'trend-band-secondary', tier: 'secondary' as const, category: 'growth' as const, baseImportance: 60, orderIndex: 1 },
          { id: 'trend-band-utility', tier: 'utility' as const, category: 'utility' as const, baseImportance: 45, orderIndex: 2 },
        ],
        prefs
      ),
    [prefs]
  );

  const isTrendAttached = (trend: TrendItem) => {
    const norm = trend.title.trim().toLowerCase();
    return attachedTips.some((tip) => tip.id === trend.id || tip.title.trim().toLowerCase() === norm);
  };

  const handleCopyKeywords = (trend: TrendItem) => {
    if (!trend.keywords.length) return;
    void navigator.clipboard?.writeText(trend.keywords.join(', '));
    setCopiedKeywordsId(trend.id);
    onNotify('Trend anahtar kelimeleri panoya kopyalandı');
    window.setTimeout(() => setCopiedKeywordsId((p) => (p === trend.id ? null : p)), 1800);
  };

  const handleSyncSeo = (trend: TrendItem) => {
    if (!activeProject || !trend.keywords.length) return;
    actions.seo.syncTrendKeywordsToSeo(trend.keywords);
    setSyncedSeoId(trend.id);
    onNotify(`Etiketler “${activeProject.title.slice(0, 32)}” SEO alanına aktarıldı`);
    window.setTimeout(() => setSyncedSeoId((p) => (p === trend.id ? null : p)), 2200);
  };

  const handleLaunch = async (trend: TrendItem) => {
    setLaunchingId(trend.id);
    try {
      await actions.trend.launchProjectFromTrend(trend);
      onNotify(`Trendden yeni proje açıldı: ${trend.title}`);
      onProjectLaunched();
    } finally {
      setLaunchingId(null);
    }
  };

  const scanControlsForm = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void actions.trend.runTrendScan(scope, nicheFocus);
      }}
      className="relative z-10 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StudioTabBar testId="trend-scope-tabs" ariaLabel="Trend kaynak kapsamı">
          {SCOPE_TABS.map((opt, idx) => (
            <StudioTabButton
              key={opt.id}
              idKey={`trend-scope-${opt.id}`}
              index={idx}
              size="sm"
              selected={scope === opt.id}
              testId={`trend-scope-tab-${opt.id}`}
              onClick={() => {
                actions.trend.setScope(opt.id);
                actions.trend.clearScanError();
              }}
            >
              {opt.label}
            </StudioTabButton>
          ))}
        </StudioTabBar>

        {activeProject && (
          <span className="text-xs text-[var(--color-ink-muted)] truncate">
            Hedef proje: <strong className="text-[#F5F1E8]">{activeProject.title}</strong>
          </span>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5">
        <input
          type="text"
          value={nicheFocus}
          data-testid="trend-niche-input"
          onChange={(e) => {
            actions.trend.setNicheFocus(e.target.value);
            if (scanError) actions.trend.clearScanError();
          }}
          placeholder="Herhangi bir ürün veya niş yazın (ör. el yapımı seramik, minimalist takı, teknoloji aksesuarı, ev dekoru)"
          aria-label="Trend niş odağı"
          className="flex-1 h-9 px-3.5 text-xs rounded-xl border border-[#F2E8D5]/[0.11] bg-[#120E0B] text-[#F5F1E8] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]"
        />
        <button
          type="submit"
          disabled={scanning}
          data-testid="trend-scan-submit-btn"
          className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#14100C] text-xs font-semibold transition-colors disabled:opacity-60 shrink-0 cursor-pointer whitespace-nowrap"
        >
          {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          <span>{scanning ? 'Taranıyor…' : 'Canlı Tara'}</span>
        </button>
      </div>

      {scanError && (
        <p role="alert" className="text-xs text-[#FCA5A5] bg-[#F26D6D]/12 border border-[#F26D6D]/30 rounded-xl px-3.5 py-2.5">
          {scanError}
        </p>
      )}
    </form>
  );

  return (
    <section data-testid="trend-radar-page" className="mx-auto w-full max-w-[1440px] 2xl:max-w-[1520px] space-y-6 lg:space-y-8">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-[28px] font-semibold tracking-tight text-[#F5F1E8] [text-wrap:balance]">
          Pazar &amp; Trend Radarı
        </h1>
        <p className="text-sm text-[var(--color-ink-secondary)]">
          İstediğin ürün kategorisi veya nişteki yükselen aramaları tara; en güçlü fırsatı aktif projene bağla veya yeni proje aç.
        </p>
      </div>

      {!bulletin ? (
        <HierarchySection
          tier="primary"
          singular
          title="Canlı Pazar Taraması"
          subtitle="Nişini yazıp güncel Etsy & Pinterest talebini tara"
          testId="trend-section-primary"
        >
          <StudioCard tier="primary" padding="lg" impasto="gallery" topBloom className="space-y-6">
            {scanControlsForm}

            {!scanning && (
              <div className="relative z-10 pt-5 border-t border-[#F2E8D5]/[0.08] text-center space-y-3 py-4">
                <Radar className="w-7 h-7 text-[var(--color-accent)] mx-auto" />
                <div className="space-y-1">
                  <p className="font-display text-base font-semibold text-[#F5F1E8]">
                    Pazar Trendlerini Taramaya Hazır
                  </p>
                  <p className="text-xs text-[var(--color-ink-muted)] max-w-md mx-auto">
                    Yukarıdaki alana ürün nişini yazıp Canlı Tara butonuna tıkla; en yüksek ivmeli fırsat otomatik öne çıkarılır.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void actions.trend.runTrendScan(scope, nicheFocus)}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#F5F1E8] hover:bg-[var(--color-accent)] text-[#14100C] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Radar className="w-4 h-4" />
                  <span>İlk Taramayı Başlat</span>
                </button>
              </div>
            )}
          </StudioCard>
        </HierarchySection>
      ) : (
        <div className="space-y-7">
          {(() => {
            const primaryBand = primaryTrend ? (
              <HierarchySection
                key="trend-band-primary"
                tier="primary"
                singular
                title="En Güçlü Pazar Fırsatı"
                subtitle={bulletin.headline}
                meta={
                  <span>
                    Odak: <span className="text-[var(--color-accent)]">{bulletin.nicheFocus}</span> ·{' '}
                    {new Date(bulletin.scannedAt).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </span>
                }
                testId="trend-section-primary"
              >
                {(() => {
                  const attached = isTrendAttached(primaryTrend);
                  const volumeGrowth = deriveTrendVolumeGrowthPercent(primaryTrend);
                  return (
                    <StudioCard
                      as="article"
                      tier="primary"
                      padding="lg"
                      impasto="gallery"
                      topBloom
                      testId="trend-radar-card"
                      className="group space-y-5"
                    >
                      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)] gap-6 items-start">
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] tabular-nums">
                              <span className="text-[var(--color-accent)] font-semibold">
                                {PLATFORM_LABELS[primaryTrend.platform]} · {MOMENTUM_LABELS[primaryTrend.momentum]}
                              </span>
                              <span aria-hidden="true" className="text-[#F2E8D5]/25">·</span>
                              <span className="text-[#FCE09B] font-semibold">
                                +%{volumeGrowth} hacim · {VIDEO_ENGINE_META[primaryTrend.suggestedEngine]?.shortLabel ?? 'Wan 2.1'}
                              </span>
                            </div>
                            <div className="opacity-60 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <CardPriorityControl cardId={`trend:${primaryTrend.id}`} label={primaryTrend.title} compact />
                            </div>
                          </div>

                          <h3 className="font-display text-xl sm:text-[23px] font-semibold tracking-tight text-[#F5F1E8]">
                            {primaryTrend.title}
                          </h3>
                          <p className="text-xs sm:text-[13.5px] text-[var(--color-ink-secondary)] leading-relaxed">
                            {primaryTrend.summary}
                          </p>
                          {bulletin.editorialSummary && (
                            <p className="text-xs text-[var(--color-ink-muted)] leading-relaxed pt-1 border-t border-[#F2E8D5]/[0.08]">
                              {bulletin.editorialSummary}
                            </p>
                          )}
                        </div>

                        <div className="space-y-3.5 rounded-xl bg-[#120E0B] border border-[#F2E8D5]/[0.09] p-4">
                          {primaryTrend.suggestedHook && (
                            <div className="space-y-1">
                              <span className="block font-mono text-[10.5px] text-[var(--color-accent)]">ÖNERİLEN 3 SN KANCA</span>
                              <p className="text-xs sm:text-[13px] font-medium text-[#F5F1E8] leading-snug">
                                “{primaryTrend.suggestedHook}”
                              </p>
                            </div>
                          )}

                          {primaryTrend.keywords.length > 0 && (
                            <div className="space-y-2 pt-2.5 border-t border-[#F2E8D5]/[0.08]">
                              <p className="text-[11px] font-mono text-[var(--color-ink-muted)] leading-relaxed">
                                {primaryTrend.keywords.join(' · ')}
                              </p>
                              <div className="flex flex-wrap items-center gap-3">
                                {activeProject && (
                                  <button
                                    type="button"
                                    onClick={() => handleSyncSeo(primaryTrend)}
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-ready)] hover:text-[#F5F1E8] cursor-pointer"
                                  >
                                    {syncedSeoId === primaryTrend.id ? <><Check className="w-3 h-3" /><span>Eşitlendi</span></> : <><Tag className="w-3 h-3" /><span>SEO’ya Aktar</span></>}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleCopyKeywords(primaryTrend)}
                                  className="inline-flex items-center gap-1 text-[11px] text-[var(--color-ink-muted)] hover:text-[var(--color-accent)] cursor-pointer"
                                >
                                  {copiedKeywordsId === primaryTrend.id ? <><Check className="w-3 h-3 text-[var(--color-ready)]" /><span>Kopyalandı</span></> : <><Copy className="w-3 h-3" /><span>Etiketleri Kopyala</span></>}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="relative z-10 pt-4 border-t border-[#F2E8D5]/[0.08] flex flex-wrap items-center justify-between gap-2.5">
                        <button
                          type="button"
                          disabled={!activeProject || attached}
                          onClick={() => {
                            void actions.trend.attachTrendTip(primaryTrend);
                            onNotify('Trend aktif projeye eklendi');
                          }}
                          className={`inline-flex items-center gap-1.5 h-10 px-4 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                            attached
                              ? 'border border-[var(--color-ready)]/40 bg-[var(--color-ready-soft)] text-[var(--color-ready)] cursor-default'
                              : 'bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#14100C] disabled:opacity-50'
                          }`}
                        >
                          {attached ? <><Check className="w-3.5 h-3.5" /><span>Projede Ekli</span></> : <><Plus className="w-3.5 h-3.5" /><span>Aktif Projeye Ekle</span></>}
                        </button>

                        <button
                          type="button"
                          disabled={launchingId === primaryTrend.id}
                          onClick={() => void handleLaunch(primaryTrend)}
                          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#F5F1E8] hover:bg-[var(--color-accent)] text-[#14100C] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {launchingId === primaryTrend.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
                          <span>Bu Fırsatla Yeni Proje Aç</span>
                        </button>
                      </div>
                    </StudioCard>
                  );
                })()}
              </HierarchySection>
            ) : null;

            const secondaryBand = secondaryTrends.length > 0 ? (
              <HierarchySection
                key="trend-band-secondary"
                tier="secondary"
                title="Diğer Yükselen Fırsatlar"
                subtitle="İvmeye ve kullanıcı önceliğine göre sıralanmış pazar sinyalleri"
                meta={`${secondaryTrends.length} fırsat`}
                testId="trend-section-secondary"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 xl:gap-6">
                  {secondaryTrends.map((trend) => {
                    const attached = isTrendAttached(trend);
                    const volumeGrowth = deriveTrendVolumeGrowthPercent(trend);
                    const isOpportunity = volumeGrowth >= TREND_OPPORTUNITY_GROWTH_THRESHOLD;

                    return (
                      <StudioCard
                        key={trend.id}
                        as="article"
                        tier="secondary"
                        padding="md"
                        impasto="medium"
                        testId="trend-radar-card"
                        className="group min-h-[280px] flex flex-col justify-between gap-4"
                      >
                        <div className="relative z-10 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                            <span className="text-[var(--color-accent)]">
                              {PLATFORM_LABELS[trend.platform]} · {MOMENTUM_LABELS[trend.momentum]}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className={isOpportunity ? 'text-[#FCE09B] font-semibold' : 'text-[var(--color-ink-muted)]'}>
                                +%{volumeGrowth} hacim
                              </span>
                              <div className="opacity-50 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                <CardPriorityControl cardId={`trend:${trend.id}`} label={trend.title} compact />
                              </div>
                            </div>
                          </div>

                          <h3 className="font-display text-[15.5px] font-semibold text-[#F5F1E8]">{trend.title}</h3>
                          <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">{trend.summary}</p>

                          {trend.suggestedHook && (
                            <div className="rounded-xl bg-[#120E0B] border border-[#F2E8D5]/[0.08] px-3 py-2">
                              <span className="block text-[10.5px] text-[var(--color-ink-muted)]">Önerilen 3 sn Kanca</span>
                              <p className="text-xs font-medium text-[#F5F1E8] mt-0.5">“{trend.suggestedHook}”</p>
                            </div>
                          )}

                          {trend.keywords.length > 0 && (
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <p className="text-[11px] font-mono text-[var(--color-ink-muted)] truncate">
                                {trend.keywords.join(' · ')}
                              </p>
                              <div className="flex items-center gap-2.5 shrink-0">
                                {activeProject && (
                                  <button
                                    type="button"
                                    onClick={() => handleSyncSeo(trend)}
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-ready)] hover:text-[#F5F1E8] cursor-pointer"
                                  >
                                    {syncedSeoId === trend.id ? <><Check className="w-3 h-3" /><span>Eşitlendi</span></> : <><Tag className="w-3 h-3" /><span>SEO’ya Aktar</span></>}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleCopyKeywords(trend)}
                                  className="inline-flex items-center gap-1 text-[11px] text-[var(--color-ink-muted)] hover:text-[var(--color-accent)] cursor-pointer"
                                >
                                  {copiedKeywordsId === trend.id ? <><Check className="w-3 h-3 text-[var(--color-ready)]" /><span>Kopyalandı</span></> : <><Copy className="w-3 h-3" /><span>Kopyala</span></>}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="relative z-10 pt-3 border-t border-[#F2E8D5]/[0.08] flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={!activeProject || attached}
                            onClick={() => {
                              void actions.trend.attachTrendTip(trend);
                              onNotify('Trend aktif projeye eklendi');
                            }}
                            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                              attached
                                ? 'border border-[var(--color-ready)]/40 bg-[var(--color-ready-soft)] text-[var(--color-ready)] cursor-default'
                                : 'bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#14100C] disabled:opacity-50'
                            }`}
                          >
                            {attached ? <><Check className="w-3.5 h-3.5" /><span>Projede Ekli</span></> : <><Plus className="w-3.5 h-3.5" /><span>Aktif Projeye Ekle</span></>}
                          </button>

                          <button
                            type="button"
                            disabled={launchingId === trend.id}
                            onClick={() => void handleLaunch(trend)}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-[#F2E8D5]/[0.14] hover:border-[#F2E8D5]/[0.28] text-xs font-medium text-[#F5F1E8] transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {launchingId === trend.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
                            <span>Yeni Proje Aç</span>
                          </button>
                        </div>
                      </StudioCard>
                    );
                  })}
                </div>
              </HierarchySection>
            ) : null;

            const utilityBand = (
              <HierarchySection
                key="trend-band-utility"
                tier="utility"
                title="Canlı Tarama Kontrolleri & Kaynak Sinyalleri"
                meta={bulletin.sources.length > 0 ? `${bulletin.sources.length} kaynak` : undefined}
                testId="trend-section-utility"
              >
                <StudioCard tier="utility" padding="sm" impasto={false} className="space-y-4">
                  {scanControlsForm}

                  {bulletin.sources.length > 0 && (
                    <div className="relative z-10 pt-3 border-t border-[#F2E8D5]/[0.08] space-y-1.5">
                      <p className="text-[11px] font-mono text-[var(--color-ink-muted)]">
                        Kaynak Sinyalleri ({bulletin.sources.length})
                      </p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        {bulletin.sources.map((src, idx) => (
                          <a
                            key={idx}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-[var(--color-ink-muted)] hover:text-[var(--color-accent)] max-w-xs truncate"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </StudioCard>
              </HierarchySection>
            );

            const map: Record<string, React.ReactNode> = {
              'trend-band-primary': primaryBand,
              'trend-band-secondary': secondaryBand,
              'trend-band-utility': utilityBand,
            };
            return orderedBands.map((band) => map[band.id]);
          })()}
        </div>
      )}
    </section>
  );
};
