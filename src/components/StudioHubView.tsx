import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Camera,
  Check,
  Compass,
  ImagePlus,
  Loader2,
  Radar,
  Sparkles,
  Trash2,
} from 'lucide-react';
import demoBotanicalPhoto from '../assets/images/demo_botanical_wooden_puzzle_1796047470803.jpg';
import instagramCardArt from '../assets/images/card_instagram_linen_1796052038297.jpg';
import tiktokCardArt from '../assets/images/card_tiktok_linen_1796052039879.jpg';
import youtubeCardArt from '../assets/images/card_youtube_linen_1796052040097.jpg';
import etsyCardArt from '../assets/images/card_etsy_linen_1796052042826.jpg';
import pinterestCardArt from '../assets/images/card_pinterest_linen_1796052042893.jpg';
import adsCardArt from '../assets/images/card_ads_linen_1796052043184.jpg';
import {
  hasRoundedDimensionChanged,
  observeElementResize,
} from '../utils/safeResizeObserver';
import {
  PLATFORM_CATALOG,
  PlatformId,
  computeBlueprintStats,
} from '../utils/productionBible';
import {
  TREND_DND_MIME,
  parseDraggedTrendPayload,
} from '../utils/studioEngine';
import {
  loadColabAssets,
  removeColabAsset,
  saveColabAsset,
  type ColabEngineId,
  type ColabStudioAsset,
} from '../utils/colabStudio';
import {
  buildColabSceneHandoff,
  computeWorkflowStageReadiness,
  mapLegacyModuleToWorkflowStage,
  type ColabSceneHandoff,
  type StudioViewMode,
  type WorkflowStageId,
} from '../utils/studioWorkflowEngine';
import {
  getFindingsForStage,
  getActivePlaybookForProject,
} from '../utils/experimentLabEngine';
import type { HubWorkspaceTab } from '../utils/studioSystemReducer';
import { useStudioSystem } from '../hooks/useStudioSystemState';
import type { useExperimentLab } from '../hooks/useExperimentLab';
import {
  ImpastoBorderFrame,
  ImpastoOrganicOverlay,
} from './ImpastoSurface';
import {
  STUDIO_SHADOW_TOKENS,
  resolveDockSlideTransition,
} from '../utils/studioSurfaceStyles';
import { StudioCard } from './StudioCard';
import { EtsySeoCenterPanel } from './EtsySeoCenterPanel';
import { ProjectExportMenu } from './ProjectExportMenu';
import { TrendTipsPanel } from './TrendTipsPanel';
import { HookGeneratorCard } from './HookGeneratorCard';
import { StageSkillBar } from './StageSkillBar';
import { WorkflowStageDock } from './WorkflowStageDock';
import { ProductionStageView } from './ProductionStageView';
import { ColabStudioStage } from './ColabStudioStage';
import { PostProductionStageView } from './PostProductionStageView';
import {
  ExperimentLabView,
  type ExperimentLabSubTab,
} from './ExperimentLabView';

export type { HubWorkspaceTab };

const PLATFORM_CARD_ART: Record<PlatformId, string> = {
  instagram: instagramCardArt,
  tiktok: tiktokCardArt,
  youtube: youtubeCardArt,
  etsy: etsyCardArt,
  pinterest: pinterestCardArt,
  meta_ads: adsCardArt,
};

export function resolveProductPhotoSrc(url: string | undefined | null): string | null {
  if (!url) return null;
  if (url === '__DEMO_BOTANICAL_PHOTO__') return demoBotanicalPhoto;
  return url;
}

interface StudioHubViewProps {
  experimentLab: ReturnType<typeof useExperimentLab>;
  labInitialTab: ExperimentLabSubTab;
  onOpenLabWithTab: (tab: ExperimentLabSubTab) => void;
}

export const StudioHubView: React.FC<StudioHubViewProps> = ({
  experimentLab,
  labInitialTab,
  onOpenLabWithTab,
}) => {
  const {
    state,
    activeProject: project,
    correlation,
    moduleHealth,
    actions,
  } = useStudioSystem();

  const { studio, trend, workspace, correlationMeta } = state;
  const viewMode: StudioViewMode = mapLegacyModuleToWorkflowStage(
    workspace.activeModule
  );
  const isLabMode = viewMode === 'lab';
  const activeStage: WorkflowStageId = isLabMode ? 'research' : viewMode;

  const [lastWorkflowStage, setLastWorkflowStage] =
    useState<WorkflowStageId>('research');
  useEffect(() => {
    if (!isLabMode) {
      setLastWorkflowStage(viewMode);
    }
  }, [isLabMode, viewMode]);

  // Power-user keyboard navigation: Alt+1..5 switches between the 5 workflow stages
  useEffect(() => {
    const stageKeys: WorkflowStageId[] = ['research', 'planning', 'production', 'colab', 'post'];
    const handleStageShortcut = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < stageKeys.length) {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
          return;
        }
        e.preventDefault();
        actions.workspace.setActiveModule(stageKeys[idx]);
      }
    };
    window.addEventListener('keydown', handleStageShortcut);
    return () => window.removeEventListener('keydown', handleStageShortcut);
  }, [actions.workspace]);

  const [moduleTransition, setModuleTransition] = useState<{
    prev: StudioViewMode | null;
    current: StudioViewMode;
  }>({ prev: null, current: viewMode });

  if (moduleTransition.current !== viewMode) {
    setModuleTransition({ prev: moduleTransition.current, current: viewMode });
  }

  const stageSlideTransition = resolveDockSlideTransition(
    moduleTransition.prev,
    moduleTransition.current
  );

  // Project-scoped Colab Studio assets + Production -> Colab handoff
  const [colabAssets, setColabAssets] = useState<ColabStudioAsset[]>(() =>
    project ? loadColabAssets(project.id) : []
  );
  const [colabHandoff, setColabHandoff] = useState<ColabSceneHandoff | null>(null);

  useEffect(() => {
    setColabAssets(project ? loadColabAssets(project.id) : []);
  }, [project?.id]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const hookRef = useRef<HTMLTextAreaElement | null>(null);
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const moduleStageRef = useRef<HTMLDivElement | null>(null);

  // Auto-fit title & motto textarea heights to exact content without triggering ResizeObserver loops
  useLayoutEffect(() => {
    const syncHeight = (el: HTMLTextAreaElement | null) => {
      if (!el) return;
      const previousHeight = el.style.height;
      el.style.height = 'auto';
      const nextHeight = `${el.scrollHeight}px`;
      if (previousHeight !== nextHeight) {
        el.style.height = nextHeight;
      } else {
        el.style.height = previousHeight;
      }
    };
    const syncAll = () => {
      syncHeight(titleRef.current);
      syncHeight(hookRef.current);
    };
    syncAll();
    const rafId = window.requestAnimationFrame(syncAll);
    let lastObservedWidth: number | null = titleRef.current
      ? Math.round(titleRef.current.getBoundingClientRect().width)
      : null;
    const stopObserving = titleRef.current
      ? observeElementResize(titleRef.current, (entry) => {
          const nextWidth = entry.contentRect.width;
          if (!hasRoundedDimensionChanged(lastObservedWidth, nextWidth)) return;
          lastObservedWidth = Math.round(nextWidth);
          syncAll();
        })
      : () => {};
    return () => {
      window.cancelAnimationFrame(rafId);
      stopObserving();
    };
  }, [project?.title, project?.hook, isLabMode]);

  const stageReadiness = useMemo(
    () =>
      computeWorkflowStageReadiness({
        project,
        colabAssets,
        correlation,
        blendedRoas: correlation.blendedRoas,
      }),
    [project, colabAssets, correlation]
  );

  if (!project) {
    return (
      <StudioCard
        as="main"
        variant="shell"
        className="flex-1 mx-2.5 sm:mx-3.5 mb-2.5 sm:mb-3.5 flex items-center justify-center p-10"
      >
        <p className="text-sm text-[var(--color-ink-muted)]">
          Başlamak için üstten yeni bir prodüksiyon projesi oluşturun.
        </p>
      </StudioCard>
    );
  }

  const photoSrc = resolveProductPhotoSrc(project.productPhoto?.url);
  const blueprints = project.platformBlueprints ?? {};
  const activeStageFindings = getFindingsForStage(
    experimentLab.labState,
    activeStage,
    'active'
  );
  const activePlaybook = getActivePlaybookForProject(
    experimentLab.labState,
    project.id
  );

  const processPhotoFile = (file: File | undefined) => {
    if (!file) return;
    actions.studio.setLocalUploadError(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      actions.studio.setLocalUploadError(
        'Sadece JPG, PNG veya WebP ürün fotoğrafı yükleyebilirsiniz.'
      );
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      actions.studio.setLocalUploadError('Fotoğraf boyutu en fazla 4 MB olabilir.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void actions.studio.uploadProductPhoto(reader.result, file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    processPhotoFile(file);
  };

  const handlePhotoDrop = (e: React.DragEvent) => {
    e.preventDefault();
    actions.studio.setPhotoDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processPhotoFile(file);
    }
  };

  const handleHubDragOver = (e: React.DragEvent) => {
    const types = Array.from(e.dataTransfer.types || []);
    if (trend.draggingTrend || types.includes(TREND_DND_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!trend.hubTrendDragOver) actions.trend.setHubTrendDragOver(true);
    }
  };

  const handleHubDrop = (e: React.DragEvent) => {
    const raw =
      e.dataTransfer.getData(TREND_DND_MIME) || e.dataTransfer.getData('text/plain');
    const parsed = parseDraggedTrendPayload(raw) ?? trend.draggingTrend;
    if (!parsed) return;
    e.preventDefault();
    actions.trend.setHubTrendDragOver(false);
    void actions.trend.attachTrendTip(parsed, { activateTrendsTab: false });
    actions.workspace.setActiveModule('research');
  };

  const errorBanner = studio.localUploadError || studio.photoError;

  const navigateToStage = (stage: WorkflowStageId) => {
    actions.workspace.setActiveModule(stage);
    const scrollEl = mainScrollRef.current;
    const stageEl = moduleStageRef.current;
    if (!scrollEl || !stageEl) return;
    const stageTop = stageEl.offsetTop - 16;
    if (scrollEl.scrollTop > stageTop) {
      scrollEl.scrollTo({ top: Math.max(0, stageTop), behavior: 'smooth' });
    }
  };

  const handleSendSceneToColab = (sceneId: string, engine: ColabEngineId) => {
    const payload = buildColabSceneHandoff({
      project,
      sceneId,
      engine,
      resolvedProductPhotoUrl: photoSrc,
    });
    if (payload) {
      setColabHandoff(payload);
    }
    navigateToStage('colab');
  };

  const handleColabAssetCreated = (asset: ColabStudioAsset) => {
    const updated = saveColabAsset(asset);
    setColabAssets(updated);
  };

  const handleColabAssetRemoved = (assetId: string) => {
    const updated = removeColabAsset(assetId, project.id);
    setColabAssets(updated);
  };

  return (
    <div
      data-testid="studio-hub-view"
      data-studio-system-rev={correlationMeta.revision}
      data-studio-last-domain={correlationMeta.lastSyncedDomain}
      data-module-health={`${moduleHealth.studio.status}:${moduleHealth.roas.status}:${moduleHealth.trend.status}:${moduleHealth.seo.status}`}
      className="relative flex-1 min-h-0 flex px-2.5 sm:px-3.5 pb-2.5 sm:pb-3.5"
    >
      {/* CENTER APP SHEET: Architectural Charcoal Nocturne Main Studio Stage */}
      <StudioCard
        as="main"
        variant="shell"
        impastoTone="canvas"
        impastoClassName="z-30 opacity-[0.68]"
        impastoTestId="studio-container-impasto-border"
        testId="studio-main-pane"
        onDragOver={handleHubDragOver}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            actions.trend.setHubTrendDragOver(false);
          }
        }}
        onDrop={handleHubDrop}
        className={`isolate flex-1 min-w-0 h-full transition-colors ${
          trend.hubTrendDragOver ? 'ring-2 ring-inset ring-[var(--color-accent)]' : ''
        }`}
      >
        <ImpastoOrganicOverlay
          placement="stage-edge-left"
          className="z-20 opacity-[0.34]"
          testId="studio-stage-impasto-edge-left"
        />
        <ImpastoOrganicOverlay
          placement="stage-edge"
          className="z-20 opacity-[0.38]"
          testId="studio-stage-impasto-edge"
        />

        <div ref={mainScrollRef} className="relative z-10 h-full overflow-y-auto">
          <div
            className={`mx-auto px-5 sm:px-7 py-5 sm:py-6 space-y-6 ${
              isLabMode ? 'max-w-[1060px] pb-12' : 'max-w-[980px] pb-32'
            }`}
          >
            {/* Global Trend Drag-and-Drop Banner */}
            {(trend.draggingTrend || trend.hubTrendDragOver) && (
              <div className="rounded-2xl border-2 border-dashed border-[var(--color-accent)] bg-[var(--color-accent-soft)] px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-[var(--color-accent)]">
                <ArrowDownToLine className="w-4 h-4 shrink-0" />
                <span>
                  {trend.draggingTrend
                    ? `“${trend.draggingTrend.title}” kartını buraya bırakarak projeye ekleyin`
                    : 'Trend kartını buraya bırakın'}
                </span>
              </div>
            )}

            {/* 1. Minimalist Cinematic Product Hero (Hidden inside Deney Lab for full focus) */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileInputChange}
              className="hidden"
              data-testid="product-photo-input"
            />

            {!isLabMode && (
              <StudioCard
                as="section"
                variant="hero"
                impasto="medium"
                impastoVariant="organic"
                impastoTone="canvas"
                impastoClassName="z-30 opacity-[0.78] group-hover:opacity-[0.94]"
                impastoTestId="hero-impasto-border"
                testId="photo-upload-stage"
                aria-label="Ürün vitrini ve proje başlığı"
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('Files')) {
                    e.preventDefault();
                    actions.studio.setPhotoDragActive(true);
                  }
                }}
                onDragLeave={() => actions.studio.setPhotoDragActive(false)}
                onDrop={handlePhotoDrop}
                className={`transition-all duration-300 ease-out hover:shadow-[0_24px_52px_-18px_rgba(0,0,0,0.82)] ${
                  studio.photoDragActive
                    ? 'ring-2 ring-[var(--color-accent)] bg-[#251C18]'
                    : ''
                }`}
              >
                {photoSrc ? (
                  <div className="relative grid grid-cols-1 md:grid-cols-12 md:min-h-[214px] items-stretch">
                    <div
                      data-testid="hero-photo-container"
                      className="relative w-full h-[170px] md:h-full md:col-span-full md:row-start-1 overflow-hidden bg-[#14100D]"
                    >
                      <img
                        src={photoSrc}
                        alt={project.title}
                        referrerPolicy="no-referrer"
                        data-testid="hero-product-photo"
                        onError={(e) => {
                          if (e.currentTarget.src !== demoBotanicalPhoto) {
                            e.currentTarget.src = demoBotanicalPhoto;
                          }
                        }}
                        className="absolute inset-0 w-full h-full object-cover object-left md:object-[30%_center] transition-all duration-500 ease-out group-hover:scale-[1.03] group-hover:brightness-[0.64] group-hover:saturate-[0.95] group-focus-within:brightness-[0.70]"
                      />

                      <ImpastoOrganicOverlay
                        placement="hero-canvas-lip"
                        className="z-10 opacity-[0.72] group-hover:opacity-100 transition-opacity duration-300"
                        testId="hero-canvas-impasto-lip"
                      />

                      <div className="hidden md:block absolute inset-y-0 right-0 w-[56%] bg-gradient-to-l from-[#120E0B]/92 via-[#120E0B]/48 to-transparent transition-opacity duration-300 group-hover:opacity-25 pointer-events-none" />

                      <div
                        data-testid="hero-hover-scrim"
                        className="absolute inset-0 bg-gradient-to-r from-[#0C0907]/72 via-[#0C0907]/48 to-[#0C0907]/28 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-300 ease-out pointer-events-none"
                      />
                      <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#0C0907]/72 via-[#0C0907]/28 to-transparent opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-300 ease-out pointer-events-none" />
                      <div className="md:hidden absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#1A1511] via-[#1A1511]/70 to-transparent pointer-events-none" />

                      <div
                        aria-label="Fotoğraf işlemleri"
                        data-testid="hero-photo-actions"
                        className="absolute bottom-3 left-3 z-20 inline-flex items-center gap-1 p-1 rounded-[14px] bg-[#15110E]/88 backdrop-blur-md border border-[#F2E8D5]/[0.14] shadow-[0_12px_28px_-8px_rgba(0,0,0,0.68)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] opacity-100 md:opacity-0 md:translate-y-2 md:group-hover:opacity-100 md:group-hover:translate-y-0 md:group-focus-within:opacity-100 md:group-focus-within:translate-y-0"
                      >
                        <button
                          type="button"
                          disabled={studio.uploadingPhoto}
                          onClick={() => fileInputRef.current?.click()}
                          title="Fotoğrafı değiştir"
                          aria-label="Fotoğrafı değiştir"
                          data-testid="photo-change-icon-btn"
                          className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-[#231C16]/95 hover:bg-[#31261C] text-[#F3F1EC] text-xs font-semibold border border-[#F2E8D5]/[0.12] disabled:opacity-50 cursor-pointer"
                        >
                          {studio.uploadingPhoto ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Camera className="w-3.5 h-3.5" />
                          )}
                          <span>Değiştir</span>
                        </button>

                        <button
                          type="button"
                          disabled={studio.uploadingPhoto}
                          onClick={() => void actions.studio.removeProductPhoto()}
                          title="Fotoğrafı kaldır"
                          aria-label="Fotoğrafı kaldır"
                          data-testid="photo-delete-icon-btn"
                          className="btn-tactile btn-tactile-secondary w-9 h-9 rounded-[10px] bg-[#231C16]/95 hover:bg-[#F26D6D] text-[var(--color-ink-secondary)] hover:text-[#0B0D10] border border-[#F2E8D5]/[0.12] flex items-center justify-center disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <ImpastoOrganicOverlay
                      placement="hero-right"
                      className="z-20 opacity-[0.74] group-hover:opacity-[0.94] transition-opacity duration-300"
                      testId="hero-impasto-relief"
                    />

                    <div
                      data-testid="hero-editorial-panel"
                      className="relative z-20 md:row-start-1 p-3 flex items-stretch md:col-start-7 md:col-end-13 lg:col-start-8 lg:col-end-13"
                    >
                      <div
                        data-testid="hero-editorial-glass"
                        className="relative overflow-hidden w-full rounded-[14px] px-4 py-3.5 flex flex-col justify-between gap-2.5 border border-[#F2E8D5]/[0.13] bg-[#16120E]/86 backdrop-blur-md shadow-[0_12px_32px_-14px_rgba(0,0,0,0.65)] transition-all duration-300 ease-out group-hover:bg-[#1C1611]/94 group-hover:backdrop-blur-lg group-hover:border-[#F2E8D5]/[0.22] group-hover:shadow-[0_22px_48px_-14px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,244,224,0.14)] group-hover:-translate-y-0.5 group-focus-within:bg-[#1C1611]/94 group-focus-within:backdrop-blur-lg group-focus-within:border-[#F2E8D5]/[0.22]"
                      >
                        <ImpastoBorderFrame
                          thickness="thin"
                          variant="organic"
                          tone="frosted"
                          className="z-10 opacity-[0.70] group-hover:opacity-[0.94]"
                          testId="hero-editorial-impasto-border"
                        />
                        <ImpastoOrganicOverlay
                          placement="corner-bloom"
                          className="z-10 opacity-[0.44] group-hover:opacity-[0.72] transition-opacity duration-300"
                          testId="hero-editorial-impasto-inlay"
                        />

                        <div className="relative z-20 space-y-2 min-w-0">
                          <div>
                            <label htmlFor="hub-project-title" className="sr-only">
                              Proje başlığı
                            </label>
                            <textarea
                              ref={titleRef}
                              id="hub-project-title"
                              rows={1}
                              value={project.title}
                              onChange={(e) =>
                                actions.studio.patchActiveProject({
                                  title: e.target.value.replace(/\r?\n/g, ' '),
                                })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.currentTarget.blur();
                                }
                              }}
                              placeholder="Proje başlığı..."
                              className="w-full resize-none overflow-hidden font-display text-[15.5px] sm:text-[16.5px] leading-[1.24] font-semibold tracking-tight text-[var(--color-ink)] bg-transparent focus:outline-none placeholder:text-[var(--color-ink-muted)]"
                            />
                          </div>

                          <div className="space-y-0.5">
                            <label
                              htmlFor="hub-hook-input"
                              className="block text-[10.5px] font-semibold tracking-wide text-[var(--color-ink-muted)] group-hover:text-[var(--color-ink-secondary)] transition-colors"
                            >
                              Ana Kanca · Motto
                            </label>
                            <textarea
                              ref={hookRef}
                              id="hub-hook-input"
                              rows={1}
                              value={project.hook}
                              onChange={(e) =>
                                actions.studio.patchActiveProject({
                                  hook: e.target.value.replace(/\r?\n/g, ' '),
                                })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.currentTarget.blur();
                                }
                              }}
                              placeholder="Ana kanca..."
                              className="w-full resize-none overflow-hidden bg-transparent text-[13px] leading-snug text-[var(--color-ink-secondary)] group-hover:text-[var(--color-ink)] focus:text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] focus:outline-none border-b border-transparent focus:border-[var(--color-rule-strong)] pb-0.5 transition-colors"
                            />
                          </div>
                        </div>

                        <div className="relative z-20 pt-2.5 border-t border-white/[0.08] flex items-center justify-between gap-2">
                          <div
                            title="Ürün fotoğrafı bağlı"
                            className="flex items-center gap-1.5 text-[11.5px] text-[var(--color-ink-muted)] group-hover:text-[var(--color-ink-secondary)] transition-colors min-w-0"
                          >
                            <div className="flex items-center gap-1 shrink-0">
                              {(project.productPhoto?.palette ?? []).slice(0, 4).map((hex) => (
                                <span
                                  key={hex}
                                  title={hex}
                                  className="w-2.5 h-2.5 rounded-full ring-1 ring-white/25 inline-block shrink-0"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </div>
                            <span className="whitespace-nowrap shrink-0">
                              {studio.savingInline ? 'Kaydediliyor...' : 'Bağlı'}
                            </span>
                          </div>

                          <div className="shrink-0">
                            <ProjectExportMenu project={project} />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="relative p-4 grid grid-cols-1 md:grid-cols-[1.25fr_1fr] items-stretch gap-5">
                    <ImpastoOrganicOverlay
                      placement="hero-right"
                      className="z-0 opacity-[0.32]"
                      testId="hero-impasto-relief"
                    />

                    <div
                      data-testid="hero-photo-container"
                      className="relative z-10 overflow-hidden w-full min-h-[192px] rounded-[10px] p-5 bg-[#130F0C] border border-dashed border-[#F2E8D5]/[0.14] flex flex-col items-center justify-center text-center gap-2.5"
                    >
                      <ImpastoBorderFrame
                        thickness="thin"
                        variant="hover"
                        tone="canvas"
                        className="z-0"
                        testId="hero-empty-impasto-border"
                      />
                      <div className="w-11 h-11 rounded-[10px] bg-[#211B16] border border-[#F2E8D5]/[0.12] flex items-center justify-center shadow-xs">
                        {studio.uploadingPhoto ? (
                          <Loader2 className="w-5 h-5 text-[var(--color-accent)] animate-spin" />
                        ) : (
                          <ImagePlus className="w-5 h-5 text-[var(--color-ink-secondary)]" />
                        )}
                      </div>
                      <p className="font-display text-sm font-semibold text-[var(--color-ink)]">
                        Ürün fotoğrafı ekle
                      </p>
                      <button
                        type="button"
                        disabled={studio.uploadingPhoto}
                        onClick={() => fileInputRef.current?.click()}
                        data-testid="hero-select-photo-btn"
                        className="btn-tactile btn-tactile-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#0E0B09] text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-55"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>{studio.uploadingPhoto ? 'Analiz Ediliyor...' : 'Fotoğraf Seç'}</span>
                      </button>
                    </div>

                    <div className="relative z-10 min-w-0 flex-1 flex flex-col justify-between gap-5">
                      <div className="space-y-3">
                        <label htmlFor="hub-project-title" className="sr-only">
                          Proje başlığı
                        </label>
                        <textarea
                          ref={titleRef}
                          id="hub-project-title"
                          rows={1}
                          value={project.title}
                          onChange={(e) =>
                            actions.studio.patchActiveProject({
                              title: e.target.value.replace(/\r?\n/g, ' '),
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              e.currentTarget.blur();
                            }
                          }}
                          placeholder="Proje başlığı..."
                          className="w-full resize-none overflow-hidden font-display text-[22px] sm:text-[26px] leading-[1.2] font-semibold tracking-tight text-[var(--color-ink)] bg-transparent focus:outline-none placeholder:text-[var(--color-ink-muted)]"
                        />
                        <div className="space-y-1">
                          <label
                            htmlFor="hub-hook-input"
                            className="block text-[11px] font-semibold tracking-wide text-[var(--color-ink-muted)]"
                          >
                            Ana Kanca · Motto
                          </label>
                          <textarea
                            ref={hookRef}
                            id="hub-hook-input"
                            rows={1}
                            value={project.hook}
                            onChange={(e) =>
                              actions.studio.patchActiveProject({
                                hook: e.target.value.replace(/\r?\n/g, ' '),
                              })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                e.currentTarget.blur();
                              }
                            }}
                            placeholder="Ana kanca..."
                            className="w-full resize-none overflow-hidden bg-transparent text-[15px] leading-relaxed text-[var(--color-ink-secondary)] focus:text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="pt-4 border-t border-white/[0.08] flex items-center justify-between gap-3">
                        <span className="text-xs text-[var(--color-ink-muted)]">
                          {studio.savingInline ? 'Kaydediliyor...' : 'Görsel bekleniyor'}
                        </span>
                        <ProjectExportMenu project={project} />
                      </div>
                    </div>
                  </div>
                )}
              </StudioCard>
            )}

            {errorBanner && !isLabMode && (
              <StudioCard
                variant="alert"
                padding="xs"
                className="text-xs text-[#FCA5A5] bg-[#F26D6D]/12 border-[#F26D6D]/30"
              >
                {errorBanner}
              </StudioCard>
            )}

            {/* Quiet Contextual Stage Skill & Playbook Bar (Stages 01–05) */}
            {!isLabMode && (
              <StageSkillBar
                stage={activeStage}
                stageFindings={activeStageFindings}
                activePlaybook={activePlaybook}
                onOpenLab={(tab) => onOpenLabWithTab(tab ?? 'playbooks')}
              />
            )}

            {/* 2. Active Stage Content */}
            <div
              ref={moduleStageRef}
              id="hub-active-module-stage"
              role="tabpanel"
              aria-labelledby={`hub-tab-${viewMode}`}
              data-testid="hub-active-module-stage"
              data-active-module={viewMode}
              data-transition-direction={stageSlideTransition.direction}
              data-sync-revision={correlationMeta.revision}
              className="overflow-x-clip"
            >
              <div
                key={`${viewMode}-${moduleTransition.prev ?? 'init'}`}
                data-testid="hub-active-module-stage-motion"
                className={stageSlideTransition.stageAnimationClass}
              >
                {/* STAGE 01: ARAŞTIRMA (Trend Sinyalleri + Etsy SEO & Anahtar Kelime) */}
                {viewMode === 'research' && (
                  <section
                    aria-label="Araştırma aşaması: Trendler ve Etsy SEO"
                    data-testid="stage-research-view"
                    className="space-y-5 pb-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Compass className="w-4 h-4 text-[var(--color-accent)]" />
                        <h2 className="font-display text-[17px] sm:text-[18px] font-semibold text-[#F3F1EC] tracking-tight">
                          01 · Araştırma, Trend & SEO
                        </h2>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid="research-open-trend-radar-btn"
                          onClick={() => actions.workspace.setTrendDrawerOpen(true)}
                          className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-[#F2E8D5]/[0.14] bg-[#1A1511] hover:bg-[#241D17] hover:border-[var(--color-accent)]/60 text-xs font-medium text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] cursor-pointer"
                        >
                          <Radar className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                          <span>Trend Radarı</span>
                        </button>

                        <button
                          type="button"
                          data-testid="research-next-planning-btn"
                          onClick={() => navigateToStage('planning')}
                          className="btn-tactile btn-tactile-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[10px] bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#0E0B09] text-xs font-semibold cursor-pointer"
                        >
                          <span>Planlamaya Geç</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <TrendTipsPanel />
                    <EtsySeoCenterPanel />
                  </section>
                )}

                {/* STAGE 02: PLANLAMA (6 Vertical Platform Cards + Viral Kanca Üretici) */}
                {viewMode === 'planning' && (
                  <section
                    aria-label="Planlama aşaması: Platform çekim rehberleri ve kancalar"
                    data-testid="stage-planning-view"
                    className="space-y-6 pb-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="font-display text-[17px] sm:text-[18px] font-semibold text-[var(--color-ink)]">
                        02 · Planlama & Platform Stratejisi
                      </h2>

                      <button
                        type="button"
                        data-testid="planning-next-production-btn"
                        onClick={() => navigateToStage('production')}
                        className="btn-tactile btn-tactile-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[10px] bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#0E0B09] text-xs font-semibold cursor-pointer"
                      >
                        <span>Prodüksiyona Geç</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div
                      data-testid="platform-cards-grid"
                      className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
                    >
                      {PLATFORM_CATALOG.map((platform) => {
                        const bible = blueprints[platform.id];
                        const stats = computeBlueprintStats(bible);
                        const isGenerating = studio.generatingPlatformId === platform.id;
                        const artSrc = PLATFORM_CARD_ART[platform.id];

                        return (
                          <button
                            key={platform.id}
                            type="button"
                            data-testid={`platform-card-${platform.id}`}
                            data-studio-card="interactive"
                            title={platform.tagline}
                            onClick={() => actions.studio.selectPlatform(platform.id)}
                            className={`group btn-tactile btn-tactile-card impasto-card-item relative text-left aspect-[9/13] min-h-[268px] rounded-[26px] overflow-hidden border border-white/[0.12] hover:border-[var(--color-accent)]/65 bg-[#17120F] flex flex-col justify-between ${STUDIO_SHADOW_TOKENS.interactive} cursor-pointer`}
                          >
                            <ImpastoBorderFrame
                              thickness="medium"
                              variant="hover"
                              tone="photo"
                              className="z-20"
                            />

                            <img
                              src={artSrc}
                              alt={platform.name}
                              referrerPolicy="no-referrer"
                              className="impasto-card-art absolute inset-0 w-full h-full object-cover object-center"
                            />

                            <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[#0C0F14]/92 via-[#0C0F14]/52 to-transparent pointer-events-none" />
                            <div className="absolute inset-x-0 bottom-0 h-[56%] bg-gradient-to-t from-[#0C0F14] via-[#0C0F14]/92 via-[48%] to-transparent pointer-events-none" />
                            <div
                              data-testid={`platform-card-hover-scrim-${platform.id}`}
                              className="absolute inset-x-0 bottom-0 h-[60%] bg-gradient-to-t from-[#E58D45]/28 via-[#0C0F14]/16 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 ease-out pointer-events-none"
                            />

                            <div className="relative z-10 px-4 pt-4 flex items-center justify-between gap-2">
                              {isGenerating ? (
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-accent)]">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  Planlanıyor
                                </span>
                              ) : bible ? (
                                <span className="inline-flex items-center gap-1 text-xs font-mono font-medium text-[var(--color-ready)] tabular-nums">
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                  Hazır · {stats.sceneCount} Sahne
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-ink-secondary)]">
                                  <Sparkles className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                                  Plan Oluştur
                                </span>
                              )}

                              <ArrowUpRight className="w-4 h-4 text-[var(--color-ink-secondary)] group-hover:text-[var(--color-ink)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform shrink-0" />
                            </div>

                            <div className="relative z-10 mt-auto px-4 pb-4 pt-8">
                              <h3 className="font-display text-[18px] font-semibold text-[var(--color-ink)] tracking-tight">
                                {platform.name}
                              </h3>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <HookGeneratorCard />
                  </section>
                )}

                {/* STAGE 03: PRODÜKSİYON (Storyboard + 6-Department Drawer + Collapsible Branch Status) */}
                {viewMode === 'production' && (
                  <ProductionStageView
                    onSendSceneToColab={handleSendSceneToColab}
                    onGoToColab={() => navigateToStage('colab')}
                  />
                )}

                {/* STAGE 04: COLAB STUDIO (FLUX 3 Klein + MiniMax H3 Production) */}
                {viewMode === 'colab' && (
                  <ColabStudioStage
                    project={project}
                    resolvedProductPhotoUrl={photoSrc}
                    handoff={colabHandoff}
                    assets={colabAssets}
                    onAssetCreated={handleColabAssetCreated}
                    onAssetRemoved={handleColabAssetRemoved}
                    onGoToPost={() => navigateToStage('post')}
                  />
                )}

                {/* STAGE 05: POST-PRODÜKSİYON (Teslimat + Kanıtlanmış Reçete Kaydı + ROAS) */}
                {viewMode === 'post' && (
                  <PostProductionStageView
                    project={project}
                    colabAssets={colabAssets}
                    blendedRoas={correlation.blendedRoas}
                    onSaveProjectAsPlaybook={(customName) =>
                      experimentLab.saveProjectAsPlaybook({
                        project,
                        colabAssets,
                        blendedRoas: correlation.blendedRoas,
                        customName,
                      })
                    }
                    onOpenLabPlaybooks={() => onOpenLabWithTab('playbooks')}
                    onGoToColab={() => navigateToStage('colab')}
                  />
                )}

                {/* DENEY LAB: A/B Varyasyon + Bulgular/Skiller/Prune + Kanıtlanmış Reçeteler */}
                {viewMode === 'lab' && (
                  <ExperimentLabView
                    project={project}
                    colabAssets={colabAssets}
                    blendedRoas={correlation.blendedRoas}
                    labState={experimentLab.labState}
                    initialTab={labInitialTab}
                    runningAb={experimentLab.runningAb}
                    abError={experimentLab.abError}
                    notice={experimentLab.notice}
                    onRunAbExperiment={experimentLab.runAbExperiment}
                    onPromoteWinner={experimentLab.promoteWinner}
                    onCreateFinding={experimentLab.createFinding}
                    onTogglePruneFinding={experimentLab.togglePruneFinding}
                    onApplyPlaybook={experimentLab.applyPlaybook}
                    onSaveProjectAsPlaybook={(customName) =>
                      experimentLab.saveProjectAsPlaybook({
                        project,
                        colabAssets,
                        blendedRoas: correlation.blendedRoas,
                        customName,
                      })
                    }
                    onApplyHookToProject={(hookText) =>
                      actions.studio.patchActiveProject({ hook: hookText })
                    }
                    onOpenLegacySandbox={() => actions.workspace.openSandboxModal(undefined)}
                    onOpenCompareRules={() => actions.workspace.setCompareRulesOpen(true)}
                    onOpenInsightsDrawer={() =>
                      actions.workspace.openAnalyticsDrawer('efficiency_prune')
                    }
                    onBackToStudio={() => navigateToStage(lastWorkflowStage)}
                  />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* UNIFIED BOTTOM 5-STAGE WORKFLOW DOCK + SOFT DEPTH FADE */}
        {!isLabMode && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-20 z-20 bg-gradient-to-t from-[#14100D] via-[#14100D]/72 to-transparent"
            />
            <WorkflowStageDock
              activeStage={activeStage}
              readiness={stageReadiness}
              onSelectStage={navigateToStage}
            />
          </>
        )}
      </StudioCard>
    </div>
  );
};
