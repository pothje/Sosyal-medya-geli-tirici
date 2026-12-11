import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Eye,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Upload,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api, LibraryAsset, ProjectDetail } from "@/api";
import { fmtTimecode } from "@/components/StudioVideoPlayer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LightboxMediaItem, useStudio } from "@/context/StudioContext";
import { getDragMedia, isMediaDragEvent, isVideoFileName, setDragMedia } from "@/lib/dnd";
import { cn } from "@/lib/utils";

type CompareMode = "curtain" | "side" | "onion" | "toggle";
type SourceTab = "project" | "library";

const SPEEDS = [0.25, 0.5, 1, 1.5, 2] as const;

export function CompareView() {
  const {
    projects,
    activeProject,
    compareA,
    compareB,
    setCompareSlot,
    swapCompare,
    openLightbox,
    notify,
  } = useStudio();

  const [mode, setMode] = useState<CompareMode>("curtain");
  const [splitPct, setSplitPct] = useState(50);
  const [onionPct, setOnionPct] = useState(50);
  const [showSlotInToggle, setShowSlotInToggle] = useState<"A" | "B">("A");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const curtainDragRef = useRef(false);
  const stageRef = useRef<HTMLDivElement | null>(null);

  // Sol medya tarayicisi (Proje medyasi + Kutuphane)
  const [sourceTab, setSourceTab] = useState<SourceTab>("project");
  const [browseProject, setBrowseProject] = useState<string>(activeProject || projects[0]?.name || "");
  const [projectDetail, setProjectDetail] = useState<ProjectDetail | null>(null);
  const [libAssets, setLibAssets] = useState<LibraryAsset[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseQuery, setBrowseQuery] = useState("");
  const [dropSlotHover, setDropSlotHover] = useState<"A" | "B" | null>(null);

  // Senkron video transport durumu
  const videoARef = useRef<HTMLVideoElement | null>(null);
  const videoBRef = useRef<HTMLVideoElement | null>(null);
  const scrubBarRef = useRef<HTMLDivElement | null>(null);
  const scrubbingRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [loop, setLoop] = useState(true);
  const [muted, setMuted] = useState(false);
  const fps = compareA?.fps ?? compareB?.fps ?? 24;

  const hasVideo = compareA?.kind === "video" || compareB?.kind === "video";

  // Aktif proje degisirse tarayiciya senkronla
  useEffect(() => {
    if (!browseProject && (activeProject || projects[0]?.name)) {
      setBrowseProject(activeProject || projects[0]?.name || "");
    }
  }, [activeProject, projects, browseProject]);

  useEffect(() => {
    if (sourceTab !== "project" || !browseProject) return;
    let alive = true;
    setBrowseLoading(true);
    api
      .project(browseProject)
      .then((res) => {
        if (alive) setProjectDetail(res);
      })
      .catch(() => {
        if (alive) setProjectDetail(null);
      })
      .finally(() => {
        if (alive) setBrowseLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [sourceTab, browseProject]);

  useEffect(() => {
    if (sourceTab !== "library") return;
    let alive = true;
    setBrowseLoading(true);
    api
      .library({})
      .then((res) => {
        if (alive) setLibAssets(res.assets ?? []);
      })
      .catch(() => {
        if (alive) setLibAssets([]);
      })
      .finally(() => {
        if (alive) setBrowseLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [sourceTab]);

  // Tarayici ogelerini duzlestir
  const browserItems = useMemo<LightboxMediaItem[]>(() => {
    const q = browseQuery.trim().toLowerCase();
    const out: LightboxMediaItem[] = [];
    if (sourceTab === "project" && projectDetail) {
      for (const p of projectDetail.photos ?? []) {
        const url = p.final_url || p.url;
        if (!url) continue;
        const spec = projectDetail.project?.photos?.find((x) => x.id === p.id);
        out.push({
          url,
          kind: "image",
          title: p.name || p.id,
          subtitle: `${projectDetail.name} · Fotoğraf`,
          project: projectDetail.name,
          relPath: p.target,
          prompt: spec?.prompt,
          model: projectDetail.photo_model?.name || projectDetail.project?.model,
        });
        for (const v of (p.versions ?? []).filter((ver) => !ver.active)) {
          out.push({
            url: v.url,
            kind: "image",
            title: `${p.name || p.id} (${v.label})`,
            subtitle: `${projectDetail.name} · Eski Sürüm`,
            project: projectDetail.name,
            relPath: v.path,
          });
        }
      }
      for (const s of projectDetail.shots ?? []) {
        if (!s.output?.url) continue;
        const spec = projectDetail.project?.shots?.find((x) => x.id === s.id);
        out.push({
          url: s.output.url,
          kind: "video",
          title: spec?.name || s.id,
          subtitle: `${projectDetail.name} · Video (${s.seconds.toFixed(1)}s)`,
          project: projectDetail.name,
          relPath: `05_outputs/render/${s.id}.mp4`,
          prompt: spec?.prompt,
          fps: projectDetail.model?.constraints?.fps ?? 24,
        });
      }
      for (const kf of projectDetail.assets?.keyframes ?? []) {
        if (out.some((x) => x.url === kf.url)) continue;
        out.push({
          url: kf.url,
          kind: "image",
          title: kf.name,
          subtitle: `${projectDetail.name} · Keyframe`,
          project: projectDetail.name,
          relPath: kf.path,
        });
      }
      for (const ref of projectDetail.assets?.references ?? []) {
        if (out.some((x) => x.url === ref.url)) continue;
        out.push({
          url: ref.url,
          kind: "image",
          title: ref.name,
          subtitle: `${projectDetail.name} · Referans`,
          project: projectDetail.name,
          relPath: ref.path,
        });
      }
    } else if (sourceTab === "library") {
      for (const a of libAssets) {
        const refs = a.references ?? [];
        for (const r of refs) {
          if (!r.url || (r.kind !== "image" && r.kind !== "video")) continue;
          out.push({
            url: r.url,
            kind: r.kind,
            title: `${a.name} · ${r.slot || r.file}`,
            subtitle: `@${a.id}${r.width && r.height ? ` · ${r.width}×${r.height}` : ""}`,
            dimensions: r.width && r.height ? `${r.width}×${r.height}` : undefined,
          });
        }
      }
    }

    if (!q) return out;
    return out.filter((it) => `${it.title} ${it.subtitle ?? ""}`.toLowerCase().includes(q));
  }, [sourceTab, projectDetail, libAssets, browseQuery]);

  // Senkron video yardimcilari
  const syncVideos = useCallback(
    (fn: (v: HTMLVideoElement) => void) => {
      if (videoARef.current) fn(videoARef.current);
      if (videoBRef.current) fn(videoBRef.current);
    },
    [],
  );

  useEffect(() => {
    syncVideos((v) => {
      v.playbackRate = speed;
    });
  }, [speed, syncVideos, compareA?.url, compareB?.url]);

  useEffect(() => {
    syncVideos((v) => {
      v.muted = muted;
    });
  }, [muted, syncVideos, compareA?.url, compareB?.url]);

  const seekBoth = useCallback(
    (t: number) => {
      const clamped = Math.max(0, Math.min(duration || 100, t));
      syncVideos((v) => {
        if (Number.isFinite(v.duration)) {
          v.currentTime = Math.min(v.duration, clamped);
        }
      });
      setCurrentTime(clamped);
    },
    [duration, syncVideos],
  );

  const togglePlayBoth = useCallback(() => {
    const primary = videoARef.current ?? videoBRef.current;
    if (!primary) return;
    if (primary.paused) {
      syncVideos((v) => {
        v.play().catch(() => undefined);
      });
      setPlaying(true);
    } else {
      syncVideos((v) => v.pause());
      setPlaying(false);
    }
  }, [syncVideos]);

  const stepBothFrames = useCallback(
    (delta: number) => {
      syncVideos((v) => v.pause());
      setPlaying(false);
      seekBoth(currentTime + delta / Math.max(1, fps));
    },
    [currentTime, fps, seekBoth, syncVideos],
  );

  // Perde + Video Scrubbing Pointer Move
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (curtainDragRef.current && stageRef.current) {
        const rect = stageRef.current.getBoundingClientRect();
        const pct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
        setSplitPct(Math.max(2, Math.min(98, pct)));
      }
      if (scrubbingRef.current && scrubBarRef.current && duration > 0) {
        const rect = scrubBarRef.current.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        seekBoth(ratio * duration);
      }
    };
    const onUp = () => {
      curtainDragRef.current = false;
      scrubbingRef.current = false;
      setPanning(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [duration, seekBoth]);

  // Klavye kisayollari
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        if (hasVideo) togglePlayBoth();
        else if (mode === "toggle") setShowSlotInToggle((s) => (s === "A" ? "B" : "A"));
      } else if (e.key === "ArrowLeft" && hasVideo) {
        e.preventDefault();
        stepBothFrames(-1);
      } else if (e.key === "ArrowRight" && hasVideo) {
        e.preventDefault();
        stepBothFrames(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasVideo, mode, togglePlayBoth, stepBothFrames]);

  const applyZoom = (next: number) => {
    const clamped = Math.max(0.5, Math.min(6, Number(next.toFixed(2))));
    setZoom(clamped);
    if (clamped <= 1) setPan({ x: 0, y: 0 });
  };

  const resetTransform = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleDropSlot = (slot: "A" | "B", e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDropSlotHover(null);
    const internal = getDragMedia(e);
    if (internal) {
      setCompareSlot(slot, {
        url: internal.url,
        kind: internal.mediaKind,
        title: internal.label,
        subtitle: internal.source === "project" ? `${internal.project} · ${internal.relPath}` : `@${internal.assetId}`,
        project: internal.source === "project" ? internal.project : undefined,
        relPath: internal.source === "project" ? internal.relPath : undefined,
      });
      notify(`"${internal.label}" → Yuva ${slot} yüklendi.`, "success");
      return;
    }
    const file = e.dataTransfer.files?.[0];
    if (file) {
      const objUrl = URL.createObjectURL(file);
      const isVid = file.type.startsWith("video/") || isVideoFileName(file.name);
      setCompareSlot(slot, {
        url: objUrl,
        kind: isVid ? "video" : "image",
        title: file.name,
        subtitle: "Yerel dosya (önizleme)",
      });
      notify(`"${file.name}" → Yuva ${slot} yüklendi.`, "success");
    }
  };

  const renderMediaNode = (item: LightboxMediaItem | null, slot: "A" | "B") => {
    if (!item) return null;
    const style = {
      transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
      transition: panning ? "none" : "transform 100ms ease-out",
    };
    if (item.kind === "video") {
      return (
        <video
          ref={slot === "A" ? videoARef : videoBRef}
          key={item.url}
          src={item.url}
          playsInline
          loop={loop}
          muted={slot === "B" ? true : muted}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d)) setDuration((cur) => Math.max(cur, d));
            e.currentTarget.playbackRate = speed;
          }}
          onTimeUpdate={(e) => {
            if (slot === "A" || !compareA || compareA.kind !== "video") {
              setCurrentTime(e.currentTarget.currentTime);
            }
          }}
          style={style}
          className="max-h-full max-w-full object-contain select-none"
        />
      );
    }
    return (
      <img
        src={item.url}
        alt={item.title}
        draggable={false}
        style={style}
        className="max-h-full max-w-full object-contain select-none"
      />
    );
  };

  const onStageWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    applyZoom(zoom * (e.deltaY < 0 ? 1.18 : 1 / 1.18));
  };

  const onStagePointerDown = (e: React.PointerEvent) => {
    if (zoom <= 1) return;
    setPanning(true);
    panStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const onStagePointerMove = (e: React.PointerEvent) => {
    if (!panning) return;
    setPan({
      x: panStartRef.current.panX + (e.clientX - panStartRef.current.x),
      y: panStartRef.current.panY + (e.clientY - panStartRef.current.y),
    });
  };

  const scrubPct = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-background">
      {/* Sol Medya Secici & Surukle-Birak Havuzu */}
      <aside className="flex h-full w-72 shrink-0 flex-col border-r border-border bg-sidebar">
        <div className="flex flex-col gap-2.5 border-b border-border p-3">
          <div className="flex items-center justify-between">
            <h1 className="text-sm font-semibold text-foreground">Medya Havuzu</h1>
            <span className="font-mono text-[10px] text-muted-foreground">A / B sürükle</span>
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setSourceTab("project")}
              className={cn(
                "inline-flex h-7 items-center justify-center gap-1.5 rounded-md font-medium transition-colors",
                sourceTab === "project" ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <FolderOpen className="size-3.5" />
              <span>Projeler</span>
            </button>
            <button
              type="button"
              onClick={() => setSourceTab("library")}
              className={cn(
                "inline-flex h-7 items-center justify-center gap-1.5 rounded-md font-medium transition-colors",
                sourceTab === "library" ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Layers className="size-3.5" />
              <span>Kütüphane</span>
            </button>
          </div>

          {sourceTab === "project" && (
            <Select value={browseProject} onValueChange={setBrowseProject}>
              <SelectTrigger className="h-8 w-full bg-card text-xs">
                <SelectValue placeholder="Proje seçin" />
              </SelectTrigger>
              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.name} value={p.name} className="text-xs">
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={browseQuery}
              onChange={(e) => setBrowseQuery(e.target.value)}
              placeholder="Kare, oda, karakter ara…"
              className="h-8 bg-card pl-8 text-xs"
            />
          </div>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          {browseLoading ? (
            <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
              <Loader2 className="mr-2 size-3.5 animate-spin" />
              Yükleniyor…
            </div>
          ) : browserItems.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              Bu kaynakta gösterilecek görsel/video yok. Masaüstünden dosya sürükleyip sağdaki A veya B yuvasına da bırakabilirsiniz.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 p-2.5">
              {browserItems.slice(0, 120).map((it, idx) => {
                const isA = compareA?.url === it.url;
                const isB = compareB?.url === it.url;
                return (
                  <div
                    key={`${it.url}-${idx}`}
                    draggable
                    onDragStart={(e) => {
                      if (it.project && it.relPath) {
                        setDragMedia(e, {
                          source: "project",
                          project: it.project,
                          relPath: it.relPath,
                          label: it.title,
                          url: it.url,
                          mediaKind: it.kind,
                        });
                      } else {
                        setDragMedia(e, {
                          source: "library",
                          assetId: it.subtitle?.replace(/^@/, "").split(" ")[0] || "asset",
                          refId: it.title,
                          label: it.title,
                          url: it.url,
                          mediaKind: it.kind,
                        });
                      }
                    }}
                    className={cn(
                      "group relative flex flex-col overflow-hidden rounded-lg border bg-card transition-colors",
                      isA || isB ? "border-primary" : "border-border hover:border-input",
                    )}
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-black">
                      {it.kind === "video" ? (
                        <div className="flex size-full items-center justify-center bg-card text-muted-foreground">
                          <Film className="size-5" />
                        </div>
                      ) : (
                        <img src={it.url} alt={it.title} loading="lazy" className="size-full object-cover" />
                      )}
                      {/* A / B Hizli Atama Butonlari */}
                      <div className="absolute inset-x-1 bottom-1 flex items-center justify-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => setCompareSlot("A", it)}
                          className={cn(
                            "h-5 flex-1 rounded font-mono text-[10px] font-semibold backdrop-blur-md",
                            isA ? "bg-primary text-primary-foreground" : "bg-black/80 text-white hover:bg-primary hover:text-primary-foreground",
                          )}
                        >
                          A Yap
                        </button>
                        <button
                          type="button"
                          onClick={() => setCompareSlot("B", it)}
                          className={cn(
                            "h-5 flex-1 rounded font-mono text-[10px] font-semibold backdrop-blur-md",
                            isB ? "bg-primary text-primary-foreground" : "bg-black/80 text-white hover:bg-primary hover:text-primary-foreground",
                          )}
                        >
                          B Yap
                        </button>
                      </div>
                      {(isA || isB) && (
                        <span className="absolute top-1 left-1 rounded bg-primary px-1.5 py-0.5 font-mono text-[9px] font-bold text-primary-foreground">
                          {isA && isB ? "A+B" : isA ? "A" : "B"}
                        </span>
                      )}
                    </div>
                    <div className="truncate px-1.5 py-1 text-[10px] text-foreground" title={it.title}>
                      {it.title}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </aside>

      {/* Merkez Karsilastirma & Scrubber Sahnesi */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Ust Arac Cubugu */}
        <div className="flex h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-sidebar/70 px-4">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-0.5 text-xs">
            {(
              [
                ["curtain", "Perde (A | B)", SlidersHorizontal],
                ["side", "Yan Yana (Senkron)", Columns2],
                ["onion", "Üst Üste", Layers],
                ["toggle", "Geçiş (A↔B)", Eye],
              ] as [CompareMode, string, typeof Columns2][]
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 font-medium transition-colors",
                  mode === id ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {/* Yakinlastirma */}
            <div className="flex items-center gap-1 rounded-md border border-border bg-card px-1 py-0.5">
              <button
                type="button"
                onClick={() => applyZoom(zoom / 1.25)}
                aria-label="Uzaklaştır"
                className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <ZoomOut className="size-3.5" />
              </button>
              <span className="w-11 text-center font-mono text-[11px] tabular-nums text-foreground">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => applyZoom(zoom * 1.25)}
                aria-label="Yakınlaştır"
                className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <ZoomIn className="size-3.5" />
              </button>
              {zoom !== 1 && (
                <button
                  type="button"
                  onClick={resetTransform}
                  title="Yakınlaştırmayı sıfırla"
                  className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <RotateCcw className="size-3" />
                </button>
              )}
            </div>

            {mode === "onion" && (
              <div className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 text-xs">
                <span className="font-mono text-[10px] text-muted-foreground">B Opaklık</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={onionPct}
                  onChange={(e) => setOnionPct(Number(e.target.value))}
                  className="w-24 accent-primary"
                />
                <span className="w-8 font-mono text-[10px] tabular-nums">%{onionPct}</span>
              </div>
            )}

            {mode === "toggle" && (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={() => setShowSlotInToggle((s) => (s === "A" ? "B" : "A"))}
              >
                Gösterilen: {showSlotInToggle} (Boşluk ile değiştir)
              </Button>
            )}

            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!compareA && !compareB}
              onClick={swapCompare}
              title="A ve B yer değiştir"
            >
              <ArrowLeftRight className="size-3.5" />
              <span>A↔B</span>
            </Button>
          </div>
        </div>

        {/* Aktif Yuva A & Yuva B Surukle-Birak Baslik Cubugu */}
        <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-border bg-card/50 px-4 py-2 text-xs">
          {(["A", "B"] as const).map((slot) => {
            const item = slot === "A" ? compareA : compareB;
            const hover = dropSlotHover === slot;
            return (
              <div
                key={slot}
                onDragOver={(e) => {
                  if (!isMediaDragEvent(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                  if (dropSlotHover !== slot) setDropSlotHover(slot);
                }}
                onDragLeave={() => {
                  if (dropSlotHover === slot) setDropSlotHover(null);
                }}
                onDrop={(e) => handleDropSlot(slot, e)}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 transition-colors",
                  hover
                    ? "studio-drop-active bg-accent"
                    : "border-border bg-background/80",
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded bg-primary font-mono text-[10px] font-bold text-primary-foreground">
                    {slot}
                  </span>
                  {item ? (
                    <div className="min-w-0">
                      <div className="truncate font-medium text-foreground">{item.title}</div>
                      {item.subtitle && (
                        <div className="truncate font-mono text-[10px] text-muted-foreground">{item.subtitle}</div>
                      )}
                    </div>
                  ) : (
                    <span className="truncate text-muted-foreground">
                      Soldan seçin veya görsel/video sürükleyip bırakın…
                    </span>
                  )}
                </div>

                {item && (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openLightbox([item], 0)}
                      title="Tam ekran yakınlaştır"
                      className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <ZoomIn className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareSlot(slot, null)}
                      title={`Yuva ${slot} temizle`}
                      className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Ana Karsilastirma Tuvali */}
        <div
          ref={stageRef}
          onWheel={onStageWheel}
          onPointerDown={onStagePointerDown}
          onPointerMove={onStagePointerMove}
          onDragOver={(e) => {
            if (!isMediaDragEvent(e)) return;
            e.preventDefault();
          }}
          onDrop={(e) => {
            const rect = stageRef.current?.getBoundingClientRect();
            const isLeft = rect ? e.clientX < rect.left + rect.width / 2 : true;
            handleDropSlot(isLeft ? "A" : "B", e);
          }}
          className={cn(
            "studio-stage-grid relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 select-none",
            zoom > 1 ? (panning ? "cursor-grabbing" : "cursor-grab") : "cursor-default",
          )}
        >
          {!compareA && !compareB ? (
            <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card/60 px-8 py-12 text-center backdrop-blur-sm">
              <Columns2 className="size-8 text-muted-foreground" />
              <h2 className="text-sm font-medium text-foreground">Görsel & Video Karşılaştırma Stüdyosu</h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Soldaki havuzdan farklı modellerin veya projelerin çıktılarını <strong>A</strong> ve{" "}
                <strong>B</strong> yuvalarına atayın ya da bilgisayarınızdan doğrudan sürükleyip bırakın.
                Senkron yakınlaştırma, perde kaydırıcı ve kare-kare video sarma anında aktif olur.
              </p>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 font-mono text-[10px] text-muted-foreground">
                <Upload className="size-3" />
                <span>Sol yarıya bırak → A · Sağ yarıya bırak → B</span>
              </div>
            </div>
          ) : mode === "side" ? (
            <div className="grid size-full grid-cols-2 gap-3">
              {(["A", "B"] as const).map((slot) => {
                const it = slot === "A" ? compareA : compareB;
                return (
                  <div
                    key={slot}
                    onDragOver={(e) => {
                      if (!isMediaDragEvent(e)) return;
                      e.preventDefault();
                    }}
                    onDrop={(e) => handleDropSlot(slot, e)}
                    className="relative flex size-full items-center justify-center overflow-hidden rounded-xl border border-border bg-black/90"
                  >
                    <span className="pointer-events-none absolute top-2.5 left-2.5 z-10 rounded bg-black/75 px-2 py-0.5 font-mono text-[11px] font-semibold text-white backdrop-blur-sm">
                      {slot} · {it?.title ?? "Boş"}
                    </span>
                    {it ? (
                      renderMediaNode(it, slot)
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-xs text-muted-foreground">
                        <ImageIcon className="size-6 opacity-50" />
                        <span>Yuva {slot} için medya bırakın</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : mode === "onion" ? (
            <div className="relative flex size-full items-center justify-center overflow-hidden rounded-xl border border-border bg-black/90">
              {compareA && (
                <div className="absolute inset-0 flex items-center justify-center">
                  {renderMediaNode(compareA, "A")}
                </div>
              )}
              {compareB && (
                <div
                  className="absolute inset-0 flex items-center justify-center"
                  style={{ opacity: onionPct / 100 }}
                >
                  {renderMediaNode(compareB, "B")}
                </div>
              )}
              <span className="pointer-events-none absolute top-3 left-3 rounded bg-black/75 px-2 py-0.5 font-mono text-[11px] text-white">
                A ({100 - onionPct}%) + B ({onionPct}%)
              </span>
            </div>
          ) : mode === "toggle" ? (
            <div
              onClick={() => setShowSlotInToggle((s) => (s === "A" ? "B" : "A"))}
              className="relative flex size-full cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-border bg-black/90"
            >
              {showSlotInToggle === "A" ? renderMediaNode(compareA, "A") : renderMediaNode(compareB, "B")}
              <span className="pointer-events-none absolute top-3 left-3 rounded bg-black/80 px-2.5 py-1 font-mono text-xs font-semibold text-white">
                {showSlotInToggle} · {(showSlotInToggle === "A" ? compareA : compareB)?.title ?? "Boş"} (tıkla / Boşluk)
              </span>
            </div>
          ) : (
            /* Perde (Split Curtain) Modu */
            <div className="relative flex size-full items-center justify-center overflow-hidden rounded-xl border border-border bg-black/90">
              {/* Alt Katman: B (Sag) */}
              <div className="absolute inset-0 flex items-center justify-center">
                {compareB ? (
                  renderMediaNode(compareB, "B")
                ) : (
                  <span className="text-xs text-muted-foreground">Yuva B boş</span>
                )}
              </div>

              {/* Ust Katman: A (Sol - clipPath ile kirpilir) */}
              <div
                className="absolute inset-0 flex items-center justify-center"
                style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
              >
                {compareA ? (
                  renderMediaNode(compareA, "A")
                ) : (
                  <span className="text-xs text-muted-foreground">Yuva A boş</span>
                )}
              </div>

              {/* Suruklenebilir Perde Cizgisi */}
              <div
                role="slider"
                aria-label="A/B karşılaştırma perdesi"
                aria-valuemin={2}
                aria-valuemax={98}
                aria-valuenow={Math.round(splitPct)}
                tabIndex={0}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  curtainDragRef.current = true;
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft") setSplitPct((v) => Math.max(2, v - 2));
                  if (e.key === "ArrowRight") setSplitPct((v) => Math.min(98, v + 2));
                }}
                style={{ left: `${splitPct}%` }}
                className="absolute inset-y-0 z-20 flex w-6 -translate-x-1/2 cursor-ew-resize items-center justify-center"
              >
                <div className="h-full w-0.5 bg-white shadow-[0_0_12px_rgba(0,0,0,0.9)]" />
                <div className="absolute top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/40 bg-black/85 text-white shadow-xl backdrop-blur-md">
                  <ArrowLeftRight className="size-3.5" />
                </div>
              </div>

              {/* Kose Etiketleri */}
              <span className="pointer-events-none absolute top-3 left-3 z-10 rounded bg-black/75 px-2 py-0.5 font-mono text-[11px] font-semibold text-white backdrop-blur-sm">
                A · {compareA?.title ?? "Boş"}
              </span>
              <span className="pointer-events-none absolute top-3 right-3 z-10 rounded bg-black/75 px-2 py-0.5 font-mono text-[11px] font-semibold text-white backdrop-blur-sm">
                B · {compareB?.title ?? "Boş"}
              </span>
            </div>
          )}
        </div>

        {/* Senkron Video Scrubber Cubugu (En az bir yuvada video varsa gorunur) */}
        {hasVideo && (
          <div className="flex shrink-0 flex-col gap-2 border-t border-border bg-card px-4 py-2.5">
            <div
              ref={scrubBarRef}
              onPointerDown={(e) => {
                scrubbingRef.current = true;
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                seekBoth(ratio * duration);
              }}
              className="group relative flex h-5 cursor-ew-resize items-center select-none"
            >
              <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/15 group-hover:h-2">
                <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${scrubPct}%` }} />
              </div>
              <div
                className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-black bg-primary shadow"
                style={{ left: `${scrubPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={togglePlayBoth}
                  aria-label={playing ? "Duraklat" : "Oynat"}
                  className="inline-flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground"
                >
                  {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5 translate-x-[0.5px]" />}
                </button>
                <button
                  type="button"
                  onClick={() => seekBoth(Math.max(0, currentTime - 1))}
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <SkipBack className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => stepBothFrames(-1)}
                  className="inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 font-mono text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <ChevronLeft className="size-3.5" />
                  <span>-1f</span>
                </button>
                <button
                  type="button"
                  onClick={() => stepBothFrames(1)}
                  className="inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 font-mono text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <span>+1f</span>
                  <ChevronRight className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => seekBoth(Math.min(duration, currentTime + 1))}
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <SkipForward className="size-3.5" />
                </button>
                <span className="ml-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                  <span className="text-foreground">{fmtTimecode(currentTime)}</span> / {fmtTimecode(duration)} ·
                  Kare {Math.round(currentTime * fps)}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const idx = SPEEDS.indexOf(speed as (typeof SPEEDS)[number]);
                    setSpeed(SPEEDS[(idx + 1) % SPEEDS.length]);
                  }}
                  className="h-6 rounded border border-border bg-background px-2 font-mono text-[10px] text-foreground hover:bg-accent"
                >
                  {speed}x
                </button>
                <button
                  type="button"
                  onClick={() => setLoop((v) => !v)}
                  className={cn(
                    "inline-flex size-7 items-center justify-center rounded-md",
                    loop ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent",
                  )}
                >
                  <Repeat className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setMuted((v) => !v)}
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
