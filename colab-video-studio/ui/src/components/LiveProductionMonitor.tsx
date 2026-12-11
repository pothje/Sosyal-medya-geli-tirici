import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Film,
  Loader2,
  Square,
  Terminal,
  XCircle,
  ZoomIn,
} from "lucide-react";
import { api, Job } from "@/api";
import { JobStageStepper } from "@/components/JobStageStepper";
import { TelemetryPanel } from "@/components/TelemetryPanel";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  JOB_KIND_LABEL,
  jobActiveItem,
  jobItemProgress,
  jobItems,
  jobLiveCu,
  jobProgress,
  LightboxMediaItem,
  PHASE_LABEL,
  useStudio,
} from "@/context/StudioContext";
import { setDragMedia } from "@/lib/dnd";
import { humanizeProjectName } from "@/lib/labels";
import { cn } from "@/lib/utils";

type Props = {
  job: Job;
  compact?: boolean;
  showLogsToggle?: boolean;
  hideTelemetry?: boolean;
  onSelectDelivered?: (project: string, itemId: string, kind: "image" | "video") => void;
};

export function LiveProductionMonitor({
  job,
  compact = false,
  showLogsToggle = true,
  hideTelemetry = false,
  onSelectDelivered,
}: Props) {
  const { openLightbox, refreshJobs, notify } = useStudio();
  const [expandedItems, setExpandedItems] = useState(!compact);
  const [showLogs, setShowLogs] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (job.state !== "running" || !job.session_started_at) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 2000);
    return () => window.clearInterval(id);
  }, [job.state, job.session_started_at]);

  const liveCu = useMemo(() => jobLiveCu(job, nowMs), [job, nowMs]);
  const gpuTag = useMemo(() => {
    if (typeof job.gpu === "object" && job.gpu?.name) {
      const n = job.gpu.name;
      if (/RTX PRO 6000|Blackwell/i.test(n)) return "G4 · 96 GB";
      if (/A100/i.test(n)) return job.gpu.vram_gb ? `A100 · ${Math.round(job.gpu.vram_gb)} GB` : "A100";
      if (/L4/i.test(n)) return "L4 · 24 GB";
      if (/T4/i.test(n)) return "T4 · 16 GB";
      if (/H100/i.test(n)) return "H100 · 80 GB";
      return n;
    }
    if (typeof job.gpu === "string" && job.gpu.trim()) return job.gpu.trim();
    const pGpu = job.params?.gpu;
    return typeof pGpu === "string" && pGpu.trim() ? pGpu.trim() : null;
  }, [job.gpu, job.params]);

  const items = useMemo(() => jobItems(job), [job]);
  const pct = jobProgress(job);
  const activeItem = jobActiveItem(job);
  const delivered = job.delivered ?? [];
  const phase =
    job.state === "queued"
      ? "Sırada bekliyor"
      : job.status?.phase
        ? PHASE_LABEL[job.status.phase] ?? job.status.phase
        : "Başlatılıyor";

  const doneCount = items.filter((it) => it.state === "done" || it.state === "skipped").length;
  const errCount = items.filter((it) => it.state === "error" || it.state === "failed").length;
  const totalCount = items.length;

  const lightboxGallery = useMemo<LightboxMediaItem[]>(
    () =>
      delivered.map((d) => ({
        url: d.url,
        kind: d.kind,
        title: d.id,
        subtitle: `${d.project} · Canlı üretim çıktısı`,
        project: d.project,
        relPath: d.rel,
      })),
    [delivered],
  );

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await api.cancel(job.id);
      notify("Üretim durdurma isteği gönderildi.", "info");
      await refreshJobs();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Durdurulamadı.", "error");
    } finally {
      setCancelling(false);
    }
  };

  const activeItemPct = activeItem ? jobItemProgress(activeItem) : null;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border/90 bg-card/85 p-4">
      {/* Üst Başlık & Durdur Aksiyonu — Her Zaman Tek Satırda Dengeli */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span className="relative mt-1 flex size-2 shrink-0">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-status-working opacity-70" />
            <span className="relative inline-flex size-2 rounded-full bg-status-working" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-medium tracking-[-0.01em] text-foreground">
                {humanizeProjectName(job.project)}
              </span>
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {JOB_KIND_LABEL[job.kind]}
              </span>
              {gpuTag && (
                <span className="rounded-md border border-border/70 bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground/85">
                  {gpuTag}
                </span>
              )}
              {liveCu !== null && (
                <span
                  title={
                    job.gpu_rate
                      ? `Oturum kredi tüketimi (${job.gpu_rate.toFixed(1)} CU/sa)`
                      : "Harcanan Colab kredisi"
                  }
                  className="rounded-md border border-border/70 bg-background/70 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-foreground/90"
                >
                  {job.state === "running" ? "~" : ""}
                  {liveCu.toFixed(2)} CU
                </span>
              )}
              {activeItem && (
                <span className="inline-flex items-center gap-1 rounded-md bg-status-working/12 px-1.5 py-0.5 font-mono text-[10px] text-status-working">
                  <Loader2 className="size-2.5 animate-spin" aria-hidden="true" />
                  <span className="max-w-[160px] truncate">{activeItem.id}</span>
                  {activeItemPct !== null && activeItemPct > 0 && activeItemPct < 100 && (
                    <span className="tabular-nums">%{activeItemPct}</span>
                  )}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-snug text-muted-foreground">
              <span className="font-medium text-foreground/90">{phase}</span>
              {job.status?.message ? ` — ${job.status.message}` : ""}
              {totalCount > 0 ? ` · ${doneCount}/${totalCount}` : ""}
              {errCount > 0 ? ` · ${errCount} hata` : ""}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {totalCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setExpandedItems((v) => !v)}
              className="h-7 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <span>Kuyruk ({doneCount}/{totalCount})</span>
              {expandedItems ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            </Button>
          )}

          {!job.cancelling && (job.state === "running" || job.state === "queued") && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={cancelling}
              onClick={handleCancel}
              className="h-7 gap-1.5 border-status-error/30 bg-status-error/10 px-2.5 text-[11px] text-status-error hover:border-status-error/50 hover:bg-status-error/20 hover:text-status-error"
            >
              <Square className="size-2.5 fill-current" aria-hidden="true" />
              <span>{job.state === "queued" ? "İptal" : "Durdur"}</span>
            </Button>
          )}
        </div>
      </div>

      {/* 6 Aşamalı Canlı İlerleme Şeması (Oturum → Paket → Kurulum → Model → Üretim → Teslim) */}
      <JobStageStepper job={job} compact={compact} />

      {/* Canlı Donanım Telemetrisi (Çekmecede/Akışta üstte zaten varsa tekrarlanmaz) */}
      {!hideTelemetry && (job.telemetry || job.gpu || job.state === "running") && (
        <TelemetryPanel
          telemetry={job.telemetry}
          gpuInfo={job.gpu}
          sessionName={job.session_name ?? null}
          connected={job.state === "running"}
          compact
        />
      )}

      {/* Genel İlerleme Çubuğu */}
      {pct !== null ? (
        <div className="flex items-center gap-3">
          <Progress value={pct} className="h-1.5 flex-1" />
          <span className="w-9 text-right font-mono text-xs font-semibold tabular-nums text-foreground">
            %{pct}
          </span>
        </div>
      ) : job.state === "running" ? (
        <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full w-1/3 animate-pulse rounded-full bg-status-working/80" />
        </div>
      ) : null}

      {/* Canli Olusan Ciktilar Seridi (Inen gorseller aninda gorunur ve tiklanip buyutulebilir!) */}
      {delivered.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">
              Canlı Oluşan Çıktılar ({delivered.length})
            </span>
            <span>İncelemek için tıklayın · sürükleyip bırakabilirsiniz</span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {delivered.slice().reverse().map((d) => {
              const galIdx = lightboxGallery.findIndex((g) => g.url === d.url);
              return (
                <div
                  key={`${d.project}:${d.rel}`}
                  draggable
                  onDragStart={(e) =>
                    setDragMedia(e, {
                      source: "project",
                      project: d.project,
                      relPath: d.rel,
                      label: d.id,
                      url: d.url,
                      mediaKind: d.kind,
                      itemId: d.id,
                    })
                  }
                  className="group relative flex w-28 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-background transition-colors hover:border-primary"
                >
                  <button
                    type="button"
                    onClick={() => {
                      openLightbox(lightboxGallery, Math.max(0, galIdx));
                      onSelectDelivered?.(d.project, d.id, d.kind);
                    }}
                    className="relative aspect-[16/10] w-full overflow-hidden bg-black"
                  >
                    {d.kind === "video" ? (
                      <div className="flex size-full items-center justify-center bg-card text-foreground">
                        <Film className="size-5" />
                      </div>
                    ) : (
                      <img src={d.url} alt={d.id} className="size-full object-cover" />
                    )}
                    <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                      <ZoomIn className="size-4 text-white" />
                    </span>
                    <span className="absolute top-1 right-1 rounded bg-black/75 px-1 py-0.5 text-[9px] font-medium text-status-ready">
                      Hazır
                    </span>
                  </button>
                  <div className="truncate px-1.5 py-1 font-mono text-[10px] text-foreground" title={d.id}>
                    {d.id}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Oge Bazli Canli Kuyruk Listesi (Hangi urunde neredeyiz?) */}
      {expandedItems && items.length > 0 && (
        <div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-border bg-background/70 p-2 sm:grid-cols-2">
          {items.map((it) => {
            const p = jobItemProgress(it);
            const isDone = it.state === "done" || it.state === "skipped";
            const isErr = it.state === "error" || it.state === "failed";
            const isActive = activeItem?.id === it.id && !isDone && !isErr;
            const deliveredMatch = delivered.find((d) => d.id === it.id || it.id.endsWith(`__${d.id}`));
            return (
              <div
                key={it.id}
                className={cn(
                  "flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-[11px]",
                  isActive
                    ? "border-status-working/60 bg-status-working/10"
                    : isDone
                      ? "border-border/70 bg-card/70"
                      : isErr
                        ? "border-status-error/50 bg-status-error/10"
                        : "border-border/40 bg-background/40 opacity-75",
                )}
              >
                {deliveredMatch && deliveredMatch.kind === "image" ? (
                  <button
                    type="button"
                    onClick={() => {
                      const idx = lightboxGallery.findIndex((g) => g.url === deliveredMatch.url);
                      openLightbox(lightboxGallery, Math.max(0, idx));
                    }}
                    className="size-7 shrink-0 overflow-hidden rounded border border-border"
                  >
                    <img src={deliveredMatch.url} alt={it.id} className="size-full object-cover" />
                  </button>
                ) : isDone ? (
                  <CheckCircle2 className="size-3.5 shrink-0 text-status-ready" />
                ) : isErr ? (
                  <XCircle className="size-3.5 shrink-0 text-status-error" />
                ) : isActive ? (
                  <Loader2 className="size-3.5 shrink-0 animate-spin text-status-working" />
                ) : (
                  <Clock className="size-3.5 shrink-0 text-muted-foreground" />
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[11px] font-medium text-foreground">
                      {it.id}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                      {isDone
                        ? "Hazır"
                        : isErr
                          ? "Hata"
                          : it.frames_total && it.frames_done != null
                            ? `${it.frames_done}/${it.frames_total}f`
                            : it.steps && it.step != null
                              ? `${it.step}/${it.steps}`
                              : isActive
                                ? `%${p}`
                                : "Sırada"}
                    </span>
                  </div>
                  {isActive && (
                    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-status-working transition-all"
                        style={{ width: `${Math.max(4, p)}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Opsiyonel Canlı Günlük (Sırada bekleyen boş işte gizle) */}
      {showLogsToggle && (job.state !== "queued" || job.line_count > 0) && (
        <div>
          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <Terminal className="size-3" aria-hidden="true" />
            <span>{showLogs ? "Günlüğü gizle" : `Canlı günlüğü göster (${job.line_count})`}</span>
          </button>
          {showLogs && (
            <pre className="mt-2 max-h-44 overflow-auto rounded-md border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground">
              {(job.lines ?? []).slice(-40).join("\n") || "Henüz çıktı yok."}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
