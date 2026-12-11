import { useLayoutEffect, useRef, useState } from "react";
import {
  Cpu,
  Film,
  FolderOpen,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Sparkles,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { jobActiveItem, jobProgress, StudioSection, useStudio } from "@/context/StudioContext";
import { humanizeProjectName } from "@/lib/labels";
import { cn } from "@/lib/utils";

const NAV_ITEMS: { id: StudioSection; label: string; icon: typeof Film; shortcut: string }[] = [
  { id: "projects", label: "Projeler", icon: LayoutGrid, shortcut: "1" },
  { id: "production", label: "Stüdyo", icon: Film, shortcut: "2" },
  { id: "library", label: "Kütüphane", icon: FolderOpen, shortcut: "3" },
  { id: "settings", label: "Ayarlar", icon: SlidersHorizontal, shortcut: "4" },
];

export function TopBar() {
  const {
    section,
    setSection,
    activeProject,
    doctor,
    jobs,
    aiStatus,
    aiOpen,
    setAiOpen,
    setJobsOpen,
    setCmdOpen,
    setWizardOpen,
  } = useStudio();

  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);

  const runningJobs = jobs.filter((j) => j.state === "running");
  const running = runningJobs[0];
  const queuedCount = jobs.filter((j) => j.state === "queued").length;
  const pct = running ? jobProgress(running) : null;
  const activeItem = running ? jobActiveItem(running) : null;
  const balance = doctor?.colab?.balance;
  const colabConnected = Boolean(doctor?.colab?.logged_in);

  const visibleNav = NAV_ITEMS;

  useLayoutEffect(() => {
    const update = () => {
      const btn = tabRefs.current[section];
      if (!btn) return;
      setPill({ left: btn.offsetLeft, width: btn.offsetWidth });
    };
    update();
    const t = window.setTimeout(update, 40);
    window.addEventListener("resize", update);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", update);
    };
  }, [section, runningJobs.length, pct, queuedCount]);

  return (
    <header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-sidebar/90 px-3 backdrop-blur-xl">
      {/* Sol Bölge: Stüdyo Logosu + Aktif Proje Rozeti */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setSection("projects")}
          className="group flex shrink-0 items-center gap-2 select-none active:scale-[0.98]"
        >
          <span
            aria-hidden="true"
            className="flex size-6.5 items-center justify-center rounded-lg border border-white/15 bg-card text-xs font-semibold text-foreground shadow-sm transition-transform duration-150 group-hover:scale-105"
          >
            C
          </span>
          <span className="hidden text-sm font-semibold tracking-tight text-foreground sm:inline">
            Colab Studio
          </span>
        </button>

        {activeProject && section !== "production" && (
          <button
            type="button"
            onClick={() => setSection("production")}
            title={`Stüdyoda aç: ${activeProject}`}
            className="hidden max-w-[180px] items-center gap-1.5 truncate rounded-full border border-border/80 bg-card/70 px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-all hover:border-input hover:bg-card hover:text-foreground active:scale-[0.97] xl:inline-flex"
          >
            <span className="size-1.5 shrink-0 rounded-full bg-status-ready" />
            <span className="truncate">{humanizeProjectName(activeProject)}</span>
          </button>
        )}
      </div>

      {/* Orta Bölge: 4 Temiz Ana Sekme */}
      <nav
        aria-label="Ana bölümler"
        className="relative flex min-w-0 shrink items-center gap-0.5 overflow-x-auto rounded-2xl border border-white/12 bg-background/85 p-1 shadow-[0_10px_28px_oklch(0_0_0/52%),inset_0_1px_0_oklch(1_0_0/10%)] backdrop-blur-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {pill && (
          <span
            aria-hidden="true"
            style={{
              transform: `translate3d(${pill.left}px, 0, 0)`,
              width: `${pill.width}px`,
            }}
            className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-xl border border-white/15 bg-gradient-to-b from-white/15 to-white/6 shadow-[0_4px_12px_oklch(0_0_0/48%),inset_0_1px_0_oklch(1_0_0/22%)] transition-[transform,width] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            <span className="absolute bottom-0.5 left-1/2 h-[2px] w-4 -translate-x-1/2 rounded-full bg-primary shadow-[0_0_8px_oklch(1_0_0/70%)]" />
          </span>
        )}

        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[item.id] = el;
              }}
              type="button"
              aria-current={active ? "page" : undefined}
              title={`${item.label} (⌘+${item.shortcut})`}
              onClick={() => setSection(item.id)}
              className={cn(
                "group/dock relative z-10 inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium transition-all duration-150 hover:-translate-y-[0.5px] active:scale-[0.96] lg:px-3.5",
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon
                className={cn(
                  "size-3.5 transition-transform duration-200 group-hover/dock:scale-110",
                  active && "text-primary",
                )}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Sağ Bölge: Hızlı Araçlar */}
      <div className="flex shrink-0 items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={() => setCmdOpen(true)}
          title="Komut Paleti & Arama (⌘K)"
          aria-label="Komut Paleti (⌘K)"
          className="hidden h-8 items-center gap-1.5 rounded-lg border border-border/80 bg-background/70 px-2 text-xs text-muted-foreground transition-all hover:border-input hover:text-foreground active:scale-[0.97] md:inline-flex"
        >
          <Search className="size-3.5" aria-hidden="true" />
          <kbd className="font-mono text-[10px]">⌘K</kbd>
        </button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setWizardOpen(true)}
          title="Şablonlar & Sihirbaz"
          className="gap-1.5 text-muted-foreground hover:text-foreground"
        >
          <Wand2 className="size-3.5 text-primary" aria-hidden="true" />
          <span className="hidden xl:inline">Şablonlar</span>
        </Button>

        <Button
          type="button"
          variant={aiOpen ? "secondary" : "ghost"}
          size="sm"
          onClick={() => setAiOpen(!aiOpen)}
          aria-pressed={aiOpen}
          title="AI Yönetmen (⌘I)"
          className="gap-1.5 px-2"
        >
          <Sparkles className="size-3.5" aria-hidden="true" />
          <span className="font-mono text-[11px]">AI</span>
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              aiStatus?.ready ? "bg-status-ready" : "bg-muted-foreground/40",
            )}
          />
        </Button>

        <Button
          type="button"
          variant={running ? "secondary" : "outline"}
          size="sm"
          onClick={() => setJobsOpen(true)}
          title="Hızlı Akış Yan Çekmecesi ve GPU Durumu (Ctrl+J)"
          className={cn(
            "gap-1.5 px-2.5 font-mono text-xs tabular-nums",
            running && "border-status-working/40",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              running
                ? "animate-pulse bg-status-working"
                : colabConnected
                  ? "bg-status-ready"
                  : "bg-muted-foreground/50",
            )}
          />
          <Cpu className="size-3.5 text-muted-foreground" aria-hidden="true" />
          {running ? (
            <span className="max-w-[160px] truncate">
              {runningJobs.length > 1
                ? `${runningJobs.length} paralel`
                : activeItem
                  ? `${activeItem.id}`
                  : "Akış"}
              {runningJobs.length === 1 && pct !== null ? ` %${pct}` : ""}
              {queuedCount > 0 ? ` +${queuedCount}` : ""}
            </span>
          ) : colabConnected ? (
            <span>
              <span className="font-sans">Akış</span>
              {typeof balance === "number" ? ` · ${balance.toFixed(1)} CU` : ""}
            </span>
          ) : (
            <span className="font-sans text-[11px]">Akış</span>
          )}
        </Button>
      </div>
    </header>
  );
}
