import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Pause,
  Play,
  Star,
  Volume2,
  VolumeX,
} from "lucide-react";
import { PhotoHistoryItem, ShotHistoryItem } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

type CompareItem = (ShotHistoryItem | PhotoHistoryItem) & {
  steps?: number | null;
  preset?: string | null;
  realism_people?: boolean | null;
  upscale_2k?: boolean | null;
  audio_lock?: boolean;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: "shot" | "photo";
  title: string;
  fps?: number;
  items: CompareItem[];
  initialA: string | null;
  initialB: string | null;
  onPickWinner: (runId: string, restoreSettings: boolean) => Promise<void>;
};

function labelOf(it: CompareItem, idx: number, total: number): string {
  const vNum = total - idx;
  const tag = it.preset === "anyflow2" ? "4-adım AF2" : it.steps ? `${it.steps} adım` : it.label;
  return `v${vNum}${it.active ? " ★" : ""} · ${tag}${it.note ? ` — ${it.note}` : ""}`;
}

export function VersionCompareDialog({
  open,
  onOpenChange,
  kind,
  title,
  fps = 24,
  items,
  initialA,
  initialB,
  onPickWinner,
}: Props) {
  const [idA, setIdA] = useState<string>(initialA ?? items[0]?.run_id ?? "");
  const [idB, setIdB] = useState<string>(initialB ?? items[1]?.run_id ?? items[0]?.run_id ?? "");
  const [playing, setPlaying] = useState(false);
  const [audioSide, setAudioSide] = useState<"A" | "B" | "mute">("A");
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [restoreSettings, setRestoreSettings] = useState(false);
  const [busySide, setBusySide] = useState<"A" | "B" | null>(null);

  const vidARef = useRef<HTMLVideoElement | null>(null);
  const vidBRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!open) {
      setPlaying(false);
      return;
    }
    // Arka plandaki tum videolari durdur (cift ses imkansiz)
    document.querySelectorAll("video").forEach((v) => {
      if (v !== vidARef.current && v !== vidBRef.current && !v.paused) v.pause();
    });
    setIdA(initialA ?? items[0]?.run_id ?? "");
    setIdB(initialB ?? items[1]?.run_id ?? items[0]?.run_id ?? "");
    setPlaying(false);
    setCurrentTime(0);
  }, [open, initialA, initialB, items]);

  const itemA = items.find((x) => x.run_id === idA) ?? items[0] ?? null;
  const itemB = items.find((x) => x.run_id === idB) ?? items[1] ?? items[0] ?? null;

  useEffect(() => {
    if (vidARef.current) vidARef.current.muted = audioSide !== "A";
    if (vidBRef.current) vidBRef.current.muted = audioSide !== "B";
  }, [audioSide, idA, idB, open]);

  const syncSeek = useCallback((t: number) => {
    const clamped = Math.max(0, t);
    if (vidARef.current) vidARef.current.currentTime = Math.min(clamped, vidARef.current.duration || clamped);
    if (vidBRef.current) vidBRef.current.currentTime = Math.min(clamped, vidBRef.current.duration || clamped);
    setCurrentTime(clamped);
  }, []);

  const toggleSyncPlay = useCallback(() => {
    const a = vidARef.current;
    const b = vidBRef.current;
    if (!a || !b) return;
    if (a.paused) {
      b.currentTime = Math.min(a.currentTime, b.duration || a.currentTime);
      void a.play().catch(() => undefined);
      void b.play().catch(() => undefined);
      setPlaying(true);
    } else {
      a.pause();
      b.pause();
      setPlaying(false);
    }
  }, []);

  const stepSync = useCallback(
    (delta: number) => {
      vidARef.current?.pause();
      vidBRef.current?.pause();
      setPlaying(false);
      syncSeek(currentTime + delta / Math.max(1, fps));
    },
    [currentTime, fps, syncSeek],
  );

  const pick = async (side: "A" | "B", it: CompareItem | null) => {
    if (!it) return;
    setBusySide(side);
    try {
      await onPickWinner(it.run_id, restoreSettings);
      onOpenChange(false);
    } finally {
      setBusySide(null);
    }
  };

  if (!itemA || !itemB) return null;

  const diffRows: { label: string; a: string; b: string; changed: boolean }[] = [
    {
      label: "Ön Ayar / Adım",
      a: `${itemA.preset || "-"} (${itemA.steps ?? "-"})`,
      b: `${itemB.preset || "-"} (${itemB.steps ?? "-"})`,
      changed: itemA.preset !== itemB.preset || itemA.steps !== itemB.steps,
    },
    {
      label: "Yüz Pro / 2K",
      a: [itemA.realism_people ? "Yüz Pro" : "", itemA.upscale_2k ? "2K" : ""].filter(Boolean).join(" + ") || "Standart",
      b: [itemB.realism_people ? "Yüz Pro" : "", itemB.upscale_2k ? "2K" : ""].filter(Boolean).join(" + ") || "Standart",
      changed: Boolean(itemA.realism_people) !== Boolean(itemB.realism_people) || Boolean(itemA.upscale_2k) !== Boolean(itemB.upscale_2k),
    },
    {
      label: "Seed",
      a: String(itemA.seed ?? "-"),
      b: String(itemB.seed ?? "-"),
      changed: itemA.seed !== itemB.seed,
    },
    {
      label: "Süre / GPU",
      a: `${itemA.seconds ? `${Math.round(itemA.seconds)} sn` : "-"} · ${itemA.gpu || "-"}`,
      b: `${itemB.seconds ? `${Math.round(itemB.seconds)} sn` : "-"} · ${itemB.gpu || "-"}`,
      changed: false,
    },
  ];

  const promptChanged = (itemA.full_prompt || itemA.prompt) !== (itemB.full_prompt || itemB.prompt);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[96vw] max-w-6xl flex-col gap-3 overflow-hidden p-4 sm:max-w-6xl">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Columns2 className="size-4 text-primary" aria-hidden="true" />
            <span>A/B Sürüm Karşılaştırma — {title}</span>
          </DialogTitle>
        </DialogHeader>

        {/* Surum Seciciler */}
        <div className="grid shrink-0 grid-cols-2 gap-3">
          <div className="flex items-center gap-2">
            <span className="rounded bg-primary/20 px-2 py-0.5 font-mono text-xs font-bold text-primary">A</span>
            <Select value={itemA.run_id} onValueChange={setIdA}>
              <SelectTrigger className="h-8 flex-1 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {items.map((it, idx) => (
                  <SelectItem key={it.run_id} value={it.run_id}>
                    {labelOf(it, idx, items.length)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded bg-status-working/20 px-2 py-0.5 font-mono text-xs font-bold text-status-working">B</span>
            <Select value={itemB.run_id} onValueChange={setIdB}>
              <SelectTrigger className="h-8 flex-1 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {items.map((it, idx) => (
                  <SelectItem key={it.run_id} value={it.run_id}>
                    {labelOf(it, idx, items.length)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Yan Yana Medya */}
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-3 overflow-hidden">
          {[
            { side: "A" as const, item: itemA, ref: vidARef },
            { side: "B" as const, item: itemB, ref: vidBRef },
          ].map(({ side, item, ref }) => (
            <div
              key={side}
              className="relative flex min-h-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-black"
            >
              <span
                className={cn(
                  "absolute top-2.5 left-2.5 z-10 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold backdrop-blur-md",
                  side === "A" ? "bg-primary/85 text-primary-foreground" : "bg-status-working/85 text-black",
                )}
              >
                {side} {item.active ? "★ Aktif" : ""}
              </span>
              {kind === "shot" && item.url ? (
                <video
                  ref={ref}
                  src={item.url}
                  playsInline
                  loop
                  muted={audioSide !== side}
                  onClick={toggleSyncPlay}
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d)) setDuration((cur) => Math.max(cur, d));
                  }}
                  onTimeUpdate={side === "A" ? (e) => setCurrentTime(e.currentTarget.currentTime) : undefined}
                  className="max-h-[48vh] max-w-full cursor-pointer object-contain"
                />
              ) : item.url ? (
                <img src={item.url} alt={`${side} sürümü`} className="max-h-[48vh] max-w-full object-contain" />
              ) : (
                <span className="text-xs text-muted-foreground">Önizleme yok</span>
              )}
            </div>
          ))}
        </div>

        {/* Senkron Video Kontrolleri (Tek Aktif Ses!) */}
        {kind === "shot" && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/80 px-3 py-2 text-xs">
            <div className="flex items-center gap-1.5">
              <Button type="button" size="xs" onClick={toggleSyncPlay} className="gap-1">
                {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                <span>{playing ? "Duraklat" : "Senkron Oynat"}</span>
              </Button>
              <Button type="button" size="xs" variant="outline" onClick={() => stepSync(-1)}>
                <ChevronLeft className="size-3" /> -1f
              </Button>
              <Button type="button" size="xs" variant="outline" onClick={() => stepSync(1)}>
                +1f <ChevronRight className="size-3" />
              </Button>
            </div>

            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.04}
              value={Math.min(currentTime, duration || 1)}
              onChange={(e) => syncSeek(Number(e.target.value))}
              aria-label="Senkron zaman çizelgesi"
              className="h-1.5 min-w-[160px] flex-1 accent-primary"
            />

            <div className="flex items-center gap-1">
              {(["A", "B", "mute"] as const).map((mode) => (
                <Button
                  key={mode}
                  type="button"
                  size="xs"
                  variant={audioSide === mode ? "secondary" : "ghost"}
                  onClick={() => setAudioSide(mode)}
                  className="gap-1 text-[11px]"
                >
                  {mode === "mute" ? <VolumeX className="size-3" /> : <Volume2 className="size-3" />}
                  <span>{mode === "mute" ? "Sessiz" : `Ses ${mode}`}</span>
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* Ayar & Prompt Fark Ozeti */}
        <div className="grid shrink-0 grid-cols-2 gap-2 rounded-xl border border-border/80 bg-muted/30 p-2.5 text-[11px] sm:grid-cols-4">
          {diffRows.map((row) => (
            <div
              key={row.label}
              className={cn(
                "rounded-lg border px-2 py-1.5",
                row.changed ? "border-status-working/40 bg-status-working/10" : "border-border/60 bg-background/50",
              )}
            >
              <div className="text-[10px] font-medium text-muted-foreground">{row.label}</div>
              <div className="mt-0.5 truncate font-mono text-[10px] text-foreground">A: {row.a}</div>
              <div className="truncate font-mono text-[10px] text-foreground">B: {row.b}</div>
            </div>
          ))}
        </div>

        {promptChanged && (
          <div className="grid shrink-0 grid-cols-2 gap-2 text-[11px]">
            <div className="max-h-16 overflow-y-auto rounded-lg border border-border/70 bg-background/60 p-2 text-muted-foreground">
              <strong className="text-foreground">Prompt A:</strong> {itemA.full_prompt || itemA.prompt}
            </div>
            <div className="max-h-16 overflow-y-auto rounded-lg border border-border/70 bg-background/60 p-2 text-muted-foreground">
              <strong className="text-foreground">Prompt B:</strong> {itemB.full_prompt || itemB.prompt}
            </div>
          </div>
        )}

        {/* Kazanan Secim Cubugu */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none">
            <input
              type="checkbox"
              checked={restoreSettings}
              onChange={(e) => setRestoreSettings(e.target.checked)}
              className="size-3.5 rounded accent-primary"
            />
            <span>Kazananın prompt ve kalite ayarlarını da projeye geri yükle</span>
          </label>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={Boolean(busySide)}
              onClick={() => void pick("A", itemA)}
              className="gap-1.5"
            >
              <Star className="size-3.5" aria-hidden="true" />
              <span>{busySide === "A" ? "Seçiliyor…" : "A'yı Kazanan Seç (0 CU)"}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={Boolean(busySide)}
              onClick={() => void pick("B", itemB)}
              className="gap-1.5"
            >
              <Star className="size-3.5" aria-hidden="true" />
              <span>{busySide === "B" ? "Seçiliyor…" : "B'yi Kazanan Seç (0 CU)"}</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
