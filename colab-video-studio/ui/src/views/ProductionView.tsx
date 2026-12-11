import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BookmarkPlus,
  Box,
  CheckCircle2,
  Clock,
  Columns2,
  Download,
  Film,
  FolderOpen,
  History,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Library,
  List,
  Loader2,
  Paintbrush,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  Search,
  Shirt,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
  ZoomIn,
} from "lucide-react";
import {
  AIVisionQcResult,
  api,
  DELIVERIES,
  deliverySize,
  fmtSecs,
  LibraryAsset,
  LibraryRef,
  PhotoHistoryItem,
  PhotoSpec,
  ProjectDetail,
  ProjectFile,
  RenderView,
  Shot,
  ShotHistoryItem,
  slugify,
} from "@/api";
import { BlenderToolsDialog } from "@/components/BlenderToolsDialog";
import { BoardDialog } from "@/components/BoardDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ExportDialog } from "@/components/ExportDialog";
import { FabricWrapDialog } from "@/components/FabricWrapDialog";
import { LiveProductionMonitor } from "@/components/LiveProductionMonitor";
import { MultiVideoCompareDialog } from "@/components/MultiVideoCompareDialog";
import { NewProjectDialog } from "@/components/NewProjectDialog";
import { ProjectHistoryDrawer } from "@/components/ProjectHistoryDrawer";
import { RetouchDialog } from "@/components/RetouchDialog";
import { SceneBuilderDialog } from "@/components/SceneBuilderDialog";
import { StagingCanvasDialog } from "@/components/StagingCanvasDialog";
import { AttachedPromptRef } from "@/components/PromptHandleTextarea";
import { StudioHalfSheet } from "@/components/StudioHalfSheet";
import { StudioLeftLibrary } from "@/components/StudioLeftLibrary";
import { StudioPromptBar } from "@/components/StudioPromptBar";
import { StudioTemplatesDialog } from "@/components/StudioTemplatesDialog";
import { StudioVideoPlayer } from "@/components/StudioVideoPlayer";
import { VersionCompareDialog } from "@/components/VersionCompareDialog";
import { VersionStrip } from "@/components/VersionStrip";
import { VisualProjectSwitcher } from "@/components/VisualProjectSwitcher";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LightboxMediaItem, useStudio } from "@/context/StudioContext";
import { getDragMedia, isMediaDragEvent, setDragMedia } from "@/lib/dnd";
import {
  addPhotoRef,
  addShotRef,
  allPhotoRefs,
  allShotRefs,
  photoRefHandleMap,
  photoRefTagMap,
  promptMentionsHandle,
  refColorStyle,
  removeShotRef,
  shotRefHandleMap,
  shotRefNumber,
  shotRefTagMap,
} from "@/lib/refTags";
import { cn } from "@/lib/utils";
import { lintPhotoPrompt, lintVideoPrompt } from "@/utils/promptLint";
import { PhotoInspector } from "./PhotoInspector";
import { VideoInspector } from "./VideoInspector";

type ItemKind = "photo" | "shot" | "render";

const RENDER_PASS_LABELS: Record<RenderView["pass"], string> = {
  beauty: "3D Sahne",
  mask: "Maske",
  depth: "Derinlik",
  shadow: "Gölge",
  graybox: "Taslak",
};

export function ProductionView() {
  const {
    projects,
    activeProject,
    selectProject,
    setSection,
    studioFocusTarget,
    clearStudioFocusTarget,
    models,
    jobs,
    lastFinishedJobAt,
    lastDeliveredAt,
    refreshProjects,
    requestRun,
    aiStatus,
    openSettings,
    openLightbox,
    sendToCompare,
    wizardOpen,
    setWizardOpen,
    notify,
  } = useStudio();

  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [draftProject, setDraftProject] = useState<ProjectFile | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [kind, setKind] = useState<ItemKind>("photo");
  const [selectedId, setSelectedId] = useState<string>("");
  const [itemLayout, setItemLayout] = useState<"grid" | "list">("list");
  const [itemQuery, setItemQuery] = useState("");
  const [itemFilter, setItemFilter] = useState<"all" | "fresh" | "pending">("all");
  const [stageDropHover, setStageDropHover] = useState(false);
  const [leftLibOpen, setLeftLibOpen] = useState(false);
  const [leftCollapsed, setLeftCollapsed] = useState(() => {
    try {
      return localStorage.getItem("studio_left_collapsed") === "1";
    } catch {
      return false;
    }
  });
  const [rightOpen, setRightOpen] = useState(true);
  const [rightWidth, setRightWidth] = useState(() => {
    try {
      const n = Number(localStorage.getItem("studio_right_w"));
      return Number.isFinite(n) && n >= 340 && n <= 560 ? n : 384;
    } catch {
      return 384;
    }
  });
  const dragResizeRef = useRef<{ startX: number; startW: number } | null>(null);
  const [railDropTarget, setRailDropTarget] = useState<string | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [previewDraftUrl, setPreviewDraftUrl] = useState<string | null>(null);
  const [versionBusy, setVersionBusy] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);

  const [dupOpen, setDupOpen] = useState(false);
  const [dupName, setDupName] = useState("");
  const [dupDelivery, setDupDelivery] = useState("1:1");
  const [dupBusy, setDupBusy] = useState(false);

  const [retouchOpen, setRetouchOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [blenderOpen, setBlenderOpen] = useState(false);
  const [sceneOpen, setSceneOpen] = useState(false);
  const [stagingOpen, setStagingOpen] = useState(false);
  const [fabricWrapOpen, setFabricWrapOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [multiCompareOpen, setMultiCompareOpen] = useState(false);
  const [photoHistory, setPhotoHistory] = useState<PhotoHistoryItem[]>([]);
  const [shotHistory, setShotHistory] = useState<ShotHistoryItem[]>([]);

  const [qcBusy, setQcBusy] = useState(false);
  const [qcResult, setQcResult] = useState<AIVisionQcResult | null>(null);

  useEffect(() => {
    if (!studioFocusTarget || !detail || detail.name !== studioFocusTarget.project) return;
    setKind(studioFocusTarget.kind);
    setSelectedId(studioFocusTarget.id);
    clearStudioFocusTarget();
  }, [studioFocusTarget, detail, clearStudioFocusTarget]);

  const loadDetail = useCallback(
    async (name: string, opts?: { preserveDraft?: boolean }) => {
      if (!name) {
        setDetail(null);
        setDraftProject(null);
        return;
      }
      if (!opts?.preserveDraft) setLoading(true);
      try {
        const res = await api.project(name);
        setDetail(res);
        if (!opts?.preserveDraft) {
          setDraftProject(res.project ? structuredClone(res.project) : null);
          setDirty(false);
          setQcResult(null);
          setPreviewDraftUrl(null);

          const photos = res.project?.photos ?? [];
          const shots = res.project?.shots ?? [];
          const renders = res.renders ?? [];
          if (photos.length > 0 && (res.photo_only || shots.length === 0)) {
            setSelectedId((cur) => {
              if (photos.some((p) => p.id === cur) || renders.some((r) => r.id === cur)) return cur;
              setKind("photo");
              return photos[0].id;
            });
          } else if (shots.length > 0 && photos.length === 0) {
            setSelectedId((cur) => {
              if (shots.some((s) => s.id === cur) || renders.some((r) => r.id === cur)) return cur;
              setKind("shot");
              return shots[0].id;
            });
          } else if (photos.length > 0) {
            setSelectedId((cur) => {
              if (photos.some((p) => p.id === cur) || shots.some((s) => s.id === cur) || renders.some((r) => r.id === cur)) {
                return cur;
              }
              setKind("photo");
              return photos[0].id;
            });
          } else {
            // Bos proje acildiginda video projesiyse (MiniMax-H3, LTX-2.5...) dogrudan Videolar sekmesine gec
            setKind(res.photo_only ? "photo" : "shot");
            setSelectedId("");
          }
        }
      } catch (e) {
        notify(e instanceof Error ? e.message : "Proje yüklenemedi.", "error");
      } finally {
        if (!opts?.preserveDraft) setLoading(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    loadDetail(activeProject);
  }, [activeProject, loadDetail]);

  // Colab işi bittiğinde veya ara çıktı indiğinde aktif proje canlı yenilenir
  useEffect(() => {
    if ((lastFinishedJobAt > 0 || lastDeliveredAt > 0) && activeProject) {
      loadDetail(activeProject, { preserveDraft: dirty });
    }
  }, [lastFinishedJobAt, lastDeliveredAt]);

  // Kaydedilmemiş değişiklik koruması (pencere kapatma / yenileme) + Ctrl+B sol kütüphane kısayolu
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setLeftLibOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const [pendingSwitchProject, setPendingSwitchProject] = useState<string | null>(null);
  const [deleteItemTarget, setDeleteItemTarget] = useState<{ itemKind: ItemKind; id: string } | null>(null);
  const [deleteItemBusy, setDeleteItemBusy] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [projectHistoryOpen, setProjectHistoryOpen] = useState(false);
  const [versionCompareState, setVersionCompareState] = useState<{
    open: boolean;
    a: string | null;
    b: string | null;
  }>({ open: false, a: null, b: null });

  const handleSelectProjectSafe = (nextProj: string) => {
    if (nextProj === activeProject) return;
    if (dirty) {
      setPendingSwitchProject(nextProj);
      return;
    }
    selectProject(nextProj);
  };

  const photos = draftProject?.photos ?? [];
  const shots = draftProject?.shots ?? [];
  const renders = detail?.renders ?? [];
  const photoViews = useMemo(
    () => new Map((detail?.photos ?? []).map((p) => [p.id, p])),
    [detail?.photos],
  );
  const shotViews = useMemo(
    () => new Map((detail?.shots ?? []).map((s) => [s.id, s])),
    [detail?.shots],
  );
  const rendersByTarget = useMemo(() => {
    const m = new Map<string, RenderView>();
    for (const r of renders) {
      if (r.target) m.set(r.target, r);
    }
    return m;
  }, [renders]);

  const linkedRendersByPhotoId = useMemo(() => {
    const out = new Map<string, RenderView[]>();
    for (const p of photos) {
      const candidates = [
        p.layout,
        ...(p.lock ?? []),
        p.restore?.source,
        ...(p.restore?.masks ?? []),
      ].filter((x): x is string => Boolean(x));
      const seen = new Set<string>();
      const list: RenderView[] = [];
      for (const rel of candidates) {
        const rv = rendersByTarget.get(rel);
        if (rv && !seen.has(rv.id)) {
          seen.add(rv.id);
          list.push(rv);
        }
      }
      if (list.length > 0) out.set(p.id, list);
    }
    return out;
  }, [photos, rendersByTarget]);

  const photosByRenderId = useMemo(() => {
    const out = new Map<string, PhotoSpec[]>();
    for (const p of photos) {
      const linked = linkedRendersByPhotoId.get(p.id);
      if (!linked) continue;
      for (const r of linked) {
        const arr = out.get(r.id) ?? [];
        arr.push(p);
        out.set(r.id, arr);
      }
    }
    return out;
  }, [photos, linkedRendersByPhotoId]);

  const selectedPhotoSpec = kind === "photo" ? photos.find((p) => p.id === selectedId) : undefined;
  const selectedPhotoView = selectedPhotoSpec ? photoViews.get(selectedPhotoSpec.id) : undefined;
  const selectedShotSpec = kind === "shot" ? shots.find((s) => s.id === selectedId) : undefined;
  const selectedShotView = selectedShotSpec ? shotViews.get(selectedShotSpec.id) : undefined;
  const selectedRender = kind === "render" ? renders.find((r) => r.id === selectedId) : undefined;

  const latestFailedWithRemaining = useMemo(() => {
    if (!detail) return null;
    for (let i = jobs.length - 1; i >= 0; i--) {
      const j = jobs[i];
      if (j.project === detail.name || j.projects?.includes(detail.name)) {
        if (j.state === "error" && (j.result?.remaining_stages?.length ?? 0) > 0) {
          return j;
        }
        if (j.state === "done" || j.state === "running") return null;
      }
    }
    return null;
  }, [jobs, detail]);

  const sanitizeProjectForSave = (file: ProjectFile): ProjectFile => {
    const m = detail?.model;
    if (!m || detail?.photo_only || !file.shots?.length) return file;
    const c = m.constraints;
    const isH3 = m.id === "minimax_h3";
    const snap = (n: number): number => {
      const minF = c.min_frames ?? 17;
      const maxF = c.max_frames ?? 241;
      const step = Math.max(1, c.frame_step ?? 1);
      const base = c.frame_base ?? 1;
      const clamped = Math.max(minF, Math.min(maxF, Math.round(n)));
      const k = Math.max(0, Math.round((clamped - base) / step));
      let out = base + k * step;
      while (out < minF) out += step;
      while (out > maxF) out -= step;
      return out;
    };

    const nextShots = file.shots.map((sh) => {
      let s = { ...sh };
      if (typeof s.length === "number" && Number.isFinite(s.length)) {
        const snapped = snap(s.length);
        if (snapped !== s.length) s.length = snapped;
      }
      if (isH3 && (s.mode === "ref" || s.mode === "control")) {
        if (s.preset === "fast") {
          delete s.preset;
        }
        const refs = allShotRefs(s);
        if (refs.length > 0) {
          const curPrompt = String(s.prompt ?? "").trim();
          const tagMap = shotRefTagMap(s);
          const missing = refs
            .map((r) => tagMap[r])
            .filter((tag): tag is string => Boolean(tag) && !curPrompt.includes(tag));
          if (missing.length > 0) {
            s.prompt = curPrompt ? `${missing.join(", ")} — ${curPrompt}` : `${missing.join(", ")} in natural motion.`;
          }
        }
      }
      return s;
    });
    return { ...file, shots: nextShots };
  };

  const saveDraft = async (nextFile?: ProjectFile): Promise<ProjectDetail | null> => {
    const rawFile = nextFile ?? draftProject;
    if (!detail || !rawFile) return null;
    const file = sanitizeProjectForSave(rawFile);
    setSaving(true);
    try {
      const updated = await api.save(detail.name, file);
      setDetail(updated);
      setDraftProject(updated.project ? structuredClone(updated.project) : file);
      setDirty(false);
      notify("Değişiklikler kaydedildi.", "success");
      return updated;
    } catch (e) {
      notify(e instanceof Error ? e.message : "Kaydedilemedi.", "error");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handlePatchPhoto = useCallback((photoId: string, updater: (prev: PhotoSpec) => PhotoSpec) => {
    setDraftProject((cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        photos: (cur.photos ?? []).map((p) => (p.id === photoId ? updater(p) : p)),
      };
    });
    setDirty(true);
  }, []);

  const handlePatchShot = useCallback((shotId: string, updater: (prev: Shot) => Shot) => {
    setDraftProject((cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        shots: (cur.shots ?? []).map((s) => (s.id === shotId ? updater(s) : s)),
      };
    });
    setDirty(true);
  }, []);

  const handleChangeProjectModels = async (patch: { photo_model?: string; video_model?: string }) => {
    if (!detail) return;
    if (dirty) {
      const ok = await saveDraft();
      if (!ok) return;
    }
    try {
      const next = await api.setProjectModels(detail.name, patch);
      setDetail(next);
      setDraftProject(next.project ? structuredClone(next.project) : null);
      setDirty(false);
      await refreshProjects();
      if (patch.video_model) {
        const label = next.model?.display_name || patch.video_model;
        notify(`Video motoru güncellendi: ${label}`, "success");
      } else if (patch.photo_model) {
        const label = next.photo_model?.name || patch.photo_model;
        notify(`Fotoğraf motoru güncellendi: ${label}`, "success");
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Model değiştirilemedi.", "error");
    }
  };

  const handleAddItem = async () => {
    if (!detail) return;
    if (dirty) {
      const ok = await saveDraft();
      if (!ok) return;
    }
    setSaving(true);
    try {
      if (kind === "photo") {
        const res = await api.addPhoto(detail.name, {
          name: `Kare ${(draftProject?.photos?.length ?? 0) + 1}`,
          prompt: "Natural editorial studio photograph with soft diffused morning daylight and authentic surface textures.",
          variant: "distilled",
          megapixels: 1.5,
        });
        await loadDetail(detail.name);
        setSelectedId(res.photo.id);
        notify(`Yeni fotoğraf karesi eklendi: ${res.photo.id}`, "success");
      } else {
        const res = await api.addShot(detail.name, {
          name: `Sahne ${(draftProject?.shots?.length ?? 0) + 1}`,
          mode: detail.model?.modes?.[0] ?? "i2v",
          prompt: "Slow smooth editorial camera dolly-in with natural daylight and grounded motion.",
        });
        setDetail(res.detail);
        setDraftProject(res.detail.project ? structuredClone(res.detail.project) : null);
        setDirty(false);
        setKind("shot");
        setSelectedId(res.shot.id);
        if (res.upgraded_from) {
          await refreshProjects();
          notify(`Proje hibrit (Foto + Video) moduna yükseltildi ve ${res.shot.id} eklendi.`, "success");
        } else {
          notify(`Yeni video sahnesi eklendi: ${res.shot.id}`, "success");
        }
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Yeni öğe eklenemedi.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteItem = (itemKind: ItemKind, id: string) => {
    if (!detail) return;
    setDeleteItemTarget({ itemKind, id });
  };

  const confirmDeleteItem = async () => {
    if (!detail || !deleteItemTarget) return;
    setDeleteItemBusy(true);
    const { itemKind, id } = deleteItemTarget;
    try {
      if (itemKind === "photo") {
        await api.deletePhoto(detail.name, id);
      } else {
        await api.deleteShot(detail.name, id);
      }
      setDeleteItemTarget(null);
      await loadDetail(detail.name);
      notify(`"${id}" silindi.`, "info");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Öğe silinemedi.", "error");
    } finally {
      setDeleteItemBusy(false);
    }
  };

  const handleRunSelected = async (draft: boolean) => {
    if (!detail) return;
    if (dirty) {
      const ok = await saveDraft();
      if (!ok) return;
    }
    if (kind === "photo" && selectedPhotoSpec) {
      const force = !draft && selectedPhotoView?.state === "fresh";
      requestRun({
        title: `${draft ? "Taslak Fotoğraf" : "Fotoğraf Üretimi"} — ${selectedPhotoSpec.name || selectedPhotoSpec.id}`,
        kind: "photo",
        project: detail.name,
        only: [selectedPhotoSpec.id],
        draft,
        force,
      });
    } else if (kind === "shot" && selectedShotSpec) {
      const force = !draft && selectedShotView?.state === "fresh";
      requestRun({
        title: `${draft ? "Taslak Video" : "Video Üretimi"} — ${selectedShotSpec.name || selectedShotSpec.id}`,
        kind: "generate",
        project: detail.name,
        only: [selectedShotSpec.id],
        draft,
        force,
      });
    }
  };

  const handleRunAllPending = async () => {
    if (!detail) return;
    if (dirty) {
      const ok = await saveDraft();
      if (!ok) return;
    }
    const runKind = kind === "photo" ? "photo" : kind === "render" ? "render" : "generate";
    const runLabel = kind === "photo" ? "Fotoğraflar" : kind === "render" ? "3D Sahne & Maskeler" : "Videolar";
    requestRun({
      title: `Bekleyen ${runLabel} — ${detail.name}`,
      kind: runKind,
      project: detail.name,
    });
  };

  const handleRunPipeline = async () => {
    if (!detail) return;
    if (dirty) {
      const ok = await saveDraft();
      if (!ok) return;
    }
    requestRun({
      title: `Tam Akış (Render → Foto → Video) — ${detail.name}`,
      kind: "pipeline",
      project: detail.name,
    });
  };

  const handleSelectPhotoVersion = async (versionPath: string) => {
    if (!detail || !selectedPhotoSpec) return;
    setVersionBusy(versionPath);
    try {
      const next = await api.selectPhotoVersion(detail.name, selectedPhotoSpec.id, versionPath);
      setDetail(next);
      setDraftProject(next.project ? structuredClone(next.project) : null);
      setPreviewDraftUrl(null);
      notify("Aktif fotoğraf sürümü değiştirildi (0 CU).", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Sürüm değiştirilemedi.", "error");
    } finally {
      setVersionBusy(null);
    }
  };

  const handleExtendShot = async () => {
    if (!detail || !selectedShotSpec) return;
    try {
      const res = await api.extendShot(detail.name, selectedShotSpec.id, {});
      setDetail(res.detail);
      setDraftProject(res.detail.project ? structuredClone(res.detail.project) : null);
      setSelectedId(res.extension.shot_id);
      notify(`Yeni devam sahnesi oluşturuldu: ${res.extension.shot_id}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Klip uzatılamadı.", "error");
    }
  };

  const handleDuplicateProject = async () => {
    if (!detail) return;
    const clean = slugify(dupName);
    if (!clean) {
      notify("Geçerli bir hedef proje adı girin.", "error");
      return;
    }
    setDupBusy(true);
    try {
      const delivery = DELIVERIES.find((d) => d.id === dupDelivery) ?? DELIVERIES[0];
      const [width, height] = deliverySize(delivery, detail.model);
      const created = await api.duplicate(detail.name, {
        name: clean,
        width,
        height,
        delivery: delivery.key,
      });
      await refreshProjects();
      selectProject(created.name);
      setDupOpen(false);
      notify(`Proje kopyalandı: ${created.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Proje çoğaltılamadı.", "error");
    } finally {
      setDupBusy(false);
    }
  };

  const handleArchiveProject = () => {
    if (!detail) return;
    setArchiveConfirmOpen(true);
  };

  const confirmArchiveProject = async () => {
    if (!detail) return;
    setArchiveBusy(true);
    try {
      const targetName = detail.name;
      await api.archiveProject(targetName);
      setDirty(false);
      setArchiveConfirmOpen(false);
      notify(`"${targetName}" Çöp Kutusu'na taşındı (_trash). Projeler sayfasından geri alabilirsiniz.`, "info");
      await refreshProjects();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Proje çöpe atılamadı.", "error");
    } finally {
      setArchiveBusy(false);
    }
  };

  const handleImportFolder = async () => {
    try {
      const pick = await api.fsPick("folder", "İçe aktarılacak proje klasörünü seçin");
      if (pick.cancelled || !pick.path) return;
      const rep = await api.importMany(pick.path, true);
      await refreshProjects();
      if (rep.projects[0]) selectProject(rep.projects[0]);
      notify(`${rep.projects.length} proje içe aktarıldı.`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Klasör içe aktarılamadı.", "error");
    }
  };

  const handleSaveToLibrary = async () => {
    if (!detail || !selectedPhotoSpec) return;
    try {
      const res = await api.savePhotoToLibrary(detail.name, selectedPhotoSpec.id, {
        category: "products",
        name: selectedPhotoSpec.name || selectedPhotoSpec.id,
        use_final: Boolean(selectedPhotoView?.final_url),
      });
      notify(`Kütüphaneye kaydedildi: @${res.asset.id}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Kütüphaneye kaydedilemedi.", "error");
    }
  };

  const handleVisionQc = async () => {
    if (!detail || !selectedPhotoSpec || !selectedPhotoView?.target) return;
    if (!aiStatus?.ready) {
      openSettings("ai");
      return;
    }
    setQcBusy(true);
    try {
      const res = await api.aiVisionQc({
        image_paths: [selectedPhotoView.target],
        target_prompt: selectedPhotoSpec.prompt,
        project: detail.name,
      });
      setQcResult(res);
    } catch (e) {
      notify(e instanceof Error ? e.message : "AI Görsel QC başarısız.", "error");
    } finally {
      setQcBusy(false);
    }
  };

  const refreshActiveItemHistory = useCallback(async () => {
    if (!detail) {
      setPhotoHistory([]);
      setShotHistory([]);
      return;
    }
    try {
      if (kind === "photo" && selectedPhotoSpec) {
        const res = await api.photoHistory(detail.name, selectedPhotoSpec.id);
        setPhotoHistory(res.history ?? []);
      } else if (kind === "shot" && selectedShotSpec) {
        const res = await api.shotHistory(detail.name, selectedShotSpec.id);
        setShotHistory(res.history ?? []);
      } else {
        setPhotoHistory([]);
        setShotHistory([]);
      }
    } catch {
      /* geçmiş boş olabilir */
    }
  }, [detail, kind, selectedPhotoSpec, selectedShotSpec]);

  useEffect(() => {
    void refreshActiveItemHistory();
  }, [refreshActiveItemHistory]);

  const openHistory = async (open: boolean) => {
    setHistoryOpen(open);
    if (open) await refreshActiveItemHistory();
  };

  const pendingRendersCount = (detail?.renders ?? []).filter((r) => r.state === "pending").length;
  const pendingPhotosCount = (detail?.photos ?? []).filter((p) => p.state === "pending").length;
  const pendingShotsCount = (detail?.shots ?? []).filter((s) => s.state === "pending").length;
  const currentPending =
    kind === "photo" ? pendingPhotosCount : kind === "render" ? pendingRendersCount : pendingShotsCount;
  const multiStagePending =
    [pendingRendersCount > 0, pendingPhotosCount > 0, pendingShotsCount > 0].filter(Boolean).length >= 2;

  const activePhotoImgUrl =
    previewDraftUrl ||
    (!showRaw && selectedPhotoView?.final_url ? selectedPhotoView.final_url : selectedPhotoView?.url) ||
    null;

  const runningJob = jobs.find((j) => j.state === "running") ?? null;
  const runningJobForProject =
    runningJob &&
    detail &&
    (runningJob.project === detail.name || runningJob.projects?.includes(detail.name))
      ? runningJob
      : null;

  const filteredRenders = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    return renders.filter((r) => {
      if (itemFilter === "fresh" && r.state !== "fresh") return false;
      if (itemFilter === "pending" && r.state === "fresh") return false;
      if (!q) return true;
      const passLabel = RENDER_PASS_LABELS[r.pass] ?? r.pass;
      return `${r.id} ${r.scene} ${passLabel} ${r.target}`.toLowerCase().includes(q);
    });
  }, [renders, itemQuery, itemFilter]);

  const filteredPhotos = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    return photos.filter((p) => {
      const v = photoViews.get(p.id);
      if (itemFilter === "fresh" && v?.state !== "fresh") return false;
      if (itemFilter === "pending" && v?.state === "fresh") return false;
      if (!q) return true;
      return `${p.name ?? ""} ${p.id} ${p.prompt ?? ""}`.toLowerCase().includes(q);
    });
  }, [photos, photoViews, itemQuery, itemFilter]);

  const filteredShots = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    return shots.filter((s) => {
      const v = shotViews.get(s.id);
      if (itemFilter === "fresh" && v?.state !== "fresh") return false;
      if (itemFilter === "pending" && v?.state === "fresh") return false;
      if (!q) return true;
      return `${s.name ?? ""} ${s.id} ${s.prompt ?? ""}`.toLowerCase().includes(q);
    });
  }, [shots, shotViews, itemQuery, itemFilter]);

  const photoGalleryItems = useMemo<LightboxMediaItem[]>(() => {
    if (!detail) return [];
    const out: LightboxMediaItem[] = [];
    for (const p of photos) {
      const v = photoViews.get(p.id);
      const url = v?.final_url || v?.url;
      if (!url) continue;
      out.push({
        url,
        kind: "image",
        title: p.name || p.id,
        subtitle: `${detail.name} · ${detail.photo_model?.name || detail.project?.model || ""}`,
        prompt: p.prompt,
        project: detail.name,
        relPath: v?.target,
        model: detail.photo_model?.name || detail.project?.model,
        dimensions: detail.project ? `${detail.project.width}×${detail.project.height}` : undefined,
        seed: p.seed,
      });
    }
    return out;
  }, [detail, photos, photoViews]);

  const activeMediaForCompare = useMemo<LightboxMediaItem | null>(() => {
    if (!detail) return null;
    if (kind === "photo" && selectedPhotoSpec && activePhotoImgUrl) {
      return {
        url: activePhotoImgUrl,
        kind: "image",
        title: selectedPhotoSpec.name || selectedPhotoSpec.id,
        subtitle: `${detail.name} · ${detail.photo_model?.name || detail.project?.model || ""}`,
        prompt: selectedPhotoSpec.prompt,
        project: detail.name,
        relPath: selectedPhotoView?.target,
        model: detail.photo_model?.name || detail.project?.model,
        dimensions: detail.project ? `${detail.project.width}×${detail.project.height}` : undefined,
        seed: selectedPhotoSpec.seed,
      };
    }
    if (kind === "shot" && selectedShotSpec && selectedShotView?.output?.url) {
      return {
        url: selectedShotView.output.url,
        kind: "video",
        title: selectedShotSpec.name || selectedShotSpec.id,
        subtitle: `${detail.name} · ${detail.model?.display_name || detail.project?.model || ""}`,
        prompt: selectedShotSpec.prompt,
        project: detail.name,
        relPath: `05_outputs/render/${selectedShotSpec.id}.mp4`,
        model: detail.model?.display_name || detail.project?.model,
        fps: detail.model?.constraints?.fps ?? 24,
      };
    }
    if (kind === "render" && selectedRender?.url) {
      return {
        url: selectedRender.url,
        kind: "image",
        title: `${RENDER_PASS_LABELS[selectedRender.pass] ?? selectedRender.pass} · ${selectedRender.id}`,
        subtitle: `${detail.name} · ${selectedRender.scene}`,
        project: detail.name,
        relPath: selectedRender.target,
      };
    }
    return null;
  }, [detail, kind, selectedPhotoSpec, selectedPhotoView, activePhotoImgUrl, selectedShotSpec, selectedShotView, selectedRender]);

  const openPhotoInLightbox = (photoId?: string) => {
    if (!detail) return;
    if (previewDraftUrl && (!photoId || photoId === selectedPhotoSpec?.id)) {
      openLightbox(
        [
          {
            url: previewDraftUrl,
            kind: "image",
            title: `${selectedPhotoSpec?.name || selectedPhotoSpec?.id || "Taslak"} (Taslak)`,
            subtitle: detail.name,
            prompt: selectedPhotoSpec?.prompt,
            project: detail.name,
          },
        ],
        0,
      );
      return;
    }
    const targetId = photoId || selectedPhotoSpec?.id;
    const idx = photoGalleryItems.findIndex(
      (g) => g.relPath === photoViews.get(targetId || "")?.target || g.title === targetId,
    );
    if (photoGalleryItems.length > 0) {
      openLightbox(photoGalleryItems, Math.max(0, idx));
    }
  };

  const toggleLeftCollapsed = () => {
    setLeftCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("studio_left_collapsed", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const startRightResize = (e: React.MouseEvent) => {
    e.preventDefault();
    dragResizeRef.current = { startX: e.clientX, startW: rightWidth };
    const onMove = (ev: MouseEvent) => {
      if (!dragResizeRef.current) return;
      const dx = dragResizeRef.current.startX - ev.clientX;
      const nextW = Math.max(340, Math.min(560, dragResizeRef.current.startW + dx));
      setRightWidth(nextW);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      if (dragResizeRef.current) {
        try {
          setRightWidth((cur) => {
            localStorage.setItem("studio_right_w", String(cur));
            return cur;
          });
        } catch {
          /* ignore */
        }
        dragResizeRef.current = null;
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const applyMediaToShot = useCallback(
    (
      prev: Shot,
      relPath: string,
      isVid: boolean,
      preferredHandle?: string,
    ): { next: Shot; slotLabel: string; duplicate?: boolean } => {
      if (isVid) {
        return { next: { ...prev, control: relPath }, slotLabel: "kontrol videosu" };
      }
      if (prev.mode === "ref" || prev.mode === "control") {
        const res = addShotRef(prev, relPath, preferredHandle);
        if (res.duplicate) {
          return {
            next: prev,
            slotLabel: res.limitReached ? "referans (en fazla 9)" : `referans (${res.handle} zaten ekli)`,
            duplicate: true,
          };
        }
        const num = shotRefNumber(res.tag);
        return {
          next: res.next,
          slotLabel:
            detail?.model?.id === "minimax_h3"
              ? `Referans (${res.handle})`
              : `Referans #${num}`,
        };
      }
      if (prev.mode === "l2v") {
        return { next: { ...prev, last: relPath }, slotLabel: "son kare" };
      }
      if (prev.mode === "flf2v" && prev.first && !prev.first.endsWith("/first_frame.png") && !prev.last) {
        return { next: { ...prev, last: relPath }, slotLabel: "son kare" };
      }
      return { next: { ...prev, first: relPath }, slotLabel: "ilk kare" };
    },
    [detail?.model?.id],
  );

  const attachPathToActiveItem = useCallback(
    (relPath: string, label: string, preferredHandle?: string) => {
      if (kind === "photo" && selectedPhotoSpec) {
        const preview = addPhotoRef(selectedPhotoSpec, relPath, preferredHandle);
        if (!preview.duplicate) {
          handlePatchPhoto(selectedPhotoSpec.id, (prev) => addPhotoRef(prev, relPath, preferredHandle).next);
        }
        notify(
          preview.duplicate
            ? `"${label}" zaten aktif fotoğrafta ekli (${preview.handle}).`
            : `"${label}" aktif fotoğrafa referans (${preview.handle}) olarak eklendi.`,
          preview.duplicate ? "info" : "success",
        );
      } else if (kind === "shot" && selectedShotSpec) {
        const isVid = /\.(mp4|mov|webm)$/i.test(relPath);
        const preview = applyMediaToShot(selectedShotSpec, relPath, isVid, preferredHandle);
        handlePatchShot(selectedShotSpec.id, (prev) => applyMediaToShot(prev, relPath, isVid, preferredHandle).next);
        notify(
          preview.duplicate
            ? `"${label}" ${preview.slotLabel}.`
            : `"${label}" → ${preview.slotLabel} olarak eklendi.`,
          preview.duplicate ? "info" : "success",
        );
      }
    },
    [kind, selectedPhotoSpec, selectedShotSpec, handlePatchPhoto, handlePatchShot, applyMediaToShot, notify],
  );

  const handleStageDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setStageDropHover(false);
    if (!detail) return;

    const internal = getDragMedia(e);
    if (internal) {
      try {
        const targetDir = internal.mediaKind === "video" ? "control" : "references";
        if (internal.source === "library") {
          const copied = await api.libraryUseInProject(internal.assetId, internal.refId, detail.name, targetDir);
          await loadDetail(detail.name, { preserveDraft: true });
          attachPathToActiveItem(copied.path, internal.label);
        } else if (internal.source === "project") {
          if (internal.project === detail.name) {
            attachPathToActiveItem(internal.relPath, internal.label);
          } else {
            const copied = await api.copyAssetFromProject(detail.name, {
              source_project: internal.project,
              rel_path: internal.relPath,
              kind: targetDir,
            });
            await loadDetail(detail.name, { preserveDraft: true });
            attachPathToActiveItem(copied.path, internal.label);
          }
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : "Bırakılan medya eklenemedi.", "error");
      }
      return;
    }

    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) {
      try {
        for (const f of files) {
          const isVid = f.type.startsWith("video/") || /\.(mp4|mov|webm)$/i.test(f.name);
          const up = await api.upload(detail.name, isVid ? "control" : "references", f);
          attachPathToActiveItem(up.path, up.name);
        }
        await loadDetail(detail.name, { preserveDraft: true });
      } catch (err) {
        notify(err instanceof Error ? err.message : "Dosya yüklenemedi.", "error");
      }
    }
  };

  const handleLeftLibAttachActive = async (asset: LibraryAsset, ref: LibraryRef) => {
    if (!detail) return;
    const isRefShot = kind === "shot" && (selectedShotSpec?.mode === "ref" || selectedShotSpec?.mode === "control");
    const destKind = ref.kind === "video" ? "control" : kind === "shot" && !isRefShot ? "keyframes" : "references";
    try {
      const copied = await api.libraryUseInProject(asset.id, ref.id, detail.name, destKind);
      await loadDetail(detail.name, { preserveDraft: true });
      attachPathToActiveItem(copied.path, `${asset.name} (${ref.slot || ref.file})`, asset.name);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Varlık eklenemedi.", "error");
    }
  };

  const handleLeftLibCreateItem = async (asset: LibraryAsset, ref: LibraryRef) => {
    if (!detail) return;
    if (dirty) {
      const ok = await saveDraft();
      if (!ok) return;
    }
    try {
      if (kind === "photo") {
        const copied = await api.libraryUseInProject(asset.id, ref.id, detail.name, "references");
        const created = await api.addPhoto(detail.name, {
          name: `${asset.name} (${ref.slot || "Sahne"})`,
          refs: [copied.path],
          prompt: `Natural editorial Scandinavian studio photograph featuring <ref_image_0> (${asset.name}) in soft diffused daylight with authentic surface textures.`,
          variant: "distilled",
          megapixels: 1.5,
        });
        await loadDetail(detail.name);
        setSelectedId(created.photo.id);
        notify(`Yeni kare açıldı ve "${asset.name}" bağlandı.`, "success");
      } else {
        const isVid = ref.kind === "video";
        const copied = await api.libraryUseInProject(
          asset.id,
          ref.id,
          detail.name,
          isVid ? "control" : "keyframes",
        );
        const created = await api.addShot(detail.name, {
          name: `${asset.name}`,
          mode: detail.model?.modes?.[0] ?? "i2v",
          ...(isVid ? { control: copied.path } : { first: copied.path }),
          prompt: `Slow smooth editorial camera dolly-in with natural daylight featuring ${asset.name}.`,
        });
        setDetail(created.detail);
        setDraftProject(created.detail.project ? structuredClone(created.detail.project) : null);
        setDirty(false);
        setKind("shot");
        setSelectedId(created.shot.id);
        notify(`Yeni video sahnesi açıldı ve "${asset.name}" bağlandı.`, "success");
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Yeni kare oluşturulamadı.", "error");
    }
  };

  const resolveDropToProjectPath = async (
    e: React.DragEvent,
    defaultDir: "references" | "keyframes" | "control",
  ): Promise<{ path: string; label: string; isVideo: boolean } | null> => {
    if (!detail) return null;
    const internal = getDragMedia(e);
    if (internal) {
      const isVideo = internal.mediaKind === "video";
      const dest = isVideo ? "control" : defaultDir;
      if (internal.source === "library") {
        const copied = await api.libraryUseInProject(internal.assetId, internal.refId, detail.name, dest);
        await loadDetail(detail.name, { preserveDraft: true });
        return { path: copied.path, label: internal.label, isVideo };
      }
      if (internal.source === "project") {
        if (internal.project === detail.name) {
          return { path: internal.relPath, label: internal.label, isVideo };
        }
        const copied = await api.copyAssetFromProject(detail.name, {
          source_project: internal.project,
          rel_path: internal.relPath,
          kind: dest,
        });
        await loadDetail(detail.name, { preserveDraft: true });
        return { path: copied.path, label: internal.label, isVideo };
      }
    }
    const f = e.dataTransfer.files?.[0];
    if (f) {
      const isVideo = f.type.startsWith("video/") || /\.(mp4|mov|webm)$/i.test(f.name);
      const up = await api.upload(detail.name, isVideo ? "control" : defaultDir, f);
      await loadDetail(detail.name, { preserveDraft: true });
      return { path: up.path, label: up.name, isVideo };
    }
    return null;
  };

  const handleDropOnPhotoCard = async (photoId: string, photoLabel: string, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setRailDropTarget(null);
    try {
      const res = await resolveDropToProjectPath(e, "references");
      if (!res) return;
      handlePatchPhoto(photoId, (prev) => addPhotoRef(prev, res.path).next);
      setSelectedId(photoId);
      notify(`"${res.label}" → "${photoLabel}" karesine referans eklendi.`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Referans kareye eklenemedi.", "error");
    }
  };

  const handleDropOnShotRow = async (shotId: string, shotLabel: string, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setRailDropTarget(null);
    const targetShot = shots.find((s) => s.id === shotId);
    const isRefMode = targetShot?.mode === "ref" || targetShot?.mode === "control";
    try {
      const res = await resolveDropToProjectPath(e, isRefMode ? "references" : "keyframes");
      if (!res) return;
      const preview = targetShot ? applyMediaToShot(targetShot, res.path, res.isVideo) : null;
      handlePatchShot(shotId, (prev) => applyMediaToShot(prev, res.path, res.isVideo).next);
      setSelectedId(shotId);
      notify(
        preview?.duplicate
          ? `"${res.label}" zaten "${shotLabel}" sahnesinde ekli.`
          : `"${res.label}" → "${shotLabel}" (${preview?.slotLabel || "girdi"}) eklendi.`,
        preview?.duplicate ? "info" : "success",
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Medya sahneye eklenemedi.", "error");
    }
  };

  const handleDropCreateNewItem = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setRailDropTarget(null);
    if (!detail) return;
    if (dirty) {
      const ok = await saveDraft();
      if (!ok) return;
    }
    try {
      const res = await resolveDropToProjectPath(e, kind === "shot" ? "keyframes" : "references");
      if (!res) return;
      if (kind === "photo") {
        const created = await api.addPhoto(detail.name, {
          name: res.label,
          refs: [res.path],
          prompt: `Natural editorial Scandinavian studio photograph featuring <ref_image_0> (${res.label}) in soft diffused daylight with authentic surface textures.`,
          variant: "distilled",
          megapixels: 1.5,
        });
        await loadDetail(detail.name);
        setSelectedId(created.photo.id);
        notify(`Yeni fotoğraf karesi oluşturuldu: ${res.label}`, "success");
      } else {
        const created = await api.addShot(detail.name, {
          name: res.label,
          mode: detail.model?.modes?.[0] ?? "i2v",
          ...(res.isVideo ? { control: res.path } : { first: res.path }),
          prompt: `Slow smooth editorial camera dolly-in with natural daylight.`,
        });
        setDetail(created.detail);
        setDraftProject(created.detail.project ? structuredClone(created.detail.project) : null);
        setDirty(false);
        setKind("shot");
        setSelectedId(created.shot.id);
        notify(`Yeni video sahnesi oluşturuldu: ${res.label}`, "success");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Bırakılan varlıktan yeni kare açılamadı.", "error");
    }
  };

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      {/* Sol Proje ve Sahne Menüsü (Daraltılabilir) */}
      <aside
        aria-label="Projeler ve sahneler"
        className={cn(
          "flex h-full shrink-0 flex-col border-r border-border bg-sidebar transition-[width] duration-200",
          leftCollapsed ? "w-[56px]" : "w-[260px]",
        )}
      >
        {leftCollapsed ? (
          <div className="flex flex-1 flex-col items-center gap-2 py-2.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title="Sol menüyü genişlet"
              aria-label="Sol menüyü genişlet"
              onClick={toggleLeftCollapsed}
            >
              <PanelLeftOpen className="size-4" aria-hidden="true" />
            </Button>
            {detail && (
              <>
                <Button
                  type="button"
                  variant={kind === "photo" ? "secondary" : "ghost"}
                  size="icon-sm"
                  title={`Fotoğraflar (${photos.length})`}
                  onClick={() => {
                    setKind("photo");
                    setSelectedId(photos[0]?.id ?? "");
                  }}
                >
                  <ImageIcon className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant={kind === "shot" ? "secondary" : "ghost"}
                  size="icon-sm"
                  title={`Videolar (${shots.length})`}
                  onClick={() => {
                    setKind("shot");
                    setSelectedId(shots[0]?.id ?? "");
                  }}
                >
                  <Film className="size-4" aria-hidden="true" />
                </Button>
                {renders.length > 0 && (
                  <Button
                    type="button"
                    variant={kind === "render" ? "secondary" : "ghost"}
                    size="icon-sm"
                    title={`3D/Maske (${renders.length})`}
                    onClick={() => {
                      setKind("render");
                      setSelectedId(renders[0]?.id ?? "");
                    }}
                  >
                    <Box className="size-4" aria-hidden="true" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant={leftLibOpen ? "secondary" : "ghost"}
                  size="icon-sm"
                  title="Kütüphane & Medya Havuzu (Ctrl+B)"
                  onClick={() => setLeftLibOpen((v) => !v)}
                >
                  <Library className="size-4 text-primary" aria-hidden="true" />
                </Button>
              </>
            )}
            <div className="mt-auto flex flex-col items-center gap-1.5">
              {detail && kind !== "render" && (
                <Button
                  type="button"
                  variant="secondary"
                  size="icon-sm"
                  title={kind === "photo" ? "Yeni Fotoğraf" : "Yeni Video"}
                  onClick={handleAddItem}
                >
                  <Plus className="size-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        ) : (
        <>
        <div className="flex items-center gap-1.5 border-b border-border/80 p-2.5">
          <div className="min-w-0 flex-1">
            <VisualProjectSwitcher
              projects={projects}
              activeProject={activeProject}
              detail={detail}
              onSelectProject={handleSelectProjectSafe}
              onOpenGallery={() => setSection("projects")}
              onNewProject={() => setNewOpen(true)}
              onImportFolder={handleImportFolder}
              onDuplicateActive={() => {
                if (!detail) return;
                setDupName(`${detail.name}_kopya`);
                setDupOpen(true);
              }}
              onArchiveActive={handleArchiveProject}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title="Sol menüyü daralt"
            aria-label="Sol menüyü daralt"
            onClick={toggleLeftCollapsed}
            className="shrink-0"
          >
            <PanelLeftClose className="size-4 text-muted-foreground" aria-hidden="true" />
          </Button>
        </div>

        {/* Sahne Türü + Medya Havuzu + Arama (Tekrarsız Sade Başlık) */}
        {detail && (
          <div className="flex flex-col gap-2 border-b border-border/80 px-2.5 py-2">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex flex-1 items-center gap-0.5 rounded-xl border border-white/[0.08] bg-black/45 p-0.5 shadow-[inset_0_1px_2px_rgba(0,0,0,0.55)]">
                <button
                  type="button"
                  onClick={() => {
                    setKind("photo");
                    if (photos[0]) setSelectedId(photos[0].id);
                    else setSelectedId("");
                  }}
                  className={cn(
                    "inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-lg border border-transparent px-1.5 text-xs font-medium whitespace-nowrap transition-all",
                    kind === "photo"
                      ? "border-white/[0.14] bg-gradient-to-b from-white/[0.14] to-white/[0.06] text-foreground shadow-[0_2px_6px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)]"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <ImageIcon className={cn("size-3.5 shrink-0", kind === "photo" && "text-primary")} aria-hidden="true" />
                  <span>{renders.length > 0 ? "Foto" : "Fotoğraflar"}</span>
                  <span className="font-mono text-[11px] opacity-75 tabular-nums">{photos.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setKind("shot");
                    if (shots[0]) setSelectedId(shots[0].id);
                    else setSelectedId("");
                  }}
                  className={cn(
                    "inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-lg border border-transparent px-1.5 text-xs font-medium whitespace-nowrap transition-all",
                    kind === "shot"
                      ? "border-white/[0.14] bg-gradient-to-b from-white/[0.14] to-white/[0.06] text-foreground shadow-[0_2px_6px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)]"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Film className={cn("size-3.5 shrink-0", kind === "shot" && "text-primary")} aria-hidden="true" />
                  <span>{renders.length > 0 ? "Video" : "Videolar"}</span>
                  <span className="font-mono text-[11px] opacity-75 tabular-nums">{shots.length}</span>
                </button>
                {renders.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setKind("render");
                      if (renders[0]) setSelectedId(renders[0].id);
                      else setSelectedId("");
                    }}
                    className={cn(
                      "inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-lg border border-transparent px-1.5 text-xs font-medium whitespace-nowrap transition-all",
                      kind === "render"
                        ? "border-white/[0.14] bg-gradient-to-b from-white/[0.14] to-white/[0.06] text-foreground shadow-[0_2px_6px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)]"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Box className={cn("size-3.5 shrink-0", kind === "render" && "text-primary")} aria-hidden="true" />
                    <span>3D/Maske</span>
                    <span className="font-mono text-[11px] opacity-75 tabular-nums">{renders.length}</span>
                  </button>
                )}
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                title={itemLayout === "list" ? "Kompakt ızgara görünümü" : "Okunaklı kart görünümü"}
                aria-label="Görünümü değiştir"
                onClick={() => setItemLayout((m) => (m === "grid" ? "list" : "grid"))}
              >
                {itemLayout === "grid" ? (
                  <List className="size-3.5" aria-hidden="true" />
                ) : (
                  <LayoutGrid className="size-3.5" aria-hidden="true" />
                )}
              </Button>
            </div>

            {/* Medya & Kütüphane Havuzu Açma Çubuğu */}
            <button
              type="button"
              aria-pressed={leftLibOpen}
              title="Kütüphane, proje dosyaları ve yükleme panelini aç/kapat (Ctrl+B)"
              onClick={() => setLeftLibOpen((v) => !v)}
              className={cn(
                "studio-card-interactive flex h-8 w-full items-center justify-between rounded-xl border px-3 text-xs font-medium",
                leftLibOpen
                  ? "border-primary bg-accent text-foreground shadow-xs"
                  : "border-border bg-card text-foreground/90 hover:border-input hover:bg-accent/40",
              )}
            >
              <span className="inline-flex items-center gap-2">
                <Library className="size-3.5 text-primary" aria-hidden="true" />
                <span>Kütüphane & Medya Ekle</span>
              </span>
              <span className="text-xs text-muted-foreground">{leftLibOpen ? "Açık" : "Aç"}</span>
            </button>

            {(photos.length > 5 || shots.length > 5 || renders.length > 5) && (
              <div className="flex items-center gap-1.5">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={itemQuery}
                    onChange={(e) => setItemQuery(e.target.value)}
                    placeholder="Sahne ara…"
                    className="h-7.5 bg-card pl-7 text-xs"
                  />
                </div>
                <div className="flex shrink-0 items-center rounded-lg border border-white/[0.08] bg-black/45 p-0.5 text-[10px]">
                  {(
                    [
                      ["all", "Tümü"],
                      ["fresh", "Hazır"],
                      ["pending", "Bekleyen"],
                    ] as const
                  ).map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setItemFilter(id)}
                      className={cn(
                        "rounded-md border border-transparent px-1.5 py-0.5 font-medium transition-all",
                        itemFilter === id
                          ? "border-white/[0.13] bg-white/[0.11] text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sahneler: Ferah Hikâye Kartları (Varsayılan) veya Izgara */}
        <ScrollArea className="min-h-0 flex-1">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
              <Loader2 className="mr-2 size-3.5 animate-spin" aria-hidden="true" />
              Yükleniyor…
            </div>
          ) : !detail ? (
            <div className="p-5 text-center text-xs text-muted-foreground">
              Yukarıdan bir proje seçin veya yeni proje oluşturun.
            </div>
          ) : kind === "photo" ? (
            photos.length === 0 ? (
              <div className="flex flex-col items-center gap-2.5 p-6 text-center">
                <p className="text-xs text-muted-foreground">Henüz fotoğraf sahnesi yok.</p>
                <Button type="button" size="sm" variant="secondary" onClick={handleAddItem}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>İlk Sahneyi Ekle</span>
                </Button>
              </div>
            ) : itemLayout === "grid" ? (
              <div className="grid grid-cols-2 gap-1.5 p-2.5">
                {filteredPhotos.map((p) => {
                  const v = photoViews.get(p.id);
                  const active = selectedId === p.id;
                  const thumb = v?.final_url || v?.url;
                  const fallbackRefUrl = !thumb ? v?.inputs?.find((inp) => inp.url)?.url : null;
                  return (
                    <div
                      key={p.id}
                      draggable={Boolean(thumb && v?.target)}
                      onDragStart={(e) => {
                        if (!thumb || !v?.target) return;
                        setDragMedia(e, {
                          source: "project",
                          project: detail.name,
                          relPath: v.target,
                          label: p.name || p.id,
                          url: thumb,
                          mediaKind: "image",
                          itemId: p.id,
                          itemKind: "photo",
                        });
                      }}
                      onDragOver={(e) => {
                        if (!isMediaDragEvent(e)) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "copy";
                        if (railDropTarget !== `photo:${p.id}`) setRailDropTarget(`photo:${p.id}`);
                      }}
                      onDragLeave={() => {
                        if (railDropTarget === `photo:${p.id}`) setRailDropTarget(null);
                      }}
                      onDrop={(e) => handleDropOnPhotoCard(p.id, p.name || p.id, e)}
                      className={cn(
                        "group relative flex flex-col overflow-hidden rounded-xl border transition-all",
                        railDropTarget === `photo:${p.id}`
                          ? "studio-drop-active scale-[1.01]"
                          : active
                            ? "border-primary bg-accent/80 shadow-sm"
                            : "border-border bg-card/70 hover:border-input hover:bg-card",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(p.id);
                          setPreviewDraftUrl(null);
                          setQcResult(null);
                        }}
                        onDoubleClick={() => thumb && openPhotoInLightbox(p.id)}
                        className="relative aspect-[4/3] w-full overflow-hidden bg-background text-left"
                      >
                        {thumb ? (
                          <img src={thumb} alt="" loading="lazy" className="size-full object-cover" />
                        ) : fallbackRefUrl ? (
                          <img src={fallbackRefUrl} alt="" loading="lazy" className="size-full object-cover opacity-45" />
                        ) : (
                          <div className="flex size-full items-center justify-center bg-muted/40 text-muted-foreground">
                            <ImageIcon className="size-4 opacity-50" />
                          </div>
                        )}
                        <span className="absolute top-1.5 left-1.5 flex size-4 items-center justify-center rounded-full bg-black/75">
                          {v?.state === "fresh" ? (
                            <CheckCircle2 className="size-2.5 text-status-ready" />
                          ) : v?.state === "missing_input" ? (
                            <AlertCircle className="size-2.5 text-status-error" />
                          ) : (
                            <Clock className="size-2.5 text-status-working" />
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(p.id);
                          setPreviewDraftUrl(null);
                          setQcResult(null);
                        }}
                        className="line-clamp-2 px-2 py-1.5 text-left text-[11px] font-medium leading-snug text-foreground"
                      >
                        {p.name || p.id}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <ul className="flex flex-col gap-1.5 p-2.5">
                {filteredPhotos.map((p, idx) => {
                  const v = photoViews.get(p.id);
                  const active = selectedId === p.id;
                  const thumb = v?.final_url || v?.url;
                  const fallbackRefUrl = !thumb ? v?.inputs?.find((inp) => inp.url)?.url : null;
                  const refCount = p.refs?.length ?? 0;
                  const linkedRenders = linkedRendersByPhotoId.get(p.id) ?? [];
                  return (
                    <li
                      key={p.id}
                      draggable={Boolean(thumb && v?.target)}
                      onDragStart={(e) => {
                        if (!thumb || !v?.target) return;
                        setDragMedia(e, {
                          source: "project",
                          project: detail.name,
                          relPath: v.target,
                          label: p.name || p.id,
                          url: thumb,
                          mediaKind: "image",
                          itemId: p.id,
                          itemKind: "photo",
                        });
                      }}
                      onDragOver={(e) => {
                        if (!isMediaDragEvent(e)) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "copy";
                        if (railDropTarget !== `photo:${p.id}`) setRailDropTarget(`photo:${p.id}`);
                      }}
                      onDragLeave={() => {
                        if (railDropTarget === `photo:${p.id}`) setRailDropTarget(null);
                      }}
                      onDrop={(e) => handleDropOnPhotoCard(p.id, p.name || p.id, e)}
                      className={cn(
                        "group relative flex items-center overflow-hidden rounded-xl border transition-all",
                        railDropTarget === `photo:${p.id}`
                          ? "studio-drop-active"
                          : active
                            ? "border-primary bg-accent text-foreground shadow-sm"
                            : "border-border/60 bg-card/55 hover:border-border hover:bg-card",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(p.id);
                          setPreviewDraftUrl(null);
                          setQcResult(null);
                        }}
                        onDoubleClick={() => thumb && openPhotoInLightbox(p.id)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 p-2 pr-7 text-left"
                      >
                        <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-border/80 bg-black">
                          {thumb ? (
                            <img src={thumb} alt="" loading="lazy" className="size-full object-cover" />
                          ) : fallbackRefUrl ? (
                            <img src={fallbackRefUrl} alt="" loading="lazy" className="size-full object-cover opacity-45" />
                          ) : (
                            <div className="flex size-full items-center justify-center bg-muted/40 font-mono text-[10px] text-muted-foreground">
                              {String(idx + 1).padStart(2, "0")}
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="line-clamp-2 text-xs font-medium leading-snug text-foreground">
                            {p.name || p.id}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                            {v?.state === "fresh" ? (
                              <span className="inline-flex items-center gap-1 text-status-ready">
                                <CheckCircle2 className="size-3 shrink-0" />
                                <span>Hazır</span>
                              </span>
                            ) : v?.state === "missing_input" ? (
                              <span className="inline-flex items-center gap-1 text-status-error">
                                <AlertCircle className="size-3 shrink-0" />
                                <span>Eksik girdi</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-muted-foreground">
                                <Clock className="size-3 shrink-0 text-status-working" />
                                <span>Bekliyor</span>
                              </span>
                            )}
                            {refCount > 0 && <span>· {refCount} ref</span>}
                          </div>
                          {linkedRenders.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {linkedRenders.map((r) => (
                                <button
                                  key={r.id}
                                  type="button"
                                  title={`${RENDER_PASS_LABELS[r.pass] ?? r.pass}: ${r.id} (${r.state === "fresh" ? "Hazır" : "Bekliyor"})`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setKind("render");
                                    setSelectedId(r.id);
                                  }}
                                  className="inline-flex max-w-full items-center gap-1 rounded border border-border/70 bg-background/70 px-1.5 py-0.5 text-[9.5px] text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground"
                                >
                                  <span
                                    className={cn(
                                      "size-1.5 shrink-0 rounded-full",
                                      r.state === "fresh" ? "bg-status-ready" : "bg-status-working",
                                    )}
                                  />
                                  <span className="truncate font-mono">
                                    {RENDER_PASS_LABELS[r.pass] ?? r.pass}: {r.id}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Sil: ${p.name || p.id}`}
                        onClick={() => handleDeleteItem("photo", p.id)}
                        className="absolute right-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <Trash2 className="size-3 text-muted-foreground hover:text-status-error" aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )
          ) : kind === "render" ? (
            renders.length === 0 ? (
              <div className="flex flex-col items-center gap-2.5 p-6 text-center">
                <p className="text-xs text-muted-foreground">Bu projede 3D sahne veya maske yok.</p>
                <Button type="button" size="sm" variant="secondary" onClick={() => setBlenderOpen(true)}>
                  <Box className="size-3.5" aria-hidden="true" />
                  <span>3D / Blender Araçları</span>
                </Button>
              </div>
            ) : (
              <ul className="flex flex-col gap-1.5 p-2.5">
                {filteredRenders.map((r) => {
                  const active = selectedId === r.id;
                  const usedBy = photosByRenderId.get(r.id) ?? [];
                  const passLabel = RENDER_PASS_LABELS[r.pass] ?? r.pass;
                  return (
                    <li
                      key={r.id}
                      className={cn(
                        "group relative flex items-center overflow-hidden rounded-xl border transition-all",
                        active
                          ? "border-primary bg-accent text-foreground shadow-sm"
                          : "border-border/60 bg-card/55 hover:border-border hover:bg-card",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(r.id)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 p-2 text-left"
                      >
                        <div className="relative flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/80 bg-black">
                          {r.url ? (
                            <img src={r.url} alt="" loading="lazy" className="size-full object-cover" />
                          ) : (
                            <Box className="size-4 text-muted-foreground" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-mono text-xs font-medium text-foreground">
                            {r.id}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                            <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground/85">
                              {passLabel}
                            </span>
                            {r.state === "fresh" ? (
                              <span className="inline-flex items-center gap-1 text-status-ready">
                                <CheckCircle2 className="size-3 shrink-0" />
                                <span>Hazır</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-muted-foreground">
                                <Clock className="size-3 shrink-0 text-status-working" />
                                <span>Bekliyor</span>
                              </span>
                            )}
                            {usedBy.length > 0 && <span>· {usedBy.length} kare</span>}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )
          ) : shots.length === 0 ? (
            <div className="flex flex-col items-center gap-2.5 p-6 text-center">
              <p className="text-xs text-muted-foreground">
                Henüz video sahnesi yok
                {detail.model?.display_name ? ` (${detail.model.display_name})` : ""}.
              </p>
              <Button type="button" size="sm" variant="secondary" onClick={handleAddItem}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span>
                  İlk Video Sahnesini Ekle
                  {detail.model?.display_name ? ` · ${detail.model.display_name}` : ""}
                </span>
              </Button>
            </div>
          ) : (
            <ul className="flex flex-col gap-1.5 p-2.5">
              {filteredShots.map((s) => {
                const v = shotViews.get(s.id);
                const active = selectedId === s.id;
                const firstUrl = v?.inputs?.first?.url ?? null;
                return (
                  <li
                    key={s.id}
                    draggable={Boolean(v?.output?.url)}
                    onDragStart={(e) => {
                      if (!v?.output?.url) return;
                      setDragMedia(e, {
                        source: "project",
                        project: detail.name,
                        relPath: `05_outputs/render/${s.id}.mp4`,
                        label: s.name || s.id,
                        url: v.output.url,
                        mediaKind: "video",
                        itemId: s.id,
                        itemKind: "shot",
                      });
                    }}
                    onDragOver={(e) => {
                      if (!isMediaDragEvent(e)) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "copy";
                      if (railDropTarget !== `shot:${s.id}`) setRailDropTarget(`shot:${s.id}`);
                    }}
                    onDragLeave={() => {
                      if (railDropTarget === `shot:${s.id}`) setRailDropTarget(null);
                    }}
                    onDrop={(e) => handleDropOnShotRow(s.id, s.name || s.id, e)}
                    className={cn(
                      "group relative flex items-center overflow-hidden rounded-xl border transition-all",
                      railDropTarget === `shot:${s.id}`
                        ? "studio-drop-active"
                        : active
                          ? "border-primary bg-accent text-foreground shadow-sm"
                          : "border-border/60 bg-card/55 hover:border-border hover:bg-card",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(s.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 p-2 pr-7 text-left"
                    >
                      <div className="relative flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/80 bg-black">
                        {firstUrl ? (
                          <img src={firstUrl} alt="" className="size-full object-cover opacity-80" />
                        ) : (
                          <Film className="size-4 text-muted-foreground" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-xs font-medium leading-snug text-foreground">
                          {s.name || s.id}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                          {v?.state === "fresh" ? (
                            <CheckCircle2 className="size-3 text-status-ready" aria-hidden="true" />
                          ) : v?.state === "missing_input" ? (
                            <AlertCircle className="size-3 text-status-error" aria-hidden="true" />
                          ) : (
                            <Clock className="size-3 text-status-working" aria-hidden="true" />
                          )}
                          <span>{v ? `${v.seconds.toFixed(1)} sn` : s.mode}</span>
                        </div>
                      </div>
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Sil: ${s.name || s.id}`}
                      onClick={() => handleDeleteItem("shot", s.id)}
                      className="absolute right-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <Trash2 className="size-3 text-muted-foreground hover:text-status-error" aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>

        {/* Sabit Alt Çubuk: Net "+ Yeni Sahne Ekle" (Sürükle-Bırak Hedefi) + Klasör/Pano */}
        {detail && (
          <div className="flex items-center gap-1.5 border-t border-border/80 bg-card/60 p-2.5">
            {kind === "render" ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setBlenderOpen(true)}
                className="flex-1 gap-1.5"
              >
                <Box className="size-3.5" aria-hidden="true" />
                <span>3D / Blender Ayarları</span>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={saving}
                onClick={handleAddItem}
                onDragOver={(e) => {
                  if (!isMediaDragEvent(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                  if (railDropTarget !== "new_item") setRailDropTarget("new_item");
                }}
                onDragLeave={() => {
                  if (railDropTarget === "new_item") setRailDropTarget(null);
                }}
                onDrop={handleDropCreateNewItem}
                className={cn(
                  "flex-1 gap-1.5",
                  railDropTarget === "new_item" && "studio-drop-active",
                )}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{kind === "photo" ? "Yeni Fotoğraf" : "Yeni Video"}</span>
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title="Proje klasörünü aç"
              aria-label="Proje klasörünü aç"
              onClick={() => api.fsReveal({ project: detail.name })}
            >
              <FolderOpen className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title="Tüm projelerin toplu panosu"
              aria-label="Toplu Pano"
              onClick={() => setBoardOpen(true)}
            >
              <LayoutGrid className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </Button>
          </div>
        )}
        </>
        )}
      </aside>

      {/* Sol Birleşik Medya & Kütüphane Havuzu */}
      <StudioLeftLibrary
        open={leftLibOpen}
        detail={detail}
        onClose={() => setLeftLibOpen(false)}
        onAttachRefToActive={handleLeftLibAttachActive}
        onCreateItemFromRef={handleLeftLibCreateItem}
        onAttachProjectFile={(relPath, name) => attachPathToActiveItem(relPath, name)}
        onRefreshAssets={async () => {
          if (detail) await loadDetail(detail.name, { preserveDraft: true });
        }}
      />

      {/* Merkez Gerçek Medya Sahnesi */}
      <section aria-label="Medya önizleme" className="flex min-w-0 flex-1 flex-col bg-background">
        {/* Tek Satır Minimalist Sahne Üst Çubuğu — Sadece aktif moda ait araçlar */}
        <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border/80 bg-sidebar/40 px-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
            {detail && kind === "photo" && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
                  >
                    <Wand2 className="size-3 text-primary" />
                    <span>Fotoğraf Araçları</span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-60 p-1.5">
                  <div className="flex flex-col gap-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setStagingOpen(true)}
                      className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent"
                    >
                      <Layers className="size-3.5 text-primary" />
                      <span className="font-medium text-foreground">2D Masaya Yerleştir</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFabricWrapOpen(true)}
                      className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent"
                    >
                      <Shirt className="size-3.5 text-primary" />
                      <span className="font-medium text-foreground">0 CU Tekstil Giydir (Printify)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSceneOpen(true)}
                      className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent"
                    >
                      <Sparkles className="size-3.5 text-muted-foreground" />
                      <span className="font-medium text-foreground">Çoklu Sahne Kurucu</span>
                    </button>
                    {(detail.renders.length > 0 || (detail.assets.scenes?.length ?? 0) > 0) && (
                      <button
                        type="button"
                        onClick={() => setBlenderOpen(true)}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent"
                      >
                        <Box className="size-3.5 text-muted-foreground" />
                        <span className="font-medium text-foreground">3D / Blender ({detail.renders.length})</span>
                      </button>
                    )}
                  </div>
                </PopoverContent>
              </Popover>
            )}
            {detail && kind === "shot" && (detail.renders.length > 0 || (detail.assets.scenes?.length ?? 0) > 0) && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setBlenderOpen(true)}
                className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
              >
                <Box className="size-3 text-muted-foreground" aria-hidden="true" />
                <span>3D / Blender</span>
              </Button>
            )}

            <h1 className="truncate text-xs font-medium text-foreground/90">
              {selectedPhotoSpec?.name ||
                selectedPhotoSpec?.id ||
                selectedShotSpec?.name ||
                selectedShotSpec?.id ||
                (selectedRender
                  ? `${RENDER_PASS_LABELS[selectedRender.pass] ?? selectedRender.pass} · ${selectedRender.id}`
                  : null) ||
                detail?.name ||
                ""}
            </h1>
            {selectedPhotoView?.gen_seconds != null && (
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                {fmtSecs(selectedPhotoView.gen_seconds)}
              </span>
            )}
            {selectedShotView?.output?.gen_seconds != null && (
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                {fmtSecs(selectedShotView.output.gen_seconds)}
              </span>
            )}
            {selectedRender?.seconds != null && (
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                {fmtSecs(selectedRender.seconds)}
              </span>
            )}
            {(detail?.cu_spent_total ?? 0) > 0 && (
              <span
                title="Bu projenin toplam Colab kredi harcaması"
                className="shrink-0 rounded-md border border-border/70 bg-card/70 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground"
              >
                {detail!.cu_spent_total!.toFixed(2)} CU
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {detail && (
              <div className="flex items-center gap-0.5 rounded-lg border border-border/80 bg-card/70 p-0.5">
                {activeMediaForCompare && kind !== "shot" && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => {
                      if (kind === "photo") {
                        openPhotoInLightbox(selectedPhotoSpec?.id);
                      } else {
                        openLightbox([activeMediaForCompare], 0);
                      }
                    }}
                    title="Tam ekran incele"
                    aria-label="Tam ekran incele"
                  >
                    <ZoomIn className="size-3.5" />
                  </Button>
                )}

                {kind === "photo" && selectedPhotoView?.url && (
                  <>
                    {selectedPhotoView.final_url && (
                      <button
                        type="button"
                        onClick={() => setShowRaw((v) => !v)}
                        title={showRaw ? "Teslimliği göster" : "Ham kareyi göster"}
                        className="inline-flex h-6 items-center rounded px-2 text-[10px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        {showRaw ? "Teslimlik" : "Ham"}
                      </button>
                    )}

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="Bölgesel rötuş"
                      aria-label="Rötuş"
                      onClick={() => setRetouchOpen(true)}
                    >
                      <Paintbrush className="size-3.5" />
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={qcBusy}
                      title="AI Görsel Kalite Kontrolü"
                      aria-label="AI Kalite Kontrolü"
                      onClick={handleVisionQc}
                    >
                      {qcBusy ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="size-3.5" />
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="Kütüphaneye kaydet"
                      aria-label="Kütüphaneye kaydet"
                      onClick={handleSaveToLibrary}
                    >
                      <BookmarkPlus className="size-3.5" />
                    </Button>
                  </>
                )}

                {kind === "shot" && (
                  <Button
                    type="button"
                    variant={multiCompareOpen ? "secondary" : "ghost"}
                    size="xs"
                    title="2, 3, 4 veya 6 videoyu tek ekranda senkron yan yana karşılaştır"
                    aria-label="Videoları karşılaştır"
                    onClick={() => setMultiCompareOpen(true)}
                    className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <Columns2 className="size-3.5 text-primary" aria-hidden="true" />
                    <span>Karşılaştır</span>
                  </Button>
                )}

                <Button
                  type="button"
                  variant={projectHistoryOpen ? "secondary" : "ghost"}
                  size="xs"
                  title="Proje değişiklik geçmişi, geri yükleme ve dallanma"
                  aria-label="Proje geçmişi"
                  onClick={() => setProjectHistoryOpen(true)}
                  className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <History className="size-3.5" aria-hidden="true" />
                  <span className="hidden lg:inline">Geçmiş</span>
                </Button>

                {((detail.shots ?? []).some((s) => Boolean(s.output?.url)) ||
                  (detail.photos ?? []).some((p) => Boolean(p.url))) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    title="Hazır video ve görselleri dışa aktar"
                    aria-label="Dışa aktar"
                    onClick={() => setExportOpen(true)}
                    className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    <span className="hidden lg:inline">Dışa Aktar</span>
                  </Button>
                )}
              </div>
            )}

            {multiStagePending ? (
              <Button type="button" size="xs" onClick={handleRunPipeline} className="h-7 gap-1 px-2.5">
                <Play className="size-3" aria-hidden="true" />
                <span>Tümünü Üret</span>
              </Button>
            ) : currentPending > 0 ? (
              <Button type="button" size="xs" onClick={handleRunAllPending} className="h-7 gap-1 px-2.5">
                <Play className="size-3" aria-hidden="true" />
                <span>Tümü ({currentPending})</span>
              </Button>
            ) : null}

            {detail && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title={rightOpen ? "Sağ ayar panelini gizle" : "Sağ ayar panelini göster"}
                aria-label={rightOpen ? "Sağ paneli gizle" : "Sağ paneli göster"}
                onClick={() => setRightOpen((v) => !v)}
              >
                {rightOpen ? (
                  <PanelRightClose className="size-3.5 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <PanelRightOpen className="size-3.5 text-foreground" aria-hidden="true" />
                )}
              </Button>
            )}
          </div>
        </div>

        {/* Yarım Kalan Akış Kurtarma Şeridi */}
        {latestFailedWithRemaining && (
          <div className="flex items-center justify-between gap-3 border-b border-status-working/30 bg-status-working/10 px-4 py-2 text-xs text-status-working">
            <span className="truncate">
              Son akış kesildi: {latestFailedWithRemaining.error}
            </span>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() =>
                requestRun({
                  title: `Kalan Aşamalardan Devam — ${detail!.name}`,
                  kind: "pipeline",
                  project: detail!.name,
                  stages: latestFailedWithRemaining.result?.remaining_stages,
                })
              }
            >
              <Play className="size-3" aria-hidden="true" />
              <span>Kalan Aşamalardan Devam</span>
            </Button>
          </div>
        )}

        {/* Canlı Üretim Monitörü Şeridi (Yalnızca şu an açık projeye ait aktif iş varsa gösterilir) */}
        {runningJobForProject && (
          <div className="shrink-0 border-b border-border bg-sidebar/60 px-4 py-2.5">
            <LiveProductionMonitor
              job={runningJobForProject}
              compact
              showLogsToggle={false}
              onSelectDelivered={(proj, itemId, mediaKind) => {
                if (detail && proj === detail.name) {
                  setKind(mediaKind === "video" ? "shot" : "photo");
                  setSelectedId(itemId);
                }
              }}
            />
          </div>
        )}

        {/* Gerçek Görsel / Video Alanı (Tıkla-Büyüt + Sürükle-Bırak Destekli) */}
        <div
          onDragOver={(e) => {
            if (!detail || !isMediaDragEvent(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            if (!stageDropHover) setStageDropHover(true);
          }}
          onDragLeave={() => setStageDropHover(false)}
          onDrop={handleStageDrop}
          className={cn(
            "studio-stage-grid relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-auto p-6 transition-colors",
            stageDropHover && "studio-drop-active",
          )}
        >
          {stageDropHover && (
            <div className="pointer-events-none absolute inset-4 z-20 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary bg-black/75 text-center backdrop-blur-sm">
              <Upload className="size-7 text-primary" />
              <p className="text-sm font-medium text-white">
                {kind === "photo"
                  ? "Aktif fotoğrafa referans olarak eklemek için bırakın"
                  : "Aktif video sahnesine girdi olarak eklemek için bırakın"}
              </p>
            </div>
          )}

          {!detail ? (
            <div className="flex max-w-sm flex-col items-center gap-3 text-center">
              <p className="text-sm font-medium text-foreground">Henüz seçili proje yok</p>
              <p className="text-xs text-muted-foreground">
                Soldan mevcut bir projeyi seçin veya yeni fotoğraf / video projesi oluşturun.
              </p>
              <Button type="button" size="sm" onClick={() => setNewOpen(true)}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span>Yeni Proje Oluştur</span>
              </Button>
            </div>
          ) : kind === "photo" && selectedPhotoSpec ? (
            <div
              key={`photo-${selectedPhotoSpec.id}`}
              className="studio-view-enter flex max-h-full w-full max-w-4xl flex-col items-center gap-4"
            >
              {activePhotoImgUrl ? (
                <div className="group relative flex max-w-full items-center justify-center">
                  <button
                    type="button"
                    onClick={() => openPhotoInLightbox(selectedPhotoSpec.id)}
                    title="Detaylı incelemek ve yakınlaştırmak için tıklayın"
                    className="relative overflow-hidden rounded-xl border border-border bg-black shadow-2xl transition-colors hover:border-primary/70"
                  >
                    <img
                      src={activePhotoImgUrl}
                      alt={selectedPhotoSpec.name || selectedPhotoSpec.id}
                      className="max-h-[62vh] max-w-full object-contain"
                    />
                    <span className="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/75 px-3 py-1 text-[11px] font-medium text-white opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100">
                      <ZoomIn className="size-3.5" />
                      <span>Yakınlaştır & İncele</span>
                    </span>
                  </button>
                </div>
              ) : (
                <div className="flex w-full max-w-xs flex-col items-center gap-2 rounded-2xl border border-dashed border-border/80 bg-card/40 px-6 py-12 text-center backdrop-blur-sm">
                  <ImageIcon className="size-5 text-muted-foreground" aria-hidden="true" />
                  <p className="text-xs font-medium text-muted-foreground">
                    {selectedPhotoView?.error || "Henüz üretilmedi"}
                  </p>
                </div>
              )}

              {/* 0 CU Sürüm Seçici (versions > 1) */}
              {(selectedPhotoView?.versions?.length ?? 0) > 1 && (
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  <span className="mr-1 text-[11px] text-muted-foreground">Sürümler (0 CU):</span>
                  {selectedPhotoView!.versions!.map((ver) => (
                    <button
                      key={ver.id}
                      type="button"
                      disabled={ver.active || versionBusy === ver.path}
                      onClick={() => handleSelectPhotoVersion(ver.path)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors",
                        ver.active
                          ? "border-primary bg-accent font-medium text-foreground"
                          : "border-border bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {versionBusy === ver.path && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
                      <span>{ver.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Varsa gerçek taslak önizlemeleri */}
              {(selectedPhotoView?.drafts?.length ?? 0) > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {selectedPhotoView?.url && (
                    <button
                      type="button"
                      onClick={() => setPreviewDraftUrl(null)}
                      className={cn(
                        "rounded-md border px-2 py-1 text-xs",
                        !previewDraftUrl
                          ? "border-primary bg-accent text-foreground"
                          : "border-border text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Ana Çıktı
                    </button>
                  )}
                  {selectedPhotoView?.drafts?.map((d) => (
                    <button
                      key={d.seed}
                      type="button"
                      onClick={() => setPreviewDraftUrl(d.url)}
                      className={cn(
                        "rounded-md border px-2 py-1 font-mono text-xs tabular-nums",
                        previewDraftUrl === d.url
                          ? "border-primary bg-accent text-foreground"
                          : "border-border text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Taslak #{d.seed}
                    </button>
                  ))}
                </div>
              )}

              {/* AI Vision QC Sonucu */}
              {qcResult && (
                <div className="w-full rounded-lg border border-border bg-card p-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      AI Görsel Kalite Raporu ({qcResult.model})
                    </span>
                    <span className="font-mono tabular-nums text-muted-foreground">
                      {qcResult.latency_ms} ms
                    </span>
                  </div>
                  <p className="mt-1.5 text-muted-foreground">{qcResult.verdict}</p>
                  {qcResult.scores[0] && (
                    <div className="mt-3 grid grid-cols-5 gap-2 rounded-md border border-border bg-background p-2.5 text-center font-mono tabular-nums">
                      <div>
                        <div className="text-[10px] text-muted-foreground">Genel</div>
                        <div className="text-sm font-medium text-foreground">
                          {qcResult.scores[0].overall}/10
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">Anatomi</div>
                        <div className="text-sm font-medium text-foreground">
                          {qcResult.scores[0].anatomy}/10
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">Işık</div>
                        <div className="text-sm font-medium text-foreground">
                          {qcResult.scores[0].lighting}/10
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">Ürün</div>
                        <div className="text-sm font-medium text-foreground">
                          {qcResult.scores[0].product_fidelity}/10
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">Gerçeklik</div>
                        <div className="text-sm font-medium text-foreground">
                          {qcResult.scores[0].realism}/10
                        </div>
                      </div>
                    </div>
                  )}
                  {qcResult.single_variable_fix_prompt && (
                    <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
                      <p className="line-clamp-2 text-muted-foreground">
                        {qcResult.single_variable_fix_prompt}
                      </p>
                      <Button
                        type="button"
                        size="xs"
                        onClick={() => {
                          handlePatchPhoto(selectedPhotoSpec.id, (prev) => ({
                            ...prev,
                            prompt: qcResult.single_variable_fix_prompt,
                          }));
                          notify("Düzeltme promptu denetçiye aktarıldı.", "success");
                        }}
                      >
                        Prompta Uygula
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {photoHistory.length > 0 && selectedPhotoSpec && (
                <div className="w-full">
                  <VersionStrip
                    kind="photo"
                    items={photoHistory}
                    onSelectWinner={async (runId, restoreSettings) => {
                      const res = await api.photoHistoryRestore(
                        detail.name,
                        selectedPhotoSpec.id,
                        runId,
                        restoreSettings,
                      );
                      setDetail(res.detail);
                      setDraftProject(res.detail.project ? structuredClone(res.detail.project) : null);
                      await refreshActiveItemHistory();
                      notify("Kazanan fotoğraf sürümü aktif yapıldı (0 CU).", "success");
                    }}
                    onSaveNote={async (runId, note) => {
                      await api.photoHistoryNote(detail.name, selectedPhotoSpec.id, runId, note);
                      await refreshActiveItemHistory();
                      notify("Sürüm notu kaydedildi.", "success");
                    }}
                    onDeleteVersion={async (runId) => {
                      const res = await api.photoHistoryDelete(detail.name, selectedPhotoSpec.id, runId);
                      setDetail(res.detail);
                      await refreshActiveItemHistory();
                      notify("Eski sürüm silindi.", "info");
                    }}
                    onOpenCompare={(a, b) => setVersionCompareState({ open: true, a, b })}
                  />
                </div>
              )}
            </div>
          ) : kind === "shot" && selectedShotSpec ? (
            <div className="flex max-h-full w-full max-w-4xl flex-col items-center gap-3">
              {selectedShotView?.output?.url ? (
                <>
                  <StudioVideoPlayer
                    src={selectedShotView.output.url}
                    fps={detail.model?.constraints?.fps ?? 24}
                  />
                  {shotHistory.length > 0 && (
                    <div className="w-full">
                      <VersionStrip
                        kind="shot"
                        items={shotHistory}
                        onSelectWinner={async (runId, restoreSettings) => {
                          const res = await api.shotHistoryRestore(
                            detail.name,
                            selectedShotSpec.id,
                            runId,
                            restoreSettings,
                          );
                          setDetail(res.detail);
                          setDraftProject(res.detail.project ? structuredClone(res.detail.project) : null);
                          await refreshActiveItemHistory();
                          notify("Kazanan klip sürümü aktif yapıldı (0 CU).", "success");
                        }}
                        onSaveNote={async (runId, note) => {
                          await api.shotHistoryNote(detail.name, selectedShotSpec.id, runId, note);
                          await refreshActiveItemHistory();
                          notify("Sürüm notu kaydedildi.", "success");
                        }}
                        onDeleteVersion={async (runId) => {
                          const res = await api.shotHistoryDelete(detail.name, selectedShotSpec.id, runId);
                          setDetail(res.detail);
                          await refreshActiveItemHistory();
                          notify("Eski sürüm silindi.", "info");
                        }}
                        onOpenCompare={() => setMultiCompareOpen(true)}
                      />
                    </div>
                  )}
                </>
              ) : (() => {
                const assetUrlByPath = new Map<string, string>();
                for (const group of [detail.assets.references, detail.assets.keyframes, detail.assets.designs]) {
                  for (const a of group ?? []) assetUrlByPath.set(a.path, a.url);
                }
                for (const inp of Object.values(selectedShotView?.inputs ?? {})) {
                  if (inp?.ref && inp?.url) assetUrlByPath.set(inp.ref, inp.url);
                }
                const attachedCards: {
                  key: string;
                  badge: string;
                  insertTag?: string;
                  colorIdx: number;
                  path: string;
                  url: string | null;
                  onRemove: () => void;
                }[] = [];
                if (selectedShotSpec.mode === "ref" || selectedShotSpec.mode === "control") {
                  const tagMap = shotRefTagMap(selectedShotSpec);
                  const handleMap = shotRefHandleMap(selectedShotSpec);
                  allShotRefs(selectedShotSpec).forEach((rp, idx) => {
                    const stickyTag = tagMap[rp] ?? "<Picture 1>";
                    const handle = handleMap[rp] ?? stickyTag;
                    attachedCards.push({
                      key: `ref:${rp}`,
                      badge: handle,
                      insertTag: handle,
                      colorIdx: idx,
                      path: rp,
                      url: assetUrlByPath.get(rp) ?? null,
                      onRemove: () => handlePatchShot(selectedShotSpec.id, (p) => removeShotRef(p, rp)),
                    });
                  });
                } else {
                  if (selectedShotSpec.first && !selectedShotSpec.first.endsWith("/first_frame.png")) {
                    attachedCards.push({
                      key: `first:${selectedShotSpec.first}`,
                      badge: "İlk Kare",
                      colorIdx: 0,
                      path: selectedShotSpec.first,
                      url: assetUrlByPath.get(selectedShotSpec.first) ?? null,
                      onRemove: () => handlePatchShot(selectedShotSpec.id, (p) => ({ ...p, first: undefined })),
                    });
                  }
                  if (selectedShotSpec.last) {
                    attachedCards.push({
                      key: `last:${selectedShotSpec.last}`,
                      badge: "Son Kare",
                      colorIdx: 1,
                      path: selectedShotSpec.last,
                      url: assetUrlByPath.get(selectedShotSpec.last) ?? null,
                      onRemove: () => handlePatchShot(selectedShotSpec.id, (p) => ({ ...p, last: undefined })),
                    });
                  }
                }

                return (
                  <div className="flex w-full max-w-2xl flex-col items-center gap-4 rounded-xl border border-dashed border-border bg-card/50 px-6 py-8 text-center backdrop-blur-sm">
                    <Film className="size-6 text-muted-foreground" aria-hidden="true" />
                    <div className="flex flex-col gap-1">
                      <p className="text-sm font-medium text-foreground">Video klibi henüz üretilmedi</p>
                      <p className="text-xs text-muted-foreground">
                        {selectedShotSpec.mode === "ref"
                          ? "Aşağıdaki istem alanında @ işaretiyle karakter, ürün veya mekanları çağırıp renklendirin; soldan da sürükleyip bırakabilirsiniz."
                          : "Sağdaki Medya sekmesinden giriş karelerini seçin ve aşağıdaki alandan sahne tarifini yazın."}
                      </p>
                    </div>
                    {attachedCards.length > 0 && (
                      <div className="mt-1 flex w-full flex-col gap-2 border-t border-border/70 pt-4">
                        <span className="text-xs font-medium text-muted-foreground">
                          Sahneye Bağlı Görseller ({attachedCards.length})
                        </span>
                        <div className="flex flex-wrap items-center justify-center gap-2.5">
                          {attachedCards.map((c) => {
                            const st = refColorStyle(c.colorIdx);
                            return (
                              <div
                                key={c.key}
                                style={{ borderColor: st.border, backgroundColor: st.bg }}
                                className="group relative flex w-28 flex-col overflow-hidden rounded-lg border-2 text-left shadow-xs"
                              >
                                <div className="relative aspect-[4/3] w-full overflow-hidden bg-black">
                                  {c.url ? (
                                    <img src={c.url} alt="" className="size-full object-cover" />
                                  ) : (
                                    <div className="flex size-full items-center justify-center bg-muted text-muted-foreground">
                                      <ImageIcon className="size-4" />
                                    </div>
                                  )}
                                  {c.insertTag ? (
                                    <button
                                      type="button"
                                      title={`Prompta ${c.insertTag} etiketini ekle`}
                                      style={{ color: st.fg, borderColor: st.border }}
                                      onClick={() =>
                                        handlePatchShot(selectedShotSpec.id, (prev) => {
                                          const cur = (prev.prompt ?? "").trimEnd();
                                          if (promptMentionsHandle(cur, c.insertTag!) || cur.includes(c.insertTag!)) return prev;
                                          return { ...prev, prompt: cur ? `${cur} ${c.insertTag} ` : `${c.insertTag} ` };
                                        })
                                      }
                                      className="absolute top-1 left-1 rounded border bg-black/85 px-1.5 py-0.5 text-[11px] font-semibold hover:bg-black"
                                    >
                                      {c.badge}
                                    </button>
                                  ) : (
                                    <span className="absolute top-1 left-1 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                                      {c.badge}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    aria-label={`Kaldır: ${c.badge}`}
                                    onClick={c.onRemove}
                                    className="absolute top-1 right-1 flex size-5 items-center justify-center rounded bg-black/75 text-white opacity-0 transition-opacity hover:bg-status-error group-hover:opacity-100"
                                  >
                                    <X className="size-3" />
                                  </button>
                                </div>
                                <div className="truncate px-1.5 py-1 text-[11px] text-foreground/85" title={c.path}>
                                  {c.path.split("/").pop()}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          ) : kind === "render" && selectedRender ? (
            <div
              key={`render-${selectedRender.id}`}
              className="studio-view-enter flex max-h-full w-full max-w-4xl flex-col items-center gap-4"
            >
              {selectedRender.url ? (
                <div className="group relative flex max-w-full items-center justify-center">
                  <button
                    type="button"
                    onClick={() =>
                      activeMediaForCompare && openLightbox([activeMediaForCompare], 0)
                    }
                    title="Detaylı incelemek için tıklayın"
                    className="relative overflow-hidden rounded-xl border border-border bg-black shadow-2xl transition-colors hover:border-primary/70"
                  >
                    <img
                      src={selectedRender.url}
                      alt={selectedRender.id}
                      className="max-h-[62vh] max-w-full object-contain"
                    />
                    <span className="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/75 px-3 py-1 text-[11px] font-medium text-white opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100">
                      <ZoomIn className="size-3.5" />
                      <span>Yakınlaştır</span>
                    </span>
                  </button>
                </div>
              ) : (
                <div className="flex w-full max-w-md flex-col items-center gap-3 rounded-2xl border border-dashed border-border/80 bg-card/50 px-6 py-10 text-center backdrop-blur-sm">
                  <Box className="size-6 text-muted-foreground" aria-hidden="true" />
                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-medium text-foreground">
                      {RENDER_PASS_LABELS[selectedRender.pass] ?? selectedRender.pass}:{" "}
                      <span className="font-mono">{selectedRender.id}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Bu {RENDER_PASS_LABELS[selectedRender.pass]?.toLowerCase() ?? selectedRender.pass} çıktısı henüz
                      üretilmedi. Colab akışında otomatik olarak fotoğraf aşamasından önce render alınır.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      requestRun({
                        title: `3D / Maske Üretimi — ${detail.name}`,
                        kind: "render",
                        project: detail.name,
                      })
                    }
                    className="gap-1.5"
                  >
                    <Play className="size-3.5" aria-hidden="true" />
                    <span>3D / Maske Üret ({pendingRendersCount || 1})</span>
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Soldan bir sahne seçin.</p>
          )}
        </div>

        {/* Sahnenin Altında Tam Genişlik Cinema Director Prompt Çubuğu */}
        {detail && kind === "photo" && selectedPhotoSpec && (() => {
          const urlMap = new Map<string, string>();
          for (const g of [detail.assets.references, detail.assets.keyframes, detail.assets.designs]) {
            for (const a of g ?? []) urlMap.set(a.path, a.url);
          }
          for (const inp of selectedPhotoView?.inputs ?? []) {
            if (inp.url) urlMap.set(inp.ref, inp.url);
          }
          const hMap = photoRefHandleMap(selectedPhotoSpec);
          const tMap = photoRefTagMap(selectedPhotoSpec);
          const attachedRefs: AttachedPromptRef[] = allPhotoRefs(selectedPhotoSpec).map((rp, idx) => ({
            path: rp,
            handle: hMap[rp] ?? `@gorsel${idx + 1}`,
            legacyTag: tMap[rp],
            name: rp.split("/").pop() || rp,
            thumbUrl: urlMap.get(rp) ?? null,
            colorIdx: idx,
          }));
          const photoHints = lintPhotoPrompt(selectedPhotoSpec);
          return (
            <StudioPromptBar
              kind="photo"
              itemId={selectedPhotoSpec.id}
              itemName={selectedPhotoSpec.name || selectedPhotoSpec.id}
              detail={detail}
              prompt={selectedPhotoSpec.prompt ?? ""}
              attachedRefs={attachedRefs}
              hints={photoHints}
              dirty={dirty}
              saving={saving}
              onChangePrompt={(next) =>
                handlePatchPhoto(selectedPhotoSpec.id, (prev) => ({ ...prev, prompt: next }))
              }
              onApplyPatch={(p) =>
                handlePatchPhoto(selectedPhotoSpec.id, (prev) => ({ ...prev, ...(p as Partial<PhotoSpec>) }))
              }
              onSave={async () => {
                await saveDraft();
              }}
              onSelectLibraryAsset={async (asset) => {
                const refId = asset.default_ref_id || asset.references.find((r) => r.kind === "image")?.id;
                if (!refId) return null;
                try {
                  const copied = await api.libraryUseInProject(asset.id, refId, detail.name, "references");
                  await loadDetail(detail.name, { preserveDraft: true });
                  const res = addPhotoRef(selectedPhotoSpec, copied.path, asset.name);
                  if (!res.duplicate) {
                    handlePatchPhoto(selectedPhotoSpec.id, (prev) => addPhotoRef(prev, copied.path, asset.name).next);
                    notify(`${asset.name} bağlandı (${res.handle}).`, "success");
                  }
                  return res.handle;
                } catch {
                  return null;
                }
              }}
              onRequestAddRef={() => setLeftLibOpen(true)}
            />
          );
        })()}

        {detail && kind === "shot" && selectedShotSpec && (() => {
          const urlMap = new Map<string, string>();
          for (const g of [detail.assets.keyframes, detail.assets.references, detail.assets.designs]) {
            for (const a of g ?? []) urlMap.set(a.path, a.url);
          }
          for (const inp of Object.values(selectedShotView?.inputs ?? {})) {
            if (inp?.ref && inp?.url) urlMap.set(inp.ref, inp.url);
          }
          const hMap = shotRefHandleMap(selectedShotSpec);
          const tMap = shotRefTagMap(selectedShotSpec);
          const attachedRefs: AttachedPromptRef[] = allShotRefs(selectedShotSpec).map((rp, idx) => ({
            path: rp,
            handle: hMap[rp] ?? `@gorsel${idx + 1}`,
            legacyTag: tMap[rp],
            name: rp.split("/").pop() || rp,
            thumbUrl: urlMap.get(rp) ?? null,
            colorIdx: idx,
          }));
          const videoHints = lintVideoPrompt(
            selectedShotSpec,
            detail.model?.id ?? detail.project?.model ?? "",
            selectedShotView?.settings ?? {},
            detail.project?.components ?? undefined,
          );
          const shotSupportsRefs =
            selectedShotSpec.mode === "ref" || selectedShotSpec.mode === "control";
          return (
            <StudioPromptBar
              kind="shot"
              supportsRefs={shotSupportsRefs}
              itemId={selectedShotSpec.id}
              itemName={selectedShotSpec.name || selectedShotSpec.id}
              detail={detail}
              prompt={selectedShotSpec.prompt ?? ""}
              attachedRefs={shotSupportsRefs ? attachedRefs : []}
              hints={videoHints}
              dirty={dirty}
              saving={saving}
              onChangePrompt={(next) =>
                handlePatchShot(selectedShotSpec.id, (prev) => ({ ...prev, prompt: next }))
              }
              onApplyPatch={(p) =>
                handlePatchShot(selectedShotSpec.id, (prev) => ({ ...prev, ...(p as Partial<Shot>) }))
              }
              onSave={async () => {
                await saveDraft();
              }}
              onSelectLibraryAsset={async (asset) => {
                const refId = asset.default_ref_id || asset.references.find((r) => r.kind === "image")?.id;
                if (!refId || !shotSupportsRefs) return null;
                try {
                  const copied = await api.libraryUseInProject(asset.id, refId, detail.name, "references");
                  await loadDetail(detail.name, { preserveDraft: true });
                  const res = addShotRef(selectedShotSpec, copied.path, asset.name);
                  if (!res.duplicate) {
                    handlePatchShot(selectedShotSpec.id, (prev) => addShotRef(prev, copied.path, asset.name).next);
                  }
                  notify(`${asset.name} referans olarak bağlandı (${res.handle}).`, "success");
                  return res.handle;
                } catch {
                  return null;
                }
              }}
              onRequestAddRef={shotSupportsRefs ? () => setLeftLibOpen(true) : undefined}
            />
          );
        })()}
      </section>

      {/* Sağ Panel Sürükleme Tutamacı + Gerçek Model Denetçisi */}
      {rightOpen && detail && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Sağ panel genişliğini ayarla"
          title="Genişletmek için sola sürükleyin"
          onMouseDown={startRightResize}
          className="w-1.5 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-primary/40 active:bg-primary/60"
        />
      )}

      {rightOpen && detail && kind === "photo" && selectedPhotoSpec && (
        <PhotoInspector
          detail={detail}
          spec={selectedPhotoSpec}
          view={selectedPhotoView}
          dirty={dirty}
          saving={saving}
          width={rightWidth}
          onPatch={(updater) => handlePatchPhoto(selectedPhotoSpec.id, updater)}
          onSave={async () => {
            await saveDraft();
          }}
          onRun={handleRunSelected}
          onRefreshAssets={() => loadDetail(detail.name, { preserveDraft: true })}
          onChangePhotoModel={(modelId) => handleChangeProjectModels({ photo_model: modelId })}
          onDetailUpdated={(next) => {
            setDetail(next);
            setDraftProject(next.project ? structuredClone(next.project) : null);
            setDirty(false);
          }}
        />
      )}

      {rightOpen && detail && kind === "shot" && selectedShotSpec && (
        <VideoInspector
          detail={detail}
          model={detail.model}
          shot={selectedShotSpec}
          view={selectedShotView}
          dirty={dirty}
          saving={saving}
          width={rightWidth}
          onPatch={(updater) => handlePatchShot(selectedShotSpec.id, updater)}
          onSave={async () => {
            await saveDraft();
          }}
          onRun={handleRunSelected}
          onExtend={handleExtendShot}
          onRefreshAssets={() => loadDetail(detail.name, { preserveDraft: true })}
          onChangeVideoModel={(modelId) => handleChangeProjectModels({ video_model: modelId })}
          onDetailUpdated={(next) => {
            setDetail(next);
            setDraftProject(next.project ? structuredClone(next.project) : null);
            setDirty(false);
          }}
        />
      )}

      {rightOpen && detail && kind === "render" && selectedRender && (() => {
        const usedBy = photosByRenderId.get(selectedRender.id) ?? [];
        const passLabel = RENDER_PASS_LABELS[selectedRender.pass] ?? selectedRender.pass;
        return (
          <aside
            aria-label="3D çıktı bilgisi"
            style={{ width: `${rightWidth}px` }}
            className="flex h-full shrink-0 flex-col border-l border-border bg-sidebar"
          >
            <div className="border-b border-border/80 px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-sm font-medium text-foreground">
                  {selectedRender.id}
                </span>
                <span className="shrink-0 rounded bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground">
                  {passLabel}
                </span>
              </div>
              <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
                {selectedRender.scene} · {selectedRender.target}
              </p>
            </div>

            <ScrollArea className="min-h-0 flex-1">
              <div className="flex flex-col gap-4 p-3.5 text-xs">
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-border/80 bg-card/70 p-2.5">
                  <div>
                    <div className="text-[10px] text-muted-foreground">Durum</div>
                    <div className="mt-0.5 font-medium text-foreground">
                      {selectedRender.state === "fresh" ? "Hazır" : "Bekliyor"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted-foreground">Geçiş (Pass)</div>
                    <div className="mt-0.5 font-medium text-foreground">{passLabel}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted-foreground">Kalite (Samples)</div>
                    <div className="mt-0.5 font-mono text-foreground">
                      {selectedRender.samples ?? "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted-foreground">Tür</div>
                    <div className="mt-0.5 font-medium text-foreground">
                      {selectedRender.type === "animation" ? "Animasyon" : "Kare"}
                    </div>
                  </div>
                </div>

                {usedBy.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <div className="text-[11px] font-medium text-muted-foreground">
                      Kullanan Fotoğraflar ({usedBy.length})
                    </div>
                    <div className="flex flex-col gap-1">
                      {usedBy.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setKind("photo");
                            setSelectedId(p.id);
                          }}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-card px-2.5 py-2 text-left transition-colors hover:border-primary/60 hover:bg-accent"
                        >
                          <span className="truncate text-xs font-medium text-foreground">
                            {p.name || p.id}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                            Aç →
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </ScrollArea>

            {pendingRendersCount > 0 && (
              <div className="border-t border-border/80 p-3">
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    requestRun({
                      title: `3D / Maske Üretimi — ${detail.name}`,
                      kind: "render",
                      project: detail.name,
                    })
                  }
                  className="w-full gap-1.5"
                >
                  <Play className="size-3.5" aria-hidden="true" />
                  <span>3D / Maske Üret ({pendingRendersCount})</span>
                </Button>
              </div>
            )}
          </aside>
        );
      })()}

      {/* Görsel Yeni Proje Diyaloğu */}
      <NewProjectDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        models={models}
        onCreated={async (created) => {
          await refreshProjects();
          selectProject(created.name);
        }}
      />

      {/* Proje Çoğaltma Diyaloğu */}
      <Dialog open={dupOpen} onOpenChange={setDupOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Projeyi Çoğalt — {detail?.name}</DialogTitle>
            <DialogDescription>
              Sahneler ve referanslar kopyalanır; yeni en-boy oranında bağımsız çıktı alınır.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dup-name">Yeni Proje Adı</Label>
              <Input id="dup-name" value={dupName} onChange={(e) => setDupName(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dup-ratio">Hedef En-Boy Oranı</Label>
              <Select value={dupDelivery} onValueChange={setDupDelivery}>
                <SelectTrigger id="dup-ratio" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DELIVERIES.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.label} ({d.id})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDupOpen(false)}>
              Vazgeç
            </Button>
            <Button type="button" disabled={dupBusy || !dupName.trim()} onClick={handleDuplicateProject}>
              {dupBusy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              <span>Çoğalt</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* İsteğe Bağlı Proje Araçları */}
      {detail && selectedPhotoView && (
        <RetouchDialog
          open={retouchOpen}
          onOpenChange={setRetouchOpen}
          projectName={detail.name}
          photo={selectedPhotoView}
          onUpdated={(next) => {
            setDetail(next);
            setDraftProject(next.project ? structuredClone(next.project) : null);
          }}
        />
      )}

      {detail && (
        <>
          <ExportDialog
            open={exportOpen}
            onOpenChange={setExportOpen}
            detail={detail}
            onUpdated={() => loadDetail(detail.name)}
          />
          <BlenderToolsDialog
            open={blenderOpen}
            onOpenChange={setBlenderOpen}
            detail={detail}
            onUpdated={async (next) => {
              if (next) {
                setDetail(next);
                setDraftProject(next.project ? structuredClone(next.project) : null);
              } else {
                await loadDetail(detail.name);
              }
            }}
          />
          <SceneBuilderDialog
            open={sceneOpen}
            onOpenChange={setSceneOpen}
            detail={detail}
            onApplied={(next, target) => {
              setDetail(next);
              setDraftProject(next.project ? structuredClone(next.project) : null);
              setDirty(false);
              setKind(target.kind);
              if (target.id) setSelectedId(target.id);
            }}
          />
          <StagingCanvasDialog
            open={stagingOpen}
            onOpenChange={setStagingOpen}
            detail={detail}
            onApplied={(next, createdPhotoId) => {
              setDetail(next);
              setDraftProject(next.project ? structuredClone(next.project) : null);
              setDirty(false);
              setKind("photo");
              setSelectedId(createdPhotoId);
            }}
          />
          <FabricWrapDialog
            open={fabricWrapOpen}
            onOpenChange={setFabricWrapOpen}
            detail={detail}
            onRendered={(next) => {
              setDetail(next);
              setDraftProject(next.project ? structuredClone(next.project) : null);
            }}
          />
        </>
      )}

      <StudioTemplatesDialog
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        detail={detail}
        onApplied={(projName, nextDetail, target) => {
          if (detail && projName === detail.name && nextDetail) {
            setDetail(nextDetail);
            setDraftProject(nextDetail.project ? structuredClone(nextDetail.project) : null);
            setDirty(false);
            if (target) {
              setKind(target.kind);
              if (target.id) setSelectedId(target.id);
            }
          } else {
            selectProject(projName);
          }
        }}
      />

      <BoardDialog open={boardOpen} onOpenChange={setBoardOpen} />

      {/* YARIM SEKME: Görsel Üretim Geçmişi & Sürüm Karşılaştırma */}
      {detail && (
        <StudioHalfSheet
          open={historyOpen}
          onOpenChange={openHistory}
          title="Üretim Geçmişi & Sürümler"
          subtitle={
            kind === "photo"
              ? selectedPhotoSpec?.name || selectedPhotoSpec?.id
              : selectedShotSpec?.name || selectedShotSpec?.id
          }
          icon={<History className="size-4 text-primary" />}
        >
          {kind === "photo" ? (
            photoHistory.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                Bu kare için önceki üretim sürümü kaydı bulunmuyor.
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {photoHistory.map((h) => (
                  <div
                    key={h.run_id}
                    className={cn(
                      "flex items-center gap-3 rounded-xl border bg-card p-2.5 text-xs transition-all",
                      h.active ? "border-primary ring-1 ring-primary/35" : "border-border",
                    )}
                  >
                    {h.url ? (
                      <button
                        type="button"
                        onClick={() =>
                          openLightbox(
                            [
                              {
                                url: h.url!,
                                kind: "image",
                                title: `${selectedPhotoSpec?.name || selectedPhotoSpec?.id} · ${h.label}`,
                                subtitle: `${h.variant} · seed ${h.seed ?? "-"}`,
                                prompt: h.prompt,
                                project: detail.name,
                              },
                            ],
                            0,
                          )
                        }
                        className="group relative h-16 w-22 shrink-0 overflow-hidden rounded-lg border border-border bg-black"
                      >
                        <img
                          src={h.url}
                          alt={h.label}
                          className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                        <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                          <ZoomIn className="size-3.5 text-white" />
                        </span>
                      </button>
                    ) : (
                      <div className="flex h-16 w-22 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <ImageIcon className="size-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-foreground">{h.label}</span>
                        {h.active && (
                          <span className="rounded bg-status-ready/15 px-1.5 py-0.5 text-[9px] font-medium text-status-ready">
                            Aktif
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
                        {h.variant} · seed {h.seed ?? "-"}
                        {h.gpu ? ` · ${h.gpu}` : ""}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {h.url && activeMediaForCompare && !h.active && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          title="Mevcut kare ile Perde A|B karşılaştır"
                          onClick={() => {
                            sendToCompare("A", activeMediaForCompare, false);
                            sendToCompare(
                              "B",
                              {
                                url: h.url!,
                                kind: "image",
                                title: `${selectedPhotoSpec?.name || selectedPhotoSpec?.id} (${h.label})`,
                                subtitle: `seed ${h.seed ?? "-"}`,
                                prompt: h.prompt,
                                project: detail.name,
                              },
                              true,
                            );
                            setHistoryOpen(false);
                          }}
                        >
                          <Columns2 className="size-3" />
                          <span>A|B</span>
                        </Button>
                      )}
                      {!h.active && selectedPhotoSpec && (
                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          onClick={async () => {
                            const res = await api.photoHistoryRestore(
                              detail.name,
                              selectedPhotoSpec.id,
                              h.run_id,
                              false,
                            );
                            setDetail(res.detail);
                            setDraftProject(res.detail.project ? structuredClone(res.detail.project) : null);
                            setHistoryOpen(false);
                            notify("Sürüm geri yüklendi.", "success");
                          }}
                        >
                          Geri Yükle
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : shotHistory.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              Bu sahne için önceki video sürümü bulunmuyor.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {shotHistory.map((h) => (
                <div
                  key={h.run_id}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-xs",
                    h.active ? "border-primary ring-1 ring-primary/35" : "border-border",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-foreground">{h.label}</div>
                    <div className="mt-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
                      seed {h.seed ?? "-"} {h.gpu ? `· ${h.gpu}` : ""}
                    </div>
                  </div>
                  {!h.active && selectedShotSpec && (
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      onClick={async () => {
                        const res = await api.shotHistoryRestore(
                          detail.name,
                          selectedShotSpec.id,
                          h.run_id,
                          false,
                        );
                        setDetail(res.detail);
                        setDraftProject(res.detail.project ? structuredClone(res.detail.project) : null);
                        setHistoryOpen(false);
                        notify("Klip sürümü geri yüklendi.", "success");
                      }}
                    >
                      Geri Yükle
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </StudioHalfSheet>
      )}

      {/* Stüdyo Onay Diyalogları (window.confirm tamamen kaldırıldı!) */}
      <ConfirmDialog
        open={Boolean(deleteItemTarget)}
        onOpenChange={(v) => !v && setDeleteItemTarget(null)}
        title={deleteItemTarget?.itemKind === "photo" ? "Fotoğrafı Sil" : "Sahneyi Sil"}
        description={
          deleteItemTarget
            ? `"${deleteItemTarget.id}" öğesi projeden silinecek. Önceki proje ayarları Proje Geçmişi'nde saklı kalır.`
            : ""
        }
        confirmLabel="Sil"
        destructive
        busy={deleteItemBusy}
        onConfirm={confirmDeleteItem}
      />

      <ConfirmDialog
        open={archiveConfirmOpen}
        onOpenChange={setArchiveConfirmOpen}
        title="Projeyi Çöpe At"
        description={
          detail
            ? `"${detail.name}" projesi Çöp Kutusu'na (_trash) taşınacak. İstediğinizde Projeler sayfasından geri alabilirsiniz.`
            : ""
        }
        confirmLabel="Çöpe At"
        destructive
        busy={archiveBusy}
        onConfirm={confirmArchiveProject}
      />

      <ConfirmDialog
        open={Boolean(pendingSwitchProject)}
        onOpenChange={(v) => !v && setPendingSwitchProject(null)}
        title="Kaydedilmemiş Değişiklikler"
        description="Projede kaydedilmemiş değişiklikleriniz var. Kaydetmeden başka projeye geçmek istiyor musunuz?"
        confirmLabel="Kaydetmeden Geç"
        destructive
        onConfirm={() => {
          const target = pendingSwitchProject;
          setPendingSwitchProject(null);
          if (target) {
            setDirty(false);
            selectProject(target);
          }
        }}
      />

      {/* Proje Düzeyi Değişiklik Zaman Çizelgesi (Geri Dön & Dallan) */}
      {detail && (
        <ProjectHistoryDrawer
          open={projectHistoryOpen}
          onOpenChange={setProjectHistoryOpen}
          projectName={detail.name}
          onRestored={async () => {
            await loadDetail(detail.name);
            await refreshProjects();
          }}
          onForked={async (newName) => {
            await refreshProjects();
            selectProject(newName);
          }}
          onOpenVideoCompare={() => setMultiCompareOpen(true)}
          notify={notify}
        />
      )}

      {/* Çoklu Video Yan Yana Karşılaştırma Stüdyosu (2 / 3 / 4 / 6 Video Senkron) */}
      {detail && (
        <MultiVideoCompareDialog
          open={multiCompareOpen}
          onOpenChange={setMultiCompareOpen}
          currentProject={detail.name}
          currentShotId={kind === "shot" ? selectedShotSpec?.id ?? null : null}
          fps={detail.model?.constraints?.fps ?? 24}
          onPickWinner={
            kind === "shot" && selectedShotSpec
              ? async (runId, restoreSettings) => {
                  const res = await api.shotHistoryRestore(
                    detail.name,
                    selectedShotSpec.id,
                    runId,
                    restoreSettings,
                  );
                  setDetail(res.detail);
                  setDraftProject(res.detail.project ? structuredClone(res.detail.project) : null);
                  await refreshActiveItemHistory();
                  notify("Kazanan klip sürümü aktif yapıldı (0 CU).", "success");
                }
              : undefined
          }
        />
      )}

      {/* Stüdyo İçi Fotoğraf A/B Sürüm Karşılaştırma */}
      {detail && kind === "photo" && selectedPhotoSpec && photoHistory.length >= 2 && (
        <VersionCompareDialog
          open={versionCompareState.open}
          onOpenChange={(o) => setVersionCompareState((s) => ({ ...s, open: o }))}
          kind={kind === "photo" ? "photo" : "shot"}
          title={
            kind === "photo"
              ? selectedPhotoSpec?.name || selectedPhotoSpec?.id || ""
              : selectedShotSpec?.name || selectedShotSpec?.id || ""
          }
          fps={detail.model?.constraints?.fps ?? 24}
          items={kind === "photo" ? photoHistory : shotHistory}
          initialA={versionCompareState.a}
          initialB={versionCompareState.b}
          onPickWinner={async (runId, restoreSettings) => {
            if (kind === "photo" && selectedPhotoSpec) {
              const res = await api.photoHistoryRestore(detail.name, selectedPhotoSpec.id, runId, restoreSettings);
              setDetail(res.detail);
              setDraftProject(res.detail.project ? structuredClone(res.detail.project) : null);
            } else if (selectedShotSpec) {
              const res = await api.shotHistoryRestore(detail.name, selectedShotSpec.id, runId, restoreSettings);
              setDetail(res.detail);
              setDraftProject(res.detail.project ? structuredClone(res.detail.project) : null);
            }
            await refreshActiveItemHistory();
            notify("Kazanan sürüm aktif yapıldı (0 CU).", "success");
          }}
        />
      )}
    </div>
  );
}
