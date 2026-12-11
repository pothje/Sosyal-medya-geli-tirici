import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Download,
  FolderOpen,
  Layers,
  Loader2,
  Music,
  PackageCheck,
  Printer,
  Scissors,
  Smartphone,
  Tag,
  Upload,
} from "lucide-react";
import { api, EditOptions, EtsyExportResult, FinalView, fmtBytes, fmtSecs, ProjectDetail, VoiceStudioStatus } from "@/api";
import { VoiceStudioPanel } from "@/components/VoiceStudioPanel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useStudio } from "@/context/StudioContext";

type ExportTab = "etsy" | "print" | "qc" | "edit";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  detail: ProjectDetail;
  onUpdated: () => Promise<void>;
  initialTab?: ExportTab;
};

const ASPECTS = ["4:5", "1:1", "9:16", "16:9"];

export function ExportDialog({ open, onOpenChange, detail, onUpdated, initialTab = "etsy" }: Props) {
  const { notify } = useStudio();
  const [activeTab, setActiveTab] = useState<ExportTab>(initialTab);
  const musicUploadRef = useRef<HTMLInputElement | null>(null);
  const [musicUploading, setMusicUploading] = useState(false);

  // Video kurgu & C13a Ses/Sosyal
  const [transition, setTransition] = useState<EditOptions["transition"]>("fade");
  const [fit, setFit] = useState<EditOptions["fit"]>("crop");
  const [keepAudio, setKeepAudio] = useState(true);
  const [endCard, setEndCard] = useState(false);
  const [aspects, setAspects] = useState<string[]>(["4:5"]);
  const [musicRef, setMusicRef] = useState("__none__");
  const [musicVolume, setMusicVolume] = useState(0.25);
  const [musicDuckDb, setMusicDuckDb] = useState(-12);
  const [voiceFile, setVoiceFile] = useState("__none__");
  const [voiceText, setVoiceText] = useState("");
  const [vsStatus, setVsStatus] = useState<VoiceStudioStatus | null>(null);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [captionTiming, setCaptionTiming] = useState<"lines" | "transcribe">("lines");
  const [beatSync, setBeatSync] = useState(false);
  const [targetEtsy, setTargetEtsy] = useState(true);
  const [targetSocial, setTargetSocial] = useState(false);
  const [editing, setEditing] = useState(false);
  const [stitching, setStitching] = useState(false);
  const [finalView, setFinalView] = useState<FinalView | null>(detail.final ?? null);

  // Etsy paketi
  const [includeSquare, setIncludeSquare] = useState(true);
  const [includeVideo, setIncludeVideo] = useState(true);
  const [makeZip, setMakeZip] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [etsyResult, setEtsyResult] = useState<EtsyExportResult | null>(null);

  // 300 DPI Baskı & Kutu Etiketi
  const [printArt, setPrintArt] = useState("");
  const [printBp, setPrintBp] = useState("bp1149");
  const [printPieces, setPrintPieces] = useState("252");
  const [applyClahe, setApplyClahe] = useState(true);
  const [printBusy, setPrintBusy] = useState(false);
  const [printResult, setPrintResult] = useState<Awaited<ReturnType<typeof api.preparePrintFile>>["print_file"] | null>(null);
  const [labelTitle, setLabelTitle] = useState("");
  const [labelBusy, setLabelBusy] = useState(false);
  const [labelResult, setLabelResult] = useState<Awaited<ReturnType<typeof api.createBoxLabel>>["label"] | null>(null);

  // 230px Mobil QC & Rozet (Overlay)
  const [mobileQcBusy, setMobileQcBusy] = useState(false);
  const [mobileQc, setMobileQc] = useState<Awaited<ReturnType<typeof api.etsyMobileQc>>["mobile_qc"] | null>(null);
  const [ovTitle, setOvTitle] = useState("");
  const [ovSubtitle, setOvSubtitle] = useState("");
  const [ovBadges, setOvBadges] = useState("252 Parça, Mat Keten Baskı, Hediye Kutulu");
  const [ovAttachPhoto, setOvAttachPhoto] = useState("__none__");
  const [ovBusy, setOvBusy] = useState(false);
  const [ovResult, setOvResult] = useState<Awaited<ReturnType<typeof api.createOverlay>>["overlay"] | null>(null);

  const imageAssets = [
    ...(detail.assets.designs ?? []),
    ...(detail.assets.references ?? []),
    ...(detail.assets.keyframes ?? []),
  ];

  // Proje değiştiğinde tüm sonuç state'lerini temizle
  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
    setFinalView(detail.final ?? null);
    setEtsyResult(null);
    setPrintResult(null);
    setLabelResult(null);
    setMobileQc(null);
    setOvResult(null);
    setLabelTitle(detail.name.replace(/[_-]+/g, " "));
    setOvTitle(detail.name.replace(/[_-]+/g, " "));
    if (imageAssets[0]) {
      setPrintArt(imageAssets[0].path);
    } else {
      setPrintArt("");
    }
    const firstPhoto = detail.project?.photos?.[0]?.id;
    setOvAttachPhoto(firstPhoto || "__none__");
  }, [detail.name, open]);

  const audioAssets = detail.assets.audio ?? [];
  const activeVoiceAsset = audioAssets.find((a) => a.path === voiceFile) ?? null;

  const handleUploadMusic = async (file: File | undefined) => {
    if (!file) return;
    setMusicUploading(true);
    try {
      const uploaded = await api.upload(detail.name, "audio", file);
      await onUpdated();
      setMusicRef(uploaded.path);
      notify(`Müzik yüklendi: ${uploaded.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Müzik dosyası yüklenemedi.", "error");
    } finally {
      setMusicUploading(false);
      if (musicUploadRef.current) musicUploadRef.current.value = "";
    }
  };

  const toggleAspect = (a: string) => {
    setAspects((cur) => (cur.includes(a) ? (cur.length > 1 ? cur.filter((x) => x !== a) : cur) : [...cur, a]));
  };

  const runEdit = async () => {
    setEditing(true);
    try {
      const targets: ("etsy" | "social")[] = [];
      if (targetEtsy) targets.push("etsy");
      if (targetSocial) targets.push("social");
      const voOpt =
        voiceFile !== "__none__"
          ? {
              file: voiceFile,
              engine: "file" as const,
              ...(captionsEnabled && voiceText.trim()
                ? { lines: [{ id: "main", text: voiceText.trim(), file: voiceFile }] }
                : {}),
            }
          : null;
      const res = await api.edit(detail.name, {
        transition,
        transition_s: transition === "fade" ? 0.35 : 0,
        keep_audio: keepAudio,
        music: musicRef === "__none__" ? null : musicRef,
        music_volume: musicVolume,
        music_duck_db: musicDuckDb,
        voiceover: voOpt,
        captions:
          captionsEnabled && voOpt
            ? {
                enabled: true,
                timing: captionTiming === "transcribe" && vsStatus?.asr_installed ? "transcribe" : "lines",
                burn_in: true,
              }
            : null,
        targets: targets.length > 0 ? targets : null,
        beat_sync: beatSync && musicRef !== "__none__",
        end_card: endCard,
        fit,
        aspects,
      });
      setFinalView(res.final);
      await onUpdated();
      notify("Yerel video kurgusu tamamlandı (0 CU).", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Kurgu başarısız.", "error");
    } finally {
      setEditing(false);
    }
  };

  const runStitchChain = async () => {
    const readyIds = detail.shots.filter((s) => s.output?.url).map((s) => s.id);
    if (readyIds.length < 2) {
      notify("Birleştirmek için en az 2 üretilmiş video klibi gerekir.", "info");
      return;
    }
    setStitching(true);
    try {
      const res = await api.stitchChain(detail.name, { shot_ids: readyIds });
      await onUpdated();
      notify(`${res.stitched.clip_count} klip kesintisiz zincirlendi (${res.stitched.duration_s.toFixed(1)} sn).`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Klip birleştirme başarısız.", "error");
    } finally {
      setStitching(false);
    }
  };

  const runEtsyExport = async () => {
    setExporting(true);
    try {
      const res = await api.exportEtsyPack(detail.name, {
        include_square: includeSquare,
        include_video: includeVideo,
        make_zip: makeZip,
      });
      setEtsyResult(res.export);
      notify("Etsy teslim paketi oluşturuldu (0 CU).", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Etsy paketi oluşturulamadı.", "error");
    } finally {
      setExporting(false);
    }
  };

  const runPrintPrep = async () => {
    if (!printArt) {
      notify("Önce baskı görseli seçin.", "error");
      return;
    }
    setPrintBusy(true);
    try {
      const res = await api.preparePrintFile(detail.name, {
        artwork: printArt,
        blueprint: printBp,
        pieces: printPieces,
        apply_clahe: applyClahe,
      });
      setPrintResult(res.print_file);
      notify("300 DPI baskı dosyası hazırlandı (0 CU).", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Baskı dosyası hazırlanamadı.", "error");
    } finally {
      setPrintBusy(false);
    }
  };

  const runBoxLabel = async () => {
    if (!printArt) {
      notify("Önce ürün görseli seçin.", "error");
      return;
    }
    setLabelBusy(true);
    try {
      const res = await api.createBoxLabel(detail.name, {
        artwork: printArt,
        title: labelTitle.trim() || detail.name,
        pieces: Number(printPieces) || 252,
        blueprint: printBp,
      });
      setLabelResult(res.label);
      await onUpdated();
      notify("Printify m8 kutu etiketi oluşturuldu (0 CU).", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Kutu etiketi oluşturulamadı.", "error");
    } finally {
      setLabelBusy(false);
    }
  };

  const runMobileQc = async () => {
    setMobileQcBusy(true);
    try {
      const res = await api.etsyMobileQc(detail.name, { thumb_px: 230 });
      setMobileQc(res.mobile_qc);
      notify(`230 px Mobil QC tamamlandı (Skor: ${res.mobile_qc.score}/100).`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Mobil QC çalıştırılamadı.", "error");
    } finally {
      setMobileQcBusy(false);
    }
  };

  const runCreateOverlay = async () => {
    if (!ovTitle.trim()) {
      notify("Rozet başlığı boş olamaz.", "error");
      return;
    }
    setOvBusy(true);
    try {
      const badges = ovBadges
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 4);
      const res = await api.createOverlay(detail.name, {
        id: `ov_${Date.now().toString(36).slice(-4)}`,
        title: ovTitle.trim(),
        subtitle: ovSubtitle.trim() || undefined,
        badges,
        attach_photo_id: ovAttachPhoto === "__none__" ? undefined : ovAttachPhoto,
      });
      setOvResult(res.overlay);
      await onUpdated();
      notify("Şeffaf rozet katmanı oluşturuldu (0 CU).", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Rozet oluşturulamadı.", "error");
    } finally {
      setOvBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Teslim Merkezi (0 CU) — {detail.name}</DialogTitle>
          <DialogDescription>
            Tüm teslim araçları bu bilgisayarda çalışır ve Colab kredisi harcamaz.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as ExportTab)}>
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="etsy" className="gap-1 text-xs">
              <PackageCheck className="size-3.5" aria-hidden="true" />
              <span>Etsy Paketi</span>
            </TabsTrigger>
            <TabsTrigger value="print" className="gap-1 text-xs">
              <Printer className="size-3.5" aria-hidden="true" />
              <span>Baskı & Kutu</span>
            </TabsTrigger>
            <TabsTrigger value="qc" className="gap-1 text-xs">
              <Smartphone className="size-3.5" aria-hidden="true" />
              <span>Mobil QC & Rozet</span>
            </TabsTrigger>
            <TabsTrigger value="edit" className="gap-1 text-xs">
              <Scissors className="size-3.5" aria-hidden="true" />
              <span>Video Kurgu</span>
            </TabsTrigger>
          </TabsList>

          <ScrollArea className="mt-4 max-h-[65vh] pr-1">
            {/* 1) Etsy İlan Paketi */}
            <TabsContent value="etsy" className="mt-0 flex flex-col gap-3.5">
              <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2.5">
                <Label htmlFor="etsy-square" className="text-xs">
                  1:1 kare kapak kırpımı ekle (ilk görsel)
                </Label>
                <Switch id="etsy-square" checked={includeSquare} onCheckedChange={setIncludeSquare} />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2.5">
                <Label htmlFor="etsy-video" className="text-xs">
                  Etsy uyumlu ürün videosunu (≤15 sn) dahil et
                </Label>
                <Switch id="etsy-video" checked={includeVideo} onCheckedChange={setIncludeVideo} />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2.5">
                <Label htmlFor="etsy-zip" className="text-xs">
                  Tek ZIP arşivi oluştur
                </Label>
                <Switch id="etsy-zip" checked={makeZip} onCheckedChange={setMakeZip} />
              </div>

              <Button type="button" disabled={exporting} onClick={runEtsyExport}>
                {exporting && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                <span>Etsy Teslim Paketini Hazırla</span>
              </Button>

              {etsyResult && (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3.5 text-xs">
                  <div className="font-medium text-foreground">
                    {etsyResult.photo_count} fotoğraf{etsyResult.has_video ? " + 1 video" : ""} hazırlandı.
                  </div>
                  {etsyResult.warnings.map((w, i) => (
                    <p key={i} className="flex items-start gap-1.5 text-status-working">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      <span>{w}</span>
                    </p>
                  ))}
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => api.fsReveal({ path: etsyResult.abs_dir })}
                    >
                      <FolderOpen className="size-3.5" aria-hidden="true" />
                      <span>Klasörü Göster</span>
                    </Button>
                    {etsyResult.zip_url && (
                      <Button asChild size="xs" variant="secondary">
                        <a href={etsyResult.zip_url} download>
                          <Download className="size-3.5" aria-hidden="true" />
                          <span>ZIP İndir</span>
                        </a>
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </TabsContent>

            {/* 2) 300 DPI Baskı & Printify m8 Kutu Etiketi */}
            <TabsContent value="print" className="mt-0 flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="print-art" className="text-xs text-muted-foreground">
                  Kaynak Tasarım / Baskı Görseli
                </Label>
                <Select value={printArt} onValueChange={setPrintArt}>
                  <SelectTrigger id="print-art" className="w-full bg-card text-xs">
                    <SelectValue placeholder="Görsel seçin" />
                  </SelectTrigger>
                  <SelectContent>
                    {imageAssets.map((a) => (
                      <SelectItem key={a.path} value={a.path} className="text-xs">
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="print-bp" className="text-xs text-muted-foreground">
                    Kalıp (Blueprint)
                  </Label>
                  <Select value={printBp} onValueChange={setPrintBp}>
                    <SelectTrigger id="print-bp" className="bg-card text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bp1149">Printify BP-1149 (30..1014)</SelectItem>
                      <SelectItem value="bp540">Printify BP-540 (120..500)</SelectItem>
                      <SelectItem value="gelato_tin">Gelato Tin Box</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="print-pieces" className="text-xs text-muted-foreground">
                    Parça Sayısı
                  </Label>
                  <Select value={printPieces} onValueChange={setPrintPieces}>
                    <SelectTrigger id="print-pieces" className="bg-card font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="110">110 parça</SelectItem>
                      <SelectItem value="252">252 parça</SelectItem>
                      <SelectItem value="500">500 parça</SelectItem>
                      <SelectItem value="520">520 parça</SelectItem>
                      <SelectItem value="1014">1014 parça</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2.5">
                <div>
                  <Label htmlFor="print-clahe" className="text-xs">
                    Lab-L CLAHE Kontrast Güçlendirme
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Mat karton baskıda koyu bölgelerin çamurlaşmasını engeller.
                  </p>
                </div>
                <Switch id="print-clahe" checked={applyClahe} onCheckedChange={setApplyClahe} />
              </div>

              <Button type="button" disabled={printBusy || !printArt} onClick={runPrintPrep}>
                {printBusy ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Printer className="size-3.5" aria-hidden="true" />
                )}
                <span>300 DPI Baskı Dosyasını Hazırla</span>
              </Button>

              {printResult && (
                <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3 text-xs">
                  <div className="font-medium text-foreground">
                    Hazır: {printResult.print_px[0]}×{printResult.print_px[1]} px ({printResult.finished_cm})
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground">
                    Düşük kontrast: %{printResult.contrast_before.low_contrast_pct.toFixed(1)} → %
                    {printResult.contrast_after.low_contrast_pct.toFixed(1)}
                  </div>
                  {printResult.warnings.map((w, i) => (
                    <p key={i} className="text-status-working">{w}</p>
                  ))}
                  {printResult.url && (
                    <a href={printResult.url} download className="inline-flex items-center gap-1 text-foreground underline">
                      <Download className="size-3" aria-hidden="true" />
                      <span>Baskı Dosyasını İndir</span>
                    </a>
                  )}
                </div>
              )}

              {/* Kutu Etiketi (m8) */}
              <div className="flex flex-col gap-2.5 border-t border-border pt-3">
                <span className="text-xs font-medium text-foreground">Printify Kutu Üstü Etiketi (m8)</span>
                <div className="flex gap-2">
                  <Input
                    value={labelTitle}
                    onChange={(e) => setLabelTitle(e.target.value)}
                    placeholder="Kutu başlığı…"
                    className="h-8 bg-card text-xs"
                  />
                  <Button type="button" size="sm" variant="secondary" disabled={labelBusy || !printArt} onClick={runBoxLabel}>
                    {labelBusy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Tag className="size-3.5" aria-hidden="true" />}
                    <span>Etiket Üret</span>
                  </Button>
                </div>
                {labelResult && (
                  <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-2.5 text-xs">
                    <img src={labelResult.url} alt={labelResult.title} className="size-16 rounded border border-border object-contain" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-foreground">{labelResult.title}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {labelResult.width}×{labelResult.height} · {fmtBytes(labelResult.bytes)}
                      </div>
                      <a href={labelResult.url} download className="mt-1 inline-flex items-center gap-1 text-foreground underline">
                        <Download className="size-3" aria-hidden="true" />
                        <span>PNG İndir</span>
                      </a>
                    </div>
                  </div>
                )}
              </div>
            </TabsContent>

            {/* 3) 230px Mobil QC & Rozet (Overlay) */}
            <TabsContent value="qc" className="mt-0 flex flex-col gap-4">
              <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-foreground">Etsy 230 px Mobil Grid Testi</div>
                    <p className="text-[11px] text-muted-foreground">
                      Tüm görselleri mobil arama sonuçları boyutunda simüle eder, okunabilirlik ve dürüstlük uyarısı verir.
                    </p>
                  </div>
                  <Button type="button" size="sm" disabled={mobileQcBusy} onClick={runMobileQc}>
                    {mobileQcBusy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Smartphone className="size-3.5" aria-hidden="true" />}
                    <span>Testi Çalıştır</span>
                  </Button>
                </div>

                {mobileQc && (
                  <div className="flex flex-col gap-2.5 border-t border-border pt-3 text-xs">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-medium text-foreground">Skor: {mobileQc.score}/100</span>
                      <span className="text-muted-foreground">{mobileQc.verdict}</span>
                    </div>
                    {mobileQc.sheet_url && (
                      <img
                        src={`${mobileQc.sheet_url}?t=${Date.now()}`}
                        alt="230px mobil iletişim sayfası"
                        className="max-h-56 w-full rounded border border-border bg-background object-contain"
                      />
                    )}
                    {mobileQc.honesty_warnings.map((w, i) => (
                      <p key={i} className="text-status-working">{w}</p>
                    ))}
                  </div>
                )}
              </div>

              {/* Parametrik Şeffaf Rozet (Overlay) */}
              <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <Layers className="size-3.5" aria-hidden="true" />
                  <span>Şeffaf İnfografik Rozet (Overlay PNG)</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <Input
                    value={ovTitle}
                    onChange={(e) => setOvTitle(e.target.value)}
                    placeholder="Başlık (Örn: Premium Puzzle)"
                    className="h-8 bg-background text-xs"
                  />
                  <Input
                    value={ovSubtitle}
                    onChange={(e) => setOvSubtitle(e.target.value)}
                    placeholder="Alt başlık (opsiyonel)"
                    className="h-8 bg-background text-xs"
                  />
                </div>
                <Input
                  value={ovBadges}
                  onChange={(e) => setOvBadges(e.target.value)}
                  placeholder="Virgülle ayrılmış rozetler (en çok 4)"
                  className="h-8 bg-background text-xs"
                />
                <div className="flex items-center gap-2">
                  <Select value={ovAttachPhoto} onValueChange={setOvAttachPhoto}>
                    <SelectTrigger className="h-8 flex-1 bg-background text-xs">
                      <SelectValue placeholder="Fotoğrafa bağla" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Sadece dosya oluştur (bağlama)</SelectItem>
                      {(detail.project?.photos ?? []).map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          Bağla: {p.name || p.id}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button type="button" size="sm" variant="secondary" disabled={ovBusy} onClick={runCreateOverlay}>
                    {ovBusy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                    <span>Rozet Oluştur</span>
                  </Button>
                </div>
                {ovResult && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>Oluşturuldu: {ovResult.path}</span>
                    {ovResult.attached_to && <span className="text-foreground">→ {ovResult.attached_to}</span>}
                  </div>
                )}
              </div>
            </TabsContent>

            {/* 4) Yerel Video Kurgu */}
            <TabsContent value="edit" className="mt-0 flex flex-col gap-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="export-transition">Geçiş</Label>
                  <Select value={transition} onValueChange={(v) => setTransition(v as EditOptions["transition"])}>
                    <SelectTrigger id="export-transition" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="fade">Yumuşak geçiş (Fade)</SelectItem>
                      <SelectItem value="cut">Düz kesme (Cut)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="export-fit">Kırpma</Label>
                  <Select value={fit} onValueChange={(v) => setFit(v as EditOptions["fit"])}>
                    <SelectTrigger id="export-fit" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="crop">Doldur / Kırp</SelectItem>
                      <SelectItem value="blur">Bulanık Kenar</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-foreground">Çıktı Oranları</span>
                <div className="flex flex-wrap gap-2">
                  {ASPECTS.map((a) => {
                    const active = aspects.includes(a);
                    return (
                      <Button
                        key={a}
                        type="button"
                        size="sm"
                        variant={active ? "default" : "outline"}
                        onClick={() => toggleAspect(a)}
                        className="font-mono text-xs"
                      >
                        {a}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2.5">
                <Label htmlFor="export-audio" className="text-xs">
                  Klip seslerini koru
                </Label>
                <Switch id="export-audio" checked={keepAudio} onCheckedChange={setKeepAudio} />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2.5">
                <Label htmlFor="export-endcard" className="text-xs">
                  Marka son kartı ekle (Ayarlar → Marka Kimliği)
                </Label>
                <Switch id="export-endcard" checked={endCard} onCheckedChange={setEndCard} />
              </div>

              {/* Teslim Hedefleri (Etsy Sessiz vs Sosyal 9:16 Sesli + Altyazılı) */}
              <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                <span className="text-xs font-medium text-foreground">Teslim Hedefleri (0 CU)</span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex items-center justify-between rounded-md border border-border/70 bg-background px-2.5 py-2">
                    <Label htmlFor="tgt-etsy" className="text-[11px]">
                      Etsy (4:5 · Sessiz · ≤15 sn)
                    </Label>
                    <Switch id="tgt-etsy" checked={targetEtsy} onCheckedChange={setTargetEtsy} />
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-border/70 bg-background px-2.5 py-2">
                    <Label htmlFor="tgt-social" className="text-[11px]">
                      Sosyal (9:16 · Sesli + Altyazı)
                    </Label>
                    <Switch id="tgt-social" checked={targetSocial} onCheckedChange={setTargetSocial} />
                  </div>
                </div>
              </div>

              {/* Dış Ses & VoiceStudio (0 CU) */}
              <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
                <VoiceStudioPanel
                  projectName={detail.name}
                  outputPrefix="narration"
                  sampleRate={48000}
                  maxDurationHint={15}
                  text={voiceText}
                  onTextChange={setVoiceText}
                  placeholder="Sosyal video için dış seslendirme & altyazı metnini yazın…"
                  audioUrl={activeVoiceAsset?.url ?? null}
                  audioName={activeVoiceAsset?.name ?? null}
                  onStatusChange={(st) => {
                    setVsStatus(st);
                    if (st?.asr_installed) {
                      setCaptionTiming((cur) => (cur === "lines" ? "transcribe" : cur));
                    }
                  }}
                  onSynthesized={async (res) => {
                    setVoiceFile(res.voiceover.path);
                    await onUpdated();
                  }}
                />

                <div className="grid grid-cols-1 gap-2 border-t border-border/60 pt-2.5 sm:grid-cols-2">
                  <Select value={voiceFile} onValueChange={setVoiceFile}>
                    <SelectTrigger aria-label="Kurgu ses dosyası" className="h-8 bg-background text-xs">
                      <SelectValue placeholder="Ses dosyası seç" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Dış ses yok</SelectItem>
                      {audioAssets.map((a) => (
                        <SelectItem key={a.path} value={a.path} className="text-xs">
                          Ses: {a.name}{a.duration_s ? ` (${a.duration_s.toFixed(1)} sn)` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <div className="flex items-center gap-1.5">
                    <Select value={musicRef} onValueChange={setMusicRef}>
                      <SelectTrigger aria-label="Arka plan müziği" className="h-8 flex-1 bg-background text-xs">
                        <SelectValue placeholder="Müzik seç" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Müzik yok</SelectItem>
                        {audioAssets.map((a) => (
                          <SelectItem key={a.path} value={a.path} className="text-xs">
                            <span className="inline-flex items-center gap-1">
                              <Music className="size-3" /> {a.name}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <input
                      ref={musicUploadRef}
                      type="file"
                      accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
                      className="hidden"
                      onChange={(e) => handleUploadMusic(e.target.files?.[0])}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={musicUploading}
                      title="Bilgisayardan müzik dosyası yükle"
                      onClick={() => musicUploadRef.current?.click()}
                      className="h-8 shrink-0 px-2 text-xs"
                    >
                      {musicUploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                      <span>+ Müzik</span>
                    </Button>
                  </div>
                </div>

                {musicRef !== "__none__" && (
                  <div className="grid grid-cols-2 gap-3 rounded-md border border-border/60 bg-background/60 px-2.5 py-2">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>Müzik Seviyesi</span>
                        <span className="font-mono tabular-nums text-foreground">%{Math.round(musicVolume * 100)}</span>
                      </div>
                      <Slider
                        aria-label="Müzik ses seviyesi"
                        value={[musicVolume]}
                        min={0.05}
                        max={0.6}
                        step={0.05}
                        onValueChange={([v]) => setMusicVolume(Number(v.toFixed(2)))}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>Konuşmada Kısma</span>
                        <span className="font-mono tabular-nums text-foreground">{musicDuckDb} dB</span>
                      </div>
                      <Slider
                        aria-label="Konuşmada müzik kısma dB"
                        value={[musicDuckDb]}
                        min={-20}
                        max={-4}
                        step={1}
                        onValueChange={([v]) => setMusicDuckDb(Math.round(v))}
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-0.5">
                  <Label htmlFor="export-captions" className="text-[11px] text-muted-foreground">
                    Sosyal 9:16 videoya altyazı yak (ducking {musicDuckDb} dB)
                  </Label>
                  <Switch
                    id="export-captions"
                    checked={captionsEnabled}
                    disabled={voiceFile === "__none__"}
                    onCheckedChange={setCaptionsEnabled}
                  />
                </div>
                {captionsEnabled && voiceFile !== "__none__" && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/60 px-2.5 py-1.5">
                    <span className="text-[11px] text-muted-foreground">Altyazı Zamanlaması</span>
                    <Select
                      value={captionTiming}
                      onValueChange={(v) => setCaptionTiming(v as "lines" | "transcribe")}
                    >
                      <SelectTrigger aria-label="Altyazı zamanlaması" className="h-7 w-[220px] bg-background text-[11px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="transcribe" disabled={!vsStatus?.asr_installed}>
                          Whisper (Kelime Zamanlı) {vsStatus?.asr_installed ? "· Hazır" : "· Gerekli"}
                        </SelectItem>
                        <SelectItem value="lines">Satır Bazlı (Hızlı)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="flex items-center justify-between pt-0.5">
                  <Label htmlFor="export-beatsync" className="text-[11px] text-muted-foreground">
                    Klip geçişlerini müzik vuruşuna hizala (Beat-Sync · 0 CU)
                  </Label>
                  <Switch
                    id="export-beatsync"
                    checked={beatSync}
                    disabled={musicRef === "__none__"}
                    onCheckedChange={setBeatSync}
                  />
                </div>
              </div>

              <div className="flex gap-2">
                <Button type="button" className="flex-1" disabled={editing || detail.shots.length === 0} onClick={runEdit}>
                  {editing && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                  <span>Kurguyu Oluştur (FFmpeg)</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={stitching || detail.shots.filter((s) => s.output?.url).length < 2}
                  onClick={runStitchChain}
                >
                  {stitching && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                  <span>Klipleri Zincirle</span>
                </Button>
              </div>

              {finalView && finalView.outputs.length > 0 && (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                  <div className="text-xs font-medium text-foreground">Hazır Kurgu Çıktıları</div>
                  {finalView.outputs.map((o) => (
                    <div key={o.file} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-mono tabular-nums text-muted-foreground">
                        {o.target && (
                          <span className="rounded bg-primary/15 px-1.5 py-0.5 font-sans text-[10px] font-medium text-primary">
                            {o.target === "etsy" ? "Etsy (Sessiz)" : "Sosyal"}
                          </span>
                        )}
                        <span>
                          {o.aspect} · {o.width}×{o.height} · {fmtSecs(o.seconds)} · {fmtBytes(o.bytes)}
                        </span>
                      </span>
                      <a
                        href={o.url}
                        download
                        className="inline-flex items-center gap-1 text-foreground underline-offset-4 hover:underline"
                      >
                        <Download className="size-3" aria-hidden="true" />
                        <span>İndir</span>
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </ScrollArea>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
