import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from 'react';
import type { PlatformId } from '../utils/productionBible';
import type { StudioSubAgentId } from '../utils/studioSubAgents';
import type { WorkspaceDeskId } from '../utils/studioSubAgentDesks';
import type { HarnessEvaluation, SkillHarnessState } from '../utils/skillHarnessEngine';
import type { EtsyAlgorithmAlertPayload } from '../utils/etsyAlgorithmAlert';
import {
  DEFAULT_MONTHLY_AD_HISTORY,
  normalizeDailyAdEntries,
  type DailyAdPerformanceEntry,
  type EtsyProfitRoasInputs,
  type EtsyProfitRoasResult,
  type HistoricalPerformanceSummary,
  type TrendRadarSignalInput,
} from '../utils/etsyProfitRoas';
import {
  ProjectTrendTip,
  StudioProject,
  TrendBulletin,
  TrendItem,
  TrendPlatformScope,
  attachTrendTipToList,
  removeTrendTipFromList,
} from '../utils/studioEngine';
import {
  buildMergedTrendSeoTags,
  type StudioCorrelationFocusTarget,
  type StudioSystemCorrelationSnapshot,
} from '../utils/studioSystemCorrelation';
import { shouldAutoRefreshCachedAlert } from '../utils/geminiRetry';
import {
  createInitialStudioSystemState,
  selectStudioSystemDerived,
  studioSystemReducer,
  type ActiveWorkspaceModule,
  type HubWorkspaceTab,
  type RightInspectorMode,
  type StudioSystemState,
  type SubAgentModuleHealth,
  type UnifiedAnalyticsTab,
} from '../utils/studioSystemReducer';

const ROAS_HISTORY_STORAGE_KEY = 'parca_etsy_roas_daily_history_v1';
const ALERT_FRESH_MS = 24 * 60 * 60 * 1000;

function loadInitialRoasHistory(): DailyAdPerformanceEntry[] {
  if (typeof window === 'undefined') return DEFAULT_MONTHLY_AD_HISTORY;
  try {
    const raw = window.localStorage.getItem(ROAS_HISTORY_STORAGE_KEY);
    if (!raw) return DEFAULT_MONTHLY_AD_HISTORY;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_MONTHLY_AD_HISTORY;
    const normalized = normalizeDailyAdEntries(parsed);
    return normalized.length > 0 ? normalized : DEFAULT_MONTHLY_AD_HISTORY;
  } catch {
    return DEFAULT_MONTHLY_AD_HISTORY;
  }
}

export interface StudioSystemOrchestrator {
  state: StudioSystemState;
  activeProject: StudioProject | null;
  activeScene: StudioProject['scenes'][number] | null;
  resolvedSceneId: string;
  roasMetrics: EtsyProfitRoasResult;
  roasSummary: HistoricalPerformanceSummary;
  trendSignals: TrendRadarSignalInput[];
  correlation: StudioSystemCorrelationSnapshot;
  moduleHealth: SubAgentModuleHealth;
  actions: {
    studio: {
      selectProject: (projectId: string) => void;
      createProject: (seed?: {
        title?: string;
        concept?: string;
        hook?: string;
        targetEngine?: StudioProject['targetEngine'];
        sourceTrendTitle?: string;
        trendTips?: ProjectTrendTip[];
      }) => Promise<void>;
      deleteProject: (projectId: string) => Promise<void>;
      patchActiveProject: (patch: Partial<StudioProject>) => void;
      uploadProductPhoto: (dataUrl: string, filename: string) => Promise<void>;
      removeProductPhoto: () => Promise<void>;
      setPhotoDragActive: (active: boolean) => void;
      setLocalUploadError: (error: string | null) => void;
      selectPlatform: (platformId: PlatformId | null) => void;
      generatePlatformBlueprint: (
        platformId: PlatformId,
        customBrief?: string
      ) => Promise<void>;
      sendChat: (message: string) => Promise<void>;
      consumeDraftOverride: () => void;
      openDirectorWithDraft: (prefill?: string) => void;
      toggleTopBarDirector: () => void;
      selectDesk: (deskId: WorkspaceDeskId) => void;
      selectScene: (sceneId: string) => void;
      runSingleSubAgent: (
        sceneId: string,
        agentId: StudioSubAgentId,
        options?: { themeBrief?: string; directorNote?: string }
      ) => Promise<boolean>;
      runFullSubAgentPipeline: (sceneId: string, themeBrief: string) => Promise<void>;
      pruneSkillHarness: (ruleIds?: string[]) => Promise<void>;
      submitSkillFeedback: (params: {
        skillId: StudioSubAgentId;
        rating?: 'up' | 'down';
        customRule?: string;
      }) => Promise<void>;
      restoreSkillRule: (ruleId: string) => Promise<void>;
      commitSandboxRule: (params: {
        ruleId: string;
        text: string;
        weight: number;
        sandboxScore?: number;
      }) => Promise<boolean>;
      createSandboxRule: (params: {
        skillId: StudioSubAgentId;
        text: string;
        weight: number;
        templateTitle?: string;
        sandboxScore?: number;
      }) => Promise<boolean>;
    };
    seo: {
      runEtsySeo: (focusNote?: string) => Promise<void>;
      refreshAlgorithmAlert: (forceRefresh?: boolean) => Promise<void>;
      setBannerExpanded: (expanded: boolean) => void;
      setFeedback: (
        feedback: { kind: 'title' | 'tags' | 'trend_sync'; message: string } | null
      ) => void;
      syncTrendKeywordsToSeo: (keywords?: string[]) => string[];
    };
    roas: {
      setInputs: (inputs: EtsyProfitRoasInputs) => void;
      applyPreset: (presetId: string, inputs: EtsyProfitRoasInputs) => void;
      setEntries: (entries: DailyAdPerformanceEntry[]) => void;
      setEntryModalOpen: (open: boolean) => void;
      saveAdData: (
        entries: DailyAdPerformanceEntry[],
        syncTotalsToCalculator: boolean
      ) => void;
      reset: () => void;
    };
    trend: {
      setScope: (scope: TrendPlatformScope) => void;
      setNicheFocus: (nicheFocus: string) => void;
      runTrendScan: (
        platformScope?: TrendPlatformScope,
        nicheFocus?: string
      ) => Promise<void>;
      clearScanError: () => void;
      attachTrendTip: (
        trend: TrendItem,
        options?: { activateTrendsTab?: boolean }
      ) => Promise<void>;
      removeTrendTip: (tipId: string) => Promise<void>;
      launchProjectFromTrend: (trend: TrendItem) => Promise<void>;
      setDraggingTrend: (trend: TrendItem | null) => void;
      setHubTrendDragOver: (active: boolean) => void;
    };
    workspace: {
      setActiveModule: (module: ActiveWorkspaceModule) => void;
      setActiveHubTab: (tab: HubWorkspaceTab) => void;
      setSidebarCollapsed: (collapsed: boolean) => void;
      toggleSidebarCollapsed: () => void;
      setRightInspectorMode: (mode: RightInspectorMode, open?: boolean) => void;
      toggleDesksInspector: () => void;
      toggleDirectorInspector: () => void;
      activateQuickSubAgent: (deskId: WorkspaceDeskId) => void;
      setDirectorSidebarOpen: (open: boolean) => void;
      setSubAgentPanelOpen: (open: boolean) => void;
      setProjectsDrawerOpen: (open: boolean) => void;
      setTrendDrawerOpen: (open: boolean) => void;
      setDirectorDrawerOpen: (open: boolean) => void;
      openAnalyticsDrawer: (tab?: UnifiedAnalyticsTab) => void;
      closeAnalyticsDrawer: () => void;
      setCompareRulesOpen: (open: boolean) => void;
      openSandboxModal: (ruleId?: string) => void;
      closeSandboxModal: () => void;
      focusSkillDesk: (deskId: WorkspaceDeskId) => void;
      jumpToCorrelationTarget: (target: StudioCorrelationFocusTarget) => void;
      setStateInspectorOpen: (open: boolean) => void;
      toggleStateInspector: () => void;
    };
  };
}

/**
 * Centralized StudioSystemState hook orchestrating all 4 sub-agent domains
 * (Trend, ROAS, Studio, SEO) and workspace overlays from a single source of truth.
 */
export function useStudioSystemState(): StudioSystemOrchestrator {
  const [state, dispatch] = useReducer(
    studioSystemReducer,
    undefined,
    () =>
      createInitialStudioSystemState({
        initialRoasEntries: loadInitialRoasHistory(),
      })
  );

  const patchTimerRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<{
    id: string;
    patch: Partial<StudioProject>;
  } | null>(null);
  const fetchedAlertProjectRef = useRef<string | null>(null);

  // Single centralized derived selector (strictly synchronized across Trend, ROAS, SEO, Studio)
  const {
    activeProject,
    resolvedSceneId,
    activeScene,
    roasMetrics,
    roasSummary,
    trendSignals,
    correlation,
    moduleHealth,
  } = useMemo(() => selectStudioSystemDerived(state), [state]);

  // Initial parallel bootstrap: Projects + Latest Trend Bulletin + Skill Harness
  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        const [projRes, trendRes, harnessRes] = await Promise.all([
          fetch('/api/projects'),
          fetch('/api/trends/latest'),
          fetch('/api/skill-harness'),
        ]);

        let projects: StudioProject[] | undefined;
        let bulletin: TrendBulletin | null | undefined;
        let harness: SkillHarnessState | null | undefined;

        if (projRes.ok) {
          const data = (await projRes.json()) as { projects: StudioProject[] };
          if (Array.isArray(data.projects)) projects = data.projects;
        }
        if (trendRes.ok) {
          const tData = (await trendRes.json()) as { bulletin: TrendBulletin | null };
          if (tData.bulletin) bulletin = tData.bulletin;
        }
        if (harnessRes.ok) {
          const hData = (await harnessRes.json()) as { harness: SkillHarnessState | null };
          if (hData.harness) harness = hData.harness;
        }

        if (!cancelled) {
          dispatch({ type: 'BOOT_HYDRATE', projects, bulletin, harness });
        }
      } finally {
        if (!cancelled) {
          dispatch({ type: 'BOOT_COMPLETE' });
        }
      }
    }
    void boot();
    return () => {
      cancelled = true;
      if (patchTimerRef.current) window.clearTimeout(patchTimerRef.current);
    };
  }, []);

  // --- Shared Project Persistence ---
  const flushPendingPatch = useCallback(async () => {
    const pending = pendingPatchRef.current;
    if (!pending) return;
    pendingPatchRef.current = null;
    dispatch({ type: 'STUDIO_SET_SAVING_INLINE', saving: true });
    try {
      const res = await fetch(`/api/projects/${pending.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pending.patch),
      });
      if (res.ok) {
        const data = (await res.json()) as { project: StudioProject };
        dispatch({ type: 'STUDIO_UPSERT_PROJECT', project: data.project });
      }
    } finally {
      dispatch({ type: 'STUDIO_SET_SAVING_INLINE', saving: false });
    }
  }, []);

  const patchActiveProject = useCallback(
    (patch: Partial<StudioProject>) => {
      if (!activeProject) return;
      const targetId = activeProject.id;

      dispatch({
        type: 'STUDIO_OPTIMISTIC_PATCH_PROJECT',
        projectId: targetId,
        patch,
      });

      pendingPatchRef.current = {
        id: targetId,
        patch: {
          ...(pendingPatchRef.current?.id === targetId
            ? pendingPatchRef.current.patch
            : {}),
          ...patch,
        },
      };

      if (patchTimerRef.current) window.clearTimeout(patchTimerRef.current);
      patchTimerRef.current = window.setTimeout(() => {
        void flushPendingPatch();
      }, 450);
    },
    [activeProject, flushPendingPatch]
  );

  // --- SEO Domain: Centralized 2026 Etsy Algorithm Alert & Etsy SEO ---
  const refreshAlgorithmAlert = useCallback(
    async (forceRefresh = false) => {
      if (!activeProject) return;
      dispatch({ type: 'SEO_ALERT_LOADING', loading: true });

      let hydratedFromCache = false;
      try {
        if (!forceRefresh) {
          const cacheRes = await fetch(
            `/api/etsy-algorithm/alert?projectId=${encodeURIComponent(activeProject.id)}`
          );
          if (cacheRes.ok) {
            const cacheData = (await cacheRes.json()) as {
              alert: EtsyAlgorithmAlertPayload | null;
            };
            if (cacheData.alert) {
              dispatch({ type: 'SEO_ALERT_HYDRATED', alert: cacheData.alert });
              hydratedFromCache = true;
              if (
                !shouldAutoRefreshCachedAlert(
                  cacheData.alert.fetchedAt,
                  Date.now(),
                  ALERT_FRESH_MS
                )
              ) {
                dispatch({ type: 'SEO_ALERT_LOADING', loading: false });
                return;
              }
            }
          }
        }

        const currentTags = (activeProject.etsySeo?.tags ?? []).map((t) => t.tag);
        const res = await fetch('/api/etsy-algorithm/alert', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: activeProject.id,
            title: activeProject.title,
            concept: activeProject.concept,
            hook: activeProject.hook,
            visualAnchor: activeProject.visualAnchor,
            currentTags,
            backgroundRefresh: !forceRefresh,
          }),
        });
        const rawText = await res.text();
        let data: {
          alert?: EtsyAlgorithmAlertPayload;
          error?: string;
          liveRefreshBusy?: boolean;
          warning?: string;
        } = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          // Non-JSON proxy response
        }

        if (!res.ok || !data.alert) {
          if (hydratedFromCache) {
            dispatch({
              type: 'SEO_ALERT_FAILED',
              notice:
                data.error ||
                'Canlı yenileme şu an yoğun. Son kaydedilen gerçek tarama gösteriliyor.',
            });
          } else {
            dispatch({
              type: 'SEO_ALERT_FAILED',
              error:
                data.error ||
                '2026 Etsy algoritma sinyalleri şu an çekilemedi. Lütfen tekrar deneyin.',
            });
          }
          return;
        }

        dispatch({
          type: 'SEO_ALERT_HYDRATED',
          alert: data.alert,
          notice: data.liveRefreshBusy && data.warning ? data.warning : null,
        });
      } catch {
        if (hydratedFromCache) {
          dispatch({
            type: 'SEO_ALERT_FAILED',
            notice:
              'Canlı yenilemeye ulaşılamadı. Son kaydedilen gerçek tarama gösteriliyor.',
          });
        } else {
          dispatch({
            type: 'SEO_ALERT_FAILED',
            error: 'Canlı algoritma servisine ulaşılamadı. Bağlantınızı kontrol edin.',
          });
        }
      } finally {
        dispatch({ type: 'SEO_ALERT_LOADING', loading: false });
      }
    },
    [activeProject]
  );

  // 2026 Etsy algorithm alert banner was permanently retired; no background auto-fetch.

  const runEtsySeo = useCallback(
    async (focusNote?: string) => {
      if (!activeProject || state.seo.runningSeo) return;
      await flushPendingPatch();
      dispatch({ type: 'SEO_SET_RUNNING', running: true, error: null });
      try {
        const res = await fetch(`/api/projects/${activeProject.id}/etsy-seo`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ focusNote: focusNote ?? '' }),
        });
        const data = (await res.json()) as { project?: StudioProject; error?: string };
        if (!res.ok || !data.project) {
          dispatch({
            type: 'SEO_SET_ERROR',
            error: data.error || 'Etsy SEO analizi tamamlanamadı.',
          });
          return;
        }
        dispatch({
          type: 'STUDIO_UPSERT_PROJECT',
          project: data.project,
          sourceDomain: 'seo',
        });
      } catch {
        dispatch({
          type: 'SEO_SET_ERROR',
          error: 'SEO analizi sırasında bağlantı hatası oluştu.',
        });
      } finally {
        dispatch({ type: 'SEO_SET_RUNNING', running: false });
      }
    },
    [activeProject, state.seo.runningSeo, flushPendingPatch]
  );

  // --- Studio Domain Actions ---
  const createProject = useCallback(
    async (seed?: {
      title?: string;
      concept?: string;
      hook?: string;
      targetEngine?: StudioProject['targetEngine'];
      sourceTrendTitle?: string;
      trendTips?: ProjectTrendTip[];
    }) => {
      dispatch({ type: 'STUDIO_SET_CREATING_PROJECT', creating: true });
      try {
        const res = await fetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(seed ?? {}),
        });
        if (res.ok) {
          const data = (await res.json()) as { project: StudioProject };
          dispatch({ type: 'STUDIO_PROJECT_CREATED', project: data.project });
        }
      } finally {
        dispatch({ type: 'STUDIO_SET_CREATING_PROJECT', creating: false });
      }
    },
    []
  );

  const deleteProject = useCallback(async (projectId: string) => {
    const res = await fetch(`/api/projects/${projectId}`, { method: 'DELETE' });
    if (res.ok) {
      dispatch({ type: 'STUDIO_PROJECT_DELETED', projectId });
    }
  }, []);

  const uploadProductPhoto = useCallback(
    async (dataUrl: string, filename: string) => {
      if (!activeProject) return;
      dispatch({ type: 'STUDIO_SET_UPLOADING_PHOTO', uploading: true, error: null });
      try {
        const res = await fetch(`/api/projects/${activeProject.id}/product-image`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl, filename }),
        });
        const data = (await res.json()) as { project?: StudioProject; error?: string };
        if (!res.ok || !data.project) {
          dispatch({
            type: 'STUDIO_SET_PHOTO_ERROR',
            error: data.error || 'Fotoğraf yüklenemedi.',
          });
          return;
        }
        dispatch({ type: 'STUDIO_UPSERT_PROJECT', project: data.project });
      } catch {
        dispatch({
          type: 'STUDIO_SET_PHOTO_ERROR',
          error: 'Fotoğraf yüklenirken ağ hatası oluştu.',
        });
      } finally {
        dispatch({ type: 'STUDIO_SET_UPLOADING_PHOTO', uploading: false });
      }
    },
    [activeProject]
  );

  const removeProductPhoto = useCallback(async () => {
    if (!activeProject) return;
    dispatch({ type: 'STUDIO_SET_UPLOADING_PHOTO', uploading: true, error: null });
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/product-image`, {
        method: 'DELETE',
      });
      if (res.ok) {
        const data = (await res.json()) as { project: StudioProject };
        dispatch({ type: 'STUDIO_UPSERT_PROJECT', project: data.project });
      }
    } finally {
      dispatch({ type: 'STUDIO_SET_UPLOADING_PHOTO', uploading: false });
    }
  }, [activeProject]);

  const generatePlatformBlueprint = useCallback(
    async (platformId: PlatformId, customBrief?: string) => {
      if (!activeProject || state.studio.generatingPlatformId) return;
      await flushPendingPatch();
      dispatch({
        type: 'STUDIO_SET_GENERATING_PLATFORM',
        platformId,
        error: null,
      });
      try {
        const res = await fetch(
          `/api/projects/${activeProject.id}/platforms/${platformId}/generate`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ customBrief: customBrief ?? '' }),
          }
        );
        const data = (await res.json()) as { project?: StudioProject; error?: string };
        if (!res.ok || !data.project) {
          dispatch({
            type: 'STUDIO_SET_BLUEPRINT_ERROR',
            error: data.error || 'Platform prodüksiyon incili üretilemedi.',
          });
          return;
        }
        dispatch({ type: 'STUDIO_UPSERT_PROJECT', project: data.project });
      } catch {
        dispatch({
          type: 'STUDIO_SET_BLUEPRINT_ERROR',
          error: 'Sunucuya bağlanılamadı. Lütfen tekrar deneyin.',
        });
      } finally {
        dispatch({ type: 'STUDIO_SET_GENERATING_PLATFORM', platformId: null });
      }
    },
    [activeProject, state.studio.generatingPlatformId, flushPendingPatch]
  );

  const sendChat = useCallback(
    async (message: string) => {
      if (!activeProject || state.studio.sendingChat) return;
      await flushPendingPatch();
      dispatch({ type: 'STUDIO_SET_SENDING_CHAT', sending: true, error: null });
      try {
        const res = await fetch(`/api/projects/${activeProject.id}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message }),
        });
        const data = (await res.json()) as {
          project?: StudioProject;
          error?: string;
        };
        if (!res.ok || !data.project) {
          dispatch({
            type: 'STUDIO_SET_CHAT_ERROR',
            error: data.error || 'Yönetmen botundan yanıt alınamadı.',
          });
          return;
        }
        dispatch({ type: 'STUDIO_UPSERT_PROJECT', project: data.project });
      } catch {
        dispatch({
          type: 'STUDIO_SET_CHAT_ERROR',
          error: 'Sunucuya bağlanılamadı. Lütfen tekrar deneyin.',
        });
      } finally {
        dispatch({ type: 'STUDIO_SET_SENDING_CHAT', sending: false });
      }
    },
    [activeProject, state.studio.sendingChat, flushPendingPatch]
  );

  const runSingleSubAgent = useCallback(
    async (
      sceneId: string,
      agentId: StudioSubAgentId,
      options?: { themeBrief?: string; directorNote?: string }
    ): Promise<boolean> => {
      if (!activeProject) return false;
      await flushPendingPatch();
      dispatch({
        type: 'STUDIO_SET_RUNNING_SUBAGENT',
        running: { sceneId, agentId },
        clearError: true,
      });
      try {
        const res = await fetch(
          `/api/projects/${activeProject.id}/scenes/${encodeURIComponent(sceneId)}/subagents/${agentId}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              themeBrief: options?.themeBrief ?? '',
              directorNote: options?.directorNote ?? '',
            }),
          }
        );
        const data = (await res.json()) as {
          project?: StudioProject;
          harness?: SkillHarnessState;
          evaluation?: HarnessEvaluation;
          error?: string;
        };
        if (!res.ok || !data.project) {
          const message = data.error || 'Uzman skill çalıştırılamadı.';
          dispatch({
            type: 'STUDIO_SET_SUBAGENT_ERROR',
            error: message,
            failedTarget: { sceneId, agentId, message },
          });
          return false;
        }
        dispatch({ type: 'STUDIO_UPSERT_PROJECT', project: data.project });
        if (data.harness) {
          dispatch({
            type: 'STUDIO_SYNC_HARNESS',
            harness: data.harness,
            evaluation: data.evaluation,
          });
        } else {
          dispatch({
            type: 'STUDIO_SET_SUBAGENT_ERROR',
            error: null,
            failedTarget: null,
          });
        }
        return true;
      } catch {
        const message = 'Stüdyo motoruna bağlanılamadı. Lütfen tekrar deneyin.';
        dispatch({
          type: 'STUDIO_SET_SUBAGENT_ERROR',
          error: message,
          failedTarget: { sceneId, agentId, message },
        });
        return false;
      } finally {
        dispatch({ type: 'STUDIO_SET_RUNNING_SUBAGENT', running: null });
      }
    },
    [activeProject, flushPendingPatch]
  );

  const runFullSubAgentPipeline = useCallback(
    async (sceneId: string, themeBrief: string) => {
      if (!activeProject || state.studio.runningFullPipelineSceneId) return;
      await flushPendingPatch();
      dispatch({
        type: 'STUDIO_SET_RUNNING_PIPELINE',
        sceneId,
        clearMessages: true,
      });
      try {
        const res = await fetch(
          `/api/projects/${activeProject.id}/scenes/${encodeURIComponent(sceneId)}/skills/run-bundle`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ themeBrief }),
          }
        );
        const data = (await res.json()) as {
          project?: StudioProject;
          harness?: SkillHarnessState;
          evaluation?: HarnessEvaluation;
          autoPrunedCount?: number;
          learnedAdded?: boolean;
          error?: string;
        };
        if (!res.ok || !data.project) {
          dispatch({
            type: 'STUDIO_SET_SUBAGENT_ERROR',
            error: data.error || 'Tek motor sahne paketi üretilemedi.',
          });
          return;
        }
        dispatch({ type: 'STUDIO_UPSERT_PROJECT', project: data.project });
        const pruneMessage =
          data.autoPrunedCount && data.autoPrunedCount > 0
            ? `Otomatik Prune: ${data.autoPrunedCount} tekrarlayan/zayıf kural budandı.`
            : data.learnedAdded
            ? 'Harness yeni bir yüksek skorlu stüdyo kuralı öğrendi.'
            : undefined;
        if (data.harness) {
          dispatch({
            type: 'STUDIO_SYNC_HARNESS',
            harness: data.harness,
            evaluation: data.evaluation,
            pruneMessage,
          });
        } else if (pruneMessage) {
          dispatch({ type: 'STUDIO_SET_PRUNE_MESSAGE', message: pruneMessage });
        }
      } catch {
        dispatch({
          type: 'STUDIO_SET_SUBAGENT_ERROR',
          error: 'Tek Stüdyo Motoru sunucusuna bağlanılamadı.',
        });
      } finally {
        dispatch({ type: 'STUDIO_SET_RUNNING_PIPELINE', sceneId: null });
      }
    },
    [activeProject, state.studio.runningFullPipelineSceneId, flushPendingPatch]
  );

  const pruneSkillHarness = useCallback(async (ruleIds?: string[]) => {
    dispatch({
      type: 'STUDIO_SET_PRUNING_HARNESS',
      pruning: true,
      clearMessage: true,
    });
    try {
      const payload =
        Array.isArray(ruleIds) && ruleIds.length > 0 ? { ruleIds } : {};
      const res = await fetch('/api/skill-harness/prune', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        harness?: SkillHarnessState;
        prunedCount?: number;
        savedChars?: number;
      };
      if (res.ok && data.harness) {
        dispatch({
          type: 'STUDIO_SYNC_HARNESS',
          harness: data.harness,
          pruneMessage:
            data.prunedCount && data.prunedCount > 0
              ? `${data.prunedCount} zayıf/az kullanılan kural budandı · ${data.savedChars ?? 0} krk bağlam tasarrufu.`
              : 'Tüm aktif skill kuralları zaten yalın ve yüksek skorlu.',
        });
      }
    } finally {
      dispatch({ type: 'STUDIO_SET_PRUNING_HARNESS', pruning: false });
    }
  }, []);

  const submitSkillFeedback = useCallback(
    async (params: {
      skillId: StudioSubAgentId;
      rating?: 'up' | 'down';
      customRule?: string;
    }) => {
      dispatch({ type: 'STUDIO_SET_SUBMITTING_FEEDBACK', submitting: true });
      try {
        const res = await fetch('/api/skill-harness/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as { harness?: SkillHarnessState };
        if (res.ok && data.harness) {
          const message = params.customRule
            ? 'Yeni özel stüdyo kuralı skill hafızasına eklendi.'
            : params.rating === 'down'
            ? 'Kural ağırlığı düşürüldü — Prune ile gereksiz kuralları budayabilirsiniz.'
            : params.rating === 'up'
            ? 'Aktif skill kuralları güçlendirildi.'
            : undefined;
          dispatch({
            type: 'STUDIO_SYNC_HARNESS',
            harness: data.harness,
            pruneMessage: message,
          });
        }
      } finally {
        dispatch({ type: 'STUDIO_SET_SUBMITTING_FEEDBACK', submitting: false });
      }
    },
    []
  );

  const restoreSkillRule = useCallback(async (ruleId: string) => {
    const res = await fetch(
      `/api/skill-harness/rules/${encodeURIComponent(ruleId)}/restore`,
      { method: 'POST' }
    );
    const data = (await res.json()) as { harness?: SkillHarnessState };
    if (res.ok && data.harness) {
      dispatch({
        type: 'STUDIO_SYNC_HARNESS',
        harness: data.harness,
        pruneMessage: 'Budanan kural tekrar aktif edildi.',
      });
    }
  }, []);

  const commitSandboxRule = useCallback(
    async (params: {
      ruleId: string;
      text: string;
      weight: number;
      sandboxScore?: number;
    }): Promise<boolean> => {
      try {
        const res = await fetch(
          `/api/skill-harness/rules/${encodeURIComponent(params.ruleId)}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: params.text,
              weight: params.weight,
              sandboxScore: params.sandboxScore,
            }),
          }
        );
        const data = (await res.json()) as { harness?: SkillHarnessState };
        if (res.ok && data.harness) {
          dispatch({
            type: 'STUDIO_SYNC_HARNESS',
            harness: data.harness,
            pruneMessage:
              'Sandbox kural güncellemesi prodüksiyon Harness’a kaydedildi.',
          });
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
    []
  );

  const createSandboxRule = useCallback(
    async (params: {
      skillId: StudioSubAgentId;
      text: string;
      weight: number;
      templateTitle?: string;
      sandboxScore?: number;
    }): Promise<boolean> => {
      try {
        const res = await fetch('/api/skill-harness/rules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as { harness?: SkillHarnessState };
        if (res.ok && data.harness) {
          dispatch({
            type: 'STUDIO_SYNC_HARNESS',
            harness: data.harness,
            pruneMessage: params.templateTitle
              ? `Şablon Kütüphanesi (“${params.templateTitle}”) ile yeni kural eklendi.`
              : 'Yeni Sandbox kuralı prodüksiyon Harness’a eklendi.',
          });
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
    []
  );

  // --- ROAS Domain Actions ---
  const persistRoasEntries = useCallback((entries: DailyAdPerformanceEntry[]) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        ROAS_HISTORY_STORAGE_KEY,
        JSON.stringify(entries)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const setRoasInputs = useCallback((inputs: EtsyProfitRoasInputs) => {
    dispatch({ type: 'ROAS_SET_INPUTS', inputs });
  }, []);

  const applyRoasPreset = useCallback(
    (presetId: string, inputs: EtsyProfitRoasInputs) => {
      dispatch({ type: 'ROAS_APPLY_PRESET', presetId, inputs });
    },
    []
  );

  const setRoasEntries = useCallback(
    (entries: DailyAdPerformanceEntry[]) => {
      const normalized = normalizeDailyAdEntries(entries);
      dispatch({ type: 'ROAS_SET_ENTRIES', entries: normalized });
      persistRoasEntries(normalized);
    },
    [persistRoasEntries]
  );

  const saveRoasAdData = useCallback(
    (entries: DailyAdPerformanceEntry[], syncTotalsToCalculator: boolean) => {
      const normalized = normalizeDailyAdEntries(entries);
      dispatch({
        type: 'ROAS_SAVE_AD_DATA',
        entries: normalized,
        syncTotalsToCalculator,
      });
      persistRoasEntries(normalized);
    },
    [persistRoasEntries]
  );

  const resetRoas = useCallback(() => {
    dispatch({ type: 'ROAS_RESET' });
    persistRoasEntries(DEFAULT_MONTHLY_AD_HISTORY);
  }, [persistRoasEntries]);

  // --- Cross-Module Trend -> SEO Sync Action ---
  const syncTrendKeywordsToSeo = useCallback(
    (customKeywords?: string[]): string[] => {
      if (!activeProject) return [];
      const targets =
        customKeywords && customKeywords.length > 0
          ? customKeywords
          : correlation.missingTrendSeoKeywords;
      if (targets.length === 0) return [];
      const { nextSeo, addedTags } = buildMergedTrendSeoTags(
        activeProject.etsySeo,
        targets
      );
      if (addedTags.length === 0) return [];
      patchActiveProject({ etsySeo: nextSeo });
      dispatch({
        type: 'SEO_SET_FEEDBACK',
        feedback: {
          kind: 'trend_sync',
          message: `${addedTags.length} Trend kelimesi Etsy SEO etiketlerine eşitlendi (${nextSeo.tags.length}/13).`,
        },
      });
      return addedTags;
    },
    [activeProject, correlation.missingTrendSeoKeywords, patchActiveProject]
  );

  // --- Trend Radar Domain Actions ---
  const runTrendScan = useCallback(
    async (
      platformScope: TrendPlatformScope = state.trend.scope,
      nicheFocus: string = state.trend.nicheFocus
    ) => {
      dispatch({ type: 'TREND_SET_SCANNING', scanning: true, error: null });
      try {
        const res = await fetch('/api/trends/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ platformScope, nicheFocus }),
        });
        const rawText = await res.text();
        let data: { bulletin?: TrendBulletin; error?: string } = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          // Non-JSON proxy response
        }
        if (!res.ok || !data.bulletin) {
          dispatch({
            type: 'TREND_SET_ERROR',
            error:
              data.error ||
              (res.status === 504 || res.status === 502
                ? 'Trend taraması zaman aşımına uğradı. Lütfen tekrar deneyin.'
                : 'Trend taraması tamamlanamadı. Lütfen tekrar deneyin.'),
          });
          return;
        }
        dispatch({ type: 'TREND_SET_BULLETIN', bulletin: data.bulletin });
      } catch {
        dispatch({
          type: 'TREND_SET_ERROR',
          error:
            'Trend servisine ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.',
        });
      } finally {
        dispatch({ type: 'TREND_SET_SCANNING', scanning: false });
      }
    },
    [state.trend.scope, state.trend.nicheFocus]
  );

  const attachTrendTip = useCallback(
    async (trend: TrendItem, options?: { activateTrendsTab?: boolean }) => {
      if (!activeProject) return;
      const targetId = activeProject.id;
      const { next, added } = attachTrendTipToList(activeProject.trendTips, trend);
      if (!added) {
        dispatch({ type: 'TREND_FLASH_BUMP' });
        if (options?.activateTrendsTab) {
          dispatch({ type: 'WORKSPACE_SET_ACTIVE_MODULE', module: 'trends' });
        }
        return;
      }

      dispatch({
        type: 'TREND_TIPS_UPDATED',
        projectId: targetId,
        trendTips: next,
        flash: true,
        activateTrendsTab: options?.activateTrendsTab,
      });
      dispatch({ type: 'STUDIO_SET_SAVING_INLINE', saving: true });
      try {
        const res = await fetch(`/api/projects/${targetId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trendTips: next }),
        });
        if (res.ok) {
          const data = (await res.json()) as { project: StudioProject };
          dispatch({
            type: 'STUDIO_UPSERT_PROJECT',
            project: data.project,
            sourceDomain: 'trend',
          });
        }
      } finally {
        dispatch({ type: 'STUDIO_SET_SAVING_INLINE', saving: false });
      }
    },
    [activeProject]
  );

  const removeTrendTip = useCallback(
    async (tipId: string) => {
      if (!activeProject) return;
      const targetId = activeProject.id;
      const next = removeTrendTipFromList(activeProject.trendTips, tipId);
      dispatch({
        type: 'TREND_TIPS_UPDATED',
        projectId: targetId,
        trendTips: next,
      });
      dispatch({ type: 'STUDIO_SET_SAVING_INLINE', saving: true });
      try {
        const res = await fetch(`/api/projects/${targetId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trendTips: next }),
        });
        if (res.ok) {
          const data = (await res.json()) as { project: StudioProject };
          dispatch({
            type: 'STUDIO_UPSERT_PROJECT',
            project: data.project,
            sourceDomain: 'trend',
          });
        }
      } finally {
        dispatch({ type: 'STUDIO_SET_SAVING_INLINE', saving: false });
      }
    },
    [activeProject]
  );

  const launchProjectFromTrend = useCallback(
    async (trend: TrendItem) => {
      const { next: initialTips } = attachTrendTipToList([], trend);
      await createProject({
        title: trend.title,
        concept: `${trend.summary} İçerik açısı: ${trend.contentAngle}`,
        hook: trend.suggestedHook,
        targetEngine: trend.suggestedEngine,
        sourceTrendTitle: trend.title,
        trendTips: initialTips,
      });
    },
    [createProject]
  );

  // --- Workspace & Director Drawer Routing ---
  const openDirectorWithDraft = useCallback((prefill?: string) => {
    if (prefill) {
      dispatch({ type: 'STUDIO_SET_DRAFT_OVERRIDE', draft: prefill });
    }
    dispatch({ type: 'WORKSPACE_SET_DIRECTOR_DRAWER', open: true });
  }, []);

  const toggleTopBarDirector = useCallback(() => {
    dispatch({
      type: 'WORKSPACE_SET_DIRECTOR_DRAWER',
      open: !state.workspace.directorDrawerOpen,
    });
  }, [state.workspace.directorDrawerOpen]);

  const actions = useMemo<StudioSystemOrchestrator['actions']>(
    () => ({
      studio: {
        selectProject: (projectId) =>
          dispatch({ type: 'STUDIO_SELECT_PROJECT', projectId }),
        createProject,
        deleteProject,
        patchActiveProject,
        uploadProductPhoto,
        removeProductPhoto,
        setPhotoDragActive: (active) =>
          dispatch({ type: 'STUDIO_SET_PHOTO_DRAG_ACTIVE', active }),
        setLocalUploadError: (error) =>
          dispatch({ type: 'STUDIO_SET_LOCAL_UPLOAD_ERROR', error }),
        selectPlatform: (platformId) =>
          dispatch({ type: 'STUDIO_SELECT_PLATFORM', platformId }),
        generatePlatformBlueprint,
        sendChat,
        consumeDraftOverride: () =>
          dispatch({ type: 'STUDIO_SET_DRAFT_OVERRIDE', draft: null }),
        openDirectorWithDraft,
        toggleTopBarDirector,
        selectDesk: (deskId) =>
          dispatch({ type: 'STUDIO_SELECT_DESK', deskId }),
        selectScene: (sceneId) =>
          dispatch({ type: 'STUDIO_SELECT_SCENE', sceneId }),
        runSingleSubAgent,
        runFullSubAgentPipeline,
        pruneSkillHarness,
        submitSkillFeedback,
        restoreSkillRule,
        commitSandboxRule,
        createSandboxRule,
      },
      seo: {
        runEtsySeo,
        refreshAlgorithmAlert,
        setBannerExpanded: (expanded) =>
          dispatch({ type: 'SEO_SET_BANNER_EXPANDED', expanded }),
        setFeedback: (feedback) =>
          dispatch({ type: 'SEO_SET_FEEDBACK', feedback }),
        syncTrendKeywordsToSeo,
      },
      roas: {
        setInputs: setRoasInputs,
        applyPreset: applyRoasPreset,
        setEntries: setRoasEntries,
        setEntryModalOpen: (open) =>
          dispatch({ type: 'ROAS_SET_ENTRY_MODAL_OPEN', open }),
        saveAdData: saveRoasAdData,
        reset: resetRoas,
      },
      trend: {
        setScope: (scope) => dispatch({ type: 'TREND_SET_SCOPE', scope }),
        setNicheFocus: (nicheFocus) =>
          dispatch({ type: 'TREND_SET_NICHE_FOCUS', nicheFocus }),
        runTrendScan,
        clearScanError: () =>
          dispatch({ type: 'TREND_SET_ERROR', error: null }),
        attachTrendTip,
        removeTrendTip,
        launchProjectFromTrend,
        setDraggingTrend: (trend) =>
          dispatch({ type: 'TREND_SET_DRAGGING', trend }),
        setHubTrendDragOver: (active) =>
          dispatch({ type: 'TREND_SET_HUB_DRAG_OVER', active }),
      },
      workspace: {
        setActiveModule: (module) =>
          dispatch({ type: 'WORKSPACE_SET_ACTIVE_MODULE', module }),
        setActiveHubTab: (tab) =>
          dispatch({ type: 'WORKSPACE_SET_ACTIVE_MODULE', module: tab }),
        setSidebarCollapsed: (collapsed) =>
          dispatch({ type: 'WORKSPACE_SET_SIDEBAR_COLLAPSED', collapsed }),
        toggleSidebarCollapsed: () =>
          dispatch({ type: 'WORKSPACE_TOGGLE_SIDEBAR_COLLAPSED' }),
        setRightInspectorMode: (mode, open) =>
          dispatch({ type: 'WORKSPACE_SET_RIGHT_INSPECTOR_MODE', mode, open }),
        toggleDesksInspector: () => {
          const isCompact =
            typeof window !== 'undefined' && window.innerWidth < 1280;
          if (isCompact) {
            dispatch({ type: 'WORKSPACE_SET_ACTIVE_MODULE', module: 'desks' });
          } else {
            dispatch({ type: 'WORKSPACE_TOGGLE_DESKS_INSPECTOR' });
          }
        },
        toggleDirectorInspector: () => {
          const isCompact =
            typeof window !== 'undefined' && window.innerWidth < 1280;
          if (isCompact) {
            dispatch({ type: 'WORKSPACE_SET_DIRECTOR_DRAWER', open: true });
          } else {
            dispatch({ type: 'WORKSPACE_TOGGLE_DIRECTOR_INSPECTOR' });
          }
        },
        activateQuickSubAgent: (deskId) => {
          const isCompact =
            typeof window !== 'undefined' && window.innerWidth < 1280;
          dispatch({
            type: 'WORKSPACE_ACTIVATE_QUICK_SUBAGENT',
            deskId,
            isCompactViewport: isCompact,
          });
        },
        setDirectorSidebarOpen: (open) =>
          dispatch({ type: 'WORKSPACE_SET_DIRECTOR_SIDEBAR', open }),
        setSubAgentPanelOpen: (open) =>
          dispatch({ type: 'WORKSPACE_SET_SUBAGENT_PANEL', open }),
        setProjectsDrawerOpen: (open) =>
          dispatch({ type: 'WORKSPACE_SET_PROJECTS_DRAWER', open }),
        setTrendDrawerOpen: (open) =>
          dispatch({ type: 'WORKSPACE_SET_TREND_DRAWER', open }),
        setDirectorDrawerOpen: (open) =>
          dispatch({ type: 'WORKSPACE_SET_DIRECTOR_DRAWER', open }),
        openAnalyticsDrawer: (tab = 'scatter') =>
          dispatch({ type: 'WORKSPACE_OPEN_ANALYTICS', tab }),
        closeAnalyticsDrawer: () =>
          dispatch({ type: 'WORKSPACE_CLOSE_ANALYTICS' }),
        setCompareRulesOpen: (open) =>
          dispatch({ type: 'WORKSPACE_SET_COMPARE_MODAL', open }),
        openSandboxModal: (ruleId) =>
          dispatch({ type: 'WORKSPACE_OPEN_SANDBOX', ruleId: ruleId ?? null }),
        closeSandboxModal: () =>
          dispatch({ type: 'WORKSPACE_CLOSE_SANDBOX' }),
        focusSkillDesk: (deskId) =>
          dispatch({ type: 'WORKSPACE_FOCUS_SKILL_DESK', deskId }),
        jumpToCorrelationTarget: (target) =>
          dispatch({ type: 'WORKSPACE_JUMP_CORRELATION_TARGET', target }),
        setStateInspectorOpen: (open) =>
          dispatch({ type: 'WORKSPACE_SET_STATE_INSPECTOR', open }),
        toggleStateInspector: () =>
          dispatch({ type: 'WORKSPACE_TOGGLE_STATE_INSPECTOR' }),
      },
    }),
    [
      createProject,
      deleteProject,
      patchActiveProject,
      uploadProductPhoto,
      removeProductPhoto,
      generatePlatformBlueprint,
      sendChat,
      openDirectorWithDraft,
      toggleTopBarDirector,
      runSingleSubAgent,
      runFullSubAgentPipeline,
      pruneSkillHarness,
      submitSkillFeedback,
      restoreSkillRule,
      commitSandboxRule,
      createSandboxRule,
      runEtsySeo,
      refreshAlgorithmAlert,
      syncTrendKeywordsToSeo,
      setRoasInputs,
      applyRoasPreset,
      setRoasEntries,
      saveRoasAdData,
      resetRoas,
      runTrendScan,
      attachTrendTip,
      removeTrendTip,
      launchProjectFromTrend,
    ]
  );

  return {
    state,
    activeProject,
    activeScene,
    resolvedSceneId,
    roasMetrics,
    roasSummary,
    trendSignals,
    correlation,
    moduleHealth,
    actions,
  };
}

const StudioSystemContext = createContext<StudioSystemOrchestrator | null>(null);

export const StudioSystemProvider: React.FC<{
  value: StudioSystemOrchestrator;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <StudioSystemContext.Provider value={value}>
    {children}
  </StudioSystemContext.Provider>
);

export function useStudioSystem(): StudioSystemOrchestrator {
  const ctx = useContext(StudioSystemContext);
  if (!ctx) {
    throw new Error('useStudioSystem must be used within a StudioSystemProvider');
  }
  return ctx;
}
