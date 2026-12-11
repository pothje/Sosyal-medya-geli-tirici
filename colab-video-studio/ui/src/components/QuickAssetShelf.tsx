import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, GripVertical, Image as ImageIcon, Layers, Loader2, Plus, Search, ZoomIn } from "lucide-react";
import { api, LibraryAsset, ProjectDetail } from "@/api";
import { Input } from "@/components/ui/input";
import { LightboxMediaItem, useStudio } from "@/context/StudioContext";
import { setDragMedia } from "@/lib/dnd";
import { cn } from "@/lib/utils";

type Props = {
  detail: ProjectDetail;
  onQuickAttachLibrary?: (asset: LibraryAsset) => void;
  onQuickAttachProjectFile?: (relPath: string, name: string) => void;
};

export function QuickAssetShelf({ detail, onQuickAttachLibrary, onQuickAttachProjectFile }: Props) {
  const { openLightbox } = useStudio();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"library" | "project">("library");
  const [cat, setCat] = useState<string>("all");
  const [q, setQ] = useState("");
  const [assets, setAssets] = useState<LibraryAsset[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || tab !== "library" || assets.length > 0) return;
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
  }, [open, tab, assets.length]);

  const filteredAssets = useMemo(() => {
    const term = q.trim().toLowerCase();
    return assets.filter((a) => {
      if (cat !== "all" && a.category !== cat) return false;
      if (!term) return true;
      const handle = String((a.visual_characteristics?.extra as Record<string, string> | undefined)?.handle ?? "");
      return `${a.name} ${a.id} ${handle} ${(a.tags ?? []).join(" ")}`.toLowerCase().includes(term);
    });
  }, [assets, cat, q]);

  const projectFiles = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = [
      ...(detail.assets.keyframes ?? []),
      ...(detail.assets.references ?? []),
      ...(detail.assets.designs ?? []),
    ];
    if (!term) return list;
    return list.filter((f) => f.name.toLowerCase().includes(term));
  }, [detail.assets, q]);

  return (
    <div className="shrink-0 border-t border-border bg-sidebar/95">
      {/* Cekmece Basligi */}
      <div className="flex h-9 items-center justify-between gap-2 px-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <Layers className="size-3.5" />
          <span>Medya Çekmecesi</span>
          {open ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
        </button>

        {open && (
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-0.5 rounded bg-muted p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setTab("library")}
                className={cn(
                  "rounded px-2 py-0.5 font-medium",
                  tab === "library" ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                Kütüphane ({assets.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("project")}
                className={cn(
                  "rounded px-2 py-0.5 font-medium",
                  tab === "project" ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                Proje Dosyaları ({projectFiles.length})
              </button>
            </div>

            {tab === "library" && (
              <div className="hidden items-center gap-0.5 text-[10px] lg:flex">
                {[
                  ["all", "Tümü"],
                  ["characters", "Karakter"],
                  ["environments", "Mekan"],
                  ["products", "Ürün"],
                  ["props", "Aksesuar"],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCat(id)}
                    className={cn(
                      "rounded px-1.5 py-0.5 transition-colors",
                      cat === id ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <div className="relative w-40">
              <Search className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Ara…"
                className="h-6 bg-card pl-6 text-[11px]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Yatay Suruklenebilir Film Seridi (Akıcı Akordeon Açılış) */}
      <div className="studio-accordion" data-open={open ? "true" : "false"}>
        <div className="studio-accordion-inner">
          <div className="flex h-32 items-center gap-2 overflow-x-auto border-t border-border/60 bg-background/70 px-3 py-2">
          {tab === "library" ? (
            loading ? (
              <div className="flex w-full items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                <span>Kütüphane yükleniyor…</span>
              </div>
            ) : filteredAssets.length === 0 ? (
              <div className="w-full text-center text-xs text-muted-foreground">Eşleşen varlık yok.</div>
            ) : (
              filteredAssets.map((a) => {
                const defRef = a.references.find((r) => r.id === a.default_ref_id) ?? a.references.find((r) => r.url);
                const handle = String((a.visual_characteristics?.extra as Record<string, string> | undefined)?.handle ?? `@${a.id}`);
                const thumb = a.thumb_url || defRef?.url || null;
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
                    className="group relative flex h-full w-32 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card transition-colors hover:border-primary/70"
                  >
                    <div className="relative flex-1 overflow-hidden bg-black">
                      {thumb ? (
                        <img src={thumb} alt={a.name} className="size-full object-cover" />
                      ) : (
                        <div className="flex size-full items-center justify-center text-muted-foreground">
                          <ImageIcon className="size-4" />
                        </div>
                      )}
                      <span className="pointer-events-none absolute top-1 left-1 rounded bg-black/70 p-0.5 text-white/75 opacity-0 group-hover:opacity-100">
                        <GripVertical className="size-3" />
                      </span>
                      <div className="absolute top-1 right-1 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                        {thumb && (
                          <button
                            type="button"
                            onClick={() => {
                              const gallery: LightboxMediaItem[] = a.references
                                .filter((r) => r.url && (r.kind === "image" || r.kind === "video"))
                                .map((r) => ({
                                  url: r.url!,
                                  kind: r.kind === "video" ? "video" : "image",
                                  title: `${a.name} · ${r.slot || r.file}`,
                                  subtitle: handle,
                                }));
                              openLightbox(
                                gallery.length ? gallery : [{ url: thumb, kind: "image", title: a.name, subtitle: handle }],
                                0,
                              );
                            }}
                            title="Yakınlaştır"
                            className="flex size-5 items-center justify-center rounded bg-black/75 text-white hover:bg-white/25"
                          >
                            <ZoomIn className="size-3" />
                          </button>
                        )}
                        {onQuickAttachLibrary && defRef && (
                          <button
                            type="button"
                            onClick={() => onQuickAttachLibrary(a)}
                            title="Aktif kareye referans olarak ekle"
                            className="flex size-5 items-center justify-center rounded bg-primary text-primary-foreground"
                          >
                            <Plus className="size-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="truncate px-1.5 py-1 text-[10px] font-medium text-foreground" title={`${a.name} (${handle})`}>
                      {a.name}
                    </div>
                  </div>
                );
              })
            )
          ) : projectFiles.length === 0 ? (
            <div className="w-full text-center text-xs text-muted-foreground">Proje medyası yok.</div>
          ) : (
            projectFiles.map((f) => (
              <div
                key={f.path}
                draggable
                onDragStart={(e) =>
                  setDragMedia(e, {
                    source: "project",
                    project: detail.name,
                    relPath: f.path,
                    label: f.name,
                    url: f.url,
                    mediaKind: "image",
                  })
                }
                className="group relative flex h-full w-32 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card transition-colors hover:border-primary/70"
              >
                <div className="relative flex-1 overflow-hidden bg-black">
                  <img src={f.url} alt={f.name} className="size-full object-cover" />
                  <div className="absolute top-1 right-1 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() =>
                        openLightbox([{ url: f.url, kind: "image", title: f.name, project: detail.name, relPath: f.path }], 0)
                      }
                      title="Yakınlaştır"
                      className="flex size-5 items-center justify-center rounded bg-black/75 text-white hover:bg-white/25"
                    >
                      <ZoomIn className="size-3" />
                    </button>
                    {onQuickAttachProjectFile && (
                      <button
                        type="button"
                        onClick={() => onQuickAttachProjectFile(f.path, f.name)}
                        title="Referans ekle"
                        className="flex size-5 items-center justify-center rounded bg-primary text-primary-foreground"
                      >
                        <Plus className="size-3" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="truncate px-1.5 py-1 font-mono text-[10px] text-foreground" title={f.name}>
                  {f.name}
                </div>
              </div>
            ))
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
