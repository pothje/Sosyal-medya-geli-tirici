import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Grid2x2,
  Loader2,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Star,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { api, WorkspaceVideoItem } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const SPEEDS = [0.5, 1, 1.5] as const;

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentProject: string;
  currentShotId: string | null;
  fps?: number;
  /** Açılır açılmaz yüklenecek başlangıç video ID'leri (opsiyonel; boşsa akıllı otomatik seçer). */
  initialVideoIds?: string[];
  /** Aktif sahneye ait bir sürümü 0 CU ile kazanan seçmek için geri çağırım. */
  onPickWinner?: (runId: string, restoreSettings: boolean) => Promise<void>;
};

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00.00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec - Math.floor(sec)) * 100);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function fmtShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const m = iso.match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return iso.slice(0, 16);
  return `${m[3]}.${m[2]} ${m[4]}:${m[5]}`;
}

function badgesFor(v: WorkspaceVideoItem): string[] {
  const out: string[] = [];
  if (v.model) out.push(v.model);
  if (v.preset === "anyflow2") out.push("4-adım AF2");
  else if (v.steps) out.push(`${v.steps} adım`);
  else if (v.preset) out.push(v.preset);
  if (v.realism_people) out.push("Yüz Pro");
  if (v.upscale_2k) out.push("2K / 1080p");
  if (v.audio_lock) out.push("AudioLock");
  if (v.seed != null) out.push(`#${v.seed}`);
  return out;
}

export function MultiVideoCompareDialog({
  open,
  onOpenChange,
  currentProject,
  currentShotId,
  fps = 24,
  initialVideoIds,
  onPickWinner,
}: Props) {
  const [catalog, setCatalog] = useState<WorkspaceVideoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<"shot" | "project" | "all">("shot");
  const [search, setSearch] = useState("");
  const [layoutMode, setLayoutMode] = useState<"row" | "grid">("row");

  const [playing, setPlaying] = useState(false);
  const [audioId, setAudioId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [loop, setLoop] = useState(true);
  const [restoreSettings, setRestoreSettings] = useState(false);
  const [winnerBusyId, setWinnerBusyId] = useState<string | null>(null);

  const videoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const setVideoEl = useCallback((id: string, el: HTMLVideoElement | null) => {
    if (el) videoRefs.current.set(id, el);
    else videoRefs.current.delete(id);
  }, []);

  // Açılınca arka plandaki tüm videoları durdur + çalışma alanındaki tüm videoları çek
  useEffect(() => {
    if (!open) {
      videoRefs.current.forEach((v) => {
        if (!v.paused) v.pause();
      });
      setPlaying(false);
      setPickerOpen(false);
      return;
    }

    document.querySelectorAll("video").forEach((v) => {
      if (!v.paused) v.pause();
    });

    let alive = true;
    setLoading(true);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);

    api
      .listAllVideos()
      .then((res) => {
        if (!alive) return;
        const all = res.videos ?? [];
        setCatalog(all);

        // Akıllı başlangıç seçimi:
        // 1) Dışarıdan belirli ID'ler verildiyse onları yükle
        // 2) Aktif sahnede >= 2 sürüm varsa en son 4 sürümü yan yana yükle
        // 3) Yoksa aktif sahne + aynı projedeki diğer hazır videoları (4'e kadar) yükle
        // 4) Hâlâ < 2 video varsa "+ Video Ekle" seçicisini otomatik açık başlat
        const byId = new Map(all.map((v) => [v.id, v]));
        let picked: string[] = [];

        if (initialVideoIds && initialVideoIds.length > 0) {
          picked = initialVideoIds.filter((id) => byId.has(id));
        }

        if (picked.length === 0 && currentShotId) {
          const sameShot = all.filter(
            (v) => v.project === currentProject && v.shot_id === currentShotId,
          );
          if (sameShot.length >= 2) {
            picked = sameShot.slice(0, 4).map((v) => v.id);
          } else {
            const sameProj = all.filter((v) => v.project === currentProject);
            const sortedProj = [
              ...sameShot,
              ...sameProj.filter((v) => !sameShot.some((s) => s.id === v.id)),
            ];
            picked = sortedProj.slice(0, 4).map((v) => v.id);
          }
        } else if (picked.length === 0) {
          const sameProj = all.filter((v) => v.project === currentProject);
          picked = (sameProj.length > 0 ? sameProj : all).slice(0, 4).map((v) => v.id);
        }

        setSelectedIds(picked);
        setAudioId(picked[0] ?? null);
        // Tek video kaldıysa kullanıcı anında diğer projelerden/sahnelerden video ekleyebilsin
        if (picked.length < 2) {
          setPickerOpen(true);
          const sameShotCount = all.filter(
            (v) => v.project === currentProject && v.shot_id === currentShotId,
          ).length;
          const sameProjCount = all.filter((v) => v.project === currentProject).length;
          setPickerTab(sameShotCount >= 2 ? "shot" : sameProjCount >= 2 ? "project" : "all");
        } else {
          setPickerOpen(false);
        }
      })
      .catch(() => {
        if (alive) setCatalog([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [open, currentProject, currentShotId, initialVideoIds]);

  const selectedVideos = useMemo(() => {
    const map = new Map(catalog.map((v) => [v.id, v]));
    return selectedIds.map((id) => map.get(id)).filter((v): v is WorkspaceVideoItem => Boolean(v));
  }, [catalog, selectedIds]);

  // Tek aktif ses kanalı + oynatma hızı senkronu
  useEffect(() => {
    videoRefs.current.forEach((v, id) => {
      v.muted = audioId !== id;
      v.playbackRate = speed;
      v.loop = loop;
    });
  }, [audioId, speed, loop, selectedIds, open]);

  const seekAll = useCallback((t: number) => {
    const safe = Math.max(0, t);
    setCurrentTime(safe);
    videoRefs.current.forEach((v) => {
      try {
        const maxT = Number.isFinite(v.duration) && v.duration > 0 ? Math.min(safe, v.duration - 0.01) : safe;
        v.currentTime = Math.max(0, maxT);
      } catch {
        // yüklenmemiş medya
      }
    });
  }, []);

  const togglePlayAll = useCallback(() => {
    const els = selectedIds
      .map((id) => videoRefs.current.get(id))
      .filter((el): el is HTMLVideoElement => Boolean(el));
    if (els.length === 0) return;

    if (playing) {
      els.forEach((v) => v.pause());
      setPlaying(false);
    } else {
      // Başlatmadan önce tüm videoları aynı zamana kilitle
      els.forEach((v) => {
        try {
          if (Number.isFinite(v.duration) && v.duration > 0) {
            v.currentTime = Math.min(currentTime, Math.max(0, v.duration - 0.02));
          }
          v.playbackRate = speed;
        } catch {
          // ignore
        }
      });
      Promise.all(els.map((v) => v.play().catch(() => undefined))).then(() => {
        setPlaying(true);
      });
    }
  }, [playing, selectedIds, currentTime, speed]);

  const stepAllFrames = useCallback(
    (delta: number) => {
      videoRefs.current.forEach((v) => v.pause());
      setPlaying(false);
      const next = Math.max(0, Math.min(duration || 100, currentTime + delta / Math.max(1, fps)));
      seekAll(next);
    },
    [currentTime, duration, fps, seekAll],
  );

  // Space ile toplu oynat / duraklat
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === " ") {
        e.preventDefault();
        togglePlayAll();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepAllFrames(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepAllFrames(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, togglePlayAll, stepAllFrames]);

  const toggleVideoInCompare = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        const next = prev.filter((x) => x !== id);
        if (audioId === id) setAudioId(next[0] ?? null);
        return next;
      }
      if (prev.length >= 6) return prev;
      const next = [...prev, id];
      if (!audioId) setAudioId(id);
      return next;
    });
  };

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((v) => {
      if (pickerTab === "shot" && (v.project !== currentProject || v.shot_id !== currentShotId)) {
        return false;
      }
      if (pickerTab === "project" && v.project !== currentProject) {
        return false;
      }
      if (!q) return true;
      const hay = `${v.project} ${v.shot_name} ${v.shot_id} ${v.version_label} ${v.model} ${v.preset ?? ""} ${v.note ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [catalog, pickerTab, currentProject, currentShotId, search]);

  const counts = useMemo(() => {
    const shot = catalog.filter((v) => v.project === currentProject && v.shot_id === currentShotId).length;
    const project = catalog.filter((v) => v.project === currentProject).length;
    return { shot, project, all: catalog.length };
  }, [catalog, currentProject, currentShotId]);

  // Grid kolon sayısı: 2 → 2, 3 → 3, 4 → kullanıcı tercihi (4 yan yana veya 2×2), 5–6 → 3×2
  const gridColsClass = useMemo(() => {
    const n = selectedVideos.length;
    if (n <= 1) return "grid-cols-1 max-w-xl mx-auto";
    if (n === 2) return "grid-cols-1 md:grid-cols-2";
    if (n === 3) return "grid-cols-1 md:grid-cols-3";
    if (n === 4) return layoutMode === "grid" ? "grid-cols-1 md:grid-cols-2" : "grid-cols-2 xl:grid-cols-4";
    return "grid-cols-2 lg:grid-cols-3";
  }, [selectedVideos.length, layoutMode]);

  const videoMaxH = useMemo(() => {
    const n = selectedVideos.length;
    if (n === 4 && layoutMode === "grid") return "max-h-[30vh]";
    if (n >= 5) return "max-h-[28vh]";
    return "max-h-[54vh]";
  }, [selectedVideos.length, layoutMode]);

  const handleWinner = async (v: WorkspaceVideoItem) => {
    if (!onPickWinner || !v.run_id) return;
    setWinnerBusyId(v.id);
    try {
      await onPickWinner(v.run_id, restoreSettings);
      setCatalog((prev) =>
        prev.map((item) =>
          item.project === v.project && item.shot_id === v.shot_id
            ? { ...item, active: item.run_id === v.run_id }
            : item,
        ),
      );
    } finally {
      setWinnerBusyId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[94vh] w-[96vw] max-w-[96vw] flex-col gap-3 overflow-hidden p-4 sm:max-w-[96vw] xl:max-w-[1520px]">
        <DialogHeader className="shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
              <Columns2 className="size-4 text-primary" aria-hidden="true" />
              <span>Çoklu Video Karşılaştırma</span>
              <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                {selectedVideos.length} / 6 video
              </span>
            </DialogTitle>

            <div className="flex flex-wrap items-center gap-1.5">
              {selectedVideos.length === 4 && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setLayoutMode((m) => (m === "row" ? "grid" : "row"))}
                  className="h-7 gap-1 px-2 text-xs"
                  title="4 videoyu tek satırda yan yana veya 2×2 ızgarada göster"
                >
                  {layoutMode === "row" ? (
                    <>
                      <Grid2x2 className="size-3.5" aria-hidden="true" />
                      <span>2×2 Izgara</span>
                    </>
                  ) : (
                    <>
                      <Columns2 className="size-3.5" aria-hidden="true" />
                      <span>4 Yan Yana</span>
                    </>
                  )}
                </Button>
              )}

              <Button
                type="button"
                size="xs"
                variant={pickerOpen ? "secondary" : "default"}
                onClick={() => setPickerOpen((v) => !v)}
                className="h-7 gap-1 px-2.5 text-xs"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{pickerOpen ? "Seçiciyi Gizle" : "Video Ekle / Değiştir"}</span>
              </Button>
            </div>
          </div>
        </DialogHeader>

        {/* Çoklu Video Seçici (Bu Sahne / Bu Proje / Tüm Projeler) */}
        {pickerOpen && (
          <div className="flex shrink-0 flex-col gap-2 rounded-xl border border-primary/30 bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5 text-xs">
                {[
                  { id: "shot" as const, label: `Bu Sahne (${counts.shot})` },
                  { id: "project" as const, label: `Bu Proje (${counts.project})` },
                  { id: "all" as const, label: `Tüm Projeler (${counts.all})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPickerTab(t.id)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                      pickerTab === t.id
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Proje, sahne veya model ara…"
                  className="h-7 bg-background pl-8 text-xs"
                />
              </div>
            </div>

            {loading ? (
              <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                <span>Çalışma alanındaki videolar taranıyor…</span>
              </div>
            ) : filteredCatalog.length === 0 ? (
              <div className="py-3 text-xs text-muted-foreground">
                Bu sekmede hazır video bulunamadı. Diğer projelerden video eklemek için &ldquo;Tüm Projeler&rdquo; sekmesine geçin.
              </div>
            ) : (
              <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {filteredCatalog.map((v) => {
                  const picked = selectedIds.includes(v.id);
                  const slotIdx = picked ? selectedIds.indexOf(v.id) + 1 : null;
                  const disabled = !picked && selectedIds.length >= 6;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleVideoInCompare(v.id)}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                        picked
                          ? "border-primary bg-primary/12 text-foreground"
                          : "border-border/80 bg-background/70 text-foreground hover:border-input hover:bg-accent/60",
                        disabled && "cursor-not-allowed opacity-45",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium">
                            {v.shot_name}
                          </span>
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                            {v.version_label}
                          </span>
                          {v.active && (
                            <span className="shrink-0 rounded-full bg-primary/20 px-1.5 py-0.5 text-[9px] font-semibold text-primary">
                              Aktif
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                          {v.project !== currentProject ? `${v.project} · ` : ""}
                          {badgesFor(v).slice(0, 3).join(" · ")}
                          {v.created_at ? ` · ${fmtShortDate(v.created_at)}` : ""}
                        </div>
                      </div>
                      <span
                        className={cn(
                          "flex size-5 shrink-0 items-center justify-center rounded-md border font-mono text-[10px] font-bold",
                          picked
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border text-muted-foreground",
                        )}
                      >
                        {picked ? `#${slotIdx}` : <Plus className="size-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Ana Senkron Oynatma Çubuğu */}
        {selectedVideos.length > 0 && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/85 px-3 py-2">
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                onClick={togglePlayAll}
                className="h-7 gap-1.5 px-3 text-xs"
              >
                {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                <span>{playing ? "Tümünü Duraklat" : "Tümünü Oynat"}</span>
              </Button>

              <Button
                type="button"
                size="icon-xs"
                variant="outline"
                onClick={() => seekAll(0)}
                title="Başa sar (00:00)"
                aria-label="Başa sar"
              >
                <RotateCcw className="size-3" />
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => stepAllFrames(-1)}
                title="1 kare geri (Sol ok)"
                className="h-7 px-1.5 font-mono text-[11px]"
              >
                <ChevronLeft className="size-3.5" />
                <span>-1f</span>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => stepAllFrames(1)}
                title="1 kare ileri (Sağ ok)"
                className="h-7 px-1.5 font-mono text-[11px]"
              >
                <span>+1f</span>
                <ChevronRight className="size-3.5" />
              </Button>
            </div>

            <div className="flex min-w-[160px] flex-1 items-center gap-2 px-1">
              <input
                type="range"
                aria-label="Senkron zaman çizelgesi"
                min={0}
                max={duration || 1}
                step={0.02}
                value={Math.min(currentTime, duration || 1)}
                onChange={(e) => seekAll(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-primary"
              />
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                <span className="text-foreground">{fmtTime(currentTime)}</span> / {fmtTime(duration)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  const i = SPEEDS.indexOf(speed as (typeof SPEEDS)[number]);
                  setSpeed(SPEEDS[(i + 1) % SPEEDS.length]);
                }}
                title="Oynatma hızı"
                className="h-7 px-2 font-mono text-[11px]"
              >
                {speed}x
              </Button>

              <Button
                type="button"
                size="icon-xs"
                variant={loop ? "secondary" : "ghost"}
                onClick={() => setLoop((v) => !v)}
                title={loop ? "Döngü açık" : "Döngü kapalı"}
                aria-label="Döngü"
              >
                <Repeat className="size-3.5" />
              </Button>

              <div className="ml-1 flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5 text-[11px]">
                {selectedVideos.map((v, i) => (
                  <button
                    key={`aud-${v.id}`}
                    type="button"
                    onClick={() => setAudioId(v.id)}
                    title={`Yalnız #${i + 1} (${v.shot_name} · ${v.version_label}) sesini dinle`}
                    className={cn(
                      "inline-flex h-6 items-center gap-1 rounded px-1.5 font-mono transition-colors",
                      audioId === v.id
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Volume2 className="size-3" />
                    <span>#{i + 1}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setAudioId(null)}
                  title="Tüm sesleri kapat"
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded px-1.5 transition-colors",
                    audioId === null
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <VolumeX className="size-3" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 2 / 3 / 4 / 6 Senkron Video Izgarası */}
        <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
          {selectedVideos.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card/40 py-14 text-center">
              <Columns2 className="size-7 text-muted-foreground" />
              <div className="text-sm font-medium text-foreground">Karşılaştırmak için 2, 3 veya 4 video seçin</div>
              <p className="max-w-md text-xs text-muted-foreground">
                Aynı sahnenin eski sürümlerini, farklı sahneleri veya başka projelerdeki videoları yan yana koyup tek oynatma çubuğuyla senkron izleyebilirsiniz.
              </p>
              <Button type="button" size="sm" onClick={() => setPickerOpen(true)} className="gap-1.5">
                <Plus className="size-4" />
                <span>Video Seç</span>
              </Button>
            </div>
          ) : (
            <div className={cn("grid gap-3", gridColsClass)}>
              {selectedVideos.map((v, idx) => {
                const isAudioActive = audioId === v.id;
                const canPickWinner = Boolean(
                  onPickWinner &&
                    v.run_id &&
                    v.project === currentProject &&
                    v.shot_id === currentShotId,
                );
                const badges = badgesFor(v);
                return (
                  <div
                    key={v.id}
                    className={cn(
                      "flex flex-col overflow-hidden rounded-xl border bg-card/85 transition-colors",
                      isAudioActive ? "border-primary/60 ring-1 ring-primary/20" : "border-border",
                    )}
                  >
                    {/* Kart Üst Başlığı */}
                    <div className="flex items-center justify-between gap-2 border-b border-border/70 px-2.5 py-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary">
                          #{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-foreground" title={v.shot_name}>
                              {v.shot_name}
                            </span>
                            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                              {v.version_label}
                            </span>
                          </div>
                          {v.project !== currentProject && (
                            <div className="truncate font-mono text-[10px] text-muted-foreground">
                              {v.project}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setAudioId(isAudioActive ? null : v.id)}
                          title={isAudioActive ? "Sesi kapat" : "Bu videonun sesini dinle"}
                          className={cn(
                            "inline-flex size-6 items-center justify-center rounded-md transition-colors",
                            isAudioActive
                              ? "bg-primary text-primary-foreground"
                              : "text-muted-foreground hover:bg-accent hover:text-foreground",
                          )}
                        >
                          {isAudioActive ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleVideoInCompare(v.id)}
                          title="Karşılaştırmadan çıkar"
                          aria-label={`#${idx + 1} videoyu çıkar`}
                          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Video Alanı */}
                    <div className="relative flex flex-1 items-center justify-center bg-black">
                      <video
                        ref={(el) => setVideoEl(v.id, el)}
                        key={v.url}
                        src={v.url}
                        playsInline
                        loop={loop}
                        muted={!isAudioActive}
                        onClick={togglePlayAll}
                        onLoadedMetadata={(e) => {
                          const d = e.currentTarget.duration;
                          if (Number.isFinite(d) && d > 0) {
                            setDuration((prev) => Math.max(prev, d));
                          }
                          e.currentTarget.muted = audioId !== v.id;
                          e.currentTarget.playbackRate = speed;
                        }}
                        onTimeUpdate={(e) => {
                          if (idx === 0) {
                            setCurrentTime(e.currentTarget.currentTime);
                          }
                        }}
                        onEnded={() => {
                          if (!loop && idx === 0) setPlaying(false);
                        }}
                        className={cn("w-full cursor-pointer object-contain", videoMaxH)}
                      />
                    </div>

                    {/* Kart Alt Metadata & Kazanan Seç */}
                    <div className="flex flex-col gap-1.5 border-t border-border/70 px-2.5 py-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1">
                        {badges.map((b, bi) => (
                          <span
                            key={bi}
                            className="rounded border border-border/80 bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                          >
                            {b}
                          </span>
                        ))}
                        {v.created_at && (
                          <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                            {fmtShortDate(v.created_at)}
                          </span>
                        )}
                      </div>

                      {v.note && (
                        <p className="truncate text-[11px] text-foreground/85" title={v.note}>
                          Not: {v.note}
                        </p>
                      )}

                      {canPickWinner && (
                        <div className="pt-0.5">
                          {v.active ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                              <Check className="size-3.5" />
                              <span>Aktif kazanan sürüm</span>
                            </span>
                          ) : (
                            <Button
                              type="button"
                              size="xs"
                              variant="secondary"
                              disabled={winnerBusyId === v.id}
                              onClick={() => void handleWinner(v)}
                              className="h-6.5 w-full gap-1 text-[11px]"
                            >
                              {winnerBusyId === v.id ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <Star className="size-3" />
                              )}
                              <span>Kazanan Seç (0 CU)</span>
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Alt Bar: Kazanan Seçerken Ayarları Geri Yükleme + Kısayol İpucu */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
          <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
            <input
              type="checkbox"
              checked={restoreSettings}
              onChange={(e) => setRestoreSettings(e.target.checked)}
              className="size-3 rounded accent-primary"
            />
            <span>Kazanan seçerken o sürümün prompt &amp; ayarlarını da sahneye geri yükle</span>
          </label>
          <span className="font-mono text-[10px]">
            Space: Tümünü Oynat/Duraklat · ←/→: Kare Adımı · En fazla 6 video
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
