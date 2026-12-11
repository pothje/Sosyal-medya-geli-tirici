import { useEffect, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { Job } from "@/api";
import { cn } from "@/lib/utils";

export type StageDef = {
  id: string;
  label: string;
};

export const PIPELINE_STAGES: StageDef[] = [
  { id: "session", label: "Oturum" },
  { id: "upload", label: "Paket" },
  { id: "install", label: "Kurulum" },
  { id: "weights", label: "Model" },
  { id: "running", label: "Üretim" },
  { id: "done", label: "Teslim" },
];

export function formatStageDuration(seconds: number): string {
  const safe = Math.max(0, seconds);
  if (safe < 1) return "<1 sn";
  const total = Math.round(safe);
  if (total < 60) return `${total} sn`;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins < 60) {
    return secs > 0 ? `${mins} dk ${secs}s` : `${mins} dk`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs} sa ${remMins} dk` : `${hrs} sa`;
}

/**
 * Gerçek backend `job.state` ve `job.status.phase` değerlerini 6 adımlı ilerleme şemasına (0..5) eşler.
 */
export function resolveJobStageIndex(job: Job): {
  index: number;
  failed: boolean;
  completed: boolean;
  queued: boolean;
} {
  const phase = String(job.status?.phase || "").toLowerCase();
  const state = job.state;

  if (state === "queued") {
    return { index: 0, failed: false, completed: false, queued: true };
  }
  if (state === "done") {
    return { index: PIPELINE_STAGES.length - 1, failed: false, completed: true, queued: false };
  }

  let idx = 0;
  if (phase === "done" || phase === "download" || phase === "closing") {
    idx = 5;
  } else if (
    phase === "starting_comfy" ||
    phase === "running" ||
    phase === "render" ||
    phase === "generate" ||
    phase === "photo" ||
    phase === "post"
  ) {
    idx = 4;
  } else if (phase === "weights" || phase === "load") {
    idx = 3;
  } else if (phase === "install" || phase === "bootstrap") {
    idx = 2;
  } else if (phase === "upload" || phase === "starting") {
    idx = 1;
  } else {
    idx = 0;
  }

  if (phase === "error" || state === "error" || state === "cancelled") {
    if (phase === "error" || !phase) {
      const joined = (job.lines ?? []).join("\n").toLowerCase();
      if (joined.includes("[running]") || joined.includes("comfyui baslatiliyor")) idx = 4;
      else if (joined.includes("[weights]") || joined.includes("agirlik")) idx = 3;
      else if (joined.includes("[install]") || joined.includes("kuruluyor")) idx = 2;
      else if (joined.includes("paket gonderiliyor")) idx = 1;
      else idx = 0;
    }
    return { index: idx, failed: true, completed: false, queued: false };
  }

  return { index: idx, failed: false, completed: false, queued: false };
}

type Props = {
  job: Job;
  compact?: boolean;
  className?: string;
};

export function JobStageStepper({ job, compact = false, className }: Props) {
  const { index, failed, completed, queued } = resolveJobStageIndex(job);
  const ticking = job.state === "running" && !completed && !failed && !queued;
  const [nowSec, setNowSec] = useState(() => Date.now() / 1000);

  useEffect(() => {
    if (!ticking) return;
    setNowSec(Date.now() / 1000);
    const timer = window.setInterval(() => {
      setNowSec(Date.now() / 1000);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);

  return (
    <div
      aria-label="Üretim aşama ilerlemesi"
      className={cn(
        "rounded-lg border border-border/60 bg-background/55",
        compact ? "px-2.5 py-2.5" : "px-4 py-3",
        className,
      )}
    >
      <ol className="grid grid-cols-6 items-start">
        {PIPELINE_STAGES.map((stage, i) => {
          const isDone = completed || i < index;
          const isActive = !completed && !failed && i === index;
          const isError = failed && i === index;
          const leftDone = completed || i <= index;
          const rightDone = completed || i < index;

          const timing = job.stage_times?.[stage.id];
          let durationText: string | null = null;
          if (typeof timing?.seconds === "number" && Number.isFinite(timing.seconds)) {
            durationText = formatStageDuration(timing.seconds);
          } else if (isActive && !queued) {
            const started = timing?.started_at ?? job.started_at ?? nowSec;
            durationText = formatStageDuration(Math.max(0, nowSec - started));
          }

          return (
            <li key={stage.id} className="relative flex flex-col items-center text-center">
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-2.5 right-[calc(50%+12px)] left-0 h-[1.5px] -translate-y-1/2 transition-colors duration-300",
                    leftDone
                      ? isError
                        ? "bg-status-error/60"
                        : completed
                          ? "bg-status-ready/65"
                          : "bg-status-working/70"
                      : "bg-border/70",
                  )}
                />
              )}

              {i < PIPELINE_STAGES.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-2.5 right-0 left-[calc(50%+12px)] h-[1.5px] -translate-y-1/2 transition-colors duration-300",
                    rightDone
                      ? completed
                        ? "bg-status-ready/65"
                        : "bg-status-working/70"
                      : "bg-border/70",
                  )}
                />
              )}

              <span
                className={cn(
                  "relative z-10 flex size-5 items-center justify-center rounded-full border text-[10px] font-medium transition-all duration-200",
                  isDone &&
                    "border-status-ready/50 bg-status-ready/15 text-status-ready",
                  isActive &&
                    !queued &&
                    "border-status-working bg-status-working/15 text-status-working ring-3 ring-status-working/15",
                  isActive &&
                    queued &&
                    "border-border bg-muted text-muted-foreground",
                  isError &&
                    "border-status-error bg-status-error/15 text-status-error ring-3 ring-status-error/15",
                  !isDone &&
                    !isActive &&
                    !isError &&
                    "border-border/80 bg-card text-muted-foreground/60",
                )}
              >
                {isDone ? (
                  <Check className="size-3 stroke-[2.5]" aria-hidden="true" />
                ) : isError ? (
                  <X className="size-3 stroke-[2.5]" aria-hidden="true" />
                ) : isActive && !queued ? (
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <span className="font-mono text-[9px] tabular-nums">{i + 1}</span>
                )}
              </span>

              <span
                className={cn(
                  "mt-1.5 leading-none tracking-[-0.01em] whitespace-nowrap",
                  compact ? "text-[10px]" : "text-[11px]",
                  isActive
                    ? "font-medium text-foreground"
                    : isError
                      ? "font-medium text-status-error"
                      : isDone
                        ? "text-foreground/75"
                        : "text-muted-foreground/65",
                )}
              >
                {stage.label}
              </span>

              <span
                aria-hidden={!durationText}
                className={cn(
                  "mt-0.5 h-3.5 whitespace-nowrap font-mono leading-none tabular-nums",
                  compact ? "text-[9px]" : "text-[10px]",
                  !durationText && "opacity-0 select-none",
                  isActive && !queued
                    ? "text-status-working/85"
                    : isError
                      ? "text-status-error/80"
                      : "text-muted-foreground/70",
                )}
              >
                {durationText ?? "\u00A0"}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
