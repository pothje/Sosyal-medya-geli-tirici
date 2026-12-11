import { useMemo, useRef, useState } from "react";
import {
  Camera,
  Check,
  ChevronDown,
  Dices,
  ImagePlus,
  Library,
  Loader2,
  Pencil,
  Play,
  Plus,
  RotateCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Upload,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";
import { api, PhotoSpec, PhotoView, ProjectDetail } from "@/api";
import { DirectorControlsBar } from "@/components/DirectorControlsBar";
import { QwenVariantsSheet } from "@/components/QwenVariantsSheet";
import { PhotoModelPicker, SegmentedTabs } from "@/components/StudioPickers";
import { VisualReferenceSheet } from "@/components/VisualReferenceSheet";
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
import { useStudio } from "@/context/StudioContext";
import { getDragMedia, isMediaDragEvent } from "@/lib/dnd";
import {
  addPhotoRef,
  photoRefHandleMap,
  photoRefTagMap,
  promptMentionsHandle,
  refColorStyle,
  removePhotoLayout,
  removePhotoRef,
  renamePhotoRefHandle,
  setPhotoLayout,
} from "@/lib/refTags";
import { cn } from "@/lib/utils";

type InspectorTab = "media" | "director" | "settings";

type Props = {
  detail: ProjectDetail;
  spec: PhotoSpec;
  view: PhotoView | undefined;
  dirty: boolean;
  saving: boolean;
  width?: number;
  onPatch: (updater: (prev: PhotoSpec) => PhotoSpec) => void;
  onSave: () => Promise<void>;
  onRun: (draft: boolean) => Promise<void>;
  onRefreshAssets: () => Promise<void>;
  onDetailUpdated: (detail: ProjectDetail) => void;
  onChangePhotoModel?: (modelId: string) => Promise<void>;
};

export function PhotoInspector({
  detail,
  spec,
  view,
  dirty,
  saving,
  width,
  onPatch,
  onSave,
  onRun,
  onRefreshAssets,
  onDetailUpdated,
  onChangePhotoModel,
}: Props) {
  const { notify, openLightbox, refreshJobs, photoModels } = useStudio();
  const [switchingModel, setSwitchingModel] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<InspectorTab>("media");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dropHover, setDropHover] = useState<"layout" | "refs" | null>(null);
  const [instantBusy, setInstantBusy] = useState(false);

  const [editingHandlePath, setEditingHandlePath] = useState<string | null>(null);
  const [editingHandleVal, setEditingHandleVal] = useState("");

  const [refSheetTarget, setRefSheetTarget] = useState<"layout" | "refs" | null>(null);
  const [qwenSheetMode, setQwenSheetMode] = useState<"multi_angle" | "relight" | null>(null);

  const isQwen = detail.photo_model?.id === "qwen_edit";
  const isQwen21 = detail.photo_model?.id === "qwen_image21";

  const allProjectFiles = useMemo(() => {
    const out: { path: string; name: string; url: string }[] = [];
    const seen = new Set<string>();
    const add = (list?: { path: string; name: string; url: string }[]) => {
      for (const a of list ?? []) {
        if (!seen.has(a.path)) {
          seen.add(a.path);
          out.push(a);
        }
      }
    };
    add(detail.assets.references);
    add(detail.assets.keyframes);
    add(detail.assets.designs);
    return out;
  }, [detail.assets]);

  const refUrlMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of allProjectFiles) m.set(f.path, f.url);
    for (const inp of view?.inputs ?? []) {
      if (inp.url) m.set(inp.ref, inp.url);
    }
    return m;
  }, [allProjectFiles, view]);

  const patch = (p: Partial<PhotoSpec>) => onPatch((prev) => ({ ...prev, ...p }));
  const refs = spec.refs ?? [];
  const refTagMap = useMemo(() => photoRefTagMap(spec), [spec.layout, spec.refs, spec.ref_tags]);
  const handleMap = useMemo(
    () => photoRefHandleMap(spec),
    [spec.layout, spec.refs, spec.ref_handles],
  );
  const layoutUrl = spec.layout ? refUrlMap.get(spec.layout) ?? null : null;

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
      onPatch((prev) => renamePhotoRefHandle(prev, relPath, raw));
    }
    setEditingHandlePath(null);
    setEditingHandleVal("");
  };

  const addRefPath = (path: string, preferredHandle?: string) => {
    onPatch((prev) => addPhotoRef(prev, path, preferredHandle).next);
  };

  const removeRefPath = (path: string) => {
    onPatch((prev) => removePhotoRef(prev, path));
  };

  const handleUploadRef = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await api.upload(detail.name, "references", file);
      await onRefreshAssets();
      const preview = addPhotoRef(spec, uploaded.path);
      addRefPath(uploaded.path);
      notify(`Referans eklendi (${preview.handle}): ${uploaded.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Dosya yüklenemedi.", "error");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleInstantGeminiPreview = async () => {
    setInstantBusy(true);
    try {
      if (dirty) {
        await onSave();
      }
      await api.start(detail.name, "cloud", {
        kind: "photo",
        only: [spec.id],
        engine: "gemini_nano_banana",
      });
      await refreshJobs();
      notify(`Hızlı test başlatıldı: ${spec.name || spec.id}`, "info");
    } catch (e) {
      notify(
        e instanceof Error ? e.message : "Hızlı test başlatılamadı (Gemini anahtarını kontrol edin).",
        "error",
      );
    } finally {
      setInstantBusy(false);
    }
  };

  const handleDropIntoSlot = async (target: "layout" | "refs", e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDropHover(null);
    const assignPath = (path: string, label: string, preferredHandle?: string) => {
      if (target === "layout") {
        const res = setPhotoLayout(spec, path, preferredHandle);
        onPatch((prev) => setPhotoLayout(prev, path, preferredHandle).next);
        notify(`Yerleşim (${res.handle}): ${label}`, "success");
      } else {
        const res = addPhotoRef(spec, path, preferredHandle);
        addRefPath(path, preferredHandle);
        notify(
          res.duplicate ? `${label} zaten ekli (${res.handle}).` : `Referans (${res.handle}): ${label}`,
          res.duplicate ? "info" : "success",
        );
      }
    };
    const internal = getDragMedia(e);
    if (internal) {
      try {
        if (internal.source === "library") {
          const copied = await api.libraryUseInProject(internal.assetId, internal.refId, detail.name, "references");
          await onRefreshAssets();
          assignPath(copied.path, internal.label, internal.label);
        } else if (internal.source === "project") {
          if (internal.project === detail.name) {
            assignPath(internal.relPath, internal.label);
          } else {
            const copied = await api.copyAssetFromProject(detail.name, {
              source_project: internal.project,
              rel_path: internal.relPath,
              kind: "references",
            });
            await onRefreshAssets();
            assignPath(copied.path, internal.label);
          }
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : "Medya eklenemedi.", "error");
      }
      return;
    }
    const files = Array.from(e.dataTransfer.files ?? []).filter(
      (f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(f.name),
    );
    if (files.length > 0) {
      setUploading(true);
      try {
        for (const f of files) {
          const uploaded = await api.upload(detail.name, "references", f);
          assignPath(uploaded.path, uploaded.name);
          if (target === "layout") break;
        }
        await onRefreshAssets();
      } catch (err) {
        notify(err instanceof Error ? err.message : "Dosya yüklenemedi.", "error");
      } finally {
        setUploading(false);
      }
    }
  };

  const totalRefCount = (spec.layout ? 1 : 0) + refs.length;

  return (
    <aside
      aria-label="Fotoğraf ayarları"
      style={width ? { width: `${width}px` } : undefined}
      className={cn(
        "flex h-full shrink-0 flex-col border-l border-border bg-sidebar",
        !width && "w-[384px]",
      )}
    >
      {/* Sade Üst Başlık */}
      <div className="flex flex-col gap-2.5 border-b border-border/80 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <input
            aria-label="Kare adı"
            value={spec.name ?? ""}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder={spec.id}
            className="min-w-0 flex-1 truncate rounded-md border border-transparent bg-transparent px-1.5 py-0.5 -ml-1.5 text-sm font-semibold text-foreground outline-none transition-colors hover:border-border focus:border-input focus:bg-card"
          />
          {dirty && (
            <span className="shrink-0 rounded-full bg-status-working/15 px-2 py-0.5 text-xs font-medium text-status-working">
              Kaydedilmedi
            </span>
          )}
        </div>

        {/* Fotoğraf Modeli Seçicisi (Zengin Kartlı Açılır Liste) */}
        <div className="flex items-center gap-2">
          {onChangePhotoModel && photoModels.length > 0 ? (
            <PhotoModelPicker
              photoModels={photoModels}
              value={detail.photo_model?.id || "flux3_klein"}
              disabled={saving}
              busy={switchingModel}
              onChange={async (v) => {
                if (v === (detail.photo_model?.id || "flux3_klein")) return;
                setSwitchingModel(true);
                try {
                  await onChangePhotoModel(v);
                } finally {
                  setSwitchingModel(false);
                }
              }}
            />
          ) : (
            <span className="text-xs text-muted-foreground">{detail.photo_model?.name || "FLUX 3 Klein"}</span>
          )}
        </div>

        {/* 3 Sekmeli Kayarak Hareket Eden Panel Seçici */}
        <SegmentedTabs
          ariaLabel="Fotoğraf paneli sekmeleri"
          value={tab}
          onValueChange={setTab}
          items={[
            { id: "media", label: "Medya", badge: totalRefCount, icon: ImagePlus },
            { id: "director", label: "Yönetmen", icon: Camera },
            { id: "settings", label: "Ayarlar", icon: SlidersHorizontal },
          ]}
        />
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div key={tab} className="studio-view-enter flex flex-col gap-5 p-4">
          {tab === "media" && (
            <>
              {/* Yerleşim Kılavuzu (renk indeks 0) */}
              <div
                onDragOver={(e) => {
                  if (!isMediaDragEvent(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                  if (dropHover !== "layout") setDropHover("layout");
                }}
                onDragLeave={() => {
                  if (dropHover === "layout") setDropHover(null);
                }}
                onDrop={(e) => handleDropIntoSlot("layout", e)}
                className={cn(
                  "flex flex-col gap-2 rounded-xl transition-colors",
                  dropHover === "layout" && "studio-drop-active p-1",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">Sahne Yerleşimi</span>
                  {spec.layout && (
                    <button
                      type="button"
                      onClick={() => setRefSheetTarget("layout")}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Değiştir
                    </button>
                  )}
                </div>

                {spec.layout ? (() => {
                  const st = refColorStyle(0);
                  const handle = handleMap[spec.layout] ?? "@yerlesim";
                  const isEditing = editingHandlePath === spec.layout;
                  return (
                    <div
                      style={{ borderColor: st.border, backgroundColor: st.bg }}
                      className="flex flex-col gap-2 rounded-xl border-2 p-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        {layoutUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              openLightbox(
                                [
                                  {
                                    url: layoutUrl,
                                    kind: "image",
                                    title: spec.layout!.split("/").pop() || spec.layout!,
                                    project: detail.name,
                                    relPath: spec.layout!,
                                  },
                                ],
                                0,
                              )
                            }
                            title="Yakınlaştır"
                            className="group relative h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-border bg-black"
                          >
                            <img src={layoutUrl} alt="" className="size-full object-cover" />
                            <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                              <ZoomIn className="size-3.5 text-white" />
                            </span>
                          </button>
                        ) : (
                          <div className="h-12 w-16 shrink-0 rounded-lg bg-muted" />
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => insertTokenToPrompt(handle)}
                              style={{ color: st.fg, borderColor: st.border }}
                              title={`Prompta ${handle} ekle`}
                              className="rounded-md border bg-background/80 px-2 py-0.5 text-xs font-semibold transition-colors hover:bg-background"
                            >
                              {handle}
                            </button>
                            <button
                              type="button"
                              title="Etiket adını düzenle"
                              aria-label="Etiket adını düzenle"
                              onClick={() => {
                                setEditingHandlePath(spec.layout!);
                                setEditingHandleVal(handle);
                              }}
                              className="rounded p-1 text-muted-foreground hover:bg-background/70 hover:text-foreground"
                            >
                              <Pencil className="size-3" />
                            </button>
                          </div>
                          <p className="mt-1 truncate text-xs text-muted-foreground">
                            {spec.layout.split("/").pop()}
                          </p>
                        </div>

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Yerleşimi kaldır"
                          onClick={() => onPatch((prev) => removePhotoLayout(prev))}
                        >
                          <X className="size-3.5" />
                        </Button>
                      </div>

                      {isEditing && (
                        <div className="flex items-center gap-1.5 pt-1">
                          <Input
                            value={editingHandleVal}
                            onChange={(e) => setEditingHandleVal(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") commitRenameHandle(spec.layout!);
                              if (e.key === "Escape") setEditingHandlePath(null);
                            }}
                            placeholder="@etiket"
                            className="h-7 flex-1 bg-background text-xs"
                          />
                          <Button type="button" size="xs" onClick={() => commitRenameHandle(spec.layout!)}>
                            <Check className="size-3" />
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })() : (
                  <button
                    type="button"
                    onClick={() => setRefSheetTarget("layout")}
                    className="flex h-11 items-center justify-between rounded-xl border border-dashed border-border bg-card/40 px-3 text-xs text-muted-foreground transition-colors hover:border-input hover:bg-card hover:text-foreground"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ImagePlus className="size-4" />
                      <span>Sahne kılavuzu seç</span>
                    </span>
                    <Plus className="size-4 opacity-70" />
                  </button>
                )}
              </div>

              {/* Referans Görseller (Her görsel kendi rengiyle çerçevelenir) */}
              <div
                onDragOver={(e) => {
                  if (!isMediaDragEvent(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                  if (dropHover !== "refs") setDropHover("refs");
                }}
                onDragLeave={() => {
                  if (dropHover === "refs") setDropHover(null);
                }}
                onDrop={(e) => handleDropIntoSlot("refs", e)}
                className={cn(
                  "flex flex-col gap-2.5 border-t border-border/80 pt-4 transition-colors",
                  dropHover === "refs" && "studio-drop-active p-1",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    Referans Görseller ({refs.length})
                  </span>
                  <div className="flex items-center gap-1">
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleUploadRef(e.target.files?.[0])}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={uploading}
                      onClick={() => fileRef.current?.click()}
                      className="h-7 gap-1 px-2 text-xs"
                    >
                      <Upload className="size-3" />
                      <span>Yükle</span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => setRefSheetTarget("refs")}
                      className="h-7 gap-1 px-2 text-xs"
                    >
                      <Library className="size-3 text-primary" />
                      <span>Kütüphane</span>
                    </Button>
                  </div>
                </div>

                {refs.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {refs.map((r, idx) => {
                      const colorIdx = (spec.layout ? 1 : 0) + idx;
                      const st = refColorStyle(colorIdx);
                      const url = refUrlMap.get(r);
                      const handle = handleMap[r] ?? `@gorsel${colorIdx + 1}`;
                      const tag = refTagMap[r];
                      const isEditing = editingHandlePath === r;
                      return (
                        <div
                          key={`${r}-${idx}`}
                          style={{ borderColor: st.border, backgroundColor: st.bg }}
                          className="flex flex-col gap-2 rounded-xl border-2 p-2.5"
                        >
                          <div className="flex items-center gap-2.5">
                            {url ? (
                              <button
                                type="button"
                                onClick={() =>
                                  openLightbox(
                                    refs
                                      .map((rp) => ({
                                        url: refUrlMap.get(rp) || "",
                                        kind: "image" as const,
                                        title: rp.split("/").pop() || rp,
                                        project: detail.name,
                                        relPath: rp,
                                      }))
                                      .filter((x) => Boolean(x.url)),
                                    idx,
                                  )
                                }
                                title="Büyüt"
                                className="group relative size-12 shrink-0 overflow-hidden rounded-lg border border-border bg-black"
                              >
                                <img src={url} alt="" loading="lazy" className="size-full object-cover" />
                                <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                                  <ZoomIn className="size-3.5 text-white" />
                                </span>
                              </button>
                            ) : (
                              <div className="size-12 shrink-0 rounded-lg bg-muted" />
                            )}

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => insertTokenToPrompt(handle)}
                                  style={{ color: st.fg, borderColor: st.border }}
                                  title={`${tag ? `${tag} — ` : ""}Prompta ${handle} etiketini ekle`}
                                  className="truncate rounded-md border bg-background/85 px-2 py-0.5 text-xs font-semibold transition-colors hover:bg-background"
                                >
                                  {handle}
                                </button>
                                <button
                                  type="button"
                                  title="Etiketi yeniden adlandır"
                                  aria-label={`Etiketi düzenle: ${handle}`}
                                  onClick={() => {
                                    setEditingHandlePath(r);
                                    setEditingHandleVal(handle);
                                  }}
                                  className="rounded p-1 text-muted-foreground hover:bg-background/70 hover:text-foreground"
                                >
                                  <Pencil className="size-3" />
                                </button>
                              </div>
                              <p className="mt-1 truncate text-xs text-muted-foreground" title={r}>
                                {r.split("/").pop()}
                              </p>
                            </div>

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`Referansı kaldır: ${r}`}
                              onClick={() => removeRefPath(r)}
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
                                  if (e.key === "Enter") commitRenameHandle(r);
                                  if (e.key === "Escape") setEditingHandlePath(null);
                                }}
                                placeholder="@etiket"
                                className="h-7 flex-1 bg-background text-xs"
                              />
                              <Button type="button" size="xs" onClick={() => commitRenameHandle(r)}>
                                <Check className="size-3" />
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRefSheetTarget("refs")}
                    className="flex h-12 items-center justify-between rounded-xl border border-dashed border-border bg-card/40 px-3 text-xs text-muted-foreground transition-colors hover:border-input hover:bg-card hover:text-foreground"
                  >
                    <span>Karakter, oda veya ürün görseli ekle</span>
                    <Plus className="size-4 opacity-70" />
                  </button>
                )}
              </div>
            </>
          )}

          {tab === "director" && (
            <div className="flex flex-col gap-4">
              <DirectorControlsBar
                kind="photo"
                director={spec.director}
                prompt={spec.prompt ?? ""}
                onApply={(nextDir, composedPrompt) =>
                  patch({ director: nextDir, prompt: composedPrompt })
                }
              />

              {view?.url && view.target && (
                <div className="flex flex-col gap-2 border-t border-border/80 pt-4">
                  <span className="text-xs font-semibold text-foreground">Hızlı Varyasyon Araçları</span>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setQwenSheetMode("multi_angle")}
                      className="gap-1.5 text-xs"
                    >
                      <RotateCw className="size-3.5 text-primary" aria-hidden="true" />
                      <span>Çoklu Açı</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setQwenSheetMode("relight")}
                      className="gap-1.5 text-xs"
                    >
                      <Sun className="size-3.5 text-primary" aria-hidden="true" />
                      <span>Işık Değiştir</span>
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "settings" && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                {!isQwen && !isQwen21 && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="photo-variant" className="text-xs text-muted-foreground">
                      Üretim Kalitesi
                    </Label>
                    <Select
                      value={spec.variant ?? "distilled"}
                      onValueChange={(v) => patch({ variant: v as "base" | "distilled" })}
                    >
                      <SelectTrigger id="photo-variant" className="h-9 w-full bg-card text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="distilled">Hızlı (16 adım)</SelectItem>
                        <SelectItem value="base">Tam Kalite (50 adım)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {isQwen21 && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="photo-q21-variant" className="text-xs text-muted-foreground">
                      Üretim Kalitesi
                    </Label>
                    <Select
                      value={spec.lightning ? "turbo" : "full"}
                      onValueChange={(v) => patch({ lightning: v === "turbo" })}
                    >
                      <SelectTrigger id="photo-q21-variant" className="h-9 w-full bg-card text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="full">Tam Kalite (40 adım)</SelectItem>
                        <SelectItem value="turbo">Turbo (8 adım)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="photo-mp" className="text-xs text-muted-foreground">
                    Çözünürlük
                  </Label>
                  {(() => {
                    const curMp = spec.megapixels ?? 1.5;
                    const baseOpts = [1, 1.5, 2, 2.5];
                    const mpOpts = baseOpts.includes(curMp)
                      ? baseOpts
                      : [...baseOpts, curMp].sort((a, b) => a - b);
                    return (
                      <Select
                        value={String(curMp)}
                        onValueChange={(v) => patch({ megapixels: Number(v) })}
                      >
                        <SelectTrigger id="photo-mp" className="h-9 w-full bg-card font-mono text-xs tabular-nums">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {mpOpts.map((mp) => (
                            <SelectItem key={mp} value={String(mp)} className="font-mono text-xs tabular-nums">
                              {Number.isInteger(mp) ? mp.toFixed(1) : String(mp)} MP
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    );
                  })()}
                </div>

                {isQwen && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="photo-edit-mode" className="text-xs text-muted-foreground">
                      Düzenleme Modu
                    </Label>
                    <Select
                      value={spec.edit_mode ?? "standard"}
                      onValueChange={(v) =>
                        patch({ edit_mode: v as "standard" | "multi_angle" | "relight" | "next_scene" })
                      }
                    >
                      <SelectTrigger id="photo-edit-mode" className="h-9 w-full bg-card text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="standard">Standart</SelectItem>
                        <SelectItem value="multi_angle">Çoklu Açı</SelectItem>
                        <SelectItem value="relight">Işık Değiştir</SelectItem>
                        <SelectItem value="next_scene">Sonraki Sahne</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {isQwen21 && (
                  <div className="col-span-2 flex flex-col gap-1.5">
                    <Label htmlFor="photo-q21-mode" className="text-xs text-muted-foreground">
                      Düzenleme Modu
                    </Label>
                    <Select
                      value={spec.edit_mode ?? "standard"}
                      onValueChange={(v) =>
                        patch({
                          edit_mode: v as
                            | "standard"
                            | "any_angle"
                            | "outpaint_360"
                            | "remove_bg"
                            | "moge_depth",
                        })
                      }
                    >
                      <SelectTrigger id="photo-q21-mode" className="h-9 w-full bg-card text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="standard">Standart</SelectItem>
                        <SelectItem value="any_angle">Serbest Açı</SelectItem>
                        <SelectItem value="outpaint_360">360° Genişlet</SelectItem>
                        <SelectItem value="remove_bg">Arka Plan Sil</SelectItem>
                        <SelectItem value="moge_depth">Derinlik</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>

              {/* Teknik Detaylar (İsteğe Bağlı Katman) */}
              <div className="border-t border-border pt-3">
                <button
                  type="button"
                  aria-expanded={advancedOpen}
                  onClick={() => setAdvancedOpen((v) => !v)}
                  className="flex w-full items-center justify-between py-1 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                >
                  <span>Teknik Detaylar</span>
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
                    <div className="mt-3 flex flex-col gap-3">
                      {isQwen && (
                        <div className="flex items-center justify-between py-1">
                          <Label htmlFor="photo-lightning" className="text-xs text-muted-foreground">
                            4-Adım Hızlı LoRA
                          </Label>
                          <Switch
                            id="photo-lightning"
                            checked={Boolean(spec.lightning)}
                            onCheckedChange={(v) => patch({ lightning: v })}
                          />
                        </div>
                      )}

                      {!isQwen && !isQwen21 && (
                        <div className="flex items-center justify-between py-1">
                          <Label htmlFor="photo-upsample" className="text-xs text-muted-foreground">
                            Otomatik Prompt Zenginleştirme (Qwen)
                          </Label>
                          <Switch
                            id="photo-upsample"
                            checked={Boolean(spec.upsample_prompt)}
                            onCheckedChange={(v) => patch({ upsample_prompt: v })}
                          />
                        </div>
                      )}

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="photo-seed" className="text-xs text-muted-foreground">
                          Rastgelelik Tohumu (Seed)
                        </Label>
                        <div className="flex gap-1.5">
                          <Input
                            id="photo-seed"
                            type="number"
                            value={spec.seed ?? ""}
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
                            aria-label="Rastgele seed"
                            onClick={() => patch({ seed: Math.floor(Math.random() * 900000) + 100000 })}
                          >
                            <Dices className="size-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor="photo-upscale" className="text-xs text-muted-foreground">
                            Büyütme
                          </Label>
                          <Select
                            value={String(spec.upscale ?? 1)}
                            onValueChange={(v) => patch({ upscale: Number(v) })}
                          >
                            <SelectTrigger id="photo-upscale" className="h-8 w-full bg-card font-mono text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="1">1x</SelectItem>
                              <SelectItem value="2">2x</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor="photo-denoise" className="text-xs text-muted-foreground">
                            Değişim Oranı
                          </Label>
                          <Input
                            id="photo-denoise"
                            type="number"
                            min={0.1}
                            max={1}
                            step={0.05}
                            value={spec.denoise ?? ""}
                            onChange={(e) =>
                              patch({
                                denoise: e.target.value === "" ? undefined : Number(e.target.value),
                              })
                            }
                            placeholder="Oto"
                            className="h-8 bg-card font-mono text-xs tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-[1fr_80px] gap-2">
                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor="photo-lora" className="text-xs text-muted-foreground">
                            LoRA Dosyası
                          </Label>
                          <Input
                            id="photo-lora"
                            value={spec.lora ?? ""}
                            onChange={(e) => patch({ lora: e.target.value || undefined })}
                            placeholder=".safetensors"
                            className="h-8 bg-card font-mono text-xs"
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor="photo-lora-str" className="text-xs text-muted-foreground">
                            Güç
                          </Label>
                          <Input
                            id="photo-lora-str"
                            type="number"
                            min={0}
                            max={2}
                            step={0.05}
                            value={spec.lora_strength ?? 0.85}
                            onChange={(e) => patch({ lora_strength: Number(e.target.value) })}
                            className="h-8 bg-card font-mono text-xs tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </ScrollArea>

      {/* Sabit Alt Aksiyon Çubuğu */}
      <div className="flex flex-col gap-2 border-t border-border/80 bg-card/90 p-3.5">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!dirty || saving}
            onClick={onSave}
            title="Değişiklikleri kaydet"
            className="px-2.5"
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
            disabled={saving || instantBusy}
            onClick={handleInstantGeminiPreview}
            title="Gemini ile yaklaşık 10 saniyede hızlı önizleme (0 CU)"
            className="flex-1"
          >
            {instantBusy ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
            )}
            <span>Hızlı Test</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={() => onRun(true)}
            title="Colab L4 üzerinde hızlı taslak"
            className="px-2.5"
          >
            <Zap className="size-3.5" aria-hidden="true" />
            <span>Taslak</span>
          </Button>
        </div>
        <Button type="button" disabled={saving} onClick={() => onRun(false)} className="w-full">
          <Play className="size-3.5" aria-hidden="true" />
          <span>{view?.state === "fresh" ? "Yeniden Üret" : "Üret"}</span>
        </Button>
      </div>

      {/* YARIM SEKME: Görsel Referans & Açı Seçici */}
      <VisualReferenceSheet
        open={refSheetTarget !== null}
        onOpenChange={(o) => {
          if (!o) setRefSheetTarget(null);
        }}
        detail={detail}
        targetLabel={refSheetTarget === "layout" ? "Yerleşim" : "Referanslar"}
        singleSelect={refSheetTarget === "layout"}
        currentPaths={refSheetTarget === "layout" ? (spec.layout ? [spec.layout] : []) : refs}
        onRefreshAssets={onRefreshAssets}
        onPickProjectPath={(relPath, label) => {
          if (refSheetTarget === "layout") {
            const res = setPhotoLayout(spec, relPath, label);
            onPatch((prev) => setPhotoLayout(prev, relPath, label).next);
            notify(`Yerleşim (${res.handle}): ${label}`, "success");
          } else {
            const res = addPhotoRef(spec, relPath, label);
            addRefPath(relPath, label);
            notify(`Referans (${res.handle}): ${label}`, "success");
          }
        }}
      />

      {view?.target && (
        <QwenVariantsSheet
          open={qwenSheetMode !== null}
          onOpenChange={(o) => {
            if (!o) setQwenSheetMode(null);
          }}
          initialMode={qwenSheetMode ?? "multi_angle"}
          detail={detail}
          sourceTarget={view.target}
          sourceThumbUrl={view.final_url || view.url}
          sourceTitle={spec.name || spec.id}
          onUpdated={onDetailUpdated}
        />
      )}
    </aside>
  );
}
