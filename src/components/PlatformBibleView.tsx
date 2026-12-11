import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Loader2, MessageSquare, RefreshCw, Sparkles } from 'lucide-react';
import { PLATFORM_CATALOG, PlatformId, buildPlatformBibleMarkdown, computeBlueprintStats, getPlatformMeta } from '../utils/productionBible';
import type { StudioProject } from '../utils/studioEngine';
import { CastingDepartment, DeliverablesDepartment, DirectionDepartment, PhotoPlanDepartment, PostProductionDepartment, ScenesDepartment, SoundDepartment } from './BibleDepartments';
import { ImpastoOrganicOverlay } from './ImpastoSurface';
import { ProjectExportMenu } from './ProjectExportMenu';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';
import { resolveProductPhotoSrc } from './StudioHubView';

type DepartmentTab = 'all' | 'direction' | 'casting' | 'scenes' | 'photo' | 'sound' | 'post' | 'deliverables';

const DEPARTMENT_TABS: Array<{ id: DepartmentTab; label: string }> = [
  { id: 'all', label: 'Tüm Prodüksiyon İncili' },
  { id: 'direction', label: 'Yönetmenlik' },
  { id: 'casting', label: 'Oyuncu & Kostüm' },
  { id: 'scenes', label: 'Sahne & Kamera' },
  { id: 'photo', label: 'Fotoğraf Planı' },
  { id: 'sound', label: 'Ses Sanatı' },
  { id: 'post', label: 'Kurgu & Post' },
  { id: 'deliverables', label: 'Reklam, Post & Story' },
];

interface PlatformBibleViewProps {
  project: StudioProject;
  platformId: PlatformId;
  generating: boolean;
  generationError: string | null;
  runningSeo: boolean;
  seoError: string | null;
  onBackToHub: () => void;
  onSwitchPlatform: (platformId: PlatformId) => void;
  onGenerateBlueprint: (platformId: PlatformId, customBrief?: string) => Promise<void>;
  onRunEtsySeo: () => Promise<void>;
  onAskDirector: (prefill: string) => void;
}

export const PlatformBibleView: React.FC<PlatformBibleViewProps> = ({
  project, platformId, generating, generationError, runningSeo, seoError,
  onBackToHub, onSwitchPlatform, onGenerateBlueprint, onRunEtsySeo, onAskDirector,
}) => {
  const [activeDept, setActiveDept] = useState<DepartmentTab>('all');
  const [customBrief, setCustomBrief] = useState('');
  const [copiedAll, setCopiedAll] = useState(false);
  const mainRef = React.useRef<HTMLElement | null>(null);

  useEffect(() => {
    const parent = mainRef.current?.parentElement;
    (parent ?? window).scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [platformId]);

  const meta = getPlatformMeta(platformId);
  const bible = project.platformBlueprints?.[platformId] ?? null;
  const stats = computeBlueprintStats(bible);
  const photoSrc = resolveProductPhotoSrc(project.productPhoto?.url);
  const show = (tab: Exclude<DepartmentTab, 'all'>) => activeDept === 'all' || activeDept === tab;

  const handleCopyMarkdown = async () => {
    if (!bible) return;
    try {
      await navigator.clipboard.writeText(buildPlatformBibleMarkdown(bible));
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 1800);
    } catch { /* ignore */ }
  };

  return (
    <main ref={mainRef} className="flex-1" data-testid="platform-bible-view">
      <div data-testid="platform-bible-sticky-header" className="sticky top-0 z-20 overflow-hidden border-b border-white/[0.08] bg-[#1C1713]/96 backdrop-blur-md">
        <ImpastoOrganicOverlay placement="header-seam" className="opacity-[0.32]" testId="bible-header-impasto" />
        <div className="relative z-10 max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-10 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button type="button" onClick={onBackToHub} className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] transition-colors whitespace-nowrap shrink-0 cursor-pointer">
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Platformlara Dön</span>
              </button>
              <span aria-hidden="true" className="text-[var(--color-rule-strong)]">/</span>
              <span className="text-xs text-[var(--color-ink-muted)] truncate max-w-[220px] hidden sm:inline">{project.title}</span>
              <span aria-hidden="true" className="text-[var(--color-rule-strong)] hidden sm:inline">/</span>
              <span className="text-xs font-semibold text-[var(--color-accent)] whitespace-nowrap">{meta.name}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {bible && (
                <button type="button" onClick={() => void handleCopyMarkdown()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--color-rule-strong)] bg-[var(--color-surface)] hover:border-[var(--color-ink)] text-xs font-semibold text-[var(--color-ink)] transition-colors whitespace-nowrap cursor-pointer">
                  {copiedAll ? <><Check className="w-3.5 h-3.5 text-[var(--color-ready)]" /><span className="text-[var(--color-ready)]">Kopyalandı</span></> : <><Copy className="w-3.5 h-3.5" /><span>Planı Kopyala</span></>}
                </button>
              )}
              <button type="button" onClick={() => onAskDirector(`${meta.name} prodüksiyon planındaki sahneleri, replikleri veya kamera açılarını revize etmek istiyorum: `)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--color-rule-strong)] bg-[var(--color-surface)] hover:border-[var(--color-ink)] text-xs font-semibold text-[var(--color-ink)] transition-colors whitespace-nowrap cursor-pointer">
                <MessageSquare className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                <span>Yönetmenle Revize Et</span>
              </button>
              <ProjectExportMenu project={project} activeBible={bible} />
            </div>
          </div>

          <StudioTabBar role="navigation" ariaLabel="Platform geçiş çubuğu" scrollable testId="bible-platform-switcher" className="pb-0.5">
            {PLATFORM_CATALOG.map((item, idx) => (
              <StudioTabButton
                key={item.id} idKey={`bible-plat-${item.id}`} index={idx} selected={item.id === platformId}
                role="button" size="sm" shape="rounded" testId={`bible-platform-tab-${item.id}`}
                onClick={() => { onSwitchPlatform(item.id); setActiveDept('all'); }}
              >
                <span>{item.name}</span>
                {Boolean(project.platformBlueprints?.[item.id]) && <span className="impasto-tab-chroma text-[10px] text-[var(--color-ready)]">✓</span>}
              </StudioTabButton>
            ))}
          </StudioTabBar>
        </div>
      </div>

      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-10 py-8 space-y-8">
        <StudioCard variant="hero" padding="md" topBloom impasto="medium" impastoVariant="organic" className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="relative z-10 flex items-start gap-4 min-w-0">
            {photoSrc && <img src={photoSrc} alt={project.title} referrerPolicy="no-referrer" className="w-20 h-20 rounded-lg object-cover border border-[var(--color-rule-strong)] shrink-0 hidden sm:block" />}
            <div className="min-w-0 space-y-1.5">
              <p className="text-xs font-mono text-[var(--color-ink-muted)] tabular-nums">
                {meta.name} · {meta.aspectRatios} · {meta.runtimeLabel}
                {bible && <> · {stats.sceneCount} Sahne ({stats.totalDurationSec} sn) · {stats.photoCount} Fotoğraf</>}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--color-ink)]">
                {bible ? bible.campaignTitle : `${meta.name} Prodüksiyon İncili`}
              </h1>
              <p className="text-sm text-[var(--color-ink-secondary)] max-w-2xl">{meta.deliverableSummary}</p>
            </div>
          </div>

          <form onSubmit={(e) => { e.preventDefault(); void onGenerateBlueprint(platformId, customBrief); }} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0 lg:max-w-md w-full">
            <input
              type="text" value={customBrief} onChange={(e) => setCustomBrief(e.target.value)}
              placeholder="Özel yönetmen notu (ör. kış hediyesi tonu, hızlı kurgu)"
              aria-label="Platform prodüksiyon planı özel yönlendirmesi"
              className="flex-1 px-3 py-2 rounded-lg border border-[var(--color-rule-strong)] bg-[var(--color-surface-subtle)] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]"
            />
            <button type="submit" disabled={generating} data-testid="generate-bible-btn" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#120F0C] text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer">
              {generating ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /><span>Planlanıyor...</span></> : bible ? <><RefreshCw className="w-3.5 h-3.5" /><span>Planı Yenile</span></> : <><Sparkles className="w-3.5 h-3.5" /><span>Tam Plan Oluştur</span></>}
            </button>
          </form>
        </StudioCard>

        {generationError && (
          <StudioCard variant="alert" padding="sm" className="border-[#F26D6D]/30 bg-[#F26D6D]/12 text-sm text-[#FCA5A5]">{generationError}</StudioCard>
        )}

        {generating && !bible && (
          <StudioCard variant="surface" padding="lg" className="py-12 text-center space-y-3">
            <Loader2 className="w-7 h-7 text-[var(--color-accent)] animate-spin mx-auto" />
            <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">{meta.name} Prodüksiyon İncili Hazırlanıyor</h2>
            <p className="text-sm text-[var(--color-ink-muted)] max-w-md mx-auto">Ürün fotoğrafınızın doku, ışık ve renk karakterine göre oyuncu, kostüm, kamera açıları, replikler, ses tasarımı, post-prodüksiyon, post ve story planı oluşturuluyor...</p>
          </StudioCard>
        )}

        {!bible && !generating && (
          <StudioCard variant="surface" padding="lg" testId="unplanned-platform-state" className="border-dashed py-10 sm:py-14 text-center space-y-5">
            <div className="space-y-2 max-w-xl mx-auto">
              <p className="text-xs font-medium text-[var(--color-accent)]">7 Departmanlı Tam Prodüksiyon Planı</p>
              <h2 className="font-display text-2xl font-semibold text-[var(--color-ink)]">{meta.name} için henüz çekim incili oluşturulmadı</h2>
              <p className="text-sm text-[var(--color-ink-muted)] leading-relaxed">Tek tıkla bu platforma özel yönetmenlik yaklaşımı, oyuncu &amp; kostüm tarifi, sahne sahne kamera/lens/ışık ve replikler, fotoğraf çekim listesi, ses &amp; foley tasarımı, post-prodüksiyon reçetesi, reklam varyantları, post ve story sekansını oluşturun.</p>
            </div>
            <button type="button" onClick={() => void onGenerateBlueprint(platformId, customBrief)} className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#120F0C] text-sm font-semibold transition-colors cursor-pointer">
              <Sparkles className="w-4 h-4" />
              <span>{meta.name} Prodüksiyon Planını Oluştur</span>
            </button>
          </StudioCard>
        )}

        {bible && (
          <>
            <StudioTabBar ariaLabel="Prodüksiyon departmanları" scrollable testId="bible-department-tabs" className="border-b border-[var(--color-rule)] pb-3.5">
              {DEPARTMENT_TABS.map((tab, idx) => (
                <StudioTabButton key={tab.id} idKey={`bible-dept-${tab.id}`} index={idx} selected={activeDept === tab.id} size="sm" shape="rounded" testId={`bible-dept-tab-${tab.id}`} onClick={() => setActiveDept(tab.id)} className="py-2">
                  {tab.label}
                </StudioTabButton>
              ))}
            </StudioTabBar>

            <div className="space-y-14 pb-12">
              {show('direction') && <DirectionDepartment bible={bible} />}
              {show('casting') && <CastingDepartment bible={bible} />}
              {show('scenes') && <ScenesDepartment bible={bible} onAskDirectorScene={(t) => onAskDirector(`${meta.name} planındaki "${t}" sahnesinin kamera açısı, replik ve ışık kurulumunu revize et: `)} />}
              {show('photo') && <PhotoPlanDepartment bible={bible} />}
              {show('sound') && <SoundDepartment bible={bible} />}
              {show('post') && <PostProductionDepartment bible={bible} />}
              {show('deliverables') && <DeliverablesDepartment bible={bible} etsySeo={project.etsySeo} runningSeo={runningSeo} seoError={seoError} onRunEtsySeo={onRunEtsySeo} />}
            </div>
          </>
        )}
      </div>
    </main>
  );
};
