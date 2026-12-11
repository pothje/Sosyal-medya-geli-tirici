import { ComponentType, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  AtSign,
  AudioLines,
  Camera,
  Check,
  ChevronDown,
  Clapperboard,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mic,
  Rewind,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
  Zap,
} from "lucide-react";
import { InputKey, ModelInfo, PhotoModel } from "@/api";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/* ============================================================================
   1. SegmentedTabs — Kayarak hareket eden cam haplı sekme çubuğu
   ============================================================================ */

export type SegmentedTabItem<T extends string = string> = {
  id: T;
  label: string;
  badge?: number | string;
  icon?: ComponentType<{ className?: string }>;
};

type SegmentedTabsProps<T extends string> = {
  items: SegmentedTabItem<T>[];
  value: T;
  onValueChange: (next: T) => void;
  ariaLabel: string;
  size?: "sm" | "md";
  equalWidth?: boolean;
  className?: string;
};

export function SegmentedTabs<T extends string>({
  items,
  value,
  onValueChange,
  ariaLabel,
  size = "md",
  equalWidth = false,
  className,
}: SegmentedTabsProps<T>) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const btn = btnRefs.current[value];
      if (!btn) return;
      const nextLeft = btn.offsetLeft;
      const nextWidth = btn.offsetWidth;
      setPill((prev) =>
        prev && prev.left === nextLeft && prev.width === nextWidth
          ? prev
          : { left: nextLeft, width: nextWidth },
      );
    };
    measure();
    const raf = window.requestAnimationFrame(measure);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro && trackRef.current) ro.observe(trackRef.current);
    window.addEventListener("resize", measure);
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [value, items]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (items.length < 2) return;
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % items.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + items.length) % items.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = items.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      const target = items[nextIdx];
      onValueChange(target.id);
      btnRefs.current[target.id]?.focus();
    }
  };

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "relative flex items-center gap-0.5 rounded-xl border border-white/[0.08] bg-black/45 p-1 shadow-[inset_0_1px_3px_rgba(0,0,0,0.58)]",
        className,
      )}
    >
      {pill && (
        <span
          aria-hidden="true"
          style={{
            transform: `translate3d(${pill.left}px, 0, 0)`,
            width: `${pill.width}px`,
          }}
          className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg border border-white/[0.15] bg-gradient-to-b from-white/[0.14] to-white/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.18)] transition-[transform,width] duration-220 ease-[cubic-bezier(0.22,1,0.36,1)]"
        >
          <span className="absolute bottom-0.5 left-1/2 h-[1.5px] w-5 -translate-x-1/2 rounded-full bg-primary/75" />
        </span>
      )}

      {items.map((item, idx) => {
        const Icon = item.icon;
        const active = value === item.id;
        return (
          <button
            key={item.id}
            ref={(el) => {
              btnRefs.current[item.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onValueChange(item.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "relative z-10 inline-flex items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              equalWidth ? "min-w-0 flex-1" : "flex-auto",
              size === "sm" ? "h-7 px-2 text-[11px]" : "h-8 px-2 text-xs",
              active ? "text-foreground" : "text-muted-foreground hover:text-foreground/90",
            )}
          >
            {Icon && (
              <Icon
                className={cn(
                  "shrink-0 transition-colors",
                  size === "sm" ? "size-3" : "size-3.5",
                  active ? "text-primary" : "text-muted-foreground",
                )}
                aria-hidden="true"
              />
            )}
            <span className="truncate">{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={cn(
                  "shrink-0 rounded-md px-1.5 py-px font-mono text-[10px] leading-tight tabular-nums transition-colors",
                  active
                    ? "bg-white/[0.15] text-foreground"
                    : "bg-white/[0.06] text-muted-foreground",
                )}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ============================================================================
   2. VideoModelPicker — Zengin kartlı video motoru açılır listesi
   ============================================================================ */

type ModelMeta = {
  icon: ComponentType<{ className?: string }>;
  summary: string;
  tags: { label: string; tone?: "open" | "audio" | "neutral" }[];
};

const VIDEO_MODEL_META: Record<string, ModelMeta> = {
  minimax_h3: {
    icon: AudioLines,
    summary: "Doğal sesli UGC, AudioLock dudak senkronu ve 4 adımlı hızlı ürün sahneleri.",
    tags: [
      { label: "Sesli", tone: "audio" },
      { label: "AnyFlow 2.0", tone: "neutral" },
    ],
  },
  kandinsky6: {
    icon: Sparkles,
    summary: "Bölge kısıtsız açık kaynak 29B sinema motoru + 2-adım 1080p VSR 2.0.",
    tags: [
      { label: "MIT", tone: "open" },
      { label: "44.1 kHz", tone: "audio" },
    ],
  },
  ltx25: {
    icon: Zap,
    summary: "8 adımlı hızlı video + ses üretimi ve IC-LoRA kamera hareket kontrolü.",
    tags: [
      { label: "Sesli", tone: "audio" },
      { label: "8-Adım", tone: "neutral" },
    ],
  },
  wan22: {
    icon: Clapperboard,
    summary: "Açık lisanslı 14B akıcı hareket, ilk-son kare geçiş ve kontrol videosu.",
    tags: [
      { label: "Apache-2.0", tone: "open" },
      { label: "Sessiz", tone: "neutral" },
    ],
  },
  wan_vace: {
    icon: Layers,
    summary: "Çoklu referans görsel ve kontrol videosuyla tutarlı sahne kurgusu.",
    tags: [
      { label: "Apache-2.0", tone: "open" },
      { label: "Referans", tone: "neutral" },
    ],
  },
  infinitetalk: {
    icon: Mic,
    summary: "Verilen ses kaydına birebir konuşan UGC avatar ve sunucu videoları.",
    tags: [
      { label: "Apache-2.0", tone: "open" },
      { label: "Dudak", tone: "audio" },
    ],
  },
};

function getVideoModelMeta(m: ModelInfo): ModelMeta {
  if (VIDEO_MODEL_META[m.id]) return VIDEO_MODEL_META[m.id];
  const tags: ModelMeta["tags"] = [];
  if (m.license?.name) {
    const isOpen = /mit|apache/i.test(m.license.name);
    tags.push({ label: m.license.name.split(" ")[0], tone: isOpen ? "open" : "neutral" });
  }
  tags.push({ label: m.audio ? "Sesli" : "Sessiz", tone: m.audio ? "audio" : "neutral" });
  return {
    icon: Film,
    summary: `${m.modes.length} üretim modu · ${m.constraints.fps} fps`,
    tags,
  };
}

function tagClass(tone: "open" | "audio" | "neutral" = "neutral") {
  if (tone === "open") {
    return "border-status-ready/30 bg-status-ready/12 text-status-ready";
  }
  if (tone === "audio") {
    return "border-white/[0.14] bg-white/[0.09] text-foreground/90";
  }
  return "border-white/[0.08] bg-white/[0.05] text-muted-foreground";
}

type VideoModelPickerProps = {
  models: ModelInfo[];
  value: string;
  disabled?: boolean;
  busy?: boolean;
  onChange: (modelId: string) => Promise<void> | void;
};

export function VideoModelPicker({
  models,
  value,
  disabled = false,
  busy = false,
  onChange,
}: VideoModelPickerProps) {
  const [open, setOpen] = useState(false);
  const current = models.find((m) => m.id === value) ?? models[0];
  const currentMeta = current ? getVideoModelMeta(current) : null;
  const CurrentIcon = currentMeta?.icon ?? Film;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Video modeli"
          disabled={disabled || busy}
          className={cn(
            "group flex h-[50px] w-full min-w-0 flex-col justify-center gap-0.5 rounded-xl border bg-card/90 px-2.5 text-left shadow-[0_1px_2px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.05)] transition-[border-color,background-color,box-shadow] duration-150 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-55",
            open
              ? "border-white/[0.28] bg-accent/70 ring-2 ring-white/[0.08]"
              : "border-white/[0.11] hover:border-white/[0.22] hover:bg-card",
          )}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9.5px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
              Model
            </span>
            {current && (
              <span
                className={cn(
                  "inline-flex items-center gap-0.5 text-[9.5px] font-medium",
                  current.audio ? "text-foreground/75" : "text-muted-foreground/70",
                )}
              >
                {current.audio ? (
                  <Volume2 className="size-2.5" aria-hidden="true" />
                ) : (
                  <VolumeX className="size-2.5" aria-hidden="true" />
                )}
                <span>{current.audio ? "Sesli" : "Sessiz"}</span>
              </span>
            )}
          </div>
          <div className="flex min-w-0 items-center justify-between gap-1.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <CurrentIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate text-xs font-semibold text-foreground">
                {current?.display_name || value}
              </span>
            </span>
            {busy ? (
              <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronDown
                className={cn(
                  "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:text-foreground",
                  open && "rotate-180 text-foreground",
                )}
                aria-hidden="true"
              />
            )}
          </div>
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        sideOffset={8}
        collisionPadding={12}
        className="w-[min(368px,calc(100vw-24px))] gap-0 overflow-hidden p-0"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-sidebar/80 px-3.5 py-2">
          <div className="flex items-center gap-2">
            <Film className="size-3.5 text-primary" aria-hidden="true" />
            <span className="text-xs font-semibold text-foreground">Video Üretim Motoru</span>
          </div>
          <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
            {models.length} motor
          </span>
        </div>

        <div className="flex max-h-[min(560px,74vh)] flex-col gap-0.5 overflow-y-auto p-1.5">
          {models.map((m) => {
            const active = m.id === value;
            const meta = getVideoModelMeta(m);
            const Icon = meta.icon;
            const shortName =
              m.id === "infinitetalk" ? "InfiniteTalk (Avatar)" : m.display_name;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={async () => {
                  setOpen(false);
                  if (m.id !== value) {
                    await onChange(m.id);
                  }
                }}
                className={cn(
                  "group flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-all duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  active
                    ? "border-white/[0.22] bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
                    : "border-transparent hover:border-white/[0.1] hover:bg-white/[0.04]",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-7.5 shrink-0 items-center justify-center rounded-lg border transition-colors",
                    active
                      ? "border-white/[0.18] bg-primary/14 text-primary"
                      : "border-white/[0.08] bg-black/35 text-muted-foreground group-hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-foreground">{shortName}</span>
                    {meta.tags.map((t) => (
                      <span
                        key={t.label}
                        className={cn(
                          "shrink-0 rounded-md border px-1.5 py-px text-[9.5px] font-medium leading-tight",
                          tagClass(t.tone),
                        )}
                      >
                        {t.label}
                      </span>
                    ))}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                    {meta.summary}
                  </p>
                  <div className="mt-1 flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground/70 tabular-nums">
                    <span>{m.modes.length} mod</span>
                    <span>·</span>
                    <span>{m.constraints.fps} fps</span>
                    {m.base_weights_gb > 0 && (
                      <>
                        <span>·</span>
                        <span>~{m.base_weights_gb.toFixed(0)} GB</span>
                      </>
                    )}
                  </div>
                </div>

                <span
                  className={cn(
                    "mt-1 flex size-4.5 shrink-0 items-center justify-center rounded-full transition-all",
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "border border-white/[0.1] bg-transparent opacity-0 group-hover:opacity-40",
                  )}
                >
                  {active && <Check className="size-2.5 stroke-[2.75]" aria-hidden="true" />}
                </span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/* ============================================================================
   3. VideoModePicker — Zengin kartlı üretim modu açılır listesi
   ============================================================================ */

type ModeMeta = {
  label: string;
  summary: string;
  icon: ComponentType<{ className?: string }>;
};

export const VIDEO_MODE_META: Record<string, ModeMeta> = {
  i2v: {
    label: "İlk Kareden",
    summary: "Seçtiğiniz başlangıç fotoğrafını doğal hareketle canlandırır.",
    icon: ImageIcon,
  },
  t2v: {
    label: "Metinden Video",
    summary: "Görsel yüklemeden yalnızca sahne istem metninden video üretir.",
    icon: Sparkles,
  },
  flf2v: {
    label: "İlk + Son Kare",
    summary: "Başlangıç ve bitiş karesi arasında akıcı köprü geçişi kurar.",
    icon: ArrowLeftRight,
  },
  l2v: {
    label: "Son Kareden",
    summary: "Hedef son kareye ulaşacak şekilde geriye kurgulanmış hareket üretir.",
    icon: Rewind,
  },
  ref: {
    label: "Referanstan",
    summary: "Ürün, kişi veya mekânı @etiket referanslarıyla tutarlı korur.",
    icon: AtSign,
  },
  control: {
    label: "Kontrol Videosu",
    summary: "Blender Graybox veya hareket videosunun kamera yolunu izler.",
    icon: Clapperboard,
  },
};

const INPUT_SHORT_LABEL: Record<InputKey, string> = {
  first: "İlk Kare",
  last: "Son Kare",
  control: "Kontrol Videosu",
  ref: "Referans Görsel",
};

type VideoModePickerProps = {
  model: ModelInfo | null;
  value: string;
  onChange: (mode: string) => void;
};

export function VideoModePicker({ model, value, onChange }: VideoModePickerProps) {
  const [open, setOpen] = useState(false);
  const modes = model?.modes?.length ? model.modes : [value];
  const activeMeta = VIDEO_MODE_META[value] ?? {
    label: value,
    summary: "Seçili üretim modu.",
    icon: Film,
  };
  const ActiveIcon = activeMeta.icon;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Üretim modu"
          className={cn(
            "group flex h-[50px] w-full min-w-0 flex-col justify-center gap-0.5 rounded-xl border bg-card/90 px-2.5 text-left shadow-[0_1px_2px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.05)] transition-[border-color,background-color,box-shadow] duration-150 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40",
            open
              ? "border-white/[0.28] bg-accent/70 ring-2 ring-white/[0.08]"
              : "border-white/[0.11] hover:border-white/[0.22] hover:bg-card",
          )}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9.5px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
              Üretim Modu
            </span>
            <span className="font-mono text-[9.5px] text-muted-foreground/70 uppercase">
              {value}
            </span>
          </div>
          <div className="flex min-w-0 items-center justify-between gap-1.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <ActiveIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate text-xs font-semibold text-foreground">
                {activeMeta.label}
              </span>
            </span>
            <ChevronDown
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:text-foreground",
                open && "rotate-180 text-foreground",
              )}
              aria-hidden="true"
            />
          </div>
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className="w-[min(324px,calc(100vw-24px))] gap-0 overflow-hidden p-0"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-sidebar/80 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <Wand2 className="size-3.5 text-primary" aria-hidden="true" />
            <span className="text-xs font-semibold text-foreground">Üretim Modu</span>
          </div>
          <span className="truncate rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            {model?.display_name ? `${model.display_name} · ` : ""}
            {modes.length} mod
          </span>
        </div>

        <div className="flex max-h-[min(380px,60vh)] flex-col gap-1 overflow-y-auto p-1.5">
          {modes.map((m) => {
            const active = m === value;
            const meta = VIDEO_MODE_META[m] ?? {
              label: m,
              summary: "Üretim modu.",
              icon: Film,
            };
            const Icon = meta.icon;
            const reqKeys = model?.mode_inputs?.[m]?.required ?? [];
            const reqChip =
              reqKeys.length > 0
                ? reqKeys.map((k) => INPUT_SHORT_LABEL[k] ?? k).join(" + ")
                : "Sadece Prompt";

            return (
              <button
                key={m}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setOpen(false);
                  if (m !== value) onChange(m);
                }}
                className={cn(
                  "group flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition-all duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  active
                    ? "border-white/[0.22] bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
                    : "border-transparent hover:border-white/[0.1] hover:bg-white/[0.04]",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors",
                    active
                      ? "border-white/[0.18] bg-primary/14 text-primary"
                      : "border-white/[0.08] bg-black/35 text-muted-foreground group-hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" aria-hidden="true" />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-foreground">{meta.label}</span>
                    <span className="rounded-md border border-white/[0.08] bg-white/[0.05] px-1.5 py-px text-[10px] font-medium text-muted-foreground">
                      {reqChip}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                    {meta.summary}
                  </p>
                </div>

                <span
                  className={cn(
                    "mt-1 flex size-5 shrink-0 items-center justify-center rounded-full transition-all",
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "border border-white/[0.1] bg-transparent opacity-0 group-hover:opacity-40",
                  )}
                >
                  {active && <Check className="size-3 stroke-[2.75]" aria-hidden="true" />}
                </span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/* ============================================================================
   4. PhotoModelPicker — Zengin kartlı fotoğraf motoru açılır listesi
   ============================================================================ */

const PHOTO_MODEL_META: Record<
  string,
  {
    icon: ComponentType<{ className?: string }>;
    summary: string;
    tags: { label: string; tone?: "open" | "audio" | "neutral" }[];
  }
> = {
  flux3_klein: {
    icon: Zap,
    summary: "Doğal stüdyo ışığı, hızlı ürün sahneleme ve 10 referansa kadar destek.",
    tags: [
      { label: "Hızlı Stüdyo", tone: "audio" },
      { label: "10 Ref", tone: "neutral" },
    ],
  },
  flux2_dev: {
    icon: Camera,
    summary: "Kumaş, ahşap ve mikro malzeme dokusu yüksek fotogerçekçi çekimler.",
    tags: [
      { label: "Yüksek Doku", tone: "audio" },
      { label: "6 Ref", tone: "neutral" },
    ],
  },
  qwen_edit: {
    icon: Wand2,
    summary: "Mevcut fotoğrafı çoklu kamera açısı ve yeni ışıkla yeniden düzenler.",
    tags: [
      { label: "Apache-2.0", tone: "open" },
      { label: "Çoklu Açı & Işık", tone: "neutral" },
    ],
  },
  qwen_image21: {
    icon: Layers,
    summary: "Karakter sayfası, 360° çevre, arka plan temizleme ve çoklu referans.",
    tags: [
      { label: "10 Ref", tone: "audio" },
      { label: "Karakter & 360°", tone: "neutral" },
    ],
  },
};

type PhotoModelPickerProps = {
  photoModels: PhotoModel[];
  value: string;
  disabled?: boolean;
  busy?: boolean;
  onChange: (modelId: string) => Promise<void> | void;
};

export function PhotoModelPicker({
  photoModels,
  value,
  disabled = false,
  busy = false,
  onChange,
}: PhotoModelPickerProps) {
  const [open, setOpen] = useState(false);
  const current = photoModels.find((p) => p.id === value) ?? photoModels[0];
  const currentMeta = current ? PHOTO_MODEL_META[current.id] : undefined;
  const CurrentIcon = currentMeta?.icon ?? Camera;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Fotoğraf modeli"
          disabled={disabled || busy}
          className={cn(
            "group flex h-[50px] w-full min-w-0 flex-col justify-center gap-0.5 rounded-xl border bg-card/90 px-3 text-left shadow-[0_1px_2px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.05)] transition-[border-color,background-color,box-shadow] duration-150 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-55",
            open
              ? "border-white/[0.28] bg-accent/70 ring-2 ring-white/[0.08]"
              : "border-white/[0.11] hover:border-white/[0.22] hover:bg-card",
          )}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9.5px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
              Fotoğraf Motoru
            </span>
            {current?.constraints?.max_refs ? (
              <span className="font-mono text-[9.5px] text-muted-foreground/75 tabular-nums">
                maks. {current.constraints.max_refs} ref
              </span>
            ) : null}
          </div>
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <CurrentIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate text-xs font-semibold text-foreground">
                {current?.name || value}
              </span>
            </span>
            {busy ? (
              <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronDown
                className={cn(
                  "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:text-foreground",
                  open && "rotate-180 text-foreground",
                )}
                aria-hidden="true"
              />
            )}
          </div>
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className="w-[min(348px,calc(100vw-24px))] gap-0 overflow-hidden p-0"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-sidebar/80 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <Camera className="size-3.5 text-primary" aria-hidden="true" />
            <span className="text-xs font-semibold text-foreground">Fotoğraf Üretim Motoru</span>
          </div>
          <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
            {photoModels.length} motor
          </span>
        </div>

        <div className="flex max-h-[min(380px,60vh)] flex-col gap-1 overflow-y-auto p-1.5">
          {photoModels.map((pm) => {
            const active = pm.id === value;
            const meta = PHOTO_MODEL_META[pm.id] ?? {
              icon: Camera,
              summary: pm.license?.name || "Fotoğraf üretim motoru.",
              tags: [],
            };
            const Icon = meta.icon;
            return (
              <button
                key={pm.id}
                type="button"
                aria-pressed={active}
                onClick={async () => {
                  setOpen(false);
                  if (pm.id !== value) {
                    await onChange(pm.id);
                  }
                }}
                className={cn(
                  "group flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition-all duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  active
                    ? "border-white/[0.22] bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]"
                    : "border-transparent hover:border-white/[0.1] hover:bg-white/[0.04]",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors",
                    active
                      ? "border-white/[0.18] bg-primary/14 text-primary"
                      : "border-white/[0.08] bg-black/35 text-muted-foreground group-hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" aria-hidden="true" />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-foreground">{pm.name}</span>
                    {meta.tags.map((t) => (
                      <span
                        key={t.label}
                        className={cn(
                          "rounded-md border px-1.5 py-px text-[10px] font-medium leading-tight",
                          tagClass(t.tone),
                        )}
                      >
                        {t.label}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                    {meta.summary}
                  </p>
                  {pm.gb > 0 && (
                    <div className="mt-1.5 font-mono text-[10px] text-muted-foreground/75 tabular-nums">
                      ~{pm.gb.toFixed(0)} GB{pm.constraints?.max_refs ? ` · maks. ${pm.constraints.max_refs} ref` : ""}
                    </div>
                  )}
                </div>

                <span
                  className={cn(
                    "mt-1 flex size-5 shrink-0 items-center justify-center rounded-full transition-all",
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "border border-white/[0.1] bg-transparent opacity-0 group-hover:opacity-40",
                  )}
                >
                  {active && <Check className="size-3 stroke-[2.75]" aria-hidden="true" />}
                </span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
