import { useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Clock,
  Film,
  Loader2,
  Mic,
  PackageCheck,
  Plus,
  Shirt,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  api,
  DELIVERIES,
  deliverySize,
  PHOTO_MODEL_ID,
  ProjectDetail,
  ProjectSummary,
  slugify,
} from "@/api";
import { ExportDialog } from "@/components/ExportDialog";
import { FabricWrapDialog } from "@/components/FabricWrapDialog";
import { NewProjectDialog } from "@/components/NewProjectDialog";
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
import { computeProjectProgress, useStudio } from "@/context/StudioContext";
import { humanizeProjectName } from "@/lib/labels";
import { cn } from "@/lib/utils";

const PHOTO_MOODS = [
  {
    id: "clean_studio",
    label: "Temiz Stüdyo",
    desc: "Düz nötr fon · net ürün dokusu",
    prompt:
      "Clean commercial product photography of <ref_image_0> on a neutral soft warm surface, gentle diffused studio lighting, crisp natural texture, high detail.",
  },
  {
    id: "nordic_room",
    label: "İskandinav Salon",
    desc: "Sıcak ahşap · sabah gün ışığı",
    prompt:
      "Editorial Scandinavian living room lifestyle photo featuring <ref_image_0> in soft morning window sunlight, natural oak furniture, calm authentic home atmosphere.",
  },
  {
    id: "cozy_lifestyle",
    label: "Sıcak Yaşam Tarzı",
    desc: "Samimi ortam · yumuşak derinlik",
    prompt:
      "Warm inviting lifestyle photograph showcasing <ref_image_0> in everyday use, soft golden natural light, shallow depth of field, authentic materials.",
  },
  {
    id: "daylight_flatlay",
    label: "Üstten Gün Işığı",
    desc: "Etsy kapak kadrajı · net detay",
    prompt:
      "Overhead daylight flat-lay photograph of <ref_image_0>, balanced minimalist styling, natural shadows, vivid accurate colors and surface fibers.",
  },
] as const;

const VIDEO_FEELS = [
  {
    id: "dolly_in",
    label: "Yavaş Yakınlaşma",
    desc: "Ürüne zarifçe odaklanan kamera",
    prompt: "Slow smooth cinematic camera push-in focusing on crisp product details in soft natural daylight.",
    needsH3: false,
    realism: false,
  },
  {
    id: "orbit",
    label: "Masa Etrafı Dönüş",
    desc: "Ürünü 3 boyutlu gösteren hareket",
    prompt: "Gentle smooth orbital camera glide around the product on a natural sunlit surface, realistic textures.",
    needsH3: false,
    realism: false,
  },
  {
    id: "human_touch",
    label: "Doğal El Tutuşu",
    desc: "İnsan & el gerçekçiliği açık",
    prompt: "Natural human hands gently presenting the product from <Picture 1> in warm daylight, authentic skin and fabric movement.",
    needsH3: true,
    realism: true,
  },
  {
    id: "voice_audiolock",
    label: "Sesli Tanıtım (AudioLock)",
    desc: "Konuşma / şarkı ile senkron",
    prompt: "Presenter with <Picture 1> speaking naturally to camera with subtle expressive gestures and accurate lip sync.",
    needsH3: true,
    realism: true,
  },
] as const;

export function SimpleHomeView() {
  const {
    projects,
    activeProject,
    openProject,
    refreshProjects,
    models,
    photoModels,
    doctor,
    jobs,
    notify,
  } = useStudio();

  const [newOpen, setNewOpen] = useState(false);

  // Hızlı Tekstil Giydir / Kurgu Diyalogları için seçili proje detayı
  const [fabricOpen, setFabricOpen] = useState(false);
  const [fabricDetail, setFabricDetail] = useState<ProjectDetail | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportDetail, setExportDetail] = useState<ProjectDetail | null>(null);
  const [toolBusy, setToolBusy] = useState<"fabric" | "export" | null>(null);

  // Hızlı Ürün Fotoğrafı Sihirbazı (3 Adım)
  const [quickPhotoOpen, setQuickPhotoOpen] = useState(false);
  const [qpName, setQpName] = useState("");
  const [qpMood, setQpMood] = useState<string>(PHOTO_MOODS[0].id);
  const [qpRatio, setQpRatio] = useState<string>("4:5");
  const [qpFile, setQpFile] = useState<File | null>(null);
  const [qpBusy, setQpBusy] = useState(false);
  const qpFileRef = useRef<HTMLInputElement | null>(null);

  // Hızlı Video / Reels Sihirbazı (3 Adım)
  const [quickVideoOpen, setQuickVideoOpen] = useState(false);
  const [qvName, setQvName] = useState("");
  const [qvFeel, setQvFeel] = useState<string>(VIDEO_FEELS[0].id);
  const [qvRatio, setQvRatio] = useState<string>("9:16");
  const [qvQuality, setQvQuality] = useState<"draft" | "balanced" | "ultra2k">("balanced");
  const [qvImage, setQvImage] = useState<File | null>(null);
  const [qvAudio, setQvAudio] = useState<File | null>(null);
  const [qvBusy, setQvBusy] = useState(false);
  const qvImgRef = useRef<HTMLInputElement | null>(null);
  const qvAudRef = useRef<HTMLInputElement | null>(null);

  const balance = doctor?.colab?.balance;
  const colabConnected = Boolean(doctor?.colab?.logged_in);

  const sortedProjects = [...projects].sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));

  const uniqueSlug = (base: string): string => {
    const clean = slugify(base) || `proje_${Date.now().toString(36).slice(-4)}`;
    if (!projects.some((p) => p.name === clean)) return clean;
    return `${clean}_${Date.now().toString(36).slice(-4)}`;
  };

  const openFabricQuick = async () => {
    setToolBusy("fabric");
    try {
      let target = activeProject || sortedProjects[0]?.name || "";
      if (!target) {
        const created = await api.create({
          name: uniqueSlug("tekstil_studyo"),
          model: PHOTO_MODEL_ID,
          width: 896,
          height: 1120,
          delivery: "etsy_4_5",
        });
        await refreshProjects();
        setFabricDetail(created);
        setFabricOpen(true);
        return;
      }
      const det = await api.project(target);
      setFabricDetail(det);
      setFabricOpen(true);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Tekstil stüdyosu açılamadı.", "error");
    } finally {
      setToolBusy(null);
    }
  };

  const openExportQuick = async (projectName?: string) => {
    const target = projectName || activeProject || sortedProjects[0]?.name || "";
    if (!target) {
      notify("Önce en az bir proje oluşturun veya ürün fotoğrafı çekin.", "info");
      return;
    }
    setToolBusy("export");
    try {
      const det = await api.project(target);
      setExportDetail(det);
      setExportOpen(true);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Teslim merkezi açılamadı.", "error");
    } finally {
      setToolBusy(null);
    }
  };

  const submitQuickPhoto = async () => {
    setQpBusy(true);
    try {
      const projName = uniqueSlug(qpName || "urun_foto");
      const delivery = DELIVERIES.find((d) => d.id === qpRatio) ?? DELIVERIES[0];
      const pm = photoModels.find((m) => m.id === PHOTO_MODEL_ID);
      const mult = pm?.constraints?.dim_multiple ?? 16;
      const [w, h] = mult >= 64 ? delivery.by64 : mult >= 32 ? delivery.by32 : delivery.by16;
      await api.create({
        name: projName,
        model: PHOTO_MODEL_ID,
        width: w,
        height: h,
        delivery: delivery.key,
      });
      let refPath: string | undefined;
      if (qpFile) {
        const up = await api.upload(projName, "references", qpFile);
        refPath = up.path;
      }
      const mood = PHOTO_MOODS.find((m) => m.id === qpMood) ?? PHOTO_MOODS[0];
      const prompt = refPath
        ? mood.prompt
        : mood.prompt.replace(/<ref_image_0>/g, "artisan handcrafted product");
      await api.addPhoto(projName, {
        name: mood.label,
        ...(refPath ? { refs: [refPath] } : {}),
        prompt,
        variant: "distilled",
        megapixels: 1.5,
      });
      await refreshProjects();
      setQuickPhotoOpen(false);
      setQpFile(null);
      setQpName("");
      openProject(projName);
      notify(`"${humanizeProjectName(projName)}" oluşturuldu.`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Fotoğraf projesi oluşturulamadı.", "error");
    } finally {
      setQpBusy(false);
    }
  };

  const submitQuickVideo = async () => {
    setQvBusy(true);
    try {
      const feel = VIDEO_FEELS.find((f) => f.id === qvFeel) ?? VIDEO_FEELS[0];
      const useH3 = Boolean(qvAudio) || feel.needsH3 || qvQuality === "ultra2k";
      const modelId = useH3 ? "minimax_h3" : "ltx25";
      const delivery = DELIVERIES.find((d) => d.id === qvRatio) ?? DELIVERIES[2];
      const mInfo = models.find((m) => m.id === modelId);
      const [w, h] = deliverySize(delivery, mInfo);
      const projName = uniqueSlug(qvName || "urun_reels");

      const h3Components = useH3
        ? [
            "fl2va",
            "ref2va",
            "turbo_4step",
            "turbo_8step",
            "hybrid_unet",
            ...(qvQuality === "ultra2k" ? ["latent_upscaler", "regenerate_2k"] : []),
            ...(feel.realism ? ["realism_people"] : []),
          ]
        : undefined;

      await api.create({
        name: projName,
        model: modelId,
        width: w,
        height: h,
        delivery: delivery.key,
        ...(h3Components ? { components: h3Components } : {}),
      });

      let imgPath: string | undefined;
      if (qvImage) {
        const destKind = useH3 && feel.needsH3 ? "references" : "keyframes";
        const upImg = await api.upload(projName, destKind, qvImage);
        imgPath = upImg.path;
      }
      let audPath: string | undefined;
      if (qvAudio) {
        const upAud = await api.upload(projName, "audio", qvAudio);
        audPath = upAud.path;
      }

      const shotMode = useH3 && feel.needsH3 && imgPath ? "ref" : "i2v";
      const preset = qvQuality === "draft" ? "draft" : qvQuality === "balanced" ? "fast" : "full";
      await api.addShot(projName, {
        name: feel.label,
        mode: shotMode,
        ...(shotMode === "ref" && imgPath ? { ref: imgPath } : imgPath ? { first: imgPath } : {}),
        ...(audPath ? { audio: audPath, audio_lock: useH3 } : {}),
        preset,
        prompt:
          shotMode === "ref"
            ? feel.prompt
            : feel.prompt.replace(/<Picture 1>/g, "the product").trim(),
      });

      await refreshProjects();
      setQuickVideoOpen(false);
      setQvImage(null);
      setQvAudio(null);
      setQvName("");
      openProject(projName);
      notify(`"${humanizeProjectName(projName)}" videosu hazırlandı.`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Video projesi oluşturulamadı.", "error");
    } finally {
      setQvBusy(false);
    }
  };

  return (
    <ScrollArea className="h-full w-full flex-1 bg-background">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-7 px-6 py-7">
        {/* Başlık ve Colab Durumu */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Bugün ne üretmek istiyorsun?
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Basit Mod · Teknik ayrıntılar otomatik ayarlanır.{" "}
              {colabConnected
                ? `Colab hazır${typeof balance === "number" ? ` (${balance.toFixed(1)} CU)` : ""}.`
                : "Yerel 0 CU araçlar kullanıma hazır."}
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => setNewOpen(true)}>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Boş Proje Aç</span>
          </Button>
        </div>

        {/* 4 Büyük Dokunmatik Aksiyon Kartı (Mobil Uygulama Hissi) */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={toolBusy === "fabric"}
            onClick={openFabricQuick}
            className="studio-card-interactive group flex items-start gap-4 rounded-2xl border border-border bg-card p-5 text-left transition-all hover:border-primary/60 hover:bg-accent/40"
          >
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary transition-transform group-hover:scale-105">
              {toolBusy === "fabric" ? (
                <Loader2 className="size-6 animate-spin" />
              ) : (
                <Shirt className="size-6" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-foreground">Tekstil & Ürün Giydir</span>
                <span className="rounded-full bg-status-ready/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-status-ready">
                  0 CU · Anında
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Tasarımını gerçek Printify battaniye, koltuk veya yatak kalıbına 1 saniyede oturt.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setQpName(`urun_foto_${(projects.length + 1).toString()}`);
              setQuickPhotoOpen(true);
            }}
            className="studio-card-interactive group flex items-start gap-4 rounded-2xl border border-border bg-card p-5 text-left transition-all hover:border-primary/60 hover:bg-accent/40"
          >
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary transition-transform group-hover:scale-105">
              <Camera className="size-6" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-foreground">Ürün Fotoğrafı Çek</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  3 Adımda Hazır
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Ürününü yükle, ortam ve kadraj seç; gerisini yapay zekâya bırak.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setQvName(`urun_video_${(projects.length + 1).toString()}`);
              setQuickVideoOpen(true);
            }}
            className="studio-card-interactive group flex items-start gap-4 rounded-2xl border border-border bg-card p-5 text-left transition-all hover:border-primary/60 hover:bg-accent/40"
          >
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary transition-transform group-hover:scale-105">
              <Film className="size-6" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-foreground">Ürün Videosu / Reels Yap</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  Sesli & 2K
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Kamera hareketi, el gerçekçiliği veya ses kilidi (AudioLock) ile akıcı video üret.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={toolBusy === "export"}
            onClick={() => openExportQuick()}
            className="studio-card-interactive group flex items-start gap-4 rounded-2xl border border-border bg-card p-5 text-left transition-all hover:border-primary/60 hover:bg-accent/40"
          >
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary transition-transform group-hover:scale-105">
              {toolBusy === "export" ? (
                <Loader2 className="size-6 animate-spin" />
              ) : (
                <Mic className="size-6" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-foreground">Seslendir, Kurgula & Yayınla</span>
                <span className="rounded-full bg-status-ready/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-status-ready">
                  0 CU · Yerel
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Türkçe ses ekle, müziğe Beat-Sync ile hizala, Etsy & Reels dosyalarını tek tıkla çıkar.
              </p>
            </div>
          </button>
        </div>

        {/* Son Projelerim */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">Son Projelerim ({sortedProjects.length})</h2>
            <span className="text-[11px] text-muted-foreground">Açmak için karta dokunun</span>
          </div>

          {sortedProjects.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/40 py-12 text-center">
              <Sparkles className="size-7 text-muted-foreground/60" />
              <p className="text-sm font-medium text-foreground">Henüz proje yok</p>
              <p className="text-xs text-muted-foreground">
                Yukarıdaki 4 karttan biriyle hemen ilk çalışmanı başlatabilirsin.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {sortedProjects.map((p: ProjectSummary) => {
                const prog = computeProjectProgress(p, jobs);
                const ready = prog.totalUnits > 0 && prog.doneUnits === prog.totalUnits;
                return (
                  <div
                    key={p.name}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-all hover:border-primary/50"
                  >
                    <button
                      type="button"
                      onClick={() => openProject(p.name)}
                      className="flex flex-1 flex-col text-left"
                    >
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
                        {p.thumb ? (
                          <img
                            src={p.thumb}
                            alt=""
                            className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="flex size-full items-center justify-center text-muted-foreground/40">
                            {p.photo_only ? <Camera className="size-8" /> : <Film className="size-8" />}
                          </div>
                        )}
                        <span
                          className={cn(
                            "absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium backdrop-blur-md",
                            ready
                              ? "bg-black/65 text-status-ready"
                              : "bg-black/65 text-white/90",
                          )}
                        >
                          {ready ? (
                            <CheckCircle2 className="size-3" />
                          ) : (
                            <Clock className="size-3" />
                          )}
                          <span>{ready ? "Hazır" : "Stüdyoda"}</span>
                        </span>
                      </div>
                      <div className="flex flex-col gap-1 p-3.5">
                        <div className="truncate text-sm font-semibold text-foreground">
                          {humanizeProjectName(p.name)}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {p.photos ? `${p.photos} fotoğraf` : ""}
                          {p.photos && p.shots ? " · " : ""}
                          {p.shots ? `${p.shots} video` : ""}
                          {!p.photos && !p.shots ? "Yeni proje" : ""}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center justify-between gap-2 border-t border-border/70 px-3.5 py-2">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => openProject(p.name)}
                        className="text-xs"
                      >
                        Düzenle
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="secondary"
                        onClick={() => openExportQuick(p.name)}
                        className="gap-1 text-xs"
                      >
                        <PackageCheck className="size-3" />
                        <span>Teslim Et</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Hızlı Ürün Fotoğrafı Diyaloğu */}
      <Dialog open={quickPhotoOpen} onOpenChange={setQuickPhotoOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ürün Fotoğrafı Çek (Basit Sihirbaz)</DialogTitle>
            <DialogDescription>
              Görselini ve ortamını seç; doğru model ve çözünürlük otomatik hazırlanır.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="qp-name" className="text-xs text-muted-foreground">Proje Adı</Label>
              <Input
                id="qp-name"
                value={qpName}
                onChange={(e) => setQpName(e.target.value)}
                placeholder="Örn: pamuk_battaniye_foto"
                className="h-9 bg-card text-xs"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">1. Ürün / Tasarım Görseli</Label>
              <input
                ref={qpFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => setQpFile(e.target.files?.[0] ?? null)}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => qpFileRef.current?.click()}
                className="h-11 justify-between rounded-xl border-dashed text-xs"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <Upload className="size-4 text-primary" />
                  <span>{qpFile ? qpFile.name : "Bilgisayardan ürün fotoğrafı seç…"}</span>
                </span>
                <span className="text-[11px] text-muted-foreground">{qpFile ? "Değiştir" : "Seç"}</span>
              </Button>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">2. Sahne Atmosferi</Label>
              <div className="grid grid-cols-2 gap-2">
                {PHOTO_MOODS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setQpMood(m.id)}
                    className={cn(
                      "rounded-xl border p-2.5 text-left transition-all",
                      qpMood === m.id
                        ? "border-primary bg-accent ring-1 ring-primary/30"
                        : "border-border bg-card hover:border-input",
                    )}
                  >
                    <div className="text-xs font-semibold text-foreground">{m.label}</div>
                    <div className="text-[10px] text-muted-foreground">{m.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">3. Kadraj</Label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: "4:5", label: "4:5 Etsy" },
                  { id: "1:1", label: "1:1 Kare" },
                  { id: "9:16", label: "9:16 Reels" },
                ].map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setQpRatio(r.id)}
                    className={cn(
                      "rounded-xl border py-2 text-xs font-medium transition-all",
                      qpRatio === r.id
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground",
                    )}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setQuickPhotoOpen(false)}>
              Vazgeç
            </Button>
            <Button type="button" disabled={qpBusy} onClick={submitQuickPhoto}>
              {qpBusy && <Loader2 className="size-3.5 animate-spin" />}
              <span>Stüdyoda Aç</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hızlı Video / Reels Diyaloğu */}
      <Dialog open={quickVideoOpen} onOpenChange={setQuickVideoOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ürün Videosu / Reels Yap (Basit Sihirbaz)</DialogTitle>
            <DialogDescription>
              Görselini (ve istersen konuşma/müzik sesini) seç; motor ve H3 paketleri otomatik seçilir.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="qv-name" className="text-xs text-muted-foreground">Proje Adı</Label>
              <Input
                id="qv-name"
                value={qvName}
                onChange={(e) => setQvName(e.target.value)}
                placeholder="Örn: reels_tanitim"
                className="h-9 bg-card text-xs"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <Label className="text-xs text-muted-foreground">Başlangıç / Ürün Görseli</Label>
                <input
                  ref={qvImgRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => setQvImage(e.target.files?.[0] ?? null)}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => qvImgRef.current?.click()}
                  className="mt-1 h-10 w-full justify-start gap-2 rounded-xl border-dashed text-xs"
                >
                  <Upload className="size-3.5 shrink-0 text-primary" />
                  <span className="truncate">{qvImage ? qvImage.name : "Görsel Seç…"}</span>
                </Button>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Ses / Şarkı (Opsiyonel)</Label>
                <input
                  ref={qvAudRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
                  className="hidden"
                  onChange={(e) => setQvAudio(e.target.files?.[0] ?? null)}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => qvAudRef.current?.click()}
                  className="mt-1 h-10 w-full justify-start gap-2 rounded-xl border-dashed text-xs"
                >
                  <Mic className="size-3.5 shrink-0 text-primary" />
                  <span className="truncate">{qvAudio ? qvAudio.name : "Ses Ekle (.mp3/.wav)"}</span>
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Hareket & Tarz</Label>
              <div className="grid grid-cols-2 gap-2">
                {VIDEO_FEELS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setQvFeel(f.id)}
                    className={cn(
                      "rounded-xl border p-2.5 text-left transition-all",
                      qvFeel === f.id
                        ? "border-primary bg-accent ring-1 ring-primary/30"
                        : "border-border bg-card hover:border-input",
                    )}
                  >
                    <div className="text-xs font-semibold text-foreground">{f.label}</div>
                    <div className="text-[10px] text-muted-foreground">{f.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">Kadraj</Label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: "9:16", label: "9:16" },
                    { id: "4:5", label: "4:5" },
                    { id: "16:9", label: "16:9" },
                  ].map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setQvRatio(r.id)}
                      className={cn(
                        "rounded-lg border py-1.5 font-mono text-xs font-medium",
                        qvRatio === r.id
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground",
                      )}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">Kalite Seviyesi</Label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: "draft", label: "Hızlı" },
                    { id: "balanced", label: "Dengeli" },
                    { id: "ultra2k", label: "2K Ultra" },
                  ].map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setQvQuality(q.id as typeof qvQuality)}
                      className={cn(
                        "rounded-lg border py-1.5 text-[11px] font-medium",
                        qvQuality === q.id
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground",
                      )}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setQuickVideoOpen(false)}>
              Vazgeç
            </Button>
            <Button type="button" disabled={qvBusy} onClick={submitQuickVideo}>
              {qvBusy && <Loader2 className="size-3.5 animate-spin" />}
              <span>Stüdyoda Aç</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <NewProjectDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        models={models}
        onCreated={async (created) => {
          await refreshProjects();
          openProject(created.name);
        }}
      />

      {fabricDetail && (
        <FabricWrapDialog
          open={fabricOpen}
          onOpenChange={setFabricOpen}
          detail={fabricDetail}
          onRendered={(next) => {
            setFabricDetail(next);
            void refreshProjects();
          }}
        />
      )}

      {exportDetail && (
        <ExportDialog
          open={exportOpen}
          onOpenChange={setExportOpen}
          detail={exportDetail}
          initialTab="edit"
          onUpdated={async () => {
            const fresh = await api.project(exportDetail.name);
            setExportDetail(fresh);
            await refreshProjects();
          }}
        />
      )}
    </ScrollArea>
  );
}
