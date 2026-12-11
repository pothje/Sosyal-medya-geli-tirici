import { useEffect, useMemo, useRef, useState } from "react";
import {
  FlipHorizontal,
  Layers,
  Loader2,
  Lock,
  Move,
  RotateCcw,
  Scissors,
  Upload,
} from "lucide-react";
import { api, LibraryAsset, ProjectDetail, StagingBackdrop } from "@/api";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useStudio } from "@/context/StudioContext";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  detail: ProjectDetail;
  onApplied: (nextDetail: ProjectDetail, createdPhotoId: string) => void;
};

export function StagingCanvasDialog({ open, onOpenChange, detail, onApplied }: Props) {
  const { notify } = useStudio();
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const draggingRef = useRef(false);

  const [backdrops, setBackdrops] = useState<StagingBackdrop[]>([]);
  const [rooms, setRooms] = useState<LibraryAsset[]>([]);

  const [productRel, setProductRel] = useState<string>("");
  const [productUrl, setProductUrl] = useState<string>("");
  const [backdropId, setBackdropId] = useState<string>("warm_oak");
  const [backdropImageRel, setBackdropImageRel] = useState<string>("");
  const [backdropImageUrl, setBackdropImageUrl] = useState<string>("");

  const [posX, setPosX] = useState(0.5);
  const [posY, setPosY] = useState(0.58);
  const [scale, setScale] = useState(0.56);
  const [rotation, setRotation] = useState(0);
  const [flipX, setFlipX] = useState(false);

  const [shadowOpacity, setShadowOpacity] = useState(0.45);
  const [shadowDistance, setShadowDistance] = useState(16);
  const [shadowBlur, setShadowBlur] = useState(20);
  const [lockProduct, setLockProduct] = useState(true);
  const [photoName, setPhotoName] = useState("Masada Sahnelenmiş Ürün");
  const [scenePrompt, setScenePrompt] = useState(
    "resting naturally on a sunlit Scandinavian pale-oak table with soft morning window light and grounded contact shadows",
  );

  const [cutoutBusy, setCutoutBusy] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);

  const projectImages = useMemo(() => {
    const out = [
      ...(detail.assets.designs ?? []),
      ...(detail.assets.references ?? []),
      ...(detail.assets.keyframes ?? []),
    ];
    const seen = new Set<string>();
    return out.filter((x) => {
      if (seen.has(x.path)) return false;
      seen.add(x.path);
      return true;
    });
  }, [detail.assets]);

  useEffect(() => {
    if (!open) return;
    Promise.all([
      api.stagingMeta().catch(() => null),
      api.library({ category: "environments" }).catch(() => null),
    ]).then(([stRes, libRes]) => {
      if (stRes?.backdrops) setBackdrops(stRes.backdrops);
      if (libRes?.assets) setRooms(libRes.assets.filter((a) => a.ref_count > 0));
    });
    if (!productRel && projectImages[0]) {
      setProductRel(projectImages[0].path);
      setProductUrl(projectImages[0].url);
    }
  }, [open]);

  const activePreset = backdrops.find((b) => b.id === backdropId) ?? backdrops[0];

  const handleUploadProduct = async (file: File | undefined) => {
    if (!file) return;
    try {
      const up = await api.upload(detail.name, "references", file);
      setProductRel(up.path);
      setProductUrl(up.url);
      setPhotoName(`Sahne · ${file.name.replace(/\.[^.]+$/, "")}`);
      notify(`Ürün görseli yüklendi: ${up.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Ürün yüklenemedi.", "error");
    }
  };

  const handleAutoCutout = async () => {
    if (!productRel) return;
    setCutoutBusy(true);
    try {
      const res = await api.stagingCutout(detail.name, {
        source_ref: productRel,
        mode: "auto",
      });
      setProductRel(res.cutout.path);
      setProductUrl(res.cutout.url);
      notify(`Arka plan temizlendi (${res.cutout.method}, 0 CU).`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Arka plan temizlenemedi.", "error");
    } finally {
      setCutoutBusy(false);
    }
  };

  const handlePickLibraryRoom = async (room: LibraryAsset) => {
    const ref =
      room.references.find((r) => r.slot === "table_surface") ??
      room.references.find((r) => r.slot === "wide_establishing") ??
      room.references[0];
    if (!ref) return;
    try {
      const copied = await api.libraryUseInProject(room.id, ref.id, detail.name, "references");
      setBackdropImageRel(copied.path);
      setBackdropImageUrl(copied.url);
      setScenePrompt(
        `set naturally on the exact surface inside ${room.name} (${room.visual_characteristics?.identity_anchor || "sunlit Scandinavian room"})`,
      );
      notify(`Mekan arka planı seçildi: ${room.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Mekan seçilemedi.", "error");
    }
  };

  const updatePosFromPointer = (clientX: number, clientY: number) => {
    const box = canvasRef.current?.getBoundingClientRect();
    if (!box) return;
    const nx = Math.max(0.08, Math.min(0.92, (clientX - box.left) / Math.max(1, box.width)));
    const ny = Math.max(0.08, Math.min(0.92, (clientY - box.top) / Math.max(1, box.height)));
    setPosX(Number(nx.toFixed(3)));
    setPosY(Number(ny.toFixed(3)));
  };

  const handleApplyStage = async () => {
    if (!productRel) {
      notify("Lütfen önce sahnelenecek ürün/puzzle görselini seçin.", "error");
      return;
    }
    setApplyBusy(true);
    try {
      const res = await api.stagingApply(detail.name, {
        product_ref: productRel,
        name: photoName,
        x: posX,
        y: posY,
        scale,
        rotation,
        flip_x: flipX,
        cutout_mode: "auto",
        backdrop: backdropId,
        backdrop_image: backdropImageRel || undefined,
        shadow_angle: 135,
        shadow_distance: shadowDistance,
        shadow_blur: shadowBlur,
        shadow_opacity: shadowOpacity,
        scene_prompt: scenePrompt,
        lock_product: lockProduct,
      });
      notify(`Sahnelenmiş kare hazır: ${res.staged.photo_id} (0 CU).`, "success");
      onOpenChange(false);
      onApplied(res.detail, res.staged.photo_id);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Sahneleme uygulanamadı.", "error");
    } finally {
      setApplyBusy(false);
    }
  };

  const projRatio =
    detail.project && detail.project.width && detail.project.height
      ? `${detail.project.width} / ${detail.project.height}`
      : "16 / 9";

  const bgGradient = activePreset
    ? `linear-gradient(180deg, rgb(${activePreset.top.join(",")}) 0%, rgb(${activePreset.horizon.join(",")}) 45%, rgb(${activePreset.bottom.join(",")}) 100%)`
    : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="border-b border-border bg-sidebar px-6 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Layers className="size-4 text-primary" />
            <span>2D Masaya Yerleştir & Baskıyı Kilitle (Blender Gerektirmez · 0 CU)</span>
          </DialogTitle>
          <DialogDescription>
            Ürünü veya puzzle'ı istediğiniz İskandinav odanın üstüne fareyle yerleştirin; temas gölgesi ve %100 piksel koruma maskesi otomatik üretilsin.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border overflow-y-auto md:grid-cols-[1.2fr_1fr] md:divide-x md:divide-y-0">
          {/* Sol: Etkilesimli 2D Canli Tuval */}
          <div className="studio-stage-grid flex flex-col items-center justify-center gap-3 p-4">
            <div
              ref={canvasRef}
              onPointerDown={(e) => {
                if (!productUrl) return;
                draggingRef.current = true;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                updatePosFromPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (!draggingRef.current) return;
                updatePosFromPointer(e.clientX, e.clientY);
              }}
              onPointerUp={() => {
                draggingRef.current = false;
              }}
              onWheel={(e) => {
                if (!productUrl) return;
                e.preventDefault();
                setScale((s) =>
                  Number(Math.max(0.12, Math.min(1.25, s + (e.deltaY < 0 ? 0.04 : -0.04))).toFixed(2)),
                );
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) handleUploadProduct(f);
              }}
              style={{
                aspectRatio: projRatio,
                background: backdropImageUrl ? undefined : bgGradient,
              }}
              className="relative max-h-[46vh] w-full max-w-md cursor-move overflow-hidden rounded-xl border border-border bg-card shadow-2xl select-none"
            >
              {backdropImageUrl && (
                <img
                  src={backdropImageUrl}
                  alt="Mekan arka planı"
                  draggable={false}
                  className="pointer-events-none absolute inset-0 size-full object-cover"
                />
              )}

              {productUrl ? (
                <img
                  src={productUrl}
                  alt="Sahnelenen ürün"
                  draggable={false}
                  style={{
                    left: `${posX * 100}%`,
                    top: `${posY * 100}%`,
                    width: `${scale * 100}%`,
                    transform: `translate(-50%, -50%) rotate(${rotation}deg) scaleX(${flipX ? -1 : 1})`,
                    filter: `drop-shadow(${Math.round(shadowDistance * 0.6)}px ${Math.round(shadowDistance * 0.7)}px ${Math.round(shadowBlur * 0.6)}px rgba(15,12,10,${shadowOpacity}))`,
                  }}
                  className="pointer-events-none absolute max-h-none object-contain"
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/45 text-center text-xs text-white">
                  <Upload className="size-6" />
                  <span>Sağdan ürün seçin veya görseli buraya bırakın</span>
                </div>
              )}

              <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 font-mono text-[10px] text-white/85 backdrop-blur-sm">
                <Move className="size-3" />
                <span>Sürükle: Konum ({Math.round(posX * 100)}%, {Math.round(posY * 100)}%) · Tekerlek: Boyut (%{Math.round(scale * 100)})</span>
              </div>
            </div>

            {/* Kutuphaneden Hizli Iskandinav Oda Arka Plani Secici */}
            {rooms.length > 0 && (
              <div className="w-full max-w-xl">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="font-medium text-foreground">İskandinav Oda Yüzeyi Seç:</span>
                  {backdropImageRel && (
                    <button
                      type="button"
                      onClick={() => {
                        setBackdropImageRel("");
                        setBackdropImageUrl("");
                      }}
                      className="text-[10px] hover:text-foreground"
                    >
                      Stüdyo Fonuna Dön
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {rooms.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => handlePickLibraryRoom(r)}
                      className="group relative h-12 w-20 shrink-0 overflow-hidden rounded-md border border-border bg-black hover:border-primary"
                      title={r.name}
                    >
                      {r.thumb_url && <img src={r.thumb_url} alt={r.name} className="size-full object-cover" />}
                      <span className="absolute inset-x-0 bottom-0 truncate bg-black/70 px-1 py-0.5 text-[8px] text-white">
                        {r.name.replace(/^Oda \d+ — /, "")}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Sag: Urun, Boyut, Golge ve Piksel Kilidi Ayarlari */}
          <div className="flex flex-col gap-3.5 p-5 text-xs">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleUploadProduct(e.target.files?.[0])}
            />

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">1. Ürün / Puzzle Görseli</Label>
              <div className="flex items-center gap-1.5">
                <Select
                  value={productRel}
                  onValueChange={(v) => {
                    setProductRel(v);
                    const found = projectImages.find((x) => x.path === v);
                    if (found) setProductUrl(found.url);
                  }}
                >
                  <SelectTrigger className="h-8 flex-1 bg-card text-xs">
                    <SelectValue placeholder="Görsel seçin…" />
                  </SelectTrigger>
                  <SelectContent>
                    {productImagesList(projectImages, productRel).map((img) => (
                      <SelectItem key={img.path} value={img.path} className="text-xs">
                        {img.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button type="button" size="xs" variant="outline" onClick={() => fileRef.current?.click()}>
                  <Upload className="size-3" />
                  <span>Yükle</span>
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={!productRel || cutoutBusy}
                  onClick={handleAutoCutout}
                  title="Ürün dışındaki arka planı otomatik sil (0 CU)"
                >
                  {cutoutBusy ? <Loader2 className="size-3 animate-spin" /> : <Scissors className="size-3" />}
                  <span>Dekupe</span>
                </Button>
              </div>
            </div>

            {!backdropImageRel && (
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">Stüdyo Yüzey Fonu</Label>
                <div className="grid grid-cols-3 gap-1">
                  {backdrops.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setBackdropId(b.id);
                        setScenePrompt(b.prompt_hint);
                      }}
                      className={cn(
                        "truncate rounded-md border px-2 py-1 text-[10px]",
                        backdropId === b.id
                          ? "border-primary bg-accent font-medium text-foreground"
                          : "border-border bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Boyut & Aci */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-card p-3">
              <div className="flex flex-col gap-1">
                <div className="flex justify-between">
                  <span className="text-[11px] text-muted-foreground">Boyut</span>
                  <span className="font-mono text-[10px]">%{Math.round(scale * 100)}</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={120}
                  value={Math.round(scale * 100)}
                  onChange={(e) => setScale(Number(e.target.value) / 100)}
                  className="accent-primary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex justify-between">
                  <span className="text-[11px] text-muted-foreground">Döndürme</span>
                  <span className="font-mono text-[10px]">{rotation}°</span>
                </div>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  value={rotation}
                  onChange={(e) => setRotation(Number(e.target.value))}
                  className="accent-primary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex justify-between">
                  <span className="text-[11px] text-muted-foreground">Temas Gölgesi</span>
                  <span className="font-mono text-[10px]">%{Math.round(shadowOpacity * 100)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={85}
                  value={Math.round(shadowOpacity * 100)}
                  onChange={(e) => setShadowOpacity(Number(e.target.value) / 100)}
                  className="accent-primary"
                />
              </div>

              <div className="flex items-end justify-end gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant={flipX ? "secondary" : "ghost"}
                  onClick={() => setFlipX((v) => !v)}
                >
                  <FlipHorizontal className="size-3" />
                  <span>Ayna</span>
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setPosX(0.5);
                    setPosY(0.58);
                    setScale(0.56);
                    setRotation(0);
                    setFlipX(false);
                    setShadowDistance(16);
                    setShadowBlur(20);
                  }}
                >
                  <RotateCcw className="size-3" />
                  <span>Sıfırla</span>
                </Button>
              </div>
            </div>

            {/* %100 Urun Piksel Kilidi */}
            <div className="flex items-center justify-between rounded-xl border border-border bg-card px-3 py-2.5">
              <div className="pr-2">
                <div className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <Lock className="size-3.5 text-status-ready" />
                  <span>Ürün Piksellerini %100 Kilitle</span>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Üretim sonrası gerçek baskı piksellerini ve doğal gölgeyi birebir korur.
                </p>
              </div>
              <Switch checked={lockProduct} onCheckedChange={setLockProduct} />
            </div>

            <div className="flex flex-col gap-1">
              <Label className="text-xs text-muted-foreground">Yeni Kare Adı</Label>
              <Input
                value={photoName}
                onChange={(e) => setPhotoName(e.target.value)}
                className="h-8 bg-card text-xs"
              />
            </div>

            <div className="flex flex-col gap-1">
              <Label className="text-xs text-muted-foreground">Çevre & Işık Notu</Label>
              <Input
                value={scenePrompt}
                onChange={(e) => setScenePrompt(e.target.value)}
                className="h-8 bg-card text-xs"
              />
            </div>
          </div>
        </div>

        <DialogFooter className="border-t border-border bg-sidebar px-6 py-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Vazgeç
          </Button>
          <Button type="button" disabled={applyBusy || !productRel} onClick={handleApplyStage}>
            {applyBusy && <Loader2 className="size-3.5 animate-spin" />}
            <span>Sahne Karesini Oluştur (0 CU)</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function productImagesList(
  list: { path: string; name: string; url: string }[],
  currentRel: string,
): { path: string; name: string }[] {
  if (!currentRel || list.some((x) => x.path === currentRel)) return list;
  return [{ path: currentRel, name: currentRel.split("/").pop() || currentRel }, ...list];
}
