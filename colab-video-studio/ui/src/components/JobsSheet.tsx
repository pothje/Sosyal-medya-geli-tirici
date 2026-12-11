import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Film,
  Maximize2,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { api, fmtSecs } from "@/api";
import { LiveProductionMonitor } from "@/components/LiveProductionMonitor";
import { TelemetryPanel } from "@/components/TelemetryPanel";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { JOB_KIND_LABEL, jobLiveCu, useStudio } from "@/context/StudioContext";
import { humanizeId, humanizeProjectName } from "@/lib/labels";

function parseSessionName(raw: string): { id: string; detail: string | null } {
  const trimmed = raw.trim();
  const match = /^\[([^\]]+)\]\s*(.*)$/.exec(trimmed);
  if (match) {
    return { id: match[1], detail: match[2].trim() || null };
  }
  const parts = trimmed.split(/\s+/);
  return { id: parts[0] || trimmed, detail: parts.slice(1).join(" ") || null };
}

export function JobsSheet() {
  const {
    jobsOpen,
    setJobsOpen,
    setSection,
    openProject,
    jobs,
    doctor,
    activeSession,
    activeSessions,
    sessionTelemetry,
    probingTelemetry,
    refreshTelemetry,
    refreshJobs,
    refreshDoctor,
    requestRun,
    openLightbox,
    notify,
    openSettings,
  } = useStudio();
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const activeJobs = jobs.filter((j) => j.state === "running" || j.state === "queued");
  const runningJobs = activeJobs.filter((j) => j.state === "running");
  const isParallel = runningJobs.length > 1;
  const hasSessionClock = runningJobs.some((j) => Boolean(j.session_started_at));
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!hasSessionClock) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 2000);
    return () => window.clearInterval(id);
  }, [hasSessionClock]);
  let liveCuSum = 0;
  let hasLiveCu = false;
  for (const r of runningJobs) {
    const c = jobLiveCu(r, nowMs);
    if (c !== null) {
      liveCuSum += c;
      hasLiveCu = true;
    }
  }
  const sessionLiveCu = hasLiveCu ? liveCuSum : null;
  const historyJobs = jobs.filter((j) => j.state !== "running" && j.state !== "queued").slice(-15).reverse();
  const sessions = doctor?.colab?.sessions ?? [];
  const runningNames = new Set(runningJobs.map((j) => j.session_name).filter(Boolean));
  const resumableSessions = (activeSessions.length > 0 ? activeSessions : activeSession ? [activeSession] : []).filter(
    (s) => !runningNames.has(s.session),
  );

  const handleStopSession = async (name: string) => {
    setBusyAction(`stop-${name}`);
    try {
      await api.stopSession(name);
      notify(`Colab oturumu kapatıldı: ${parseSessionName(name).id}`, "success");
      await refreshDoctor(true);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Oturum kapatılamadı.", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const handleResume = async (sessionName?: string) => {
    setBusyAction(`resume-${sessionName || "default"}`);
    try {
      await api.resumeSession(true, sessionName);
      notify("Aktif oturum devam ettiriliyor.", "info");
      await refreshJobs();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Devam ettirilemedi.", "error");
    } finally {
      setBusyAction(null);
    }
  };

  const openFullFlow = () => {
    setJobsOpen(false);
    setSection("flow");
  };

  const primaryTelemetry = runningJobs[0]?.telemetry ?? sessionTelemetry?.telemetry ?? null;
  const primaryGpuInfo = runningJobs[0]?.gpu ?? sessionTelemetry?.gpu_info ?? null;
  const hasConnectedGpu =
    sessions.length > 0 ||
    (sessionTelemetry?.sessions?.length ?? 0) > 0 ||
    Boolean(sessionTelemetry?.connected) ||
    runningJobs.length > 0;

  return (
    <Sheet open={jobsOpen} onOpenChange={setJobsOpen}>
      <SheetContent
        side="right"
        className="w-full gap-0 border-border/80 bg-sidebar p-0 sm:max-w-[520px] data-[side=right]:sm:max-w-[520px]"
      >
        {/* Tek Satır, Ferah Başlık */}
        <SheetHeader className="border-b border-border/80 bg-background/40 px-5 py-3.5">
          <div className="flex items-center justify-between gap-3 pr-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <SheetTitle className="truncate text-[15px] font-semibold tracking-[-0.015em]">
                Canlı Akış
              </SheetTitle>
              {activeJobs.length > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-status-working/12 px-2 py-0.5 text-[11px] font-medium text-status-working">
                  <span className="size-1.5 rounded-full bg-status-working" aria-hidden="true" />
                  <span>
                    {isParallel ? `${runningJobs.length} paralel` : `${activeJobs.length} aktif`}
                  </span>
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title="Durumu yenile"
                aria-label="Durumu yenile"
                onClick={() => {
                  refreshDoctor(true);
                  refreshJobs();
                  void refreshTelemetry(true);
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={openFullFlow}
                className="h-7 gap-1.5 border-border/80 bg-card/60 px-2.5 text-[11px]"
              >
                <Maximize2 className="size-3" aria-hidden="true" />
                <span>Tam Ekran</span>
              </Button>
            </div>
          </div>
          <SheetDescription className="sr-only">
            Sıraya alınan projelerin canlı aşama ilerlemesi ve Colab oturum donanımı.
          </SheetDescription>
        </SheetHeader>

        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-6 p-5">
            {/* 1. Sıradaki ve Aktif Üretimler (6 Aşamalı İlerleme Şemasıyla) */}
            <section className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-medium text-muted-foreground">
                  Üretim Kuyruğu {activeJobs.length > 0 ? `(${activeJobs.length})` : ""}
                </h2>
              </div>

              {activeJobs.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border/70 px-4 py-5 text-center text-xs text-muted-foreground">
                  Şu an çalışan veya sırada bekleyen üretim yok.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {activeJobs.map((job) => (
                    <LiveProductionMonitor
                      key={job.id}
                      job={job}
                      compact
                      showLogsToggle
                      hideTelemetry={!isParallel}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* 2. Colab Oturumu & Canlı Donanım Paneli */}
            <section className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cpu className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <h2 className="text-xs font-medium text-muted-foreground">
                    {isParallel || sessions.length > 1 ? "Colab Oturumları & Donanım" : "Colab Oturumu & Donanım"}
                  </h2>
                </div>
                {doctor?.colab?.logged_in ? (
                  <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                    {sessionLiveCu !== null ? `Toplam ~${sessionLiveCu.toFixed(2)} CU · ` : ""}
                    {typeof doctor.colab.balance === "number"
                      ? `Bakiye ${doctor.colab.balance.toFixed(2)} CU`
                      : "Bağlı"}
                  </span>
                ) : (
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={() => {
                      setJobsOpen(false);
                      openSettings("accounts");
                    }}
                  >
                    Hesap Bağla
                  </Button>
                )}
              </div>

              {hasConnectedGpu ? (
                <div className="flex flex-col gap-2.5">
                  {!isParallel && (
                    <TelemetryPanel
                      telemetry={primaryTelemetry}
                      gpuInfo={primaryGpuInfo}
                      sessionName={runningJobs[0]?.session_name ?? sessions[0] ?? sessionTelemetry?.session ?? null}
                      connected
                      probing={probingTelemetry}
                      onProbe={() => void refreshTelemetry(true)}
                      compact
                    />
                  )}

                  {sessions.length > 0 && (
                    <div className="flex flex-col divide-y divide-border/50 overflow-hidden rounded-xl border border-border/70 bg-card/50">
                      {sessions.map((s) => {
                        const parsed = parseSessionName(s);
                        return (
                          <div
                            key={s}
                            className="flex items-center justify-between gap-3 px-3.5 py-2"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="size-1.5 shrink-0 rounded-full bg-status-ready" aria-hidden="true" />
                              <span className="truncate font-mono text-[11px] text-foreground" title={s}>
                                {parsed.id}
                              </span>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              disabled={busyAction === `stop-${s}`}
                              onClick={() => handleStopSession(s)}
                              className="h-6 shrink-0 gap-1 px-2 text-[11px] text-status-error hover:bg-status-error/10 hover:text-status-error"
                            >
                              <Power className="size-3" aria-hidden="true" />
                              <span>Oturumu Kapat</span>
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-xl border border-border/70 bg-card/45 px-3.5 py-2.5 text-xs text-muted-foreground">
                  <span>Açık GPU oturumu yok</span>
                  <span className="font-mono text-[11px] tabular-nums">0 CU / saat</span>
                </div>
              )}

              {resumableSessions.length > 0 && (
                <div className="flex flex-col gap-2">
                  {resumableSessions.map((sess) => (
                    <div
                      key={sess.session}
                      className="flex items-center justify-between gap-3 rounded-xl border border-status-working/30 bg-status-working/8 px-3.5 py-2.5 text-xs"
                    >
                      <span className="min-w-0 truncate text-muted-foreground">
                        Yarım kalan: <strong className="font-medium text-foreground">{sess.gpu}</strong>
                        {sess.projects?.length > 0 ? ` · ${sess.projects.map(humanizeProjectName).join(", ")}` : ""}
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="secondary"
                        disabled={busyAction === `resume-${sess.session}`}
                        onClick={() => handleResume(sess.session)}
                        className="h-7 shrink-0 gap-1.5"
                      >
                        <RotateCcw className="size-3" aria-hidden="true" />
                        <span>Devam Et</span>
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 3. Son Çalışmalar */}
            <section className="flex flex-col gap-2.5">
              <h2 className="text-xs font-medium text-muted-foreground">Son Çalışmalar</h2>
              {historyJobs.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border/70 px-4 py-5 text-center text-xs text-muted-foreground">
                  Henüz tamamlanmış görev kaydı yok.
                </p>
              ) : (
                <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-xl border border-border/75 bg-card/55">
                  {historyJobs.map((job) => {
                    const ok = job.state === "done";
                    const delivered = job.delivered ?? [];
                    return (
                      <div key={job.id} className="flex flex-col gap-2 px-3.5 py-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 text-xs">
                              {ok ? (
                                <CheckCircle2 className="size-3.5 shrink-0 text-status-ready" aria-hidden="true" />
                              ) : (
                                <XCircle className="size-3.5 shrink-0 text-status-error" aria-hidden="true" />
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  if (!job.project) return;
                                  setJobsOpen(false);
                                  openProject(job.project);
                                }}
                                className="truncate font-medium text-foreground hover:underline"
                              >
                                {humanizeProjectName(job.project)}
                              </button>
                              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                {JOB_KIND_LABEL[job.kind]}
                              </span>
                            </div>
                            {job.error && (
                              <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-status-error/90">
                                {job.error}
                              </p>
                            )}
                            {!ok && (job.result?.done?.length ?? 0) > 0 && (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                Kısmi başarı: {job.result!.done!.length} çıktı tamamlandı
                              </p>
                            )}
                            {!ok && (job.result?.remaining_stages?.length ?? 0) > 0 && (
                              <div className="mt-2">
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="secondary"
                                  onClick={() => {
                                    setJobsOpen(false);
                                    requestRun({
                                      title: `Kalan Aşamalardan Devam (${job.project})`,
                                      kind: "pipeline",
                                      project: job.project,
                                      projects: job.projects?.length > 1 ? job.projects : undefined,
                                      stages: job.result!.remaining_stages,
                                    });
                                  }}
                                >
                                  <Play className="size-3" aria-hidden="true" />
                                  <span>
                                    Kalan Aşamalardan Devam ({job.result!.remaining_stages!.join(" → ")})
                                  </span>
                                </Button>
                              </div>
                            )}
                            {job.result?.summary && (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">{job.result.summary}</p>
                            )}
                          </div>
                          <div className="shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                            {job.result?.seconds != null && <div>{fmtSecs(job.result.seconds)}</div>}
                            {job.result?.cu_spent != null && <div>{job.result.cu_spent.toFixed(2)} CU</div>}
                          </div>
                        </div>

                        {delivered.length > 0 && (
                          <div className="flex items-center gap-1.5 overflow-x-auto pt-0.5">
                            {delivered.slice(-6).map((d, idx) => (
                              <button
                                key={`${d.project}:${d.rel}`}
                                type="button"
                                onClick={() =>
                                  openLightbox(
                                    delivered.slice(-6).map((x) => ({
                                      url: x.url,
                                      kind: x.kind,
                                      title: humanizeId(x.id),
                                      subtitle: humanizeProjectName(x.project),
                                      project: x.project,
                                      relPath: x.rel,
                                    })),
                                    idx,
                                  )
                                }
                                className="size-10 shrink-0 overflow-hidden rounded-md border border-border bg-black hover:border-foreground/50"
                                title={d.id}
                              >
                                {d.kind === "image" ? (
                                  <img src={d.url} alt={d.id} className="size-full object-cover" />
                                ) : (
                                  <div className="flex size-full items-center justify-center text-foreground">
                                    <Film className="size-3.5" />
                                  </div>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
