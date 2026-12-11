import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Info, Square, X } from "lucide-react";
import { api } from "@/api";
import { AISheet } from "@/components/AISheet";
import { CommandPalette } from "@/components/CommandPalette";
import { JobsSheet } from "@/components/JobsSheet";
import { MediaLightbox } from "@/components/MediaLightbox";
import { RunApprovalDialog } from "@/components/RunApprovalDialog";
import { StudioTemplatesDialog } from "@/components/StudioTemplatesDialog";
import { TelemetryInlineStrip } from "@/components/TelemetryPanel";
import { TopBar } from "@/components/TopBar";
import { Button } from "@/components/ui/button";
import {
  JOB_KIND_LABEL,
  jobActiveItem,
  jobLiveCu,
  jobProgress,
  PHASE_LABEL,
  StudioProvider,
  useStudio,
} from "@/context/StudioContext";
import { cn } from "@/lib/utils";
import { LibraryView } from "@/views/LibraryView";
import { ProductionView } from "@/views/ProductionView";
import { ProjectsView } from "@/views/ProjectsView";
import { SettingsView } from "@/views/SettingsView";

function StudioShell() {
  const {
    section,
    setSection,
    offline,
    jobs,
    sessionTelemetry,
    refreshJobs,
    setJobsOpen,
    setAiOpen,
    cmdOpen,
    setCmdOpen,
    wizardOpen,
    setWizardOpen,
    openProject,
    toasts,
    dismissToast,
  } = useStudio();

  useEffect(() => {
    const titles: Record<string, string> = {
      projects: "Projeler | Colab Video Studio",
      production: "Stüdyo | Colab Video Studio",
      library: "Kütüphane | Colab Video Studio",
      settings: "Ayarlar | Colab Video Studio",
    };
    document.title = titles[section] ?? "Colab Video Studio";
  }, [section]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "1") {
        e.preventDefault();
        setSection("projects");
      } else if (k === "2") {
        e.preventDefault();
        setSection("production");
      } else if (k === "3") {
        e.preventDefault();
        setSection("library");
      } else if (k === "4") {
        e.preventDefault();
        setSection("settings");
      } else if (k === "i") {
        e.preventDefault();
        setAiOpen(true);
      } else if (k === "j") {
        e.preventDefault();
        setJobsOpen(true);
      } else if (k === "k") {
        e.preventDefault();
        setCmdOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setSection, setAiOpen, setJobsOpen, setCmdOpen]);

  const runningJobs = jobs.filter((j) => j.state === "running");
  const running = runningJobs[0];
  const queuedCount = jobs.filter((j) => j.state === "queued").length;
  const pct = running ? jobProgress(running) : null;
  const activeItem = running ? jobActiveItem(running) : null;
  const deliveredCount = running?.delivered?.length ?? 0;
  const effectiveTelemetry = running?.telemetry ?? sessionTelemetry?.telemetry ?? null;
  const effectiveGpuInfo = running?.gpu ?? sessionTelemetry?.gpu_info ?? null;
  const hasRunningClock = runningJobs.some((j) => Boolean(j.session_started_at));
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!hasRunningClock) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 2000);
    return () => window.clearInterval(id);
  }, [hasRunningClock]);
  const singleLiveCu = running ? jobLiveCu(running, nowMs) : null;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-1.5 focus:text-xs focus:font-medium focus:text-primary-foreground"
      >
        Ana içeriğe geç
      </a>

      <TopBar />

      {offline && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b border-status-error/30 bg-status-error/10 px-4 py-1.5 text-xs text-status-error"
        >
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{offline}</span>
        </div>
      )}

      <main id="main-content" className="flex min-h-0 flex-1 overflow-hidden">
        <div key={section} className="studio-view-enter flex min-h-0 flex-1 overflow-hidden">
          {(section === "projects" || section === "flow" || section === "compare") && <ProjectsView />}
          {section === "production" && <ProductionView />}
          {section === "library" && <LibraryView />}
          {section === "settings" && <SettingsView />}
        </div>
      </main>

      <footer className="flex h-7 shrink-0 items-center justify-between gap-2 border-t border-border bg-sidebar px-4 text-[11px] text-muted-foreground">
        <div className="flex min-w-0 items-center gap-2.5 overflow-x-auto">
          {runningJobs.length > 1 ? (
            <div className="flex min-w-0 items-center gap-2">
              {runningJobs.map((rj) => {
                const rPct = jobProgress(rj);
                const rCu = jobLiveCu(rj, nowMs);
                const rGpu =
                  typeof rj.gpu === "object" && rj.gpu?.name
                    ? /RTX PRO 6000|Blackwell/i.test(rj.gpu.name)
                      ? "G4"
                      : /A100/i.test(rj.gpu.name)
                        ? "A100"
                        : /L4/i.test(rj.gpu.name)
                          ? "L4"
                          : /T4/i.test(rj.gpu.name)
                            ? "T4"
                            : rj.gpu.name
                    : typeof rj.params?.gpu === "string"
                      ? rj.params.gpu
                      : null;
                return (
                  <button
                    key={rj.id}
                    type="button"
                    onClick={() => setJobsOpen(true)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border/70 bg-card/60 px-2 py-0.5 text-[10px] hover:border-input hover:text-foreground"
                  >
                    <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-status-working" />
                    <strong className="max-w-[110px] truncate font-medium text-foreground">
                      {rj.project || JOB_KIND_LABEL[rj.kind]}
                    </strong>
                    {rGpu && <span className="font-mono text-muted-foreground">{rGpu}</span>}
                    {rPct !== null && <span className="font-mono tabular-nums text-status-working">%{rPct}</span>}
                    {rCu !== null && (
                      <span className="font-mono tabular-nums text-foreground/85">~{rCu.toFixed(2)} CU</span>
                    )}
                  </button>
                );
              })}
              {queuedCount > 0 && (
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">+{queuedCount} sırada</span>
              )}
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setJobsOpen(true)}
                className="inline-flex min-w-0 items-center gap-2 hover:text-foreground"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    running ? "animate-pulse bg-status-working" : "bg-status-ready",
                  )}
                />
                {running ? (
                  <span className="truncate">
                    <strong className="font-medium text-foreground">
                      {JOB_KIND_LABEL[running.kind]}
                    </strong>{" "}
                    · {running.project}
                    {activeItem ? ` · ${activeItem.id}` : ""} ·{" "}
                    {running.status?.phase
                      ? PHASE_LABEL[running.status.phase] ?? running.status.phase
                      : "Başlıyor"}
                    {pct !== null ? ` (%${pct})` : ""}
                    {singleLiveCu !== null ? ` · ~${singleLiveCu.toFixed(2)} CU` : ""}
                    {deliveredCount > 0 ? ` · ${deliveredCount} çıktı indi` : ""}
                  </span>
                ) : (
                  <span>
                    Hazır{queuedCount > 0 ? ` · ${queuedCount} görev sırada` : ""}
                  </span>
                )}
              </button>

              {running && !running.cancelling && (
                <Button
                  type="button"
                  variant="destructive"
                  size="xs"
                  className="h-5 px-2 text-[10px]"
                  onClick={async () => {
                    await api.cancel(running.id);
                    refreshJobs();
                  }}
                >
                  <Square className="size-2.5" aria-hidden="true" />
                  <span>Durdur</span>
                </Button>
              )}
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {runningJobs.length > 1 ? (
            <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {runningJobs.length} paralel oturum
            </span>
          ) : (
            <TelemetryInlineStrip telemetry={effectiveTelemetry} gpuInfo={effectiveGpuInfo} />
          )}
        </div>
      </footer>

      <JobsSheet />
      <AISheet />
      <RunApprovalDialog />
      <MediaLightbox />
      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        onOpenWizard={() => setWizardOpen(true)}
      />
      {section !== "production" && (
        <StudioTemplatesDialog
          open={wizardOpen}
          onOpenChange={setWizardOpen}
          onApplied={(projName) => openProject(projName)}
        />
      )}

      {/* Erişilebilir Bildirim Alanı */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-10 z-50 flex flex-col gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.variant === "error" ? "alert" : "status"}
            className="studio-pop-enter pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-lg border border-border bg-popover px-3.5 py-2.5 text-xs text-popover-foreground shadow-xl"
          >
            {t.variant === "success" ? (
              <CheckCircle2 className="size-3.5 shrink-0 text-status-ready" aria-hidden="true" />
            ) : t.variant === "error" ? (
              <AlertCircle className="size-3.5 shrink-0 text-status-error" aria-hidden="true" />
            ) : (
              <Info className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              aria-label="Bildirimi kapat"
              onClick={() => dismissToast(t.id)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function App() {
  return (
    <StudioProvider>
      <StudioShell />
    </StudioProvider>
  );
}
