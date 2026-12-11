import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Film,
  FolderOpen,
  Info,
  Maximize,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api } from "@/api";
import { StudioVideoPlayer } from "@/components/StudioVideoPlayer";
import { useStudio } from "@/context/StudioContext";
import { cn } from "@/lib/utils";

const ZOOM_PRESETS = [
  { label: "Sığdır", value: 1 },
  { label: "200%", value: 2 },
  { label: "400%", value: 4 },
  { label: "600%", value: 6 },
] as const;

export function MediaLightbox() {
  const { lightbox, closeLightbox, setLightboxIndex, sendToCompare, notify } = useStudio();

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [infoOpen, setInfoOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const items = lightbox?.items ?? [];
  const index = lightbox?.index ?? 0;
  const item = items[index] ?? null;

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    resetView();
  }, [item?.url, resetView]);

  // Lightbox acildiginda arka plandaki tum videolari durdur (cift oynatma / cift ses imkansiz)
  useEffect(() => {
    if (!lightbox) return;
    document.querySelectorAll("video").forEach((v) => {
      if (!canvasRef.current?.contains(v) && !v.paused) {
        v.pause();
      }
    });
  }, [lightbox, item?.url]);

  const applyZoom = useCallback((nextZoom: number) => {
    const clamped = Math.max(0.5, Math.min(8, Number(nextZoom.toFixed(2))));
    setZoom(clamped);
    if (clamped <= 1) {
      setPan({ x: 0, y: 0 });
    }
  }, []);

  // Klavye kisayollari (Esc, ok tuslari, +/-/0)
  useEffect(() => {
    if (!lightbox || !item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeLightbox();
      } else if (e.key === "ArrowLeft" && item.kind === "image" && items.length > 1) {
        e.preventDefault();
        setLightboxIndex((index - 1 + items.length) % items.length);
      } else if (e.key === "ArrowRight" && item.kind === "image" && items.length > 1) {
        e.preventDefault();
        setLightboxIndex((index + 1) % items.length);
      } else if ((e.key === "+" || e.key === "=") && item.kind === "image") {
        e.preventDefault();
        applyZoom(zoom * 1.35);
      } else if (e.key === "-" && item.kind === "image") {
        e.preventDefault();
        applyZoom(zoom / 1.35);
      } else if (e.key === "0" && item.kind === "image") {
        e.preventDefault();
        resetView();
      } else if (e.key.toLowerCase() === "i") {
        setInfoOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox, item, items.length, index, zoom, closeLightbox, setLightboxIndex, applyZoom, resetView]);

  if (!lightbox || !item) return null;

  const hasPrev = items.length > 1;

  const handleWheel = (e: React.WheelEvent) => {
    if (item.kind !== "image") return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.22 : 1 / 1.22;
    applyZoom(zoom * factor);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (item.kind !== "image" || zoom <= 1) return;
    e.preventDefault();
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    setPan({
      x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const handleCopyPrompt = async () => {
    if (!item.prompt) return;
    try {
      await navigator.clipboard.writeText(item.prompt);
      notify("Prompt panoya kopyalandı.", "success");
    } catch {
      notify("Kopyalanamadı.", "error");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`İnceleme: ${item.title}`}
      className="fixed inset-0 z-50 flex flex-col bg-black/94 text-foreground backdrop-blur-xl"
    >
      {/* Ust Sinema Arac Cubugu */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-black/70 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-medium text-white">{item.title}</h2>
              {items.length > 1 && (
                <span className="shrink-0 rounded-full border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[10px] tabular-nums text-white/75">
                  {index + 1} / {items.length}
                </span>
              )}
            </div>
            {item.subtitle && (
              <p className="truncate font-mono text-[11px] text-white/55">{item.subtitle}</p>
            )}
          </div>
        </div>

        {/* Merkez Yakinlastirma Kontrolleri (Yalniz Gorseller) */}
        {item.kind === "image" && (
          <div className="hidden items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] p-1 md:flex">
            <button
              type="button"
              onClick={() => applyZoom(zoom / 1.35)}
              title="Uzaklaştır (-)"
              aria-label="Uzaklaştır"
              className="inline-flex size-7 items-center justify-center rounded text-white/75 hover:bg-white/10 hover:text-white"
            >
              <ZoomOut className="size-3.5" />
            </button>
            <span className="w-12 text-center font-mono text-[11px] tabular-nums text-white">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => applyZoom(zoom * 1.35)}
              title="Yakınlaştır (+)"
              aria-label="Yakınlaştır"
              className="inline-flex size-7 items-center justify-center rounded text-white/75 hover:bg-white/10 hover:text-white"
            >
              <ZoomIn className="size-3.5" />
            </button>
            <div className="mx-1 h-4 w-px bg-white/10" />
            {ZOOM_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => (p.value === 1 ? resetView() : applyZoom(p.value))}
                className={cn(
                  "h-6 rounded px-2 font-mono text-[10px] transition-colors",
                  Math.abs(zoom - p.value) < 0.08
                    ? "bg-white text-black font-medium"
                    : "text-white/70 hover:bg-white/10 hover:text-white",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}

        {/* Sag Aksiyonlar */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => sendToCompare("A", item, false)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.05] px-2.5 text-xs text-white/85 hover:bg-white/15 hover:text-white"
          >
            <Columns2 className="size-3.5" />
            <span className="hidden sm:inline">Karşılaştır A</span>
            <span className="sm:hidden">A</span>
          </button>
          <button
            type="button"
            onClick={() => sendToCompare("B", item, true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.05] px-2.5 text-xs text-white/85 hover:bg-white/15 hover:text-white"
          >
            <Columns2 className="size-3.5" />
            <span className="hidden sm:inline">Karşılaştır B →</span>
            <span className="sm:hidden">B</span>
          </button>

          {item.project && (
            <button
              type="button"
              onClick={() => api.fsReveal({ project: item.project, rel: item.relPath })}
              title="Klasörde göster"
              aria-label="Klasörde göster"
              className="inline-flex size-8 items-center justify-center rounded-md border border-white/15 bg-white/[0.05] text-white/80 hover:bg-white/15 hover:text-white"
            >
              <FolderOpen className="size-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setInfoOpen((v) => !v)}
            aria-pressed={infoOpen}
            title="Bilgi paneli (I)"
            aria-label="Bilgi paneli"
            className={cn(
              "inline-flex size-8 items-center justify-center rounded-md border transition-colors",
              infoOpen
                ? "border-white bg-white text-black"
                : "border-white/15 bg-white/[0.05] text-white/80 hover:bg-white/15 hover:text-white",
            )}
          >
            <Info className="size-3.5" />
          </button>

          <button
            type="button"
            onClick={closeLightbox}
            title="Kapat (Esc)"
            aria-label="Kapat"
            className="inline-flex size-8 items-center justify-center rounded-md border border-white/15 bg-white/[0.08] text-white hover:bg-white/20"
          >
            <X className="size-4" />
          </button>
        </div>
      </header>

      {/* Ana Tuval + Opsiyonel Bilgi Paneli */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={canvasRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => {
            if (item.kind !== "image") return;
            if (zoom > 1.1) resetView();
            else applyZoom(2.5);
          }}
          className={cn(
            "relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-6 select-none",
            item.kind === "image" && zoom > 1 ? (dragging ? "cursor-grabbing" : "cursor-grab") : "cursor-default",
          )}
        >
          {item.kind === "video" ? (
            <div className="w-full max-w-5xl">
              <StudioVideoPlayer
                src={item.url}
                fps={item.fps ?? 24}
                autoPlay
                videoClassName="max-h-[72vh]"
              />
            </div>
          ) : (
            <img
              src={item.url}
              alt={item.title}
              draggable={false}
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                transition: dragging ? "none" : "transform 120ms cubic-bezier(0.2, 0, 0, 1)",
              }}
              className="max-h-full max-w-full rounded-md object-contain shadow-2xl"
            />
          )}

          {/* Onceki / Sonraki Gezinti Oklar */}
          {hasPrev && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((index - 1 + items.length) % items.length);
                }}
                aria-label="Önceki"
                className="absolute top-1/2 left-4 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white/85 backdrop-blur-md transition-colors hover:bg-white/20 hover:text-white"
              >
                <ChevronLeft className="size-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((index + 1) % items.length);
                }}
                aria-label="Sonraki"
                className="absolute top-1/2 right-4 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white/85 backdrop-blur-md transition-colors hover:bg-white/20 hover:text-white"
              >
                <ChevronRight className="size-5" />
              </button>
            </>
          )}

          {/* Alt Kucuk Kullanim Ipucu */}
          {item.kind === "image" && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-black/65 px-3 py-1 font-mono text-[10px] text-white/65 backdrop-blur-md">
              <Maximize className="size-3" />
              <span>Tekerlek: Yakınlaştır · Sürükle: Kaydır · Çift tık: %250 · 0: Sıfırla</span>
            </div>
          )}
        </div>

        {/* Bilgi Cekmecesi */}
        {infoOpen && (
          <aside className="flex w-80 shrink-0 flex-col gap-4 overflow-y-auto border-l border-white/10 bg-card/95 p-4 text-xs">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Medya Bilgisi
              </div>
              <div className="mt-2 flex flex-col gap-1.5 font-mono text-[11px]">
                {item.project && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Proje</span>
                    <span className="truncate text-foreground">{item.project}</span>
                  </div>
                )}
                {item.model && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Model</span>
                    <span className="truncate text-foreground">{item.model}</span>
                  </div>
                )}
                {item.dimensions && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Boyut</span>
                    <span className="text-foreground">{item.dimensions}</span>
                  </div>
                )}
                {item.seed != null && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Seed</span>
                    <span className="text-foreground">{item.seed}</span>
                  </div>
                )}
                {item.relPath && (
                  <div className="flex flex-col gap-0.5 pt-1">
                    <span className="text-muted-foreground">Dosya</span>
                    <span className="break-all text-[10px] text-foreground/85">{item.relPath}</span>
                  </div>
                )}
              </div>
            </div>

            {item.prompt && (
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Prompt
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <Copy className="size-3" />
                    <span>Kopyala</span>
                  </button>
                </div>
                <p className="rounded-lg border border-border bg-background p-2.5 text-xs leading-relaxed text-foreground/90">
                  {item.prompt}
                </p>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Alt Film Seridi (Birden fazla oge varsa) */}
      {items.length > 1 && (
        <div className="flex h-20 shrink-0 items-center gap-2 overflow-x-auto border-t border-white/10 bg-black/80 px-4 py-2">
          {items.map((it, i) => {
            const active = i === index;
            return (
              <button
                key={`${it.url}-${i}`}
                type="button"
                onClick={() => setLightboxIndex(i)}
                title={it.title}
                className={cn(
                  "relative h-14 w-20 shrink-0 overflow-hidden rounded-md border transition-all",
                  active
                    ? "border-white ring-2 ring-white/40"
                    : "border-white/15 opacity-55 hover:opacity-100",
                )}
              >
                {it.kind === "video" ? (
                  <div className="flex size-full items-center justify-center bg-card text-white/75">
                    <Film className="size-4" />
                  </div>
                ) : (
                  <img src={it.url} alt={it.title} className="size-full object-cover" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
