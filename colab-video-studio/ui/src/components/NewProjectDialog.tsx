import { useState } from "react";
import { Film, Image as ImageIcon, Loader2 } from "lucide-react";
import { api, DELIVERIES, deliverySize, ModelInfo, PHOTO_MODEL_ID, ProjectDetail, slugify } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
import { useStudio } from "@/context/StudioContext";
import { cn } from "@/lib/utils";

const RATIO_BOX_STYLE: Record<string, string> = {
  "4:5": "h-7 w-[22px]",
  "1:1": "h-6 w-6",
  "9:16": "h-8 w-[18px]",
  "16:9": "h-[18px] w-8",
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  models: ModelInfo[];
  onCreated: (created: ProjectDetail) => Promise<void> | void;
};

export function NewProjectDialog({ open, onOpenChange, models, onCreated }: Props) {
  const { notify } = useStudio();
  const [name, setName] = useState("");
  const [studioKind, setStudioKind] = useState<"photo" | "video">("photo");
  const [photoModel, setPhotoModel] = useState<string>(PHOTO_MODEL_ID);
  const [videoModel, setVideoModel] = useState<string>(models[0]?.id || "ltx25");
  const [deliveryId, setDeliveryId] = useState<string>("4:5");
  const [creating, setCreating] = useState(false);

  const chosenModel = studioKind === "photo" ? photoModel : videoModel || models[0]?.id || PHOTO_MODEL_ID;
  const cleanSlug = slugify(name);

  const handleCreate = async () => {
    if (!cleanSlug) {
      notify("Lütfen bir proje adı yazın.", "error");
      return;
    }
    setCreating(true);
    try {
      const delivery = DELIVERIES.find((d) => d.id === deliveryId) ?? DELIVERIES[0];
      const modelInfo = models.find((m) => m.id === chosenModel);
      const [width, height] = deliverySize(delivery, modelInfo);
      const created = await api.create({
        name: cleanSlug,
        model: chosenModel,
        width,
        height,
        delivery: delivery.key,
      });
      setName("");
      onOpenChange(false);
      await onCreated(created);
      notify(`Proje hazır: ${name.trim() || created.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Proje oluşturulamadı.", "error");
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>Yeni Proje</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {/* Proje Adı */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="np-name" className="text-xs text-muted-foreground">
              Proje Adı
            </Label>
            <Input
              id="np-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && cleanSlug && !creating) {
                  e.preventDefault();
                  handleCreate();
                }
              }}
              placeholder="Örn: İskandinav Salon Puzzle Çekimi"
              className="h-9 bg-card text-sm"
            />
            {cleanSlug && cleanSlug !== name.trim() && (
              <span className="font-mono text-[10px] text-muted-foreground">
                Klasör: {cleanSlug}
              </span>
            )}
          </div>

          {/* Görsel Tür Seçimi */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Ne üreteceksiniz?</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setStudioKind("photo")}
                className={cn(
                  "studio-card-interactive flex items-center gap-2.5 rounded-xl border p-3 text-left",
                  studioKind === "photo"
                    ? "border-primary bg-accent text-foreground ring-1 ring-primary/30"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-primary">
                  <ImageIcon className="size-4" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-foreground">Fotoğraf</div>
                  <div className="text-[10px] text-muted-foreground">Ürün, mekan & karakter</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setStudioKind("video")}
                className={cn(
                  "studio-card-interactive flex items-center gap-2.5 rounded-xl border p-3 text-left",
                  studioKind === "video"
                    ? "border-primary bg-accent text-foreground ring-1 ring-primary/30"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-primary">
                  <Film className="size-4" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-foreground">Video & Foto</div>
                  <div className="text-[10px] text-muted-foreground">Reels, reklam & hareket</div>
                </div>
              </button>
            </div>
          </div>

          {/* Görsel En-Boy Oranı Kartları */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Kadraj Oranı</span>
            <div className="grid grid-cols-4 gap-2">
              {DELIVERIES.map((d) => {
                const active = deliveryId === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDeliveryId(d.id)}
                    className={cn(
                      "studio-card-interactive flex flex-col items-center justify-between gap-1.5 rounded-xl border p-2.5 text-center",
                      active
                        ? "border-primary bg-accent text-foreground ring-1 ring-primary/30"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <div className="flex h-8 items-center justify-center">
                      <span
                        className={cn(
                          "rounded-[3px] border-2 transition-colors",
                          RATIO_BOX_STYLE[d.id] || "size-6",
                          active ? "border-primary bg-primary/20" : "border-muted-foreground/50",
                        )}
                      />
                    </div>
                    <div>
                      <div className="font-mono text-[11px] font-semibold text-foreground">{d.id}</div>
                      <div className="line-clamp-1 text-[10px] text-muted-foreground">{d.label}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Motor Seçimi */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="np-engine" className="text-xs text-muted-foreground">
              Üretim Motoru
            </Label>
            {studioKind === "photo" ? (
              <Select value={photoModel} onValueChange={setPhotoModel}>
                <SelectTrigger id="np-engine" className="h-9 w-full bg-card text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PHOTO_MODEL_ID}>FLUX 3 Klein — Hızlı & Doğal Stüdyo</SelectItem>
                  <SelectItem value="qwen_image21">Qwen 2.1 — Çoklu Referans & Karakter Tutarlılığı</SelectItem>
                  <SelectItem value="flux2_dev">FLUX 2 Dev — Yüksek Doku Detayı</SelectItem>
                  <SelectItem value="qwen_edit">Qwen Edit — Çoklu Açı & Işık Değişimi</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <Select value={videoModel} onValueChange={setVideoModel}>
                <SelectTrigger id="np-engine" className="h-9 w-full bg-card text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {models.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.display_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Vazgeç
          </Button>
          <Button type="button" disabled={creating || !cleanSlug} onClick={handleCreate}>
            {creating && <Loader2 className="size-3.5 animate-spin" />}
            <span>Projeyi Oluştur</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
