import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Film,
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
import { JOB_KIND_LABEL, jobLiveCu, useStudio } from "@/context/StudioContext";
import { humanizeId, humanizeProjectName } from "@/lib/labels";
import { cn } from "@/lib/utils";

function parseSessionName(raw: string): { id: string; detail: string | null } {
  const trimmed = raw.trim();
  const match = /^\[([^\]]+)\]\s*(.*)$/.exec(trimmed);
  if (match) {
    return { id: match[1], detail: match[2].trim() || null };
  }
  const parts = trimmed.split(/\s+/);
  return { id: parts[0] || trimmed, detail: parts.slice(1).join(" ") || null };
}

export function FlowView() {
  const {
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
    openSettings,
    openLightbox,
    notify,
  } = useStudio();

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const activeJobs = useMemo(
    () => jobs.filter((j) => j.state === "running" || j.state === "queued"),
    [jobs],
  );
  const runningJobs = useMemo(
    () => activeJobs.filter((j) => j.state === "running"),
    [activeJobs],
  );
  const hasAnySessionClock = runningJobs.some((j) => Boolean(j.session_started_at));
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!hasAnySessionClock) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 2000);
    return () => window.clearInterval(id);
  }, [hasAnySessionClock]);
  const totalLiveCu = useMemo(() => {
    let sum = 0;
    let has = false;
    for (const j of runningJobs) {
      const c = jobLiveCu(j, nowMs);
      if (c !== null) {
        sum += c;
        has = true;
      }
    }
    return has ? sum : null;
  }, [runningJobs, nowMs]);
  const historyJobs = useMemo(
    () => jobs.filter((j) => j.state !== "running" && j.state !== "queued").slice(-20).reverse(),
    [jobs],
  );
  const sessions = doctor?.colab?.sessions ?? [];
  const telemetrySessions = sessionTelemetry?.sessions ?? [];
  const isParallel = runningJobs.length > 1;
  const idleTelemetrySessions = useMemo(
    () => telemetrySessions.filter((s) => s.source !== "job"),
    [telemetrySessions],
  );
  const resumableSessions = useMemo(() => {
    const list = activeSessions.length > 0 ? activeSessions : activeSession ? [activeSession] : [];
    const runningNames = new Set(runningJobs.map((j) => j.session_name).filter(Boolean));
    return list.filter((s) => !runningNames.has(s.session));
  }, [activeSessions, activeSession, runningJobs]);

  const primaryTelemetry = runningJobs[0]?.telemetry ?? sessionTelemetry?.telemetry ?? null;
  const primaryGpuInfo = runningJobs[0]?.gpu ?? sessionTelemetry?.gpu_info ?? null;
  const hasConnectedGpu =
    sessions.length > 0 ||
    telemetrySessions.length > 0 ||
    Boolean(sessionTelemetry?.connected) ||
    runningJobs.length > 0;

  const handleRefreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshDoctor(true), refreshJobs(), refreshTelemetry(true)]);
    } finally {
      setRefreshing(false);
    }
  };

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
      notify("Yarım kalan oturum devam ettiriliyor.", "info");
      await refreshJobs();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Oturum devam ettirilemedi.", "error");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Sade Üst Çubuk */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-4 border-b border-border/80 bg-sidebar/60 px-6">
        <div className="flex items-center gap-2.5">
          <Activity className="size-4 text-muted-foreground" aria-hidden="true" />
          <h1 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
            Akış & Oturum
          </h1>
          {activeJobs.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-status-working/12 px-2.5 py-0.5 text-[11px] font-medium text-status-working">
              <span className="size-1.5 rounded-full bg-status-working" aria-hidden="true" />
              <span>
                {isParallel
                  ? `${runningJobs.length} paralel oturum${activeJobs.length > runningJobs.length ? ` · +${activeJobs.length - runningJobs.length} sırada` : ""}`
                  : `${activeJobs.length} aktif görev`}
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-[11px] text-muted-foreground">
              <span className="size-1.5 rounded-full bg-status-ready" aria-hidden="true" />
              <span>Hazır</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {doctor?.colab?.logged_in ? (
            <span className="rounded-lg border border-border/70 bg-card/60 px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-foreground">
              {typeof doctor.colab.balance === "number"
                ? `${doctor.colab.balance.toFixed(2)} CU`
                : "Colab Bağlı"}
            </span>
          ) : (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => openSettings("accounts")}
            >
              Colab Hesabı Bağla
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={refreshing}
            onClick={() => void handleRefreshAll()}
            className="h-7 gap-1.5 border-border/80 bg-card/60 px-2.5 text-xs"
          >
            <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} aria-hidden="true" />
            <span>Yenile</span>
          </Button>
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-7 px-6 py-6">
          {/* 1. Sıraya Alınan ve Aktif Üretimler (6 Aşamalı İlerleme Şeması ile) */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-medium text-muted-foreground">
                Üretim Kuyruğu {activeJobs.length > 0 ? `(${activeJobs.length})` : ""}
              </h2>
              {activeJobs.length > 0 && (
                <span className="font-mono text-[11px] text-muted-foreground">
                  Oturum → Paket → Kurulum → Model → Üretim → Teslim
                </span>
              )}
            </div>

            {activeJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border/75 bg-card/25 px-6 py-10 text-center">
                <p className="text-xs font-medium text-foreground">
                  Şu an çalışan veya sırada bekleyen üretim yok
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Bir projeden Üret dediğinde tüm aşamalar ve canlı çıktı ilerlemesi burada görünür.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3.5">
                {activeJobs.map((job) => (
                  <LiveProductionMonitor
                    key={job.id}
                    job={job}
                    compact={false}
                    showLogsToggle
                    hideTelemetry={!isParallel}
                    onSelectDelivered={(proj) => openProject(proj)}
                  />
                ))}
              </div>
            )}
          </section>

          {/* 2. Colab Oturumları & Canlı Donanım Metrikleri */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <h2 className="text-xs font-medium text-muted-foreground">
                  {isParallel || sessions.length > 1 ? "Colab Oturumları & Donanım" : "Colab Oturumu & Donanım"}
                </h2>
              </div>
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {Math.max(sessions.length, runningJobs.length) > 0
                  ? `${Math.max(sessions.length, runningJobs.length)} aktif oturum${totalLiveCu !== null ? ` · ~${totalLiveCu.toFixed(2)} CU` : ""}`
                  : totalLiveCu !== null
                    ? `~${totalLiveCu.toFixed(2)} CU`
                    : "0 aktif oturum · kredi harcanmıyor"}
              </span>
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
                  />
                )}

                {isParallel && idleTelemetrySessions.length > 0 && (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {idleTelemetrySessions.map((entry, idx) => (
                      <TelemetryPanel
                        key={entry.session || `idle-${idx}`}
                        telemetry={entry.telemetry}
                        gpuInfo={entry.gpu_info}
                        sessionName={entry.session}
                        connected
                        probing={probingTelemetry}
                        onProbe={() => void refreshTelemetry(true)}
                        compact
                      />
                    ))}
                  </div>
                )}

                {sessions.length > 0 && (
                  <div className="flex flex-col divide-y divide-border/50 overflow-hidden rounded-xl border border-border/75 bg-card/55">
                    {sessions.map((s) => {
                      const parsed = parseSessionName(s);
                      return (
                        <div
                          key={s}
                          className="flex items-center justify-between gap-3 px-4 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="size-2 shrink-0 rounded-full bg-status-ready" aria-hidden="true" />
                            <span className="truncate font-mono text-xs text-foreground" title={s}>
                              {parsed.id}
                            </span>
                            {parsed.detail && (
                              <span className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline">
                                · {parsed.detail}
                              </span>
                            )}
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            disabled={busyAction === `stop-${s}`}
                            onClick={() => handleStopSession(s)}
                            className="h-7 shrink-0 gap-1.5 px-2.5 text-xs text-status-error hover:bg-status-error/10 hover:text-status-error"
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
              <div className="flex items-center justify-between rounded-xl border border-border/75 bg-card/45 px-4 py-3 text-xs text-muted-foreground">
                <span>Açık GPU oturumu bulunmuyor.</span>
                <span className="font-mono text-[11px] tabular-nums">0 CU / saat</span>
              </div>
            )}

            {resumableSessions.length > 0 && (
              <div className="flex flex-col gap-2">
                {resumableSessions.map((sess) => (
                  <div
                    key={sess.session}
                    className="flex items-center justify-between gap-3 rounded-xl border border-status-working/30 bg-status-working/8 px-4 py-3 text-xs"
                  >
                    <span className="min-w-0 truncate text-muted-foreground">
                      Yarım kalan oturum:{" "}
                      <strong className="font-medium text-foreground">{sess.gpu}</strong>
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

          {/* 3. Son Çalışmalar (Geçmiş) */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-medium text-muted-foreground">
                Son Çalışmalar {historyJobs.length > 0 ? `(${historyJobs.length})` : ""}
              </h2>
            </div>

            {historyJobs.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-xs text-muted-foreground">
                Henüz tamamlanmış görev kaydı yok.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-xl border border-border/75 bg-card/55">
                {historyJobs.map((job) => {
                  const ok = job.state === "done";
                  const delivered = job.delivered ?? [];
                  return (
                    <div key={job.id} className="flex flex-col gap-2.5 px-4 py-3.5">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs">
                            {ok ? (
                              <CheckCircle2 className="size-3.5 shrink-0 text-status-ready" aria-hidden="true" />
                            ) : (
                              <XCircle className="size-3.5 shrink-0 text-status-error" aria-hidden="true" />
                            )}
                            <button
                              type="button"
                              onClick={() => job.project && openProject(job.project)}
                              className="inline-flex min-w-0 items-center gap-1 truncate font-medium text-foreground hover:underline"
                            >
                              <span className="truncate">{humanizeProjectName(job.project)}</span>
                              <ArrowUpRight className="size-3 shrink-0 opacity-50" aria-hidden="true" />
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
                          {job.result?.summary && (
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {job.result.summary}
                            </p>
                          )}
                          {!ok && (job.result?.remaining_stages?.length ?? 0) > 0 && (
                            <div className="mt-2">
                              <Button
                                type="button"
                                size="xs"
                                variant="secondary"
                                onClick={() =>
                                  requestRun({
                                    title: `Kalan Aşamalardan Devam (${job.project})`,
                                    kind: "pipeline",
                                    project: job.project,
                                    projects: job.projects?.length > 1 ? job.projects : undefined,
                                    stages: job.result!.remaining_stages,
                                  })
                                }
                              >
                                <Play className="size-3" aria-hidden="true" />
                                <span>
                                  Kalan Aşamalardan Devam ({job.result!.remaining_stages!.join(" → ")})
                                </span>
                              </Button>
                            </div>
                          )}
                        </div>

                        <div className="shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                          {job.result?.seconds != null && <div>{fmtSecs(job.result.seconds)}</div>}
                          {job.result?.cu_spent != null && <div>{job.result.cu_spent.toFixed(2)} CU</div>}
                        </div>
                      </div>

                      {delivered.length > 0 && (
                        <div className="flex items-center gap-2 overflow-x-auto pt-0.5">
                          {delivered.slice(-8).map((d, idx) => (
                            <button
                              key={`${d.project}:${d.rel}`}
                              type="button"
                              onClick={() =>
                                openLightbox(
                                  delivered.slice(-8).map((x) => ({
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
                              className="size-12 shrink-0 overflow-hidden rounded-lg border border-border bg-black hover:border-foreground/50"
                              title={d.id}
                            >
                              {d.kind === "image" ? (
                                <img src={d.url} alt={d.id} className="size-full object-cover" />
                              ) : (
                                <div className="flex size-full items-center justify-center text-foreground">
                                  <Film className="size-4" />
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
    </div>
  );
}
