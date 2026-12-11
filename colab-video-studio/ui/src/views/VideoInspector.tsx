import { useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Dices,
  FastForward,
  Film,
  ImagePlus,
  Library,
  Loader2,
  Mic,
  Pencil,
  Play,
  Save,
  SlidersHorizontal,
  Upload,
  Wand2,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";
import { api, InputKey, ModelInfo, ProjectDetail, Shot, ShotView } from "@/api";
import { DirectorControlsBar } from "@/components/DirectorControlsBar";
import { StudioHalfSheet } from "@/components/StudioHalfSheet";
import { SegmentedTabs, VideoModePicker, VideoModelPicker } from "@/components/StudioPickers";
import { VisualReferenceSheet } from "@/components/VisualReferenceSheet";
import { VoiceStudioPanel } from "@/components/VoiceStudioPanel";
import { snapFramesForAudioDuration } from "@/lib/audioSync";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "@/context/StudioContext";
import { getDragMedia, isMediaDragEvent } from "@/lib/dnd";
import {
  addShotRef,
  allShotRefs as collectShotRefs,
  promptMentionsHandle,
  refColorStyle,
  removeShotRef,
  renameShotRefHandle,
  setPrimaryShotRef,
  shotRefHandleMap,
  shotRefTagMap,
} from "@/lib/refTags";
import { cn } from "@/lib/utils";

type InspectorTab = "media" | "audio" | "settings";

const INPUT_LABELS: Record<InputKey, string> = {
  first: "İlk Kare",
  last: "Son Kare",
  control: "Kontrol Videosu",
  ref: "Ana Referans",
};

const PRESET_LABELS: Record<string, string> = {
  draft: "Taslak (4 adım)",
  fast: "Hızlı (8 adım)",
  anyflow2: "AnyFlow 2.0 (4 adım · NVIDIA DTR)",
  full: "Tam Kalite (20 adım)",
  pro_distill: "Pro Distill (29B INT8 · 10 adım)",
  lite_distill: "Lite Hızlı (3B INT8 · 10 adım)",
  lite_full: "Lite Tam (3B INT8 · 50 adım CFG)",
  pro_full: "Pro Tam BF16 (29B · 50 adım MagCache)",
};

type Props = {
  detail: ProjectDetail;
  model: ModelInfo | null;
  shot: Shot;
  view: ShotView | undefined;
  dirty: boolean;
  saving: boolean;
  width?: number;
  onPatch: (updater: (prev: Shot) => Shot) => void;
  onSave: () => Promise<void>;
  onRun: (draft: boolean) => Promise<void>;
  onExtend: () => Promise<void>;
  onRefreshAssets: () => Promise<void>;
  onDetailUpdated: (detail: ProjectDetail) => void;
  onChangeVideoModel?: (modelId: string) => Promise<void>;
};

export function VideoInspector({
  detail,
  model,
  shot,
  view,
  dirty,
  saving,
  width,
  onPatch,
  onSave,
  onRun,
  onExtend,
  onRefreshAssets,
  onDetailUpdated,
  onChangeVideoModel,
}: Props) {
  const { notify, openLightbox, models, requestRun } = useStudio();
  const [switchingModel, setSwitchingModel] = useState(false);
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const audioUploadRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<InputKey>("first");
  const [tab, setTab] = useState<InspectorTab>("media");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [postBusy, setPostBusy] = useState(false);
  const [dropKey, setDropKey] = useState<InputKey | "extra_ref" | null>(null);
  const [voSheetOpen, setVoSheetOpen] = useState(false);
  const [voText, setVoText] = useState("");
  const [audioUploading, setAudioUploading] = useState(false);
  const [compBusy, setCompBusy] = useState(false);
  const [pickerKey, setPickerKey] = useState<InputKey | "extra_ref" | null>(null);
  const [editingHandlePath, setEditingHandlePath] = useState<string | null>(null);
  const [editingHandleVal, setEditingHandleVal] = useState("");

  const patch = (p: Partial<Shot>) => onPatch((prev) => ({ ...prev, ...p }));
  const activeModelId = model?.id || detail.project?.model;
  const isMiniMaxH3 = activeModelId === "minimax_h3";
  const isKandinsky6 = activeModelId === "kandinsky6";
  const currentComponents = useMemo(() => {
    if (Array.isArray(detail.project?.components)) return detail.project.components;
    return (model?.components ?? []).filter((c) => c.ready && !c.opt_in).map((c) => c.id);
  }, [detail.project?.components, model?.components]);
  const hybridEnabled = currentComponents.includes("hybrid_unet");

  const applyAudioDurationSync = (durSec: number | undefined | null): number | undefined => {
    if (!durSec || !Number.isFinite(durSec) || durSec <= 0) return undefined;
    const sync = snapFramesForAudioDuration(durSec, model?.constraints);
    if (sync.exceededMax) {
      notify(
        `Ses ${durSec.toFixed(1)} sn — ${model?.display_name || "model"} tek klipte en fazla ${sync.maxSeconds.toFixed(1)} sn destekler; sahne ${sync.actualSeconds.toFixed(1)} sn'ye ayarlandı.`,
        "info",
      );
    } else {
      notify(`Sahne süresi sese eşitlendi (${sync.actualSeconds.toFixed(1)} sn / ${sync.frames} kare).`, "info");
    }
    return sync.frames;
  };

  const handleAudioFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setAudioUploading(true);
    try {
      const uploaded = await api.upload(detail.name, "audio", file);
      await onRefreshAssets();
      const syncedFrames = applyAudioDurationSync(uploaded.duration_s);
      patch({
        audio: uploaded.path,
        ...(isMiniMaxH3 ? { audio_lock: true } : {}),
        ...(syncedFrames !== undefined ? { length: syncedFrames } : {}),
      });
      notify(`Ses dosyası yüklendi: ${uploaded.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Ses dosyası yüklenemedi.", "error");
    } finally {
      setAudioUploading(false);
      if (audioUploadRef.current) audioUploadRef.current.value = "";
    }
  };

  const toggleProjectComponent = async (compId: string, enabled: boolean, shotPatch?: Partial<Shot>) => {
    if (!detail.project) return;
    setCompBusy(true);
    try {
      const next = new Set(currentComponents);
      if (enabled) {
        next.add(compId);
        if (compId === "regenerate_2k") next.add("latent_upscaler");
      } else {
        next.delete(compId);
        if (compId === "latent_upscaler") next.delete("regenerate_2k");
      }
      const mergedShot = shotPatch ? { ...shot, ...shotPatch } : shot;
      const nextShots = (detail.project.shots ?? []).map((s) =>
        s.id === mergedShot.id ? mergedShot : s,
      );
      const saved = await api.save(detail.name, {
        ...detail.project,
        components: Array.from(next),
        shots: nextShots,
      });
      onDetailUpdated(saved);
      notify("Proje Colab paket ayarları güncellendi (0 CU).", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Paket ayarı kaydedilemedi.", "error");
    } finally {
      setCompBusy(false);
    }
  };

  const allShotRefs = useMemo(() => collectShotRefs(shot), [shot.ref, shot.refs]);
  const refTagMap = useMemo(() => shotRefTagMap(shot), [shot.ref, shot.refs, shot.ref_tags]);
  const handleMap = useMemo(
    () => shotRefHandleMap(shot),
    [shot.ref, shot.refs, shot.ref_handles],
  );

  const insertTokenToPrompt = (token: string) => {
    onPatch((prev) => {
      const cur = (prev.prompt ?? "").trimEnd();
      if (promptMentionsHandle(cur, token) || cur.includes(token)) return prev;
      return { ...prev, prompt: cur ? `${cur} ${token} ` : `${token} ` };
    });
  };

  const commitRenameHandle = (relPath: string) => {
    const raw = editingHandleVal.trim();
    if (raw) {
      onPatch((prev) => renameShotRefHandle(prev, relPath, raw));
    }
    setEditingHandlePath(null);
    setEditingHandleVal("");
  };

  const addExtraRef = (relPath: string, preferredHandle?: string) => {
    onPatch((prev) => addShotRef(prev, relPath, preferredHandle).next);
  };

  const removeExtraRef = (relPath: string) => {
    onPatch((prev) => removeShotRef(prev, relPath));
  };

  const snapFrames = (val: number): number => {
    const c = model?.constraints;
    if (!c) return val;
    const minF = c.min_frames ?? 17;
    const maxF = c.max_frames ?? 257;
    const step = Math.max(1, c.frame_step ?? 1);
    const base = c.frame_base ?? 1;
    const clamped = Math.max(minF, Math.min(maxF, Math.round(val)));
    const k = Math.max(0, Math.round((clamped - base) / step));
    let out = base + k * step;
    while (out < minF) out += step;
    while (out > maxF) out -= step;
    return out;
  };

  const modeInputs = model?.mode_inputs?.[shot.mode];
  const visibleInputKeys: InputKey[] = useMemo(() => {
    if (!modeInputs) return ["first"];
    return [...modeInputs.required, ...modeInputs.optional];
  }, [modeInputs]);

  const mediaCandidates = useMemo(() => {
    const images = [
      ...(detail.assets.keyframes ?? []),
      ...(detail.assets.references ?? []),
      ...(detail.assets.designs ?? []),
    ];
    const controls = [...(detail.assets.control ?? []), ...(detail.assets.blender_videos ?? [])];
    return { images, controls };
  }, [detail.assets]);

  const fps = model?.constraints?.fps ?? 24;
  const frameCount = shot.length ?? view?.frames ?? model?.constraints?.default_frames ?? 121;
  const seconds = (frameCount / fps).toFixed(1);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    const targetKey = uploadTargetRef.current;
    const kind = targetKey === "control" ? "control" : targetKey === "ref" ? "references" : "keyframes";
    try {
      const uploaded = await api.upload(detail.name, kind, file);
      await onRefreshAssets();
      if (targetKey === "ref") {
        onPatch((prev) => setPrimaryShotRef(prev, uploaded.path).next);
      } else {
        onPatch((prev) => ({ ...prev, [targetKey]: uploaded.path }));
      }
      notify(`${INPUT_LABELS[targetKey]} yüklendi: ${uploaded.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Dosya yüklenemedi.", "error");
    } finally {
      if (uploadRef.current) uploadRef.current.value = "";
    }
  };

  const handleDropOnInput = async (key: InputKey | "extra_ref", e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDropKey(null);
    const targetKind = key === "control" ? "control" : key === "ref" || key === "extra_ref" ? "references" : "keyframes";
    const applyPath = (relPath: string, label: string, preferredHandle?: string) => {
      if (key === "extra_ref") {
        const res = addShotRef(shot, relPath, preferredHandle);
        addExtraRef(relPath, preferredHandle);
        notify(
          res.duplicate
            ? `${label} zaten ekli (${res.handle}).`
            : `Ek referans eklendi (${res.handle}): ${label}`,
          res.duplicate ? "info" : "success",
        );
      } else if (key === "ref") {
        const res = setPrimaryShotRef(shot, relPath, preferredHandle);
        onPatch((prev) => setPrimaryShotRef(prev, relPath, preferredHandle).next);
        notify(`${INPUT_LABELS[key]} atandı (${res.handle}): ${label}`, "success");
      } else {
        onPatch((prev) => ({ ...prev, [key]: relPath }));
        notify(`${INPUT_LABELS[key]} atandı: ${label}`, "success");
      }
    };
    const internal = getDragMedia(e);
    if (internal) {
      try {
        if (internal.source === "library") {
          const copied = await api.libraryUseInProject(internal.assetId, internal.refId, detail.name, targetKind);
          await onRefreshAssets();
          applyPath(copied.path, internal.label, internal.label);
        } else if (internal.source === "project") {
          if (internal.project === detail.name) {
            applyPath(internal.relPath, internal.label);
          } else {
            const copied = await api.copyAssetFromProject(detail.name, {
              source_project: internal.project,
              rel_path: internal.relPath,
              kind: targetKind,
            });
            await onRefreshAssets();
            applyPath(copied.path, internal.label);
          }
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : "Bırakılan medya atanamadı.", "error");
      }
      return;
    }
    const file = e.dataTransfer.files?.[0];
    if (file) {
      if (key === "extra_ref") {
        try {
          const uploaded = await api.upload(detail.name, "references", file);
          await onRefreshAssets();
          addExtraRef(uploaded.path);
          notify(`Ek referans yüklendi: ${uploaded.name}`, "success");
        } catch (err) {
          notify(err instanceof Error ? err.message : "Dosya yüklenemedi.", "error");
        }
      } else {
        uploadTargetRef.current = key;
        await handleUpload(file);
      }
    }
  };

  const attachedAudioAsset = useMemo(
    () => (detail.assets.audio ?? []).find((a) => a.path === shot.audio) ?? null,
    [detail.assets.audio, shot.audio],
  );

  const post = shot.post ?? {};
  const patchPost = (p: Partial<NonNullable<Shot["post"]>>) => patch({ post: { ...post, ...p } });

  const handleRunLocalPost = async () => {
    setPostBusy(true);
    try {
      if ((post.upscaler ?? "lanczos") === "seedvr2") {
        if (dirty) await onSave();
        requestRun({
          title: `SeedVR2 Son-İşlem — ${shot.name || shot.id}`,
          kind: "media",
          project: detail.name,
          media_params: {
            task: "post",
            shot_id: shot.id,
            deflicker: Boolean(post.deflicker),
            upscale: post.upscale ?? 2,
            upscaler: "seedvr2",
            color_grade: post.color_grade || "none",
          },
        });
      } else {
        const res = await api.shotPost(detail.name, shot.id, {
          deflicker: Boolean(post.deflicker),
          upscale: post.upscale ?? 1,
          upscaler: "lanczos",
          color_grade: post.color_grade || "none",
        });
        onDetailUpdated(res.detail);
        notify(`Yerel son-işlem uygulandı (${res.post.width}×${res.post.height}).`, "success");
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Son işlem uygulanamadı.", "error");
    } finally {
      setPostBusy(false);
    }
  };

  const refCount = shot.mode === "ref" || shot.mode === "control" ? allShotRefs.length : visibleInputKeys.filter((k) => Boolean(shot[k])).length;

  return (
    <aside
      aria-label="Video sahne ayarları"
      style={width ? { width: `${width}px` } : undefined}
      className={cn(
        "flex h-full shrink-0 flex-col border-l border-border bg-sidebar",
        !width && "w-[384px]",
      )}
    >
      {/* Sadeleştirilmiş Üst Başlık */}
      <div className="flex flex-col gap-2.5 border-b border-border/80 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <input
            aria-label="Sahne adı"
            value={shot.name ?? ""}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder={shot.id}
            className="min-w-0 flex-1 truncate rounded-md border border-transparent bg-transparent px-1.5 py-0.5 -ml-1.5 text-sm font-semibold text-foreground outline-none transition-colors hover:border-border focus:border-input focus:bg-card"
          />
          {dirty && (
            <span className="shrink-0 rounded-full bg-status-working/15 px-2 py-0.5 text-xs font-medium text-status-working">
              Kaydedilmedi
            </span>
          )}
        </div>

        {/* Video Modeli + Üretim Modu (Zengin Kartlı Açılır Seçiciler) */}
        <div className="grid grid-cols-2 gap-2">
          {onChangeVideoModel && models.length > 0 ? (
            <VideoModelPicker
              models={models}
              value={model?.id || detail.project?.model || "ltx25"}
              disabled={saving}
              busy={switchingModel}
              onChange={async (v) => {
                if (v === (model?.id || detail.project?.model)) return;
                setSwitchingModel(true);
                try {
                  await onChangeVideoModel(v);
                } finally {
                  setSwitchingModel(false);
                }
              }}
            />
          ) : (
            <div className="flex h-[50px] flex-col justify-center rounded-xl border border-white/[0.08] bg-card/70 px-2.5">
              <span className="text-[9.5px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
                Model
              </span>
              <span className="truncate text-xs font-semibold text-muted-foreground">
                {model?.display_name || detail.project?.model}
              </span>
            </div>
          )}

          <VideoModePicker
            model={model}
            value={shot.mode}
            onChange={(v) => {
              onPatch((prev) => {
                const next: Shot = { ...prev, mode: v };
                if (isMiniMaxH3 && !hybridEnabled && (v === "ref" || v === "control") && next.preset === "fast") {
                  delete next.preset;
                }
                if (v === "ref" && !next.ref && next.first && !next.first.endsWith("/first_frame.png")) {
                  return addShotRef(next, next.first).next;
                }
                return next;
              });
            }}
          />
        </div>

        {/* 3 Sekmeli Kayarak Hareket Eden Panel Seçici */}
        <SegmentedTabs
          ariaLabel="Video paneli sekmeleri"
          value={tab}
          onValueChange={setTab}
          items={[
            { id: "media", label: "Medya", badge: refCount, icon: ImagePlus },
            { id: "audio", label: "Ses & Yönetmen", icon: Mic },
            { id: "settings", label: "Ayarlar", icon: SlidersHorizontal },
          ]}
        />
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div key={tab} className="studio-view-enter flex flex-col gap-5 p-4">
          <input
            ref={uploadRef}
            type="file"
            accept="image/*,video/*"
            className="hidden"
            onChange={(e) => handleUpload(e.target.files?.[0])}
          />
          <input
            ref={audioUploadRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
            className="hidden"
            onChange={(e) => handleAudioFileUpload(e.target.files?.[0])}
          />

          {/* SEKME 1: MEDYA (Referanslar renkli çerçeveli + satır içi @etiket düzenleme) */}
          {tab === "media" && (
            <>
              {visibleInputKeys.map((key) => {
                const list = key === "control" ? mediaCandidates.controls : mediaCandidates.images;
                const currentVal = (shot[key] as string | undefined) ?? "";
                const required = modeInputs?.required.includes(key);
                const resolvedUrl =
                  view?.inputs?.[key]?.url || list.find((a) => a.path === currentVal)?.url || null;
                const refIdx = key === "ref" ? allShotRefs.indexOf(currentVal) : -1;
                const colorSt = refIdx >= 0 ? refColorStyle(refIdx) : null;
                const handle = key === "ref" && currentVal ? (handleMap[currentVal] ?? "@gorsel1") : null;
                const tag = key === "ref" && currentVal ? refTagMap[currentVal] : undefined;
                const isEditing = key === "ref" && currentVal && editingHandlePath === currentVal;

                return (
                  <div
                    key={key}
                    onDragOver={(e) => {
                      if (!isMediaDragEvent(e)) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "copy";
                      if (dropKey !== key) setDropKey(key);
                    }}
                    onDragLeave={() => {
                      if (dropKey === key) setDropKey(null);
                    }}
                    onDrop={(e) => handleDropOnInput(key, e)}
                    className={cn(
                      "flex flex-col gap-2 rounded-xl transition-colors",
                      dropKey === key && "studio-drop-active p-1",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground">
                        {INPUT_LABELS[key]}
                        {required ? " *" : ""}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            uploadTargetRef.current = key;
                            uploadRef.current?.click();
                          }}
                          className="h-7 gap-1 px-2 text-xs"
                        >
                          <Upload className="size-3" aria-hidden="true" />
                          <span>Yükle</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={() => setPickerKey(key)}
                          className="h-7 gap-1 px-2 text-xs"
                        >
                          <Library className="size-3 text-primary" aria-hidden="true" />
                          <span>{currentVal ? "Değiştir" : "Seç"}</span>
                        </Button>
                      </div>
                    </div>

                    {currentVal ? (
                      <div
                        style={
                          colorSt
                            ? { borderColor: colorSt.border, backgroundColor: colorSt.bg }
                            : undefined
                        }
                        className={cn(
                          "flex flex-col gap-2 rounded-xl p-2.5",
                          colorSt ? "border-2" : "border border-border bg-card",
                        )}
                      >
                        <div className="flex items-center gap-2.5">
                          {resolvedUrl ? (
                            key === "control" ? (
                              <video
                                src={resolvedUrl}
                                muted
                                className="h-12 w-16 shrink-0 rounded-lg border border-border bg-black object-cover"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  openLightbox(
                                    [
                                      {
                                        url: resolvedUrl,
                                        kind: "image",
                                        title: currentVal.split("/").pop() || currentVal,
                                        project: detail.name,
                                        relPath: currentVal,
                                      },
                                    ],
                                    0,
                                  )
                                }
                                className="group relative h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-border bg-black"
                              >
                                <img src={resolvedUrl} alt="" className="size-full object-cover" />
                                <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                                  <ZoomIn className="size-3.5 text-white" />
                                </span>
                              </button>
                            )
                          ) : (
                            <div className="flex h-12 w-16 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                              <Film className="size-4" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            {handle && colorSt && (
                              <div className="mb-1 flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => insertTokenToPrompt(handle)}
                                  style={{ color: colorSt.fg, borderColor: colorSt.border }}
                                  title={`${tag ? `${tag} — ` : ""}Prompta ${handle} ekle`}
                                  className="rounded-md border bg-background/85 px-2 py-0.5 text-xs font-semibold transition-colors hover:bg-background"
                                >
                                  {handle}
                                </button>
                                <button
                                  type="button"
                                  title="Etiket adını düzenle"
                                  aria-label={`Etiketi düzenle: ${handle}`}
                                  onClick={() => {
                                    setEditingHandlePath(currentVal);
                                    setEditingHandleVal(handle);
                                  }}
                                  className="rounded p-1 text-muted-foreground hover:bg-background/70 hover:text-foreground"
                                >
                                  <Pencil className="size-3" />
                                </button>
                              </div>
                            )}
                            <p className="truncate text-xs font-medium text-foreground">
                              {currentVal.split("/").pop()}
                            </p>
                          </div>

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`${INPUT_LABELS[key]} kaldır`}
                            onClick={() => {
                              if (key === "ref") {
                                onPatch((prev) => removeShotRef(prev, currentVal));
                              } else {
                                patch({ [key]: undefined });
                              }
                            }}
                          >
                            <X className="size-3.5" />
                          </Button>
                        </div>

                        {isEditing && (
                          <div className="flex items-center gap-1.5">
                            <Input
                              value={editingHandleVal}
                              onChange={(e) => setEditingHandleVal(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") commitRenameHandle(currentVal);
                                if (e.key === "Escape") setEditingHandlePath(null);
                              }}
                              placeholder="@etiket"
                              className="h-7 flex-1 bg-background text-xs"
                            />
                            <Button type="button" size="xs" onClick={() => commitRenameHandle(currentVal)}>
                              <Check className="size-3" />
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPickerKey(key)}
                        className="flex h-11 items-center justify-between rounded-xl border border-dashed border-border bg-card/40 px-3 text-xs text-muted-foreground transition-colors hover:border-input hover:bg-card hover:text-foreground"
                      >
                        <span className="inline-flex items-center gap-2">
                          {key === "control" ? <Film className="size-4" /> : <ImagePlus className="size-4" />}
                          <span>{INPUT_LABELS[key]} ekle</span>
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}

              {/* Çoklu Ek Referanslar */}
              {(shot.mode === "ref" || shot.mode === "control") && (
                <div
                  onDragOver={(e) => {
                    if (!isMediaDragEvent(e)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "copy";
                    if (dropKey !== "extra_ref") setDropKey("extra_ref");
                  }}
                  onDragLeave={() => {
                    if (dropKey === "extra_ref") setDropKey(null);
                  }}
                  onDrop={(e) => handleDropOnInput("extra_ref", e)}
                  className={cn(
                    "flex flex-col gap-2.5 border-t border-border/80 pt-4 transition-colors",
                    dropKey === "extra_ref" && "studio-drop-active p-1",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      Ek Referanslar ({(shot.refs ?? []).length}/8)
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      disabled={(shot.refs ?? []).length >= 8}
                      onClick={() => setPickerKey("extra_ref")}
                      className="h-7 gap-1 px-2 text-xs"
                    >
                      <ImagePlus className="size-3" aria-hidden="true" />
                      <span>Referans Ekle</span>
                    </Button>
                  </div>

                  {(shot.refs ?? []).length > 0 ? (
                    <div className="flex flex-col gap-2">
                      {(shot.refs ?? []).map((relPath, idx) => {
                        const slotIdx = allShotRefs.indexOf(relPath);
                        const st = refColorStyle(slotIdx >= 0 ? slotIdx : idx + 1);
                        const handle = handleMap[relPath] ?? `@gorsel${idx + 2}`;
                        const tag = refTagMap[relPath];
                        const thumbUrl =
                          mediaCandidates.images.find((a) => a.path === relPath)?.url ||
                          (view?.inputs as Record<string, { url?: string | null }> | undefined)?.[`ref_${idx + 1}`]?.url ||
                          null;
                        const isEditing = editingHandlePath === relPath;

                        return (
                          <div
                            key={relPath}
                            style={{ borderColor: st.border, backgroundColor: st.bg }}
                            className="flex flex-col gap-2 rounded-xl border-2 p-2.5"
                          >
                            <div className="flex items-center gap-2.5">
                              {thumbUrl ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openLightbox(
                                      [
                                        {
                                          url: thumbUrl,
                                          kind: "image",
                                          title: relPath.split("/").pop() || relPath,
                                          project: detail.name,
                                          relPath,
                                        },
                                      ],
                                      0,
                                    )
                                  }
                                  className="group relative h-11 w-14 shrink-0 overflow-hidden rounded-lg border border-border bg-black"
                                >
                                  <img src={thumbUrl} alt="" className="size-full object-cover" />
                                  <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                                    <ZoomIn className="size-3 text-white" />
                                  </span>
                                </button>
                              ) : (
                                <div className="flex h-11 w-14 shrink-0 items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground">
                                  #{idx + 2}
                                </div>
                              )}

                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => insertTokenToPrompt(handle)}
                                    style={{ color: st.fg, borderColor: st.border }}
                                    title={`${tag ? `${tag} — ` : ""}Prompta ${handle} ekle`}
                                    className="truncate rounded-md border bg-background/85 px-2 py-0.5 text-xs font-semibold transition-colors hover:bg-background"
                                  >
                                    {handle}
                                  </button>
                                  <button
                                    type="button"
                                    title="Etiket adını düzenle"
                                    aria-label={`Etiketi düzenle: ${handle}`}
                                    onClick={() => {
                                      setEditingHandlePath(relPath);
                                      setEditingHandleVal(handle);
                                    }}
                                    className="rounded p-1 text-muted-foreground hover:bg-background/70 hover:text-foreground"
                                  >
                                    <Pencil className="size-3" />
                                  </button>
                                </div>
                                <p className="mt-1 truncate text-xs text-muted-foreground" title={relPath}>
                                  {relPath.split("/").pop()}
                                </p>
                              </div>

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={`Referansı kaldır: ${relPath}`}
                                onClick={() => removeExtraRef(relPath)}
                              >
                                <X className="size-3.5" />
                              </Button>
                            </div>

                            {isEditing && (
                              <div className="flex items-center gap-1.5">
                                <Input
                                  value={editingHandleVal}
                                  onChange={(e) => setEditingHandleVal(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") commitRenameHandle(relPath);
                                    if (e.key === "Escape") setEditingHandlePath(null);
                                  }}
                                  placeholder="@etiket"
                                  className="h-7 flex-1 bg-background text-xs"
                                />
                                <Button type="button" size="xs" onClick={() => commitRenameHandle(relPath)}>
                                  <Check className="size-3" />
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Karakter, kıyafet, ürün ve mekan için 9 görsele kadar ekleyip promptta kendi @etiket adıyla çağırabilirsiniz.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {/* SEKME 2: SES & YÖNETMEN (VoiceStudio ferah çekmecede açılır) */}
          {tab === "audio" && (
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-foreground">Kamera, Lens & Işık</span>
                <DirectorControlsBar
                  kind="video"
                  director={shot.director}
                  prompt={shot.prompt ?? ""}
                  onApply={(nextDir, composedPrompt, motionObj) =>
                    patch({
                      director: nextDir,
                      prompt: composedPrompt,
                      ...(motionObj?.camera_lora_key ? { camera_lora: motionObj.camera_lora_key } : {}),
                    })
                  }
                />
              </div>

              <div className="flex flex-col gap-3 border-t border-border/80 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">Dış Ses & Dudak Senkronu (0 CU)</span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={audioUploading}
                    onClick={() => audioUploadRef.current?.click()}
                    className="h-7 gap-1 px-2 text-xs"
                  >
                    {audioUploading ? <Loader2 className="size-3 animate-spin" /> : <Upload className="size-3" />}
                    <span>Ses Yükle</span>
                  </Button>
                </div>

                {(detail.assets.audio ?? []).length > 0 && (
                  <Select
                    value={shot.audio || "__none__"}
                    onValueChange={(v) => {
                      if (v === "__none__") {
                        patch({ audio: undefined, audio_lock: false });
                        return;
                      }
                      const picked = (detail.assets.audio ?? []).find((a) => a.path === v);
                      const syncedFrames = applyAudioDurationSync(picked?.duration_s);
                      patch({
                        audio: v,
                        ...(isMiniMaxH3 ? { audio_lock: true } : {}),
                        ...(syncedFrames !== undefined ? { length: syncedFrames } : {}),
                      });
                    }}
                  >
                    <SelectTrigger aria-label="Sahne ses dosyası" className="h-9 w-full bg-card text-xs">
                      <SelectValue placeholder="Ses dosyası seç" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Bağlı ses yok</SelectItem>
                      {(detail.assets.audio ?? []).map((a) => (
                        <SelectItem key={a.path} value={a.path} className="text-xs">
                          {a.name}{a.duration_s ? ` (${a.duration_s.toFixed(1)} sn)` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {attachedAudioAsset?.url && (
                  <audio key={attachedAudioAsset.url} controls src={attachedAudioAsset.url} className="h-9 w-full" />
                )}

                {attachedAudioAsset?.duration_s &&
                  Math.abs(frameCount / fps - attachedAudioAsset.duration_s) > 0.6 && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-status-working/40 bg-status-working/10 px-3 py-2 text-xs">
                      <span className="text-status-working">
                        Sahne {seconds} sn, ses {attachedAudioAsset.duration_s.toFixed(1)} sn
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          const f = applyAudioDurationSync(attachedAudioAsset.duration_s);
                          if (f !== undefined) patch({ length: f });
                        }}
                      >
                        Süreye Eşitle
                      </Button>
                    </div>
                  )}

                {isKandinsky6 && (
                  <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-3">
                    <Label htmlFor="k6-audio-caption" className="text-xs font-medium text-foreground">
                      Kandinsky 6.0 Ses &amp; Ortam Tarifi (44.1 kHz)
                    </Label>
                    <Textarea
                      id="k6-audio-caption"
                      rows={3}
                      value={shot.audio_caption ?? ""}
                      onChange={(e) => patch({ audio_caption: e.target.value || undefined })}
                      placeholder="Örn: Clear warm female voice, quiet living room acoustics, soft cardboard piece click on oak table, no music."
                      className="bg-background text-xs"
                    />
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      Konuşma repliklerini ana sahne promptunda <code className="font-mono">&lt;S&gt;merhaba&lt;E&gt;</code> içine yazın; ses tonunu ve ortam efektlerini buraya ekleyin.
                    </p>
                  </div>
                )}

                {isMiniMaxH3 && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
                    <div className="min-w-0">
                      <Label htmlFor="shot-audio-lock" className="text-xs font-medium text-foreground">
                        Tam Ses Kilidi (AudioLock)
                      </Label>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Dudak hareketini bağlı sese milisaniye hassasiyetinde kilitler.
                      </p>
                    </div>
                    <Switch
                      id="shot-audio-lock"
                      checked={Boolean(shot.audio_lock)}
                      disabled={!shot.audio}
                      onCheckedChange={(v) => {
                        const syncedFrames =
                          v && attachedAudioAsset?.duration_s
                            ? applyAudioDurationSync(attachedAudioAsset.duration_s)
                            : undefined;
                        patch({
                          audio_lock: v,
                          ...(syncedFrames !== undefined ? { length: syncedFrames } : {}),
                        });
                      }}
                    />
                  </div>
                )}

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setVoSheetOpen(true)}
                  className="w-full gap-2"
                >
                  <Mic className="size-4 text-primary" aria-hidden="true" />
                  <span>Geniş Seslendirme Stüdyosunu Aç (0 CU)</span>
                </Button>
              </div>
            </div>
          )}

          {/* SEKME 3: AYARLAR */}
          {tab === "settings" && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="shot-length" className="text-xs text-muted-foreground">
                    Kare Sayısı ({seconds} sn)
                  </Label>
                  <Input
                    id="shot-length"
                    type="number"
                    min={model?.constraints?.min_frames ?? 17}
                    max={model?.constraints?.max_frames ?? 257}
                    step={model?.constraints?.frame_step ?? 8}
                    value={shot.length ?? frameCount}
                    onChange={(e) =>
                      patch({ length: e.target.value === "" ? undefined : Number(e.target.value) })
                    }
                    onBlur={() => {
                      if (typeof shot.length === "number" && Number.isFinite(shot.length)) {
                        const snapped = snapFrames(shot.length);
                        if (snapped !== shot.length) patch({ length: snapped });
                      }
                    }}
                    className="h-9 bg-card font-mono text-xs tabular-nums"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="shot-preset" className="text-xs text-muted-foreground">
                    Kalite Profili
                  </Label>
                  <Select
                    value={
                      isMiniMaxH3 && !hybridEnabled && (shot.mode === "ref" || shot.mode === "control") && shot.preset === "fast"
                        ? "__default__"
                        : shot.preset ?? "__default__"
                    }
                    onValueChange={(v) => patch({ preset: v === "__default__" ? undefined : v })}
                  >
                    <SelectTrigger id="shot-preset" className="h-9 w-full bg-card text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default__">Proje varsayılanı</SelectItem>
                      {(model?.presets ?? [])
                        .filter((p) => !(isMiniMaxH3 && !hybridEnabled && (shot.mode === "ref" || shot.mode === "control") && p === "fast"))
                        .map((p) => (
                          <SelectItem key={p} value={p} className="text-xs">
                            {PRESET_LABELS[p] ?? p}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Kandinsky 6.0 Pro Sahne Bazlı 3 Net Kalite Kartı (MIT · Tek Oturumda Hibrit) */}
              {isKandinsky6 && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground">Kandinsky 6.0 Kalite Modu (MIT)</Label>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      44.1 kHz · Bölge kısıtsız
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(() => {
                      const activePreset = shot.preset ?? "pro_distill";
                      const vsrOn = shot.upscale_2k === true || (shot.upscale_2k == null && currentComponents.includes("vsr2_fullhd"));
                      const isLite = activePreset === "lite_distill" && !vsrOn;
                      const isProSd = activePreset === "pro_distill" && !vsrOn;
                      const isProVsr = activePreset === "pro_distill" && vsrOn;
                      const cards = [
                        {
                          id: "k6_lite",
                          active: isLite,
                          title: "Lite Hızlı",
                          sub: "3B · 10 adım",
                          hint: "3.8 GB INT8 · ~85 sn ekonomik taslak & B-roll",
                          apply: () =>
                            patch({
                              preset: "lite_distill",
                              steps: 10,
                              cfg: 1.0,
                              upscale_2k: false,
                            }),
                        },
                        {
                          id: "k6_pro",
                          active: isProSd,
                          title: "Pro Distill",
                          sub: "29B · 10 adım",
                          hint: "35 GB INT8 ConvRot · yüksek sinema & yüz kalitesi",
                          apply: () =>
                            patch({
                              preset: "pro_distill",
                              steps: 10,
                              cfg: 1.0,
                              upscale_2k: false,
                            }),
                        },
                        {
                          id: "k6_pro_vsr",
                          active: isProVsr,
                          title: "Pro + 1080p",
                          sub: "29B + VSR 2.0",
                          hint: "29B Pro + 2-adım VSR 2.0 Full-HD 1080p (ses korumalı)",
                          apply: () => {
                            const nextPatch: Partial<Shot> = {
                              preset: "pro_distill",
                              steps: 10,
                              cfg: 1.0,
                              upscale_2k: true,
                            };
                            patch(nextPatch);
                            if (!currentComponents.includes("vsr2_fullhd")) {
                              void toggleProjectComponent("vsr2_fullhd", true, nextPatch);
                            }
                          },
                        },
                      ];
                      return cards.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          title={c.hint}
                          aria-pressed={c.active}
                          onClick={c.apply}
                          className={cn(
                            "flex flex-col items-start rounded-lg border px-2 py-2 text-left transition-all",
                            c.active
                              ? "border-primary bg-primary/12 text-foreground shadow-xs"
                              : "border-border bg-card/70 text-muted-foreground hover:border-input hover:text-foreground",
                          )}
                        >
                          <span className="text-[11px] font-semibold leading-tight text-foreground">
                            {c.title}
                          </span>
                          <span className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                            {c.sub}
                          </span>
                        </button>
                      ));
                    })()}
                  </div>
                  {detail.project && detail.project.width * detail.project.height > 414720 && (
                    <p className="text-[10.5px] leading-snug text-muted-foreground">
                      Taban 29B DiT otomatik 480p eğitim alanında (10 adım PiFlow) çalışır; 1080p için{" "}
                      <strong className="font-medium text-foreground">Pro + 1080p</strong> (VSR 2.0) seçin.
                    </p>
                  )}
                </div>
              )}

              {/* MiniMax-H3 Sahne Bazlı 3 Net Kalite Kartı (Aynı Projede Tek Oturumda Hibrit!) */}
              {isMiniMaxH3 && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground">Sahne Kalite Modu (Tek Tık)</Label>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      Aynı projede hibrit çalışır
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(() => {
                      const isFast4 = shot.preset === "anyflow2" && shot.upscale_2k !== true;
                      const isFacePro =
                        (shot.preset ?? "full") === "full" &&
                        Boolean(shot.realism_people) &&
                        Boolean(shot.upscale_2k);
                      const isStd =
                        (shot.preset ?? "full") === "full" &&
                        !shot.realism_people &&
                        !shot.upscale_2k;
                      const cards = [
                        {
                          id: "fast4",
                          active: isFast4,
                          title: "Hızlı Ürün",
                          sub: "4 adım · AF2",
                          hint: "Ürün, el, Graybox için 5× hız (yüz LoRA'sı bulaşmaz)",
                          apply: () => {
                            const nextPatch: Partial<Shot> = {
                              preset: "anyflow2",
                              steps: 4,
                              sampler: "euler",
                              realism_people: false,
                              upscale_2k: false,
                            };
                            patch(nextPatch);
                            if (!currentComponents.includes("anyflow2_4step")) {
                              void toggleProjectComponent("anyflow2_4step", true, nextPatch);
                            }
                          },
                        },
                        {
                          id: "face_pro",
                          active: isFacePro,
                          title: "Yüz Pro",
                          sub: "26 adım + 2K",
                          hint: "Konuşmalı / yakın plan insan yüzü için Realism + 2K Refiner",
                          apply: () =>
                            patch({
                              preset: "full",
                              steps: 26,
                              sampler: "res_multistep",
                              scheduler: "simple",
                              realism_people: true,
                              upscale_2k: true,
                            }),
                        },
                        {
                          id: "standard",
                          active: isStd,
                          title: "Standart",
                          sub: "20 adım · Full",
                          hint: "Dengeli 20 adım temel kalite",
                          apply: () =>
                            patch({
                              preset: "full",
                              steps: 20,
                              sampler: "res_multistep",
                              scheduler: "simple",
                              realism_people: false,
                              upscale_2k: false,
                            }),
                        },
                      ];
                      return cards.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          title={c.hint}
                          aria-pressed={c.active}
                          onClick={c.apply}
                          className={cn(
                            "flex flex-col items-start rounded-lg border px-2 py-2 text-left transition-all",
                            c.active
                              ? "border-primary bg-primary/12 text-foreground shadow-xs"
                              : "border-border bg-card/70 text-muted-foreground hover:border-input hover:text-foreground",
                          )}
                        >
                          <span className="text-[11px] font-semibold leading-tight text-foreground">
                            {c.title}
                          </span>
                          <span className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                            {c.sub}
                          </span>
                        </button>
                      ));
                    })()}
                  </div>
                </div>
              )}

              {/* Teknik Detaylar (Akordeon) */}
              <div className="border-t border-border pt-3">
                <button
                  type="button"
                  aria-expanded={advancedOpen}
                  onClick={() => setAdvancedOpen((v) => !v)}
                  className="flex w-full items-center justify-between py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                >
                  <span>Teknik Detaylar & Son İşlem</span>
                  <ChevronDown
                    className={cn(
                      "size-4 transition-transform duration-200",
                      advancedOpen ? "rotate-0 text-foreground" : "-rotate-90",
                    )}
                    aria-hidden="true"
                  />
                </button>

                <div className="studio-accordion" data-open={advancedOpen ? "true" : "false"}>
                  <div className="studio-accordion-inner">
                    <div className="mt-3 flex flex-col gap-3.5">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="shot-seed" className="text-xs text-muted-foreground">
                          Rastgelelik Tohumu (Seed)
                        </Label>
                        <div className="flex gap-1.5">
                          <Input
                            id="shot-seed"
                            type="number"
                            value={shot.seed ?? ""}
                            onChange={(e) =>
                              patch({ seed: e.target.value === "" ? undefined : Number(e.target.value) })
                            }
                            placeholder="Rastgele"
                            className="h-8 bg-card font-mono text-xs tabular-nums"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            aria-label="Rastgele seed üret"
                            onClick={() => patch({ seed: Math.floor(Math.random() * 900000) + 100000 })}
                          >
                            <Dices className="size-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="shot-steps" className="text-xs text-muted-foreground">
                            Adım Sayısı
                          </Label>
                          <Input
                            id="shot-steps"
                            type="number"
                            value={shot.steps ?? ""}
                            onChange={(e) =>
                              patch({ steps: e.target.value === "" ? undefined : Number(e.target.value) })
                            }
                            placeholder="Oto"
                            className="h-8 bg-card font-mono text-xs tabular-nums"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="shot-cfg" className="text-xs text-muted-foreground">
                            Yönerge Gücü (CFG)
                          </Label>
                          <Input
                            id="shot-cfg"
                            type="number"
                            step={0.1}
                            value={shot.cfg ?? ""}
                            onChange={(e) =>
                              patch({ cfg: e.target.value === "" ? undefined : Number(e.target.value) })
                            }
                            placeholder="Oto"
                            className="h-8 bg-card font-mono text-xs tabular-nums"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="shot-shift" className="text-xs text-muted-foreground">
                            Sigma Kaydırma
                          </Label>
                          <Input
                            id="shot-shift"
                            type="number"
                            step={0.1}
                            value={shot.shift ?? ""}
                            onChange={(e) =>
                              patch({ shift: e.target.value === "" ? undefined : Number(e.target.value) })
                            }
                            placeholder="Oto"
                            className="h-8 bg-card font-mono text-xs tabular-nums"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="shot-nag" className="text-xs text-muted-foreground">
                            Negatif Güç (NAG)
                          </Label>
                          <Input
                            id="shot-nag"
                            type="number"
                            step={0.5}
                            value={shot.nag ?? ""}
                            onChange={(e) =>
                              patch({ nag: e.target.value === "" ? undefined : Number(e.target.value) })
                            }
                            placeholder="0"
                            className="h-8 bg-card font-mono text-xs tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="shot-neg" className="text-xs text-muted-foreground">
                          Negatif Prompt
                        </Label>
                        <Textarea
                          id="shot-neg"
                          value={shot.negative ?? ""}
                          onChange={(e) => patch({ negative: e.target.value || undefined })}
                          placeholder="İstenmeyen bozulmalar…"
                          className="min-h-16 bg-card text-xs"
                        />
                      </div>

                      {isKandinsky6 && (
                        <div className="flex flex-col gap-2.5 border-t border-border/80 pt-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-foreground">
                              Kandinsky 6.0 Colab Paketleri (MIT)
                            </span>
                            <span className="text-xs text-muted-foreground tabular-nums">
                              Ek{" "}
                              {(
                                (currentComponents.includes("vsr2_fullhd") ? 17.5 : 0) +
                                (currentComponents.includes("beautifier") ? 19.3 : 0) +
                                (currentComponents.includes("pro_full_bf16") ? 69.7 : 0)
                              ).toFixed(1)}{" "}
                              GB
                            </span>
                          </div>
                          {[
                            {
                              id: "vsr2_fullhd",
                              label: "VSR 2.0 Full-HD 1080p (2-Adım · +17.5 GB)",
                              desc: "Taban 480×864 çıktıyı 2 adımda 2.25× ölçekleyip 44.1 kHz sesle 1080p yapar.",
                            },
                            {
                              id: "beautifier",
                              label: "Qwen3.5-9B Prompt Zenginleştirici (+19.3 GB)",
                              desc: "Kısa promptları otomatik olarak sinematik kamera + ses tarifine genişletir.",
                            },
                            {
                              id: "pro_full_bf16",
                              label: "Pro Tam BF16 · 50 Adım + MagCache (+69.7 GB)",
                              desc: "Damıtılmamış 29B tam model (CFG=5, A100 80GB ve HF onayı önerilir).",
                            },
                          ].map((pkg) => (
                            <div
                              key={pkg.id}
                              className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-2.5 py-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-foreground">{pkg.label}</div>
                                <div className="text-[11px] text-muted-foreground">{pkg.desc}</div>
                              </div>
                              <Switch
                                checked={currentComponents.includes(pkg.id)}
                                disabled={compBusy}
                                onCheckedChange={(v) => void toggleProjectComponent(pkg.id, v)}
                              />
                            </div>
                          ))}
                        </div>
                      )}

                      {isMiniMaxH3 && (
                        <div className="flex flex-col gap-2.5 border-t border-border/80 pt-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-foreground">
                              MiniMax-H3 Colab Paketleri
                            </span>
                            <span className="text-xs text-muted-foreground tabular-nums">
                              Ek{" "}
                              {(
                                (currentComponents.includes("hybrid_unet") ? 21.0 : 0) +
                                (currentComponents.includes("latent_upscaler") ? 0.69 : 0) +
                                (currentComponents.includes("regenerate_2k") ? 0.16 : 0) +
                                (currentComponents.includes("realism_people") ? 0.13 : 0)
                              ).toFixed(2)}{" "}
                              GB
                            </span>
                          </div>
                          {[
                            { id: "hybrid_unet", label: "Hibrit Tek Model (8-adım Hızlı kilidini açar · 21 GB)" },
                            { id: "latent_upscaler", label: "Latent ×2 Büyütücü (1080p/2K · 0.7 GB)" },
                            { id: "regenerate_2k", label: "Regenerate-2K Detay Refiner LoRA (0.16 GB)" },
                            { id: "realism_people", label: "İnsan ve El Gerçekçiliği LoRA (0.13 GB)" },
                          ].map((opt) => (
                            <div key={opt.id} className="flex items-center justify-between gap-2">
                              <Label htmlFor={`h3-comp-${opt.id}`} className="text-xs text-muted-foreground">
                                {opt.label}
                              </Label>
                              <Switch
                                id={`h3-comp-${opt.id}`}
                                disabled={compBusy}
                                checked={currentComponents.includes(opt.id)}
                                onCheckedChange={(v) => toggleProjectComponent(opt.id, v)}
                              />
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-col gap-2.5 border-t border-border/80 pt-3">
                        <span className="text-xs font-semibold text-foreground">Son İşlem (Post)</span>
                        <div className="flex items-center justify-between">
                          <Label htmlFor="post-deflicker" className="text-xs text-muted-foreground">
                            Titreşim Azalt (Deflicker)
                          </Label>
                          <Switch
                            id="post-deflicker"
                            checked={Boolean(post.deflicker)}
                            onCheckedChange={(v) => patchPost({ deflicker: v })}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Select
                            value={post.upscaler ?? "lanczos"}
                            onValueChange={(v) => patchPost({ upscaler: v as "lanczos" | "seedvr2" })}
                          >
                            <SelectTrigger className="h-8 w-full text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="lanczos">Lanczos (Yerel)</SelectItem>
                              <SelectItem value="seedvr2">SeedVR2 (Colab 4K)</SelectItem>
                            </SelectContent>
                          </Select>
                          <Select
                            value={String(post.upscale ?? 1)}
                            onValueChange={(v) => patchPost({ upscale: Number(v) })}
                          >
                            <SelectTrigger className="h-8 w-full font-mono text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="1">1x</SelectItem>
                              <SelectItem value="2">2x</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        {view?.output && (
                          <Button
                            type="button"
                            size="xs"
                            variant="secondary"
                            disabled={postBusy}
                            onClick={handleRunLocalPost}
                            className="w-full"
                          >
                            {postBusy ? (
                              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <Wand2 className="size-3" aria-hidden="true" />
                            )}
                            <span>
                              {(post.upscaler ?? "lanczos") === "seedvr2"
                                ? "SeedVR2 4K Uygula (Colab)"
                                : "Son İşlemi Uygula (0 CU)"}
                            </span>
                          </Button>
                        )}
                      </div>

                      {shot.composite && (
                        <div className="flex flex-col gap-1.5 border-t border-border/80 pt-3">
                          <span className="text-xs font-semibold text-foreground">
                            Ön Plan El Koruması (SAM2 Occluder)
                          </span>
                          <Select
                            value={shot.composite.occluder_mask || "__none__"}
                            onValueChange={(v) =>
                              patch({
                                composite: {
                                  ...shot.composite!,
                                  occluder_mask: v === "__none__" ? undefined : v,
                                },
                              })
                            }
                          >
                            <SelectTrigger aria-label="Occluder maskesi" className="h-8 w-full bg-card text-xs">
                              <SelectValue placeholder="Occluder maske yok" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">Occluder maskesi yok</SelectItem>
                              {[
                                ...(detail.assets.control ?? []),
                                ...(detail.assets.blender_videos ?? []),
                                ...(detail.assets.references ?? []),
                                ...(detail.assets.keyframes ?? []),
                              ].map((a) => (
                                <SelectItem key={a.path} value={a.path} className="text-xs">
                                  {a.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </ScrollArea>

      {/* Sabit Alt Aksiyon Çubuğu */}
      <div className="flex flex-col gap-2 border-t border-border bg-card p-3.5">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!dirty || saving}
            onClick={onSave}
            className="flex-1"
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-3.5" aria-hidden="true" />
            )}
            <span>Kaydet</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={saving}
            onClick={() => onRun(true)}
            className="flex-1"
          >
            <Zap className="size-3.5" aria-hidden="true" />
            <span>Taslak</span>
          </Button>
          {view?.output && (
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              title="Son kareden yeni klip uzat"
              aria-label="Klibi uzat"
              onClick={onExtend}
            >
              <FastForward className="size-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
        <Button type="button" disabled={saving} onClick={() => onRun(false)} className="w-full">
          <Play className="size-3.5" aria-hidden="true" />
          <span>{view?.state === "fresh" ? "Yeniden Üret" : "Üret"}</span>
        </Button>
      </div>

      {/* YARIM SEKME: Geniş Seslendirme Stüdyosu (620px ferah pencere) */}
      <StudioHalfSheet
        open={voSheetOpen}
        onOpenChange={setVoSheetOpen}
        title="Seslendirme & Zaman Çizelgesi Stüdyosu (0 CU)"
        subtitle={shot.name || shot.id}
        icon={<Mic className="size-4 text-primary" />}
        widthClass="w-[min(620px,calc(100vw-24px))]"
        dockBesideInspector={false}
      >
        <div className="p-4">
          <VoiceStudioPanel
            projectName={detail.name}
            outputPrefix={`${shot.id}_vo`}
            sampleRate={isMiniMaxH3 ? 48000 : 16000}
            maxDurationHint={isMiniMaxH3 ? 14.3 : undefined}
            text={voText}
            onTextChange={setVoText}
            placeholder="Sahne için seslendirme metni yazın (VoiceStudio / AudioLock)…"
            audioUrl={attachedAudioAsset?.url ?? null}
            audioName={attachedAudioAsset?.name ?? null}
            onSynthesized={(res) => {
              onDetailUpdated(res.detail);
              const syncedFrames = applyAudioDurationSync(res.voiceover.duration_s);
              onPatch((prev) => ({
                ...prev,
                audio: res.voiceover.path,
                ...(isMiniMaxH3 ? { audio_lock: true } : {}),
                ...(syncedFrames !== undefined ? { length: syncedFrames } : {}),
              }));
            }}
          />
        </div>
      </StudioHalfSheet>

      {/* YARIM SEKME: Video Sahne Girdisi & Açı Seçici */}
      <VisualReferenceSheet
        open={pickerKey !== null}
        onOpenChange={(o) => {
          if (!o) setPickerKey(null);
        }}
        detail={detail}
        targetLabel={
          pickerKey === "extra_ref"
            ? "Ek Referans Görsel"
            : pickerKey
              ? INPUT_LABELS[pickerKey]
              : "Sahne Girdisi"
        }
        singleSelect={pickerKey !== "extra_ref"}
        allowVideo={pickerKey === "control"}
        uploadFolder={
          pickerKey === "control"
            ? "control"
            : pickerKey === "ref" || pickerKey === "extra_ref"
              ? "references"
              : "keyframes"
        }
        currentPaths={
          pickerKey === "extra_ref"
            ? allShotRefs
            : pickerKey && shot[pickerKey]
              ? [String(shot[pickerKey])]
              : []
        }
        onRefreshAssets={onRefreshAssets}
        onPickProjectPath={(relPath, label) => {
          if (!pickerKey) return;
          if (pickerKey === "extra_ref") {
            const res = addShotRef(shot, relPath, label);
            addExtraRef(relPath, label);
            notify(`Ek referans bağlandı (${res.handle}): ${label}`, "success");
          } else if (pickerKey === "ref") {
            const res = setPrimaryShotRef(shot, relPath, label);
            onPatch((prev) => setPrimaryShotRef(prev, relPath, label).next);
            notify(`${INPUT_LABELS[pickerKey]} bağlandı (${res.handle}): ${label}`, "success");
          } else {
            patch({ [pickerKey]: relPath });
            notify(`${INPUT_LABELS[pickerKey]} bağlandı: ${label}`, "success");
          }
        }}
      />
    </aside>
  );
}
