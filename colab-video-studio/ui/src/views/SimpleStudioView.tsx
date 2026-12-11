import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Film,
  Library,
  Loader2,
  Mic,
  PackageCheck,
  Play,
  Plus,
  Save,
  Shirt,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";
import {
  api,
  PhotoSpec,
  ProjectDetail,
  ProjectFile,
  Shot,
} from "@/api";
import { ExportDialog } from "@/components/ExportDialog";
import { FabricWrapDialog } from "@/components/FabricWrapDialog";
import { LiveProductionMonitor } from "@/components/LiveProductionMonitor";
import { AttachedPromptRef, PromptHandleTextarea } from "@/components/PromptHandleTextarea";
import { StudioVideoPlayer } from "@/components/StudioVideoPlayer";
import { VisualReferenceSheet } from "@/components/VisualReferenceSheet";
import { VoiceStudioPanel } from "@/components/VoiceStudioPanel";
import { snapFramesForAudioDuration } from "@/lib/audioSync";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useStudio } from "@/context/StudioContext";
import { humanizeProjectName } from "@/lib/labels";
import {
  addPhotoRef,
  addShotRef,
  allPhotoRefs,
  allShotRefs,
  photoRefHandleMap,
  photoRefTagMap,
  promptMentionsHandle,
  refColorStyle,
  removePhotoLayout,
  removePhotoRef,
  removeShotRef,
  shotRefHandleMap,
  shotRefTagMap,
} from "@/lib/refTags";
import { cn } from "@/lib/utils";
import { lintPhotoPrompt, lintVideoPrompt } from "@/utils/promptLint";

export function SimpleStudioView() {
  const {
    activeProject,
    setSection,
    setUiMode,
    aiStatus,
    openLightbox,
    openSettings,
    requestRun,
    refreshProjects,
    refreshJobs,
    photoModels,
    jobs,
    lastFinishedJobAt,
    lastDeliveredAt,
    notify,
  } = useStudio();

  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [draft, setDraft] = useState<ProjectFile | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [instantBusy, setInstantBusy] = useState(false);
  const [modelBusy, setModelBusy] = useState(false);

  const [kind, setKind] = useState<"photo" | "shot">("photo");
  const [selectedId, setSelectedId] = useState("");

  const [fabricOpen, setFabricOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [refSheetOpen, setRefSheetOpen] = useState(false);
  const [voOpen, setVoOpen] = useState(false);
  const [voText, setVoText] = useState("");

  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const audInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const loadDetail = useCallback(
    async (
      name: string,
      opts?: boolean | { preserveDraft?: boolean; preserveKind?: boolean },
    ) => {
      const preserveDraft = typeof opts === "boolean" ? opts : Boolean(opts?.preserveDraft);
      const preserveKind = typeof opts === "boolean" ? false : Boolean(opts?.preserveKind);
      if (!name) {
        setDetail(null);
        setDraft(null);
        return;
      }
      if (!preserveDraft) setLoading(true);
      try {
        const res = await api.project(name);
        setDetail(res);
        if (!preserveDraft) {
          setDraft(res.project ? structuredClone(res.project) : null);
          setDirty(false);
          if (!preserveKind) {
            const nextPhotos = res.project?.photos ?? [];
            const nextShots = res.project?.shots ?? [];
            if (nextShots.length > 0 && (res.photo_only === false || nextPhotos.length === 0)) {
              setKind("shot");
              setSelectedId(nextShots[0].id);
            } else if (nextPhotos.length > 0) {
              setKind("photo");
              setSelectedId(nextPhotos[0].id);
            } else {
              setKind(res.photo_only ? "photo" : "shot");
              setSelectedId("");
            }
          }
        }
      } catch (e) {
        notify(e instanceof Error ? e.message : "Proje yüklenemedi.", "error");
      } finally {
        if (!preserveDraft) setLoading(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    void loadDetail(activeProject);
  }, [activeProject, loadDetail]);

  useEffect(() => {
    if ((lastFinishedJobAt > 0 || lastDeliveredAt > 0) && activeProject) {
      void loadDetail(activeProject, { preserveDraft: dirty, preserveKind: true });
    }
  }, [lastFinishedJobAt, lastDeliveredAt]);

  const photos = draft?.photos ?? [];
  const shots = draft?.shots ?? [];
  const activePhoto: PhotoSpec | undefined = useMemo(
    () => (kind === "photo" ? photos.find((p) => p.id === selectedId) ?? photos[0] : undefined),
    [kind, photos, selectedId],
  );
  const activeShot: Shot | undefined = useMemo(
    () => (kind === "shot" ? shots.find((s) => s.id === selectedId) ?? shots[0] : undefined),
    [kind, shots, selectedId],
  );
  const activePhotoView = detail?.photos?.find((p) => p.id === activePhoto?.id);
  const activeShotView = detail?.shots?.find((s) => s.id === activeShot?.id);

  const runningJob = jobs.find(
    (j) =>
      j.state === "running" &&
      (j.project === detail?.name || (Array.isArray(j.projects) && detail && j.projects.includes(detail.name))),
  );

  const refUrlMap = useMemo(() => {
    const m = new Map<string, string>();
    if (!detail) return m;
    for (const g of [detail.assets.references, detail.assets.keyframes, detail.assets.designs]) {
      for (const a of g ?? []) m.set(a.path, a.url);
    }
    for (const inp of activePhotoView?.inputs ?? []) {
      if (inp.url) m.set(inp.ref, inp.url);
    }
    for (const inp of Object.values(activeShotView?.inputs ?? {})) {
      if (inp?.ref && inp?.url) m.set(inp.ref, inp.url);
    }
    return m;
  }, [detail, activePhotoView, activeShotView]);

  const patchPhoto = (updater: (prev: PhotoSpec) => PhotoSpec, targetPhotoId?: string) => {
    const pid = targetPhotoId ?? activePhoto?.id;
    if (!pid) return;
    setDraft((cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        photos: (cur.photos ?? []).map((p) => (p.id === pid ? updater(p) : p)),
      };
    });
    setDirty(true);
  };

  const patchShot = (updater: (prev: Shot) => Shot, targetShotId?: string) => {
    const sid = targetShotId ?? activeShot?.id;
    if (!sid) return;
    setDraft((cur) => {
      if (!cur) return cur;
      return {
        ...cur,
        shots: (cur.shots ?? []).map((s) => (s.id === sid ? updater(s) : s)),
      };
    });
    setDirty(true);
  };

  const saveDraft = async (): Promise<ProjectDetail | null> => {
    if (!detail || !draft) return detail;
    setSaving(true);
    try {
      const saved = await api.save(detail.name, draft);
      setDetail(saved);
      setDraft(saved.project ? structuredClone(saved.project) : null);
      setDirty(false);
      await refreshProjects();
      return saved;
    } catch (e) {
      notify(e instanceof Error ? e.message : "Değişiklikler kaydedilemedi.", "error");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async (isDraft: boolean) => {
    if (!detail) return;
    if (dirty) {
      const ok = await saveDraft();
      if (!ok) return;
    }
    if (kind === "photo" && activePhoto) {
      requestRun({
        title: `${humanizeProjectName(detail.name)} — ${activePhoto.name || activePhoto.id}`,
        kind: "photo",
        project: detail.name,
        only: [activePhoto.id],
        draft: isDraft,
      });
    } else if (kind === "shot" && activeShot) {
      requestRun({
        title: `${humanizeProjectName(detail.name)} — ${activeShot.name || activeShot.id}`,
        kind: "generate",
        project: detail.name,
        only: [activeShot.id],
        draft: isDraft,
      });
    }
  };

  const handleInstantGeminiPreview = async () => {
    if (!detail || !activePhoto) return;
    setInstantBusy(true);
    try {
      if (dirty) {
        const ok = await saveDraft();
        if (!ok) return;
      }
      await api.start(detail.name, "cloud", {
        kind: "photo",
        only: [activePhoto.id],
        engine: "gemini_nano_banana",
      });
      await refreshJobs();
      notify(`Hızlı test başlatıldı: ${activePhoto.name || activePhoto.id}`, "info");
    } catch (e) {
      notify(
        e instanceof Error ? e.message : "Hızlı test başlatılamadı (Gemini anahtarını kontrol edin).",
        "error",
      );
    } finally {
      setInstantBusy(false);
    }
  };

  const handleChangePhotoModel = async (modelId: string) => {
    if (!detail || modelId === (detail.photo_model?.id || "flux3_klein")) return;
    if (dirty) {
      const ok = await saveDraft();
      if (!ok) return;
    }
    setModelBusy(true);
    try {
      const next = await api.setProjectModels(detail.name, { photo_model: modelId });
      setDetail(next);
      setDraft(next.project ? structuredClone(next.project) : null);
      setDirty(false);
      await refreshProjects();
      notify(`Fotoğraf motoru güncellendi: ${next.photo_model?.name || modelId}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Fotoğraf motoru değiştirilemedi.", "error");
    } finally {
      setModelBusy(false);
    }
  };

  const handleAiImprove = async () => {
    if (!aiStatus?.ready) {
      openSettings("ai");
      return;
    }
    const text = kind === "photo" ? activePhoto?.prompt : activeShot?.prompt;
    if (!text?.trim() || !detail) return;
    setAiBusy(true);
    try {
      const res = await api.aiRefinePrompt({
        prompt: text,
        instruction: "Doğal stüdyo ışığı, gerçekçi doku ve akıcı anlatım için sadeleştirip güçlendir; @etiketleri koru.",
        project: detail.name,
        target_model: kind === "photo" ? detail.photo_model?.id || "flux3_klein" : detail.model?.id || "ltx25",
        media_type: kind === "photo" ? "photo" : "video",
      });
      if (kind === "photo") patchPhoto((p) => ({ ...p, prompt: res.refined_prompt }));
      else patchShot((s) => ({ ...s, prompt: res.refined_prompt }));
      notify("Açıklama AI ile güçlendirildi.", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "AI iyileştirme başarısız.", "error");
    } finally {
      setAiBusy(false);
    }
  };

  const handleUploadImage = async (file: File | undefined) => {
    if (!file || !detail) return;
    setUploading(true);
    try {
      const isRefMode = kind === "photo" || activeShot?.mode === "ref" || activeShot?.mode === "control";
      const up = await api.upload(detail.name, isRefMode ? "references" : "keyframes", file);
      if (kind === "photo") {
        if (!activePhoto) {
          // Boş Fotoğraflar sekmesinde görsel yüklenirse otomatik ilk fotoğraf karesini açıp görseli bağla
          const created = await api.addPhoto(detail.name, {
            name: `Kare 1`,
            refs: [up.path],
            prompt: `Natural editorial daylight photograph featuring ${up.path.split("/").pop()?.replace(/\.[^.]+$/, "") || "product"} with authentic surfaces.`,
            variant: "distilled",
            megapixels: 1.5,
          });
          await loadDetail(detail.name, { preserveKind: true });
          setKind("photo");
          setSelectedId(created.photo.id);
        } else {
          await loadDetail(detail.name, { preserveDraft: true, preserveKind: true });
          patchPhoto((p) => addPhotoRef(p, up.path).next);
        }
      } else {
        if (!activeShot) {
          const mode = detail.model?.modes?.[0] ?? "i2v";
          const isRef = mode === "ref" || mode === "control";
          const created = await api.addShot(detail.name, {
            name: "Sahne 1",
            mode,
            ...(isRef ? { ref: up.path } : { first: up.path }),
            prompt: "Slow smooth editorial camera movement in warm diffused daylight.",
          });
          setDetail(created.detail);
          setDraft(created.detail.project ? structuredClone(created.detail.project) : null);
          setDirty(false);
          setKind("shot");
          setSelectedId(created.shot.id);
        } else {
          await loadDetail(detail.name, { preserveDraft: true, preserveKind: true });
          patchShot((s) =>
            s.mode === "ref" || s.mode === "control" ? addShotRef(s, up.path).next : { ...s, first: up.path },
          );
        }
      }
      notify(`Görsel eklendi: ${up.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Görsel yüklenemedi.", "error");
    } finally {
      setUploading(false);
      if (imgInputRef.current) imgInputRef.current.value = "";
    }
  };

  const syncSimpleLength = (durSec: number | undefined | null): number | undefined => {
    if (!durSec || !Number.isFinite(durSec) || durSec <= 0) return undefined;
    const sync = snapFramesForAudioDuration(durSec, detail?.model?.constraints);
    if (sync.exceededMax) {
      notify(
        `Ses ${durSec.toFixed(1)} sn — ${detail?.model?.display_name || "model"} tek klipte en fazla ${sync.maxSeconds.toFixed(1)} sn destekler; sahne ${sync.actualSeconds.toFixed(1)} sn'ye ayarlandı.`,
        "info",
      );
    } else {
      notify(`Sahne süresi sese eşitlendi (${sync.actualSeconds.toFixed(1)} sn / ${sync.frames} kare).`, "info");
    }
    return sync.frames;
  };

  const handleUploadAudio = async (file: File | undefined) => {
    if (!file || !detail || !activeShot) return;
    setUploading(true);
    try {
      const up = await api.upload(detail.name, "audio", file);
      await loadDetail(detail.name, { preserveDraft: true, preserveKind: true });
      const syncedFrames = syncSimpleLength(up.duration_s);
      patchShot((s) => ({
        ...s,
        audio: up.path,
        ...(detail.model?.id === "minimax_h3" ? { audio_lock: true } : {}),
        ...(syncedFrames !== undefined ? { length: syncedFrames } : {}),
      }));
      notify(`Ses eklendi: ${up.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Ses dosyası yüklenemedi.", "error");
    } finally {
      setUploading(false);
      if (audInputRef.current) audInputRef.current.value = "";
    }
  };

  const handleAddItem = async () => {
    if (!detail) return;
    if (dirty) {
      const ok = await saveDraft();
      if (!ok) return;
    }
    try {
      if (kind === "photo") {
        const res = await api.addPhoto(detail.name, {
          name: `Kare ${photos.length + 1}`,
          prompt: "Natural editorial daylight photograph showcasing the product with authentic materials.",
          variant: "distilled",
          megapixels: 1.5,
        });
        await loadDetail(detail.name, { preserveKind: true });
        setKind("photo");
        setSelectedId(res.photo.id);
      } else {
        const res = await api.addShot(detail.name, {
          name: `Sahne ${shots.length + 1}`,
          mode: detail.model?.modes?.[0] ?? "i2v",
          prompt: "Slow smooth editorial camera movement in warm diffused daylight.",
        });
        setDetail(res.detail);
        setDraft(res.detail.project ? structuredClone(res.detail.project) : null);
        setDirty(false);
        setKind("shot");
        setSelectedId(res.shot.id);
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Yeni sahne eklenemedi.", "error");
    }
  };

  const isH3 = detail?.model?.id === "minimax_h3";
  const currentComponents = useMemo(() => {
    if (Array.isArray(draft?.components)) return draft.components;
    return (detail?.model?.components ?? []).filter((c) => c.ready && !c.opt_in).map((c) => c.id);
  }, [draft?.components, detail?.model?.components]);

  const attachedPromptRefs: AttachedPromptRef[] = useMemo(() => {
    if (kind === "photo" && activePhoto) {
      const hMap = photoRefHandleMap(activePhoto);
      const tMap = photoRefTagMap(activePhoto);
      return allPhotoRefs(activePhoto).map((rp, idx) => ({
        path: rp,
        handle: hMap[rp] ?? `@gorsel${idx + 1}`,
        legacyTag: tMap[rp],
        name: rp.split("/").pop() || rp,
        thumbUrl: refUrlMap.get(rp) ?? null,
        colorIdx: idx,
      }));
    }
    if (kind === "shot" && activeShot) {
      const hMap = shotRefHandleMap(activeShot);
      const tMap = shotRefTagMap(activeShot);
      return allShotRefs(activeShot).map((rp, idx) => ({
        path: rp,
        handle: hMap[rp] ?? `@gorsel${idx + 1}`,
        legacyTag: tMap[rp],
        name: rp.split("/").pop() || rp,
        thumbUrl: refUrlMap.get(rp) ?? null,
        colorIdx: idx,
      }));
    }
    return [];
  }, [kind, activePhoto, activeShot, refUrlMap]);

  const activeHints = useMemo(() => {
    if (kind === "photo" && activePhoto) return lintPhotoPrompt(activePhoto);
    if (kind === "shot" && activeShot) {
      return lintVideoPrompt(
        activeShot,
        detail?.model?.id ?? detail?.project?.model ?? "",
        activeShotView?.settings ?? {},
        detail?.project?.components ?? undefined,
      );
    }
    return [];
  }, [kind, activePhoto, activeShot, detail?.model?.id, detail?.project?.model, detail?.project?.components, activeShotView]);

  const setH3Quality = (tier: "draft" | "balanced" | "ultra2k") => {
    if (!activeShot) return;
    const preset = tier === "draft" ? "draft" : tier === "balanced" ? "fast" : "full";
    setDraft((cur) => {
      if (!cur) return cur;
      const nextComps = new Set(Array.isArray(cur.components) ? cur.components : currentComponents);
      if (isH3) {
        nextComps.add("hybrid_unet");
        if (tier === "ultra2k") {
          nextComps.add("latent_upscaler");
          nextComps.add("regenerate_2k");
        } else {
          nextComps.delete("latent_upscaler");
          nextComps.delete("regenerate_2k");
        }
      }
      return {
        ...cur,
        ...(isH3 ? { components: Array.from(nextComps) } : {}),
        shots: (cur.shots ?? []).map((s) => (s.id === activeShot.id ? { ...s, preset } : s)),
      };
    });
    setDirty(true);
  };

  const toggleH3Realism = (on: boolean) => {
    setDraft((cur) => {
      if (!cur) return cur;
      const next = new Set(Array.isArray(cur.components) ? cur.components : currentComponents);
      if (on) next.add("realism_people");
      else next.delete("realism_people");
      return { ...cur, components: Array.from(next) };
    });
    setDirty(true);
  };

  const insertToken = (token: string) => {
    if (kind === "photo") {
      patchPhoto((p) => {
        const cur = (p.prompt ?? "").trimEnd();
        if (promptMentionsHandle(cur, token) || cur.includes(token)) return p;
        return { ...p, prompt: cur ? `${cur} ${token} ` : `${token} ` };
      });
    } else {
      patchShot((s) => {
        const cur = (s.prompt ?? "").trimEnd();
        if (promptMentionsHandle(cur, token) || cur.includes(token)) return s;
        return { ...s, prompt: cur ? `${cur} ${token} ` : `${token} ` };
      });
    }
  };

  if (!activeProject || !detail) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        {loading ? (
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        ) : (
          <>
            <p className="text-sm font-medium text-foreground">Açık bir proje seçilmedi.</p>
            <Button type="button" onClick={() => setSection("projects")}>
              Ana Sayfaya Dön
            </Button>
          </>
        )}
      </div>
    );
  }

  const photoTier =
    activePhoto?.variant === "base" ? "high" : (activePhoto?.megapixels ?? 1.5) <= 1.1 ? "draft" : "std";
  const videoTier =
    activeShot?.preset === "draft"
      ? "draft"
      : isH3 && currentComponents.includes("latent_upscaler")
        ? "ultra2k"
        : "balanced";

  const previewImgUrl =
    kind === "photo"
      ? activePhotoView?.final_url || activePhotoView?.url || activePhotoView?.inputs?.[0]?.url || null
      : activeShotView?.inputs?.first?.url || activeShotView?.inputs?.ref?.url || null;
  const previewVidUrl = kind === "shot" ? activeShotView?.output?.url ?? null : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {/* Üst Sade Stüdyo Çubuğu */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-sidebar/60 px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setSection("projects")}
            className="gap-1.5 px-2 text-xs"
          >
            <ArrowLeft className="size-3.5" />
            <span>Ana Sayfa</span>
          </Button>
          <span className="truncate text-sm font-semibold text-foreground">
            {humanizeProjectName(detail.name)}
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-muted p-0.5 text-xs">
          <button
            type="button"
            onClick={() => {
              setKind("photo");
              setSelectedId(photos[0]?.id ?? "");
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition-colors",
              kind === "photo" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground",
            )}
          >
            <Camera className="size-3.5" />
            <span>Fotoğraflar ({photos.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setKind("shot");
              setSelectedId(shots[0]?.id ?? "");
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition-colors",
              kind === "shot" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground",
            )}
          >
            <Film className="size-3.5" />
            <span>Videolar ({shots.length})</span>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setFabricOpen(true)}
            className="gap-1.5 text-xs"
          >
            <Shirt className="size-3.5 text-primary" />
            <span>Tekstil Giydir</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => setExportOpen(true)}
            className="gap-1.5 text-xs"
          >
            <PackageCheck className="size-3.5" />
            <span>Teslim & Kurgu</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setUiMode("pro")}
            title="Tüm teknik ayarlar ve tam ekran alt prompt çubuğu için Pro görünüme geç"
            className="gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <SlidersHorizontal className="size-3.5" />
            <span>Pro Görünüm</span>
          </Button>
        </div>
      </div>

      {/* Ana Alan: Merkez Önizleme + Sağ Ekspres Panel */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Önizleme Sahnesi */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center p-5">
            {runningJob ? (
              <LiveProductionMonitor job={runningJob} />
            ) : (kind === "photo" ? !activePhoto : !activeShot) ? (
              <div className="flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card/50 p-7 text-center">
                <p className="text-sm font-medium text-foreground">
                  {kind === "photo" ? "Bu projede henüz fotoğraf karesi yok" : "Bu projede henüz video sahnesi yok"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {kind === "photo"
                    ? "Yeni bir fotoğraf karesi açın ya da doğrudan ürün/ortam görseli yükleyerek başlayın."
                    : "Yeni bir video sahnesi ekleyin ya da ilk karesini yükleyin."}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <Button type="button" size="sm" onClick={handleAddItem}>
                    <Plus className="size-3.5" />
                    <span>{kind === "photo" ? "İlk Fotoğrafı Oluştur" : "İlk Videoyu Oluştur"}</span>
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => imgInputRef.current?.click()}>
                    <Upload className="size-3.5" />
                    <span>Görsel Yükle</span>
                  </Button>
                </div>
              </div>
            ) : previewVidUrl ? (
              <div className="h-full max-h-full w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-black shadow-lg">
                <StudioVideoPlayer src={previewVidUrl} />
              </div>
            ) : previewImgUrl ? (
              <div className="group relative flex h-full max-h-full w-full items-center justify-center">
                <img
                  src={previewImgUrl}
                  alt=""
                  className="max-h-full max-w-full rounded-2xl border border-border object-contain shadow-lg"
                />
                <Button
                  type="button"
                  size="icon-sm"
                  variant="secondary"
                  onClick={() =>
                    openLightbox([{ url: previewImgUrl, kind: "image", title: activePhoto?.name || detail.name }], 0)
                  }
                  className="absolute right-3 bottom-3 opacity-0 shadow-md transition-opacity group-hover:opacity-100"
                >
                  <ZoomIn className="size-4" />
                </Button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 text-center">
                <p className="text-sm text-muted-foreground">
                  {kind === "photo"
                    ? "Bu kare henüz üretilmedi. Aşağıdaki veya sağdaki referanslara göre üretmeye hazır."
                    : "Bu video henüz üretilmedi."}
                </p>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => imgInputRef.current?.click()}>
                    <Upload className="size-4" />
                    <span>Referans Görsel Ekle</span>
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setRefSheetOpen(true)}>
                    <Library className="size-4 text-primary" />
                    <span>Kütüphaneden Seç</span>
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Alt Yatay Film Şeridi */}
          <div className="flex h-22 shrink-0 items-center gap-2 overflow-x-auto border-t border-border bg-sidebar/50 px-4 py-2">
            {(kind === "photo" ? photos : shots).map((item, idx) => {
              const active = (kind === "photo" ? activePhoto?.id : activeShot?.id) === item.id;
              const pv = kind === "photo" ? detail.photos?.find((p) => p.id === item.id) : undefined;
              const sv = kind === "shot" ? detail.shots?.find((s) => s.id === item.id) : undefined;
              const thumb = pv?.final_url || pv?.url || pv?.inputs?.[0]?.url || sv?.inputs?.first?.url || sv?.inputs?.ref?.url;
              const done = pv?.state === "fresh" || sv?.state === "fresh";
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={cn(
                    "relative flex h-16 w-20 shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border transition-colors",
                    active ? "border-primary ring-2 ring-primary/30" : "border-border bg-card hover:border-input",
                  )}
                >
                  {thumb ? (
                    <img src={thumb} alt="" className="size-full object-cover" />
                  ) : (
                    <span className="font-mono text-xs text-muted-foreground">#{idx + 1}</span>
                  )}
                  <span className="absolute right-0 bottom-0 left-0 truncate bg-black/70 px-1.5 py-0.5 text-[11px] text-white">
                    {item.name || item.id}
                  </span>
                  {done && <CheckCircle2 className="absolute top-1 right-1 size-3.5 text-status-ready drop-shadow" />}
                </button>
              );
            })}
            <button
              type="button"
              onClick={handleAddItem}
              className="flex h-16 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-card/50 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
            >
              <Plus className="size-4" />
              <span>Ekle</span>
            </button>
          </div>
        </div>

        {/* Sağ Sade Ekspres Panel */}
        <aside className="flex h-full w-[392px] shrink-0 flex-col border-l border-border bg-sidebar">
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-4 p-4">
              <input
                ref={imgInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleUploadImage(e.target.files?.[0])}
              />
              <input
                ref={audInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
                className="hidden"
                onChange={(e) => handleUploadAudio(e.target.files?.[0])}
              />

              {(kind === "photo" ? !activePhoto : !activeShot) ? (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card/50 p-6 text-center">
                  <p className="text-xs text-muted-foreground">
                    {kind === "photo" ? "Bu projede henüz fotoğraf karesi yok." : "Bu projede henüz video sahnesi yok."}
                  </p>
                  <Button type="button" size="sm" onClick={handleAddItem}>
                    <Plus className="size-3.5" />
                    <span>{kind === "photo" ? "İlk Kareyi Ekle" : "İlk Videoyu Ekle"}</span>
                  </Button>
                </div>
              ) : (
                <>
                  {/* 1) Ne olsun? + Renkli @handle editörü */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="simple-prompt" className="text-xs font-semibold text-foreground">
                        1. Ne olsun?
                      </Label>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={aiBusy}
                        onClick={handleAiImprove}
                        className="h-7 gap-1 px-2 text-xs"
                      >
                        {aiBusy ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3 text-primary" />}
                        <span>AI Güzelleştir</span>
                      </Button>
                    </div>
                    <PromptHandleTextarea
                      id="simple-prompt"
                      value={(kind === "photo" ? activePhoto?.prompt : activeShot?.prompt) ?? ""}
                      onChange={(val) => {
                        if (kind === "photo") patchPhoto((p) => ({ ...p, prompt: val }));
                        else patchShot((s) => ({ ...s, prompt: val }));
                      }}
                      attachedRefs={attachedPromptRefs}
                      menuPlacement="down"
                      onSelectAsset={async (asset) => {
                        const refId = asset.default_ref_id || asset.references.find((r) => r.kind === "image")?.id;
                        if (!refId || !detail) return null;
                        try {
                          const targetDir =
                            kind === "photo" || activeShot?.mode === "ref" || activeShot?.mode === "control"
                              ? "references"
                              : "keyframes";
                          const copied = await api.libraryUseInProject(asset.id, refId, detail.name, targetDir);
                          await loadDetail(detail.name, { preserveDraft: true, preserveKind: true });
                          if (kind === "photo" && activePhoto) {
                            const res = addPhotoRef(activePhoto, copied.path, asset.name);
                            if (!res.duplicate) patchPhoto((p) => addPhotoRef(p, copied.path, asset.name).next);
                            return res.handle;
                          }
                          if (kind === "shot" && activeShot) {
                            const res = addShotRef(activeShot, copied.path, asset.name);
                            if (!res.duplicate) patchShot((s) => addShotRef(s, copied.path, asset.name).next);
                            return res.handle;
                          }
                        } catch {
                          /* ignore */
                        }
                        return null;
                      }}
                      placeholder="Örn: Sabah gün ışığında @şömine1 önünde sıcak atmosfer…"
                      editorClassName="min-h-28 max-h-48"
                    />
                    {activeHints.filter((h) => h.level === "warn").map((h, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between gap-2 rounded-lg border border-status-working/35 bg-status-working/10 px-2.5 py-1.5 text-xs text-status-working"
                      >
                        <span>{h.text}</span>
                        {h.action && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => {
                              if (kind === "photo") patchPhoto((p) => ({ ...p, ...(h.action!.patch as Partial<PhotoSpec>) }));
                              else patchShot((s) => ({ ...s, ...(h.action!.patch as Partial<Shot>) }));
                            }}
                          >
                            {h.action.label}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* 2) Referans Görseller (+ Videoda Ses) */}
                  <div className="flex flex-col gap-2.5 border-t border-border/80 pt-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground">
                        {kind === "photo" ? "2. Referans Görseller" : "2. Görsel & Ses"}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={uploading}
                          onClick={() => imgInputRef.current?.click()}
                          className="h-7 gap-1 px-2 text-xs"
                        >
                          <Upload className="size-3" />
                          <span>Yükle</span>
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          onClick={() => setRefSheetOpen(true)}
                          className="h-7 gap-1 px-2 text-xs"
                        >
                          <Library className="size-3 text-primary" />
                          <span>Kütüphane</span>
                        </Button>
                      </div>
                    </div>

                    {/* Bağlı Görseller (Renk Çerçeveli @handle Kartları — Hem Foto Hem Video!) */}
                    {attachedPromptRefs.length > 0 ? (
                      <div className="flex flex-col gap-2">
                        {attachedPromptRefs.map((refItem) => {
                          const st = refColorStyle(refItem.colorIdx);
                          return (
                            <div
                              key={refItem.path}
                              style={{ borderColor: st.border, backgroundColor: st.bg }}
                              className="flex items-center gap-2.5 rounded-xl border-2 p-2"
                            >
                              {refItem.thumbUrl ? (
                                <img
                                  src={refItem.thumbUrl}
                                  alt=""
                                  onClick={() =>
                                    openLightbox(
                                      [{ url: refItem.thumbUrl!, kind: "image", title: refItem.name }],
                                      0,
                                    )
                                  }
                                  className="size-11 shrink-0 cursor-pointer rounded-lg border border-border bg-black object-cover"
                                />
                              ) : (
                                <div className="size-11 shrink-0 rounded-lg bg-muted" />
                              )}
                              <div className="min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={() => insertToken(refItem.handle)}
                                  style={{ color: st.fg, borderColor: st.border }}
                                  title={`Prompta ${refItem.handle} ekle`}
                                  className="rounded-md border bg-background/85 px-2 py-0.5 text-xs font-semibold hover:bg-background"
                                >
                                  {refItem.handle}
                                </button>
                                <p className="mt-1 truncate text-xs text-muted-foreground">{refItem.name}</p>
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={`Kaldır: ${refItem.name}`}
                                onClick={() => {
                                  if (kind === "photo" && activePhoto) {
                                    if (activePhoto.layout === refItem.path) {
                                      patchPhoto((p) => removePhotoLayout(p));
                                    } else {
                                      patchPhoto((p) => removePhotoRef(p, refItem.path));
                                    }
                                  } else if (kind === "shot") {
                                    patchShot((s) => removeShotRef(s, refItem.path));
                                  }
                                }}
                              >
                                <X className="size-3.5" />
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {kind === "photo"
                          ? "Henüz referans görsel eklenmedi; sıfırdan üretebilir veya yukarıdan ürün/ortam ekleyebilirsiniz."
                          : "Henüz sahneye görsel eklenmedi."}
                      </p>
                    )}

                    {kind === "shot" && activeShot && (
                      <div className="mt-1 flex flex-col gap-2 border-t border-border/60 pt-3">
                        <Select
                          value={activeShot.audio || "__none__"}
                          onValueChange={(v) => {
                            if (v === "__none__") {
                              patchShot((s) => ({ ...s, audio: undefined, audio_lock: false }));
                              return;
                            }
                            const picked = (detail.assets.audio ?? []).find((a) => a.path === v);
                            const syncedFrames = syncSimpleLength(picked?.duration_s);
                            patchShot((s) => ({
                              ...s,
                              audio: v,
                              ...(isH3 ? { audio_lock: true } : {}),
                              ...(syncedFrames !== undefined ? { length: syncedFrames } : {}),
                            }));
                          }}
                        >
                          <SelectTrigger className="h-9 w-full min-w-0 bg-card text-xs">
                            <SelectValue placeholder="Ses seç (opsiyonel)" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__">Ses dosyası yok</SelectItem>
                            {(detail.assets.audio ?? []).map((a) => (
                              <SelectItem key={a.path} value={a.path} className="text-xs">
                                {a.name}{a.duration_s ? ` (${a.duration_s.toFixed(1)} sn)` : ""}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <div className="grid grid-cols-2 gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={uploading}
                            onClick={() => audInputRef.current?.click()}
                            className="h-8 gap-1 px-2 text-xs"
                          >
                            <Upload className="size-3" />
                            <span>Ses Yükle</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={voOpen ? "secondary" : "outline"}
                            onClick={() => setVoOpen((v) => !v)}
                            className="h-8 gap-1 px-2 text-xs"
                          >
                            <Mic className="size-3" />
                            <span>VoiceStudio</span>
                          </Button>
                        </div>

                        {!voOpen && activeShot.audio && (() => {
                          const att = (detail.assets.audio ?? []).find((a) => a.path === activeShot.audio);
                          return att?.url ? (
                            <audio key={att.url} controls src={att.url} className="h-8 w-full" />
                          ) : null;
                        })()}

                        {voOpen && (
                          <div className="rounded-xl border border-border/70 bg-card p-2.5">
                            <VoiceStudioPanel
                              compact
                              projectName={detail.name}
                              outputPrefix={`${activeShot.id}_vo`}
                              sampleRate={isH3 ? 48000 : 16000}
                              maxDurationHint={isH3 ? 14.3 : undefined}
                              text={voText}
                              onTextChange={setVoText}
                              placeholder="Bu sahne için seslendirme metni yazın…"
                              audioUrl={(detail.assets.audio ?? []).find((a) => a.path === activeShot.audio)?.url ?? null}
                              audioName={(detail.assets.audio ?? []).find((a) => a.path === activeShot.audio)?.name ?? null}
                              onSynthesized={(res) => {
                                setDetail(res.detail);
                                const syncedFrames = syncSimpleLength(res.voiceover.duration_s);
                                patchShot((s) => ({
                                  ...s,
                                  audio: res.voiceover.path,
                                  ...(isH3 ? { audio_lock: true } : {}),
                                  ...(syncedFrames !== undefined ? { length: syncedFrames } : {}),
                                }));
                              }}
                            />
                          </div>
                        )}

                        {isH3 && (
                          <div className="flex items-center justify-between pt-1">
                            <Label htmlFor="simple-audiolock" className="text-xs text-muted-foreground">
                              Dudak Senkronu Kilidi (AudioLock)
                            </Label>
                            <Switch
                              id="simple-audiolock"
                              checked={Boolean(activeShot.audio_lock)}
                              disabled={!activeShot.audio}
                              onCheckedChange={(v) => {
                                const att = (detail.assets.audio ?? []).find((a) => a.path === activeShot.audio);
                                const syncedFrames = v && att?.duration_s ? syncSimpleLength(att.duration_s) : undefined;
                                patchShot((s) => ({
                                  ...s,
                                  audio_lock: v,
                                  ...(syncedFrames !== undefined ? { length: syncedFrames } : {}),
                                }));
                              }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 3) Kalite & Motor */}
                  <div className="flex flex-col gap-2.5 border-t border-border/80 pt-4">
                    <span className="text-xs font-semibold text-foreground">3. Kalite & Motor</span>
                    {kind === "photo" ? (
                      <>
                        {photoModels.length > 0 && (
                          <Select
                            value={detail.photo_model?.id || "flux3_klein"}
                            disabled={modelBusy || saving}
                            onValueChange={(v) => void handleChangePhotoModel(v)}
                          >
                            <SelectTrigger aria-label="Fotoğraf motoru" className="h-9 w-full bg-card text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {photoModels.map((pm) => (
                                <SelectItem key={pm.id} value={pm.id} className="text-xs">
                                  {pm.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                        <div className="grid grid-cols-3 gap-1.5">
                          {[
                            { id: "draft", label: "Taslak", patch: { variant: "distilled" as const, megapixels: 1.0 } },
                            { id: "std", label: "Standart", patch: { variant: "distilled" as const, megapixels: 1.5 } },
                            { id: "high", label: "Yüksek", patch: { variant: "base" as const, megapixels: 2.0 } },
                          ].map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => patchPhoto((p) => ({ ...p, ...opt.patch }))}
                              className={cn(
                                "rounded-xl border py-2 text-xs font-medium transition-colors",
                                photoTier === opt.id
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-card text-foreground",
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="grid grid-cols-3 gap-1.5">
                          {[
                            { id: "draft", label: "Taslak" },
                            { id: "balanced", label: "Dengeli" },
                            { id: "ultra2k", label: "2K Ultra" },
                          ].map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setH3Quality(opt.id as "draft" | "balanced" | "ultra2k")}
                              className={cn(
                                "rounded-xl border py-2 text-xs font-medium transition-colors",
                                videoTier === opt.id
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-card text-foreground",
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        {isH3 && (
                          <div className="flex items-center justify-between pt-1">
                            <Label htmlFor="simple-realism" className="text-xs text-muted-foreground">
                              İnsan / El Gerçekçiliği
                            </Label>
                            <Switch
                              id="simple-realism"
                              checked={currentComponents.includes("realism_people")}
                              onCheckedChange={toggleH3Realism}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          </ScrollArea>

          {/* Sabit Alt Aksiyonlar */}
          <div className="flex flex-col gap-2 border-t border-border bg-card p-3.5">
            <div className="flex gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!dirty || saving}
                onClick={() => void saveDraft()}
                className="flex-1"
              >
                <Save className="size-3.5" />
                <span>Kaydet</span>
              </Button>
              {kind === "photo" && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={saving || instantBusy || !activePhoto}
                  onClick={() => void handleInstantGeminiPreview()}
                  title="Gemini ile 0 CU hızlı önizleme"
                  className="flex-1"
                >
                  {instantBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5 text-primary" />}
                  <span>Hızlı Test</span>
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={saving || (kind === "photo" ? !activePhoto : !activeShot)}
                onClick={() => void handleRun(true)}
                className="flex-1"
              >
                <Zap className="size-3.5" />
                <span>Taslak</span>
              </Button>
            </div>
            <Button
              type="button"
              disabled={saving || (kind === "photo" ? !activePhoto : !activeShot)}
              onClick={() => void handleRun(false)}
              className="h-10 w-full text-xs font-semibold"
            >
              <Play className="size-4" />
              <span>Üret (Colab)</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExportOpen(true)}
              className="w-full text-xs"
            >
              <PackageCheck className="size-3.5" />
              <span>Etsy & Reels Teslim Et (0 CU)</span>
            </Button>
          </div>
        </aside>
      </div>

      <VisualReferenceSheet
        open={refSheetOpen}
        onOpenChange={setRefSheetOpen}
        detail={detail}
        targetLabel={kind === "photo" ? "Fotoğraf Referansı" : "Sahne Görseli"}
        singleSelect={false}
        currentPaths={attachedPromptRefs.map((r) => r.path)}
        onRefreshAssets={() => loadDetail(detail.name, { preserveDraft: true, preserveKind: true })}
        onPickProjectPath={(relPath, label) => {
          if (kind === "photo") {
            if (!activePhoto) return;
            const res = addPhotoRef(activePhoto, relPath, label);
            if (!res.duplicate) patchPhoto((p) => addPhotoRef(p, relPath, label).next);
            notify(`Referans (${res.handle}): ${label}`, res.duplicate ? "info" : "success");
          } else if (activeShot) {
            const res = addShotRef(activeShot, relPath, label);
            if (!res.duplicate) patchShot((s) => addShotRef(s, relPath, label).next);
            notify(`Görsel (${res.handle}): ${label}`, res.duplicate ? "info" : "success");
          }
        }}
      />

      <FabricWrapDialog
        open={fabricOpen}
        onOpenChange={setFabricOpen}
        detail={detail}
        onRendered={(next) => {
          setDetail(next);
          void refreshProjects();
        }}
      />

      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        detail={detail}
        initialTab={kind === "photo" ? "etsy" : "edit"}
        onUpdated={async () => {
          await loadDetail(detail.name, { preserveKind: true });
        }}
      />
    </div>
  );
}
