import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  ExternalLink,
  FolderOpen,
  HardDrive,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  Accounts,
  AIConfig,
  AIProviderId,
  AIStatus,
  api,
  BreezeTtsStatus,
  ClaudeStatus,
  LoginSnap,
  OptimizationConfig,
  OptimizationMode,
  OptimizationPayload,
  Settings,
  SystemAuditReport,
} from "@/api";
import { Button } from "@/components/ui/button";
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
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useStudio } from "@/context/StudioContext";
import { cn } from "@/lib/utils";

const GPU_OPTIONS = [
  { id: "T4", label: "T4 (16 GB · Ekonomik / 3D)" },
  { id: "L4", label: "L4 (24 GB · Taslak & Hızlı)" },
  { id: "A100", label: "A100 (40/80 GB · Tam Kalite)" },
  { id: "G4", label: "G4 (96 GB Blackwell · A100 Alternatifi)" },
];

const FALLBACK_GPU_OPTIONS = [
  { id: "none", label: "Kapalı (Yalnız seçili kart)" },
  { id: "G4", label: "G4 (96 GB Blackwell · Önerilen)" },
  { id: "A100", label: "A100 (40/80 GB)" },
  { id: "L4", label: "L4 (24 GB · Ekonomik)" },
];

const CONCURRENT_SESSION_OPTIONS = [
  { id: "1", label: "1 Oturum (Sıralı · Standart)" },
  { id: "2", label: "2 Oturum (Paralel · A100/G4 + L4)" },
  { id: "3", label: "3 Oturum (Paralel · Yüksek Kapasite)" },
];

const OPT_FLAGS: { key: keyof OptimizationConfig; label: string; desc: string }[] = [
  { key: "hardware_fast_flags", label: "Donanım Hız Bayrakları (TF32 / cuDNN)", desc: "A100/G4/L4 kartlarda kayıpsız matris hızlandırma." },
  { key: "sage_attention", label: "SageAttention", desc: "Video dikkat katmanlarını kalite kaybı olmadan hızlandırır." },
  { key: "regional_compile", label: "Regional torch.compile", desc: "Toplu üretimde tekrar eden blokları derleyerek hızlandırır." },
  { key: "batch_sort", label: "Akıllı Grup Sıralama", desc: "Aynı çözünürlükteki kareleri peş peşe işleyerek yeniden yüklemeyi önler." },
  { key: "parallel_bootstrap", label: "Paralel Ortam Hazırlığı", desc: "Model indirme ve bağımlılık kurulumunu eşzamanlı çalıştırır." },
  { key: "seedvr2_dynamic_vram", label: "SeedVR2 Dinamik VRAM", desc: "4K büyütme sırasında bellek taşmasını önler." },
  { key: "sam2_autocast", label: "SAM2 Otomatik Hassasiyet", desc: "Nesne maskelemeyi daha düşük VRAM ile hızlandırır." },
  { key: "nvenc_encode", label: "NVENC Donanım Kodlama", desc: "Video kaydında GPU kodlayıcı kullanır." },
  { key: "blender_adaptive", label: "Blender Uyarlanabilir Örnekleme", desc: "Cycles render süresini kayıpsız kısaltır." },
  { key: "lora_cache_io", label: "LoRA Önbellek", desc: "Aynı oturumda LoRA ağırlıklarını diskten tekrar okumaz." },
];

const NAV: { id: "gpu" | "accounts" | "ai" | "workspace"; label: string; icon: typeof Cpu }[] = [
  { id: "gpu", label: "GPU ve Modeller", icon: Cpu },
  { id: "accounts", label: "Bağlı Hesaplar", icon: KeyRound },
  { id: "ai", label: "Yapay Zeka (AI)", icon: Sparkles },
  { id: "workspace", label: "Çalışma Alanı", icon: HardDrive },
];

export function SettingsView() {
  const {
    settingsTab,
    setSettingsTab,
    doctor,
    refreshDoctor,
    refreshAiStatus,
    refreshSettings,
    notify,
  } = useStudio();

  const [settings, setSettings] = useState<Settings | null>(null);
  const [vsStatus, setVsStatus] = useState<{ running: boolean; reason?: string | null } | null>(null);
  const [breezeStatus, setBreezeStatus] = useState<BreezeTtsStatus | null>(null);
  const [breezeBusy, setBreezeBusy] = useState(false);
  const [optPayload, setOptPayload] = useState<OptimizationPayload | null>(null);
  const [accounts, setAccounts] = useState<Accounts | null>(null);
  const [claudeStatus, setClaudeStatus] = useState<ClaudeStatus | null>(null);
  const [claudeConnecting, setClaudeConnecting] = useState(false);
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [flagsOpen, setFlagsOpen] = useState(false);
  const [loginSnap, setLoginSnap] = useState<LoginSnap | null>(null);
  const [colabCode, setColabCode] = useState("");
  const [hfToken, setHfToken] = useState("");
  const [aiKeys, setAiKeys] = useState<Record<string, string>>({});
  const [aiTesting, setAiTesting] = useState(false);
  const [audit, setAudit] = useState<SystemAuditReport | null>(null);
  const [auditing, setAuditing] = useState(false);
  const pollRef = useRef<number | null>(null);

  const stopLoginPoll = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => () => stopLoginPoll(), [stopLoginPoll]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, oRes] = await Promise.all([api.settings(), api.optimization()]);
      setSettings(sRes.settings);
      setOptPayload(oRes);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Ayarlar yüklenemedi.", "error");
    } finally {
      setLoading(false);
    }

    api.aiStatus(false).then(setAiStatus).catch(() => undefined);
    api.claude(false).then(setClaudeStatus).catch(() => undefined);
    api.voVoices().then((r) => {
      setVsStatus(r.voicestudio ?? null);
      setBreezeStatus(r.breeze_tts ?? null);
    }).catch(() => undefined);
    api
      .accounts(false)
      .then((acc) => {
        setAccounts(acc);
        if (acc.colab?.login) setLoginSnap(acc.colab.login);
      })
      .catch(() => undefined);
  }, [notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const saveModelSettings = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const res = await api.saveSettings({
        photo_gpu: settings.photo_gpu,
        photo_draft_gpu: settings.photo_draft_gpu,
        generate_gpu: settings.generate_gpu,
        render_gpu: settings.render_gpu,
        fallback_gpu: settings.fallback_gpu ?? null,
        max_concurrent_sessions: settings.max_concurrent_sessions ?? 1,
        max_cu_per_job: settings.max_cu_per_job,
        keep_session_min: settings.keep_session_min,
        wait_capacity_min: settings.wait_capacity_min,
      });
      setSettings(res.settings);
      await refreshSettings();
      if (optPayload) {
        const nextOpt = await api.saveOptimization({ optimization: optPayload.optimization });
        setOptPayload(nextOpt);
      }
      notify("GPU ve model optimizasyon ayarları kaydedildi.", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Kaydedilemedi.", "error");
    } finally {
      setSaving(false);
    }
  };

  const startColabLogin = async () => {
    stopLoginPoll();
    try {
      const snap = await api.colabLogin();
      setLoginSnap(snap);
      if (snap.url) await api.openUrl(snap.url);
      pollRef.current = window.setInterval(async () => {
        try {
          const cur = await api.colabLoginState();
          setLoginSnap(cur);
          if (cur.url && !snap.url) await api.openUrl(cur.url);
          if (cur.state === "done") {
            stopLoginPoll();
            setAccounts(await api.accounts(true));
            await refreshDoctor(true);
            notify("Google Colab hesabı bağlandı.", "success");
          } else if (cur.state === "failed" || cur.state === "cancelled") {
            stopLoginPoll();
            if (cur.error) notify(cur.error, "error");
          }
        } catch {
          stopLoginPoll();
        }
      }, 1500);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Colab girişi başlatılamadı.", "error");
    }
  };

  const submitColabCode = async () => {
    if (!colabCode.trim()) return;
    try {
      const snap = await api.colabLoginCode(colabCode.trim());
      setLoginSnap(snap);
      setColabCode("");
      if (snap.state === "done") {
        stopLoginPoll();
        setAccounts(await api.accounts(true));
        await refreshDoctor(true);
        notify("Colab hesabı bağlandı.", "success");
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Kod doğrulanamadı.", "error");
    }
  };

  const cancelColabLogin = async () => {
    stopLoginPoll();
    try {
      const snap = await api.colabLoginCancel();
      setLoginSnap(snap);
    } catch {
      /* ignore */
    }
  };

  const handleClaudeConnect = async () => {
    setClaudeConnecting(true);
    try {
      const st = await api.claudeConnect();
      setClaudeStatus(st);
      notify("Claude Code MCP sunucusu ve yetenek dosyası bağlandı.", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Claude Code bağlanamadı.", "error");
    } finally {
      setClaudeConnecting(false);
    }
  };

  const saveAiConfig = async (patch: Partial<AIConfig>) => {
    try {
      const res = await api.aiConfigSave(patch);
      setAiStatus(res.status);
      await refreshAiStatus();
      notify("Yapay zeka yapılandırması güncellendi.", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "AI ayarı kaydedilemedi.", "error");
    }
  };

  const saveAiKey = async (provider: AIProviderId) => {
    const key = (aiKeys[provider] || "").trim();
    if (!key) return;
    try {
      await api.aiKeySet(provider, key, false);
      setAiKeys((cur) => ({ ...cur, [provider]: "" }));
      const st = await api.aiStatus(false);
      setAiStatus(st);
      await refreshAiStatus();
      notify(`${provider} anahtarı işletim sistemi anahtarlığına kaydedildi.`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Anahtar kaydedilemedi.", "error");
    }
  };

  const testAi = async () => {
    setAiTesting(true);
    try {
      const res = await api.aiTest();
      notify(`Bağlantı başarılı: ${res.provider} / ${res.model} (${res.latency_ms ?? 0} ms)`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "AI bağlantı testi başarısız.", "error");
    } finally {
      setAiTesting(false);
    }
  };

  const saveWorkspaceSettings = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const res = await api.saveSettings({
        library_dir: settings.library_dir || null,
        voicestudio_url: settings.voicestudio_url || null,
        breeze_tts_url: settings.breeze_tts_url || null,
        drive_backup: settings.drive_backup,
        brand: settings.brand,
      });
      setSettings(res.settings);
      await refreshSettings();
      notify("Çalışma alanı ve marka ayarları kaydedildi.", "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Kaydedilemedi.", "error");
    } finally {
      setSaving(false);
    }
  };

  const runAudit = async () => {
    setAuditing(true);
    try {
      setAudit(await api.systemAudit());
    } catch (e) {
      notify(e instanceof Error ? e.message : "Sistem denetimi başarısız.", "error");
    } finally {
      setAuditing(false);
    }
  };

  const activeAiProvider = aiStatus?.providers.find((p) => p.id === aiStatus.config.provider);
  const visionAiProvider = aiStatus?.providers.find((p) => p.id === aiStatus.config.vision_provider);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Sol Ayarlar Navigasyonu */}
      <aside
        aria-label="Ayar kategorileri"
        className="flex h-full w-56 shrink-0 flex-col border-r border-border bg-sidebar p-2"
      >
        <div className="px-2.5 py-2">
          <h1 className="text-sm font-medium text-foreground">Ayarlar</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">Model, GPU ve hesaplar</p>
        </div>
        <nav aria-label="Ayar sekmeleri" className="mt-1 flex flex-col gap-0.5">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = settingsTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setSettingsTab(item.id)}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors",
                  active
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Sağ İçerik Alanı */}
      <ScrollArea className="min-h-0 flex-1 bg-background">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-6">
          {loading || !settings ? (
            <div className="flex items-center gap-2 py-12 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span>Ayarlar yükleniyor…</span>
            </div>
          ) : settingsTab === "gpu" ? (
            <>
              <div>
                <h2 className="text-base font-medium text-foreground">GPU ve Model Optimizasyonu</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Her üretim aşaması için kullanılacak Colab GPU sınıfını, kredi sınırlarını ve
                  kayıpsız hızlandırma modunu belirleyin.
                </p>
              </div>

              {/* GPU Seçimleri */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-photo-gpu">Fotoğraf GPU (FLUX / Qwen)</Label>
                  <Select
                    value={settings.photo_gpu || "A100"}
                    onValueChange={(v) => setSettings({ ...settings, photo_gpu: v })}
                  >
                    <SelectTrigger id="set-photo-gpu" className="w-full bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GPU_OPTIONS.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-draft-gpu">Taslak Fotoğraf GPU</Label>
                  <Select
                    value={settings.photo_draft_gpu || "L4"}
                    onValueChange={(v) => setSettings({ ...settings, photo_draft_gpu: v })}
                  >
                    <SelectTrigger id="set-draft-gpu" className="w-full bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GPU_OPTIONS.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-video-gpu">Video GPU (H3 / LTX-2.5 / Wan 2.2)</Label>
                  <Select
                    value={settings.generate_gpu}
                    onValueChange={(v) => setSettings({ ...settings, generate_gpu: v })}
                  >
                    <SelectTrigger id="set-video-gpu" className="w-full bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GPU_OPTIONS.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-render-gpu">3D Blender Render GPU</Label>
                  <Select
                    value={settings.render_gpu}
                    onValueChange={(v) => setSettings({ ...settings, render_gpu: v })}
                  >
                    <SelectTrigger id="set-render-gpu" className="w-full bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GPU_OPTIONS.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex min-w-0 flex-col gap-1.5">
                  <Label htmlFor="set-fallback-gpu">Yedek GPU (Yoğunlukta Otomatik Geçiş)</Label>
                  <Select
                    value={settings.fallback_gpu || "none"}
                    onValueChange={(v) =>
                      setSettings({ ...settings, fallback_gpu: v === "none" ? null : v })
                    }
                  >
                    <SelectTrigger id="set-fallback-gpu" className="w-full min-w-0 bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FALLBACK_GPU_OPTIONS.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="text-[11px] text-muted-foreground">
                    Seçili kart (örn. A100) yoğunluktan bağlanamazsa otomatik yedek karta (G4 · 96 GB) geçer.
                  </span>
                </div>

                <div className="flex min-w-0 flex-col gap-1.5">
                  <Label htmlFor="set-max-concurrent">Eşzamanlı Colab Oturumu (1–3)</Label>
                  <Select
                    value={String(settings.max_concurrent_sessions ?? 1)}
                    onValueChange={(v) =>
                      setSettings({ ...settings, max_concurrent_sessions: Number(v) || 1 })
                    }
                  >
                    <SelectTrigger id="set-max-concurrent" className="w-full min-w-0 bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CONCURRENT_SESSION_OPTIONS.map((opt) => (
                        <SelectItem key={opt.id} value={opt.id}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="text-[11px] text-muted-foreground">
                    Farklı projeleri ayrı GPU&apos;larda paralel yürütür (örn. A100/G4 + L4); aynı proje çakışmadan sırayla işlenir.
                  </span>
                </div>
              </div>

              {/* Kredi ve Oturum Koruma */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-max-cu">İş Başı Kredi Limiti (CU)</Label>
                  <Input
                    id="set-max-cu"
                    type="number"
                    min={0}
                    max={500}
                    value={settings.max_cu_per_job}
                    onChange={(e) =>
                      setSettings({ ...settings, max_cu_per_job: Number(e.target.value) || 0 })
                    }
                    className="bg-card font-mono tabular-nums"
                  />
                  <span className="text-[11px] text-muted-foreground">0 = sınırsız</span>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-keep-min">Boşta Bekleme (dk)</Label>
                  <Input
                    id="set-keep-min"
                    type="number"
                    min={0}
                    max={15}
                    value={settings.keep_session_min}
                    onChange={(e) =>
                      setSettings({ ...settings, keep_session_min: Number(e.target.value) || 0 })
                    }
                    className="bg-card font-mono tabular-nums"
                  />
                  <span className="text-[11px] text-muted-foreground">0 = bitince hemen kapat</span>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-wait-min">GPU Kapasite Bekleme (dk)</Label>
                  <Input
                    id="set-wait-min"
                    type="number"
                    min={0}
                    max={180}
                    value={settings.wait_capacity_min}
                    onChange={(e) =>
                      setSettings({ ...settings, wait_capacity_min: Number(e.target.value) || 0 })
                    }
                    className="bg-card font-mono tabular-nums"
                  />
                </div>
              </div>

              <Separator />

              {/* Kayıpsız Optimizasyon Modu */}
              {optPayload && (
                <div className="flex flex-col gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-foreground">Kayıpsız Hızlandırma Profili</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Çıktı kalitesini düşürmeden VRAM ve CU tüketimini optimize eder.
                    </p>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {(["pure", "smart", "draft"] as OptimizationMode[]).map((modeId) => {
                      const meta = optPayload.modes[modeId];
                      if (!meta) return null;
                      const active = optPayload.optimization.mode === modeId;
                      return (
                        <button
                          key={modeId}
                          type="button"
                          onClick={() =>
                            setOptPayload({
                              ...optPayload,
                              optimization: { ...optPayload.optimization, mode: modeId },
                            })
                          }
                          className={cn(
                            "flex flex-col gap-1 rounded-lg border p-3 text-left transition-colors",
                            active
                              ? "border-primary bg-card"
                              : "border-border bg-card/40 hover:bg-card",
                          )}
                        >
                          <div className="text-xs font-medium text-foreground">{meta.label}</div>
                          <div className="text-[11px] leading-snug text-muted-foreground">
                            {meta.short}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div>
                    <button
                      type="button"
                      aria-expanded={flagsOpen}
                      onClick={() => setFlagsOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                      {flagsOpen ? (
                        <ChevronDown className="size-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      )}
                      <span>Gelişmiş motor bayrakları ({OPT_FLAGS.length})</span>
                    </button>

                    {flagsOpen && (
                      <div className="mt-3 flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
                        {OPT_FLAGS.map((f) => (
                          <div key={f.key} className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                            <div>
                              <Label htmlFor={`opt-${f.key}`} className="text-xs text-foreground">
                                {f.label}
                              </Label>
                              <p className="text-[11px] text-muted-foreground">{f.desc}</p>
                            </div>
                            <Switch
                              id={`opt-${f.key}`}
                              checked={Boolean(optPayload.optimization[f.key])}
                              onCheckedChange={(v) =>
                                setOptPayload({
                                  ...optPayload,
                                  optimization: { ...optPayload.optimization, [f.key]: v },
                                })
                              }
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <Button type="button" disabled={saving} onClick={saveModelSettings}>
                  {saving ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="size-3.5" aria-hidden="true" />
                  )}
                  <span>Model Ayarlarını Kaydet</span>
                </Button>
              </div>
            </>
          ) : settingsTab === "accounts" ? (
            <>
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-medium text-foreground">Bağlı Hesaplar</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Tüm API anahtarları yalnızca işletim sistemi anahtarlığında (Keychain / Credential Manager) saklanır.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    setAccounts(await api.accounts(true));
                    setClaudeStatus(await api.claude(true));
                    await refreshDoctor(true);
                  }}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  <span>Durumu Yenile</span>
                </Button>
              </div>

              {/* Google Colab */}
              {(() => {
                const colabInfo = accounts?.colab ?? doctor?.colab;
                const colabLoggedIn = Boolean(colabInfo?.logged_in);
                const lstate = loginSnap?.state;
                return (
                  <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-medium text-foreground">Google Colab</h3>
                        <p className="text-xs text-muted-foreground">
                          {colabLoggedIn
                            ? `Bağlı · Bakiye: ${typeof colabInfo?.balance === "number" ? colabInfo.balance.toFixed(2) : "-"} CU`
                            : lstate === "starting" || lstate === "verifying"
                              ? "Giriş bağlantısı bekleniyor…"
                              : !accounts && !doctor
                                ? "Hesap durumu kontrol ediliyor…"
                                : "GPU üretimi için Colab hesabınızı bağlayın."}
                        </p>
                      </div>
                      {colabLoggedIn ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={async () => {
                            await api.colabLogout();
                            setAccounts(await api.accounts(true));
                            await refreshDoctor(true);
                            notify("Colab bağlantısı kaldırıldı.", "info");
                          }}
                        >
                          Çıkış Yap
                        </Button>
                      ) : lstate === "starting" || lstate === "need_code" || lstate === "verifying" ? (
                        <Button type="button" variant="ghost" size="sm" onClick={cancelColabLogin}>
                          İptal
                        </Button>
                      ) : (
                        <Button type="button" size="sm" onClick={startColabLogin}>
                          Colab Bağla
                        </Button>
                      )}
                    </div>

                    {lstate === "need_code" && (
                      <div className="flex flex-col gap-2 border-t border-border pt-3">
                        {loginSnap?.url && (
                          <button
                            type="button"
                            onClick={() => api.openUrl(loginSnap.url!)}
                            className="inline-flex items-center gap-1 self-start text-[11px] text-muted-foreground underline hover:text-foreground"
                          >
                            <span>Giriş sayfasını tarayıcıda tekrar aç</span>
                            <ExternalLink className="size-3" aria-hidden="true" />
                          </button>
                        )}
                        <div className="flex gap-2">
                          <Input
                            aria-label="Colab doğrulama kodu"
                            value={colabCode}
                            onChange={(e) => setColabCode(e.target.value)}
                            placeholder="Tarayıcıdan kopyalanan doğrulama kodunu yapıştırın"
                            className="bg-background font-mono text-xs"
                          />
                          <Button type="button" size="sm" onClick={submitColabCode}>
                            Onayla
                          </Button>
                        </div>
                      </div>
                    )}
                  </section>
                );
              })()}

              {/* Hugging Face */}
              <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-medium text-foreground">Hugging Face</h3>
                    <p className="text-xs text-muted-foreground">
                      {accounts?.hf?.connected
                        ? `Bağlı: ${accounts.hf.name || accounts.hf.token_name || "Token aktif"}`
                        : "FLUX ve LTX gibi kapılı (gated) modeller için gerekli."}
                    </p>
                  </div>
                  {accounts?.hf?.connected && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        await api.hfClear();
                        setAccounts(await api.accounts(true));
                        notify("Hugging Face anahtarı silindi.", "info");
                      }}
                    >
                      Kaldır
                    </Button>
                  )}
                </div>

                <div className="flex gap-2">
                  <Input
                    type="password"
                    aria-label="Hugging Face token"
                    value={hfToken}
                    onChange={(e) => setHfToken(e.target.value)}
                    placeholder="hf_..."
                    className="bg-background font-mono text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={!hfToken.trim()}
                    onClick={async () => {
                      try {
                        await api.hfConnect(hfToken.trim());
                        setHfToken("");
                        setAccounts(await api.accounts(true));
                        notify("Hugging Face bağlandı.", "success");
                      } catch (e) {
                        notify(e instanceof Error ? e.message : "Token geçersiz.", "error");
                      }
                    }}
                  >
                    Kaydet
                  </Button>
                </div>

                {(accounts?.hf?.repos?.length ?? 0) > 0 && (
                  <div className="flex flex-col gap-1 border-t border-border pt-2.5 text-xs">
                    {accounts?.hf?.repos.map((r) => (
                      <div key={r.repo} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-mono text-[11px]">
                          {r.ok ? (
                            <CheckCircle2 className="size-3.5 text-status-ready" aria-hidden="true" />
                          ) : (
                            <XCircle className="size-3.5 text-status-error" aria-hidden="true" />
                          )}
                          <span>{r.repo}</span>
                        </span>
                        {!r.ok && (
                          <button
                            type="button"
                            onClick={() => api.openUrl(r.url)}
                            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                          >
                            <span>İzin al</span>
                            <ExternalLink className="size-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Claude Code MCP Bağlantısı */}
              <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                      <Terminal className="size-3.5" aria-hidden="true" />
                      <span>Claude Code MCP Bağlantısı</span>
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {claudeStatus?.registered
                        ? `Bağlı · MCP sunucusu (${claudeStatus.mcp_name}) ve proje yeteneği aktif.`
                        : claudeStatus?.found
                          ? "Claude Code bulundu; tek tıkla 61 read/authoring aracını bağlayın."
                          : "Claude Code CLI bulunamadı (isteğe bağlı)."}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={claudeStatus?.registered ? "outline" : "default"}
                    disabled={claudeConnecting || !claudeStatus?.found}
                    onClick={handleClaudeConnect}
                  >
                    {claudeConnecting && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                    <span>{claudeStatus?.registered ? "Yeniden Bağla" : "Claude'a Bağla"}</span>
                  </Button>
                </div>
              </section>
            </>
          ) : settingsTab === "ai" && aiStatus ? (
            <>
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-medium text-foreground">Yapay Zeka Yönetmeni</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Prompt geliştirme, görsel kalite kontrolü (Vision QC) ve sohbet asistanı modeli.
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" disabled={aiTesting} onClick={testAi}>
                  {aiTesting && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                  <span>Bağlantıyı Test Et</span>
                </Button>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-provider">Metin / Prompt Sağlayıcısı</Label>
                  <Select
                    value={aiStatus.config.provider}
                    onValueChange={(v) => {
                      const prov = aiStatus.providers.find((p) => p.id === v);
                      saveAiConfig({
                        provider: v as AIProviderId,
                        model: prov?.default_model || aiStatus.config.model,
                      });
                    }}
                  >
                    <SelectTrigger id="ai-provider" className="w-full bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {aiStatus.providers.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-model">Metin Modeli</Label>
                  <Select
                    value={aiStatus.config.model}
                    onValueChange={(v) => saveAiConfig({ model: v })}
                  >
                    <SelectTrigger id="ai-model" className="w-full bg-card font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(activeAiProvider?.models ?? []).map((m) => (
                        <SelectItem key={m.id} value={m.id} className="font-mono text-xs">
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-vision-prov">Görsel QC (Vision) Sağlayıcısı</Label>
                  <Select
                    value={aiStatus.config.vision_provider}
                    onValueChange={(v) => {
                      const prov = aiStatus.providers.find((p) => p.id === v);
                      saveAiConfig({
                        vision_provider: v as AIProviderId,
                        vision_model: prov?.default_vision_model || aiStatus.config.vision_model,
                      });
                    }}
                  >
                    <SelectTrigger id="ai-vision-prov" className="w-full bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {aiStatus.providers
                        .filter((p) => p.supports_vision)
                        .map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.label}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ai-vision-model">Görsel QC Modeli</Label>
                  <Select
                    value={aiStatus.config.vision_model}
                    onValueChange={(v) => saveAiConfig({ vision_model: v })}
                  >
                    <SelectTrigger id="ai-vision-model" className="w-full bg-card font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(visionAiProvider?.models ?? [])
                        .filter((m) => m.vision)
                        .map((m) => (
                          <SelectItem key={m.id} value={m.id} className="font-mono text-xs">
                            {m.label}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border bg-card px-4 py-3">
                <div>
                  <Label htmlFor="ai-auto-lint" className="text-xs font-medium text-foreground">
                    Otomatik Prompt Denetimi (Lint)
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    AI çıktılarında eksik referans etiketi veya kalite sıfatı uyarılarını kontrol eder.
                  </p>
                </div>
                <Switch
                  id="ai-auto-lint"
                  checked={aiStatus.config.auto_lint}
                  onCheckedChange={(v) => saveAiConfig({ auto_lint: v })}
                />
              </div>

              {/* Sağlayıcı Anahtarları */}
              <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                <h3 className="text-sm font-medium text-foreground">API Anahtarları (İşletim Sistemi Anahtarlığı)</h3>
                {aiStatus.providers.map((p) => (
                  <div key={p.id} className="flex flex-col gap-1.5 border-t border-border pt-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">
                        {p.label}{" "}
                        <span className="font-normal text-muted-foreground">
                          · {p.configured ? `Bağlı (${p.key_hint || p.source})` : "Yapılandırılmadı"}
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        {p.key_url && (
                          <button
                            type="button"
                            onClick={() => api.openUrl(p.key_url)}
                            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                          >
                            <span>Anahtar al</span>
                            <ExternalLink className="size-3" aria-hidden="true" />
                          </button>
                        )}
                        {p.requires_key && p.configured && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`${p.label} anahtarını sil`}
                            onClick={async () => {
                              await api.aiKeyDelete(p.id);
                              setAiStatus(await api.aiStatus(false));
                              await refreshAiStatus();
                              notify(`${p.label} anahtarı silindi.`, "info");
                            }}
                          >
                            <Trash2 className="size-3 text-muted-foreground" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {p.requires_key ? (
                      <div className="flex gap-2">
                        <Input
                          type="password"
                          aria-label={`${p.label} API anahtarı`}
                          value={aiKeys[p.id] ?? ""}
                          onChange={(e) => setAiKeys((cur) => ({ ...cur, [p.id]: e.target.value }))}
                          placeholder={`${p.label} API anahtarını yapıştırın…`}
                          className="h-8 bg-background font-mono text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={!(aiKeys[p.id] || "").trim()}
                          onClick={() => saveAiKey(p.id)}
                        >
                          Kaydet
                        </Button>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <Input
                          aria-label="Yerel Ollama adresi"
                          value={aiStatus.config.ollama_url}
                          onChange={(e) =>
                            setAiStatus({
                              ...aiStatus,
                              config: { ...aiStatus.config, ollama_url: e.target.value },
                            })
                          }
                          className="h-8 bg-background font-mono text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => saveAiConfig({ ollama_url: aiStatus.config.ollama_url })}
                        >
                          Kaydet
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <div>
                <h2 className="text-base font-medium text-foreground">Çalışma Alanı, Marka ve Sistem</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Kütüphane klasörü, video son kartı marka kimliği, otomatik yedekleme ve yerel ortam denetimi.
                </p>
              </div>

              <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="ws-breeze-url">Breeze-TTS-2 Yerel Ses Sunucusu (TR+EN · 0 CU)</Label>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] font-medium",
                          breezeStatus?.running
                            ? "bg-status-ready/15 text-status-ready"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {breezeStatus?.running
                          ? `Çalışıyor · ${breezeStatus.device?.toUpperCase().replace(":0", "") || "MPS"}`
                          : breezeStatus?.starting
                            ? "Başlatılıyor…"
                            : breezeStatus?.installed
                              ? "Kurulu · Kapalı"
                              : "Kurulu Değil"}
                      </span>
                      {breezeStatus?.installed && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={breezeBusy || Boolean(breezeStatus.starting)}
                          onClick={async () => {
                            setBreezeBusy(true);
                            try {
                              const r = breezeStatus.running ? await api.breezeStop() : await api.breezeStart(false);
                              setBreezeStatus(r.breeze_tts);
                              notify(
                                breezeStatus.running
                                  ? "Breeze-TTS-2 durduruldu."
                                  : "Breeze-TTS-2 başlatılıyor (~15 sn)...",
                                "info",
                              );
                            } catch (e) {
                              notify(e instanceof Error ? e.message : "Breeze-TTS-2 işlemi başarısız.", "error");
                            } finally {
                              setBreezeBusy(false);
                            }
                          }}
                          className="h-6 px-2 text-[10px]"
                        >
                          {breezeStatus.running ? "Durdur" : "Başlat"}
                        </Button>
                      )}
                    </div>
                  </div>
                  <Input
                    id="ws-breeze-url"
                    value={settings.breeze_tts_url ?? ""}
                    onChange={(e) =>
                      setSettings({ ...settings, breeze_tts_url: e.target.value || null })
                    }
                    placeholder="http://127.0.0.1:7860"
                    className="bg-background font-mono text-xs"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="ws-vs-url">VoiceStudio Yerel Ses Sunucusu (0 CU TTS)</Label>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-medium",
                        vsStatus?.running ? "bg-status-ready/15 text-status-ready" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {vsStatus?.running ? "Bağlı" : "Kapalı · macOS/Edge Yedek"}
                    </span>
                  </div>
                  <Input
                    id="ws-vs-url"
                    value={settings.voicestudio_url ?? ""}
                    onChange={(e) =>
                      setSettings({ ...settings, voicestudio_url: e.target.value || null })
                    }
                    placeholder="http://127.0.0.1:3900"
                    className="bg-background font-mono text-xs"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ws-lib-dir">Kalıcı Kütüphane Klasörü</Label>
                  <div className="flex gap-2">
                    <Input
                      id="ws-lib-dir"
                      value={settings.library_dir ?? ""}
                      onChange={(e) =>
                        setSettings({ ...settings, library_dir: e.target.value || null })
                      }
                      placeholder="Varsayılan: <çalışma alanı>/_library"
                      className="bg-background font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        const res = await api.fsPick("folder", "Kütüphane klasörü seçin");
                        if (!res.cancelled && res.path) {
                          setSettings({ ...settings, library_dir: res.path });
                        }
                      }}
                    >
                      <FolderOpen className="size-3.5" aria-hidden="true" />
                      <span>Seç</span>
                    </Button>
                  </div>
                </div>

                {/* Marka Kimliği (Brand Kit) */}
                <div className="flex flex-col gap-3 border-t border-border pt-3">
                  <span className="text-xs font-medium text-foreground">Marka Kimliği (Video Son Kartı)</span>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="brand-name" className="text-[11px] text-muted-foreground">Marka Adı</Label>
                      <Input
                        id="brand-name"
                        value={settings.brand?.name ?? ""}
                        onChange={(e) =>
                          setSettings({ ...settings, brand: { ...settings.brand, name: e.target.value } })
                        }
                        placeholder="Örn: Nordiska Puzzle"
                        className="h-8 bg-background text-xs"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="brand-tagline" className="text-[11px] text-muted-foreground">Slogan</Label>
                      <Input
                        id="brand-tagline"
                        value={settings.brand?.tagline ?? ""}
                        onChange={(e) =>
                          setSettings({ ...settings, brand: { ...settings.brand, tagline: e.target.value } })
                        }
                        placeholder="Örn: Fine Art Botanical Puzzles"
                        className="h-8 bg-background text-xs"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="brand-cta" className="text-[11px] text-muted-foreground">Çağrı Metni (CTA)</Label>
                      <Input
                        id="brand-cta"
                        value={settings.brand?.cta ?? ""}
                        onChange={(e) =>
                          setSettings({ ...settings, brand: { ...settings.brand, cta: e.target.value } })
                        }
                        placeholder="Örn: Etsy Mağazamızda"
                        className="h-8 bg-background text-xs"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="brand-color" className="text-[11px] text-muted-foreground">Vurgu Rengi (HEX)</Label>
                      <Input
                        id="brand-color"
                        value={settings.brand?.color ?? "#0A84FF"}
                        onChange={(e) =>
                          setSettings({ ...settings, brand: { ...settings.brand, color: e.target.value } })
                        }
                        className="h-8 bg-background font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-border pt-3">
                  <div>
                    <Label htmlFor="ws-drive-en" className="text-xs font-medium text-foreground">
                      Yerel Klasör / Drive Yedeği
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      Üretilen son çıktıları seçtiğiniz yerel eşitleme klasörüne kopyalar.
                    </p>
                  </div>
                  <Switch
                    id="ws-drive-en"
                    checked={settings.drive_backup.enabled}
                    onCheckedChange={(v) =>
                      setSettings({
                        ...settings,
                        drive_backup: { ...settings.drive_backup, enabled: v },
                      })
                    }
                  />
                </div>

                {settings.drive_backup.enabled && (
                  <div className="flex gap-2">
                    <Input
                      aria-label="Yedek klasör yolu"
                      value={settings.drive_backup.path ?? ""}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          drive_backup: { ...settings.drive_backup, path: e.target.value || null },
                        })
                      }
                      placeholder="Google Drive / OneDrive eşitleme klasörü"
                      className="bg-background font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        const res = await api.fsPick("folder", "Yedek klasörü seçin");
                        if (!res.cancelled && res.path) {
                          setSettings({
                            ...settings,
                            drive_backup: { ...settings.drive_backup, path: res.path },
                          });
                        }
                      }}
                    >
                      Seç
                    </Button>
                  </div>
                )}

                <div className="flex justify-end pt-1">
                  <Button type="button" size="sm" disabled={saving} onClick={saveWorkspaceSettings}>
                    {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                    <span>Çalışma Alanını Kaydet</span>
                  </Button>
                </div>
              </div>

              {/* Sistem Denetimi */}
              <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-medium text-foreground">Sistem Sağlık Denetimi</h3>
                    <p className="text-xs text-muted-foreground">
                      Colab, FFmpeg, Blender, Kütüphane ve model ayarlarını canlı denetler.
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" disabled={auditing} onClick={runAudit}>
                    {auditing ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ShieldCheck className="size-3.5" aria-hidden="true" />
                    )}
                    <span>Denetimi Başlat</span>
                  </Button>
                </div>

                {audit && (
                  <div className="flex flex-col gap-2 border-t border-border pt-3 text-xs">
                    <div className="flex items-center justify-between font-mono tabular-nums">
                      <span className="font-medium text-foreground">Skor: %{audit.score}</span>
                      <span className="text-muted-foreground">
                        {audit.passed} geçti · {audit.warned} uyarı · {audit.failed} hata
                      </span>
                    </div>
                    <div className="flex flex-col divide-y divide-border">
                      {audit.checks.map((c) => (
                        <div key={c.id} className="flex flex-col gap-0.5 py-2">
                          <div className="flex items-center gap-1.5 font-medium text-foreground">
                            {c.status === "ok" ? (
                              <CheckCircle2 className="size-3.5 shrink-0 text-status-ready" aria-hidden="true" />
                            ) : (
                              <XCircle
                                className={cn(
                                  "size-3.5 shrink-0",
                                  c.status === "warn" ? "text-status-working" : "text-status-error",
                                )}
                                aria-hidden="true"
                              />
                            )}
                            <span>{c.label}</span>
                          </div>
                          <div className="pl-5 font-mono text-[11px] leading-relaxed text-muted-foreground">
                            {c.detail}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
