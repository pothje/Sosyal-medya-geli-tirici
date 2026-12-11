import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ExternalLink,
  FolderOpen,
  Image as ImageIcon,
  Library,
  Loader2,
  Plus,
  Search,
  Upload,
  X,
  ZoomIn,
} from "lucide-react";
import { api, LibraryAsset, LibraryRef, ProjectDetail } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { LightboxMediaItem, useStudio } from "@/context/StudioContext";
import { setDragMedia } from "@/lib/dnd";
import { CATEGORY_FRIENDLY, humanizeSlotName } from "@/lib/labels";
import { cn } from "@/lib/utils";

const CAT_PILLS = [
  { id: "all", label: "Tümü" },
  { id: "environments", label: "Mekanlar" },
  { id: "characters", label: "Karakterler" },
  { id: "products", label: "Ürünler" },
  { id: "props", label: "Aksesuar" },
];

type PoolTab = "library" | "project" | "upload";

type Props = {
  open: boolean;
  detail: ProjectDetail | null;
  onClose: () => void;
  onAttachRefToActive: (asset: LibraryAsset, ref: LibraryRef) => Promise<void>;
  onCreateItemFromRef: (asset: LibraryAsset, ref: LibraryRef) => Promise<void>;
  onAttachProjectFile: (relPath: string, name: string) => void;
  onRefreshAssets: () => Promise<void>;
};

/**
 * StudioLeftLibrary (Birleşik Sol Medya & Kütüphane Havuzu)
 * Alttaki mükerrer medya çekmecesinin de yerini alır:
 * 1) Kütüphane (insan dostu isimler, temiz açı seçimi, tek tıkla ekle veya tut-sürükle)
 * 2) Proje Dosyaları
 * 3) Bilgisayardan Yükle
 */
export function StudioLeftLibrary({
  open,
  detail,
  onClose,
  onAttachRefToActive,
  onCreateItemFromRef,
  onAttachProjectFile,
  onRefreshAssets,
}: Props) {
  const { openLightbox, setSection, notify } = useStudio();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [poolTab, setPoolTab] = useState<PoolTab>("library");
  const [assets, setAssets] = useState<LibraryAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open || poolTab !== "library") return;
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
  }, [open, poolTab]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return assets.filter((a) => {
      const validRefs = a.references.filter(
        (r) => r.url && (r.kind === "image" || r.kind === "video"),
      );
      if (validRefs.length === 0) return false;
      if (cat !== "all" && a.category !== cat) return false;
      if (!term) return true;
      const handle = String(
        (a.visual_characteristics?.extra as Record<string, string> | undefined)?.handle ?? "",
      );
      return `${a.name} ${a.id} ${handle} ${(a.tags ?? []).join(" ")}`.toLowerCase().includes(term);
    });
  }, [assets, cat, q]);

  const projectFiles = useMemo(() => {
    if (!detail) return [];
    const term = q.trim().toLowerCase();
    const seen = new Set<string>();
    const list: { path: string; name: string; url: string }[] = [];
    for (const group of [detail.assets.references, detail.assets.keyframes, detail.assets.designs]) {
      for (const f of group ?? []) {
        if (!seen.has(f.path)) {
          seen.add(f.path);
          list.push(f);
        }
      }
    }
    if (!term) return list;
    return list.filter((f) => f.name.toLowerCase().includes(term));
  }, [detail, q]);

  if (!open) return null;

  const runQuickAttach = async (asset: LibraryAsset, ref: LibraryRef, asNewItem = false) => {
    const k = `${asset.id}:${ref.id}:${asNewItem ? "new" : "att"}`;
    setBusyKey(k);
    try {
      if (asNewItem) {
        await onCreateItemFromRef(asset, ref);
      } else {
        await onAttachRefToActive(asset, ref);
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || !files.length || !detail) return;
    setUploading(true);
    try {
      for (const f of Array.from(files)) {
        const isVid = f.type.startsWith("video/") || /\.(mp4|mov|webm)$/i.test(f.name);
        const up = await api.upload(detail.name, isVid ? "control" : "references", f);
        onAttachProjectFile(up.path, up.name);
      }
      await onRefreshAssets();
      setPoolTab("project");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Dosya yüklenemedi.", "error");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <aside
      aria-label="Medya ve Kütüphane Havuzu"
      className="studio-left-drawer-enter absolute top-0 bottom-0 left-[296px] z-30 flex h-full w-80 shrink-0 flex-col border-r border-border bg-sidebar/98 shadow-[18px_0_40px_oklch(0_0_0/55%)] backdrop-blur-xl xl:static xl:z-auto xl:shadow-none"
    >
      {/* Üst Sekme Seçici (Kütüphane · Dosyalar · Yükle) */}
      <div className="flex items-center justify-between gap-1.5 border-b border-border px-2.5 py-2">
        <div className="flex flex-1 items-center gap-0.5 rounded-xl border border-white/[0.08] bg-black/45 p-0.5 text-[11px] shadow-[inset_0_1px_2px_rgba(0,0,0,0.55)]">
          <button
            type="button"
            onClick={() => setPoolTab("library")}
            className={cn(
              "inline-flex h-6.5 flex-1 items-center justify-center gap-1 rounded-lg border border-transparent px-2 font-medium transition-all",
              poolTab === "library"
                ? "border-white/[0.14] bg-gradient-to-b from-white/[0.14] to-white/[0.06] text-foreground shadow-[0_2px_6px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Library className={cn("size-3", poolTab === "library" && "text-primary")} />
            <span>Kütüphane</span>
          </button>
          <button
            type="button"
            onClick={() => setPoolTab("project")}
            className={cn(
              "inline-flex h-6.5 flex-1 items-center justify-center gap-1 rounded-lg border border-transparent px-2 font-medium transition-all",
              poolTab === "project"
                ? "border-white/[0.14] bg-gradient-to-b from-white/[0.14] to-white/[0.06] text-foreground shadow-[0_2px_6px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <FolderOpen className={cn("size-3", poolTab === "project" && "text-primary")} />
            <span>Dosyalar</span>
          </button>
          <button
            type="button"
            onClick={() => setPoolTab("upload")}
            className={cn(
              "inline-flex h-6.5 items-center justify-center gap-1 rounded-lg border border-transparent px-2 font-medium transition-all",
              poolTab === "upload"
                ? "border-white/[0.14] bg-gradient-to-b from-white/[0.14] to-white/[0.06] text-foreground shadow-[0_2px_6px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)]"
                : "text-muted-foreground hover:text-foreground",
            )}
            title="Bilgisayardan yükle"
          >
            <Upload className={cn("size-3", poolTab === "upload" && "text-primary")} />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {poolTab === "library" && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              title="Tam Kütüphane ekranını aç"
              aria-label="Tam Kütüphane ekranını aç"
              onClick={() => setSection("library")}
            >
              <ExternalLink className="size-3" />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Paneli kapat (Ctrl+B)"
            aria-label="Paneli kapat"
            onClick={onClose}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Arama ve Kategori Filtresi */}
      {poolTab !== "upload" && (
        <div className="flex flex-col gap-2 border-b border-border/80 px-2.5 py-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={poolTab === "library" ? "Oda, karakter veya ürün ara…" : "Dosya ara…"}
              className="h-7.5 bg-card pl-8 text-xs"
            />
          </div>

          {poolTab === "library" && (
            <div className="flex flex-wrap gap-1">
              {CAT_PILLS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCat(c.id)}
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                    cat === c.id
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* İçerik */}
      <ScrollArea className="min-h-0 flex-1">
        {poolTab === "library" ? (
          loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              <span>Yükleniyor…</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">Sonuç bulunamadı.</div>
          ) : (
            <div className="flex flex-col gap-2 p-2.5">
              {filtered.map((a) => {
                const mediaRefs = a.references.filter(
                  (r) => r.url && (r.kind === "image" || r.kind === "video"),
                );
                const defRef =
                  mediaRefs.find((r) => r.id === a.default_ref_id) ?? mediaRefs[0];
                const thumb = a.thumb_url || defRef?.url || null;
                const handle = String(
                  (a.visual_characteristics?.extra as Record<string, string> | undefined)?.handle ??
                    `@${a.id}`,
                );
                const expanded = expandedId === a.id;
                const isAttaching = busyKey === `${a.id}:${defRef?.id}:att`;

                return (
                  <div
                    key={a.id}
                    draggable={Boolean(defRef?.url)}
                    onDragStart={(e) => {
                      if (!defRef?.url) return;
                      setDragMedia(e, {
                        source: "library",
                        assetId: a.id,
                        refId: defRef.id,
                        label: a.name,
                        url: defRef.url,
                        handle,
                        mediaKind: defRef.kind === "video" ? "video" : "image",
                      });
                    }}
                    className={cn(
                      "studio-card-interactive group flex flex-col overflow-hidden rounded-xl border bg-card",
                      expanded
                        ? "border-primary/70 shadow-md"
                        : "cursor-grab border-border hover:border-input active:cursor-grabbing",
                    )}
                  >
                    {/* Ferah Yatay Kart: Sol Önizleme + Sağ Tam Okunaklı İsim & Net Aksiyonlar */}
                    <div className="flex items-center gap-2.5 p-2">
                      <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border border-border/70 bg-black">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={a.name}
                            loading="lazy"
                            className="pointer-events-none size-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex size-full items-center justify-center text-muted-foreground">
                            <ImageIcon className="size-4" />
                          </div>
                        )}
                        {mediaRefs.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const gallery: LightboxMediaItem[] = mediaRefs.map((r) => ({
                                url: r.url!,
                                kind: r.kind === "video" ? "video" : "image",
                                title: `${a.name} · ${humanizeSlotName(r.slot || r.file)}`,
                                subtitle: CATEGORY_FRIENDLY[a.category] ?? a.category,
                              }));
                              openLightbox(gallery, 0);
                            }}
                            title="Büyüt"
                            className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100"
                          >
                            <ZoomIn className="size-4" />
                          </button>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-xs font-medium leading-snug text-foreground">
                          {a.name}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {CATEGORY_FRIENDLY[a.category] ?? a.category}
                          </span>
                          {mediaRefs.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedId(expanded ? null : a.id);
                              }}
                              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                            >
                              <span>{mediaRefs.length} açı</span>
                              <ChevronDown
                                className={cn(
                                  "size-3 transition-transform duration-200",
                                  expanded && "rotate-180 text-foreground",
                                )}
                              />
                            </button>
                          )}
                        </div>
                      </div>

                      {defRef && (
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="secondary"
                          disabled={isAttaching}
                          onClick={(e) => {
                            e.stopPropagation();
                            runQuickAttach(a, defRef, false);
                          }}
                          title="Aktif sahneye ekle"
                          className="shrink-0 rounded-lg"
                        >
                          {isAttaching ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Plus className="size-3.5" />
                          )}
                        </Button>
                      )}
                    </div>

                    {/* Açılır Alt Açılar (Türkçe İsimli & Tek Tek Sürüklenebilir) */}
                    <div className="studio-accordion" data-open={expanded ? "true" : "false"}>
                      <div className="studio-accordion-inner">
                        <div className="flex flex-col gap-2 border-t border-border/80 bg-background/70 p-2">
                          <div className="grid grid-cols-2 gap-1.5">
                            {mediaRefs.map((r) => {
                              const subBusy = busyKey === `${a.id}:${r.id}:att`;
                              const friendlySlot = humanizeSlotName(r.slot || r.file);
                              return (
                                <div
                                  key={r.id}
                                  draggable={Boolean(r.url)}
                                  onDragStart={(e) => {
                                    e.stopPropagation();
                                    if (!r.url) return;
                                    setDragMedia(e, {
                                      source: "library",
                                      assetId: a.id,
                                      refId: r.id,
                                      label: `${a.name} · ${friendlySlot}`,
                                      url: r.url,
                                      handle,
                                      mediaKind: r.kind === "video" ? "video" : "image",
                                    });
                                  }}
                                  className="studio-card-interactive group/sub relative flex cursor-grab flex-col overflow-hidden rounded-lg border border-border bg-card hover:border-primary active:cursor-grabbing"
                                >
                                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                                    {r.url && (
                                      <img
                                        src={r.url}
                                        alt={friendlySlot}
                                        loading="lazy"
                                        className="pointer-events-none size-full object-cover"
                                      />
                                    )}
                                    <button
                                      type="button"
                                      disabled={subBusy}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        runQuickAttach(a, r, false);
                                      }}
                                      title="Bu açıyı sahneye ekle"
                                      className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-md bg-black/75 text-white transition-colors hover:bg-primary hover:text-primary-foreground"
                                    >
                                      {subBusy ? (
                                        <Loader2 className="size-3 animate-spin" />
                                      ) : (
                                        <Plus className="size-3" />
                                      )}
                                    </button>
                                  </div>
                                  <div className="truncate px-2 py-1 text-[10px] font-medium text-foreground">
                                    {friendlySlot}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          {defRef && (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              onClick={() => runQuickAttach(a, defRef, true)}
                              className="w-full text-[11px]"
                            >
                              <Plus className="size-3" />
                              <span>Bu Varlıkla Yeni Sahne Aç</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : poolTab === "project" ? (
          projectFiles.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              Bu projede henüz yüklü dosya yok.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 p-2.5">
              {projectFiles.map((f) => (
                <div
                  key={f.path}
                  draggable
                  onDragStart={(e) => {
                    if (!detail) return;
                    setDragMedia(e, {
                      source: "project",
                      project: detail.name,
                      relPath: f.path,
                      label: f.name,
                      url: f.url,
                      mediaKind: "image",
                    });
                  }}
                  className="studio-card-interactive group relative flex cursor-grab flex-col overflow-hidden rounded-xl border border-border bg-card hover:border-input active:cursor-grabbing"
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                    <img src={f.url} alt={f.name} loading="lazy" className="pointer-events-none size-full object-cover" />
                    <button
                      type="button"
                      onClick={() => onAttachProjectFile(f.path, f.name)}
                      title="Aktif sahneye ekle"
                      className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-md bg-black/75 text-white transition-colors hover:bg-primary hover:text-primary-foreground"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                  <div className="truncate px-2 py-1 text-[10px] text-muted-foreground" title={f.name}>
                    {f.name}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 p-6 text-center">
            <input
              ref={fileRef}
              type="file"
              multiple
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => handleUploadFiles(e.target.files)}
            />
            <div className="flex w-full flex-col items-center gap-2.5 rounded-2xl border-2 border-dashed border-border bg-card/50 px-4 py-10">
              <Upload className="size-6 text-primary" />
              <div className="text-xs font-medium text-foreground">Bilgisayardan Medya Ekle</div>
              <Button
                type="button"
                size="sm"
                disabled={uploading || !detail}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                <span>Dosya Seç</span>
              </Button>
            </div>
          </div>
        )}
      </ScrollArea>
    </aside>
  );
}
