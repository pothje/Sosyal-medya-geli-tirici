import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Columns2,
  Fingerprint,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  Upload,
  ZoomIn,
} from "lucide-react";
import { api, LibraryAsset, LibraryCategoryId, LibraryListResp } from "@/api";
import { ConfirmDialog } from "@/components/ConfirmDialog";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { LightboxMediaItem, useStudio } from "@/context/StudioContext";
import { getDragMedia, isMediaDragEvent, setDragMedia } from "@/lib/dnd";
import { cn } from "@/lib/utils";

export function LibraryView() {
  const {
    projects,
    activeProject,
    selectProject,
    setSection,
    refreshProjects,
    openLightbox,
    sendToCompare,
    notify,
  } = useStudio();
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const [refDropHover, setRefDropHover] = useState(false);

  const [data, setData] = useState<LibraryListResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");

  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editAnchor, setEditAnchor] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editTrigger, setEditTrigger] = useState("");
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [soulBusy, setSoulBusy] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);
  const [newCat, setNewCat] = useState<LibraryCategoryId>("characters");
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);

  const loadLibrary = useCallback(
    async (opts?: { category?: string; q?: string }) => {
      setLoading(true);
      try {
        const res = await api.library({
          category: opts?.category ?? category,
          q: opts?.q ?? query,
        });
        setData(res);
        setSelectedId((cur) => {
          if (cur && res.assets.some((a) => a.id === cur)) return cur;
          return res.assets[0]?.id ?? "";
        });
      } catch (e) {
        notify(e instanceof Error ? e.message : "Kütüphane yüklenemedi.", "error");
      } finally {
        setLoading(false);
      }
    },
    [category, query, notify],
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      loadLibrary({ category, q: query });
    }, 150);
    return () => window.clearTimeout(id);
  }, [category, query, loadLibrary]);

  const selected: LibraryAsset | undefined = data?.assets.find((a) => a.id === selectedId);

  useEffect(() => {
    if (!selected) return;
    setEditName(selected.name);
    setEditDesc(selected.description ?? "");
    setEditAnchor(selected.visual_characteristics?.identity_anchor ?? "");
    setEditTags((selected.tags ?? []).join(", "));
    setEditTrigger(selected.soul_identity?.trigger_word ?? "");
  }, [selected?.id, selected?.updated_at]);

  const handleSaveAsset = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const updated = await api.libraryUpdate(selected.id, {
        name: editName.trim() || selected.name,
        description: editDesc,
        tags: editTags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        visual_characteristics: { identity_anchor: editAnchor },
        soul_identity: editTrigger.trim() ? { trigger_word: editTrigger.trim() } : undefined,
      });
      setData((cur) =>
        cur ? { ...cur, assets: cur.assets.map((a) => (a.id === updated.id ? updated : a)) } : cur,
      );
      notify("Varlık güncellendi.", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Varlık kaydedilemedi.", "error");
    } finally {
      setSaving(false);
    }
  };

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletingAsset, setDeletingAsset] = useState(false);

  const handleDeleteAsset = () => {
    if (!selected) return;
    setDeleteConfirmOpen(true);
  };

  const confirmDeleteAsset = async () => {
    if (!selected) return;
    setDeletingAsset(true);
    try {
      await api.libraryDelete(selected.id);
      setDeleteConfirmOpen(false);
      notify(`"${selected.name}" silindi.`, "info");
      await loadLibrary();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Varlık silinemedi.", "error");
    } finally {
      setDeletingAsset(false);
    }
  };

  const handleCreateAsset = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const created = await api.libraryCreate({
        category: newCat,
        name: newName.trim(),
        description: newDesc.trim(),
      });
      setNewOpen(false);
      setNewName("");
      setNewDesc("");
      setCategory(created.category);
      await loadLibrary({ category: created.category, q: "" });
      setSelectedId(created.id);
      notify(`Varlık oluşturuldu: @${created.id}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Varlık oluşturulamadı.", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleUploadRef = async (file: File | undefined) => {
    if (!selected || !file) return;
    setUploading(true);
    try {
      const updated = await api.libraryUploadRef(selected.id, file, { slot: "main" });
      setData((cur) =>
        cur ? { ...cur, assets: cur.assets.map((a) => (a.id === updated.id ? updated : a)) } : cur,
      );
      notify(`Referans yüklendi: ${file.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Referans yüklenemedi.", "error");
    } finally {
      setUploading(false);
    }
  };

  const handleDropIntoRefs = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setRefDropHover(false);
    if (!selected) return;
    const internal = getDragMedia(e);
    if (internal && internal.source === "project") {
      setUploading(true);
      try {
        const updated = await api.libraryImportRefFromProject(selected.id, {
          project: internal.project,
          rel_path: internal.relPath,
          slot: "main",
          caption: internal.label,
        });
        setData((cur) =>
          cur ? { ...cur, assets: cur.assets.map((a) => (a.id === updated.id ? updated : a)) } : cur,
        );
        notify(`"${internal.label}" varlığa eklendi.`, "success");
      } catch (err) {
        notify(err instanceof Error ? err.message : "Varlığa eklenemedi.", "error");
      } finally {
        setUploading(false);
      }
      return;
    }
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) {
      setUploading(true);
      try {
        let latest = selected;
        for (const f of files) {
          latest = await api.libraryUploadRef(selected.id, f, { slot: "main" });
        }
        setData((cur) =>
          cur ? { ...cur, assets: cur.assets.map((a) => (a.id === latest.id ? latest : a)) } : cur,
        );
        notify(`${files.length} dosya "${selected.name}" varlığına eklendi.`, "success");
      } catch (err) {
        notify(err instanceof Error ? err.message : "Yüklenemedi.", "error");
      } finally {
        setUploading(false);
      }
    }
  };

  const openAssetLightbox = (asset: LibraryAsset, startIdx = 0) => {
    const gallery: LightboxMediaItem[] = asset.references
      .filter((r) => r.url && (r.kind === "image" || r.kind === "video"))
      .map((r) => ({
        url: r.url!,
        kind: r.kind === "video" ? "video" : "image",
        title: `${asset.name} — ${r.caption || r.slot || r.file}`,
        subtitle: `@${asset.id}${r.width && r.height ? ` · ${r.width}×${r.height}` : ""}`,
        dimensions: r.width && r.height ? `${r.width}×${r.height}` : undefined,
      }));
    if (gallery.length > 0) {
      openLightbox(gallery, startIdx);
    } else if (asset.thumb_url) {
      openLightbox([{ url: asset.thumb_url, kind: "image", title: asset.name, subtitle: `@${asset.id}` }], 0);
    }
  };

  const handleSetDefaultRef = async (refId: string) => {
    if (!selected) return;
    try {
      const updated = await api.libraryUpdateRef(selected.id, refId, { set_default: true });
      setData((cur) =>
        cur ? { ...cur, assets: cur.assets.map((a) => (a.id === updated.id ? updated : a)) } : cur,
      );
      notify("Varsayılan referans güncellendi.", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Güncellenemedi.", "error");
    }
  };

  const handleDeleteRef = async (refId: string) => {
    if (!selected) return;
    try {
      const updated = await api.libraryDeleteRef(selected.id, refId);
      setData((cur) =>
        cur ? { ...cur, assets: cur.assets.map((a) => (a.id === updated.id ? updated : a)) } : cur,
      );
      notify("Referans silindi.", "info");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Referans silinemedi.", "error");
    }
  };

  const handleSendToProject = async (refId: string) => {
    if (!selected || !activeProject) {
      notify("Önce Üretim sekmesinden aktif bir proje seçin.", "info");
      return;
    }
    try {
      await api.libraryUseInProject(selected.id, refId, activeProject, "references");
      notify(`Referans "${activeProject}" projesine kopyalandı.`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Projeye gönderilemedi.", "error");
    }
  };

  const detectedBrandKitProject =
    projects.find((p) => /brand_kit|asset_sheets/i.test(p.name))?.name || activeProject || projects[0]?.name || "";

  const handleSyncBrandKit = async () => {
    if (!detectedBrandKitProject) {
      notify("Eşitlenecek proje bulunamadı.", "info");
      return;
    }
    setSyncing(true);
    try {
      const res = await api.librarySyncBrandKit(detectedBrandKitProject);
      notify(`"${res.project}" projesinden ${res.synced_count} sayfa eşitlendi.`, "success");
      await loadLibrary();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Brand Kit eşitlenemedi.", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleSoulTurnaround = async () => {
    if (!selected) return;
    setSoulBusy("turnaround");
    try {
      const res = await api.soulTurnaround(selected.id, {
        trigger_word: editTrigger.trim() || undefined,
      });
      await refreshProjects();
      await loadLibrary();
      notify(`Turnaround projesi oluşturuldu: ${res.project} (0 CU).`, "success");
      selectProject(res.project);
      setSection("production");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Turnaround oluşturulamadı.", "error");
    } finally {
      setSoulBusy(null);
    }
  };

  const handleSoulImport = async () => {
    if (!selected) return;
    setSoulBusy("import");
    try {
      const res = await api.soulImportTurnaround(selected.id);
      await loadLibrary();
      notify(`${res.imported.length} açı kütüphaneye aktarıldı.`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Turnaround aktarılamadı.", "error");
    } finally {
      setSoulBusy(null);
    }
  };

  const handleSoulLoraKit = async () => {
    if (!selected) return;
    setSoulBusy("lora");
    try {
      const res = await api.soulLoraKit(selected.id, {
        trigger_word: editTrigger.trim() || undefined,
      });
      await loadLibrary();
      notify(`LoRA eğitim kiti hazır (${res.image_count} görsel, ~${res.est_cu} CU A100).`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "LoRA kiti hazırlanamadı.", "error");
    } finally {
      setSoulBusy(null);
    }
  };

  const categories = data?.categories ?? [];
  const counts = data?.counts ?? ({} as Record<string, number>);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Sol Kategori Rayı */}
      <aside
        aria-label="Kütüphane kategorileri"
        className="flex h-full w-56 shrink-0 flex-col border-r border-border bg-sidebar"
      >
        <div className="border-b border-border px-4 py-3">
          <h1 className="text-sm font-medium text-foreground">Varlık Kütüphanesi</h1>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
            {data?.total ?? 0} kayıtlı varlık
          </p>
        </div>

        <ScrollArea className="min-h-0 flex-1 p-2">
          <ul className="flex flex-col gap-0.5">
            <li>
              <button
                type="button"
                onClick={() => setCategory("all")}
                className={cn(
                  "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                  category === "all"
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <span>Tümü</span>
                <span className="font-mono text-[11px] tabular-nums">{data?.total ?? 0}</span>
              </button>
            </li>
            {categories.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className={cn(
                    "flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                    category === c.id
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <span>{c.label}</span>
                  <span className="font-mono text-[11px] tabular-nums">{counts[c.id] ?? 0}</span>
                </button>
              </li>
            ))}
          </ul>
        </ScrollArea>

        <div className="flex flex-col gap-1 border-t border-border p-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={syncing}
            onClick={handleSyncBrandKit}
            className="justify-start gap-2 text-xs text-muted-foreground hover:text-foreground"
          >
            {syncing ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="size-3.5" aria-hidden="true" />
            )}
            <span>Brand Kit Eşitle</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => api.fsReveal({ library: true })}
            className="justify-start gap-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <FolderOpen className="size-3.5" aria-hidden="true" />
            <span>Kütüphane Klasörü</span>
          </Button>
        </div>
      </aside>

      {/* Merkez Varlık Izgarası */}
      <section aria-label="Varlık listesi" className="flex min-w-0 flex-1 flex-col bg-background">
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
          <div className="relative w-full max-w-sm">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              aria-label="Kütüphanede ara"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="İsim, @handle veya etiket ara…"
              className="h-8 bg-card pl-8 text-xs"
            />
          </div>

          <Button type="button" size="sm" onClick={() => setNewOpen(true)}>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Yeni Varlık</span>
          </Button>
        </div>

        <ScrollArea className="min-h-0 flex-1 p-5">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-xs text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
              Kütüphane yükleniyor…
            </div>
          ) : !data || data.assets.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
              <p className="text-sm font-medium text-foreground">Bu görünümde varlık bulunamadı</p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Karakter, ürün, mekan veya stil referanslarınızı buraya ekleyip tüm projelerde
                @handle ile kullanabilirsiniz.
              </p>
              <Button type="button" size="sm" variant="outline" onClick={() => setNewOpen(true)}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span>Yeni Varlık Ekle</span>
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {data.assets.map((asset) => {
                const active = asset.id === selectedId;
                const defRef =
                  asset.references.find((r) => r.id === asset.default_ref_id) ??
                  asset.references.find((r) => r.url);
                return (
                  <div
                    key={asset.id}
                    draggable={Boolean(defRef?.url)}
                    onDragStart={(e) => {
                      if (!defRef?.url) return;
                      setDragMedia(e, {
                        source: "library",
                        assetId: asset.id,
                        refId: defRef.id,
                        label: asset.name,
                        url: defRef.url,
                        handle: `@${asset.id}`,
                        mediaKind: defRef.kind === "video" ? "video" : "image",
                      });
                    }}
                    className={cn(
                      "group relative flex flex-col overflow-hidden rounded-xl border text-left transition-all",
                      active
                        ? "border-primary bg-card shadow-md"
                        : "border-border bg-card/70 hover:border-input hover:bg-card",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(asset.id)}
                      onDoubleClick={() => openAssetLightbox(asset, 0)}
                      className="relative aspect-[4/3] w-full overflow-hidden bg-background text-left"
                    >
                      {asset.thumb_url ? (
                        <img
                          src={asset.thumb_url}
                          alt={asset.name}
                          loading="lazy"
                          className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="flex size-full items-center justify-center text-muted-foreground">
                          <ImageIcon className="size-6" aria-hidden="true" />
                        </div>
                      )}
                    </button>
                    {asset.thumb_url && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openAssetLightbox(asset, 0);
                        }}
                        title="Tam ekran yakınlaştır"
                        aria-label={`Yakınlaştır: ${asset.name}`}
                        className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full border border-white/20 bg-black/75 text-white opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100 hover:bg-white/25"
                      >
                        <ZoomIn className="size-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedId(asset.id)}
                      className="flex flex-col gap-0.5 p-2.5 text-left"
                    >
                      <div className="truncate text-xs font-medium text-foreground">{asset.name}</div>
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
                        <span className="truncate">@{asset.id}</span>
                        {asset.ref_count > 0 ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-status-ready">
                            <CheckCircle2 className="size-3" aria-hidden="true" />
                            <span>{asset.ref_count} ref</span>
                          </span>
                        ) : (
                          <span className="shrink-0 text-status-working">Referans eksik</span>
                        )}
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </section>

      {/* Sağ Varlık Denetçisi */}
      {selected && (
        <aside
          aria-label="Varlık ayrıntıları"
          className="flex h-full w-[356px] shrink-0 flex-col border-l border-border bg-sidebar"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-medium text-foreground">{selected.name}</h2>
              <p className="font-mono text-[11px] text-muted-foreground">@{selected.id}</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Varlığı sil"
              onClick={handleDeleteAsset}
            >
              <Trash2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </Button>
          </div>

          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-4 p-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="lib-edit-name" className="text-xs text-muted-foreground">
                  Ad
                </Label>
                <Input
                  id="lib-edit-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="h-8 bg-card text-sm"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="lib-edit-desc" className="text-xs text-muted-foreground">
                  Kısa Açıklama
                </Label>
                <Textarea
                  id="lib-edit-desc"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="min-h-16 bg-card text-xs"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="lib-edit-anchor" className="text-xs text-muted-foreground">
                  Kimlik Çıpası (Identity Anchor)
                </Label>
                <Textarea
                  id="lib-edit-anchor"
                  value={editAnchor}
                  onChange={(e) => setEditAnchor(e.target.value)}
                  placeholder="Yüz, kıyafet, malzeme veya mekan sabitleri…"
                  className="min-h-20 bg-card text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="lib-edit-tags" className="text-xs text-muted-foreground">
                    Etiketler
                  </Label>
                  <Input
                    id="lib-edit-tags"
                    value={editTags}
                    onChange={(e) => setEditTags(e.target.value)}
                    placeholder="nordic, oak, clara"
                    className="h-8 bg-card text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="lib-edit-trigger" className="text-xs text-muted-foreground">
                    LoRA Trigger
                  </Label>
                  <Input
                    id="lib-edit-trigger"
                    value={editTrigger}
                    onChange={(e) => setEditTrigger(e.target.value)}
                    placeholder="Opsiyonel"
                    className="h-8 bg-card font-mono text-xs"
                  />
                </div>
              </div>

              <Button type="button" size="sm" disabled={saving} onClick={handleSaveAsset}>
                {saving ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="size-3.5" aria-hidden="true" />
                )}
                <span>Değişiklikleri Kaydet</span>
              </Button>

              {/* Soul ID (Turnaround Sheet & LoRA Kiti) */}
              {(selected.category === "characters" || selected.category === "products") && (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                      <Fingerprint className="size-3.5" aria-hidden="true" />
                      <span>Soul ID Kimlik Kilidi</span>
                    </span>
                    {selected.soul_identity?.lora_file && (
                      <span className="font-mono text-[10px] text-status-ready">LoRA Bağlı</span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Tek referanstan 4 açılı Turnaround Sheet projesi kurun veya Colab A100 LoRA eğitim kiti hazırlayın (0 CU).
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={soulBusy !== null || selected.ref_count === 0}
                      onClick={handleSoulTurnaround}
                    >
                      {soulBusy === "turnaround" ? (
                        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <Layers className="size-3" aria-hidden="true" />
                      )}
                      <span>Turnaround Kur</span>
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={soulBusy !== null || !selected.soul_identity?.turnaround_project}
                      onClick={handleSoulImport}
                    >
                      {soulBusy === "import" ? (
                        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw className="size-3" aria-hidden="true" />
                      )}
                      <span>Açıları Aktar</span>
                    </Button>
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    disabled={soulBusy !== null || selected.ref_count < 2}
                    onClick={handleSoulLoraKit}
                  >
                    {soulBusy === "lora" ? (
                      <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="size-3" aria-hidden="true" />
                    )}
                    <span>LoRA Eğitim Kiti Hazırla (0 CU)</span>
                  </Button>
                </div>
              )}

              {/* Referans Dosyaları — Sürükle-Bırak ve Lightbox Zoom Destekli */}
              <div
                onDragOver={(e) => {
                  if (!isMediaDragEvent(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                  if (!refDropHover) setRefDropHover(true);
                }}
                onDragLeave={() => setRefDropHover(false)}
                onDrop={handleDropIntoRefs}
                className={cn(
                  "flex flex-col gap-2.5 rounded-lg border border-transparent border-t-border pt-4 transition-all",
                  refDropHover && "studio-drop-active bg-accent/30 p-2",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-foreground">
                    Referans Görselleri ({selected.references.length})
                  </span>
                  <input
                    ref={uploadRef}
                    type="file"
                    accept="image/*,video/*"
                    className="hidden"
                    onChange={(e) => handleUploadRef(e.target.files?.[0])}
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={uploading}
                    onClick={() => uploadRef.current?.click()}
                  >
                    {uploading ? (
                      <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Upload className="size-3" aria-hidden="true" />
                    )}
                    <span>Görsel Yükle</span>
                  </Button>
                </div>

                {selected.references.length === 0 ? (
                  <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                    Henüz referans görseli yok — buraya dosya sürükleyip bırakabilirsiniz.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {selected.references.map((r, rIdx) => {
                      const isDef = selected.default_ref_id === r.id;
                      const refMedia: LightboxMediaItem | null = r.url
                        ? {
                            url: r.url,
                            kind: r.kind === "video" ? "video" : "image",
                            title: `${selected.name} · ${r.slot || r.file}`,
                            subtitle: `@${selected.id}`,
                            dimensions: r.width && r.height ? `${r.width}×${r.height}` : undefined,
                          }
                        : null;
                      return (
                        <div
                          key={r.id}
                          draggable={Boolean(r.url)}
                          onDragStart={(e) => {
                            if (!r.url) return;
                            setDragMedia(e, {
                              source: "library",
                              assetId: selected.id,
                              refId: r.id,
                              label: `${selected.name} (${r.slot || r.file})`,
                              url: r.url,
                              handle: `@${selected.id}`,
                              mediaKind: r.kind === "video" ? "video" : "image",
                            });
                          }}
                          className="flex flex-col gap-2 rounded-lg border border-border bg-card p-2 transition-colors hover:border-input"
                        >
                          <div className="flex items-center gap-2.5">
                            {r.url ? (
                              <button
                                type="button"
                                onClick={() => openAssetLightbox(selected, rIdx)}
                                title="Tam ekran yakınlaştırıp incele"
                                className="group/thumb relative size-12 shrink-0 overflow-hidden rounded border border-border"
                              >
                                <img
                                  src={r.url}
                                  alt={r.caption || r.slot}
                                  className="size-full object-cover"
                                />
                                <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover/thumb:opacity-100">
                                  <ZoomIn className="size-3.5 text-white" />
                                </span>
                              </button>
                            ) : (
                              <div className="size-12 shrink-0 rounded bg-muted" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-medium text-foreground">
                                {r.slot || r.file}
                              </div>
                              <div className="font-mono text-[10px] tabular-nums text-muted-foreground">
                                {r.width && r.height ? `${r.width}×${r.height}` : r.kind}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-1">
                            <div className="flex flex-wrap items-center gap-1">
                              <Button
                                type="button"
                                size="xs"
                                variant={isDef ? "secondary" : "ghost"}
                                onClick={() => handleSetDefaultRef(r.id)}
                              >
                                <Star className="size-3" aria-hidden="true" />
                                <span>{isDef ? "Varsayılan" : "Varsayılan"}</span>
                              </Button>
                              {refMedia && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="ghost"
                                  title="Karşılaştır A yuvasına gönder"
                                  onClick={() => sendToCompare("A", refMedia, false)}
                                >
                                  <Columns2 className="size-3" />
                                  <span>A</span>
                                </Button>
                              )}
                              {activeProject && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  onClick={() => handleSendToProject(r.id)}
                                >
                                  <Send className="size-3" aria-hidden="true" />
                                  <span>Projeye</span>
                                </Button>
                              )}
                            </div>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label="Referansı sil"
                              onClick={() => handleDeleteRef(r.id)}
                            >
                              <Trash2 className="size-3 text-muted-foreground" aria-hidden="true" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </ScrollArea>
        </aside>
      )}

      {/* Yeni Varlık Diyaloğu */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Yeni Kütüphane Varlığı</DialogTitle>
            <DialogDescription>
              Projeler arasında tekrar kullanılacak kalıcı bir karakter, ürün veya mekan ekleyin.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="lib-new-cat">Kategori</Label>
              <Select value={newCat} onValueChange={(v) => setNewCat(v as LibraryCategoryId)}>
                <SelectTrigger id="lib-new-cat" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="lib-new-name">Ad</Label>
              <Input
                id="lib-new-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Örn: Clara Lindqvist"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="lib-new-desc">Açıklama</Label>
              <Textarea
                id="lib-new-desc"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Kısa görsel not…"
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setNewOpen(false)}>
              Vazgeç
            </Button>
            <Button type="button" disabled={creating || !newName.trim()} onClick={handleCreateAsset}>
              {creating && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              <span>Oluştur</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title="Varlığı Sil"
        description={
          selected
            ? `"${selected.name}" (@${selected.id}) varlığı ve tüm referans görselleri kütüphaneden kaldırılacak.`
            : ""
        }
        confirmLabel="Sil"
        destructive
        busy={deletingAsset}
        onConfirm={confirmDeleteAsset}
      />
    </div>
  );
}
