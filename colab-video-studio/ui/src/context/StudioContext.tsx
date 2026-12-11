import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ActiveSession,
  AIStatus,
  api,
  ApiFault,
  Doctor,
  Job,
  JobItem,
  ModelInfo,
  PhotoModel,
  ProjectSummary,
  SessionTelemetry,
  Settings,
  StartOpts,
} from "@/api";

export type StudioSection = "projects" | "production" | "flow" | "compare" | "library" | "settings";
export type StudioUiMode = "simple" | "pro";

export type StudioFocusTarget = {
  project: string;
  kind: "photo" | "shot";
  id: string;
};

export type ProjectProgressMetrics = {
  totalPhotos: number;
  donePhotos: number;
  pendingPhotos: number;
  photoPct: number;
  totalShots: number;
  doneShots: number;
  pendingShots: number;
  shotPct: number;
  totalRenders: number;
  doneRenders: number;
  totalUnits: number;
  doneUnits: number;
  overallPct: number;
  runningJob: Job | null;
};

export function computeProjectProgress(
  p: ProjectSummary,
  jobs: Job[] = [],
): ProjectProgressMetrics {
  const totalPhotos = p.photos ?? 0;
  const donePhotos = Math.min(totalPhotos, Math.max(0, p.ready_photos ?? 0));
  const pendingPhotos = Math.max(0, totalPhotos - donePhotos);
  const photoPct = totalPhotos > 0 ? Math.round((donePhotos / totalPhotos) * 100) : 0;

  const totalShots = p.shots ?? 0;
  const doneShots = Math.min(totalShots, Math.max(0, p.rendered ?? 0));
  const pendingShots = Math.max(0, totalShots - doneShots);
  const shotPct = totalShots > 0 ? Math.round((doneShots / totalShots) * 100) : 0;

  const totalRenders = p.renders ?? 0;
  const doneRenders = Math.max(0, totalRenders - (p.pending_renders ?? 0));

  const totalUnits = totalPhotos + totalShots + totalRenders;
  const doneUnits = donePhotos + doneShots + doneRenders;

  const runningJob =
    jobs.find(
      (j) =>
        j.state === "running" &&
        (j.project === p.name || (Array.isArray(j.projects) && j.projects.includes(p.name))),
    ) ?? null;

  let fractionalUnits = doneUnits;
  if (runningJob && totalUnits > 0) {
    const active = jobActiveItem(runningJob);
    if (active) {
      fractionalUnits = Math.min(totalUnits, doneUnits + jobItemProgress(active) / 100);
    }
  }

  const overallPct =
    totalUnits > 0 ? Math.min(100, Math.round((fractionalUnits / totalUnits) * 100)) : 0;

  return {
    totalPhotos,
    donePhotos,
    pendingPhotos,
    photoPct,
    totalShots,
    doneShots,
    pendingShots,
    shotPct,
    totalRenders,
    doneRenders,
    totalUnits,
    doneUnits,
    overallPct,
    runningJob,
  };
}

export type ToastItem = {
  id: string;
  message: string;
  variant: "info" | "success" | "error";
};

export type LightboxMediaItem = {
  url: string;
  kind: "image" | "video";
  title: string;
  subtitle?: string;
  prompt?: string;
  project?: string;
  relPath?: string;
  model?: string;
  dimensions?: string;
  seed?: number | null;
  fps?: number;
};

export type RunRequest = {
  title: string;
  kind: "render" | "photo" | "generate" | "pipeline" | "media";
  project?: string;
  projects?: string[];
  only?: string[];
  force?: boolean;
  draft?: boolean;
  seeds?: number[];
  gpu?: string;
  stages?: string[];
  media_params?: Partial<StartOpts>;
};

export const JOB_KIND_LABEL: Record<Job["kind"], string> = {
  photo: "Fotoğraf",
  generate: "Video",
  render: "3D Render",
  pipeline: "Tam Akış",
  media: "Medya İşlemi",
  cloud: "Bulut Üretim",
  resume: "Oturum Devam",
  review: "İnceleme",
};

export const PHASE_LABEL: Record<string, string> = {
  queued: "Sırada",
  session: "Colab oturumu açılıyor",
  waiting_capacity: "Boş GPU bekleniyor",
  preflight: "GPU ve depo kontrolü",
  starting: "VM başlatılıyor",
  connect: "Colab bağlanıyor",
  upload: "Proje paketi yükleniyor",
  install: "ComfyUI kuruluyor",
  bootstrap: "Ortam hazırlanıyor",
  weights: "Model indiriliyor",
  starting_comfy: "ComfyUI başlatılıyor",
  load: "Model yükleniyor",
  running: "Üretiliyor",
  render: "Render alınıyor",
  generate: "Üretiliyor",
  photo: "Fotoğraf üretiliyor",
  download: "Çıktı indiriliyor",
  post: "Son işlem uygulanıyor",
  closing: "Oturum kapatılıyor",
  done: "Tamamlandı",
  error: "Hata",
  cancelled: "İptal edildi",
};

export function jobItems(job: Job): JobItem[] {
  return job.status?.jobs ?? job.status?.outputs ?? [];
}

export function jobItemProgress(it: JobItem): number {
  if (it.state === "done" || it.state === "skipped") return 100;
  if (typeof it.progress === "number") return Math.round(Math.max(0, Math.min(1, it.progress)) * 100);
  if (it.frames_total && it.frames_done != null) {
    return Math.round(Math.max(0, Math.min(1, it.frames_done / Math.max(1, it.frames_total))) * 100);
  }
  if (it.steps && it.step != null) {
    return Math.round(Math.max(0, Math.min(1, it.step / Math.max(1, it.steps))) * 100);
  }
  return 0;
}

export function jobProgress(job: Job): number | null {
  const items = jobItems(job);
  if (items.length === 0) return null;
  let sum = 0;
  for (const it of items) {
    sum += jobItemProgress(it) / 100;
  }
  return Math.round((sum / items.length) * 100);
}

export function jobActiveItem(job: Job): JobItem | null {
  const items = jobItems(job);
  return (
    items.find((it) => it.state === "running" || it.state === "generating" || it.state === "rendering") ??
    items.find((it) => it.state !== "done" && it.state !== "skipped" && it.state !== "error" && it.state !== "failed") ??
    null
  );
}

export function jobLiveCu(job: Job, nowMs: number = Date.now()): number | null {
  if (job.state === "running" && job.session_started_at && job.gpu_rate) {
    const elapsedS = Math.max(0, nowMs / 1000 - job.session_started_at);
    return Math.max(job.cu_live ?? 0, (elapsedS / 3600) * job.gpu_rate);
  }
  if (typeof job.result?.cu_spent === "number" && job.result.cu_spent > 0) {
    return job.result.cu_spent;
  }
  if (typeof job.cu_live === "number" && job.cu_live > 0) {
    return job.cu_live;
  }
  return null;
}

type StudioContextValue = {
  section: StudioSection;
  setSection: (s: StudioSection) => void;
  uiMode: StudioUiMode;
  setUiMode: (mode: StudioUiMode) => void;
  settingsTab: "gpu" | "accounts" | "ai" | "workspace";
  setSettingsTab: (t: "gpu" | "accounts" | "ai" | "workspace") => void;
  openSettings: (tab?: "gpu" | "accounts" | "ai" | "workspace") => void;
  doctor: Doctor | null;
  settings: Settings | null;
  models: ModelInfo[];
  photoModels: PhotoModel[];
  projects: ProjectSummary[];
  activeProject: string;
  selectProject: (name: string) => void;
  openProject: (name: string) => void;
  studioFocusTarget: StudioFocusTarget | null;
  clearStudioFocusTarget: () => void;
  openStudioItem: (project: string, kind: "photo" | "shot", id: string) => void;
  jobs: Job[];
  lastFinishedJobAt: number;
  lastDeliveredAt: number;
  activeSession: ActiveSession | null;
  activeSessions: ActiveSession[];
  sessionTelemetry: SessionTelemetry | null;
  probingTelemetry: boolean;
  refreshTelemetry: (probe?: boolean) => Promise<void>;
  aiStatus: AIStatus | null;
  offline: string | null;
  jobsOpen: boolean;
  setJobsOpen: (v: boolean) => void;
  aiOpen: boolean;
  setAiOpen: (v: boolean) => void;
  cmdOpen: boolean;
  setCmdOpen: (v: boolean) => void;
  wizardOpen: boolean;
  setWizardOpen: (v: boolean) => void;
  pendingRun: RunRequest | null;
  requestRun: (req: RunRequest) => void;
  clearPendingRun: () => void;
  refreshProjects: () => Promise<void>;
  refreshDoctor: (fresh?: boolean) => Promise<void>;
  refreshJobs: () => Promise<void>;
  refreshAiStatus: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  toasts: ToastItem[];
  notify: (message: string, variant?: ToastItem["variant"]) => void;
  dismissToast: (id: string) => void;
  // Lightbox (tikla-ac + yakinlastir/pan)
  lightbox: { items: LightboxMediaItem[]; index: number } | null;
  openLightbox: (items: LightboxMediaItem[], index?: number) => void;
  closeLightbox: () => void;
  setLightboxIndex: (index: number) => void;
  // Entegre Karsilastir A/B
  compareA: LightboxMediaItem | null;
  compareB: LightboxMediaItem | null;
  setCompareSlot: (slot: "A" | "B", item: LightboxMediaItem | null) => void;
  sendToCompare: (slot: "A" | "B", item: LightboxMediaItem, openTab?: boolean) => void;
  swapCompare: () => void;
};

const StudioCtx = createContext<StudioContextValue | null>(null);

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioCtx);
  if (!ctx) throw new Error("useStudio must be used within StudioProvider");
  return ctx;
}

export function StudioProvider({ children }: { children: React.ReactNode }) {
  const [section, setSection] = useState<StudioSection>("projects");
  const [uiMode, setUiModeState] = useState<StudioUiMode>(() => {
    const stored = window.localStorage.getItem("cvs.uiMode");
    return stored === "pro" ? "pro" : "simple";
  });
  const [settingsTab, setSettingsTab] = useState<"gpu" | "accounts" | "ai" | "workspace">("gpu");
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [photoModels, setPhotoModels] = useState<PhotoModel[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProject, setActiveProject] = useState<string>(
    () => window.localStorage.getItem("cvs.activeProject") || "",
  );
  const [jobs, setJobs] = useState<Job[]>([]);
  const [lastFinishedJobAt, setLastFinishedJobAt] = useState(0);
  const [lastDeliveredAt, setLastDeliveredAt] = useState(0);
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);
  const [activeSessions, setActiveSessions] = useState<ActiveSession[]>([]);
  const [sessionTelemetry, setSessionTelemetry] = useState<SessionTelemetry | null>(null);
  const [probingTelemetry, setProbingTelemetry] = useState(false);
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null);
  const [offline, setOffline] = useState<string | null>(null);
  const [jobsOpen, setJobsOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [pendingRun, setPendingRun] = useState<RunRequest | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [studioFocusTarget, setStudioFocusTarget] = useState<StudioFocusTarget | null>(null);

  const [lightbox, setLightbox] = useState<{ items: LightboxMediaItem[]; index: number } | null>(null);
  const [compareA, setCompareA] = useState<LightboxMediaItem | null>(null);
  const [compareB, setCompareB] = useState<LightboxMediaItem | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((cur) => cur.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((message: string, variant: ToastItem["variant"] = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((cur) => [...cur.slice(-3), { id, message, variant }]);
    window.setTimeout(() => {
      setToasts((cur) => cur.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const selectProject = useCallback((name: string) => {
    setActiveProject(name);
    window.localStorage.setItem("cvs.activeProject", name);
  }, []);

  const openProject = useCallback(
    (name: string) => {
      selectProject(name);
      setSection("production");
    },
    [selectProject],
  );

  const clearStudioFocusTarget = useCallback(() => {
    setStudioFocusTarget(null);
  }, []);

  const openStudioItem = useCallback(
    (project: string, kind: "photo" | "shot", id: string) => {
      selectProject(project);
      setStudioFocusTarget({ project, kind, id });
      setJobsOpen(false);
      setSection("production");
    },
    [selectProject],
  );

  const openSettings = useCallback((tab: "gpu" | "accounts" | "ai" | "workspace" = "gpu") => {
    setSettingsTab(tab);
    setSection("settings");
  }, []);

  const requestRun = useCallback((req: RunRequest) => {
    setPendingRun(req);
  }, []);

  const clearPendingRun = useCallback(() => {
    setPendingRun(null);
  }, []);

  const openLightbox = useCallback((items: LightboxMediaItem[], index = 0) => {
    if (!items.length) return;
    setLightbox({ items, index: Math.max(0, Math.min(index, items.length - 1)) });
  }, []);

  const closeLightbox = useCallback(() => setLightbox(null), []);

  const setLightboxIndex = useCallback((index: number) => {
    setLightbox((cur) =>
      cur ? { ...cur, index: Math.max(0, Math.min(index, cur.items.length - 1)) } : null,
    );
  }, []);

  const setCompareSlot = useCallback((slot: "A" | "B", item: LightboxMediaItem | null) => {
    if (slot === "A") setCompareA(item);
    else setCompareB(item);
  }, []);

  const sendToCompare = useCallback(
    (slot: "A" | "B", item: LightboxMediaItem, openTab = false) => {
      if (slot === "A") setCompareA(item);
      else setCompareB(item);
      if (openTab) {
        setLightbox(null);
        setSection("compare");
      } else {
        notify(`"${item.title}" Karşılaştır ${slot} yuvasına eklendi.`, "success");
      }
    },
    [notify],
  );

  const swapCompare = useCallback(() => {
    setCompareA(compareB);
    setCompareB(compareA);
  }, [compareA, compareB]);

  const refreshProjects = useCallback(async () => {
    try {
      const res = await api.projects();
      const list = res.projects ?? [];
      setProjects(list);
      setActiveProject((cur) => {
        if (cur && list.some((p) => p.name === cur)) return cur;
        const next = list[0]?.name ?? "";
        if (next) window.localStorage.setItem("cvs.activeProject", next);
        return next;
      });
      setOffline(null);
    } catch (e) {
      if (e instanceof ApiFault && e.status === 0) setOffline(e.message);
    }
  }, []);

  const refreshDoctor = useCallback(async (fresh = false) => {
    try {
      const [doc, sess] = await Promise.all([
        api.doctor(fresh),
        api.activeSession().catch(() => ({ active: null, sessions: [] })),
      ]);
      setDoctor(doc);
      setActiveSession(sess.active);
      setActiveSessions(sess.sessions ?? (sess.active ? [sess.active] : []));
      setOffline(null);
    } catch (e) {
      if (e instanceof ApiFault && e.status === 0) setOffline(e.message);
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await api.settings();
      setSettings(res.settings);
      const srvMode = res.settings?.ui_mode;
      if (srvMode === "simple" || srvMode === "pro") {
        setUiModeState(srvMode);
        window.localStorage.setItem("cvs.uiMode", srvMode);
        if (srvMode === "simple") {
          setSection((cur) => (cur === "flow" || cur === "compare" ? "projects" : cur));
        }
      }
    } catch {
      /* optional */
    }
  }, []);

  const setUiMode = useCallback((mode: StudioUiMode) => {
    setUiModeState(mode);
    window.localStorage.setItem("cvs.uiMode", mode);
    if (mode === "simple") {
      setSection((cur) => (cur === "flow" || cur === "compare" ? "projects" : cur));
    }
    api.saveSettings({ ui_mode: mode }).then((res) => {
      setSettings(res.settings);
    }).catch(() => undefined);
  }, []);

  const lastDeliveredSig = useRef("");
  const refreshJobs = useCallback(async () => {
    try {
      const res = await api.jobs();
      const list = res.jobs ?? [];
      setJobs(list);
      const runningList = list.filter((j) => j.state === "running");
      if (runningList.length > 0) {
        const sig = runningList
          .map((r) => `${r.id}:${(r.delivered ?? []).length}:${r.delivered?.at(-1)?.ts ?? 0}`)
          .join("|");
        const totalDelivered = runningList.reduce((acc, r) => acc + (r.delivered?.length ?? 0), 0);
        if (sig !== lastDeliveredSig.current && totalDelivered > 0) {
          lastDeliveredSig.current = sig;
          setLastDeliveredAt(Date.now());
        }
      }
      setOffline(null);
    } catch (e) {
      if (e instanceof ApiFault && e.status === 0) setOffline(e.message);
    }
  }, []);

  const refreshAiStatus = useCallback(async () => {
    try {
      setAiStatus(await api.aiStatus(false));
    } catch {
      /* AI status optional */
    }
  }, []);

  const refreshTelemetry = useCallback(async (probe = true) => {
    setProbingTelemetry(true);
    try {
      const res = await api.sessionTelemetry(probe);
      setSessionTelemetry(res);
    } catch {
      /* optional */
    } finally {
      setProbingTelemetry(false);
    }
  }, []);

  useEffect(() => {
    api
      .catalog()
      .then((c) => {
        setModels(c.models ?? []);
        setPhotoModels(c.photo_models ?? []);
      })
      .catch(() => undefined);
    refreshProjects();
    refreshDoctor(false);
    refreshJobs();
    refreshAiStatus();
    refreshSettings();
  }, [refreshProjects, refreshDoctor, refreshJobs, refreshAiStatus, refreshSettings]);

  useEffect(() => {
    const onFocus = () => {
      refreshProjects();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshProjects]);

  const hasActiveJob = jobs.some((j) => j.state === "running" || j.state === "queued");
  const activeRef = useRef(hasActiveJob);
  activeRef.current = hasActiveJob;

  useEffect(() => {
    const id = window.setInterval(refreshJobs, hasActiveJob ? 2000 : 10000);
    return () => window.clearInterval(id);
  }, [hasActiveJob, refreshJobs]);

  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !hasActiveJob) {
      setLastFinishedJobAt(Date.now());
      refreshDoctor(true);
      refreshProjects();
    }
    wasActive.current = hasActiveJob;
  }, [hasActiveJob, refreshDoctor, refreshProjects]);

  useEffect(() => {
    if (lastDeliveredAt > 0) {
      refreshProjects();
    }
  }, [lastDeliveredAt, refreshProjects]);

  useEffect(() => {
    const id = window.setInterval(() => refreshDoctor(activeRef.current), hasActiveJob ? 30000 : 120000);
    return () => window.clearInterval(id);
  }, [hasActiveJob, refreshDoctor]);

  const hasOpenSession = (doctor?.colab?.sessions?.length ?? 0) > 0;
  const hasRunningJob = jobs.some((j) => j.state === "running");

  useEffect(() => {
    if (!hasOpenSession && !hasRunningJob) {
      setSessionTelemetry(null);
      return;
    }
    if (hasRunningJob) {
      const runningList = jobs.filter((j) => j.state === "running");
      const primary = runningList[0] ?? null;
      if (primary) {
        setSessionTelemetry({
          connected: true,
          source: "job",
          job_id: primary.id,
          session: primary.session_name ?? doctor?.colab?.sessions?.[0] ?? null,
          gpu_info: primary.gpu,
          telemetry: primary.telemetry,
          kept: null,
          max_concurrent_sessions: settings?.max_concurrent_sessions ?? 1,
          sessions: runningList.map((r, idx) => ({
            source: "job",
            job_id: r.id,
            project: r.project,
            projects: r.projects,
            kind: r.kind,
            session: r.session_name ?? doctor?.colab?.sessions?.[idx] ?? null,
            gpu_label:
              typeof r.gpu === "object" && r.gpu?.name
                ? r.gpu.name
                : typeof r.gpu === "string"
                  ? r.gpu
                  : typeof r.params?.gpu === "string"
                    ? r.params.gpu
                    : null,
            gpu_info: r.gpu,
            telemetry: r.telemetry,
            session_started_at: r.session_started_at,
            gpu_rate: r.gpu_rate,
            cu_live: r.cu_live ?? 0,
            phase: r.status?.phase ?? null,
            kept: null,
          })),
        });
      }
      return;
    }
    void refreshTelemetry(true);
    const id = window.setInterval(() => {
      void refreshTelemetry(true);
    }, 8000);
    return () => window.clearInterval(id);
  }, [hasOpenSession, hasRunningJob, jobs, doctor?.colab?.sessions, settings?.max_concurrent_sessions, refreshTelemetry]);

  const value = useMemo<StudioContextValue>(
    () => ({
      section,
      setSection,
      uiMode,
      setUiMode,
      settingsTab,
      setSettingsTab,
      openSettings,
      doctor,
      settings,
      models,
      photoModels,
      projects,
      activeProject,
      selectProject,
      openProject,
      studioFocusTarget,
      clearStudioFocusTarget,
      openStudioItem,
      jobs,
      lastFinishedJobAt,
      lastDeliveredAt,
      activeSession,
      activeSessions,
      sessionTelemetry,
      probingTelemetry,
      refreshTelemetry,
      aiStatus,
      offline,
      jobsOpen,
      setJobsOpen,
      aiOpen,
      setAiOpen,
      cmdOpen,
      setCmdOpen,
      wizardOpen,
      setWizardOpen,
      pendingRun,
      requestRun,
      clearPendingRun,
      refreshProjects,
      refreshDoctor,
      refreshJobs,
      refreshAiStatus,
      refreshSettings,
      toasts,
      notify,
      dismissToast,
      lightbox,
      openLightbox,
      closeLightbox,
      setLightboxIndex,
      compareA,
      compareB,
      setCompareSlot,
      sendToCompare,
      swapCompare,
    }),
    [
      section,
      uiMode,
      setUiMode,
      settingsTab,
      openSettings,
      doctor,
      settings,
      models,
      photoModels,
      projects,
      activeProject,
      selectProject,
      openProject,
      studioFocusTarget,
      clearStudioFocusTarget,
      openStudioItem,
      jobs,
      lastFinishedJobAt,
      lastDeliveredAt,
      activeSession,
      activeSessions,
      sessionTelemetry,
      probingTelemetry,
      refreshTelemetry,
      aiStatus,
      offline,
      jobsOpen,
      aiOpen,
      cmdOpen,
      wizardOpen,
      pendingRun,
      requestRun,
      clearPendingRun,
      refreshProjects,
      refreshDoctor,
      refreshJobs,
      refreshAiStatus,
      refreshSettings,
      toasts,
      notify,
      dismissToast,
      lightbox,
      openLightbox,
      closeLightbox,
      setLightboxIndex,
      compareA,
      compareB,
      setCompareSlot,
      sendToCompare,
      swapCompare,
    ],
  );

  return <StudioCtx.Provider value={value}>{children}</StudioCtx.Provider>;
}
