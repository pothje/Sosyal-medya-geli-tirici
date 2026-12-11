import { useMemo, useState } from "react";
import {
  Archive,
  Check,
  ChevronDown,
  Copy,
  Film,
  FolderInput,
  Image as ImageIcon,
  LayoutGrid,
  Plus,
  Search,
} from "lucide-react";
import { ProjectDetail, ProjectSummary } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { humanizeProjectName } from "@/lib/labels";
import { cn } from "@/lib/utils";

function completionOf(p: ProjectSummary) {
  const totalPhotos = p.photos ?? 0;
  const readyPhotos = p.ready_photos ?? Math.max(0, totalPhotos - (p.pending_photos ?? 0));
  const totalShots = p.shots ?? 0;
  const readyShots = p.rendered ?? 0;
  const total = totalPhotos + totalShots;
  const done = readyPhotos + readyShots;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return { total, done, pct };
}

function ProjectThumbMosaic({
  project,
  className,
}: {
  project: ProjectSummary | undefined;
  className?: string;
}) {
  const thumbs = useMemo(() => {
    if (!project) return [];
    const list = project.thumbs?.length ? project.thumbs : project.thumb ? [project.thumb] : [];
    return list.filter(Boolean);
  }, [project]);

  if (thumbs.length >= 4) {
    return (
      <div className={cn("grid grid-cols-2 grid-rows-2 gap-px overflow-hidden bg-black", className)}>
        {thumbs.slice(0, 4).map((u, i) => (
          <img key={i} src={u} alt="" loading="lazy" className="size-full object-cover" />
        ))}
      </div>
    );
  }

  if (thumbs.length >= 2) {
    return (
      <div className={cn("grid grid-cols-2 gap-px overflow-hidden bg-black", className)}>
        {thumbs.slice(0, 2).map((u, i) => (
          <img key={i} src={u} alt="" loading="lazy" className="size-full object-cover" />
        ))}
      </div>
    );
  }

  if (thumbs.length === 1) {
    return (
      <div className={cn("overflow-hidden bg-black", className)}>
        <img src={thumbs[0]} alt="" loading="lazy" className="size-full object-cover" />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex items-center justify-center overflow-hidden bg-muted/60 text-muted-foreground",
        className,
      )}
    >
      {project?.photo_only ? <ImageIcon className="size-4" /> : <Film className="size-4" />}
    </div>
  );
}

type Props = {
  projects: ProjectSummary[];
  activeProject: string;
  detail: ProjectDetail | null;
  onSelectProject: (name: string) => void;
  onOpenGallery: () => void;
  onNewProject: () => void;
  onImportFolder: () => void;
  onDuplicateActive: () => void;
  onArchiveActive: () => void;
};

export function VisualProjectSwitcher({
  projects,
  activeProject,
  detail,
  onSelectProject,
  onOpenGallery,
  onNewProject,
  onImportFolder,
  onDuplicateActive,
  onArchiveActive,
}: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  const currentSummary = useMemo(
    () => projects.find((p) => p.name === activeProject),
    [projects, activeProject],
  );

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return projects;
    return projects.filter((p) => {
      const hay = `${p.name} ${humanizeProjectName(p.name)} ${p.model ?? ""} ${p.model_label ?? ""}`.toLowerCase();
      return hay.includes(term);
    });
  }, [projects, q]);

  const curComp = currentSummary ? completionOf(currentSummary) : null;
  const friendlyTitle = activeProject ? humanizeProjectName(activeProject) : "Proje Seçin";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Aktif projeyi değiştir"
          className={cn(
            "studio-card-interactive group flex w-full items-center gap-2.5 rounded-xl border bg-card/90 p-2 text-left",
            open
              ? "border-primary ring-2 ring-primary/30"
              : "border-border/80 hover:border-input hover:bg-card",
          )}
        >
          <ProjectThumbMosaic
            project={currentSummary}
            className="size-10 shrink-0 rounded-lg border border-white/10"
          />

          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-foreground">{friendlyTitle}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              {curComp && curComp.total > 0 ? (
                <span>
                  {curComp.done}/{curComp.total} sahne hazır
                </span>
              ) : (
                <span className="truncate">{detail?.photo_model?.name || "Boş proje"}</span>
              )}
            </div>
          </div>

          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:text-foreground",
              open && "rotate-180 text-foreground",
            )}
          />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        sideOffset={8}
        className="studio-pop-enter z-50 flex w-[min(420px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-white/14 bg-popover/95 p-0 text-popover-foreground shadow-[0_24px_64px_oklch(0_0_0/75%)] backdrop-blur-2xl"
      >
        {/* Başlık + Yeni Proje + Arama */}
        <div className="flex flex-col gap-2 border-b border-border/80 bg-sidebar/80 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">Projelerim</span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  setOpen(false);
                  onOpenGallery();
                }}
                className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
              >
                <LayoutGrid className="size-3" />
                <span>Tümünü Gör</span>
              </Button>
              <Button
                type="button"
                size="xs"
                onClick={() => {
                  setOpen(false);
                  onNewProject();
                }}
                className="h-6 gap-1 px-2 text-[11px]"
              >
                <Plus className="size-3" />
                <span>Yeni</span>
              </Button>
            </div>
          </div>

          {projects.length > 3 && (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Proje ara…"
                className="h-8 bg-card pl-8 text-xs"
              />
            </div>
          )}
        </div>

        {/* Okunaklı, Ferah Yatay Proje Listesi */}
        <div className="flex max-h-[360px] flex-col gap-1 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">Proje bulunamadı.</div>
          ) : (
            filtered.map((p) => {
              const active = p.name === activeProject;
              const comp = completionOf(p);
              return (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => {
                    onSelectProject(p.name);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border p-2 text-left transition-all",
                    active
                      ? "border-primary/70 bg-accent text-foreground"
                      : "border-transparent hover:bg-muted/60",
                  )}
                >
                  <ProjectThumbMosaic
                    project={p}
                    className="h-12 w-16 shrink-0 rounded-lg border border-border/80"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-foreground">
                      {humanizeProjectName(p.name)}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{p.model_label || p.model || "Stüdyo"}</span>
                      <span>·</span>
                      <span>
                        {comp.done}/{comp.total} hazır
                      </span>
                    </div>
                  </div>

                  {active && (
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Check className="size-3 stroke-[2.5]" />
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Alt İşlemler */}
        <div className="flex items-center justify-between border-t border-border/80 bg-sidebar/80 px-3 py-2">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              setOpen(false);
              onImportFolder();
            }}
            className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <FolderInput className="size-3" />
            <span>Klasör Aç</span>
          </Button>

          {detail?.project && (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => {
                  setOpen(false);
                  onDuplicateActive();
                }}
                className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
              >
                <Copy className="size-3" />
                <span>Çoğalt</span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => {
                  setOpen(false);
                  onArchiveActive();
                }}
                className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-status-error"
              >
                <Archive className="size-3" />
                <span>Arşivle</span>
              </Button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
