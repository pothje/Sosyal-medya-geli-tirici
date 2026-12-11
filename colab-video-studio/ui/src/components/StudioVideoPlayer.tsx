import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { cn } from "@/lib/utils";

const SPEEDS = [0.25, 0.5, 1, 1.5, 2] as const;
const GLOBAL_PLAY_EVENT = "cvs-video-play";

export function fmtTimecode(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00.00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec - Math.floor(sec)) * 100);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

type Props = {
  src: string;
  fps?: number;
  className?: string;
  videoClassName?: string;
  autoPlay?: boolean;
  /** Cift video oynatma bug'ini onler; yalniz senkron A/B karsilastirma icin true verilir. */
  allowConcurrent?: boolean;
  /** Opsiyonel: disaridan tam ekran yerine ozel bir islem istenirse. Bos birakildiginda dogrudan native Tam Ekran acilir. */
  onExpand?: () => void;
  onCompareA?: () => void;
  onCompareB?: () => void;
};

export function StudioVideoPlayer({
  src,
  fps = 24,
  className,
  videoClassName,
  autoPlay = false,
  allowConcurrent = false,
  onExpand,
  onCompareA,
  onCompareB,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const scrubbingRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fallbackExpanded, setFallbackExpanded] = useState(false);

  const frameStep = 1 / Math.max(1, fps);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [src]);

  // Tek aktif video koordinasyonu: baska bir video baslarsa bu otomatik durur (cift ses imkansiz!)
  useEffect(() => {
    if (allowConcurrent) return;
    const onOtherPlay = (e: Event) => {
      const ce = e as CustomEvent<{ el: HTMLVideoElement | null }>;
      const v = videoRef.current;
      if (v && ce.detail?.el && ce.detail.el !== v && !v.paused) {
        v.pause();
      }
    };
    window.addEventListener(GLOBAL_PLAY_EVENT, onOtherPlay);
    return () => window.removeEventListener(GLOBAL_PLAY_EVENT, onOtherPlay);
  }, [allowConcurrent]);

  // Native Fullscreen state takibi (Standard + WebKit)
  useEffect(() => {
    const syncFs = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
      const active = Boolean(
        fsEl && (fsEl === containerRef.current || fsEl === videoRef.current),
      );
      setIsFullscreen(active);
      if (active) setFallbackExpanded(false);
    };
    document.addEventListener("fullscreenchange", syncFs);
    document.addEventListener("webkitfullscreenchange", syncFs);
    return () => {
      document.removeEventListener("fullscreenchange", syncFs);
      document.removeEventListener("webkitfullscreenchange", syncFs);
    };
  }, []);

  // Fallback expanded modda Esc ile cikis
  useEffect(() => {
    if (!fallbackExpanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setFallbackExpanded(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fallbackExpanded]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = speed;
  }, [speed, src]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = muted;
  }, [muted, src]);

  const seekTo = useCallback(
    (t: number) => {
      const v = videoRef.current;
      if (!v) return;
      const clamped = Math.max(0, Math.min(duration || v.duration || 0, t));
      v.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [duration],
  );

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => undefined);
    } else {
      v.pause();
    }
  }, []);

  const stepFrames = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      v.pause();
      seekTo(v.currentTime + delta * frameStep);
    },
    [frameStep, seekTo],
  );

  const toggleFullscreen = useCallback(async () => {
    if (onExpand) {
      onExpand();
      return;
    }
    const container = containerRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    const v = videoRef.current as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
      webkitExitFullscreen?: () => void;
    }) | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };

    if (fallbackExpanded) {
      setFallbackExpanded(false);
      return;
    }

    const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement;
    if (fsEl) {
      try {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } catch {
        setIsFullscreen(false);
      }
      return;
    }

    // 1) Ayni oynatici konteynerini dogrudan native Tam Ekran'a al (asla takilmaz; 120ms icinde OS tam ekran acilmazsa ayni oynatici tam pencereye buyur!)
    if (container && (container.requestFullscreen || container.webkitRequestFullscreen)) {
      try {
        const maybePromise = container.requestFullscreen
          ? container.requestFullscreen()
          : container.webkitRequestFullscreen?.();
        if (maybePromise && typeof (maybePromise as Promise<void>).catch === "function") {
          (maybePromise as Promise<void>).catch(() => {
            setFallbackExpanded(true);
          });
        }
      } catch {
        setFallbackExpanded(true);
        return;
      }
      window.setTimeout(() => {
        const activeNow = doc.fullscreenElement || doc.webkitFullscreenElement;
        const rectW = container.getBoundingClientRect().width;
        if (!activeNow || rectW < window.innerWidth - 8) {
          setFallbackExpanded(true);
        }
      }, 120);
      return;
    }
    // 2) Safari / WKWebView native video fullscreen
    if (v && typeof v.webkitEnterFullscreen === "function") {
      try {
        v.webkitEnterFullscreen();
        return;
      } catch {
        // Fallback: ayni DOM elementini pencere tam ekranina genislet (ikinci video asla acilmaz)
      }
    }
    setFallbackExpanded(true);
  }, [fallbackExpanded, onExpand]);

  // Ust bardaki "Tam ekran" butonu da ayni oynaticiyi dogrudan buyutur (asla 2. video acmaz!)
  useEffect(() => {
    const onExternalFs = () => {
      void toggleFullscreen();
    };
    window.addEventListener("cvs-video-fullscreen", onExternalFs);
    return () => window.removeEventListener("cvs-video-fullscreen", onExternalFs);
  }, [toggleFullscreen]);

  const seekByClientX = useCallback(
    (clientX: number) => {
      const bar = barRef.current;
      if (!bar || !duration) return;
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      seekTo(ratio * duration);
    },
    [duration, seekTo],
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!scrubbingRef.current) return;
      seekByClientX(e.clientX);
    };
    const onUp = () => {
      scrubbingRef.current = false;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [seekByClientX]);

  const pct = duration > 0 ? (currentTime / duration) * 100 : 0;
  const curFrame = Math.round(currentTime * fps);
  const totalFrames = Math.max(1, Math.round(duration * fps));
  const expanded = isFullscreen || fallbackExpanded;

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      onKeyDown={(e) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
        if (e.key.toLowerCase() === "f") {
          e.preventDefault();
          void toggleFullscreen();
        }
      }}
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-xl border border-border bg-black/95 shadow-2xl outline-none",
        expanded && "fixed inset-0 z-[90] h-dvh w-dvw max-w-none rounded-none border-0 bg-black",
        className,
      )}
    >
      {/* Video Tuvali */}
      <div className="group relative flex min-h-0 flex-1 items-center justify-center bg-black">
        <video
          ref={videoRef}
          key={src}
          src={src}
          playsInline
          autoPlay={autoPlay}
          loop={loop}
          onClick={togglePlay}
          onDoubleClick={() => void toggleFullscreen()}
          onPlay={(e) => {
            setPlaying(true);
            if (!allowConcurrent) {
              window.dispatchEvent(
                new CustomEvent(GLOBAL_PLAY_EVENT, { detail: { el: e.currentTarget } }),
              );
            }
          }}
          onPause={() => setPlaying(false)}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d)) setDuration(d);
            e.currentTarget.playbackRate = speed;
            e.currentTarget.muted = muted;
          }}
          onTimeUpdate={(e) => {
            setCurrentTime(e.currentTarget.currentTime);
          }}
          className={cn(
            "cursor-pointer object-contain",
            expanded ? "max-h-[calc(100vh-92px)] max-w-full" : "max-h-[58vh] max-w-full",
            !expanded && videoClassName,
          )}
        />

        {/* Yalnız A/B karşılaştırma callback'leri verildiyse üst aksiyon çubuğu gösterilir (tekrarlı tam ekran ikonu yok!) */}
        {(onCompareA || onCompareB) && (
          <div className="absolute top-3 right-3 flex items-center gap-1 rounded-lg border border-white/10 bg-black/70 p-1 opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            {onCompareA && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCompareA();
                }}
                title="Karşılaştır A yuvasına gönder"
                className="inline-flex h-6 items-center gap-1 rounded px-2 font-mono text-[11px] text-white/85 hover:bg-white/15 hover:text-white"
              >
                <Columns2 className="size-3" aria-hidden="true" />
                <span>A</span>
              </button>
            )}
            {onCompareB && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCompareB();
                }}
                title="Karşılaştır B yuvasına gönder"
                className="inline-flex h-6 items-center gap-1 rounded px-2 font-mono text-[11px] text-white/85 hover:bg-white/15 hover:text-white"
              >
                <Columns2 className="size-3" aria-hidden="true" />
                <span>B</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Studiyo Zaman Cizelgesi (Scrubber) */}
      <div className="flex flex-col gap-2 border-t border-white/10 bg-card/95 px-3.5 py-2.5 backdrop-blur-md">
        <div
          ref={barRef}
          role="slider"
          aria-label="Video zaman çizelgesi"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration * 100)}
          aria-valuenow={Math.round(currentTime * 100)}
          tabIndex={0}
          onPointerDown={(e) => {
            scrubbingRef.current = true;
            seekByClientX(e.clientX);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              stepFrames(-1);
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              stepFrames(1);
            } else if (e.key === " ") {
              e.preventDefault();
              togglePlay();
            } else if (e.key.toLowerCase() === "f") {
              e.preventDefault();
              void toggleFullscreen();
            }
          }}
          className="group/bar relative flex h-5 cursor-ew-resize items-center select-none"
        >
          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/15 transition-all group-hover/bar:h-2">
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-primary"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div
            className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-black bg-primary shadow"
            style={{ left: `${pct}%` }}
          />
        </div>

        {/* Transport & Kare Kontrol Cubugu */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? "Duraklat" : "Oynat"}
              className="inline-flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground transition-opacity hover:opacity-90"
            >
              {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5 translate-x-[0.5px]" />}
            </button>

            <button
              type="button"
              onClick={() => seekTo(Math.max(0, currentTime - 1))}
              title="1 saniye geri"
              aria-label="1 saniye geri"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <SkipBack className="size-3.5" />
            </button>

            <button
              type="button"
              onClick={() => stepFrames(-1)}
              title="1 kare geri"
              aria-label="1 kare geri"
              className="inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 font-mono text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <ChevronLeft className="size-3.5" />
              <span>-1f</span>
            </button>

            <button
              type="button"
              onClick={() => stepFrames(1)}
              title="1 kare ileri"
              aria-label="1 kare ileri"
              className="inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 font-mono text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <span>+1f</span>
              <ChevronRight className="size-3.5" />
            </button>

            <button
              type="button"
              onClick={() => seekTo(Math.min(duration, currentTime + 1))}
              title="1 saniye ileri"
              aria-label="1 saniye ileri"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <SkipForward className="size-3.5" />
            </button>

            <span className="ml-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              <span className="text-foreground">{fmtTimecode(currentTime)}</span> / {fmtTimecode(duration)}
              <span className="ml-2 hidden text-[10px] sm:inline">
                Kare {curFrame}/{totalFrames}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const idx = SPEEDS.indexOf(speed as (typeof SPEEDS)[number]);
                setSpeed(SPEEDS[(idx + 1) % SPEEDS.length]);
              }}
              title="Oynatma hızını değiştir"
              className="h-6 rounded border border-border bg-background px-1.5 font-mono text-[10px] tabular-nums text-foreground hover:bg-accent"
            >
              {speed}x
            </button>

            <button
              type="button"
              onClick={() => setLoop((v) => !v)}
              title={loop ? "Döngü açık" : "Döngü kapalı"}
              aria-pressed={loop}
              className={cn(
                "inline-flex size-7 items-center justify-center rounded-md transition-colors",
                loop ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Repeat className="size-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              title={muted ? "Sesi aç" : "Sesi kapat"}
              aria-pressed={muted}
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              title={expanded ? "Tam ekrandan çık (Esc)" : "Tam ekran (F)"}
              aria-label={expanded ? "Tam ekrandan çık" : "Tam ekran"}
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
