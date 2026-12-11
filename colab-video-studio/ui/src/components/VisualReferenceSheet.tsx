import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Library,
  Loader2,
  Plus,
  Search,
  Upload,
  ZoomIn,
} from "lucide-react";
import { api, LibraryAsset, LibraryRef, ProjectDetail } from "@/api";
import { HalfSheetTab, StudioHalfSheet } from "@/components/StudioHalfSheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LightboxMediaItem, useStudio } from "@/context/StudioContext";
import { cn } from "@/lib/utils";

type RefTabId = "library" | "project" | "upload";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: ProjectDetail;
  targetLabel: string;
  /** True when picking a single slot (like Yerleşim Karesi <ref_image_0> or Video İlk Kare) so selecting closes or highlights clearly */
  singleSelect?: boolean;
  allowVideo?: boolean;
  currentPaths?: string[];
  onPickProjectPath: (relPath: string, label: string) => void;
  onRefreshAssets: () => Promise<void>;
  uploadFolder?: "references" | "keyframes" | "control";
};

const CAT_FILTERS = [
  { id: "all", label: "Tümü" },
  { id: "environments", label: "Mekan & Oda" },
  { id: "characters", label: "Karakter" },
  { id: "products", label: "Puzzle & Ürün" },
  { id: "props", label: "Aksesuar" },
];

export function VisualReferenceSheet({
  open,
  onOpenChange,
  detail,
  targetLabel,
  singleSelect = false,
  allowVideo = false,
  currentPaths = [],
  onPickProjectPath,
  onRefreshAssets,
  uploadFolder = "references",
}: Props) {
  const { notify, openLightbox } = useStudio();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<RefTabId>("library");
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const [assets, setAssets] = useState<LibraryAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedAssetId, setExpandedAssetId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    api
      .library({})
      .then((res) => {
        if (alive) setAssets(res.assets ?? []);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  const projectFiles = useMemo(() => {
    const out: { path: string; name: string; url: string; kind: "image" | "video" }[] = [];
    const seen = new Set<string>();
    const pushList = (list: { path: string; name: string; url: string }[] | undefined, k: "image" | "video") => {
      for (const item of list ?? []) {
        if (!seen.has(item.path)) {
          seen.add(item.path);
          out.push({ ...item, kind: k });
        }
      }
    };
    if (allowVideo && uploadFolder === "control") {
      pushList(detail.assets.control, "video");
      pushList(detail.assets.blender_videos, "video");
    } else {
      pushList(detail.assets.references, "image");
      pushList(detail.assets.keyframes, "image");
      pushList(detail.assets.designs, "image");
      if (allowVideo) {
        pushList(detail.assets.control, "video");
      }
    }
    const term = q.trim().toLowerCase();
    if (!term) return out;
    return out.filter((f) => f.name.toLowerCase().includes(term) || f.path.toLowerCase().includes(term));
  }, [detail.assets, allowVideo, uploadFolder, q]);

  const filteredAssets = useMemo(() => {
    const term = q.trim().toLowerCase();
    return assets.filter((a) => {
      if (a.image_count === 0) return false;
      if (cat !== "all" && a.category !== cat) return false;
      if (!term) return true;
      const handle = String((a.visual_characteristics?.extra as Record<string, string> | undefined)?.handle ?? "");
      return `${a.name} ${a.id} ${handle} ${(a.tags ?? []).join(" ")}`.toLowerCase().includes(term);
    });
  }, [assets, cat, q]);

  const handleAttachLibraryRef = async (asset: LibraryAsset, ref: LibraryRef) => {
    setBusyKey(`${asset.id}:${ref.id}`);
    try {
      const destKind = ref.kind === "video" ? "control" : uploadFolder === "control" ? "keyframes" : uploadFolder;
      const copied = await api.libraryUseInProject(asset.id, ref.id, detail.name, destKind);
      await onRefreshAssets();
      onPickProjectPath(copied.path, `${asset.name} (${ref.slot || ref.file})`);
      if (singleSelect) {
        onOpenChange(false);
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Referans bağlanamadı.", "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      for (const f of Array.from(files)) {
        const isVid = f.type.startsWith("video/") || /\.(mp4|mov|webm)$/i.test(f.name);
        const dest = isVid ? "control" : uploadFolder === "control" ? "keyframes" : uploadFolder;
        const uploaded = await api.upload(detail.name, dest, f);
        onPickProjectPath(uploaded.path, uploaded.name);
        if (singleSelect) break;
      }
      await onRefreshAssets();
      if (singleSelect) onOpenChange(false);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Dosya yüklenemedi.", "error");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const tabs: HalfSheetTab[] = [
    {
      id: "library",
      label: "Kütüphane & Açılar",
      badge: filteredAssets.length,
      icon: <Library className="size-3" />,
    },
    {
      id: "project",
      label: "Proje Medyası",
      badge: projectFiles.length,
      icon: <FolderOpen className="size-3" />,
    },
    {
      id: "upload",
      label: "Yükle",
      icon: <Upload className="size-3" />,
    },
  ];

  return (
    <StudioHalfSheet
      open={open}
      onOpenChange={onOpenChange}
      title={targetLabel}
      icon={<Layers className="size-4 text-primary" />}
      tabs={tabs}
      activeTab={tab}
      onTabChange={(id) => setTab(id as RefTabId)}
      widthClass="w-[min(520px,calc(100vw-24px))]"
    >
      {/* Arama ve Kategori Filtresi */}
      {tab !== "upload" && (
        <div className="mb-3 flex flex-col gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Ara…"
              className="h-8 bg-card pl-8 text-xs"
            />
          </div>

          {tab === "library" && (
            <div className="flex flex-wrap gap-1">
              {CAT_FILTERS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCat(c.id)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-all active:scale-[0.96]",
                    cat === c.id
                      ? "border-primary bg-accent text-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SEKME 1: KÜTÜPHANE + ÇOKLU AÇI SEÇİCİ */}
      {tab === "library" && (
        <>
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              <span>Kütüphane yükleniyor…</span>
            </div>
          ) : filteredAssets.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              Eşleşen görsel varlık bulunamadı.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {filteredAssets.map((a) => {
                const imageRefs = a.references.filter(
                  (r) => r.url && (r.kind === "image" || (allowVideo && r.kind === "video")),
                );
                const defRef =
                  imageRefs.find((r) => r.id === a.default_ref_id) ?? imageRefs[0];
                const thumb = a.thumb_url || defRef?.url || null;
                const handle = String(
                  (a.visual_characteristics?.extra as Record<string, string> | undefined)?.handle ??
                    `@${a.id}`,
                );
                const expanded = expandedAssetId === a.id;
                const isBusy = busyKey?.startsWith(`${a.id}:`);

                return (
                  <div
                    key={a.id}
                    className={cn(
                      "flex flex-col overflow-hidden rounded-xl border bg-card transition-all",
                      expanded ? "col-span-2 border-primary/70 shadow-lg" : "border-border hover:border-input",
                    )}
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={a.name}
                          loading="lazy"
                          className="size-full object-cover"
                        />
                      ) : (
                        <div className="flex size-full items-center justify-center text-muted-foreground">
                          <ImageIcon className="size-5" />
                        </div>
                      )}
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />

                      <span className="absolute top-1.5 left-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] text-white/90 backdrop-blur-sm">
                        {handle}
                      </span>

                      <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                        {imageRefs.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const gallery: LightboxMediaItem[] = imageRefs.map((r) => ({
                                url: r.url!,
                                kind: r.kind === "video" ? "video" : "image",
                                title: `${a.name} · ${r.slot || r.file}`,
                                subtitle: handle,
                              }));
                              openLightbox(gallery, 0);
                            }}
                            title="Tam ekran incele"
                            className="flex size-6 items-center justify-center rounded-md bg-black/75 text-white hover:bg-white/25"
                          >
                            <ZoomIn className="size-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="absolute right-2 bottom-1.5 left-2 flex items-end justify-between gap-1.5">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-white">{a.name}</div>
                          <div className="text-[10px] text-white/75">{imageRefs.length} açı / referans</div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {imageRefs.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setExpandedAssetId(expanded ? null : a.id)}
                              className="rounded-md border border-white/20 bg-black/75 px-2 py-1 text-[10px] font-medium text-white backdrop-blur-sm hover:bg-white/20"
                            >
                              {expanded ? "Açıları Gizle" : `Açı Seç (${imageRefs.length})`}
                            </button>
                          )}
                          {defRef && (
                            <Button
                              type="button"
                              size="xs"
                              disabled={Boolean(isBusy)}
                              onClick={() => handleAttachLibraryRef(a, defRef)}
                              className="h-6 gap-1 px-2 text-[10px]"
                            >
                              {isBusy ? <Loader2 className="size-3 animate-spin" /> : <Plus className="size-3" />}
                              <span>Seç</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Çoklu Açı / Slot Seçici Şeridi */}
                    <div className="studio-accordion" data-open={expanded ? "true" : "false"}>
                      <div className="studio-accordion-inner">
                        <div className="grid grid-cols-3 gap-2 border-t border-border bg-background/80 p-2.5">
                          {imageRefs.map((r) => {
                            const refBusy = busyKey === `${a.id}:${r.id}`;
                            return (
                              <button
                                key={r.id}
                                type="button"
                                disabled={refBusy}
                                onClick={() => handleAttachLibraryRef(a, r)}
                                className="studio-card-interactive group relative flex flex-col overflow-hidden rounded-lg border border-border bg-card text-left hover:border-primary"
                              >
                                <div className="relative aspect-[4/3] w-full overflow-hidden bg-black">
                                  {r.url && (
                                    <img
                                      src={r.url}
                                      alt={r.slot || r.file}
                                      loading="lazy"
                                      className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
                                    />
                                  )}
                                  {refBusy && (
                                    <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                                      <Loader2 className="size-4 animate-spin text-white" />
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                                  <span className="truncate font-mono text-[10px] font-medium text-foreground">
                                    {r.slot || r.file}
                                  </span>
                                  <Plus className="size-3 shrink-0 text-primary" />
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* SEKME 2: PROJE MEDYASI */}
      {tab === "project" && (
        <>
          {projectFiles.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              Bu projede henüz kayıtlı görsel/medya yok.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {projectFiles.map((f) => {
                const selected = currentPaths.includes(f.path);
                return (
                  <div
                    key={f.path}
                    className={cn(
                      "studio-card-interactive group relative flex flex-col overflow-hidden rounded-xl border bg-card",
                      selected ? "border-primary ring-2 ring-primary/35" : "border-border hover:border-input",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onPickProjectPath(f.path, f.name);
                        if (singleSelect) onOpenChange(false);
                      }}
                      className="relative aspect-[16/10] w-full overflow-hidden bg-black text-left"
                    >
                      {f.kind === "video" ? (
                        <video src={f.url} muted className="size-full object-cover" />
                      ) : (
                        <img
                          src={f.url}
                          alt={f.name}
                          loading="lazy"
                          className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      )}
                      {selected && (
                        <span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md">
                          <Check className="size-3 stroke-[2.5]" />
                        </span>
                      )}
                    </button>
                    <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
                      <span className="truncate font-mono text-[11px] text-foreground" title={f.path}>
                        {f.name}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          openLightbox(
                            [{ url: f.url, kind: f.kind, title: f.name, project: detail.name, relPath: f.path }],
                            0,
                          )
                        }
                        title="Yakınlaştır"
                        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <ZoomIn className="size-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* SEKME 3: BİLGİSAYARDAN YÜKLE */}
      {tab === "upload" && (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-border bg-card/60 px-6 py-12 text-center">
          <input
            ref={fileInputRef}
            type="file"
            multiple={!singleSelect}
            accept={allowVideo ? "image/*,video/*" : "image/*"}
            className="hidden"
            onChange={(e) => handleUploadFiles(e.target.files)}
          />
          <span className="flex size-12 items-center justify-center rounded-2xl border border-border bg-background text-primary">
            {uploading ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />}
          </span>
          <div>
            <p className="text-xs font-semibold text-foreground">
              Bilgisayardan Görsel{allowVideo ? " veya Video" : ""} Seçin
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              PNG, JPG, WebP dosyaları proje klasörüne kopyalanır ve doğrudan {targetLabel} alanına bağlanır.
            </p>
          </div>
          <Button type="button" size="sm" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
            <Upload className="size-3.5" />
            <span>Dosya Seç</span>
          </Button>
        </div>
      )}
    </StudioHalfSheet>
  );
}
