import type { PlatformId } from './productionBible';
import type { StudioSubAgentId } from './studioSubAgents';
import type { WorkspaceDeskId } from './studioSubAgentDesks';
import type { HarnessEvaluation, SkillHarnessState } from './skillHarnessEngine';
import type { SubAgentErrorTarget } from './subAgentStatusBoard';
import type { EtsyAlgorithmAlertPayload } from './etsyAlgorithmAlert';
import {
  DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
  DEFAULT_MONTHLY_AD_HISTORY,
  buildTrendSignalsFromRadarAndProject,
  calculateEtsyProfitRoas,
  computeHistoricalPerformanceSeries,
  normalizeDailyAdEntries,
  type DailyAdPerformanceEntry,
  type EtsyProfitRoasInputs,
  type EtsyProfitRoasResult,
  type HistoricalPerformanceSummary,
  type TrendRadarSignalInput,
} from './etsyProfitRoas';
import type {
  ProjectTrendTip,
  StudioProject,
  TrendBulletin,
  TrendItem,
  TrendPlatformScope,
} from './studioEngine';
import {
  computeStudioSystemCorrelation,
  type StudioCorrelationFocusTarget,
  type StudioSystemCorrelationSnapshot,
} from './studioSystemCorrelation';

export type StudioSystemDomain = 'trend' | 'roas' | 'studio' | 'seo' | 'workspace';

export type HubWorkspaceTab =
  | 'research'
  | 'planning'
  | 'production'
  | 'colab'
  | 'post'
  | 'lab'
  | 'platforms'
  | 'seo'
  | 'roas'
  | 'trends'
  | 'desks';

export type ActiveWorkspaceModule = HubWorkspaceTab;

export type UnifiedAnalyticsTab = 'scatter' | 'roas_report' | 'efficiency_prune';

export type RightInspectorMode = 'desks' | 'director';

export interface StudioSubAgentStateSlice {
  projects: StudioProject[];
  activeProjectId: string | null;
  selectedPlatform: PlatformId | null;
  loadingProjects: boolean;
  creatingProject: boolean;
  savingInline: boolean;
  uploadingPhoto: boolean;
  photoError: string | null;
  localUploadError: string | null;
  photoDragActive: boolean;
  generatingPlatformId: PlatformId | null;
  blueprintError: string | null;
  sendingChat: boolean;
  chatError: string | null;
  draftOverride: string | null;
  selectedDeskId: WorkspaceDeskId;
  selectedSceneId: string;
  runningSubAgent: { sceneId: string; agentId: StudioSubAgentId } | null;
  runningFullPipelineSceneId: string | null;
  subAgentError: string | null;
  failedSubAgent: SubAgentErrorTarget | null;
  skillHarness: SkillHarnessState | null;
  lastHarnessEval: HarnessEvaluation | null;
  pruningHarness: boolean;
  submittingHarnessFeedback: boolean;
  lastPruneMessage: string | null;
}

export interface SeoSubAgentStateSlice {
  runningSeo: boolean;
  seoError: string | null;
  algorithmAlert: EtsyAlgorithmAlertPayload | null;
  loadingAlert: boolean;
  alertError: string | null;
  alertNotice: string | null;
  bannerExpanded: boolean;
  lastFeedback: {
    kind: 'title' | 'tags' | 'trend_sync';
    message: string;
  } | null;
}

export interface RoasSubAgentStateSlice {
  inputs: EtsyProfitRoasInputs;
  entries: DailyAdPerformanceEntry[];
  activePresetId: string | null;
  entryModalOpen: boolean;
}

export interface TrendSubAgentStateSlice {
  bulletin: TrendBulletin | null;
  scope: TrendPlatformScope;
  nicheFocus: string;
  scanningTrends: boolean;
  trendError: string | null;
  draggingTrend: TrendItem | null;
  trendFlashToken: number;
  hubTrendDragOver: boolean;
}

export interface WorkspaceOrchestrationSlice {
  activeModule: ActiveWorkspaceModule;
  activeHubTab: HubWorkspaceTab;
  sidebarCollapsed: boolean;
  rightInspectorMode: RightInspectorMode;
  directorSidebarOpen: boolean;
  subAgentPanelOpen: boolean;
  projectsDrawerOpen: boolean;
  trendDrawerOpen: boolean;
  directorDrawerOpen: boolean;
  analyticsDrawer: {
    open: boolean;
    tab: UnifiedAnalyticsTab;
  };
  compareRulesOpen: boolean;
  sandboxModal: {
    open: boolean;
    ruleId: string | null;
  };
  stateInspectorOpen: boolean;
}

export interface StudioSyncTraceEvent {
  revision: number;
  domain: StudioSystemDomain;
  actionType: string;
  timestamp: string;
}

export interface CorrelationMetaSlice {
  lastSyncedDomain: StudioSystemDomain;
  revision: number;
  recentSyncEvents: StudioSyncTraceEvent[];
}

/**
 * Single centralized state tree orchestrating all 4 Studio sub-agent pillars
 * (Trend, ROAS, Studio, SEO) plus unified workspace overlay routing.
 */
export interface StudioSystemState {
  studio: StudioSubAgentStateSlice;
  seo: SeoSubAgentStateSlice;
  roas: RoasSubAgentStateSlice;
  trend: TrendSubAgentStateSlice;
  workspace: WorkspaceOrchestrationSlice;
  correlationMeta: CorrelationMetaSlice;
}

export interface CreateInitialStudioSystemOptions {
  initialRoasEntries?: DailyAdPerformanceEntry[];
  initialRoasInputs?: EtsyProfitRoasInputs;
}

export function createInitialStudioSystemState(
  options: CreateInitialStudioSystemOptions = {}
): StudioSystemState {
  const normalizedEntries =
    options.initialRoasEntries && options.initialRoasEntries.length > 0
      ? normalizeDailyAdEntries(options.initialRoasEntries)
      : DEFAULT_MONTHLY_AD_HISTORY;

  return {
    studio: {
      projects: [],
      activeProjectId: null,
      selectedPlatform: null,
      loadingProjects: true,
      creatingProject: false,
      savingInline: false,
      uploadingPhoto: false,
      photoError: null,
      localUploadError: null,
      photoDragActive: false,
      generatingPlatformId: null,
      blueprintError: null,
      sendingChat: false,
      chatError: null,
      draftOverride: null,
      selectedDeskId: 'senarist',
      selectedSceneId: '',
      runningSubAgent: null,
      runningFullPipelineSceneId: null,
      subAgentError: null,
      failedSubAgent: null,
      skillHarness: null,
      lastHarnessEval: null,
      pruningHarness: false,
      submittingHarnessFeedback: false,
      lastPruneMessage: null,
    },
    seo: {
      runningSeo: false,
      seoError: null,
      algorithmAlert: null,
      loadingAlert: false,
      alertError: null,
      alertNotice: null,
      bannerExpanded: false,
      lastFeedback: null,
    },
    roas: {
      inputs: options.initialRoasInputs ?? DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
      entries: normalizedEntries,
      activePresetId: 'standard',
      entryModalOpen: false,
    },
    trend: {
      bulletin: null,
      scope: 'both',
      nicheFocus: 'ahşap lazer puzzle, botanik illüstrasyon, hediye yapboz',
      scanningTrends: false,
      trendError: null,
      draggingTrend: null,
      trendFlashToken: 0,
      hubTrendDragOver: false,
    },
    workspace: {
      activeModule: 'research',
      activeHubTab: 'research',
      sidebarCollapsed: true,
      rightInspectorMode: 'desks',
      directorSidebarOpen: false,
      subAgentPanelOpen: true,
      projectsDrawerOpen: false,
      trendDrawerOpen: false,
      directorDrawerOpen: false,
      analyticsDrawer: { open: false, tab: 'scatter' },
      compareRulesOpen: false,
      sandboxModal: { open: false, ruleId: null },
      stateInspectorOpen: false,
    },
    correlationMeta: {
      lastSyncedDomain: 'studio',
      revision: 0,
      recentSyncEvents: [],
    },
  };
}

export type StudioSystemAction =
  // Bootstrapping & Project Lifecycle (Studio)
  | {
      type: 'BOOT_HYDRATE';
      projects?: StudioProject[];
      bulletin?: TrendBulletin | null;
      harness?: SkillHarnessState | null;
    }
  | { type: 'BOOT_COMPLETE' }
  | { type: 'STUDIO_SELECT_PROJECT'; projectId: string }
  | { type: 'STUDIO_SET_CREATING_PROJECT'; creating: boolean }
  | { type: 'STUDIO_PROJECT_CREATED'; project: StudioProject }
  | { type: 'STUDIO_PROJECT_DELETED'; projectId: string }
  | { type: 'STUDIO_UPSERT_PROJECT'; project: StudioProject; sourceDomain?: StudioSystemDomain }
  | {
      type: 'STUDIO_OPTIMISTIC_PATCH_PROJECT';
      projectId: string;
      patch: Partial<StudioProject>;
      sourceDomain?: StudioSystemDomain;
    }
  | { type: 'STUDIO_SET_SAVING_INLINE'; saving: boolean }
  // Photo & Media
  | { type: 'STUDIO_SET_UPLOADING_PHOTO'; uploading: boolean; error?: string | null }
  | { type: 'STUDIO_SET_PHOTO_ERROR'; error: string | null }
  | { type: 'STUDIO_SET_LOCAL_UPLOAD_ERROR'; error: string | null }
  | { type: 'STUDIO_SET_PHOTO_DRAG_ACTIVE'; active: boolean }
  // Platform Production Bible
  | { type: 'STUDIO_SELECT_PLATFORM'; platformId: PlatformId | null }
  | {
      type: 'STUDIO_SET_GENERATING_PLATFORM';
      platformId: PlatformId | null;
      error?: string | null;
    }
  | { type: 'STUDIO_SET_BLUEPRINT_ERROR'; error: string | null }
  // Creative Director Chat
  | { type: 'STUDIO_SET_SENDING_CHAT'; sending: boolean; error?: string | null }
  | { type: 'STUDIO_SET_CHAT_ERROR'; error: string | null }
  | { type: 'STUDIO_SET_DRAFT_OVERRIDE'; draft: string | null }
  // Specialist Sub-Agents & Skill Harness
  | { type: 'STUDIO_SELECT_DESK'; deskId: WorkspaceDeskId }
  | { type: 'STUDIO_SELECT_SCENE'; sceneId: string }
  | {
      type: 'STUDIO_SET_RUNNING_SUBAGENT';
      running: { sceneId: string; agentId: StudioSubAgentId } | null;
      clearError?: boolean;
    }
  | {
      type: 'STUDIO_SET_RUNNING_PIPELINE';
      sceneId: string | null;
      clearMessages?: boolean;
    }
  | {
      type: 'STUDIO_SET_SUBAGENT_ERROR';
      error: string | null;
      failedTarget?: SubAgentErrorTarget | null;
    }
  | {
      type: 'STUDIO_SYNC_HARNESS';
      harness: SkillHarnessState;
      evaluation?: HarnessEvaluation | null;
      pruneMessage?: string | null;
    }
  | { type: 'STUDIO_SET_PRUNING_HARNESS'; pruning: boolean; clearMessage?: boolean }
  | { type: 'STUDIO_SET_SUBMITTING_FEEDBACK'; submitting: boolean }
  | { type: 'STUDIO_SET_PRUNE_MESSAGE'; message: string | null }
  // SEO & 2026 Etsy Algorithm Alert
  | { type: 'SEO_SET_RUNNING'; running: boolean; error?: string | null }
  | { type: 'SEO_SET_ERROR'; error: string | null }
  | { type: 'SEO_ALERT_LOADING'; loading: boolean }
  | {
      type: 'SEO_ALERT_HYDRATED';
      alert: EtsyAlgorithmAlertPayload;
      notice?: string | null;
    }
  | { type: 'SEO_ALERT_FAILED'; error?: string | null; notice?: string | null }
  | { type: 'SEO_SET_BANNER_EXPANDED'; expanded: boolean }
  | {
      type: 'SEO_SET_FEEDBACK';
      feedback: { kind: 'title' | 'tags' | 'trend_sync'; message: string } | null;
    }
  // ROAS Domain
  | { type: 'ROAS_SET_INPUTS'; inputs: EtsyProfitRoasInputs; activePresetId?: string | null }
  | { type: 'ROAS_APPLY_PRESET'; presetId: string; inputs: EtsyProfitRoasInputs }
  | { type: 'ROAS_SET_ENTRIES'; entries: DailyAdPerformanceEntry[] }
  | { type: 'ROAS_SET_ENTRY_MODAL_OPEN'; open: boolean }
  | {
      type: 'ROAS_SAVE_AD_DATA';
      entries: DailyAdPerformanceEntry[];
      syncTotalsToCalculator: boolean;
    }
  | { type: 'ROAS_RESET' }
  // Trend Radar Domain
  | { type: 'TREND_SET_SCOPE'; scope: TrendPlatformScope }
  | { type: 'TREND_SET_NICHE_FOCUS'; nicheFocus: string }
  | { type: 'TREND_SET_SCANNING'; scanning: boolean; error?: string | null }
  | { type: 'TREND_SET_BULLETIN'; bulletin: TrendBulletin }
  | { type: 'TREND_SET_ERROR'; error: string | null }
  | { type: 'TREND_SET_DRAGGING'; trend: TrendItem | null }
  | { type: 'TREND_SET_HUB_DRAG_OVER'; active: boolean }
  | {
      type: 'TREND_TIPS_UPDATED';
      projectId: string;
      trendTips: ProjectTrendTip[];
      flash?: boolean;
      activateTrendsTab?: boolean;
    }
  | { type: 'TREND_FLASH_BUMP' }
  // Workspace Navigation & Overlays
  | { type: 'WORKSPACE_SET_ACTIVE_MODULE'; module: ActiveWorkspaceModule }
  | { type: 'WORKSPACE_SET_HUB_TAB'; tab: HubWorkspaceTab }
  | { type: 'WORKSPACE_SET_SIDEBAR_COLLAPSED'; collapsed: boolean }
  | { type: 'WORKSPACE_TOGGLE_SIDEBAR_COLLAPSED' }
  | { type: 'WORKSPACE_SET_RIGHT_INSPECTOR_MODE'; mode: RightInspectorMode; open?: boolean }
  | { type: 'WORKSPACE_TOGGLE_DESKS_INSPECTOR' }
  | { type: 'WORKSPACE_TOGGLE_DIRECTOR_INSPECTOR' }
  | { type: 'WORKSPACE_ACTIVATE_QUICK_SUBAGENT'; deskId: WorkspaceDeskId; isCompactViewport?: boolean }
  | { type: 'WORKSPACE_SET_DIRECTOR_SIDEBAR'; open: boolean }
  | { type: 'WORKSPACE_TOGGLE_DIRECTOR_SIDEBAR' }
  | { type: 'WORKSPACE_SET_SUBAGENT_PANEL'; open: boolean }
  | { type: 'WORKSPACE_SET_PROJECTS_DRAWER'; open: boolean }
  | { type: 'WORKSPACE_SET_TREND_DRAWER'; open: boolean }
  | { type: 'WORKSPACE_SET_DIRECTOR_DRAWER'; open: boolean }
  | { type: 'WORKSPACE_OPEN_ANALYTICS'; tab?: UnifiedAnalyticsTab }
  | { type: 'WORKSPACE_CLOSE_ANALYTICS' }
  | { type: 'WORKSPACE_SET_COMPARE_MODAL'; open: boolean }
  | { type: 'WORKSPACE_OPEN_SANDBOX'; ruleId?: string | null }
  | { type: 'WORKSPACE_CLOSE_SANDBOX' }
  | { type: 'WORKSPACE_FOCUS_SKILL_DESK'; deskId: WorkspaceDeskId }
  | { type: 'WORKSPACE_JUMP_CORRELATION_TARGET'; target: StudioCorrelationFocusTarget }
  | { type: 'WORKSPACE_SET_STATE_INSPECTOR'; open: boolean }
  | { type: 'WORKSPACE_TOGGLE_STATE_INSPECTOR' };

const MAX_SYNC_TRACE_EVENTS = 16;

function resolveSceneForProject(
  project: StudioProject | null | undefined,
  currentSceneId: string
): string {
  const scenes = project?.scenes ?? [];
  if (scenes.length === 0) return '';
  if (scenes.some((s) => s.id === currentSceneId)) return currentSceneId;
  return scenes[0].id;
}

export function resolveDockTabDomain(tab: HubWorkspaceTab): StudioSystemDomain {
  switch (tab) {
    case 'research':
    case 'seo':
      return 'seo';
    case 'trends':
      return 'trend';
    case 'planning':
    case 'production':
    case 'colab':
    case 'platforms':
      return 'studio';
    case 'post':
    case 'roas':
      return 'roas';
    case 'desks':
    case 'lab':
      return 'workspace';
  }
}

function bumpCorrelation(
  prev: CorrelationMetaSlice,
  domain: StudioSystemDomain,
  actionType = 'SYNC'
): CorrelationMetaSlice {
  const nextRevision = prev.revision + 1;
  const entry: StudioSyncTraceEvent = {
    revision: nextRevision,
    domain,
    actionType,
    timestamp: new Date().toISOString(),
  };
  return {
    lastSyncedDomain: domain,
    revision: nextRevision,
    recentSyncEvents: [entry, ...prev.recentSyncEvents].slice(0, MAX_SYNC_TRACE_EVENTS),
  };
}

export function studioSystemReducer(
  state: StudioSystemState,
  action: StudioSystemAction
): StudioSystemState {
  switch (action.type) {
    case 'BOOT_HYDRATE': {
      const nextProjects = action.projects ?? state.studio.projects;
      const nextActiveId =
        state.studio.activeProjectId &&
        nextProjects.some((p) => p.id === state.studio.activeProjectId)
          ? state.studio.activeProjectId
          : nextProjects[0]?.id ?? null;
      const activeProj = nextProjects.find((p) => p.id === nextActiveId) ?? null;

      return {
        ...state,
        studio: {
          ...state.studio,
          projects: nextProjects,
          activeProjectId: nextActiveId,
          selectedSceneId: resolveSceneForProject(activeProj, state.studio.selectedSceneId),
          skillHarness:
            action.harness !== undefined ? action.harness : state.studio.skillHarness,
        },
        trend: {
          ...state.trend,
          bulletin:
            action.bulletin !== undefined ? action.bulletin : state.trend.bulletin,
          nicheFocus:
            action.bulletin?.nicheFocus?.trim() || state.trend.nicheFocus,
          scope: action.bulletin?.platformScope ?? state.trend.scope,
        },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'studio', action.type),
      };
    }

    case 'BOOT_COMPLETE':
      return {
        ...state,
        studio: { ...state.studio, loadingProjects: false },
      };

    case 'STUDIO_SELECT_PROJECT': {
      const target = state.studio.projects.find((p) => p.id === action.projectId) ?? null;
      return {
        ...state,
        studio: {
          ...state.studio,
          activeProjectId: action.projectId,
          selectedPlatform: null,
          selectedSceneId: resolveSceneForProject(target, ''),
          chatError: null,
          photoError: null,
          localUploadError: null,
          blueprintError: null,
          subAgentError: null,
          failedSubAgent: null,
        },
        seo: {
          ...state.seo,
          seoError: null,
          lastFeedback: null,
        },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'studio', action.type),
      };
    }

    case 'STUDIO_SET_CREATING_PROJECT':
      return {
        ...state,
        studio: { ...state.studio, creatingProject: action.creating },
      };

    case 'STUDIO_PROJECT_CREATED': {
      const nextProjects = [action.project, ...state.studio.projects];
      return {
        ...state,
        studio: {
          ...state.studio,
          projects: nextProjects,
          activeProjectId: action.project.id,
          selectedPlatform: null,
          selectedSceneId: resolveSceneForProject(action.project, ''),
          chatError: null,
          photoError: null,
          localUploadError: null,
          blueprintError: null,
          subAgentError: null,
          failedSubAgent: null,
        },
        seo: {
          ...state.seo,
          seoError: null,
        },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'studio', action.type),
      };
    }

    case 'STUDIO_PROJECT_DELETED': {
      const nextProjects = state.studio.projects.filter((p) => p.id !== action.projectId);
      const removedActive = state.studio.activeProjectId === action.projectId;
      const nextActiveId = removedActive
        ? nextProjects[0]?.id ?? null
        : state.studio.activeProjectId;
      const nextActive = nextProjects.find((p) => p.id === nextActiveId) ?? null;

      return {
        ...state,
        studio: {
          ...state.studio,
          projects: nextProjects,
          activeProjectId: nextActiveId,
          selectedPlatform: removedActive ? null : state.studio.selectedPlatform,
          selectedSceneId: resolveSceneForProject(
            nextActive,
            removedActive ? '' : state.studio.selectedSceneId
          ),
        },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'studio', action.type),
      };
    }

    case 'STUDIO_UPSERT_PROJECT': {
      const exists = state.studio.projects.some((p) => p.id === action.project.id);
      const nextProjects = exists
        ? state.studio.projects.map((p) =>
            p.id === action.project.id ? action.project : p
          )
        : [action.project, ...state.studio.projects];
      const isActive =
        state.studio.activeProjectId === action.project.id ||
        (!state.studio.activeProjectId && nextProjects[0]?.id === action.project.id);

      return {
        ...state,
        studio: {
          ...state.studio,
          projects: nextProjects,
          selectedSceneId: isActive
            ? resolveSceneForProject(action.project, state.studio.selectedSceneId)
            : state.studio.selectedSceneId,
        },
        correlationMeta: bumpCorrelation(
          state.correlationMeta,
          action.sourceDomain ?? 'studio',
          action.type
        ),
      };
    }

    case 'STUDIO_OPTIMISTIC_PATCH_PROJECT': {
      const nextProjects = state.studio.projects.map((p) =>
        p.id === action.projectId ? { ...p, ...action.patch } : p
      );
      const updatedActive =
        state.studio.activeProjectId === action.projectId
          ? nextProjects.find((p) => p.id === action.projectId) ?? null
          : null;

      return {
        ...state,
        studio: {
          ...state.studio,
          projects: nextProjects,
          selectedSceneId: updatedActive
            ? resolveSceneForProject(updatedActive, state.studio.selectedSceneId)
            : state.studio.selectedSceneId,
        },
        correlationMeta: bumpCorrelation(
          state.correlationMeta,
          action.sourceDomain ?? (action.patch.etsySeo ? 'seo' : 'studio'),
          action.type
        ),
      };
    }

    case 'STUDIO_SET_SAVING_INLINE':
      return {
        ...state,
        studio: { ...state.studio, savingInline: action.saving },
      };

    case 'STUDIO_SET_UPLOADING_PHOTO':
      return {
        ...state,
        studio: {
          ...state.studio,
          uploadingPhoto: action.uploading,
          photoError: action.error !== undefined ? action.error : state.studio.photoError,
        },
      };

    case 'STUDIO_SET_PHOTO_ERROR':
      return {
        ...state,
        studio: { ...state.studio, photoError: action.error },
      };

    case 'STUDIO_SET_LOCAL_UPLOAD_ERROR':
      return {
        ...state,
        studio: { ...state.studio, localUploadError: action.error },
      };

    case 'STUDIO_SET_PHOTO_DRAG_ACTIVE':
      return {
        ...state,
        studio: { ...state.studio, photoDragActive: action.active },
      };

    case 'STUDIO_SELECT_PLATFORM':
      return {
        ...state,
        studio: {
          ...state.studio,
          selectedPlatform: action.platformId,
          blueprintError: null,
        },
      };

    case 'STUDIO_SET_GENERATING_PLATFORM':
      return {
        ...state,
        studio: {
          ...state.studio,
          generatingPlatformId: action.platformId,
          blueprintError:
            action.error !== undefined ? action.error : state.studio.blueprintError,
        },
      };

    case 'STUDIO_SET_BLUEPRINT_ERROR':
      return {
        ...state,
        studio: { ...state.studio, blueprintError: action.error },
      };

    case 'STUDIO_SET_SENDING_CHAT':
      return {
        ...state,
        studio: {
          ...state.studio,
          sendingChat: action.sending,
          chatError: action.error !== undefined ? action.error : state.studio.chatError,
        },
      };

    case 'STUDIO_SET_CHAT_ERROR':
      return {
        ...state,
        studio: { ...state.studio, chatError: action.error },
      };

    case 'STUDIO_SET_DRAFT_OVERRIDE':
      return {
        ...state,
        studio: { ...state.studio, draftOverride: action.draft },
      };

    case 'STUDIO_SELECT_DESK':
      return {
        ...state,
        studio: { ...state.studio, selectedDeskId: action.deskId },
      };

    case 'STUDIO_SELECT_SCENE':
      return {
        ...state,
        studio: { ...state.studio, selectedSceneId: action.sceneId },
      };

    case 'STUDIO_SET_RUNNING_SUBAGENT': {
      const nextFailed =
        action.running &&
        state.studio.failedSubAgent &&
        state.studio.failedSubAgent.sceneId === action.running.sceneId &&
        state.studio.failedSubAgent.agentId === action.running.agentId
          ? null
          : state.studio.failedSubAgent;
      return {
        ...state,
        studio: {
          ...state.studio,
          runningSubAgent: action.running,
          subAgentError: action.clearError ? null : state.studio.subAgentError,
          failedSubAgent: nextFailed,
        },
      };
    }

    case 'STUDIO_SET_RUNNING_PIPELINE':
      return {
        ...state,
        studio: {
          ...state.studio,
          runningFullPipelineSceneId: action.sceneId,
          subAgentError: action.clearMessages ? null : state.studio.subAgentError,
          failedSubAgent: action.clearMessages ? null : state.studio.failedSubAgent,
          lastPruneMessage: action.clearMessages ? null : state.studio.lastPruneMessage,
        },
      };

    case 'STUDIO_SET_SUBAGENT_ERROR':
      return {
        ...state,
        studio: {
          ...state.studio,
          subAgentError: action.error,
          failedSubAgent:
            action.failedTarget !== undefined
              ? action.failedTarget
              : state.studio.failedSubAgent,
        },
      };

    case 'STUDIO_SYNC_HARNESS':
      return {
        ...state,
        studio: {
          ...state.studio,
          skillHarness: action.harness,
          lastHarnessEval:
            action.evaluation !== undefined
              ? action.evaluation
              : state.studio.lastHarnessEval,
          lastPruneMessage:
            action.pruneMessage !== undefined
              ? action.pruneMessage
              : state.studio.lastPruneMessage,
          failedSubAgent: null,
        },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'studio', action.type),
      };

    case 'STUDIO_SET_PRUNING_HARNESS':
      return {
        ...state,
        studio: {
          ...state.studio,
          pruningHarness: action.pruning,
          lastPruneMessage: action.clearMessage ? null : state.studio.lastPruneMessage,
        },
      };

    case 'STUDIO_SET_SUBMITTING_FEEDBACK':
      return {
        ...state,
        studio: { ...state.studio, submittingHarnessFeedback: action.submitting },
      };

    case 'STUDIO_SET_PRUNE_MESSAGE':
      return {
        ...state,
        studio: { ...state.studio, lastPruneMessage: action.message },
      };

    // SEO & Algorithm Alert Domain
    case 'SEO_SET_RUNNING':
      return {
        ...state,
        seo: {
          ...state.seo,
          runningSeo: action.running,
          seoError: action.error !== undefined ? action.error : state.seo.seoError,
        },
      };

    case 'SEO_SET_ERROR':
      return {
        ...state,
        seo: { ...state.seo, seoError: action.error },
      };

    case 'SEO_ALERT_LOADING':
      return {
        ...state,
        seo: {
          ...state.seo,
          loadingAlert: action.loading,
          ...(action.loading ? { alertError: null, alertNotice: null } : {}),
        },
      };

    case 'SEO_ALERT_HYDRATED':
      return {
        ...state,
        seo: {
          ...state.seo,
          algorithmAlert: action.alert,
          alertError: null,
          alertNotice: action.notice !== undefined ? action.notice : null,
        },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'seo', action.type),
      };

    case 'SEO_ALERT_FAILED':
      return {
        ...state,
        seo: {
          ...state.seo,
          alertError: action.error !== undefined ? action.error : state.seo.alertError,
          alertNotice: action.notice !== undefined ? action.notice : state.seo.alertNotice,
        },
      };

    case 'SEO_SET_BANNER_EXPANDED':
      return {
        ...state,
        seo: {
          ...state.seo,
          bannerExpanded: action.expanded,
        },
      };

    case 'SEO_SET_FEEDBACK':
      return {
        ...state,
        seo: {
          ...state.seo,
          lastFeedback: action.feedback,
        },
      };

    // ROAS Domain
    case 'ROAS_SET_INPUTS':
      return {
        ...state,
        roas: {
          ...state.roas,
          inputs: action.inputs,
          activePresetId:
            action.activePresetId !== undefined ? action.activePresetId : null,
        },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'roas', action.type),
      };

    case 'ROAS_APPLY_PRESET':
      return {
        ...state,
        roas: {
          ...state.roas,
          inputs: action.inputs,
          activePresetId: action.presetId,
        },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'roas', action.type),
      };

    case 'ROAS_SET_ENTRIES':
      return {
        ...state,
        roas: { ...state.roas, entries: normalizeDailyAdEntries(action.entries) },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'roas', action.type),
      };

    case 'ROAS_SET_ENTRY_MODAL_OPEN':
      return {
        ...state,
        roas: { ...state.roas, entryModalOpen: action.open },
      };

    case 'ROAS_SAVE_AD_DATA': {
      const normalized = normalizeDailyAdEntries(action.entries);
      let nextInputs = state.roas.inputs;
      let nextPresetId = state.roas.activePresetId;

      if (action.syncTotalsToCalculator && normalized.length > 0) {
        const nextSummary = computeHistoricalPerformanceSeries(
          normalized,
          state.roas.inputs
        );
        const estimatedTotalUnits =
          state.roas.inputs.salePricePerUnit > 0
            ? Math.max(
                1,
                Math.round(
                  nextSummary.totalRevenue / state.roas.inputs.salePricePerUnit
                )
              )
            : state.roas.inputs.unitsSold;
        nextInputs = {
          ...state.roas.inputs,
          adSpend: nextSummary.totalAdSpend,
          unitsSold: estimatedTotalUnits,
        };
        nextPresetId = null;
      }

      return {
        ...state,
        roas: {
          ...state.roas,
          entries: normalized,
          inputs: nextInputs,
          activePresetId: nextPresetId,
          entryModalOpen: false,
        },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'roas', action.type),
      };
    }

    case 'ROAS_RESET':
      return {
        ...state,
        roas: {
          ...state.roas,
          inputs: DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
          entries: DEFAULT_MONTHLY_AD_HISTORY,
          activePresetId: 'standard',
        },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'roas', action.type),
      };

    // Trend Radar Domain
    case 'TREND_SET_SCOPE':
      return {
        ...state,
        trend: { ...state.trend, scope: action.scope, trendError: null },
      };

    case 'TREND_SET_NICHE_FOCUS':
      return {
        ...state,
        trend: { ...state.trend, nicheFocus: action.nicheFocus, trendError: null },
      };

    case 'TREND_SET_SCANNING':
      return {
        ...state,
        trend: {
          ...state.trend,
          scanningTrends: action.scanning,
          trendError: action.error !== undefined ? action.error : state.trend.trendError,
        },
      };

    case 'TREND_SET_BULLETIN':
      return {
        ...state,
        trend: {
          ...state.trend,
          bulletin: action.bulletin,
          nicheFocus: action.bulletin.nicheFocus?.trim() || state.trend.nicheFocus,
          scope: action.bulletin.platformScope ?? state.trend.scope,
          trendError: null,
        },
        correlationMeta: bumpCorrelation(state.correlationMeta, 'trend', action.type),
      };

    case 'TREND_SET_ERROR':
      return {
        ...state,
        trend: { ...state.trend, trendError: action.error },
      };

    case 'TREND_SET_DRAGGING':
      return {
        ...state,
        trend: { ...state.trend, draggingTrend: action.trend },
      };

    case 'TREND_SET_HUB_DRAG_OVER':
      return {
        ...state,
        trend: { ...state.trend, hubTrendDragOver: action.active },
      };

    case 'TREND_TIPS_UPDATED': {
      const nextProjects = state.studio.projects.map((p) =>
        p.id === action.projectId ? { ...p, trendTips: action.trendTips } : p
      );
      return {
        ...state,
        studio: {
          ...state.studio,
          projects: nextProjects,
        },
        trend: {
          ...state.trend,
          draggingTrend: null,
          hubTrendDragOver: false,
          trendFlashToken: action.flash
            ? state.trend.trendFlashToken + 1
            : state.trend.trendFlashToken,
        },
        workspace: action.activateTrendsTab
          ? {
              ...state.workspace,
              activeModule: 'trends',
              activeHubTab: 'trends',
            }
          : state.workspace,
        correlationMeta: bumpCorrelation(state.correlationMeta, 'trend', action.type),
      };
    }

    case 'TREND_FLASH_BUMP':
      return {
        ...state,
        trend: {
          ...state.trend,
          draggingTrend: null,
          hubTrendDragOver: false,
          trendFlashToken: state.trend.trendFlashToken + 1,
        },
      };

    // Workspace Navigation & Overlays
    case 'WORKSPACE_SET_ACTIVE_MODULE':
    case 'WORKSPACE_SET_HUB_TAB': {
      const nextModule: ActiveWorkspaceModule =
        action.type === 'WORKSPACE_SET_ACTIVE_MODULE' ? action.module : action.tab;
      const changed = state.workspace.activeModule !== nextModule;
      const shouldSyncSeoDesk =
        (nextModule === 'seo' || nextModule === 'research') &&
        state.studio.selectedDeskId !== 'etsy_seo';
      const shouldClearPlatform =
        (nextModule === 'platforms' ||
          nextModule === 'planning' ||
          nextModule === 'research' ||
          nextModule === 'production' ||
          nextModule === 'colab' ||
          nextModule === 'post' ||
          nextModule === 'lab') &&
        state.studio.selectedPlatform !== null;

      return {
        ...state,
        studio:
          shouldSyncSeoDesk || shouldClearPlatform
            ? {
                ...state.studio,
                ...(shouldSyncSeoDesk ? { selectedDeskId: 'etsy_seo' as const } : {}),
                ...(shouldClearPlatform ? { selectedPlatform: null } : {}),
              }
            : state.studio,
        workspace: {
          ...state.workspace,
          activeModule: nextModule,
          activeHubTab: nextModule,
        },
        correlationMeta: changed
          ? bumpCorrelation(
              state.correlationMeta,
              resolveDockTabDomain(nextModule),
              action.type
            )
          : state.correlationMeta,
      };
    }

    case 'WORKSPACE_SET_SIDEBAR_COLLAPSED':
      return {
        ...state,
        workspace: { ...state.workspace, sidebarCollapsed: action.collapsed },
      };

    case 'WORKSPACE_TOGGLE_SIDEBAR_COLLAPSED':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          sidebarCollapsed: !state.workspace.sidebarCollapsed,
        },
      };

    case 'WORKSPACE_SET_RIGHT_INSPECTOR_MODE':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          rightInspectorMode: action.mode,
          subAgentPanelOpen:
            action.open !== undefined ? action.open : state.workspace.subAgentPanelOpen,
          directorSidebarOpen:
            action.mode === 'director' &&
            (action.open !== undefined ? action.open : state.workspace.subAgentPanelOpen),
        },
      };

    case 'WORKSPACE_TOGGLE_DESKS_INSPECTOR': {
      const isDesksOpen =
        state.workspace.subAgentPanelOpen &&
        state.workspace.rightInspectorMode === 'desks';
      return {
        ...state,
        workspace: {
          ...state.workspace,
          rightInspectorMode: 'desks',
          subAgentPanelOpen: !isDesksOpen,
          directorSidebarOpen: false,
        },
      };
    }

    case 'WORKSPACE_TOGGLE_DIRECTOR_INSPECTOR': {
      const isDirectorOpen =
        state.workspace.subAgentPanelOpen &&
        state.workspace.rightInspectorMode === 'director';
      return {
        ...state,
        workspace: {
          ...state.workspace,
          rightInspectorMode: 'director',
          subAgentPanelOpen: !isDirectorOpen,
          directorSidebarOpen: !isDirectorOpen,
        },
      };
    }

    case 'WORKSPACE_ACTIVATE_QUICK_SUBAGENT':
      return {
        ...state,
        studio: {
          ...state.studio,
          selectedPlatform: null,
          selectedDeskId: action.deskId,
        },
        workspace: {
          ...state.workspace,
          rightInspectorMode: 'desks',
          subAgentPanelOpen: true,
          directorSidebarOpen: false,
          activeModule: action.isCompactViewport
            ? 'desks'
            : state.workspace.activeModule,
          activeHubTab: action.isCompactViewport
            ? 'desks'
            : state.workspace.activeHubTab,
        },
      };

    case 'WORKSPACE_SET_DIRECTOR_SIDEBAR':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          directorSidebarOpen: action.open,
          ...(action.open
            ? { rightInspectorMode: 'director' as const, subAgentPanelOpen: true }
            : state.workspace.rightInspectorMode === 'director'
            ? { subAgentPanelOpen: false }
            : {}),
        },
      };

    case 'WORKSPACE_TOGGLE_DIRECTOR_SIDEBAR': {
      const currentlyDirectorOpen =
        state.workspace.subAgentPanelOpen &&
        state.workspace.rightInspectorMode === 'director';
      return {
        ...state,
        workspace: {
          ...state.workspace,
          rightInspectorMode: 'director',
          subAgentPanelOpen: !currentlyDirectorOpen,
          directorSidebarOpen: !currentlyDirectorOpen,
        },
      };
    }

    case 'WORKSPACE_SET_SUBAGENT_PANEL':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          subAgentPanelOpen: action.open,
          directorSidebarOpen:
            action.open && state.workspace.rightInspectorMode === 'director',
        },
      };

    case 'WORKSPACE_SET_PROJECTS_DRAWER':
      return {
        ...state,
        workspace: { ...state.workspace, projectsDrawerOpen: action.open },
      };

    case 'WORKSPACE_SET_TREND_DRAWER':
      return {
        ...state,
        trend: action.open
          ? state.trend
          : { ...state.trend, draggingTrend: null, hubTrendDragOver: false },
        workspace: { ...state.workspace, trendDrawerOpen: action.open },
      };

    case 'WORKSPACE_SET_DIRECTOR_DRAWER':
      return {
        ...state,
        workspace: { ...state.workspace, directorDrawerOpen: action.open },
      };

    case 'WORKSPACE_OPEN_ANALYTICS':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          analyticsDrawer: { open: true, tab: action.tab ?? 'scatter' },
        },
      };

    case 'WORKSPACE_CLOSE_ANALYTICS':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          analyticsDrawer: { ...state.workspace.analyticsDrawer, open: false },
        },
      };

    case 'WORKSPACE_SET_COMPARE_MODAL':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          analyticsDrawer: action.open
            ? { ...state.workspace.analyticsDrawer, open: false }
            : state.workspace.analyticsDrawer,
          compareRulesOpen: action.open,
        },
      };

    case 'WORKSPACE_OPEN_SANDBOX':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          analyticsDrawer: { ...state.workspace.analyticsDrawer, open: false },
          sandboxModal: { open: true, ruleId: action.ruleId ?? null },
        },
      };

    case 'WORKSPACE_CLOSE_SANDBOX':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          sandboxModal: { open: false, ruleId: null },
        },
      };

    case 'WORKSPACE_FOCUS_SKILL_DESK':
      return {
        ...state,
        studio: {
          ...state.studio,
          selectedPlatform: null,
          selectedDeskId: action.deskId,
        },
        workspace: {
          ...state.workspace,
          rightInspectorMode: 'desks',
          subAgentPanelOpen: true,
          directorSidebarOpen: false,
          analyticsDrawer: { ...state.workspace.analyticsDrawer, open: false },
        },
      };

    case 'WORKSPACE_JUMP_CORRELATION_TARGET': {
      switch (action.target) {
        case 'platforms':
          return {
            ...state,
            workspace: {
              ...state.workspace,
              activeModule: 'platforms',
              activeHubTab: 'platforms',
            },
            correlationMeta: bumpCorrelation(state.correlationMeta, 'studio', action.type),
          };
        case 'roas':
          return {
            ...state,
            workspace: {
              ...state.workspace,
              activeModule: 'roas',
              activeHubTab: 'roas',
            },
            correlationMeta: bumpCorrelation(state.correlationMeta, 'roas', action.type),
          };
        case 'trends':
          return {
            ...state,
            workspace: {
              ...state.workspace,
              activeModule: 'trends',
              activeHubTab: 'trends',
            },
            correlationMeta: bumpCorrelation(state.correlationMeta, 'trend', action.type),
          };
        case 'seo_desk':
          return {
            ...state,
            studio: {
              ...state.studio,
              selectedPlatform: null,
              selectedDeskId: 'etsy_seo',
            },
            workspace: {
              ...state.workspace,
              activeModule: 'seo',
              activeHubTab: 'seo',
              rightInspectorMode: 'desks',
              subAgentPanelOpen: true,
              directorSidebarOpen: false,
            },
            correlationMeta: bumpCorrelation(state.correlationMeta, 'seo', action.type),
          };
        case 'analytics_scatter':
          return {
            ...state,
            workspace: {
              ...state.workspace,
              analyticsDrawer: { open: true, tab: 'scatter' },
            },
          };
        case 'analytics_roas':
          return {
            ...state,
            workspace: {
              ...state.workspace,
              analyticsDrawer: { open: true, tab: 'roas_report' },
            },
          };
        case 'analytics_efficiency':
          return {
            ...state,
            workspace: {
              ...state.workspace,
              analyticsDrawer: { open: true, tab: 'efficiency_prune' },
            },
          };
      }
    }

    case 'WORKSPACE_SET_STATE_INSPECTOR':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          stateInspectorOpen: action.open,
        },
      };

    case 'WORKSPACE_TOGGLE_STATE_INSPECTOR':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          stateInspectorOpen: !state.workspace.stateInspectorOpen,
        },
      };
  }
}

// --- Pure Derived Selectors ---

export function selectActiveProject(state: StudioSystemState): StudioProject | null {
  const { projects, activeProjectId } = state.studio;
  return projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;
}

export function selectResolvedSceneId(state: StudioSystemState): string {
  const project = selectActiveProject(state);
  return resolveSceneForProject(project, state.studio.selectedSceneId);
}

export function selectActiveScene(state: StudioSystemState) {
  const project = selectActiveProject(state);
  if (!project) return null;
  const resolvedId = resolveSceneForProject(project, state.studio.selectedSceneId);
  return project.scenes.find((s) => s.id === resolvedId) ?? project.scenes[0] ?? null;
}

export interface SubAgentModuleHealth {
  trend: {
    status: 'busy' | 'ready' | 'idle';
    opportunityCount: number;
    attachedCount: number;
  };
  roas: {
    status: 'ready' | 'idle';
    blendedRoas: number | null;
    entryCount: number;
  };
  studio: {
    status: 'busy' | 'error' | 'ready';
    readyDesksCount: number;
    totalDesksCount: number;
    harnessScorePct: number;
  };
  seo: {
    status: 'busy' | 'error' | 'ready' | 'idle';
    tagCount: number;
    hasAlgorithmAlert: boolean;
  };
}

export function selectSubAgentModuleHealth(
  state: StudioSystemState,
  correlation: StudioSystemCorrelationSnapshot
): SubAgentModuleHealth {
  const project = selectActiveProject(state);
  const seoTagCount = project?.etsySeo?.tags.length ?? 0;

  return {
    trend: {
      status: state.trend.scanningTrends
        ? 'busy'
        : correlation.trendOpportunityCount > 0 || correlation.attachedTrendsCount > 0
        ? 'ready'
        : 'idle',
      opportunityCount: correlation.trendOpportunityCount,
      attachedCount: correlation.attachedTrendsCount,
    },
    roas: {
      status: correlation.blendedRoas !== null ? 'ready' : 'idle',
      blendedRoas: correlation.blendedRoas,
      entryCount: state.roas.entries.length,
    },
    studio: {
      status:
        state.studio.runningSubAgent ||
        state.studio.runningFullPipelineSceneId ||
        state.studio.sendingChat ||
        state.studio.pruningHarness
          ? 'busy'
          : state.studio.subAgentError || state.studio.failedSubAgent
          ? 'error'
          : 'ready',
      readyDesksCount: correlation.readyDesksCount,
      totalDesksCount: correlation.totalDesksCount,
      harnessScorePct: correlation.harnessScorePct,
    },
    seo: {
      status:
        state.seo.runningSeo || state.seo.loadingAlert
          ? 'busy'
          : state.seo.seoError || state.seo.alertError
          ? 'error'
          : seoTagCount > 0 || Boolean(state.seo.algorithmAlert)
          ? 'ready'
          : 'idle',
      tagCount: seoTagCount,
      hasAlgorithmAlert: Boolean(state.seo.algorithmAlert),
    },
  };
}

export interface StudioSystemDerivedSnapshot {
  activeProject: StudioProject | null;
  activeScene: StudioProject['scenes'][number] | null;
  resolvedSceneId: string;
  roasMetrics: EtsyProfitRoasResult;
  roasSummary: HistoricalPerformanceSummary;
  trendSignals: TrendRadarSignalInput[];
  correlation: StudioSystemCorrelationSnapshot;
  moduleHealth: SubAgentModuleHealth;
}

/**
 * Single centralized selector deriving all Trend, ROAS, SEO, and Studio
 * cross-module analytics directly from StudioSystemState.
 */
export function selectStudioSystemDerived(
  state: StudioSystemState
): StudioSystemDerivedSnapshot {
  const activeProject = selectActiveProject(state);
  const resolvedSceneId = selectResolvedSceneId(state);
  const activeScene = selectActiveScene(state);
  const roasMetrics = calculateEtsyProfitRoas(state.roas.inputs);
  const roasSummary = computeHistoricalPerformanceSeries(
    state.roas.entries,
    state.roas.inputs
  );
  const trendSignals = buildTrendSignalsFromRadarAndProject(
    state.trend.bulletin,
    activeProject?.trendTips ?? []
  );
  const correlation = computeStudioSystemCorrelation({
    project: activeProject,
    activeSceneId: resolvedSceneId,
    trendBulletin: state.trend.bulletin,
    roasSummary,
    harness: state.studio.skillHarness,
    algorithmAlert: state.seo.algorithmAlert,
  });
  const moduleHealth = selectSubAgentModuleHealth(state, correlation);

  return {
    activeProject,
    activeScene,
    resolvedSceneId,
    roasMetrics,
    roasSummary,
    trendSignals,
    correlation,
    moduleHealth,
  };
}
