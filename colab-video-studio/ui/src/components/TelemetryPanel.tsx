import { Cpu, HardDrive, MemoryStick, RefreshCw, Thermometer, Zap } from "lucide-react";
import { GpuInfo, Telemetry } from "@/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type TelemetryPanelProps = {
  telemetry: Telemetry | null;
  gpuInfo?: GpuInfo | string | null;
  sessionName?: string | null;
  connected?: boolean;
  probing?: boolean;
  onProbe?: () => void;
  compact?: boolean;
  className?: string;
};

function pctOf(used: number | null | undefined, total: number | null | undefined): number | null {
  if (used == null || total == null || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((used / total) * 100)));
}

function tempTone(temp: number): string {
  if (temp >= 84) return "text-status-error";
  if (temp >= 74) return "text-status-working";
  return "text-foreground";
}

function barTone(pct: number | null): string {
  if (pct == null) return "bg-muted-foreground/30";
  if (pct >= 92) return "bg-status-error";
  if (pct >= 78) return "bg-status-working";
  return "bg-foreground/85";
}

function cleanSessionTag(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const bracket = /^\[([^\]]+)\]/.exec(raw.trim());
  if (bracket) return bracket[1];
  return raw.trim().split(/\s+/)[0] || null;
}

export function TelemetryInlineStrip({
  telemetry,
  gpuInfo,
  className,
}: {
  telemetry: Telemetry | null;
  gpuInfo?: GpuInfo | string | null;
  className?: string;
}) {
  if (!telemetry && !gpuInfo) return null;
  const gpu = telemetry?.gpu ?? null;
  const fallbackName =
    typeof gpuInfo === "string"
      ? gpuInfo
      : gpuInfo && typeof gpuInfo === "object"
        ? gpuInfo.name
        : null;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10px] tabular-nums text-muted-foreground",
        className,
      )}
    >
      {gpu ? (
        <>
          <span className="inline-flex items-center gap-1 text-foreground">
            <Cpu className="size-3 text-status-working" aria-hidden="true" />
            <span className="max-w-[170px] truncate">{gpu.name}</span>
            <span className="text-muted-foreground">%{Math.round(gpu.util)}</span>
          </span>
          <span>
            VRAM <strong className="font-medium text-foreground">{gpu.vram_used.toFixed(1)}</strong>/{Math.round(gpu.vram_total)}G
          </span>
          <span className={cn("inline-flex items-center gap-0.5 font-medium", tempTone(gpu.temp))}>
            <Thermometer className="size-3" aria-hidden="true" />
            <span>{Math.round(gpu.temp)}°C</span>
          </span>
          {typeof gpu.power_w === "number" && (
            <span className="inline-flex items-center gap-0.5">
              <Zap className="size-2.5" aria-hidden="true" />
              <span>{Math.round(gpu.power_w)}W</span>
            </span>
          )}
        </>
      ) : fallbackName ? (
        <span className="inline-flex items-center gap-1 text-foreground">
          <Cpu className="size-3 text-status-working" aria-hidden="true" />
          <span>{fallbackName}</span>
        </span>
      ) : null}

      {telemetry?.cpu != null && (
        <span>
          CPU <strong className="font-medium text-foreground">%{Math.round(telemetry.cpu)}</strong>
          {telemetry.cpu_cores ? ` (${telemetry.cpu_cores}c)` : ""}
        </span>
      )}
      {telemetry?.ram_used != null && telemetry?.ram_total != null && (
        <span>
          RAM <strong className="font-medium text-foreground">{telemetry.ram_used.toFixed(1)}</strong>/{Math.round(telemetry.ram_total)}G
        </span>
      )}
      {telemetry?.disk_used != null && telemetry?.disk_total != null && (
        <span className="hidden lg:inline">
          Disk <strong className="font-medium text-foreground">{telemetry.disk_used.toFixed(0)}</strong>/{Math.round(telemetry.disk_total)}G
        </span>
      )}
    </div>
  );
}

export function TelemetryPanel({
  telemetry,
  gpuInfo,
  sessionName,
  connected = false,
  probing = false,
  onProbe,
  compact = false,
  className,
}: TelemetryPanelProps) {
  const gpu = telemetry?.gpu ?? null;
  const vramPct = pctOf(gpu?.vram_used, gpu?.vram_total);
  const ramPct = pctOf(telemetry?.ram_used, telemetry?.ram_total);
  const diskPct = pctOf(telemetry?.disk_used, telemetry?.disk_total);
  const cpuPct = telemetry?.cpu != null ? Math.max(0, Math.min(100, Math.round(telemetry.cpu))) : null;
  const gpuUtilPct = gpu ? Math.max(0, Math.min(100, Math.round(gpu.util))) : null;
  const powerPct =
    gpu && typeof gpu.power_w === "number" && typeof gpu.power_limit_w === "number" && gpu.power_limit_w > 0
      ? pctOf(gpu.power_w, gpu.power_limit_w)
      : null;

  const fallbackGpuName =
    typeof gpuInfo === "string"
      ? gpuInfo
      : gpuInfo && typeof gpuInfo === "object"
        ? gpuInfo.name
        : null;

  const shortSession = cleanSessionTag(sessionName);

  if (!telemetry && !connected) {
    return null;
  }

  if (!telemetry) {
    return (
      <div
        className={cn(
          "flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-card/70 px-3.5 py-2.5 text-xs text-muted-foreground",
          className,
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-status-working" aria-hidden="true" />
          <span className="truncate">
            {fallbackGpuName
              ? `${fallbackGpuName} bağlı — donanım ölçümü bekleniyor…`
              : shortSession
                ? `${shortSession} bağlı — GPU/CPU/RAM ölçümü bekleniyor…`
                : "Donanım ölçümü bekleniyor…"}
          </span>
        </div>
        {onProbe && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={probing}
            onClick={onProbe}
            className="h-6 shrink-0 gap-1.5 px-2 text-[11px]"
          >
            <RefreshCw className={cn("size-3", probing && "animate-spin")} aria-hidden="true" />
            <span>Ölç</span>
          </Button>
        )}
      </div>
    );
  }

  const tempLabel = gpu
    ? gpu.temp >= 84
      ? "Yüksek"
      : gpu.temp >= 74
        ? "Ilık"
        : "Normal"
    : "—";

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-border/80 bg-card/75",
        className,
      )}
    >
      {/* Üst Donanım Başlığı */}
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="size-2 shrink-0 rounded-full bg-status-ready" aria-hidden="true" />
          <span className="truncate text-xs font-medium tracking-[-0.01em] text-foreground">
            {gpu?.name || fallbackGpuName || shortSession || "Colab VM Donanımı"}
          </span>
          {!compact && shortSession && gpu?.name && (
            <span className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline">
              · {shortSession}
            </span>
          )}
        </div>
        {onProbe && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={probing}
            onClick={onProbe}
            className="h-6 shrink-0 gap-1.5 px-2 text-[11px] text-muted-foreground hover:text-foreground"
            title="Canlı donanım ölçümünü yenile (0 ek CU)"
          >
            <RefreshCw className={cn("size-3", probing && "animate-spin")} aria-hidden="true" />
            <span>Yenile</span>
          </Button>
        )}
      </div>

      {/* İnce Çizgili 2x3 (Dar) veya 3x2 / 6x1 (Geniş) Donanım Ölçüm Izgarası — İç İçe Kutu Yok */}
      <div
        className={cn(
          "grid gap-px bg-border/50",
          compact ? "grid-cols-2" : "grid-cols-2 md:grid-cols-3 xl:grid-cols-6",
        )}
      >
        {/* 1. GPU Kullanımı */}
        <div className="flex flex-col gap-2 bg-card px-3.5 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Cpu className="size-3 shrink-0 opacity-75" aria-hidden="true" />
              <span>GPU</span>
            </span>
            <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
              {gpuUtilPct != null ? `%${gpuUtilPct}` : "—"}
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full transition-all duration-300", barTone(gpuUtilPct))}
              style={{ width: `${gpuUtilPct ?? 0}%` }}
            />
          </div>
        </div>

        {/* 2. VRAM */}
        <div className="flex flex-col gap-2 bg-card px-3.5 py-2.5">
          <div className="flex items-baseline justify-between gap-1.5">
            <span className="shrink-0 text-[11px] text-muted-foreground">VRAM</span>
            <span className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums text-foreground">
              {gpu ? (
                <>
                  {gpu.vram_used.toFixed(1)}
                  <span className="font-normal text-muted-foreground">/{Math.round(gpu.vram_total)}G</span>
                </>
              ) : (
                "—"
              )}
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full transition-all duration-300", barTone(vramPct))}
              style={{ width: `${vramPct ?? 0}%` }}
            />
          </div>
        </div>

        {/* 3. GPU Isı & Güç */}
        <div className="flex flex-col gap-1.5 bg-card px-3.5 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Thermometer className="size-3 shrink-0 opacity-75" aria-hidden="true" />
              <span>Isı</span>
            </span>
            <span className={cn("font-mono text-sm font-semibold tabular-nums", gpu ? tempTone(gpu.temp) : "text-muted-foreground")}>
              {gpu ? `${Math.round(gpu.temp)}°C` : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-muted-foreground">
            <span className="inline-flex items-center gap-1 truncate">
              <Zap className="size-2.5 shrink-0 opacity-70" aria-hidden="true" />
              {gpu && typeof gpu.power_w === "number"
                ? `${Math.round(gpu.power_w)}${gpu.power_limit_w ? `/${Math.round(gpu.power_limit_w)}` : ""} W`
                : tempLabel}
            </span>
            {powerPct != null && <span>%{powerPct}</span>}
          </div>
        </div>

        {/* 4. CPU */}
        <div className="flex flex-col gap-2 bg-card px-3.5 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">
              CPU{telemetry.cpu_cores ? ` · ${telemetry.cpu_cores}c` : ""}
            </span>
            <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
              {cpuPct != null ? `%${cpuPct}` : "—"}
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full transition-all duration-300", barTone(cpuPct))}
              style={{ width: `${cpuPct ?? 0}%` }}
            />
          </div>
        </div>

        {/* 5. Sistem RAM */}
        <div className="flex flex-col gap-2 bg-card px-3.5 py-2.5">
          <div className="flex items-baseline justify-between gap-1.5">
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
              <MemoryStick className="size-3 shrink-0 opacity-75" aria-hidden="true" />
              <span>RAM</span>
            </span>
            <span className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums text-foreground">
              {telemetry.ram_used != null && telemetry.ram_total != null ? (
                <>
                  {telemetry.ram_used.toFixed(1)}
                  <span className="font-normal text-muted-foreground">/{Math.round(telemetry.ram_total)}G</span>
                </>
              ) : (
                "—"
              )}
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full transition-all duration-300", barTone(ramPct))}
              style={{ width: `${ramPct ?? 0}%` }}
            />
          </div>
        </div>

        {/* 6. Disk */}
        <div className="flex flex-col gap-2 bg-card px-3.5 py-2.5">
          <div className="flex items-baseline justify-between gap-1.5">
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
              <HardDrive className="size-3 shrink-0 opacity-75" aria-hidden="true" />
              <span>Disk</span>
            </span>
            <span className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums text-foreground">
              {telemetry.disk_used != null && telemetry.disk_total != null ? (
                <>
                  {telemetry.disk_used.toFixed(0)}
                  <span className="font-normal text-muted-foreground">/{Math.round(telemetry.disk_total)}G</span>
                </>
              ) : (
                "—"
              )}
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full transition-all duration-300", barTone(diskPct))}
              style={{ width: `${diskPct ?? 0}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
