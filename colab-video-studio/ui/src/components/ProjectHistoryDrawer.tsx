import { useCallback, useEffect, useState } from "react";
import { Columns2, GitBranch, History, Loader2, RotateCcw } from "lucide-react";
import { api, ProjectRevisionItem, slugify } from "@/api";
import { ConfirmDialog, PromptDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectName: string;
  onRestored: () => Promise<void>;
  onForked: (newProjectName: string) => Promise<void>;
  onOpenVideoCompare?: () => void;
  notify: (msg: string, kind?: "info" | "success" | "error") => void;
};

function fmtDate(iso: string): string {
  const m = iso.match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):?(\d{2})?/);
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]} · ${m[4]}:${m[5]}`;
}

export function ProjectHistoryDrawer({
  open,
  onOpenChange,
  projectName,
  onRestored,
  onForked,
  onOpenVideoCompare,
  notify,
}: Props) {
  const [rows, setRows] = useState<ProjectRevisionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<ProjectRevisionItem | null>(null);
  const [forkTarget, setForkTarget] = useState<ProjectRevisionItem | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!projectName) return;
    setLoading(true);
    try {
      const res = await api.projectHistory(projectName);
      setRows(res.history ?? []);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Proje geçmişi okunamadı.", "error");
    } finally {
      setLoading(false);
    }
  }, [projectName, notify]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[84vh] w-[92vw] max-w-2xl flex-col gap-3 overflow-hidden sm:max-w-2xl">
          <DialogHeader className="shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
              <DialogTitle className="flex items-center gap-2 text-base">
                <History className="size-4 text-primary" aria-hidden="true" />
                <span>Proje Değişiklik Geçmişi</span>
              </DialogTitle>
              {onOpenVideoCompare && (
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenVideoCompare();
                  }}
                  className="h-7 gap-1.5 px-2.5 text-xs"
                >
                  <Columns2 className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Videoları Yan Yana Karşılaştır</span>
                </Button>
              )}
            </div>
            <DialogDescription className="text-xs text-muted-foreground">
              Projede kaydettiğiniz her değişiklik otomatik yedeklenir. Eski bir ayara güvenle geri dönebilir, paralel
              denemek için yeni proje olarak dallanabilir veya üretilen videoları yan yana karşılaştırabilirsiniz.
            </DialogDescription>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                <span>Geçmiş yükleniyor…</span>
              </div>
            ) : rows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                Henüz kayıtlı proje geçmişi yok. İlk değişikliği kaydettiğinizde burada görünür.
              </div>
            ) : (
              rows.map((rev) => (
                <div
                  key={rev.rev_id}
                  className={cn(
                    "flex flex-col gap-2 rounded-xl border p-3 text-xs",
                    rev.current
                      ? "border-primary/50 bg-primary/8"
                      : "border-border bg-card/70 hover:border-input",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                        v{rev.version}
                      </span>
                      {rev.current && (
                        <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground">
                          Güncel
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {fmtDate(rev.created_at)}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {rev.model || "?"} · {rev.shot_count} sahne · {rev.photo_count} fotoğraf
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {rev.diffs.map((d, idx) => (
                      <span
                        key={idx}
                        className="rounded-md border border-border/80 bg-background/80 px-2 py-0.5 text-[11px] text-foreground/90"
                      >
                        {d}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-0.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => setForkTarget(rev)}
                      className="h-6.5 gap-1 text-[11px]"
                    >
                      <GitBranch className="size-3" aria-hidden="true" />
                      <span>Dallan (Yeni Proje)</span>
                    </Button>
                    {!rev.current && (
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        onClick={() => setRestoreTarget(rev)}
                        className="h-6.5 gap-1 text-[11px]"
                      >
                        <RotateCcw className="size-3" aria-hidden="true" />
                        <span>Bu Ayara Geri Dön</span>
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onOpenChange={(v) => !v && setRestoreTarget(null)}
        title="Eski Proje Ayarına Geri Dön"
        description={
          restoreTarget
            ? `v${restoreTarget.version} (${fmtDate(restoreTarget.created_at)}) kaydı yüklenecek. Mevcut hâliniz önce otomatik yedeklenir, hiçbir değişiklik kaybolmaz.`
            : ""
        }
        confirmLabel="Geri Dön"
        busy={busy}
        onConfirm={async () => {
          if (!restoreTarget) return;
          setBusy(true);
          try {
            await api.projectHistoryRestore(projectName, restoreTarget.rev_id);
            setRestoreTarget(null);
            await onRestored();
            await load();
            notify(`v${restoreTarget.version} ayarına geri dönüldü.`, "success");
          } catch (e) {
            notify(e instanceof Error ? e.message : "Geri yüklenemedi.", "error");
          } finally {
            setBusy(false);
          }
        }}
      />

      <PromptDialog
        open={Boolean(forkTarget)}
        onOpenChange={(v) => !v && setForkTarget(null)}
        title="Bu Sürümden Yeni Proje Olarak Dallan"
        description={
          forkTarget
            ? `v${forkTarget.version} ayarları ve proje varlıkları (04_assets) yeni bir proje klasörüne kopyalanır.`
            : ""
        }
        initialValue={forkTarget ? `${projectName}_v${forkTarget.version}` : ""}
        placeholder="yeni_deney_projesi"
        confirmLabel="Dallan & Aç"
        busy={busy}
        onSubmit={async (rawName) => {
          if (!forkTarget) return;
          const clean = slugify(rawName);
          if (!clean) {
            notify("Geçerli bir proje adı girin.", "error");
            return;
          }
          setBusy(true);
          try {
            const res = await api.projectHistoryFork(projectName, forkTarget.rev_id, clean);
            setForkTarget(null);
            onOpenChange(false);
            await onForked(res.result.name);
            notify(`Yeni dal oluşturuldu: ${res.result.name}`, "success");
          } catch (e) {
            notify(e instanceof Error ? e.message : "Dallanamadı.", "error");
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}
