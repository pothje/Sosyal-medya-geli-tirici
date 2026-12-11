import type { StudioProject } from './studioEngine';
import type { WorkspaceDeskId } from './studioSubAgentDesks';
import type { StudioSystemCorrelationSnapshot } from './studioSystemCorrelation';
import type {
  HubWorkspaceTab,
  RightInspectorMode,
  StudioSystemDomain,
  StudioSystemState,
  SubAgentModuleHealth,
} from './studioSystemReducer';

export type CenterDockModuleId = 'platforms' | 'seo' | 'roas' | 'trends';

export interface CenterDockCategoryItem {
  id: CenterDockModuleId;
  domain: StudioSystemDomain;
  label: string;
  description: string;
  correlationNote: string;
  metric: string | null;
  active: boolean;
  busy: boolean;
  status: 'busy' | 'error' | 'ready' | 'idle';
  tone: 'default' | 'ready' | 'accent';
}

export interface RightInspectorModeItem {
  id: RightInspectorMode;
  label: string;
  shortLabel: string;
  metric: string;
  active: boolean;
  busy: boolean;
}

export interface UnifiedSidebarToolItem {
  id: 'trend_radar' | 'analytics' | 'sandbox';
  label: string;
  metric: string | null;
  active: boolean;
  accent: boolean;
}

/**
 * Spatial-locality workspace navigation model:
 * - Left Utility Rail (`tools`, `projectCount`, `activeProjectTitle`): strictly project
 *   context & global slide-over drawers. Never remotely toggles center tabs or right panels.
 * - Bottom-Center Module Dock (`centerDockItems`): unified 4-module dock (İçerik, SEO,
 *   ROAS, Trend) mounted at the bottom-center of StudioHubView to swap center content instantly.
 * - Right Inspector Header (`rightInspectorModes`): lives directly inside the right
 *   inspector panel header to switch between Uzman Ekip & Yaratıcı Yönetmen in place.
 */
export interface UnifiedSidebarModel {
  projectCount: number;
  activeProjectTitle: string;
  centerDockItems: CenterDockCategoryItem[];
  rightInspectorModes: RightInspectorModeItem[];
  tools: UnifiedSidebarToolItem[];
}

export function isQuickDeskReady(
  deskId: WorkspaceDeskId,
  project: StudioProject | null,
  selectedSceneId: string
): boolean {
  if (!project) return false;
  if (deskId === 'senarist') {
    return Boolean(project.hook?.trim() && project.scenes.length > 0);
  }
  if (deskId === 'etsy_seo') {
    return (project.etsySeo?.tags.length ?? 0) > 0;
  }
  const scene =
    project.scenes.find((s) => s.id === selectedSceneId) ?? project.scenes[0] ?? null;
  if (!scene) return false;
  if (deskId === 'sanat_set') {
    return Boolean(
      scene.studioPipeline?.agents?.sanat_set?.completedAt ||
        scene.imagePrompt?.trim()
    );
  }
  if (deskId === 'goruntu_kamera') {
    return Boolean(
      scene.studioPipeline?.agents?.goruntu_kamera?.completedAt ||
        scene.motionPrompt?.trim()
    );
  }
  return false;
}

export function buildCenterCategoryDockItems(params: {
  state: StudioSystemState;
  activeProject: StudioProject | null;
  correlation: StudioSystemCorrelationSnapshot;
}): CenterDockCategoryItem[] {
  const { state, activeProject, correlation } = params;
  const activeModule = state.workspace.activeModule;
  const trendTipCount = activeProject?.trendTips?.length ?? 0;
  const seoTagCount = activeProject?.etsySeo?.tags.length ?? 0;

  const studioBusy = Boolean(
    state.studio.generatingPlatformId ||
      state.studio.runningSubAgent ||
      state.studio.runningFullPipelineSceneId
  );
  const studioError = Boolean(
    state.studio.blueprintError || state.studio.subAgentError
  );

  const seoBusy = state.seo.runningSeo || state.seo.loadingAlert;
  const seoError = Boolean(state.seo.seoError || state.seo.alertError);

  const trendBusy = state.trend.scanningTrends;
  const trendError = Boolean(state.trend.trendError);

  return [
    {
      id: 'platforms',
      domain: 'studio',
      label: 'İçerik',
      description: 'Platform çekim incilleri & içerik planları',
      correlationNote: `${correlation.readyPlatformsCount}/6 platform · ${correlation.readyDesksCount}/${correlation.totalDesksCount} uzman hazır`,
      metric:
        correlation.readyPlatformsCount > 0
          ? `${correlation.readyPlatformsCount}/6`
          : '0/6',
      active: activeModule === 'platforms' || activeModule === 'desks',
      busy: studioBusy,
      status: studioBusy
        ? 'busy'
        : studioError
        ? 'error'
        : correlation.readyPlatformsCount > 0
        ? 'ready'
        : 'idle',
      tone: correlation.readyPlatformsCount > 0 ? 'ready' : 'default',
    },
    {
      id: 'seo',
      domain: 'seo',
      label: 'SEO',
      description: 'Etsy 140kr başlık, 13 etiket & Trend→SEO uyumu',
      correlationNote: `${seoTagCount}/13 etiket · Trend→SEO uyumu %${correlation.trendToSeoOverlapPct}`,
      metric: `${seoTagCount}/13`,
      active: activeModule === 'seo',
      busy: seoBusy,
      status: seoBusy
        ? 'busy'
        : seoError
        ? 'error'
        : seoTagCount > 0
        ? 'ready'
        : 'idle',
      tone:
        seoTagCount >= 13
          ? 'ready'
          : seoTagCount > 0
          ? 'accent'
          : 'default',
    },
    {
      id: 'roas',
      domain: 'roas',
      label: 'ROAS',
      description: 'Etsy kâr marjı & reklam getirisi hesaplayıcı',
      correlationNote:
        correlation.blendedRoas !== null
          ? `${correlation.blendedRoas.toFixed(1)}x canlı ROAS · ${state.roas.entries.length} günlük veri`
          : 'Reklam verisi bekleniyor',
      metric:
        correlation.blendedRoas !== null
          ? `${correlation.blendedRoas.toFixed(1)}x`
          : '—',
      active: activeModule === 'roas',
      busy: false,
      status: correlation.blendedRoas !== null ? 'ready' : 'idle',
      tone:
        correlation.blendedRoas !== null && correlation.blendedRoas >= 3
          ? 'ready'
          : 'default',
    },
    {
      id: 'trends',
      domain: 'trend',
      label: 'Trend',
      description: 'Projeye bağlı yüksek ivmeli trend sinyalleri',
      correlationNote:
        correlation.trendOpportunityCount > 0
          ? `${trendTipCount} bağlı ipucu · ${correlation.trendOpportunityCount} fırsat sinyali`
          : `${trendTipCount} bağlı trend ipucu`,
      metric: String(trendTipCount),
      active: activeModule === 'trends',
      busy: trendBusy,
      status: trendBusy
        ? 'busy'
        : trendError
        ? 'error'
        : trendTipCount > 0 || correlation.trendOpportunityCount > 0
        ? 'ready'
        : 'idle',
      tone: trendTipCount > 0 ? 'accent' : 'default',
    },
  ];
}

export function buildRightInspectorModeItems(params: {
  state: StudioSystemState;
  activeProject: StudioProject | null;
  correlation: StudioSystemCorrelationSnapshot;
}): RightInspectorModeItem[] {
  const { state, activeProject, correlation } = params;
  const directorMessageCount = activeProject?.messages?.length ?? 0;
  const desksPanelActive =
    state.workspace.subAgentPanelOpen &&
    state.workspace.rightInspectorMode === 'desks';
  const directorPanelActive =
    state.workspace.subAgentPanelOpen &&
    state.workspace.rightInspectorMode === 'director';

  return [
    {
      id: 'desks',
      label: 'Uzman Ekip',
      shortLabel: 'Uzman Ekip',
      metric: `${correlation.readyDesksCount}/${correlation.totalDesksCount}`,
      active: desksPanelActive,
      busy:
        Boolean(state.studio.runningSubAgent) ||
        Boolean(state.studio.runningFullPipelineSceneId) ||
        state.seo.runningSeo,
    },
    {
      id: 'director',
      label: 'Yaratıcı Yönetmen',
      shortLabel: 'Yönetmen',
      metric: directorMessageCount > 0 ? `${directorMessageCount}` : 'Hazır',
      active: directorPanelActive,
      busy: state.studio.sendingChat,
    },
  ];
}

export function buildUnifiedSidebarModel(params: {
  state: StudioSystemState;
  activeProject: StudioProject | null;
  selectedSceneId: string;
  correlation: StudioSystemCorrelationSnapshot;
  moduleHealth: SubAgentModuleHealth;
}): UnifiedSidebarModel {
  const { state, activeProject, correlation, moduleHealth } = params;
  const { studio, workspace, trend } = state;

  const centerDockItems = buildCenterCategoryDockItems({
    state,
    activeProject,
    correlation,
  });

  const rightInspectorModes = buildRightInspectorModeItems({
    state,
    activeProject,
    correlation,
  });

  const tools: UnifiedSidebarToolItem[] = [
    {
      id: 'trend_radar',
      label: 'Trend Radarı',
      metric:
        correlation.trendOpportunityCount > 0 && correlation.topTrendGrowthPct !== null
          ? `+%${correlation.topTrendGrowthPct}`
          : trend.scanningTrends
          ? 'Tarıyor'
          : null,
      active: workspace.trendDrawerOpen,
      accent: correlation.trendOpportunityCount > 0,
    },
    {
      id: 'analytics',
      label: 'Analiz & Kurallar',
      metric: `%${correlation.harnessScorePct}`,
      active: workspace.analyticsDrawer.open,
      accent: moduleHealth.studio.harnessScorePct < 75,
    },
    {
      id: 'sandbox',
      label: 'Kural Sandbox',
      metric:
        correlation.pruneCandidateCount > 0
          ? `${correlation.pruneCandidateCount} aday`
          : null,
      active: workspace.sandboxModal.open,
      accent: correlation.pruneCandidateCount > 0,
    },
  ];

  return {
    projectCount: studio.projects.length,
    activeProjectTitle: activeProject?.title?.trim() || 'Aktif Proje',
    centerDockItems,
    rightInspectorModes,
    tools,
  };
}
