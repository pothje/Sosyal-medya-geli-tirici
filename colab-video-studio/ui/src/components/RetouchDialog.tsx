import React, { useEffect, useRef, useState } from "react";
import { Eraser, Loader2, Paintbrush, RotateCcw, Sparkles, Trash2, Undo2, Wand2 } from "lucide-react";
import { api, PhotoView, ProjectDetail } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "@/context/StudioContext";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  projectName: string;
  photo: PhotoView;
  onUpdated: (detail: ProjectDetail) => void;
};

function clampGrow(raw: number | undefined): number {
  if (raw == null || Number.isNaN(raw)) return 0.018;
  // Eski hatalı piksel değerleri (>0.15) varsa güvenli orana çek
  if (raw > 0.15) return Math.min(0.15, Number((raw / 512).toFixed(3)));
  return Math.max(0, Math.min(0.15, raw));
}

export function RetouchDialog({ open, onOpenChange, projectName, photo, onUpdated }: Props) {
  const { notify } = useStudio();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const undoStackRef = useRef<ImageData[]>([]);

  const [tool, setTool] = useState<"brush" | "eraser">("brush");
  const [brush, setBrush] = useState(36);
  const [grow, setGrow] = useState(() => clampGrow(photo.retouch?.grow));
  const [denoise, setDenoise] = useState(photo.retouch?.denoise ?? 0.95);
  const [instruction, setInstruction] = useState(photo.retouch?.instruction ?? "");
  const [hasStroke, setHasStroke] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [smartBusy, setSmartBusy] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const imageUrl = photo.retouch?.base_url || photo.url || photo.final_url || "";

  const checkHasNonEmptyPixels = () => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.width || !canvas.height) return false;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < data.length; i += 16) {
      if (data[i] > 16) return true;
    }
    return false;
  };

  const pushUndoSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.width || !canvas.height) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const snap = ctx.getImageData(0, 0, canvas.width, canvas.height);
    undoStackRef.current = [...undoStackRef.current.slice(-14), snap];
    setCanUndo(true);
  };

  const paintMaskImageOntoCanvas = (srcUrl: string) => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.width || !canvas.height) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const mImg = new Image();
    mImg.crossOrigin = "anonymous";
    mImg.onload = () => {
      const tmp = document.createElement("canvas");
      tmp.width = canvas.width;
      tmp.height = canvas.height;
      const tctx = tmp.getContext("2d");
      if (!tctx) return;
      tctx.drawImage(mImg, 0, 0, canvas.width, canvas.height);
      const idata = tctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = idata.data;
      let anyWhite = false;
      for (let i = 0; i < d.length; i += 4) {
        const lum = d[i];
        if (lum >= 64) {
          d[i] = 255;
          d[i + 1] = 255;
          d[i + 2] = 255;
          d[i + 3] = 230;
          anyWhite = true;
        } else {
          d[i + 3] = 0;
        }
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.putImageData(idata, 0, 0);
      setHasStroke(anyWhite);
    };
    mImg.src = srcUrl;
  };

  useEffect(() => {
    if (!open) return;
    setInstruction(photo.retouch?.instruction ?? "");
    setGrow(clampGrow(photo.retouch?.grow));
    setDenoise(photo.retouch?.denoise ?? 0.95);
    setTool("brush");
    setFeedback(null);
    undoStackRef.current = [];
    setCanUndo(false);
    setHasStroke(false);
  }, [open, photo.id, photo.retouch]);

  const syncCanvasSize = () => {
    const img = imgRef.current;
    const canvas = canvasRef.current;
    if (!img || !canvas || !img.naturalWidth) return;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    if (photo.retouch?.queued && photo.retouch.mask_url) {
      paintMaskImageOntoCanvas(photo.retouch.mask_url);
    }
  };

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      radius: (brush * scaleX) / 2,
    };
  };

  const strokeSegment = (
    from: { x: number; y: number } | null,
    to: { x: number; y: number; radius: number },
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.globalCompositeOperation = tool === "eraser" ? "destination-out" : "source-over";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
    ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = to.radius * 2;
    if (from) {
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(to.x, to.y, to.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    if (tool === "brush") setHasStroke(true);
  };

  const handleUndo = () => {
    const canvas = canvasRef.current;
    const prev = undoStackRef.current.pop();
    if (!canvas || !prev) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.putImageData(prev, 0, 0);
    setCanUndo(undoStackRef.current.length > 0);
    setHasStroke(checkHasNonEmptyPixels());
  };

  const clearMask = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pushUndoSnapshot();
    const ctx = canvas.getContext("2d");
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const handleSmartMask = async () => {
    if (!photo.target) return;
    setSmartBusy(true);
    try {
      const res = await api.smartMask(projectName, {
        source_ref: photo.retouch?.base || photo.target,
        mode: "subject",
        fill_holes: true,
      });
      pushUndoSnapshot();
      paintMaskImageOntoCanvas(res.mask.mask_data_url);
      notify(`Akıllı maske oluşturuldu (alan %${res.mask.coverage_pct.toFixed(1)}).`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Akıllı maske oluşturulamadı.", "error");
    } finally {
      setSmartBusy(false);
    }
  };

  const exportMaskB64 = (): string => {
    const canvas = canvasRef.current;
    if (!canvas) return "";
    const out = document.createElement("canvas");
    out.width = canvas.width;
    out.height = canvas.height;
    const ctx = out.getContext("2d");
    if (!ctx) return "";
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0);
    return out.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
  };

  const handleEnhance = async () => {
    if (!hasStroke || !instruction.trim()) {
      notify("Önce boyanacak alanı işaretleyip kısa bir yönerge yazın.", "info");
      return;
    }
    setEnhancing(true);
    try {
      const res = await api.enhanceRetouch(projectName, photo.id, {
        mask_png_b64: exportMaskB64(),
        instruction: instruction.trim(),
      });
      setInstruction(res.improved_instruction);
      if (typeof res.suggested_grow === "number") setGrow(clampGrow(res.suggested_grow));
      setFeedback([res.diagnosis, res.mask_feedback].filter(Boolean).join(" "));
    } catch (e) {
      notify(e instanceof Error ? e.message : "Rötuş komutu geliştirilemedi.", "error");
    } finally {
      setEnhancing(false);
    }
  };

  const handleSave = async () => {
    if (!hasStroke) {
      notify("Lütfen görsel üzerinde düzenlenecek bölgeyi boyayın.", "error");
      return;
    }
    if (!instruction.trim()) {
      notify("Rötuş yönergesi boş olamaz.", "error");
      return;
    }
    setSaving(true);
    try {
      const detail = await api.retouchPhoto(projectName, photo.id, {
        mask_png_b64: exportMaskB64(),
        instruction: instruction.trim(),
        grow: clampGrow(grow),
        denoise,
        keep_base: Boolean(photo.retouch?.queued),
      });
      onUpdated(detail);
      notify("Rötuş maskesi kaydedildi. Üret butonuyla uygulayabilirsiniz.", "success");
      onOpenChange(false);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Rötuş kaydedilemedi.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleClearOrRevert = async (revert: boolean) => {
    setSaving(true);
    try {
      const detail = await api.clearRetouch(projectName, photo.id, revert);
      onUpdated(detail);
      notify(revert ? "Rötuş öncesi kare geri yüklendi." : "Kayıtlı rötuş iptal edildi.", "info");
      onOpenChange(false);
    } catch (e) {
      notify(e instanceof Error ? e.message : "İşlem başarısız.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Bölgesel Rötuş (Inpaint) — {photo.name || photo.id}</DialogTitle>
          <DialogDescription>
            Değiştirmek istediğiniz alanı fırça veya akıllı maske ile işaretleyip yönergeyi yazın.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 md:grid-cols-[1fr_296px]">
          <div className="flex flex-col gap-2">
            <div className="relative flex max-h-[60vh] items-center justify-center overflow-hidden rounded-lg border border-border bg-background">
              {imageUrl ? (
                <div className="relative inline-block max-h-[60vh]">
                  <img
                    ref={imgRef}
                    src={imageUrl}
                    alt={photo.name || photo.id}
                    onLoad={syncCanvasSize}
                    className="block max-h-[60vh] max-w-full select-none object-contain"
                    draggable={false}
                  />
                  <canvas
                    ref={canvasRef}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      pushUndoSnapshot();
                      drawingRef.current = true;
                      const pt = getPoint(e);
                      lastPtRef.current = pt;
                      strokeSegment(null, pt);
                    }}
                    onPointerMove={(e) => {
                      if (!drawingRef.current) return;
                      const pt = getPoint(e);
                      strokeSegment(lastPtRef.current, pt);
                      lastPtRef.current = pt;
                    }}
                    onPointerUp={() => {
                      drawingRef.current = false;
                      lastPtRef.current = null;
                      if (tool === "eraser") setHasStroke(checkHasNonEmptyPixels());
                    }}
                    onPointerCancel={() => {
                      drawingRef.current = false;
                      lastPtRef.current = null;
                    }}
                    className="absolute inset-0 size-full cursor-crosshair touch-none opacity-65"
                  />
                </div>
              ) : (
                <p className="p-8 text-xs text-muted-foreground">Önce görsel üretilmeli.</p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant={tool === "brush" ? "secondary" : "ghost"}
                  onClick={() => setTool("brush")}
                >
                  <Paintbrush className="size-3.5" aria-hidden="true" />
                  <span>Fırça</span>
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={tool === "eraser" ? "secondary" : "ghost"}
                  onClick={() => setTool("eraser")}
                >
                  <Eraser className="size-3.5" aria-hidden="true" />
                  <span>Silgi</span>
                </Button>
              </div>

              <div className="flex min-w-36 flex-1 items-center gap-2.5">
                <Label htmlFor="retouch-brush" className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                  {brush}px
                </Label>
                <Slider
                  id="retouch-brush"
                  min={8}
                  max={140}
                  step={2}
                  value={[brush]}
                  onValueChange={(v) => setBrush(v[0] ?? 36)}
                  className="max-w-36"
                />
              </div>

              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={smartBusy}
                  onClick={handleSmartMask}
                  title="Ana nesneyi tek tıkla maskele (0 CU)"
                >
                  {smartBusy ? (
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wand2 className="size-3" aria-hidden="true" />
                  )}
                  <span>Akıllı Maske</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={!canUndo}
                  onClick={handleUndo}
                  aria-label="Geri al"
                  title="Geri al"
                >
                  <Undo2 className="size-3.5" aria-hidden="true" />
                </Button>
                <Button type="button" variant="ghost" size="xs" onClick={clearMask}>
                  Temizle
                </Button>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="retouch-instruction">Rötuş Yönergesi</Label>
              <Textarea
                id="retouch-instruction"
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder="Örn: Boyalı bölgedeki ekstra parmağı doğal el yapısına düzelt."
                className="min-h-28 text-sm"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={enhancing}
                onClick={handleEnhance}
              >
                {enhancing ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="size-3.5" aria-hidden="true" />
                )}
                <span>Maskeyi Analiz Et ve İyileştir</span>
              </Button>
              {feedback && (
                <p className="rounded-md border border-border bg-muted/40 p-2 text-xs text-muted-foreground">
                  {feedback}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-xs">
                <Label htmlFor="retouch-grow">Kenar Genişletme (Grow)</Label>
                <span className="font-mono tabular-nums text-muted-foreground">
                  %{(grow * 100).toFixed(1)}
                </span>
              </div>
              <Slider
                id="retouch-grow"
                min={0}
                max={0.15}
                step={0.005}
                value={[grow]}
                onValueChange={(v) => setGrow(clampGrow(v[0]))}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-xs">
                <Label htmlFor="retouch-denoise">Değişim Gücü (Denoise)</Label>
                <span className="font-mono tabular-nums text-muted-foreground">
                  {denoise.toFixed(2)}
                </span>
              </div>
              <Slider
                id="retouch-denoise"
                min={0.2}
                max={1.0}
                step={0.05}
                value={[denoise]}
                onValueChange={(v) => setDenoise(v[0] ?? 0.95)}
              />
            </div>

            {photo.retouch && (
              <div className="flex flex-col gap-1.5 border-t border-border pt-3">
                {photo.retouch.queued && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => handleClearOrRevert(false)}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    <span>Sıradaki Rötuşu İptal Et</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={saving}
                  onClick={() => handleClearOrRevert(true)}
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>Rötuş Öncesine Geri Al (0 CU)</span>
                </Button>
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Vazgeç
          </Button>
          <Button type="button" disabled={saving || !hasStroke} onClick={handleSave}>
            {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
            <span>Rötuşu Kaydet</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
