import { useState } from "react";
import {
  Check,
  Columns2,
  MessageSquare,
  RotateCcw,
  Star,
  Trash2,
} from "lucide-react";
import { PhotoHistoryItem, ShotHistoryItem } from "@/api";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type VersionItem = (ShotHistoryItem | PhotoHistoryItem) & {
  steps?: number | null;
  preset?: string | null;
  realism_people?: boolean | null;
  upscale_2k?: boolean | null;
  audio_lock?: boolean;
};

type Props = {
  kind: "shot" | "photo";
  items: VersionItem[];
  loading?: boolean;
  onSelectWinner: (runId: string, restoreSettings: boolean) => Promise<void>;
  onSaveNote: (runId: string, note: string) => Promise<void>;
  onDeleteVersion: (runId: string) => Promise<void>;
  onOpenCompare: (runIdA: string, runIdB: string) => void;
};

function fmtShortTime(iso: string | null): string {
  if (!iso) return "";
  const m = iso.match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return iso.slice(0, 16);
  return `${m[3]}.${m[2]} ${m[4]}:${m[5]}`;
}

function qualitySummary(it: VersionItem, kind: "shot" | "photo"): string {
  if (kind === "photo") {
    const ph = it as PhotoHistoryItem;
    return [ph.variant === "base" ? "Base" : "Distilled", ph.seed ? `#${ph.seed}` : ""].filter(Boolean).join(" · ");
  }
  const parts: string[] = [];
  if (it.preset === "anyflow2") parts.push("4-adım AF2");
  else if (it.steps) parts.push(`${it.steps} adım`);
  else if (it.preset) parts.push(it.preset);
  if (it.realism_people) parts.push("Yüz Pro");
  if (it.upscale_2k) parts.push("2K");
  if (it.audio_lock) parts.push("Ses Kilidi");
  if (it.seed != null) parts.push(`#${it.seed}`);
  return parts.join(" · ") || it.label;
}

export function VersionStrip({
  kind,
  items,
  loading = false,
  onSelectWinner,
  onSaveNote,
  onDeleteVersion,
  onOpenCompare,
}: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VersionItem | null>(null);
  const [restoreSettingsToo, setRestoreSettingsToo] = useState(false);

  if (loading && items.length === 0) {
    return (
      <div className="rounded-xl border border-border/70 bg-card/50 px-3 py-2 text-[11px] text-muted-foreground">
        Sürümler yükleniyor…
      </div>
    );
  }

  if (items.length === 0) return null;

  const activeItem = items.find((x) => x.active) ?? items[0];
  const secondItem = items.find((x) => x.run_id !== activeItem.run_id) ?? null;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card/70 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-medium text-foreground">Üretim Sürümleri ({items.length})</span>
          <span className="text-[11px] text-muted-foreground">
            Hiçbir render silinmez; beğendiğinizi 0 CU ile kazanan seçin
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground select-none">
            <input
              type="checkbox"
              checked={restoreSettingsToo}
              onChange={(e) => setRestoreSettingsToo(e.target.checked)}
              className="size-3 rounded accent-primary"
            />
            <span>Ayarları da geri yükle</span>
          </label>

          {(kind === "shot" || secondItem) && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => onOpenCompare(activeItem.run_id, secondItem?.run_id ?? activeItem.run_id)}
              className="h-6.5 gap-1 px-2 text-[11px]"
            >
              <Columns2 className="size-3" aria-hidden="true" />
              <span>{kind === "shot" ? "Yan Yana Karşılaştır (2-6)" : "A/B Karşılaştır"}</span>
            </Button>
          )}
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {items.map((it, idx) => {
          const vNum = items.length - idx;
          const busy = busyId === it.run_id;
          const isEditing = editingId === it.run_id;
          return (
            <div
              key={it.run_id}
              className={cn(
                "flex w-56 shrink-0 flex-col gap-1.5 rounded-lg border p-2 text-xs transition-colors",
                it.active
                  ? "border-primary/60 bg-primary/10"
                  : "border-border/80 bg-background/70 hover:border-input",
              )}
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                    v{vNum}
                  </span>
                  {it.active && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground">
                      <Star className="size-2.5 fill-current" aria-hidden="true" />
                      <span>Aktif</span>
                    </span>
                  )}
                </div>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {fmtShortTime(it.created_at)}
                </span>
              </div>

              <div className="truncate font-mono text-[10px] text-muted-foreground" title={qualitySummary(it, kind)}>
                {qualitySummary(it, kind)}
              </div>

              {isEditing ? (
                <div className="flex items-center gap-1">
                  <Input
                    autoFocus
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setBusyId(it.run_id);
                        void onSaveNote(it.run_id, noteDraft).finally(() => {
                          setBusyId(null);
                          setEditingId(null);
                        });
                      } else if (e.key === "Escape") {
                        setEditingId(null);
                      }
                    }}
                    placeholder="Kısa not…"
                    className="h-6 px-1.5 text-[11px]"
                  />
                  <Button
                    type="button"
                    size="icon-xs"
                    disabled={busy}
                    onClick={() => {
                      setBusyId(it.run_id);
                      void onSaveNote(it.run_id, noteDraft).finally(() => {
                        setBusyId(null);
                        setEditingId(null);
                      });
                    }}
                    title="Notu kaydet"
                  >
                    <Check className="size-3" />
                  </Button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(it.run_id);
                    setNoteDraft(it.note || "");
                  }}
                  className="flex items-center gap-1 truncate rounded px-1 py-0.5 text-left text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                  title="Sürüm notu ekle veya düzenle"
                >
                  <MessageSquare className="size-2.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{it.note ? it.note : "Not ekle…"}</span>
                </button>
              )}

              <div className="mt-auto flex items-center justify-between gap-1 pt-1">
                {!it.active ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    disabled={busy}
                    onClick={() => {
                      setBusyId(it.run_id);
                      void onSelectWinner(it.run_id, restoreSettingsToo).finally(() => setBusyId(null));
                    }}
                    className="h-6 flex-1 gap-1 px-2 text-[10px]"
                  >
                    <RotateCcw className="size-2.5" aria-hidden="true" />
                    <span>Kazanan Seç</span>
                  </Button>
                ) : (
                  <span className="flex-1 text-[10px] font-medium text-primary">Aktif kazanan</span>
                )}

                {items.length >= 2 && (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    title="Aktif sürümle A/B karşılaştır"
                    onClick={() => {
                      const other =
                        it.run_id === activeItem.run_id ? (secondItem?.run_id ?? it.run_id) : activeItem.run_id;
                      onOpenCompare(other, it.run_id);
                    }}
                    className="size-6 text-muted-foreground hover:text-foreground"
                  >
                    <Columns2 className="size-3" />
                  </Button>
                )}

                {!it.active && (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    disabled={busy}
                    title="Bu eski sürümü sil"
                    aria-label={`v${vNum} sürümünü sil`}
                    onClick={() => setDeleteTarget(it)}
                    className="size-6 text-muted-foreground hover:bg-status-error/10 hover:text-status-error"
                  >
                    <Trash2 className="size-3" />
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Sürümü Sil"
        description={
          deleteTarget
            ? `"${deleteTarget.run_id}" üretim sürümü diskten kalıcı olarak silinecek. Aktif sürüm etkilenmez.`
            : ""
        }
        confirmLabel="Sürümü Sil"
        destructive
        busy={Boolean(deleteTarget && busyId === deleteTarget.run_id)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const rid = deleteTarget.run_id;
          setBusyId(rid);
          try {
            await onDeleteVersion(rid);
            setDeleteTarget(null);
          } finally {
            setBusyId(null);
          }
        }}
      />
    </div>
  );
}
