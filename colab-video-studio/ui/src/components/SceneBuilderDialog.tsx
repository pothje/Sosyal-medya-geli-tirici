import { useEffect, useState } from "react";
import { AlertTriangle, Check, Eye, Layers, Loader2 } from "lucide-react";
import {
  api,
  LibraryAsset,
  ProjectDetail,
  SceneBuilderMeta,
  SceneCompilePreview,
  ScenePipelineMode,
  SceneSpec,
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
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "@/context/StudioContext";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  detail: ProjectDetail;
  onApplied: (detail: ProjectDetail, target: { kind: "photo" | "shot"; id: string }) => void;
};

export function SceneBuilderDialog({ open, onOpenChange, detail, onApplied }: Props) {
  const { notify } = useStudio();
  const [meta, setMeta] = useState<SceneBuilderMeta | null>(null);
  const [assets, setAssets] = useState<LibraryAsset[]>([]);
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState("Yeni Sahne");
  const [pipelineMode, setPipelineMode] = useState<ScenePipelineMode>("photo_only");
  const [targetModel, setTargetModel] = useState("ltx25");
  const [charId, setCharId] = useState("__none__");
  const [prodId, setProdId] = useState("__none__");
  const [envId, setEnvId] = useState("__none__");
  const [styleId, setStyleId] = useState("__none__");
  const [cameraMove, setCameraMove] = useState("static_lock");
  const [actionPrompt, setActionPrompt] = useState("");
  const [soundscape, setSoundscape] = useState("");
  const [durationS, setDurationS] = useState(5);

  const [preview, setPreview] = useState<SceneCompilePreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);
  const [allowUnprotectedRef, setAllowUnprotectedRef] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPreview(null);
    setAllowUnprotectedRef(false);
    setPipelineMode(detail.photo_only ? "photo_only" : "multi_engine");
    if (!detail.photo_only && detail.project?.model) {
      setTargetModel(detail.project.model);
    }
    setLoading(true);
    Promise.all([api.sceneBuilderMeta(), api.library({})])
      .then(([m, l]) => {
        setMeta(m);
        setAssets(l.assets ?? []);
        if (m.camera_presets[0]) setCameraMove(m.camera_presets[0].id);
      })
      .catch((e) => notify(e instanceof Error ? e.message : "Sahne kurucu yüklenemedi.", "error"))
      .finally(() => setLoading(false));
  }, [open, detail.name, detail.photo_only, detail.project?.model, notify]);

  const byCat = (cat: string) => assets.filter((a) => a.category === cat);

  const buildSpec = (): SceneSpec => ({
    id: `scene_${Date.now().toString(36).slice(-5)}`,
    name: name.trim() || "Sahne",
    pipeline_mode: pipelineMode,
    target_model: targetModel,
    main_character: charId !== "__none__" ? { asset_id: charId } : null,
    main_product: prodId !== "__none__" ? { asset_id: prodId } : null,
    environment: envId !== "__none__" ? { asset_id: envId } : null,
    visual_style: styleId !== "__none__" ? { asset_id: styleId } : null,
    action_prompt: actionPrompt.trim() || "Natural sunlit editorial composition with authentic textures.",
    soundscape: soundscape.trim() || undefined,
    camera_movement: cameraMove,
    motion_intensity: "subtle",
    duration_s: durationS,
  });

  const handlePreview = async () => {
    setPreviewBusy(true);
    try {
      const res = await api.scenePreview(detail.name, buildSpec());
      setPreview(res);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Önizleme derlenemedi.", "error");
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleApply = async () => {
    setApplyBusy(true);
    try {
      const res = await api.sceneApply(
        detail.name,
        buildSpec(),
        pipelineMode !== "photo_only",
        allowUnprotectedRef,
      );
      const targetId = res.result.photo_id || res.result.shot_id || "";
      const targetKind = res.result.photo_id ? "photo" : "shot";
      notify("Sahne projeye eklendi (0 CU).", "success");
      onApplied(res.detail, { kind: targetKind, id: targetId });
      onOpenChange(false);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Sahne projeye yazılamadı.", "error");
    } finally {
      setApplyBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="size-4" aria-hidden="true" />
            <span>Sahne Kurucu (@handle) — {detail.name}</span>
          </DialogTitle>
          <DialogDescription>
            Kütüphanedeki karakter, ürün ve mekânları seçerek tutarlı fotoğraf/video sahnesi derleyin (0 CU).
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            <span>Kütüphane ve sahne motoru hazırlanıyor…</span>
          </div>
        ) : (
          <ScrollArea className="max-h-[62vh] pr-2">
            <div className="flex flex-col gap-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="sb-name" className="text-xs text-muted-foreground">Sahne Adı</Label>
                  <Input id="sb-name" value={name} onChange={(e) => setName(e.target.value)} className="h-8 bg-card text-xs" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="sb-mode" className="text-xs text-muted-foreground">Üretim Hattı</Label>
                  <Select value={pipelineMode} onValueChange={(v) => setPipelineMode(v as ScenePipelineMode)}>
                    <SelectTrigger id="sb-mode" className="h-8 bg-card text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(meta?.pipeline_modes ?? [
                        { id: "photo_only", label: "Sadece Fotoğraf (FLUX 3)" },
                        { id: "multi_engine", label: "Fotoğraf → Video (Çoklu Motor)" },
                      ]).map((m) => (
                        <SelectItem key={m.id} value={m.id} className="text-xs">
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Varlık Yuvaları */}
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-card/50 p-3">
                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-muted-foreground">Ana Karakter</Label>
                  <Select value={charId} onValueChange={setCharId}>
                    <SelectTrigger className="h-8 bg-card text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Yok</SelectItem>
                      {byCat("characters").map((a) => (
                        <SelectItem key={a.id} value={a.id} className="text-xs">{a.name} (@{a.id})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-muted-foreground">Ana Ürün</Label>
                  <Select value={prodId} onValueChange={setProdId}>
                    <SelectTrigger className="h-8 bg-card text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Yok</SelectItem>
                      {byCat("products").map((a) => (
                        <SelectItem key={a.id} value={a.id} className="text-xs">{a.name} (@{a.id})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-muted-foreground">Mekân / Ortam</Label>
                  <Select value={envId} onValueChange={setEnvId}>
                    <SelectTrigger className="h-8 bg-card text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Yok</SelectItem>
                      {byCat("environments").map((a) => (
                        <SelectItem key={a.id} value={a.id} className="text-xs">{a.name} (@{a.id})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-muted-foreground">Görsel Stil / Işık</Label>
                  <Select value={styleId} onValueChange={setStyleId}>
                    <SelectTrigger className="h-8 bg-card text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Yok</SelectItem>
                      {[...byCat("visual_styles"), ...byCat("lighting")].map((a) => (
                        <SelectItem key={a.id} value={a.id} className="text-xs">{a.name} (@{a.id})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {pipelineMode !== "photo_only" && (
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="flex flex-col gap-1">
                    <Label className="text-[11px] text-muted-foreground">Video Motoru</Label>
                    <Select value={targetModel} onValueChange={setTargetModel}>
                      <SelectTrigger className="h-8 bg-card font-mono text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ltx25">ltx25</SelectItem>
                        <SelectItem value="wan22">wan22</SelectItem>
                        <SelectItem value="wan_vace">wan_vace</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label className="text-[11px] text-muted-foreground">Kamera Hareketi</Label>
                    <Select value={cameraMove} onValueChange={setCameraMove}>
                      <SelectTrigger className="h-8 bg-card text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(meta?.camera_presets ?? []).map((c) => (
                          <SelectItem key={c.id} value={c.id} className="text-xs">{c.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label className="text-[11px] text-muted-foreground">Süre (sn)</Label>
                    <Input
                      type="number"
                      min={2}
                      max={12}
                      value={durationS}
                      onChange={(e) => setDurationS(Number(e.target.value) || 5)}
                      className="h-8 bg-card font-mono text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sb-action" className="text-xs text-muted-foreground">Sahne Eylemi & Kompozisyon</Label>
                <Textarea
                  id="sb-action"
                  value={actionPrompt}
                  onChange={(e) => setActionPrompt(e.target.value)}
                  placeholder="Örn: Karakter güneşli meşe masada puzzle parçasını yerleştirirken sıcak sabah ışığı yüzeyde parlıyor…"
                  className="min-h-20 bg-card text-xs"
                />
              </div>

              {pipelineMode !== "photo_only" && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="sb-sound" className="text-xs text-muted-foreground">Diegetik Ses (Opsiyonel)</Label>
                  <Input
                    id="sb-sound"
                    value={soundscape}
                    onChange={(e) => setSoundscape(e.target.value)}
                    placeholder="Örn: Soft wooden piece click on oak table, quiet morning ambience"
                    className="h-8 bg-card text-xs"
                  />
                </div>
              )}

              {/* Derlenmiş Önizleme */}
              {preview && (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 text-xs">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="font-medium text-foreground">
                      Referans Bütçesi: {preview.slot_budget.used}/{preview.slot_budget.max}
                    </span>
                    <span className="text-muted-foreground">{preview.target_model_name}</span>
                  </div>
                  {preview.compiled_photo_prompt && (
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Fotoğraf Promptu</div>
                      <p className="mt-0.5 rounded bg-background p-2 font-mono text-[11px] leading-relaxed text-foreground">
                        {preview.compiled_photo_prompt}
                      </p>
                    </div>
                  )}
                  {preview.compiled_video_prompt && (
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Video Promptu</div>
                      <p className="mt-0.5 rounded bg-background p-2 font-mono text-[11px] leading-relaxed text-foreground">
                        {preview.compiled_video_prompt}
                      </p>
                    </div>
                  )}
                  {(preview.policy_blocks?.length ?? 0) > 0 && (
                    <div className="flex flex-col gap-2 rounded-md border border-status-error/40 bg-status-error/10 p-2.5 text-status-error">
                      {preview.policy_blocks!.map((b, i) => (
                        <div key={i} className="flex items-start gap-1.5 font-medium">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                          <span>{b}</span>
                        </div>
                      ))}
                      <label className="flex cursor-pointer items-center gap-2 text-[11px] text-foreground">
                        <input
                          type="checkbox"
                          checked={allowUnprotectedRef}
                          onChange={(e) => setAllowUnprotectedRef(e.target.checked)}
                        />
                        <span>Korumasız doğrudan referans riskini kabul edip ekle</span>
                      </label>
                    </div>
                  )}
                  {preview.warnings.length > 0 && (
                    <div className="flex flex-col gap-1 text-status-working">
                      {preview.warnings.map((w, i) => (
                        <div key={i} className="flex items-start gap-1.5">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </ScrollArea>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={previewBusy || loading} onClick={handlePreview}>
            {previewBusy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
            <span>Derle ve Önizle</span>
          </Button>
          <Button type="button" disabled={applyBusy || loading} onClick={handleApply}>
            {applyBusy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
            <span>Projeye Ekle</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
