import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Megaphone,
  Puzzle,
  Sparkles,
  Upload,
  Wand2,
} from "lucide-react";
import {
  AdCampaignPreset,
  AdCampaignPreview,
  api,
  LibraryAsset,
  MiniAppSpec,
  ProjectDetail,
  slugify,
  VoiceOption,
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "@/context/StudioContext";
import { cn } from "@/lib/utils";

const PUZZLE_SIZES = [
  { id: "30", label: "30 Parça (Çocuk · 25×20 cm)", handleMatch: "30" },
  { id: "110", label: "110 Parça (25×20 cm)", handleMatch: "110" },
  { id: "252", label: "252 Parça (Aile · 37×28 cm)", handleMatch: "252" },
  { id: "520", label: "520 Parça (53×40 cm)", handleMatch: "520" },
  { id: "1014", label: "1014 Parça (76×51 cm)", handleMatch: "1014" },
  { id: "2000", label: "2000 Parça (Hobi · 97×67 cm)", handleMatch: "2000" },
] as const;

type TabId = "puzzle" | "miniapps" | "ad";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Acik proje varsa dogrudan icine uygular; yoksa yeni proje olusturur. */
  detail?: ProjectDetail | null;
  onApplied?: (projectName: string, nextDetail?: ProjectDetail, target?: { kind: "photo" | "shot"; id?: string }) => void;
};

export function StudioTemplatesDialog({ open, onOpenChange, detail, onApplied }: Props) {
  const { refreshProjects, openProject, notify } = useStudio();
  const [tab, setTab] = useState<TabId>("puzzle");

  // Ortak yeni proje adi (detail yoksa kullanilir)
  const [newProjName, setNewProjName] = useState("iskandinav_vitrin_seti");
  const [newProjModel, setNewProjModel] = useState("qwen_image21");

  // Kutuphane varliklari (Puzzle + Mekan + Karakter secimi icin)
  const [libAssets, setLibAssets] = useState<LibraryAsset[]>([]);
  const [libLoading, setLibLoading] = useState(false);

  // Sekme 1: Puzzle Seti
  const puzzleFileRef = useRef<HTMLInputElement | null>(null);
  const [puzzleArtworkFile, setPuzzleArtworkFile] = useState<File | null>(null);
  const [puzzleArtworkRel, setPuzzleArtworkRel] = useState<string>("");
  const [pieceSize, setPieceSize] = useState<string>("520");
  const [selectedRooms, setSelectedRooms] = useState<string[]>([]);
  const [selectedCharId, setSelectedCharId] = useState<string>("__none__");
  const [puzzleBusy, setPuzzleBusy] = useState(false);

  // Sekme 2: MiniApps (16 Hazir Sablon)
  const [miniCategories, setMiniCategories] = useState<{ id: string; label: string }[]>([]);
  const [miniCat, setMiniCat] = useState("all");
  const [miniApps, setMiniApps] = useState<MiniAppSpec[]>([]);
  const [selectedMini, setSelectedMini] = useState<MiniAppSpec | null>(null);
  const [miniInputs, setMiniInputs] = useState<Record<string, unknown>>({});
  const [miniBusy, setMiniBusy] = useState(false);
  const miniFileRef = useRef<HTMLInputElement | null>(null);
  const miniUploadKeyRef = useRef<string>("");

  // Sekme 3: Reklam Sihirbazi (Click-to-Ad)
  const [adPresets, setAdPresets] = useState<AdCampaignPreset[]>([]);
  const [adVoices, setAdVoices] = useState<VoiceOption[]>([]);
  const [adGoal, setAdGoal] = useState("etsy_listing_15s");
  const [adLang, setAdLang] = useState<"tr" | "en">("tr");
  const [adProductName, setAdProductName] = useState("İskandinav Ahşap Dokulu Aile Puzzle");
  const [adDesc, setAdDesc] = useState("Kalın 2mm Eska karton, mat parlamasız yüzey, huzurlu aile akşamları için özel tasarım.");
  const [adUrl, setAdUrl] = useState("");
  const [adImageRel, setAdImageRel] = useState("");
  const [adPreview, setAdPreview] = useState<AdCampaignPreview | null>(null);
  const [adHook, setAdHook] = useState("");
  const [adSynthVo, setAdSynthVo] = useState(true);
  const [adVoice, setAdVoice] = useState("");
  const [adBusy, setAdBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLibLoading(true);
    Promise.all([
      api.library({}).catch(() => null),
      api.miniapps().catch(() => null),
      api.clickToAdMeta().catch(() => null),
    ])
      .then(([libRes, miniRes, adRes]) => {
        if (libRes) {
          const list = libRes.assets ?? [];
          setLibAssets(list);
          const envs = list.filter((a) => a.category === "environments" && a.ref_count > 0);
          if (selectedRooms.length === 0 && envs.length > 0) {
            setSelectedRooms(envs.slice(0, 2).map((e) => e.id));
          }
        }
        if (miniRes) {
          setMiniCategories(miniRes.categories ?? []);
          setMiniApps(miniRes.apps ?? []);
          if (!selectedMini && miniRes.apps?.[0]) {
            pickMiniApp(miniRes.apps[0]);
          }
        }
        if (adRes) {
          setAdPresets(adRes.presets ?? []);
          setAdVoices(adRes.voices ?? []);
          if (adRes.voices?.[0] && !adVoice) setAdVoice(adRes.voices[0].id);
        }
      })
      .finally(() => setLibLoading(false));
  }, [open]);

  const rooms = useMemo(
    () => libAssets.filter((a) => a.category === "environments" && a.ref_count > 0),
    [libAssets],
  );
  const characters = useMemo(
    () => libAssets.filter((a) => a.category === "characters" && a.ref_count > 0),
    [libAssets],
  );
  const projectImages = useMemo(() => {
    if (!detail) return [];
    return [
      ...(detail.assets.keyframes ?? []),
      ...(detail.assets.references ?? []),
      ...(detail.assets.designs ?? []),
    ];
  }, [detail]);

  const filteredMiniApps = useMemo(
    () => (miniCat === "all" ? miniApps : miniApps.filter((a) => a.category === miniCat)),
    [miniApps, miniCat],
  );

  const pickMiniApp = (app: MiniAppSpec) => {
    setSelectedMini(app);
    const defaults: Record<string, unknown> = {};
    for (const f of app.inputs ?? []) {
      if (f.default !== undefined) defaults[f.key] = f.default;
      else if (f.type === "toggle") defaults[f.key] = false;
      else defaults[f.key] = "";
    }
    setMiniInputs(defaults);
  };

  const ensureTargetProject = async (preferredModel?: string, ratio: "16:9" | "4:5" | "9:16" = "16:9"): Promise<string> => {
    if (detail?.name) return detail.name;
    const clean = slugify(newProjName) || `studyo_${Date.now().toString(36)}`;
    const dims: Record<string, [number, number]> = {
      "16:9": [1344, 768],
      "4:5": [896, 1120],
      "9:16": [768, 1344],
    };
    const [w, h] = dims[ratio];
    const created = await api.create({
      name: clean,
      model: preferredModel || newProjModel,
      width: w,
      height: h,
    });
    await refreshProjects();
    return created.name;
  };

  // --- Sekme 1: Puzzle Tam Vitrin Paketi Kurucu ---
  const handleBuildPuzzlePack = async () => {
    if (!puzzleArtworkFile && !puzzleArtworkRel) {
      notify("Lütfen önce puzzle baskı görselini yükleyin veya seçin.", "error");
      return;
    }
    if (selectedRooms.length === 0) {
      notify("En az bir İskandinav oda seçin.", "error");
      return;
    }
    setPuzzleBusy(true);
    try {
      const targetProj = await ensureTargetProject(newProjModel, "16:9");
      let artRel = puzzleArtworkRel;
      if (puzzleArtworkFile) {
        const up = await api.upload(targetProj, "designs", puzzleArtworkFile);
        artRel = up.path;
      }

      // 1) Parca olcek referansi + Kutu referansi bul ve kopyala
      const sizeMeta = PUZZLE_SIZES.find((s) => s.id === pieceSize) ?? PUZZLE_SIZES[3];
      const scaleAsset = libAssets.find(
        (a) => a.category === "products" && `${a.id} ${a.name}`.toLowerCase().includes(sizeMeta.handleMatch),
      );
      const boxAsset = libAssets.find(
        (a) => a.category === "products" && /kutu|box/i.test(`${a.id} ${a.name}`) && !/tin|teneke/i.test(`${a.id} ${a.name}`),
      );
      let scaleRefRel: string | null = null;
      let boxRefRel: string | null = null;
      let charRefRel: string | null = null;
      let charAnchor = "";

      if (scaleAsset) {
        const r = scaleAsset.references.find((x) => x.slot === "hero_view") ?? scaleAsset.references[0];
        if (r) {
          const c = await api.libraryUseInProject(scaleAsset.id, r.id, targetProj, "references");
          scaleRefRel = c.path;
        }
      }
      if (boxAsset) {
        const r = boxAsset.references.find((x) => x.slot === "box") ?? boxAsset.references[0];
        if (r) {
          const c = await api.libraryUseInProject(boxAsset.id, r.id, targetProj, "references");
          boxRefRel = c.path;
        }
      }
      if (selectedCharId !== "__none__") {
        const ch = characters.find((c) => c.id === selectedCharId);
        if (ch) {
          const r = ch.references.find((x) => x.slot === "face_closeup") ?? ch.references[0];
          if (r) {
            const c = await api.libraryUseInProject(ch.id, r.id, targetProj, "references");
            charRefRel = c.path;
            charAnchor = ch.visual_characteristics?.identity_anchor || ch.name;
          }
        }
      }

      // 2) Secilen her oda icin masa hero + yasam / kutu karelerini olustur
      let firstCreatedId = "";
      for (let i = 0; i < selectedRooms.length; i++) {
        const room = rooms.find((r) => r.id === selectedRooms[i]);
        if (!room) continue;
        const tableRef =
          room.references.find((r) => r.slot === "table_surface") ??
          room.references.find((r) => r.slot === "wide_establishing") ??
          room.references[0];
        if (!tableRef) continue;
        const roomCopied = await api.libraryUseInProject(room.id, tableRef.id, targetProj, "references");

        // Kare A: 45 derece Masa Hero
        const heroRefs = [roomCopied.path, artRel];
        if (scaleRefRel) heroRefs.push(scaleRefRel);
        if (charRefRel && i === 0) heroRefs.push(charRefRel);

        const charClause =
          charRefRel && i === 0
            ? ` Beside the table, the person from <ref_image_${heroRefs.length - 1}> (${charAnchor}) gently places the final jigsaw piece with natural relaxed hands and warm serene expression.`
            : "";

        const p1 = await api.addPhoto(targetProj, {
          name: `${room.name} — ${pieceSize} Parça 45° Hero`,
          refs: heroRefs,
          prompt: `Photorealistic Scandinavian editorial product photograph set inside the exact sunlit room and table surface of <ref_image_0>. Resting naturally on the pale-oak surface is a completed ${sizeMeta.label} jigsaw puzzle displaying the exact artwork of <ref_image_1>${scaleRefRel ? ` with piece size, matte Eska board thickness, and interlocking die-cut geometry matching <ref_image_2>` : ""}.${charClause} Soft directional Nordic window daylight, authentic grounded contact shadows, 50mm editorial lens at f/4, zero text overlays.`,
          megapixels: 1.5,
        });
        if (!firstCreatedId) firstCreatedId = p1.photo.id;

        // Ilk odada ek olarak Kutu + Yasam ve 90° Kusbakisi karelerini de ekle
        if (i === 0) {
          const boxRefs = [roomCopied.path, artRel];
          if (boxRefRel) boxRefs.push(boxRefRel);
          await api.addPhoto(targetProj, {
            name: `${room.name} — Kutu & Hediye Sunumu`,
            refs: boxRefs,
            prompt: `Photorealistic Scandinavian lifestyle gift photograph on the exact table of <ref_image_0>. Partially completed ${sizeMeta.label} jigsaw puzzle showing the artwork of <ref_image_1> beside a clean matte rigid two-piece cardboard puzzle box${boxRefRel ? ` matching the box proportions of <ref_image_2>` : ""} printed with the same artwork on the lid, a few loose interlocking cardboard pieces scattered naturally on the oak wood. Warm Nordic morning sunlight, 85mm commercial lens at f/2.8.`,
            megapixels: 1.5,
          });

          await api.addPhoto(targetProj, {
            name: `85mm Makro — 2mm Eska Parça & Baskı Dokusu`,
            refs: scaleRefRel ? [artRel, scaleRefRel] : [artRel],
            prompt: `Intimate 100mm macro commercial photograph at a 30-degree grazing angle across a completed ${pieceSize}-piece jigsaw puzzle displaying the artwork of <ref_image_0>, revealing crisp matte linen-textured paper finish, 2mm thick blue-gray Eska chipboard bevels, and snug interlocking piece seams${scaleRefRel ? ` matching <ref_image_1>` : ""}. Soft raking window sunlight, shallow depth of field at f/4.`,
            megapixels: 1.5,
          });
        }
      }

      const nextDetail = await api.project(targetProj);
      await refreshProjects();
      notify(`${selectedRooms.length} İskandinav odalı Puzzle Vitrin Seti kuruldu (0 CU).`, "success");
      onOpenChange(false);
      if (onApplied) onApplied(targetProj, nextDetail, { kind: "photo", id: firstCreatedId });
      else openProject(targetProj);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Puzzle seti kurulamadı.", "error");
    } finally {
      setPuzzleBusy(false);
    }
  };

  // --- Sekme 2: MiniApp Uygulayici ---
  const handleApplyMiniApp = async () => {
    if (!selectedMini) return;
    setMiniBusy(true);
    try {
      const targetProj = await ensureTargetProject(
        selectedMini.kind === "shots" ? "ltx25" : newProjModel,
        "16:9",
      );
      const res = await api.miniappApply(targetProj, selectedMini.id, miniInputs);
      await refreshProjects();
      notify(`"${selectedMini.name}" şablonu projeye uygulandı (0 CU).`, "success");
      onOpenChange(false);
      const targetKind = res.applied.created_shots.length > 0 ? "shot" : "photo";
      const targetId = res.applied.created_shots[0] || res.applied.created_photos[0];
      if (onApplied) onApplied(targetProj, res.detail, { kind: targetKind, id: targetId });
      else openProject(targetProj);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Şablon uygulanamadı.", "error");
    } finally {
      setMiniBusy(false);
    }
  };

  const handleMiniFileUpload = async (file: File | undefined) => {
    const key = miniUploadKeyRef.current;
    if (!file || !key) return;
    try {
      const targetProj = await ensureTargetProject(newProjModel, "16:9");
      const up = await api.upload(targetProj, "references", file);
      setMiniInputs((cur) => ({ ...cur, [key]: up.path }));
      notify(`Görsel yüklendi: ${up.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Görsel yüklenemedi.", "error");
    }
  };

  // --- Sekme 3: Click-to-Ad Reklam Sihirbazi ---
  const handlePreviewAd = async () => {
    setAdBusy(true);
    try {
      const res = await api.clickToAdPreview({
        product_name: adProductName,
        description: adDesc,
        url: adUrl.trim() || undefined,
        goal: adGoal,
        lang: adLang,
        product_image: adImageRel || undefined,
      });
      setAdPreview(res.campaign);
      setAdHook(res.campaign.selected_hook || res.campaign.hooks[0]?.id || "");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Reklam önizlemesi hazırlanamadı.", "error");
    } finally {
      setAdBusy(false);
    }
  };

  const handleApplyAd = async () => {
    if (!adPreview) return;
    setAdBusy(true);
    try {
      const ratio = (adPreview.aspect as "9:16" | "4:5" | "16:9") || "9:16";
      const targetProj = await ensureTargetProject("ltx25", ratio);
      const res = await api.clickToAdApply(targetProj, {
        campaign: adPreview,
        selected_hook: adHook || adPreview.selected_hook,
        product_image: adImageRel || undefined,
        synthesize_vo: adSynthVo,
        voice: adVoice || undefined,
        create_overlay: true,
        enable_auto_edit: true,
      });
      await refreshProjects();
      notify(`4 sahnelik reklam projesi ve dış ses hazırlandı (0 CU).`, "success");
      onOpenChange(false);
      if (onApplied) {
        onApplied(targetProj, res.detail, { kind: "shot", id: res.applied.created_shots[0] });
      } else {
        openProject(targetProj);
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Reklam projesi kurulamadı.", "error");
    } finally {
      setAdBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogHeader className="border-b border-border bg-sidebar px-6 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Wand2 className="size-4 text-primary" />
            <span>Stüdyo Başlangıç Sihirbazı & Hazır Şablonlar (0 CU)</span>
          </DialogTitle>
          <DialogDescription>
            Sıfırdan teknik ayar yapmak yerine yapmak istediğiniz çekimi seçin; sahneler, referanslar ve kamera ayarları otomatik kurulsun.
          </DialogDescription>

          {/* Ust Sekmeler */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-1 text-xs">
              <button
                type="button"
                onClick={() => setTab("puzzle")}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-3 font-medium transition-colors",
                  tab === "puzzle" ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Puzzle className="size-3.5" />
                <span>Puzzle & İskandinav Ev Seti</span>
              </button>
              <button
                type="button"
                onClick={() => setTab("miniapps")}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-3 font-medium transition-colors",
                  tab === "miniapps" ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Sparkles className="size-3.5" />
                <span>Hazır Stüdyo Şablonları ({miniApps.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setTab("ad")}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-3 font-medium transition-colors",
                  tab === "ad" ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Megaphone className="size-3.5" />
                <span>Reels / Etsy Reklam Filmi</span>
              </button>
            </div>

            {!detail && (
              <div className="flex items-center gap-2">
                <Label htmlFor="wiz-proj-name" className="text-xs text-muted-foreground">
                  Yeni Proje:
                </Label>
                <Input
                  id="wiz-proj-name"
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  className="h-8 w-44 bg-card text-xs"
                />
              </div>
            )}
          </div>
        </DialogHeader>

        <ScrollArea className="min-h-0 flex-1">
          {libLoading ? (
            <div className="flex items-center justify-center py-20 text-xs text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" />
              Stüdyo şablonları ve kütüphane yükleniyor…
            </div>
          ) : tab === "puzzle" ? (
            <div className="flex flex-col gap-5 p-6">
              {/* Adim 1: Puzzle Gorseli & Parca Sayisi */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
                  <Label className="text-xs font-medium text-foreground">
                    1. Puzzle Baskı Görseli (Artwork)
                  </Label>
                  <input
                    ref={puzzleFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setPuzzleArtworkFile(f);
                    }}
                  />
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => puzzleFileRef.current?.click()}
                      className="flex-1 justify-center"
                    >
                      <Upload className="size-3.5" />
                      <span className="truncate">
                        {puzzleArtworkFile ? puzzleArtworkFile.name : "Bilgisayardan Görsel Seç"}
                      </span>
                    </Button>
                  </div>
                  {projectImages.length > 0 && (
                    <Select value={puzzleArtworkRel} onValueChange={setPuzzleArtworkRel}>
                      <SelectTrigger className="h-8 bg-background text-xs">
                        <SelectValue placeholder="Veya mevcut proje görselinden seç…" />
                      </SelectTrigger>
                      <SelectContent>
                        {projectImages.map((img) => (
                          <SelectItem key={img.path} value={img.path} className="text-xs">
                            {img.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
                  <Label className="text-xs font-medium text-foreground">
                    2. Parça Sayısı & Gerçek Ölçek
                  </Label>
                  <Select value={pieceSize} onValueChange={setPieceSize}>
                    <SelectTrigger className="h-9 bg-background text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PUZZLE_SIZES.map((s) => (
                        <SelectItem key={s.id} value={s.id} className="text-xs">
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!detail && (
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-muted-foreground">Fotoğraf Motoru:</span>
                      <Select value={newProjModel} onValueChange={setNewProjModel}>
                        <SelectTrigger className="h-7 w-48 bg-background text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="qwen_image21" className="text-xs">Qwen-Image 2.1 (BF16)</SelectItem>
                          <SelectItem value="flux3_klein" className="text-xs">FLUX 3 Image Klein</SelectItem>
                          <SelectItem value="flux2_dev" className="text-xs">FLUX.2 dev</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              </div>

              {/* Adim 3: Iskandinav Odalar */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium text-foreground">
                    3. Çekim Yapılacak İskandinav Odaları Seçin ({selectedRooms.length} seçili)
                  </Label>
                  <span className="text-[11px] text-muted-foreground">
                    İlk oda için 45° Hero + Kutu + Makro kurar
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                  {rooms.map((r) => {
                    const active = selectedRooms.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() =>
                          setSelectedRooms((cur) =>
                            cur.includes(r.id) ? cur.filter((x) => x !== r.id) : [...cur, r.id],
                          )
                        }
                        className={cn(
                          "group relative flex flex-col overflow-hidden rounded-lg border text-left transition-all",
                          active
                            ? "border-primary bg-accent shadow-sm"
                            : "border-border bg-card/60 hover:border-input",
                        )}
                      >
                        <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                          {r.thumb_url ? (
                            <img src={r.thumb_url} alt={r.name} className="size-full object-cover" />
                          ) : (
                            <div className="flex size-full items-center justify-center text-muted-foreground">
                              <ImageIcon className="size-4" />
                            </div>
                          )}
                          {active && (
                            <span className="absolute top-1.5 right-1.5 rounded-full bg-primary p-0.5 text-primary-foreground">
                              <CheckCircle2 className="size-3.5" />
                            </span>
                          )}
                        </div>
                        <div className="truncate px-2 py-1.5 text-[11px] font-medium text-foreground">
                          {r.name}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Adim 4: Opsiyonel Karakter */}
              <div className="flex flex-col gap-2">
                <Label className="text-xs font-medium text-foreground">
                  4. Sahneye Aile Karakteri Eklensin mi? (Opsiyonel)
                </Label>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCharId("__none__")}
                    className={cn(
                      "flex h-14 shrink-0 items-center gap-2 rounded-lg border px-3 text-xs font-medium",
                      selectedCharId === "__none__"
                        ? "border-primary bg-accent text-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <span>Sadece Ürün (İnsansız)</span>
                  </button>
                  {characters.map((c) => {
                    const active = selectedCharId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedCharId(c.id)}
                        className={cn(
                          "flex h-14 shrink-0 items-center gap-2 rounded-lg border pr-3 pl-1.5 text-left transition-colors",
                          active
                            ? "border-primary bg-accent text-foreground"
                            : "border-border bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {c.thumb_url && (
                          <img src={c.thumb_url} alt="" className="size-10 rounded object-cover" />
                        )}
                        <span className="max-w-[120px] truncate text-xs font-medium">{c.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : tab === "miniapps" ? (
            <div className="grid grid-cols-1 divide-y divide-border md:grid-cols-[1.25fr_1fr] md:divide-x md:divide-y-0">
              {/* Sol: 16 MiniApp Kart Izgarasi */}
              <div className="flex flex-col gap-3 p-5">
                <div className="flex flex-wrap items-center gap-1">
                  {miniCategories.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setMiniCat(c.id)}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        miniCat === c.id
                          ? "bg-accent text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                <div className="grid max-h-[46vh] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {filteredMiniApps.map((app) => {
                    const active = selectedMini?.id === app.id;
                    return (
                      <button
                        key={app.id}
                        type="button"
                        onClick={() => pickMiniApp(app)}
                        className={cn(
                          "flex flex-col gap-1.5 rounded-xl border p-3 text-left transition-all",
                          active
                            ? "border-primary bg-accent shadow-sm"
                            : "border-border bg-card hover:border-input",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-foreground">{app.name}</span>
                          {app.badge && (
                            <span className="shrink-0 rounded bg-background px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
                              {app.badge}
                            </span>
                          )}
                        </div>
                        <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                          {app.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sag: Secili MiniApp Parametreleri */}
              <div className="flex flex-col gap-3 p-5">
                <input
                  ref={miniFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleMiniFileUpload(e.target.files?.[0])}
                />
                {selectedMini ? (
                  <>
                    <div>
                      <div className="flex items-center gap-2">
                        {selectedMini.kind === "shots" ? (
                          <Film className="size-4 text-primary" />
                        ) : (
                          <Layers className="size-4 text-primary" />
                        )}
                        <h3 className="text-sm font-semibold text-foreground">{selectedMini.name}</h3>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{selectedMini.description}</p>
                    </div>

                    <div className="flex flex-col gap-3 pt-2">
                      {(selectedMini.inputs ?? []).map((f) => (
                        <div key={f.key} className="flex flex-col gap-1.5">
                          <Label className="text-xs text-muted-foreground">
                            {f.label}
                            {f.required ? " *" : ""}
                          </Label>
                          {f.type === "image" ? (
                            <div className="flex items-center gap-1.5">
                              <Select
                                value={String(miniInputs[f.key] || "")}
                                onValueChange={(v) => setMiniInputs((cur) => ({ ...cur, [f.key]: v }))}
                              >
                                <SelectTrigger className="h-8 flex-1 bg-card text-xs">
                                  <SelectValue placeholder="Görsel seçin veya yükleyin…" />
                                </SelectTrigger>
                                <SelectContent>
                                  {Boolean(miniInputs[f.key]) &&
                                    !projectImages.some((p) => p.path === miniInputs[f.key]) && (
                                      <SelectItem value={String(miniInputs[f.key])}>
                                        {String(miniInputs[f.key]).split("/").pop()}
                                      </SelectItem>
                                    )}
                                  {projectImages.map((img) => (
                                    <SelectItem key={img.path} value={img.path} className="text-xs">
                                      {img.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                onClick={() => {
                                  miniUploadKeyRef.current = f.key;
                                  miniFileRef.current?.click();
                                }}
                              >
                                <Upload className="size-3" />
                                <span>Yükle</span>
                              </Button>
                            </div>
                          ) : f.type === "select" && f.options ? (
                            <Select
                              value={String(miniInputs[f.key] ?? f.options[0] ?? "")}
                              onValueChange={(v) => setMiniInputs((cur) => ({ ...cur, [f.key]: v }))}
                            >
                              <SelectTrigger className="h-8 bg-card text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {f.options.map((opt) => (
                                  <SelectItem key={opt} value={opt} className="text-xs">
                                    {opt}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : f.type === "toggle" ? (
                            <Switch
                              checked={Boolean(miniInputs[f.key])}
                              onCheckedChange={(v) => setMiniInputs((cur) => ({ ...cur, [f.key]: v }))}
                            />
                          ) : (
                            <Input
                              type={f.type === "number" ? "number" : "text"}
                              value={String(miniInputs[f.key] ?? "")}
                              onChange={(e) =>
                                setMiniInputs((cur) => ({
                                  ...cur,
                                  [f.key]: f.type === "number" ? Number(e.target.value) : e.target.value,
                                }))
                              }
                              className="h-8 bg-card text-xs"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">Soldan bir şablon seçin.</p>
                )}
              </div>
            </div>
          ) : (
            /* Sekme 3: Reels / Etsy Reklam Sihirbazi */
            <div className="flex flex-col gap-4 p-6">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-muted-foreground">Reklam Formatı</Label>
                  <Select value={adGoal} onValueChange={setAdGoal}>
                    <SelectTrigger className="h-8 bg-card text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {adPresets.map((p) => (
                        <SelectItem key={p.id} value={p.id} className="text-xs">
                          {p.name} ({p.badge})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-muted-foreground">Dil & Seslendirme</Label>
                  <Select value={adLang} onValueChange={(v) => setAdLang(v as "tr" | "en")}>
                    <SelectTrigger className="h-8 bg-card text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="tr" className="text-xs">Türkçe</SelectItem>
                      <SelectItem value="en" className="text-xs">English (Etsy Global)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-muted-foreground">Ürün Bağlantısı (Opsiyonel URL)</Label>
                  <Input
                    value={adUrl}
                    onChange={(e) => setAdUrl(e.target.value)}
                    placeholder="https://etsy.com/listing/…"
                    className="h-8 bg-card text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-muted-foreground">Ürün Adı</Label>
                  <Input
                    value={adProductName}
                    onChange={(e) => setAdProductName(e.target.value)}
                    className="h-8 bg-card text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-muted-foreground">Ürün Görseli (Opsiyonel)</Label>
                  <Select value={adImageRel || "__none__"} onValueChange={(v) => setAdImageRel(v === "__none__" ? "" : v)}>
                    <SelectTrigger className="h-8 bg-card text-xs">
                      <SelectValue placeholder="Seçilmedi" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__" className="text-xs">Seçilmedi</SelectItem>
                      {projectImages.map((img) => (
                        <SelectItem key={img.path} value={img.path} className="text-xs">
                          {img.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">Öne Çıkan Özellikler</Label>
                <Textarea
                  value={adDesc}
                  onChange={(e) => setAdDesc(e.target.value)}
                  className="min-h-16 bg-card text-xs"
                />
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 text-xs">
                  <div className="flex items-center gap-2">
                    <Switch checked={adSynthVo} onCheckedChange={setAdSynthVo} />
                    <span>0 CU Dış Ses (TTS) Üret</span>
                  </div>
                  {adSynthVo && adVoices.length > 0 && (
                    <Select value={adVoice} onValueChange={setAdVoice}>
                      <SelectTrigger className="h-7 w-48 bg-card text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {adVoices.map((v) => (
                          <SelectItem key={v.id} value={v.id} className="text-xs">
                            {v.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                <Button type="button" size="sm" variant="secondary" disabled={adBusy} onClick={handlePreviewAd}>
                  {adBusy && <Loader2 className="size-3.5 animate-spin" />}
                  <span>Senaryo & Kancaları Hazırla (0 CU)</span>
                </Button>
              </div>

              {adPreview && (
                <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 text-xs">
                  <div className="font-medium text-foreground">Açılış Kancası (Hook) Seçin:</div>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                    {adPreview.hooks.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => setAdHook(h.id)}
                        className={cn(
                          "flex flex-col gap-1 rounded-lg border p-2.5 text-left",
                          adHook === h.id ? "border-primary bg-accent" : "border-border bg-background",
                        )}
                      >
                        <span className="font-semibold text-foreground">{h.label}</span>
                        <span className="text-[11px] text-muted-foreground">"{h.text}"</span>
                      </button>
                    ))}
                  </div>
                  <div className="border-t border-border pt-2 font-mono text-[11px] text-muted-foreground">
                    4 Sahne Storyboard ({adPreview.shots.map((s) => s.name).join(" → ")})
                  </div>
                </div>
              )}
            </div>
          )}
        </ScrollArea>

        <DialogFooter className="border-t border-border bg-sidebar px-6 py-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Vazgeç
          </Button>
          {tab === "puzzle" ? (
            <Button type="button" disabled={puzzleBusy} onClick={handleBuildPuzzlePack}>
              {puzzleBusy && <Loader2 className="size-3.5 animate-spin" />}
              <span>Vitrin Setini Kur (0 CU)</span>
            </Button>
          ) : tab === "miniapps" ? (
            <Button type="button" disabled={miniBusy || !selectedMini} onClick={handleApplyMiniApp}>
              {miniBusy && <Loader2 className="size-3.5 animate-spin" />}
              <span>Şablonu Uygula (0 CU)</span>
            </Button>
          ) : (
            <Button type="button" disabled={adBusy || !adPreview} onClick={handleApplyAd}>
              {adBusy && <Loader2 className="size-3.5 animate-spin" />}
              <span>Reklam Projesini Kur (0 CU)</span>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
