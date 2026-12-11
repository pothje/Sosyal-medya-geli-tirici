import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Columns2,
  Cpu,
  Film,
  FolderOpen,
  Layers,
  LayoutGrid,
  PackageCheck,
  Search,
  SlidersHorizontal,
  Sparkles,
  Wand2,
} from "lucide-react";
import { api, LibraryAsset } from "@/api";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useStudio } from "@/context/StudioContext";
import { cn } from "@/lib/utils";

type ActionItem = {
  id: string;
  group: "Hızlı İşlemler" | "Projeler" | "Kütüphane";
  label: string;
  hint?: string;
  icon: typeof Film;
  run: () => void;
};

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onOpenWizard: () => void;
  onOpenStaging?: () => void;
  onOpenExport?: () => void;
};

export function CommandPalette({
  open,
  onOpenChange,
  onOpenWizard,
  onOpenStaging,
  onOpenExport,
}: Props) {
  const {
    projects,
    openProject,
    setSection,
    setAiOpen,
    setJobsOpen,
    openLightbox,
  } = useStudio();

  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [libAssets, setLibAssets] = useState<LibraryAsset[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
    if (libAssets.length === 0) {
      api
        .library({})
        .then((res) => setLibAssets(res.assets ?? []))
        .catch(() => undefined);
    }
  }, [open]);

  const allItems = useMemo<ActionItem[]>(() => {
    const closeAnd = (fn: () => void) => () => {
      onOpenChange(false);
      fn();
    };

    const actions: ActionItem[] = [
      {
        id: "act-wizard",
        group: "Hızlı İşlemler",
        label: "Sihirbaz & Hazır Stüdyo Şablonları",
        hint: "Puzzle seti, 16 MiniApp, Reels reklam",
        icon: Wand2,
        run: closeAnd(onOpenWizard),
      },
      ...(onOpenStaging
        ? [
            {
              id: "act-staging",
              group: "Hızlı İşlemler" as const,
              label: "2D Masaya Yerleştir & Baskıyı Kilitle",
              hint: "Blender olmadan ürünü odaya yerleştir",
              icon: Layers,
              run: closeAnd(onOpenStaging),
            },
          ]
        : []),
      ...(onOpenExport
        ? [
            {
              id: "act-export",
              group: "Hızlı İşlemler" as const,
              label: "Teslim & Etsy Paketi Hazırla",
              hint: "2000px görsel + video + ZIP (0 CU)",
              icon: PackageCheck,
              run: closeAnd(onOpenExport),
            },
          ]
        : []),
      {
        id: "act-projects",
        group: "Hızlı İşlemler",
        label: "Projeler Vitrinine Git",
        hint: "Ctrl+1",
        icon: LayoutGrid,
        run: closeAnd(() => setSection("projects")),
      },
      {
        id: "act-studio",
        group: "Hızlı İşlemler",
        label: "Stüdyo Sahnesine Git",
        hint: "Ctrl+2",
        icon: Film,
        run: closeAnd(() => setSection("production")),
      },
      {
        id: "act-flow",
        group: "Hızlı İşlemler",
        label: "Üretim Akışı & Proje Süreci (Tam Pencere)",
        hint: "Ctrl+3",
        icon: Activity,
        run: closeAnd(() => setSection("flow")),
      },
      {
        id: "act-compare",
        group: "Hızlı İşlemler",
        label: "Görsel & Video Karşılaştır (A | B)",
        hint: "Ctrl+4",
        icon: Columns2,
        run: closeAnd(() => setSection("compare")),
      },
      {
        id: "act-library",
        group: "Hızlı İşlemler",
        label: "Varlık Kütüphanesini Aç",
        hint: "Ctrl+5",
        icon: FolderOpen,
        run: closeAnd(() => setSection("library")),
      },
      {
        id: "act-ai",
        group: "Hızlı İşlemler",
        label: "AI Yönetmen Panelini Aç",
        hint: "Ctrl+I",
        icon: Sparkles,
        run: closeAnd(() => setAiOpen(true)),
      },
      {
        id: "act-jobs",
        group: "Hızlı İşlemler",
        label: "Hızlı Akış Yan Çekmecesini Aç",
        hint: "Ctrl+J",
        icon: Cpu,
        run: closeAnd(() => setJobsOpen(true)),
      },
      {
        id: "act-settings",
        group: "Hızlı İşlemler",
        label: "Ayarlar (GPU, Hesaplar, AI)",
        hint: "Ctrl+6",
        icon: SlidersHorizontal,
        run: closeAnd(() => setSection("settings")),
      },
    ];

    for (const p of projects) {
      actions.push({
        id: `proj-${p.name}`,
        group: "Projeler",
        label: p.name,
        hint: `${p.model_label || p.model || ""} · ${p.photos ?? 0} foto`,
        icon: Film,
        run: closeAnd(() => openProject(p.name)),
      });
    }

    for (const a of libAssets) {
      actions.push({
        id: `lib-${a.id}`,
        group: "Kütüphane",
        label: a.name,
        hint: `@${a.id}`,
        icon: FolderOpen,
        run: closeAnd(() => {
          if (a.thumb_url) {
            openLightbox(
              [{ url: a.thumb_url, kind: "image", title: a.name, subtitle: `@${a.id}` }],
              0,
            );
          } else {
            setSection("library");
          }
        }),
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 24);
    return actions
      .filter((it) => `${it.label} ${it.hint ?? ""} ${it.group}`.toLowerCase().includes(q))
      .slice(0, 28);
  }, [projects, libAssets, query, onOpenChange, onOpenWizard, onOpenStaging, onOpenExport, openProject, setSection, setAiOpen, setJobsOpen, openLightbox]);

  useEffect(() => {
    if (activeIdx >= allItems.length) setActiveIdx(0);
  }, [allItems.length, activeIdx]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-xl" showCloseButton={false}>
        <DialogTitle className="sr-only">Hızlı Komut ve Arama Paleti</DialogTitle>
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((i) => (allItems.length ? (i + 1) % allItems.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((i) => (allItems.length ? (i - 1 + allItems.length) % allItems.length : 0));
              } else if (e.key === "Enter" && allItems[activeIdx]) {
                e.preventDefault();
                allItems[activeIdx].run();
              }
            }}
            placeholder="Komut çalıştır, projeye git veya @varlık ara…"
            className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            Esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {allItems.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">Sonuç bulunamadı.</p>
          ) : (
            allItems.map((it, idx) => {
              const Icon = it.icon;
              const active = idx === activeIdx;
              const prevGroup = idx > 0 ? allItems[idx - 1].group : null;
              return (
                <div key={it.id}>
                  {it.group !== prevGroup && (
                    <div className="px-2.5 pt-2 pb-1 text-[10px] font-medium text-muted-foreground">
                      {it.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={it.run}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
                      active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-muted/50",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon className="size-3.5 shrink-0 text-primary" />
                      <span className="truncate font-medium text-foreground">{it.label}</span>
                    </span>
                    {it.hint && (
                      <span className="shrink-0 truncate font-mono text-[10px] text-muted-foreground">
                        {it.hint}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
