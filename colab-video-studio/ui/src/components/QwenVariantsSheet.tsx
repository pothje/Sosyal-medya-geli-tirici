import { useEffect, useState } from "react";
import { Check, Loader2, RotateCw, Sparkles, Sun } from "lucide-react";
import { api, ProjectDetail, QwenEditMeta } from "@/api";
import { HalfSheetTab, StudioHalfSheet } from "@/components/StudioHalfSheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useStudio } from "@/context/StudioContext";
import { cn } from "@/lib/utils";

let cachedQwenMeta: QwenEditMeta | null = null;

const RELIGHT_THUMB_GUESS: Record<string, string> = {
  morning_window: "/director/window_diffused.webp",
  window_diffused: "/director/window_diffused.webp",
  golden_hour: "/director/golden_hour.webp",
  dark_luxury: "/director/chiaroscuro.webp",
  chiaroscuro: "/director/chiaroscuro.webp",
  studio_softbox: "/director/studio_softbox.webp",
  warm_lamp: "/director/warm_lamp.webp",
  overcast_natural: "/director/overcast_matte.webp",
  overcast_matte: "/director/overcast_matte.webp",
  neon_editorial: "/director/neon_editorial.webp",
};

const ANGLE_ICON_HINT: Record<string, string> = {
  left_45: "↖ Sol 45°",
  right_45: "↗ Sağ 45°",
  side_left: "← Sol 90° Profil",
  side_right: "→ Sağ 90° Profil",
  top_down: "↓ 90° Kuş Bakışı",
  low_hero: "↑ Alçak Kahraman",
  closeup_macro: "⊕ Makro Detay",
  back_view: "↺ 180° Arka",
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialMode: "multi_angle" | "relight";
  detail: ProjectDetail;
  sourceTarget: string;
  sourceThumbUrl: string | null;
  sourceTitle: string;
  onUpdated: (detail: ProjectDetail) => void;
};

export function QwenVariantsSheet({
  open,
  onOpenChange,
  initialMode,
  detail,
  sourceTarget,
  sourceThumbUrl,
  sourceTitle,
  onUpdated,
}: Props) {
  const { notify } = useStudio();
  const [meta, setMeta] = useState<QwenEditMeta | null>(cachedQwenMeta);
  const [mode, setMode] = useState<"multi_angle" | "relight">(initialMode);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [customNote, setCustomNote] = useState("");
  const [switchToQwen, setSwitchToQwen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode, open]);

  useEffect(() => {
    if (!open) return;
    if (cachedQwenMeta) {
      const list = initialMode === "multi_angle" ? cachedQwenMeta.angles : cachedQwenMeta.relights;
      setSelectedIds(list.slice(0, 3).map((x) => x.id));
      return;
    }
    api
      .qwenEditMeta()
      .then((res) => {
        cachedQwenMeta = res;
        setMeta(res);
        const list = initialMode === "multi_angle" ? res.angles : res.relights;
        setSelectedIds(list.slice(0, 3).map((x) => x.id));
      })
      .catch(() => undefined);
  }, [open, initialMode]);

  useEffect(() => {
    if (!meta) return;
    const list = mode === "multi_angle" ? meta.angles : meta.relights;
    setSelectedIds(list.slice(0, 3).map((x) => x.id));
  }, [mode, meta]);

  const toggleId = (id: string) => {
    setSelectedIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const handleApply = async () => {
    if (selectedIds.length === 0) {
      notify("En az bir varyant seçin.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await api.qwenVariants(detail.name, {
        source_image: sourceTarget,
        mode,
        presets: selectedIds,
        custom_note: customNote.trim() || undefined,
        switch_to_qwen: switchToQwen,
      });
      onUpdated(res.detail);
      notify(
        `${res.result.created_photos.length} adet ${mode === "multi_angle" ? "yeni kamera açısı" : "ışık varyantı"} karesi eklendi (0 CU).`,
        "success",
      );
      onOpenChange(false);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Varyantlar oluşturulamadı.", "error");
    } finally {
      setBusy(false);
    }
  };

  const presets = mode === "multi_angle" ? meta?.angles ?? [] : meta?.relights ?? [];

  const tabs: HalfSheetTab[] = [
    {
      id: "multi_angle",
      label: "Çoklu Kamera Açısı",
      badge: meta?.angles.length,
      icon: <RotateCw className="size-3" />,
    },
    {
      id: "relight",
      label: "Yeniden Işıklandır",
      badge: meta?.relights.length,
      icon: <Sun className="size-3" />,
    },
  ];

  return (
    <StudioHalfSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Çoklu Açı & Yeniden Işıklandırma"
      subtitle={`Kaynak kare: ${sourceTitle}`}
      icon={<Sparkles className="size-4 text-primary" />}
      tabs={tabs}
      activeTab={mode}
      onTabChange={(id) => setMode(id as "multi_angle" | "relight")}
      footer={
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] text-muted-foreground">
            {selectedIds.length} varyant seçili · 0 CU sahne kaydı
          </span>
          <div className="flex items-center gap-1.5">
            <Button type="button" variant="ghost" size="xs" onClick={() => onOpenChange(false)}>
              Vazgeç
            </Button>
            <Button
              type="button"
              size="xs"
              disabled={busy || selectedIds.length === 0}
              onClick={handleApply}
              className="gap-1.5"
            >
              {busy ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
              <span>{selectedIds.length} Kare Oluştur</span>
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3.5">
        {sourceThumbUrl && (
          <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-2">
            <img
              src={sourceThumbUrl}
              alt={sourceTitle}
              className="h-11 w-16 shrink-0 rounded-lg border border-border object-cover"
            />
            <div className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
              {sourceTitle}
            </div>
          </div>
        )}

        {/* Varyant Kartları */}
        <div className="grid grid-cols-2 gap-2.5">
          {presets.map((p, idx) => {
            const active = selectedIds.includes(p.id);
            const fallbackRelightThumbs = [
              "/director/window_diffused.webp",
              "/director/golden_hour.webp",
              "/director/studio_softbox.webp",
              "/director/chiaroscuro.webp",
              "/director/warm_lamp.webp",
              "/director/neon_editorial.webp",
            ];
            const previewImg =
              mode === "relight"
                ? RELIGHT_THUMB_GUESS[p.id] || fallbackRelightThumbs[idx % fallbackRelightThumbs.length]
                : sourceThumbUrl || "/director/50mm_natural.webp";

            return (
              <button
                key={p.id}
                type="button"
                onClick={() => toggleId(p.id)}
                className={cn(
                  "studio-card-interactive group relative flex flex-col overflow-hidden rounded-xl border bg-card text-left",
                  active
                    ? "border-primary ring-2 ring-primary/35"
                    : "border-border hover:border-input",
                )}
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                  <img
                    src={previewImg}
                    alt={p.label}
                    loading="lazy"
                    className={cn(
                      "size-full object-cover transition-transform duration-500 group-hover:scale-105",
                      mode === "multi_angle" && "opacity-80",
                    )}
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                  <span className="absolute bottom-1.5 left-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] text-white">
                    {mode === "multi_angle"
                      ? ANGLE_ICON_HINT[p.id] ?? `Açı #${idx + 1}`
                      : "Işık Atmosferi"}
                  </span>
                  <span
                    className={cn(
                      "absolute top-2 right-2 flex size-5 items-center justify-center rounded-full border transition-all",
                      active
                        ? "border-primary bg-primary text-primary-foreground shadow-md"
                        : "border-white/30 bg-black/50 text-transparent",
                    )}
                  >
                    <Check className="size-3 stroke-[2.5]" />
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 p-2.5">
                  <span className="text-xs font-semibold text-foreground">{p.label}</span>
                  <span className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                    {p.short}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Ek Not ve Model Seçeneği */}
        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3">
          <Input
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            placeholder="Opsiyonel ek not (örn: ahşap masa dokusunu koru, arka planda bitki olsun)…"
            className="h-8 bg-background text-xs"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              Proje modelini Qwen-Image-Edit motoruna geçir
            </span>
            <Switch checked={switchToQwen} onCheckedChange={setSwitchToQwen} />
          </div>
        </div>
      </div>
    </StudioHalfSheet>
  );
}
