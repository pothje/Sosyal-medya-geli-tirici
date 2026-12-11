import { useEffect, useMemo, useState } from "react";
import {
  Aperture,
  Camera,
  Check,
  Clapperboard,
  Film,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Video,
} from "lucide-react";
import { api, DirectorCatalog, DirectorConfig, DirectorMotion } from "@/api";
import { HalfSheetTab, StudioHalfSheet } from "@/components/StudioHalfSheet";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

let cachedCatalog: DirectorCatalog | null = null;

type DirectorTabId = "bundles" | "lenses" | "lighting" | "camera" | "motions";

const THUMB_BY_ID: Record<string, string> = {
  // Bundles (6)
  etsy_warm_editorial: "/director/etsy_warm_editorial.webp",
  luxury_35mm: "/director/luxury_35mm.webp",
  anamorphic_cinema: "/director/anamorphic_cinema.webp",
  reels_viral_hook: "/director/reels_viral_hook.webp",
  apple_macro_studio: "/director/apple_macro_studio.webp",
  cozy_evening: "/director/cozy_evening.webp",
  // Lenses (7)
  "24mm_wide": "/director/24mm_wide.webp",
  "35mm_editorial": "/director/35mm_editorial.webp",
  "50mm_natural": "/director/50mm_natural.webp",
  "85mm_portrait": "/director/85mm_portrait.webp",
  "100mm_macro": "/director/100mm_macro.webp",
  anamorphic: "/director/anamorphic.webp",
  vintage_halation: "/director/vintage_halation.webp",
  // Lighting moods (7)
  window_diffused: "/director/window_diffused.webp",
  golden_hour: "/director/golden_hour.webp",
  studio_softbox: "/director/studio_softbox.webp",
  chiaroscuro: "/director/chiaroscuro.webp",
  overcast_matte: "/director/overcast_matte.webp",
  warm_lamp: "/director/warm_lamp.webp",
  neon_editorial: "/director/neon_editorial.webp",
  // Camera bodies (6)
  modern_cinema: "/director/modern_cinema.webp",
  film_35mm: "/director/film_35mm.webp",
  film_8mm: "/director/film_8mm.webp",
  medium_format: "/director/medium_format.webp",
  macro_studio: "/director/macro_studio.webp",
  handheld_doc: "/director/handheld_doc.webp",
};

const APERTURE_IRIS_SCALE: Record<string, number> = {
  f1_4: 0.86,
  f2_8: 0.68,
  f4: 0.52,
  f8: 0.36,
  f11: 0.22,
};

const MOTION_BADGE: Record<string, string> = {
  dolly_in: "↗ İleri",
  dolly_out: "↙ Geri",
  hero_reveal: "↙ Açılış",
  crash_zoom: "⚡ Hızlı Zoom",
  table_orbit: "↻ Yarım Yörünge",
  orbit_360: "↻ 360° Yörünge",
  bullet_freeze: "❄ Donuk Zaman",
  arc_low_angle: "↷ Alt Yay",
  crane_up: "↑ Vinç Yukarı",
  crane_down: "↓ Vinç Aşağı",
  pedestal_rise: "↑ Dikey Yükseliş",
  topdown_spiral: " spiral 90°",
  macro_sweep: "→ Makro Kayış",
  slider_lateral: "↔ Yatay Ray",
  whip_pan: "⇄ Whip Pan",
  handheld_breathe: "〰 Doğal El",
  fpv_swoop: "🚀 FPV Dalış",
  tilt_reveal: "↑ Tilt Açılış",
  rack_focus: "◎ Odak Geçişi",
  locked_timelapse: "⏱ Sabit Kadraj",
};

type Props = {
  kind: "photo" | "video";
  director: DirectorConfig | undefined;
  prompt: string;
  onApply: (nextDirector: DirectorConfig, composedPrompt: string, motionObj?: DirectorMotion | null) => void;
};

export function DirectorControlsBar({ kind, director, prompt, onApply }: Props) {
  const [catalog, setCatalog] = useState<DirectorCatalog | null>(cachedCatalog);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<DirectorTabId>(kind === "video" ? "motions" : "bundles");
  const [motionCat, setMotionCat] = useState("all");
  const [lastClause, setLastClause] = useState("");
  const cur = director ?? {};

  useEffect(() => {
    if (cachedCatalog) return;
    api
      .directorCatalog()
      .then((res) => {
        cachedCatalog = res;
        setCatalog(res);
      })
      .catch(() => undefined);
  }, []);

  const updateField = async (patch: Partial<DirectorConfig>, motionObj?: DirectorMotion | null) => {
    const next: DirectorConfig = { ...cur, ...patch };
    try {
      const composed = await api.directorCompose({
        prompt,
        director: next,
        kind,
      });
      setLastClause(composed.clause || "");
      onApply(composed.director, composed.prompt, motionObj);
    } catch {
      onApply(next, prompt, motionObj);
    }
  };

  const resetAll = async () => {
    const empty: DirectorConfig = {};
    try {
      const composed = await api.directorCompose({
        prompt,
        director: empty,
        kind,
      });
      setLastClause("");
      onApply(composed.director, composed.prompt, null);
    } catch {
      onApply(empty, prompt, null);
    }
  };

  const openOnTab = (tab: DirectorTabId) => {
    setActiveTab(tab);
    setSheetOpen(true);
  };

  const activeCount = [cur.bundle, cur.lens, cur.lighting, cur.aperture, cur.camera_body, cur.motion].filter(Boolean)
    .length;

  const activeBundle = useMemo(
    () => catalog?.bundles.find((b) => b.id === cur.bundle),
    [catalog, cur.bundle],
  );
  const activeLens = useMemo(
    () => catalog?.lenses.find((l) => l.id === cur.lens),
    [catalog, cur.lens],
  );
  const activeLight = useMemo(
    () => catalog?.lighting_moods.find((m) => m.id === cur.lighting),
    [catalog, cur.lighting],
  );
  const activeBody = useMemo(
    () => catalog?.camera_bodies.find((c) => c.id === cur.camera_body),
    [catalog, cur.camera_body],
  );
  const activeAperture = useMemo(
    () => catalog?.apertures.find((a) => a.id === cur.aperture),
    [catalog, cur.aperture],
  );
  const activeMotion = useMemo(
    () => catalog?.camera_motions.find((m) => m.id === cur.motion),
    [catalog, cur.motion],
  );

  if (!catalog) return null;

  const motions =
    motionCat === "all"
      ? catalog.camera_motions
      : catalog.camera_motions.filter((m) => m.category === motionCat);

  const tabs: HalfSheetTab[] = [
    ...(kind === "video"
      ? [
          {
            id: "motions",
            label: "Hareket",
            badge: catalog.camera_motions.length,
            icon: <Video className="size-3" />,
          },
        ]
      : []),
    {
      id: "bundles",
      label: "Stil Paketi",
      badge: catalog.bundles.length,
      icon: <Sparkles className="size-3" />,
    },
    {
      id: "lenses",
      label: "Lens",
      badge: catalog.lenses.length,
      icon: <Aperture className="size-3" />,
    },
    {
      id: "lighting",
      label: "Işık",
      badge: catalog.lighting_moods.length,
      icon: <Sun className="size-3" />,
    },
    {
      id: "camera",
      label: "Sensör & f/",
      icon: <Film className="size-3" />,
    },
  ];

  return (
    <>
      {/* Sağ Denetçi İçindeki Minimalist 2x2 Görsel Kamera & Işık Özeti */}
      <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card/70 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => openOnTab(kind === "video" ? "motions" : "bundles")}
            className="inline-flex min-w-0 items-center gap-1.5 text-left text-xs font-medium text-foreground hover:text-white"
          >
            <Camera className="size-3.5 shrink-0 text-primary" />
            <span className="truncate">Kamera & Işık</span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {activeCount > 0 && (
              <button
                type="button"
                onClick={resetAll}
                title="Sıfırla"
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <RotateCcw className="size-2.5" />
              </button>
            )}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => openOnTab(kind === "video" ? "motions" : "bundles")}
              className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <SlidersHorizontal className="size-3" />
              <span>Aç</span>
              {activeCount > 0 && (
                <span className="rounded-full bg-primary/20 px-1 font-mono text-[9px] font-bold text-foreground">
                  {activeCount}
                </span>
              )}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {kind === "video" ? (
            <button
              type="button"
              data-active={Boolean(activeMotion)}
              onClick={() => openOnTab("motions")}
              className={cn(
                "studio-card-interactive group relative flex h-14 flex-col justify-end overflow-hidden rounded-lg border p-2 text-left",
                activeMotion ? "border-primary ring-1 ring-primary/35" : "border-border/80 hover:border-input",
              )}
            >
              <img
                src="/director/motion_stage.webp"
                alt=""
                loading="lazy"
                className={cn(
                  "pointer-events-none absolute inset-0 size-full object-cover opacity-75 transition-transform duration-500",
                  activeMotion ? `cam-anim-${activeMotion.id}` : "group-hover:scale-105",
                )}
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/10" />
              <span className="relative z-10 flex items-center justify-between text-[9px] font-medium tracking-wide text-white/65 uppercase">
                <span>Hareket</span>
                {activeMotion && <span className="size-1.5 rounded-full bg-status-ready" />}
              </span>
              <span className="relative z-10 truncate text-[11px] font-medium text-white">
                {activeMotion ? activeMotion.label : "Sabit"}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openOnTab("bundles")}
              className={cn(
                "studio-card-interactive group relative flex h-14 flex-col justify-end overflow-hidden rounded-lg border p-2 text-left",
                activeBundle ? "border-primary ring-1 ring-primary/35" : "border-border/80 hover:border-input",
              )}
            >
              <img
                src={THUMB_BY_ID[activeBundle?.id || "etsy_warm_editorial"]}
                alt=""
                loading="lazy"
                className="pointer-events-none absolute inset-0 size-full object-cover opacity-80 transition-transform duration-300 group-hover:scale-105"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/10" />
              <span className="relative z-10 flex items-center justify-between text-[9px] font-medium tracking-wide text-white/65 uppercase">
                <span>Stil</span>
                {activeBundle && <span className="size-1.5 rounded-full bg-status-ready" />}
              </span>
              <span className="relative z-10 truncate text-[11px] font-medium text-white">
                {activeBundle ? activeBundle.label : "Doğal"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => openOnTab("lenses")}
            className={cn(
              "studio-card-interactive group relative flex h-14 flex-col justify-end overflow-hidden rounded-lg border p-2 text-left",
              activeLens ? "border-primary ring-1 ring-primary/35" : "border-border/80 hover:border-input",
            )}
          >
            <img
              src={THUMB_BY_ID[activeLens?.id || "50mm_natural"]}
              alt=""
              loading="lazy"
              className="pointer-events-none absolute inset-0 size-full object-cover opacity-80 transition-transform duration-300 group-hover:scale-105"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/10" />
            <span className="relative z-10 flex items-center justify-between text-[9px] font-medium tracking-wide text-white/65 uppercase">
              <span>Lens</span>
              {activeLens && <span className="size-1.5 rounded-full bg-status-ready" />}
            </span>
            <span className="relative z-10 truncate text-[11px] font-medium text-white">
              {activeLens ? activeLens.label : "Otomatik"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openOnTab("lighting")}
            className={cn(
              "studio-card-interactive group relative flex h-14 flex-col justify-end overflow-hidden rounded-lg border p-2 text-left",
              activeLight ? "border-primary ring-1 ring-primary/35" : "border-border/80 hover:border-input",
            )}
          >
            <img
              src={THUMB_BY_ID[activeLight?.id || "window_diffused"]}
              alt=""
              loading="lazy"
              className="pointer-events-none absolute inset-0 size-full object-cover opacity-80 transition-transform duration-300 group-hover:scale-105"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/10" />
            <span className="relative z-10 flex items-center justify-between text-[9px] font-medium tracking-wide text-white/65 uppercase">
              <span>Işık</span>
              {activeLight && <span className="size-1.5 rounded-full bg-status-ready" />}
            </span>
            <span className="relative z-10 truncate text-[11px] font-medium text-white">
              {activeLight ? activeLight.label : "Gün Işığı"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openOnTab("camera")}
            className={cn(
              "studio-card-interactive group relative flex h-14 flex-col justify-end overflow-hidden rounded-lg border p-2 text-left",
              activeBody || activeAperture
                ? "border-primary ring-1 ring-primary/35"
                : "border-border/80 hover:border-input",
            )}
          >
            <img
              src={
                activeBody
                  ? THUMB_BY_ID[activeBody.id]
                  : cur.aperture === "f1_4" || cur.aperture === "f2_8"
                    ? "/director/aperture_shallow.webp"
                    : "/director/modern_cinema.webp"
              }
              alt=""
              loading="lazy"
              className="pointer-events-none absolute inset-0 size-full object-cover opacity-80 transition-transform duration-300 group-hover:scale-105"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/10" />
            <span className="relative z-10 flex items-center justify-between text-[9px] font-medium tracking-wide text-white/65 uppercase">
              <span>Sensör</span>
              {(activeBody || activeAperture) && <span className="size-1.5 rounded-full bg-status-ready" />}
            </span>
            <span className="relative z-10 truncate text-[11px] font-medium text-white">
              {[activeBody?.label, activeAperture?.label].filter(Boolean).join(" · ") || "Standart"}
            </span>
          </button>
        </div>
      </div>

      {/* YARIM SEKME: Görsel Kamera & Işık Stüdyosu */}
      <StudioHalfSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title="Kamera & Işık Stüdyosu"
        icon={<Camera className="size-4 text-primary" />}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as DirectorTabId)}
        widthClass="w-[min(520px,calc(100vw-24px))]"
        headerRight={
          activeCount > 0 ? (
            <Button type="button" variant="ghost" size="xs" onClick={resetAll} className="gap-1 text-[11px]">
              <RotateCcw className="size-3" />
              <span>Temizle ({activeCount})</span>
            </Button>
          ) : null
        }
        footer={
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">
              {[
                activeMotion?.label,
                activeBundle?.label,
                activeLens?.label,
                activeLight?.label,
                activeBody?.label,
                activeAperture?.label,
              ]
                .filter(Boolean)
                .join(" · ") ||
                lastClause ||
                "Varsayılan doğal kamera"}
            </div>
            <Button type="button" size="xs" onClick={() => setSheetOpen(false)}>
              Tamam
            </Button>
          </div>
        }
      >
        {/* SEKME 1: HAZIR STİL PAKETLERİ */}
        {activeTab === "bundles" && (
          <div className="grid grid-cols-2 gap-2.5">
              {catalog.bundles.map((b) => {
                const active = cur.bundle === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => updateField({ ...b.config, bundle: active ? undefined : b.id })}
                    className={cn(
                      "studio-card-interactive group relative flex flex-col overflow-hidden rounded-xl border bg-card text-left",
                      active
                        ? "border-primary ring-2 ring-primary/35"
                        : "border-border hover:border-input",
                    )}
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                      <img
                        src={THUMB_BY_ID[b.id]}
                        alt={b.label}
                        loading="lazy"
                        className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/15" />
                      {active && (
                        <span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md">
                          <Check className="size-3 stroke-[2.5]" />
                        </span>
                      )}
                      <div className="absolute bottom-1.5 left-2 flex flex-wrap gap-1">
                        {b.config.lens && (
                          <span className="rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] text-white/90 backdrop-blur-sm">
                            {b.config.lens.replace("_", " ")}
                          </span>
                        )}
                        {b.config.aperture && (
                          <span className="rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] text-white/90 backdrop-blur-sm">
                            {b.config.aperture.replace("f", "f/").replace("_", ".")}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col gap-0.5 p-2.5">
                      <span className="text-xs font-semibold text-foreground">{b.label}</span>
                      <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                        {b.short}
                      </span>
                    </div>
                  </button>
                );
              })}
          </div>
        )}

        {/* SEKME 2: LENS & ODAK UZAKLIĞI */}
        {activeTab === "lenses" && (
          <div className="grid grid-cols-2 gap-2.5">
              {catalog.lenses.map((l) => {
                const active = cur.lens === l.id;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => updateField({ lens: active ? undefined : l.id, bundle: undefined })}
                    className={cn(
                      "studio-card-interactive group relative flex flex-col overflow-hidden rounded-xl border bg-card text-left",
                      active
                        ? "border-primary ring-2 ring-primary/35"
                        : "border-border hover:border-input",
                    )}
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                      <img
                        src={THUMB_BY_ID[l.id]}
                        alt={l.label}
                        loading="lazy"
                        className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                      {active && (
                        <span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md">
                          <Check className="size-3 stroke-[2.5]" />
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col gap-0.5 p-2.5">
                      <span className="text-xs font-semibold text-foreground">{l.label}</span>
                      <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                        {l.short}
                      </span>
                    </div>
                  </button>
                );
              })}
          </div>
        )}

        {/* SEKME 3: IŞIK & ATMOSFER */}
        {activeTab === "lighting" && (
          <div className="grid grid-cols-2 gap-2.5">
              {catalog.lighting_moods.map((m) => {
                const active = cur.lighting === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => updateField({ lighting: active ? undefined : m.id, bundle: undefined })}
                    className={cn(
                      "studio-card-interactive group relative flex flex-col overflow-hidden rounded-xl border bg-card text-left",
                      active
                        ? "border-primary ring-2 ring-primary/35"
                        : "border-border hover:border-input",
                    )}
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                      <img
                        src={THUMB_BY_ID[m.id]}
                        alt={m.label}
                        loading="lazy"
                        className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                      {active && (
                        <span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md">
                          <Check className="size-3 stroke-[2.5]" />
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col gap-0.5 p-2.5">
                      <span className="text-xs font-semibold text-foreground">{m.label}</span>
                      <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                        {m.short}
                      </span>
                    </div>
                  </button>
                );
              })}
          </div>
        )}

        {/* SEKME 4: KAMERA GÖVDESİ (SENSÖR / FİLM) & GÖRSEL DİYAFRAM */}
        {activeTab === "camera" && (
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3">
              <div className="text-xs font-semibold text-foreground">Diyafram (f-stop)</div>

              <div className="grid grid-cols-2 gap-2">
                <div className="relative h-20 overflow-hidden rounded-lg border border-border/70">
                  <img src="/director/aperture_shallow.webp" alt="" className="size-full object-cover" />
                  <span className="absolute bottom-1 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
                    f/1.4 – Kremamsı Bokeh
                  </span>
                </div>
                <div className="relative h-20 overflow-hidden rounded-lg border border-border/70">
                  <img src="/director/aperture_deep.webp" alt="" className="size-full object-cover" />
                  <span className="absolute bottom-1 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
                    f/11 – Tam Oda Netliği
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {catalog.apertures.map((a) => {
                  const active = cur.aperture === a.id;
                  const holeScale = APERTURE_IRIS_SCALE[a.id] ?? 0.5;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      title={a.short}
                      onClick={() => updateField({ aperture: active ? undefined : a.id, bundle: undefined })}
                      className={cn(
                        "studio-card-interactive flex flex-col items-center gap-1 rounded-lg border p-2 text-center",
                        active
                          ? "border-primary bg-accent text-foreground ring-1 ring-primary/35"
                          : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {/* Görsel Diyafram Yaprağı Halkası */}
                      <span className="relative flex size-7 items-center justify-center rounded-full border border-white/25 bg-black/70">
                        <span
                          style={{
                            width: `${Math.round(holeScale * 22)}px`,
                            height: `${Math.round(holeScale * 22)}px`,
                          }}
                          className={cn(
                            "rounded-full transition-all duration-200",
                            active ? "bg-primary shadow-[0_0_8px_oklch(1_0_0/65%)]" : "bg-white/65",
                          )}
                        />
                      </span>
                      <span className="font-mono text-[11px] font-semibold">{a.label}</span>
                      <span className="line-clamp-1 text-[9px] text-muted-foreground">
                        {a.id === "f1_4"
                          ? "Ultra Bokeh"
                          : a.id === "f2_8"
                            ? "Portre"
                            : a.id === "f4"
                              ? "Dengeli"
                              : a.id === "f8"
                                ? "Keskin"
                                : "Tam Net"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 6 Kamera Gövdesi & Film Karakteri */}
            <div className="flex flex-col gap-2">
              <div className="text-xs font-semibold text-foreground">Kamera Gövdesi & Sensör / Film Dokusu</div>
              <div className="grid grid-cols-2 gap-2.5">
                {catalog.camera_bodies.map((c) => {
                  const active = cur.camera_body === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        updateField({ camera_body: active ? undefined : c.id, bundle: undefined })
                      }
                      className={cn(
                        "studio-card-interactive group relative flex flex-col overflow-hidden rounded-xl border bg-card text-left",
                        active
                          ? "border-primary ring-2 ring-primary/35"
                          : "border-border hover:border-input",
                      )}
                    >
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                        <img
                          src={THUMB_BY_ID[c.id]}
                          alt={c.label}
                          loading="lazy"
                          className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                        {active && (
                          <span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md">
                            <Check className="size-3 stroke-[2.5]" />
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col gap-0.5 p-2.5">
                        <span className="text-xs font-semibold text-foreground">{c.label}</span>
                        <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                          {c.short}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* SEKME 5 (VİDEO): 20 CANLI ANİMASYONLU KAMERA HAREKETİ */}
        {activeTab === "motions" && kind === "video" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                Kartların üzerine gelin: kamera yörüngesi canlı oynar. Seçildiğinde ilgili Camera LoRA otomatik bağlanır.
              </p>
              <Clapperboard className="size-4 shrink-0 text-muted-foreground" />
            </div>

            <div className="flex flex-wrap gap-1">
              {catalog.motion_categories.map((mc) => (
                <button
                  key={mc.id}
                  type="button"
                  onClick={() => setMotionCat(mc.id)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all active:scale-[0.96]",
                    motionCat === mc.id
                      ? "border-primary bg-accent text-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {mc.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {motions.map((m) => {
                const active = cur.motion === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-active={active}
                    onClick={() =>
                      updateField({ motion: active ? undefined : m.id }, active ? null : m)
                    }
                    className={cn(
                      "studio-card-interactive group relative flex flex-col overflow-hidden rounded-xl border bg-card text-left",
                      active
                        ? "border-primary ring-2 ring-primary/35"
                        : "border-border hover:border-input",
                    )}
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                      <img
                        src="/director/motion_stage.webp"
                        alt={m.label}
                        loading="lazy"
                        className={cn(
                          "size-full object-cover will-change-transform",
                          `cam-anim-${m.id}`,
                        )}
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/20" />
                      <span className="absolute top-1.5 left-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-medium text-white backdrop-blur-sm">
                        {MOTION_BADGE[m.id] ?? m.category}
                      </span>
                      {m.camera_lora_key && (
                        <span className="absolute bottom-1.5 left-2 rounded border border-white/15 bg-black/70 px-1.5 py-0.5 font-mono text-[9px] text-white/85">
                          LoRA
                        </span>
                      )}
                      {active && (
                        <span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md">
                          <Check className="size-3 stroke-[2.5]" />
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col gap-0.5 p-2.5">
                      <span className="text-xs font-semibold text-foreground">{m.label}</span>
                      <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                        {m.short}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </StudioHalfSheet>
    </>
  );
}
