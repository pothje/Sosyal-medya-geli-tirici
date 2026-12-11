import { useEffect, useMemo, useState } from "react";
import { Check, FolderOpen, Image as ImageIcon, Loader2, Shirt, Sparkles, ZoomIn } from "lucide-react";
import {
  api,
  Asset,
  FabricWrapOutput,
  FabricWrapTemplate,
  fmtBytes,
  ProjectDetail,
} from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStudio } from "@/context/StudioContext";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  detail: ProjectDetail;
  onRendered?: (nextDetail: ProjectDetail) => void;
};

type CandidateDesign = Asset & { bucket: string };

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|avif|bmp)$/i;

function stemOf(path: string): string {
  const file = path.split("/").pop() || path;
  return file.replace(/\.[^.]+$/, "");
}

function defaultTemplateIdsForDesign(
  designPath: string,
  templates: FabricWrapTemplate[],
): string[] {
  const availableIds = templates.filter((t) => t.available).map((t) => t.id);
  const availSet = new Set(availableIds);
  const lower = designPath.toLowerCase();
  if (lower.includes("woven") || lower.includes("jacquard")) {
    const picks = ["woven_flatlay", "sofa_plush"].filter((id) => availSet.has(id));
    if (picks.length > 0) return picks;
  }
  if (lower.includes("plush") || lower.includes("sherpa") || lower.includes("fleece")) {
    const picks = ["plush_model", "plush_bed", "sofa_plush"].filter((id) => availSet.has(id));
    if (picks.length > 0) return picks;
  }
  return availableIds;
}

export function FabricWrapDialog({ open, onOpenChange, detail, onRendered }: Props) {
  const { notify, openLightbox } = useStudio();

  const [templates, setTemplates] = useState<FabricWrapTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [selectedDesign, setSelectedDesign] = useState<string>("");
  const [material, setMaterial] = useState<"auto" | "plush" | "woven">("auto");
  const [selectedTemplates, setSelectedTemplates] = useState<string[]>([]);
  const [prefix, setPrefix] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [outputs, setOutputs] = useState<FabricWrapOutput[]>([]);

  const candidates = useMemo<CandidateDesign[]>(() => {
    const buckets: { label: string; items: Asset[] }[] = [
      { label: "Tasarım", items: detail.assets.designs ?? [] },
      { label: "Referans", items: detail.assets.references ?? [] },
      { label: "Kare", items: detail.assets.keyframes ?? [] },
    ];
    const seen = new Set<string>();
    const list: CandidateDesign[] = [];
    for (const b of buckets) {
      for (const item of b.items) {
        if (!IMAGE_EXT_RE.test(item.path) || seen.has(item.path)) continue;
        seen.add(item.path);
        list.push({ ...item, bucket: b.label });
      }
    }
    return list;
  }, [detail.assets]);

  useEffect(() => {
    if (!open) return;
    setLoadingTemplates(true);
    api
      .fabricWrapTemplates()
      .then((res) => {
        const list = res.templates ?? [];
        setTemplates(list);
        const firstDesign = candidates.find((c) => c.path === selectedDesign)?.path ?? candidates[0]?.path ?? "";
        if (firstDesign) {
          setSelectedDesign(firstDesign);
          setPrefix((cur) => cur || stemOf(firstDesign));
          setSelectedTemplates((cur) =>
            cur.length > 0 ? cur.filter((id) => list.some((t) => t.id === id && t.available)) : defaultTemplateIdsForDesign(firstDesign, list),
          );
        } else {
          setSelectedTemplates(list.filter((t) => t.available).map((t) => t.id));
        }
      })
      .catch((e) => {
        notify(e instanceof Error ? e.message : "Printify şablonları yüklenemedi.", "error");
      })
      .finally(() => setLoadingTemplates(false));
  }, [open]);

  const handleSelectDesign = (path: string) => {
    setSelectedDesign(path);
    setPrefix(stemOf(path));
    if (templates.length > 0) {
      setSelectedTemplates(defaultTemplateIdsForDesign(path, templates));
    }
  };

  const toggleTemplate = (id: string, available: boolean) => {
    if (!available) return;
    setSelectedTemplates((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleRun = async () => {
    if (!selectedDesign || selectedTemplates.length === 0) return;
    setBusy(true);
    try {
      const res = await api.runFabricWrap(detail.name, {
        design: selectedDesign,
        templates: selectedTemplates,
        material,
        prefix: prefix.trim() || stemOf(selectedDesign),
      });
      setOutputs(res.outputs ?? []);
      onRendered?.(res.detail);
      notify(`${res.outputs.length} Printify mockup üretildi (0 CU).`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Tekstil giydirme başarısız.", "error");
    } finally {
      setBusy(false);
    }
  };

  const selectedAsset = candidates.find((c) => c.path === selectedDesign) ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-4xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border bg-sidebar px-6 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Shirt className="size-4 text-primary" />
            <span>0 CU Tekstil Giydirme (Printify)</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            2D battaniye tasarımını gerçek Printify Woven, Velveteen Plush ve koltuk üstü şablonlarına yerel Mac üzerinde (0 CU) giydirir.
          </DialogDescription>
        </DialogHeader>

        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 md:grid-cols-12">
          {/* Sol Panel: Tasarım Seçimi */}
          <div className="flex flex-col gap-3 md:col-span-5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-foreground">
                1. 2D Tasarım Seç ({candidates.length})
              </Label>
              {selectedAsset && (
                <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                  {selectedAsset.bucket}
                </span>
              )}
            </div>

            {candidates.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center text-xs text-muted-foreground">
                <ImageIcon className="mb-2 size-5 opacity-60" />
                Bu projede tasarım veya referans görseli bulunamadı. Önce `04_assets/designs` veya `references` klasörüne görsel ekleyin.
              </div>
            ) : (
              <>
                {selectedAsset && (
                  <div className="overflow-hidden rounded-xl border border-border bg-black/40">
                    <img
                      src={selectedAsset.url}
                      alt={selectedAsset.name}
                      className="max-h-48 w-full object-contain"
                    />
                    <div className="border-t border-border/60 bg-card/80 px-2.5 py-1.5 font-mono text-[10px] text-muted-foreground truncate">
                      {selectedAsset.path}
                    </div>
                  </div>
                )}

                <div className="grid max-h-52 grid-cols-3 gap-2 overflow-y-auto rounded-xl border border-border bg-card/50 p-2">
                  {candidates.map((c) => {
                    const active = c.path === selectedDesign;
                    return (
                      <button
                        key={c.path}
                        type="button"
                        onClick={() => handleSelectDesign(c.path)}
                        title={c.path}
                        className={cn(
                          "group relative flex flex-col overflow-hidden rounded-lg border text-left transition-all",
                          active
                            ? "border-primary ring-1 ring-primary/40"
                            : "border-border/70 hover:border-primary/50",
                        )}
                      >
                        <div className="relative aspect-square w-full bg-black/30">
                          <img
                            src={c.url}
                            alt={c.name}
                            className="size-full object-cover"
                          />
                          {active && (
                            <span className="absolute right-1 top-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                              <Check className="size-2.5" />
                            </span>
                          )}
                        </div>
                        <span className="truncate px-1.5 py-1 text-[10px] font-medium text-foreground">
                          {c.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium text-foreground">2. Kumaş Profili</Label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "auto", label: "Şablon Varsayılanı" },
                    { id: "plush", label: "Peluş · Sherpa" },
                    { id: "woven", label: "Jakarlı Dokuma" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMaterial(opt.id)}
                    className={cn(
                      "rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors",
                      material === opt.id
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fabric-prefix" className="text-xs font-medium text-foreground">
                3. Çıktı Dosya Ön Eki
              </Label>
              <Input
                id="fabric-prefix"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                placeholder="f01-bookshelf-woven"
                className="h-8 bg-card font-mono text-xs"
              />
              <span className="font-mono text-[10px] text-muted-foreground">
                Kayıt yeri: 05_outputs/gorseller/{prefix.trim() || "mockup"}_&lt;şablon&gt;.jpg
              </span>
            </div>
          </div>

          {/* Sağ Panel: Şablonlar & Üretilen Sonuçlar */}
          <div className="flex flex-col gap-4 md:col-span-7">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-medium text-foreground">
                  4. Printify Şablonları ({selectedTemplates.length} seçili)
                </Label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedTemplates(templates.filter((t) => t.available).map((t) => t.id))
                    }
                    className="text-[11px] text-primary hover:underline"
                  >
                    Tümünü Seç
                  </button>
                  <span className="text-muted-foreground">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedTemplates([])}
                    className="text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    Temizle
                  </button>
                </div>
              </div>

              {loadingTemplates ? (
                <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Şablon kataloğu kontrol ediliyor…</span>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {templates.map((t) => {
                    const checked = selectedTemplates.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        disabled={!t.available}
                        onClick={() => toggleTemplate(t.id, t.available)}
                        className={cn(
                          "flex items-start gap-3 rounded-xl border p-3 text-left transition-colors",
                          !t.available && "cursor-not-allowed opacity-55",
                          checked
                            ? "border-primary bg-primary/10"
                            : "border-border bg-card hover:border-primary/40",
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border",
                            checked
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background",
                          )}
                        >
                          {checked && <Check className="size-3" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-foreground">{t.label}</span>
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {t.product_type}
                            </span>
                            {!t.available && (
                              <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                                Ana görsel eksik
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                            {t.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {outputs.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Sparkles className="size-3.5 text-status-ready" />
                    Üretilen Mockup Çıktıları ({outputs.length})
                  </span>
                  <span className="font-mono text-[10px] text-status-ready">0 CU</span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {outputs.map((out) => (
                    <div
                      key={out.id}
                      className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          openLightbox(
                            outputs.map((item) => ({
                              url: item.url,
                              kind: "image",
                              title: item.label,
                              subtitle: `${item.width}×${item.height} · ${item.material} · ${item.seconds}s`,
                              project: detail.name,
                            })),
                            outputs.findIndex((x) => x.id === out.id),
                          )
                        }
                        className="group relative aspect-square w-full bg-black/30"
                      >
                        <img
                          src={out.url}
                          alt={out.label}
                          className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                        <span className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity group-hover:opacity-100">
                          <ZoomIn className="size-5 text-white" />
                        </span>
                      </button>
                      <div className="flex flex-col gap-1 p-2.5">
                        <div className="truncate text-[11px] font-semibold text-foreground">
                          {out.label}
                        </div>
                        <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                          <span>
                            {out.width}×{out.height} · {fmtBytes(out.bytes)}
                          </span>
                          <span>{out.seconds} sn</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="truncate font-mono text-[10px] text-muted-foreground">
                            {out.path}
                          </span>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            className="h-6 shrink-0 gap-1 px-1.5 text-[10px]"
                            onClick={() => api.fsReveal({ project: detail.name, rel: out.path })}
                          >
                            <FolderOpen className="size-3" />
                            <span>Klasör</span>
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="border-t border-border bg-sidebar px-6 py-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Kapat
          </Button>
          <Button
            type="button"
            disabled={busy || !selectedDesign || selectedTemplates.length === 0}
            onClick={handleRun}
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Shirt className="size-3.5" />}
            <span>Anında Giydir (0 CU)</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
