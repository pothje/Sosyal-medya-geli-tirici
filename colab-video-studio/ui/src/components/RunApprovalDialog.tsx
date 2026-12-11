import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Cpu, Loader2, Play, ShieldAlert } from "lucide-react";
import { api, fmtSecs, RunPlan } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useStudio } from "@/context/StudioContext";

export function RunApprovalDialog() {
  const {
    pendingRun,
    clearPendingRun,
    doctor,
    settings,
    refreshJobs,
    setJobsOpen,
    openSettings,
    notify,
  } = useStudio();

  const [gpuOverride, setGpuOverride] = useState<string>("__default__");
  const [fallbackGpu, setFallbackGpu] = useState<string>("G4");
  const [waitMin, setWaitMin] = useState<number>(0);
  const [plan, setPlan] = useState<RunPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingRun) {
      setPlan(null);
      setErr(null);
      return;
    }
    setGpuOverride(pendingRun.gpu || "__default__");
    setFallbackGpu(settings ? (settings.fallback_gpu || "none") : "G4");
    setWaitMin(settings?.wait_capacity_min ?? 0);
  }, [pendingRun, settings?.wait_capacity_min, settings?.fallback_gpu]);

  useEffect(() => {
    if (!pendingRun) return;
    let alive = true;
    setLoading(true);
    setErr(null);
    const chosenGpu = gpuOverride === "__default__" ? undefined : gpuOverride;
    const promise =
      pendingRun.projects && pendingRun.projects.length > 1
        ? api.batchRunPlan(pendingRun.projects, {
            kind: pendingRun.kind === "media" ? "generate" : pendingRun.kind,
            force: pendingRun.force,
            gpu: chosenGpu,
            stages: pendingRun.stages,
          })
        : api.runPlan(pendingRun.project || pendingRun.projects?.[0] || "", {
            kind: pendingRun.kind,
            only: pendingRun.only,
            force: pendingRun.force,
            draft: pendingRun.draft,
            seeds: pendingRun.seeds,
            gpu: chosenGpu,
            stages: pendingRun.stages,
            task: pendingRun.media_params?.task,
            shot_id: pendingRun.media_params?.shot_id,
            upscaler: pendingRun.media_params?.upscaler,
          });
    promise
      .then((res) => {
        if (alive) setPlan(res);
      })
      .catch((e) => {
        if (alive) setErr(e instanceof Error ? e.message : "Üretim planı hesaplanamadı.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [pendingRun, gpuOverride]);

  const colabConnected = Boolean(doctor?.colab?.logged_in);

  const handleConfirm = async () => {
    if (!pendingRun || !plan || plan.nothing_to_do) return;
    setSubmitting(true);
    const chosenGpu = gpuOverride === "__default__" ? undefined : gpuOverride;
    const chosenFallback = fallbackGpu === "none" ? null : fallbackGpu;
    try {
      if (pendingRun.projects && pendingRun.projects.length > 1) {
        await api.batch(pendingRun.kind === "media" ? "generate" : pendingRun.kind, pendingRun.projects, {
          plan_id: plan.plan_id,
          force: pendingRun.force,
          gpu: chosenGpu,
          fallback_gpu: chosenFallback,
          wait_capacity_min: waitMin,
        });
      } else {
        const targetProj = pendingRun.project || pendingRun.projects?.[0] || "";
        await api.start(targetProj, pendingRun.kind, {
          plan_id: plan.plan_id,
          only: pendingRun.only,
          force: pendingRun.force,
          draft: pendingRun.draft,
          seeds: pendingRun.seeds,
          gpu: chosenGpu,
          fallback_gpu: chosenFallback,
          stages: pendingRun.stages,
          wait_capacity_min: waitMin,
          ...(pendingRun.kind === "media" ? pendingRun.media_params ?? {} : {}),
        });
      }
      notify(`${pendingRun.title} Colab kuyruğuna eklendi.`, "success");
      clearPendingRun();
      await refreshJobs();
      setJobsOpen(true);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Üretim başlatılamadı.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={Boolean(pendingRun)} onOpenChange={(v) => !v && clearPendingRun()}>
      <DialogContent
        className="sm:max-w-lg"
        onKeyDown={(e) => {
          // Yanlışlıkla Enter ile CU harcamayı önle — kullanıcı açıkça butona tıklamalı
          if (e.key === "Enter") e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Cpu className="size-4" aria-hidden="true" />
            <span>{pendingRun?.title || "Colab Üretim Onayı"}</span>
          </DialogTitle>
          <DialogDescription>
            Başlamadan önce aşamaları, seçilen GPU sınıfını ve tahmini Colab kredi (CU) maliyetini
            onaylayın. Bu ekran 0 CU harcar.
          </DialogDescription>
        </DialogHeader>

        {loading && !plan ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            <span>Plan ve kredi tahmini hesaplanıyor…</span>
          </div>
        ) : err ? (
          <div className="rounded-lg border border-status-error/30 bg-status-error/10 p-3 text-xs text-status-error">
            {err}
          </div>
        ) : plan ? (
          <div className="flex flex-col gap-4">
            {/* Aşama Dökümü */}
            <div className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
              {plan.stages.map((st) => {
                const modelLabels: Record<string, string> = {
                  flux3_klein: "FLUX 3 Image Klein",
                  qwen_image21: "Qwen-Image 2.1",
                  flux2_dev: "FLUX.2 Dev",
                  qwen_edit: "Qwen-Image-Edit",
                  ltx25: "LTX-2.5",
                  minimax_h3: "MiniMax-H3",
                  kandinsky6: "Kandinsky 6.0 Pro",
                  wan22: "Wan 2.2",
                  wan_vace: "Wan 2.2 VACE",
                  infinitetalk: "InfiniteTalk",
                  blender: "Blender Cycles",
                  seedvr2: "SeedVR2 Büyütme",
                };
                const modelLabel = st.model ? modelLabels[st.model] || st.model : null;
                return (
                <div key={st.stage} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                      <span>{st.label}</span>
                      {modelLabel && (
                        <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                          {modelLabel}
                        </span>
                      )}
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {st.gpu}
                      </span>
                      {st.profile && (
                        <span className="truncate font-mono text-[10px] text-muted-foreground">
                          {st.profile}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {st.items.length} öğe üretilecek
                      {st.skipped > 0 ? ` · ${st.skipped} güncel atlandı` : ""}
                      {st.gb > 0 ? ` · ~${st.gb} GB` : ""}
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <div className="text-foreground">~{st.est_cu.toFixed(2)} CU</div>
                    <div className="text-[10px] text-muted-foreground">{fmtSecs(st.est_seconds)}</div>
                  </div>
                </div>
                );
              })}

              {/* Toplam Satırı */}
              <div className="flex items-center justify-between bg-muted/30 px-3.5 py-2.5 text-xs font-medium">
                <span className="text-foreground">
                  Toplam ({plan.total_items} çıktı · ~{fmtSecs(plan.total_seconds)})
                </span>
                <div className="text-right font-mono tabular-nums">
                  <span className="text-sm text-foreground">~{plan.total_cu.toFixed(2)} CU</span>
                  {plan.balance_cu != null && (
                    <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                      / Bakiye: {plan.balance_cu.toFixed(2)} CU
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* GPU, Yedek GPU ve Kapasite Bekleme Seçenekleri */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="approval-gpu" className="text-xs text-muted-foreground">
                  GPU Sınıfı
                </Label>
                <Select value={gpuOverride} onValueChange={setGpuOverride}>
                  <SelectTrigger id="approval-gpu" className="h-8 w-full min-w-0 bg-card text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default__">Ayar Varsayılanı</SelectItem>
                    <SelectItem value="T4">T4 · 1.2 CU/sa (Ekonomik)</SelectItem>
                    <SelectItem value="L4">L4 · 3.0 CU/sa (Hızlı/Taslak)</SelectItem>
                    <SelectItem value="A100">A100 · 9.0 CU/sa (Tam Kalite)</SelectItem>
                    <SelectItem value="G4">G4 · 9.0 CU/sa (96 GB Blackwell)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex min-w-0 flex-col gap-1.5">
                <Label htmlFor="approval-fallback-gpu" className="text-xs text-muted-foreground">
                  Yedek GPU (Yoğunlukta)
                </Label>
                <Select value={fallbackGpu} onValueChange={setFallbackGpu}>
                  <SelectTrigger id="approval-fallback-gpu" className="h-8 w-full min-w-0 bg-card text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Kapalı</SelectItem>
                    <SelectItem value="G4">G4 (96 GB · Önerilen)</SelectItem>
                    <SelectItem value="A100">A100 (40/80 GB)</SelectItem>
                    <SelectItem value="L4">L4 (24 GB)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex min-w-0 flex-col gap-1.5">
                <Label htmlFor="approval-wait" className="text-xs text-muted-foreground">
                  Boş Kart Bekleme
                </Label>
                <Select value={String(waitMin)} onValueChange={(v) => setWaitMin(Number(v))}>
                  <SelectTrigger id="approval-wait" className="h-8 w-full min-w-0 bg-card text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Bekleme (0 dk)</SelectItem>
                    <SelectItem value="15">15 dk boyunca dene</SelectItem>
                    <SelectItem value="30">30 dk boyunca dene</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Uyarılar & Limit Denetimi */}
            {!colabConnected && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-status-error/30 bg-status-error/10 p-3 text-xs text-status-error">
                <span className="flex items-center gap-2">
                  <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
                  <span>Google Colab hesabı bağlı değil.</span>
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    clearPendingRun();
                    openSettings("accounts");
                  }}
                >
                  Hesap Bağla
                </Button>
              </div>
            )}

            {plan.nothing_to_do && (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground">
                <CheckCircle2 className="size-4 shrink-0 text-status-ready" aria-hidden="true" />
                <span>Seçilen tüm çıktılar zaten güncel; harcanacak kredi yok.</span>
              </div>
            )}

            {plan.warnings.length > 0 && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-status-working/30 bg-status-working/10 p-3 text-xs text-status-working">
                {plan.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={clearPendingRun}>
            Vazgeç
          </Button>
          <Button
            type="button"
            disabled={submitting || loading || !plan || plan.nothing_to_do || !colabConnected}
            onClick={handleConfirm}
          >
            {submitting ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="size-3.5" aria-hidden="true" />
            )}
            <span>
              {plan && !plan.nothing_to_do
                ? `Onayla ve Başlat (~${plan.total_cu.toFixed(2)} CU)`
                : "Başlat"}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
