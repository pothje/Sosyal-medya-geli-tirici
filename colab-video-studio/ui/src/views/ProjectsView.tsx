import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CheckSquare,
  Copy,
  Film,
  FolderInput,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
  ZoomIn,
} from "lucide-react";
import { api, DELIVERIES, deliverySize, ProjectSummary, slugify, TrashProjectItem } from "@/api";
import { ConfirmDialog, PromptDialog } from "@/components/ConfirmDialog";
import { NewProjectDialog } from "@/components/NewProjectDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
import {
  jobActiveItem,
  jobProgress,
  LightboxMediaItem,
  useStudio,
} from "@/context/StudioContext";
import { getDragMedia, inferAssetKindFromFile, isMediaDragEvent } from "@/lib/dnd";
import { humanizeProjectName } from "@/lib/labels";
import { cn } from "@/lib/utils";

type FilterMode = "all" | "pending" | "ready" | "photo" | "video";

function fmtRelativeDate(ts: number): string {
  if (!ts) return "";
  const diff = Math.max(0, Date.now() / 1000 - ts);
  if (diff < 60) return "az önce";
  if (diff < 3600) return `${Math.floor(diff / 60)} dk önce`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} sa önce`;
  const d = new Date(ts * 1000);
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function projectCompletion(p: ProjectSummary): { done: number; total: number; pct: number } {
  const totalPhotos = p.photos ?? 0;
  const readyPhotos = p.ready_photos ?? Math.max(0, totalPhotos - (p.pending_photos ?? 0));
  const totalShots = p.shots ?? 0;
  const readyShots = p.rendered ?? 0;
  const totalRenders = p.renders ?? 0;
  const readyRenders = Math.max(0, totalRenders - (p.pending_renders ?? 0));
  const total = totalPhotos + totalShots + totalRenders;
  const done = readyPhotos + readyShots + readyRenders;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return { done, total, pct };
}

function projectItemBreakdown(
  photos: number,
  shots: number,
  renders: number,
): string {
  const parts: string[] = [];
  if (photos > 0) parts.push(`${photos} fotoğraf`);
  if (shots > 0) parts.push(`${shots} video`);
  if (renders > 0) parts.push(`${renders} 3D/maske`);
  return parts.join(" · ");
}

export function ProjectsView() {
  const {
    projects,
    activeProject,
    openProject,
    models,
    jobs,
    refreshProjects,
    requestRun,
    openLightbox,
    setWizardOpen,
    notify,
  } = useStudio();

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [batchSelected, setBatchSelected] = useState<string[]>([]);
  const [dragOverProject, setDragOverProject] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);

  const [dupTarget, setDupTarget] = useState<ProjectSummary | null>(null);
  const [dupName, setDupName] = useState("");
  const [dupDelivery, setDupDelivery] = useState("1:1");
  const [dupBusy, setDupBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameBusy, setRenameBusy] = useState(false);

  const [trashOpen, setTrashOpen] = useState(false);
  const [trashItems, setTrashItems] = useState<TrashProjectItem[]>([]);
  const [trashBusyId, setTrashBusyId] = useState<string | null>(null);
  const [emptyTrashConfirm, setEmptyTrashConfirm] = useState(false);

  const loadTrash = useCallback(async () => {
    try {
      const res = await api.trashList();
      setTrashItems(res.items ?? []);
    } catch {
      /* cop listesi bos olabilir */
    }
  }, []);

  useEffect(() => {
    void loadTrash();
  }, [loadTrash]);

  const runningJob = jobs.find((j) => j.state === "running") ?? null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = projects.filter((p) => {
      if (q) {
        const hay = `${p.name} ${humanizeProjectName(p.name)} ${p.model ?? ""} ${p.model_label ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const pending = (p.pending_photos ?? 0) + (p.pending_shots ?? 0) + (p.pending_renders ?? 0);
      if (filter === "photo" && !p.photo_only) return false;
      if (filter === "video" && p.photo_only) return false;
      if (filter === "pending" && pending === 0) return false;
      if (filter === "ready" && (pending > 0 || (p.photos ?? 0) + (p.shots ?? 0) === 0)) return false;
      return true;
    });

    list.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
    return list;
  }, [projects, query, filter]);

  const toggleBatch = (name: string) => {
    setBatchSelected((cur) => (cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name]));
  };

  const handleDuplicate = async () => {
    if (!dupTarget) return;
    const clean = slugify(dupName);
    if (!clean) {
      notify("Geçerli bir proje adı girin.", "error");
      return;
    }
    setDupBusy(true);
    try {
      const delivery = DELIVERIES.find((d) => d.id === dupDelivery) ?? DELIVERIES[0];
      const modelInfo = models.find((m) => m.id === dupTarget.model);
      const [width, height] = deliverySize(delivery, modelInfo);
      const created = await api.duplicate(dupTarget.name, {
        name: clean,
        width,
        height,
        delivery: delivery.key,
      });
      await refreshProjects();
      setDupTarget(null);
      notify(`Proje çoğaltıldı: ${humanizeProjectName(created.name)}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Çoğaltılamadı.", "error");
    } finally {
      setDupBusy(false);
    }
  };

  const confirmDeleteProject = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await api.archiveProject(deleteTarget);
      setBatchSelected((cur) => cur.filter((x) => x !== deleteTarget));
      const deletedName = humanizeProjectName(deleteTarget);
      setDeleteTarget(null);
      await Promise.all([refreshProjects(), loadTrash()]);
      notify(`"${deletedName}" Çöp Kutusu'na taşındı. İstediğinizde Geri Alabilirsiniz.`, "info");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Proje silinemedi.", "error");
    } finally {
      setDeleteBusy(false);
    }
  };

  const confirmRenameProject = async (nextRaw: string) => {
    if (!renameTarget) return;
    const clean = slugify(nextRaw);
    if (!clean) {
      notify("Geçerli bir proje adı girin.", "error");
      return;
    }
    setRenameBusy(true);
    try {
      const updated = await api.renameProject(renameTarget, clean);
      setRenameTarget(null);
      await refreshProjects();
      notify(`Proje adı güncellendi: ${humanizeProjectName(updated.name)}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Yeniden adlandırılamadı.", "error");
    } finally {
      setRenameBusy(false);
    }
  };

  const handleRestoreTrash = async (item: TrashProjectItem) => {
    setTrashBusyId(item.trash_id);
    try {
      const res = await api.trashRestore(item.trash_id);
      await Promise.all([refreshProjects(), loadTrash()]);
      notify(`"${humanizeProjectName(res.restored)}" geri alındı.`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Geri alınamadı.", "error");
    } finally {
      setTrashBusyId(null);
    }
  };

  const handlePurgeTrash = async (item: TrashProjectItem) => {
    setTrashBusyId(item.trash_id);
    try {
      await api.trashDelete(item.trash_id);
      await loadTrash();
      notify(`"${humanizeProjectName(item.name)}" kalıcı olarak silindi.`, "info");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Kalıcı silinemedi.", "error");
    } finally {
      setTrashBusyId(null);
    }
  };

  const handleEmptyTrash = async () => {
    setTrashBusyId("__all__");
    try {
      const res = await api.trashEmpty();
      setEmptyTrashConfirm(false);
      await loadTrash();
      notify(`Çöp Kutusu boşaltıldı (${res.purged_count} proje).`, "info");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Çöp Kutusu boşaltılamadı.", "error");
    } finally {
      setTrashBusyId(null);
    }
  };

  const handleImportFolder = async () => {
    try {
      const pick = await api.fsPick("folder", "İçe aktarılacak proje klasörünü seçin");
      if (pick.cancelled || !pick.path) return;
      const rep = await api.importMany(pick.path, true);
      await refreshProjects();
      notify(`${rep.projects.length} proje içe aktarıldı.`, "success");
      if (rep.projects[0]) openProject(rep.projects[0]);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Klasör içe aktarılamadı.", "error");
    }
  };

  const handleDropOnProject = async (targetProject: string, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverProject(null);

    const internal = getDragMedia(e);
    if (internal) {
      try {
        if (internal.source === "library") {
          const kind = internal.mediaKind === "video" ? "control" : "references";
          await api.libraryUseInProject(internal.assetId, internal.refId, targetProject, kind);
          notify(`"${internal.label}" → ${humanizeProjectName(targetProject)}`, "success");
        } else if (internal.source === "project") {
          const kind = internal.mediaKind === "video" ? "control" : "references";
          await api.copyAssetFromProject(targetProject, {
            source_project: internal.project,
            rel_path: internal.relPath,
            kind,
          });
          notify(`"${internal.label}" → ${humanizeProjectName(targetProject)}`, "success");
        }
        await refreshProjects();
      } catch (err) {
        notify(err instanceof Error ? err.message : "Projeye eklenemedi.", "error");
      }
      return;
    }

    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) {
      let ok = 0;
      for (const f of files) {
        try {
          const kind = inferAssetKindFromFile(f.name);
          await api.upload(targetProject, kind, f);
          ok += 1;
        } catch (err) {
          notify(`${f.name}: ${err instanceof Error ? err.message : "yüklenemedi"}`, "error");
        }
      }
      if (ok > 0) {
        await refreshProjects();
        notify(`${ok} dosya eklendi.`, "success");
      }
    }
  };

  const openProjectPreviewLightbox = (p: ProjectSummary) => {
    const thumbs = p.thumbs?.length ? p.thumbs : p.thumb ? [p.thumb] : [];
    const items: LightboxMediaItem[] = thumbs.map((url, idx) => ({
      url,
      kind: "image",
      title: `${humanizeProjectName(p.name)} — ${idx + 1}`,
      subtitle: `${p.model_label || p.model || ""} · ${p.width ?? "?"}×${p.height ?? "?"}`,
      project: p.name,
    }));
    if (p.layers?.final) {
      items.unshift({
        url: p.layers.final,
        kind: "video",
        title: `${humanizeProjectName(p.name)} — Video`,
        project: p.name,
      });
    }
    if (items.length > 0) openLightbox(items, 0);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Toplu Seçim Çubuğu */}
      {batchSelected.length > 0 && (
        <div className="studio-pop-enter flex shrink-0 items-center justify-between gap-3 border-b border-border bg-accent/70 px-6 py-2 text-xs">
          <span className="font-medium text-foreground">
            {batchSelected.length} proje seçildi
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" size="xs" variant="ghost" onClick={() => setBatchSelected([])}>
              Vazgeç
            </Button>
            <Button
              type="button"
              size="xs"
              onClick={() => {
                const chosen = [...batchSelected];
                setBatchSelected([]);
                requestRun({
                  title: `Toplu Üretim (${chosen.length} proje)`,
                  kind: "pipeline",
                  projects: chosen,
                });
              }}
            >
              <Play className="size-3" />
              <span>Seçilenleri Üret ({batchSelected.length})</span>
            </Button>
          </div>
        </div>
      )}

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex max-w-[1520px] flex-col gap-6 p-6">
          {/* 3 Kullanıcı Dostu Hızlı Başlangıç Kartı */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <button
              type="button"
              onClick={() => setNewOpen(true)}
              className="studio-card-interactive group relative flex items-center gap-3.5 overflow-hidden rounded-2xl border border-border bg-card p-4 text-left hover:border-input"
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-accent text-primary shadow-sm transition-transform duration-200 group-hover:scale-105">
                <Plus className="size-5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-foreground">Yeni Proje Oluştur</div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  Kadraj oranını seçip sıfırdan çekime başlayın
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setWizardOpen(true)}
              className="studio-card-interactive group relative flex items-center gap-3.5 overflow-hidden rounded-2xl border border-border bg-card p-4 text-left hover:border-input"
            >
              <div className="relative size-11 shrink-0 overflow-hidden rounded-xl border border-white/12 bg-black shadow-sm">
                <img
                  src="/director/etsy_warm_editorial.webp"
                  alt=""
                  loading="lazy"
                  className="size-full object-cover opacity-85 transition-transform duration-300 group-hover:scale-110"
                />
                <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-white">
                  <Wand2 className="size-4" />
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-foreground">Hazır Şablonla Başla</div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  İskandinav oda seti, 16 efekt ve Reels kurgusu
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={handleImportFolder}
              className="studio-card-interactive group relative flex items-center gap-3.5 overflow-hidden rounded-2xl border border-border bg-card p-4 text-left hover:border-input"
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-background text-muted-foreground transition-colors group-hover:text-foreground">
                <FolderInput className="size-5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-foreground">Klasörden İçe Aktar</div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  Bilgisayardaki mevcut proje klasörünü bağlayın
                </div>
              </div>
            </button>
          </div>

          {/* Sade Başlık + Filtre Hapları + Arama */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border/80 bg-card/70 p-1 text-xs">
              {(
                [
                  ["all", `Tümü (${projects.length})`],
                  ["pending", "Devam Eden"],
                  ["ready", "Tamamlanan"],
                  ["photo", "Fotoğraf"],
                  ["video", "Video"],
                ] as [FilterMode, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={cn(
                    "h-7 rounded-lg px-3 font-medium transition-colors",
                    filter === id
                      ? "bg-accent text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void loadTrash();
                  setTrashOpen(true);
                }}
                className="h-8.5 gap-1.5 rounded-xl bg-card px-3 text-xs text-muted-foreground hover:text-foreground"
                title="Silinen projeleri gör ve geri al"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                <span>Çöp Kutusu</span>
                {trashItems.length > 0 && (
                  <span className="rounded-full bg-muted px-1.5 py-0 font-mono text-[10px] font-semibold text-foreground">
                    {trashItems.length}
                  </span>
                )}
              </Button>

              <div className="relative w-60">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  aria-label="Proje ara"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Proje ara…"
                  className="h-8.5 rounded-xl bg-card pl-8.5 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Proje Kartları */}
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-card/30 py-16 text-center">
              <Sparkles className="size-6 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">Proje bulunamadı</p>
              <Button type="button" size="sm" onClick={() => setNewOpen(true)}>
                <Plus className="size-3.5" />
                <span>Yeni Proje</span>
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filtered.map((p) => {
                const { done, total, pct } = projectCompletion(p);
                const thumbs = p.thumbs?.length ? p.thumbs : p.thumb ? [p.thumb] : [];
                const isRunningThis =
                  runningJob &&
                  (runningJob.project === p.name || runningJob.projects?.includes(p.name));
                const runPct = isRunningThis ? jobProgress(runningJob) : null;
                const runActiveItem = isRunningThis ? jobActiveItem(runningJob) : null;
                const isSelected = batchSelected.includes(p.name);
                const isCurrent = activeProject === p.name;
                const isDragOver = dragOverProject === p.name;
                const pending = (p.pending_photos ?? 0) + (p.pending_shots ?? 0) + (p.pending_renders ?? 0);
                const friendlyName = humanizeProjectName(p.name);

                return (
                  <article
                    key={p.name}
                    onDragOver={(e) => {
                      if (!isMediaDragEvent(e)) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "copy";
                      if (dragOverProject !== p.name) setDragOverProject(p.name);
                    }}
                    onDragLeave={() => {
                      if (dragOverProject === p.name) setDragOverProject(null);
                    }}
                    onDrop={(e) => handleDropOnProject(p.name, e)}
                    className={cn(
                      "studio-card-interactive group relative flex flex-col overflow-hidden rounded-2xl border bg-card",
                      isDragOver
                        ? "studio-drop-active scale-[1.01]"
                        : isRunningThis
                          ? "border-status-working/70 shadow-lg"
                          : isCurrent
                            ? "border-primary/70 ring-1 ring-primary/25"
                            : "border-border hover:border-input hover:shadow-xl hover:shadow-black/30",
                    )}
                  >
                    {/* Görsel Kapak */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => openProject(p.name)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openProject(p.name);
                        }
                      }}
                      className="relative aspect-[16/10] w-full cursor-pointer overflow-hidden bg-background"
                    >
                      {thumbs.length >= 4 ? (
                        <div className="grid size-full grid-cols-2 grid-rows-2 gap-0.5 bg-black">
                          {thumbs.slice(0, 4).map((src, i) => (
                            <img
                              key={`${src}-${i}`}
                              src={src}
                              alt=""
                              loading="lazy"
                              className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                            />
                          ))}
                        </div>
                      ) : thumbs.length >= 2 ? (
                        <div className="grid size-full grid-cols-2 gap-0.5 bg-black">
                          {thumbs.slice(0, 2).map((src, i) => (
                            <img
                              key={`${src}-${i}`}
                              src={src}
                              alt=""
                              loading="lazy"
                              className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                            />
                          ))}
                        </div>
                      ) : thumbs.length === 1 ? (
                        <img
                          src={thumbs[0]}
                          alt={friendlyName}
                          loading="lazy"
                          className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                        />
                      ) : (
                        <div className="studio-stage-grid flex size-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-muted/50 via-card to-background text-muted-foreground">
                          <span className="flex size-10 items-center justify-center rounded-xl border border-white/10 bg-background/80 text-foreground/75">
                            {p.photo_only ? <ImageIcon className="size-5" /> : <Film className="size-5" />}
                          </span>
                          <span className="px-3 text-center text-xs text-muted-foreground">
                            {total > 0
                              ? projectItemBreakdown(p.photos ?? 0, p.shots ?? 0, p.renders ?? 0) || `${total} üretim hazırlandı`
                              : "Boş proje"}
                          </span>
                        </div>
                      )}

                      {thumbs.length > 0 && (
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
                      )}

                      {/* Sol Üst: Çoklu Seçim */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleBatch(p.name);
                        }}
                        aria-label={`Seç: ${friendlyName}`}
                        className={cn(
                          "absolute top-2.5 left-2.5 flex size-6 items-center justify-center rounded-md border backdrop-blur-md transition-opacity",
                          isSelected
                            ? "border-primary bg-primary text-primary-foreground opacity-100"
                            : "border-white/20 bg-black/55 text-white/80 opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                        )}
                      >
                        {isSelected ? <CheckSquare className="size-3.5" /> : <Square className="size-3.5" />}
                      </button>

                      {/* Sağ Üst: Durum + Yakınlaştır */}
                      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                        {isRunningThis ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-status-working/50 bg-black/80 px-2.5 py-0.5 font-mono text-[10px] font-medium text-status-working backdrop-blur-md">
                            <Loader2 className="size-3 animate-spin" />
                            <span>
                              {runActiveItem ? `${runActiveItem.id} ` : ""}
                              {runPct !== null ? `%${runPct}` : "Aktif"}
                            </span>
                          </span>
                        ) : pending === 0 && total > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-status-ready/40 bg-black/75 px-2 py-0.5 text-[10px] font-medium text-status-ready backdrop-blur-md">
                            <CheckCircle2 className="size-3" />
                            <span>Tamamlandı</span>
                          </span>
                        ) : null}

                        {(thumbs.length > 0 || p.layers?.final) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openProjectPreviewLightbox(p);
                            }}
                            title="Büyüt"
                            aria-label={`Önizle: ${friendlyName}`}
                            className="flex size-6 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white/85 opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100 hover:bg-white/20"
                          >
                            <ZoomIn className="size-3.5" />
                          </button>
                        )}
                      </div>

                      {isDragOver && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/75 text-center backdrop-blur-sm">
                          <Upload className="size-6 text-primary" />
                          <span className="text-xs font-medium text-white">Projeye bırak</span>
                        </div>
                      )}
                    </div>

                    {/* Kart Alt Gövde */}
                    <div className="flex flex-1 flex-col gap-3 p-3.5">
                      <button
                        type="button"
                        onClick={() => openProject(p.name)}
                        className="min-w-0 text-left"
                      >
                        <div className="truncate text-sm font-semibold text-foreground group-hover:text-white">
                          {friendlyName}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="truncate">{p.model_label || p.model || "Stüdyo"}</span>
                          {p.updated_at > 0 && <span className="shrink-0">· {fmtRelativeDate(p.updated_at)}</span>}
                          {(p.cu_spent_total ?? 0) > 0 && (
                            <span
                              title="Bu projede şimdiye kadar harcanan toplam Colab kredisi"
                              className="shrink-0 font-mono text-[11px] tabular-nums text-foreground/75"
                            >
                              · {p.cu_spent_total!.toFixed(2)} CU
                            </span>
                          )}
                        </div>
                      </button>

                      {/* İlerleme Çubuğu */}
                      {total > 0 && (
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all",
                                pct === 100 ? "bg-status-ready" : "bg-primary",
                              )}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                            {done}/{total}
                          </span>
                        </div>
                      )}

                      {/* Kullanıcı Dostu Alt Aksiyonlar: Aç + Üret + ⋯ Menü */}
                      <div className="mt-auto flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex flex-1 items-center gap-1.5">
                          <Button
                            type="button"
                            size="xs"
                            variant={isCurrent ? "secondary" : "default"}
                            onClick={() => openProject(p.name)}
                            className="h-7 flex-1 text-xs"
                          >
                            {isCurrent ? "Açık" : "Stüdyoda Aç"}
                          </Button>

                          {pending > 0 && (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              title={(() => {
                                const detailParts = projectItemBreakdown(
                                  p.pending_photos ?? 0,
                                  p.pending_shots ?? 0,
                                  p.pending_renders ?? 0,
                                );
                                return detailParts
                                  ? `${pending} bekleyen üretim (${detailParts})`
                                  : `${pending} bekleyen sahneyi üret`;
                              })()}
                              onClick={() =>
                                requestRun({
                                  title: `${friendlyName}`,
                                  kind: p.photo_only ? "photo" : "pipeline",
                                  project: p.name,
                                })
                              }
                              className="h-7 gap-1 px-2.5 text-xs"
                            >
                              <Play className="size-3" />
                              <span>Üret ({pending})</span>
                            </Button>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`${friendlyName} projesini sil`}
                            title="Çöpe at (geri alınabilir)"
                            onClick={() => setDeleteTarget(p.name)}
                            className="text-muted-foreground hover:bg-status-error/10 hover:text-status-error"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>

                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={`${friendlyName} diğer işlemler`}
                                title="Diğer işlemler"
                              >
                                <MoreHorizontal className="size-4 text-muted-foreground" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent align="end" className="w-48 p-1">
                              <div className="flex flex-col gap-0.5 text-xs">
                                <button
                                  type="button"
                                  onClick={() => setRenameTarget(p.name)}
                                  className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-foreground hover:bg-accent"
                                >
                                  <Pencil className="size-3.5 text-muted-foreground" />
                                  <span>Yeniden Adlandır</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => api.fsReveal({ project: p.name })}
                                  className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-foreground hover:bg-accent"
                                >
                                  <FolderOpen className="size-3.5 text-muted-foreground" />
                                  <span>Klasörü Aç</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDupTarget(p);
                                    setDupName(`${p.name}_kopya`);
                                  }}
                                  className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-foreground hover:bg-accent"
                                >
                                  <Copy className="size-3.5 text-muted-foreground" />
                                  <span>Başka Oranda Çoğalt</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(p.name)}
                                  className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-status-error hover:bg-status-error/10"
                                >
                                  <Trash2 className="size-3.5" />
                                  <span>Çöpe At</span>
                                </button>
                              </div>
                            </PopoverContent>
                          </Popover>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </ScrollArea>

      {/* Görsel Yeni Proje Diyaloğu */}
      <NewProjectDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        models={models}
        onCreated={async (created) => {
          await refreshProjects();
          openProject(created.name);
        }}
      />

      {/* Proje Çoğaltma Diyaloğu */}
      <Dialog open={Boolean(dupTarget)} onOpenChange={(v) => !v && setDupTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Çoğalt — {dupTarget ? humanizeProjectName(dupTarget.name) : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="hub-dup-name">Yeni Proje Adı</Label>
              <Input id="hub-dup-name" value={dupName} onChange={(e) => setDupName(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="hub-dup-ratio">Hedef Kadraj Oranı</Label>
              <Select value={dupDelivery} onValueChange={setDupDelivery}>
                <SelectTrigger id="hub-dup-ratio" className="w-full">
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
            <Button type="button" variant="ghost" onClick={() => setDupTarget(null)}>
              Vazgeç
            </Button>
            <Button type="button" disabled={dupBusy || !dupName.trim()} onClick={handleDuplicate}>
              {dupBusy && <Loader2 className="size-3.5 animate-spin" />}
              <span>Çoğalt</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Proje Silme (Güvenli Çöp Kutusu) Onayı */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Projeyi Çöpe At"
        description={
          deleteTarget
            ? `"${humanizeProjectName(deleteTarget)}" projesi Çöp Kutusu'na (_trash) taşınacak. Dosyalar silinmez; istediğiniz zaman Çöp Kutusu'ndan tek tıkla geri alabilirsiniz.`
            : ""
        }
        confirmLabel="Çöpe At"
        destructive
        busy={deleteBusy}
        onConfirm={confirmDeleteProject}
      />

      {/* Proje Yeniden Adlandırma */}
      <PromptDialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => !open && setRenameTarget(null)}
        title="Projeyi Yeniden Adlandır"
        description="Harf, rakam, tire (-) ve alt çizgi (_) kullanabilirsiniz."
        initialValue={renameTarget ?? ""}
        placeholder="ornek_proje_adi"
        confirmLabel="Yeniden Adlandır"
        busy={renameBusy}
        onSubmit={confirmRenameProject}
      />

      {/* Çöp Kutusu (_trash) Geri Al & Kalıcı Sil Diyaloğu */}
      <Dialog open={trashOpen} onOpenChange={setTrashOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="size-4 text-muted-foreground" aria-hidden="true" />
              <span>Çöp Kutusu ({trashItems.length})</span>
            </DialogTitle>
          </DialogHeader>
          {trashItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
              Çöp Kutusu boş. Silinen projeler önce burada saklanır.
            </div>
          ) : (
            <div className="flex max-h-[55vh] flex-col gap-2 overflow-y-auto pr-1">
              {trashItems.map((it) => {
                const busy = trashBusyId === it.trash_id || trashBusyId === "__all__";
                return (
                  <div
                    key={it.trash_id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card/60 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-foreground">
                        {humanizeProjectName(it.name)}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                        {it.model || "proje"} · {it.shots} sahne · {it.photos} fotoğraf ·{" "}
                        {fmtRelativeDate(it.deleted_ts)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void handleRestoreTrash(it)}
                        className="gap-1"
                      >
                        <RotateCcw className="size-3" />
                        <span>Geri Al</span>
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        disabled={busy}
                        title="Kalıcı olarak sil"
                        aria-label={`${it.name} kalıcı sil`}
                        onClick={() => void handlePurgeTrash(it)}
                        className="text-muted-foreground hover:bg-status-error/10 hover:text-status-error"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <DialogFooter>
            {trashItems.length > 0 && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={Boolean(trashBusyId)}
                onClick={() => setEmptyTrashConfirm(true)}
                className="mr-auto"
              >
                Çöpü Boşalt
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => setTrashOpen(false)}>
              Kapat
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={emptyTrashConfirm}
        onOpenChange={setEmptyTrashConfirm}
        title="Çöp Kutusunu Boşalt"
        description={`Çöp Kutusu'ndaki ${trashItems.length} proje diskten kalıcı olarak silinecek. Bu işlem geri alınamaz.`}
        confirmLabel="Kalıcı Olarak Sil"
        destructive
        busy={trashBusyId === "__all__"}
        onConfirm={handleEmptyTrash}
      />
    </div>
  );
}
