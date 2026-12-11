import { useEffect, useState } from "react";
import { Box, CheckCircle2, Clock, Eye, Loader2, Play } from "lucide-react";
import { api, ProjectDetail } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useStudio } from "@/context/StudioContext";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  detail: ProjectDetail;
  onUpdated: (detail?: ProjectDetail) => Promise<void>;
};

type BlueprintMeta = {
  id: string;
  name: string;
  thickness_m: number;
  default_orientation: string;
  sizes: Record<string, { pieces: number; label: string }>;
};

export function BlenderToolsDialog({ open, onOpenChange, detail, onUpdated }: Props) {
  const { notify, settings, requestRun } = useStudio();
  const [previewBusy, setPreviewBusy] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [blueprints, setBlueprints] = useState<Record<string, BlueprintMeta>>({});
  const [scenePacks, setScenePacks] = useState<Record<string, string[]>>({});
  const [artwork, setArtwork] = useState("");
  const [blueprint, setBlueprint] = useState("bp1149");
  const [preset, setPreset] = useState("252");
  const [orientation, setOrientation] = useState<"auto" | "portrait" | "landscape">("auto");
  const [scenePack, setScenePack] = useState("v3_starter");
  const [building, setBuilding] = useState(false);

  const imageAssets = [
    ...(detail.assets.designs ?? []),
    ...(detail.assets.references ?? []),
    ...(detail.assets.keyframes ?? []),
  ];

  const renderGpu = settings?.render_gpu || "T4";

  useEffect(() => {
    if (!open) return;
    setPreviewUrl(null);
    api
      .puzzleBlueprints()
      .then((res) => {
        const bps = res.blueprints ?? {};
        const packs = res.scene_packs ?? {};
        setBlueprints(bps);
        setScenePacks(packs);
        const bpKey = bps.bp1149 ? "bp1149" : Object.keys(bps)[0];
        if (bpKey) {
          setBlueprint(bpKey);
          const szKeys = Object.keys(bps[bpKey]?.sizes ?? {});
          if (szKeys.length > 0) setPreset(szKeys.includes("252") ? "252" : szKeys[0]);
        }
        const packKey = packs.v3_starter ? "v3_starter" : Object.keys(packs)[0];
        if (packKey) setScenePack(packKey);
      })
      .catch(() => undefined);
    if (imageAssets[0]) {
      setArtwork((cur) => (cur && imageAssets.some((a) => a.path === cur) ? cur : imageAssets[0].path));
    } else {
      setArtwork("");
    }
  }, [open, detail.name]);

  const currentSizes = blueprints[blueprint]?.sizes ?? {};
  const sizeEntries = Object.entries(currentSizes);

  const handleBlueprintChange = (nextBp: string) => {
    setBlueprint(nextBp);
    const szKeys = Object.keys(blueprints[nextBp]?.sizes ?? {});
    if (szKeys.length > 0 && !szKeys.includes(preset)) {
      setPreset(szKeys[0]);
    }
  };

  const handleLocalPreview = async (renderId: string) => {
    setPreviewBusy(renderId);
    try {
      const res = await api.previewRenderLocal(detail.name, renderId, { samples: 16, max_dim: 768 });
      setPreviewUrl(`${res.preview.url}?t=${Date.now()}`);
      notify(`Yerel önizleme hazır (${res.preview.seconds.toFixed(1)} sn).`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Yerel önizleme alınamadı.", "error");
    } finally {
      setPreviewBusy(null);
    }
  };

  const handleColabRender = (only?: string[]) => {
    onOpenChange(false);
    requestRun({
      title: only ? `3D Render (${only.join(", ")})` : `3D Blender Render (${detail.name})`,
      kind: "render",
      project: detail.name,
      only,
      force: Boolean(only),
    });
  };

  const handleBuildPuzzle = async () => {
    if (!artwork) {
      notify("Lütfen proje içinden bir baskı görseli seçin.", "error");
      return;
    }
    setBuilding(true);
    try {
      const res = await api.buildPuzzleScene(detail.name, {
        artwork,
        blueprint,
        preset,
        orientation,
        scene_pack: scenePack,
        engine: "v3",
        register_renders: true,
        include_box: true,
      });
      await onUpdated(res.detail);
      notify(`${res.puzzle.scenes.length} Blender sahnesi oluşturuldu (0 CU).`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "3D sahne oluşturulamadı.", "error");
    } finally {
      setBuilding(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Box className="size-4" aria-hidden="true" />
            <span>3D Sahne ve Blender Render — {detail.name}</span>
          </DialogTitle>
          <DialogDescription>
            Projeye bağlı .blend render paslarını yönetin veya ürün baskısından 3D puzzle sahnesi kurun.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="renders">
          <TabsList className="w-full">
            <TabsTrigger value="renders">Render Listesi ({detail.renders.length})</TabsTrigger>
            <TabsTrigger value="puzzle">3D Puzzle Sahnesi Oluştur</TabsTrigger>
          </TabsList>

          <TabsContent value="renders" className="mt-4 flex flex-col gap-3">
            {detail.renders.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                Bu projede tanımlı Blender render pası yok.
              </p>
            ) : (
              <>
                <div className="flex justify-end">
                  <Button type="button" size="sm" onClick={() => handleColabRender()}>
                    <Play className="size-3.5" aria-hidden="true" />
                    <span>Bekleyen Renderları Al (Colab {renderGpu})</span>
                  </Button>
                </div>

                <ScrollArea className="max-h-64 rounded-lg border border-border">
                  <div className="divide-y divide-border">
                    {detail.renders.map((r) => (
                      <div key={r.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-medium text-foreground">
                            {r.state === "fresh" ? (
                              <CheckCircle2 className="size-3.5 text-status-ready" aria-hidden="true" />
                            ) : (
                              <Clock className="size-3.5 text-status-working" aria-hidden="true" />
                            )}
                            <span className="truncate font-mono">{r.id}</span>
                          </div>
                          <div className="mt-0.5 text-muted-foreground">
                            {r.scene} · {r.pass} · {r.type}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={previewBusy === r.id}
                            onClick={() => handleLocalPreview(r.id)}
                          >
                            {previewBusy === r.id ? (
                              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <Eye className="size-3" aria-hidden="true" />
                            )}
                            <span>Önizle (0 CU)</span>
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="secondary"
                            onClick={() => handleColabRender([r.id])}
                          >
                            Render
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </ScrollArea>

                {previewUrl && (
                  <div className="overflow-hidden rounded-lg border border-border bg-background p-2">
                    <img
                      src={previewUrl}
                      alt="Blender yerel önizleme"
                      className="mx-auto max-h-56 object-contain"
                    />
                  </div>
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="puzzle" className="mt-4 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="puzzle-artwork">Ürün / Baskı Görseli</Label>
              <Select value={artwork} onValueChange={setArtwork}>
                <SelectTrigger id="puzzle-artwork" className="w-full">
                  <SelectValue placeholder="Proje görseli seçin" />
                </SelectTrigger>
                <SelectContent>
                  {imageAssets.map((a) => (
                    <SelectItem key={a.path} value={a.path}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="puzzle-bp">Kalıp (Blueprint)</Label>
                <Select value={blueprint} onValueChange={handleBlueprintChange}>
                  <SelectTrigger id="puzzle-bp" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(blueprints).map(([id, bp]) => (
                      <SelectItem key={id} value={id}>
                        {bp.name || id}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="puzzle-pieces">Parça Sayısı</Label>
                <Select value={preset} onValueChange={setPreset}>
                  <SelectTrigger id="puzzle-pieces" className="w-full font-mono text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sizeEntries.length > 0 ? (
                      sizeEntries.map(([szKey, sz]) => (
                        <SelectItem key={szKey} value={szKey} className="font-mono text-xs">
                          {sz.label || `${sz.pieces} parça`}
                        </SelectItem>
                      ))
                    ) : (
                      <SelectItem value="252">252 parça</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="puzzle-orient">Yönelim (Orientation)</Label>
                <Select
                  value={orientation}
                  onValueChange={(v) => setOrientation(v as "auto" | "portrait" | "landscape")}
                >
                  <SelectTrigger id="puzzle-orient" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Otomatik (Görsel Oranı)</SelectItem>
                    <SelectItem value="portrait">Dikey (Portrait)</SelectItem>
                    <SelectItem value="landscape">Yatay (Landscape)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="puzzle-pack">Sahne Paketi</Label>
                <Select value={scenePack} onValueChange={setScenePack}>
                  <SelectTrigger id="puzzle-pack" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(scenePacks).map(([id, list]) => (
                      <SelectItem key={id} value={id}>
                        {id} ({list.length} sahne)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <Button type="button" disabled={building || !artwork} onClick={handleBuildPuzzle}>
              {building && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              <span>Blender 3D Sahnelerini Oluştur (0 CU)</span>
            </Button>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
