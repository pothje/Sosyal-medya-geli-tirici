import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Clock,
  Dices,
  Download,
  Loader2,
  Mic,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import {
  api,
  BreezeTtsStatus,
  LocalVoiceEnginesStatus,
  ProjectDetail,
  VoiceOption,
  VoiceoverResult,
  VoiceStudioStatus,
  VoiceStudioTtsModel,
} from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useStudio } from "@/context/StudioContext";
import { cn } from "@/lib/utils";

type EngineId = "chatterbox" | "seed_vc" | "qwen3_tts" | "breeze_tts" | "voicestudio" | "auto" | "macos_say" | "edge_tts";
type QualityPresetId = "fast" | "studio" | "ultra";

const BREEZE_DIRECTION_PRESETS: { id: string; label: string; prompt: string; forDesign?: boolean }[] = [
  { id: "ad", label: "Reklam / Heyecanlı", prompt: "Heyecanlı, enerjik ve gülümseyen bir reklam spikeri gibi konuş." },
  { id: "warm", label: "Sıcak / Samimi", prompt: "Sıcak, samimi ve doğal bir sohbet tonuyla konuş." },
  { id: "cinematic", label: "Sinematik / Tok", prompt: "Derin, sakin ve etkileyici bir belgesel anlatıcısı gibi tok bir sesle konuş." },
  { id: "whisper", label: "Fısıltı / Gizemli", prompt: "Yumuşak, yakın ve gizemli bir fısıltı tonuyla konuş." },
  { id: "emotional", label: "Duygusal / Yavaş", prompt: "Duygusal, içten ve ölçülü yavaş bir tempoyla konuş." },
  { id: "female_design", label: "Genç Kadın (Tasarım)", prompt: "Sıcak, enerjik ve net diksiyonlu genç bir kadın reklam spikeri sesi.", forDesign: true },
];

const BREEZE_VOCAL_CHIPS: { token: string; label: string }[] = [
  { token: "(sigh)", label: "+ (sigh) İç çekiş" },
  { token: "(laugh)", label: "+ (laugh) Gülüş" },
  { token: "(clears throat)", label: "+ (clears throat)" },
];

const OMNIVOICE_PRESETS: { id: QualityPresetId; label: string; hint: string; numStep: number; cfg: number }[] = [
  { id: "fast", label: "Hızlı", hint: "16 adım", numStep: 16, cfg: 2.0 },
  { id: "studio", label: "Stüdyo", hint: "32 adım · önerilen", numStep: 32, cfg: 1.8 },
  { id: "ultra", label: "Ultra", hint: "48 adım", numStep: 48, cfg: 2.2 },
];

const VOXCPM2_PRESETS: { id: QualityPresetId; label: string; hint: string; numStep: number; cfg: number }[] = [
  { id: "fast", label: "Hızlı", hint: "10 adım", numStep: 10, cfg: 1.8 },
  { id: "studio", label: "Stüdyo", hint: "20 adım · önerilen", numStep: 20, cfg: 2.0 },
  { id: "ultra", label: "Ultra", hint: "32 adım", numStep: 32, cfg: 2.2 },
];

const OMNIVOICE_TAGS: { tag: string; label: string; group: "pitch" | "style" }[] = [
  { tag: "low pitch", label: "Pes Ton", group: "pitch" },
  { tag: "moderate pitch", label: "Orta Ton", group: "pitch" },
  { tag: "high pitch", label: "Tiz Ton", group: "pitch" },
  { tag: "whisper", label: "Fısıltı", group: "style" },
];

const VOXCPM2_EMOTION_PRESETS: { id: string; label: string; cue: string }[] = [
  { id: "excited", label: "Heyecanlı", cue: "heyecanlı, enerjik, reklam, gülümseyerek" },
  { id: "warm", label: "Samimi", cue: "sıcak, samimi, gülümseyerek" },
  { id: "cinematic", label: "Sinematik", cue: "sinematik, belgesel, pes, sakin" },
  { id: "whisper", label: "Fısıltı", cue: "fısıldayarak, gizemli" },
  { id: "amazed", label: "Coşkulu", cue: "coşkulu, şaşkın, tempolu" },
  { id: "emotional", label: "Duygusal", cue: "duygusal, yavaş, sıcak" },
];

type TimelineCueRow = {
  id: string;
  start_s: string;
  text: string;
  instruct: string;
  measuredDur?: number;
  measuredEnd?: number;
};

export type VoiceStudioPanelProps = {
  projectName: string;
  outputPrefix?: string;
  sampleRate?: 16000 | 48000;
  compact?: boolean;
  maxDurationHint?: number;
  text: string;
  onTextChange: (val: string) => void;
  placeholder?: string;
  audioUrl?: string | null;
  audioName?: string | null;
  onSynthesized: (res: { voiceover: VoiceoverResult; detail: ProjectDetail }) => void | Promise<void>;
  onStatusChange?: (status: VoiceStudioStatus | null) => void;
};

export function VoiceStudioPanel({
  projectName,
  outputPrefix = "narration",
  sampleRate = 48000,
  compact = false,
  maxDurationHint,
  text,
  onTextChange,
  placeholder = "Seslendirme metnini yazın…",
  audioUrl,
  audioName,
  onSynthesized,
  onStatusChange,
}: VoiceStudioPanelProps) {
  const { notify } = useStudio();
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [vsStatus, setVsStatus] = useState<VoiceStudioStatus | null>(null);
  const [breezeStatus, setBreezeStatus] = useState<BreezeTtsStatus | null>(null);
  const [localEngines, setLocalEngines] = useState<LocalVoiceEnginesStatus | null>(null);
  const [breezeBusy, setBreezeBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Chatterbox Multilingual v3, Qwen3-TTS (MLX) & Seed-VC v2 (S2S) state
  const [chatterModel, setChatterModel] = useState<string>("mlx-community/chatterbox-multilingual-v3");
  const [chatterExag, setChatterExag] = useState<number>(0.55);
  const [qwenModel, setQwenModel] = useState<string>("mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16");
  const [qwenRefAudio, setQwenRefAudio] = useState<string>("");
  const [qwenRefText, setQwenRefText] = useState<string>("");
  const [s2sSource, setS2sSource] = useState<string>("");
  const [s2sTarget, setS2sTarget] = useState<string>("");
  const [s2sShift, setS2sShift] = useState<number>(0);
  const [s2sSteps, setS2sSteps] = useState<number>(25);
  const [s2sConvertStyle, setS2sConvertStyle] = useState<boolean>(false);
  const [roomPreset, setRoomPreset] = useState<string>("living_room_phone");
  const [roomDistance, setRoomDistance] = useState<"close" | "arm" | "room">("arm");
  const [roomMicProfile, setRoomMicProfile] = useState<"iphone_video" | "camera_shotgun" | "natural_room">("iphone_video");
  const [roomBusy, setRoomBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const [engine, setEngine] = useState<EngineId>("auto");
  const [vsModel, setVsModel] = useState<string>("omnivoice");
  const [voiceId, setVoiceId] = useState<string>("__default__");
  const [lang, setLang] = useState<"tr" | "en" | "auto">("tr");
  const [speed, setSpeed] = useState<number>(1.0);
  const [numStep, setNumStep] = useState<number>(32);
  const [guidanceScale, setGuidanceScale] = useState<number>(1.8);
  const [breezeCfg, setBreezeCfg] = useState<number>(4.0);
  const [instructTags, setInstructTags] = useState<string[]>([]);
  const [emotionPrompt, setEmotionPrompt] = useState<string>("");
  const [targetDuration, setTargetDuration] = useState<string>("");
  const [seedText, setSeedText] = useState<string>("");
  const [denoise, setDenoise] = useState<boolean>(true);
  const [preprocessPrompt, setPreprocessPrompt] = useState<boolean>(true);
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);

  const [scriptMode, setScriptMode] = useState<"single" | "timeline">("single");
  const [cues, setCues] = useState<TimelineCueRow[]>([
    { id: "c1", start_s: "0.5", text: "", instruct: "" },
    { id: "c2", start_s: "5.5", text: "", instruct: "" },
    { id: "c3", start_s: "10.5", text: "", instruct: "" },
  ]);
  const [timelineTotal, setTimelineTotal] = useState<string>(
    maxDurationHint ? String(maxDurationHint) : "14.3",
  );
  const [timelineWarnings, setTimelineWarnings] = useState<string[]>([]);

  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<VoiceoverResult | null>(null);

  const selectVsModel = useCallback((modelId: string) => {
    setVsModel(modelId);
    const presets = modelId === "voxcpm2" ? VOXCPM2_PRESETS : OMNIVOICE_PRESETS;
    const studio = presets[1];
    setNumStep(studio.numStep);
    setGuidanceScale(studio.cfg);
  }, []);

  const loadVoices = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const res = await api.voVoices();
        const list = res.voices ?? [];
        setVoices(list);
        const bz = res.breeze_tts ?? null;
        setBreezeStatus(bz);
        if (res.local_engines) setLocalEngines(res.local_engines);
        const st = res.voicestudio ?? null;
        setVsStatus(st);
        onStatusChange?.(st);

        if (bz?.running || bz?.installed) {
          setEngine((cur) => (cur === "auto" ? "breeze_tts" : cur));
          const bzProfiles = list.filter(
            (v) => v.engine === "breeze_tts" && v.kind === "profile" && v.has_ref_text !== false,
          );
          setVoiceId((cur) => {
            if (cur !== "__default__" && list.some((v) => v.id === cur)) return cur;
            return bzProfiles[0]?.id ?? "design";
          });
        } else if (st?.running) {
          setEngine((cur) => (cur === "auto" ? "voicestudio" : cur));
          const availModels = st.tts_models ?? [];
          setVsModel((cur) => {
            if (availModels.some((m) => m.id === cur)) return cur;
            const preferred =
              availModels.find((m) => m.id === "voxcpm2")?.id ??
              st.active_tts ??
              availModels[0]?.id ??
              "omnivoice";
            const presets = preferred === "voxcpm2" ? VOXCPM2_PRESETS : OMNIVOICE_PRESETS;
            setNumStep(presets[1].numStep);
            setGuidanceScale(presets[1].cfg);
            return preferred;
          });
          const vsProfiles = list.filter((v) => v.engine === "voicestudio" && v.kind === "profile");
          const vsAny = list.filter((v) => v.engine === "voicestudio");
          setVoiceId((cur) => {
            if (cur !== "__default__" && list.some((v) => v.id === cur)) return cur;
            return vsProfiles[0]?.id ?? vsAny[0]?.id ?? "__default__";
          });
        }
      } catch {
        const off: VoiceStudioStatus = { running: false, reason: "Ses motorları sorgulanamadı" };
        setVsStatus(off);
        onStatusChange?.(off);
      } finally {
        if (!silent) setRefreshing(false);
      }
    },
    [onStatusChange],
  );

  useEffect(() => {
    loadVoices(true);
  }, [loadVoices]);

  // Breeze-TTS-2 veya Qwen3-TTS/Seed-VC kurulurken hazır olana kadar otomatik yokla
  useEffect(() => {
    const installingLocal = Boolean(
      localEngines?.qwen3_tts.installing || localEngines?.seed_vc.installing,
    );
    if (!breezeStatus?.starting && !installingLocal) return;
    const timer = window.setInterval(() => {
      loadVoices(true);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [breezeStatus?.starting, localEngines?.qwen3_tts.installing, localEngines?.seed_vc.installing, loadVoices]);

  const isChatterSelected = engine === "chatterbox";
  const isQwenSelected = engine === "qwen3_tts";
  const isSeedVcSelected = engine === "seed_vc";

  const handleInstallLocalEngine = async (eng: "chatterbox" | "qwen3_tts" | "seed_vc") => {
    try {
      const res = await api.voInstallLocalEngine(eng);
      setLocalEngines(res.local_engines);
      const label =
        eng === "chatterbox" ? "Chatterbox Multilingual (MLX)" : eng === "qwen3_tts" ? "Qwen3-TTS (MLX)" : "Seed-VC v2 (S2S)";
      notify(`${label} kurulumu başlatıldı…`, "info");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Kurulum başlatılamadı.", "error");
    }
  };

  const handleUploadAudioFile = async (
    file: File,
    slot: "qwen_ref" | "s2s_source" | "s2s_target",
  ) => {
    setUploadingAudio(slot);
    try {
      const up = await api.upload(projectName, "audio", file);
      if (slot === "qwen_ref") setQwenRefAudio(up.path);
      if (slot === "s2s_source") setS2sSource(up.path);
      if (slot === "s2s_target") setS2sTarget(up.path);
      notify(`Ses dosyası yüklendi: ${file.name}`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Ses yüklenemedi.", "error");
    } finally {
      setUploadingAudio(null);
    }
  };

  const toggleMicRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, { type: rec.mimeType || "audio/webm" });
        const ext = (rec.mimeType || "").includes("mp4") ? "m4a" : "webm";
        const file = new File([blob], `mikrofon_${Date.now().toString(36).slice(-4)}.${ext}`, {
          type: blob.type,
        });
        await handleUploadAudioFile(file, "s2s_source");
      };
      mediaRecorderRef.current = rec;
      rec.start();
      setRecording(true);
      notify("Mikrofon kaydı başladı — doğal tonla konuşun, bitince Durdur'a basın.", "info");
    } catch (e) {
      notify(e instanceof Error ? `Mikrofon açılamadı: ${e.message}` : "Mikrofon izni alınamadı.", "error");
    }
  };

  const handleSeedVcConvert = async () => {
    if (!s2sSource.trim() || !s2sTarget.trim()) {
      notify("Hem kaynak konuşma kaydını hem de hedef ses örneğini seçin.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await api.voConvert(projectName, {
        source_audio: s2sSource,
        target_audio: s2sTarget,
        output_id: `${outputPrefix}_s2s_${Date.now().toString(36).slice(-4)}`,
        version: s2sShift === 0 ? "v2" : "v1",
        convert_style: s2sConvertStyle,
        diffusion_steps: s2sSteps,
        semi_tone_shift: s2sShift,
        auto_f0_adjust: true,
        sample_rate: sampleRate,
      });
      setLastResult(res.voiceover);
      await onSynthesized(res);
      notify(`Ses dönüştürüldü (Seed-VC · ${res.voiceover.duration_s.toFixed(1)} sn · 0 CU).`, "success");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Seed-VC dönüştürme başarısız.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleBreezeToggle = async () => {
    setBreezeBusy(true);
    try {
      if (breezeStatus?.running) {
        const res = await api.breezeStop();
        setBreezeStatus(res.breeze_tts);
        notify("Breeze-TTS-2 durduruldu (RAM boşaltıldı).", "info");
      } else {
        const res = await api.breezeStart(false);
        setBreezeStatus(res.breeze_tts);
        if (res.breeze_tts.running) {
          notify("Breeze-TTS-2 hazır.", "success");
        } else {
          notify("Breeze-TTS-2 başlatılıyor (~15 sn)...", "info");
        }
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Breeze-TTS-2 işlemi başarısız.", "error");
    } finally {
      setBreezeBusy(false);
    }
  };

  const vsModels: VoiceStudioTtsModel[] = useMemo(() => vsStatus?.tts_models ?? [], [vsStatus?.tts_models]);
  const isBreezeSelected = engine === "breeze_tts";
  const isVsSelected = engine === "voicestudio";
  const isVoxCpm2 = isVsSelected && vsModel === "voxcpm2";
  const qualityPresets = isVoxCpm2 ? VOXCPM2_PRESETS : OMNIVOICE_PRESETS;

  const filteredVoices = useMemo(() => {
    if (engine === "breeze_tts") {
      return voices.filter((v) => v.engine === "breeze_tts");
    }
    if (engine === "voicestudio") {
      return voices.filter((v) => v.engine === "voicestudio");
    }
    if (engine === "macos_say") {
      return voices.filter((v) => v.engine === "macos_say" || v.engine === "windows_sapi");
    }
    if (engine === "edge_tts") {
      return voices.filter((v) => v.engine === "edge_tts");
    }
    return voices;
  }, [voices, engine]);

  const profileVoices = useMemo(
    () => filteredVoices.filter((v) => v.kind === "profile"),
    [filteredVoices],
  );
  const otherVoices = useMemo(
    () => filteredVoices.filter((v) => v.kind !== "profile" && v.kind !== "design"),
    [filteredVoices],
  );

  const handleEngineChange = (next: EngineId) => {
    setEngine(next);
    if (next === "breeze_tts") {
      const bzProfiles = voices.filter(
        (v) => v.engine === "breeze_tts" && v.kind === "profile" && v.has_ref_text !== false,
      );
      if (!voices.some((v) => v.engine === "breeze_tts" && v.id === voiceId)) {
        setVoiceId(bzProfiles[0]?.id ?? "design");
      }
    } else if (next === "voicestudio") {
      const vsProfiles = voices.filter((v) => v.engine === "voicestudio" && v.kind === "profile");
      const vsAny = voices.filter((v) => v.engine === "voicestudio");
      if (!vsAny.some((v) => v.id === voiceId)) {
        setVoiceId(vsProfiles[0]?.id ?? vsAny[0]?.id ?? "__default__");
      }
    } else if (next === "macos_say") {
      const mac = voices.filter((v) => v.engine === "macos_say" || v.engine === "windows_sapi");
      if (!mac.some((v) => v.id === voiceId)) setVoiceId(mac[0]?.id ?? "__default__");
    } else if (next === "edge_tts") {
      const edge = voices.filter((v) => v.engine === "edge_tts");
      if (!edge.some((v) => v.id === voiceId)) setVoiceId(edge[0]?.id ?? "__default__");
    }
  };

  const insertVocalEvent = (token: string) => {
    const trimmed = text.trimEnd();
    onTextChange(trimmed ? `${trimmed} ${token} ` : `${token} `);
  };

  const activePreset: QualityPresetId | null = useMemo(() => {
    const match = qualityPresets.find(
      (p) => p.numStep === numStep && Math.abs(p.cfg - guidanceScale) < 0.05,
    );
    return match ? match.id : null;
  }, [qualityPresets, numStep, guidanceScale]);

  const toggleOmniTag = (tag: string, group: "pitch" | "style") => {
    setInstructTags((cur) => {
      if (cur.includes(tag)) return cur.filter((t) => t !== tag);
      if (group === "pitch") {
        const pitchTags = new Set(OMNIVOICE_TAGS.filter((c) => c.group === "pitch").map((c) => c.tag));
        return [...cur.filter((t) => !pitchTags.has(t)), tag];
      }
      return [...cur, tag];
    });
  };

  const runSynthesize = async () => {
    if (!text.trim()) {
      notify("Seslendirme metni yazın.", "error");
      return;
    }
    setBusy(true);
    try {
      const parsedDuration = targetDuration.trim() ? Number(targetDuration.trim()) : undefined;
      const parsedSeed = seedText.trim() ? Number.parseInt(seedText.trim(), 10) : undefined;
      const effectiveInstruct = isBreezeSelected || isVoxCpm2
        ? emotionPrompt.trim() || undefined
        : instructTags.length > 0
          ? instructTags.join(", ")
          : undefined;
      const res = await api.voSynthesize(projectName, {
        text: text.trim(),
        output_id: `${outputPrefix}_${Date.now().toString(36).slice(-4)}`,
        voice: voiceId === "__default__" ? undefined : voiceId,
        lang,
        engine: engine === "seed_vc" ? "auto" : engine,
        sample_rate: sampleRate,
        speed,
        rate: Math.round(180 * speed),
        ...(isChatterSelected
          ? {
              model: chatterModel,
              guidance_scale: chatterExag,
              ref_audio: qwenRefAudio.trim() || undefined,
            }
          : isQwenSelected
            ? {
                model: qwenModel,
                ref_audio: qwenRefAudio.trim() || undefined,
                ref_text: qwenRefText.trim() || undefined,
              }
            : isBreezeSelected
            ? {
                guidance_scale: breezeCfg,
                instruct: effectiveInstruct,
                seed: parsedSeed !== undefined && Number.isFinite(parsedSeed) ? parsedSeed : undefined,
              }
            : isVsSelected
              ? {
                  model: vsModel,
                  num_step: numStep,
                  guidance_scale: guidanceScale,
                  instruct: effectiveInstruct,
                  ...(isVoxCpm2 && voiceId === "__default__" && emotionPrompt.trim()
                    ? { description: emotionPrompt.trim() }
                    : {}),
                  duration:
                    parsedDuration && Number.isFinite(parsedDuration) && parsedDuration > 0
                      ? parsedDuration
                      : undefined,
                  seed: parsedSeed !== undefined && Number.isFinite(parsedSeed) ? parsedSeed : undefined,
                  denoise,
                  preprocess_prompt: preprocessPrompt,
                }
              : {}),
      });
      setLastResult(res.voiceover);
      if (isBreezeSelected && !breezeStatus?.running) {
        loadVoices(true);
      }
      await onSynthesized(res);
      const segNote = res.voiceover.segments && res.voiceover.segments > 1 ? ` · ${res.voiceover.segments} duygu bölümü` : "";
      const modelNote =
        res.voiceover.engine === "breeze_tts"
          ? "Breeze-TTS-2"
          : res.voiceover.model === "voxcpm2"
            ? "VoxCPM2"
            : res.voiceover.engine === "voicestudio"
              ? "OmniVoice"
              : res.voiceover.engine;
      notify(
        `Ses üretildi (${modelNote} · ${res.voiceover.duration_s.toFixed(1)} sn${segNote} · 0 CU).`,
        "success",
      );
    } catch (e) {
      notify(e instanceof Error ? e.message : "Seslendirme üretilemedi.", "error");
    } finally {
      setBusy(false);
    }
  };

  const switchScriptMode = (next: "single" | "timeline") => {
    setScriptMode(next);
    if (next === "timeline") {
      const allEmpty = cues.every((c) => !c.text.trim());
      if (allEmpty && text.trim()) {
        const parts = text
          .split(/(?<=[.!?])\s+|\n+/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (parts.length > 0) {
          let cursor = 0.5;
          const seeded: TimelineCueRow[] = parts.map((p, idx) => {
            const words = p.split(/\s+/).length;
            const est = Math.max(1.8, Math.round((words / (2.4 * speed)) * 10) / 10);
            const row: TimelineCueRow = {
              id: `c${idx + 1}`,
              start_s: cursor.toFixed(1),
              text: p,
              instruct: "",
            };
            cursor = Math.round((cursor + est + 1.2) * 10) / 10;
            return row;
          });
          setCues(seeded);
        }
      }
    }
  };

  const addCueRow = () => {
    setCues((prev) => {
      const last = prev[prev.length - 1];
      const lastStart = last ? Math.max(0, Number.parseFloat(last.start_s) || 0) : 0;
      const nextStart = last?.measuredEnd
        ? Math.round((last.measuredEnd + 1.0) * 10) / 10
        : Math.round((lastStart + 4.5) * 10) / 10;
      return [
        ...prev,
        { id: `c_${Date.now().toString(36).slice(-4)}`, start_s: nextStart.toFixed(1), text: "", instruct: "" },
      ];
    });
  };

  const updateCueRow = (id: string, patchObj: Partial<TimelineCueRow>) => {
    setCues((prev) =>
      prev.map((row) =>
        row.id === id
          ? {
              ...row,
              ...patchObj,
              ...(patchObj.text !== undefined || patchObj.start_s !== undefined
                ? { measuredDur: undefined, measuredEnd: undefined }
                : {}),
            }
          : row,
      ),
    );
  };

  const removeCueRow = (id: string) => {
    setCues((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.id !== id)));
  };

  const runSynthesizeTimeline = async () => {
    const activeRows = cues.filter((c) => c.text.trim());
    if (activeRows.length === 0) {
      notify("Zaman çizelgesinde en az bir konuşma satırı yazın.", "error");
      return;
    }
    setBusy(true);
    setTimelineWarnings([]);
    try {
      const parsedTotal = timelineTotal.trim() ? Number(timelineTotal.trim()) : undefined;
      const parsedSeed = seedText.trim() ? Number.parseInt(seedText.trim(), 10) : undefined;
      const effectiveInstruct = isBreezeSelected || isVoxCpm2
        ? emotionPrompt.trim() || undefined
        : instructTags.length > 0
          ? instructTags.join(", ")
          : undefined;

      const res = await api.voTimeline(projectName, {
        cues: activeRows.map((c) => ({
          id: c.id,
          start_s: Math.max(0, Number.parseFloat(c.start_s) || 0),
          text: c.text.trim(),
          instruct: c.instruct.trim() || undefined,
        })),
        output_id: `${outputPrefix}_tl_${Date.now().toString(36).slice(-4)}`,
        total_duration_s:
          parsedTotal !== undefined && Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : undefined,
        voice: voiceId === "__default__" ? undefined : voiceId,
        lang,
        engine: engine === "seed_vc" ? "auto" : engine,
        sample_rate: sampleRate,
        speed,
        rate: Math.round(180 * speed),
        ...(isChatterSelected
          ? {
              model: chatterModel,
              guidance_scale: chatterExag,
              ref_audio: qwenRefAudio.trim() || undefined,
            }
          : isQwenSelected
            ? {
                model: qwenModel,
                ref_audio: qwenRefAudio.trim() || undefined,
                ref_text: qwenRefText.trim() || undefined,
              }
            : isBreezeSelected
            ? {
                guidance_scale: breezeCfg,
                instruct: effectiveInstruct,
                seed: parsedSeed !== undefined && Number.isFinite(parsedSeed) ? parsedSeed : undefined,
              }
            : isVsSelected
              ? {
                  model: vsModel,
                  num_step: numStep,
                  guidance_scale: guidanceScale,
                  instruct: effectiveInstruct,
                  seed: parsedSeed !== undefined && Number.isFinite(parsedSeed) ? parsedSeed : undefined,
                  denoise,
                  preprocess_prompt: preprocessPrompt,
                }
              : {}),
      });
      setLastResult(res.voiceover);
      if (isBreezeSelected && !breezeStatus?.running) {
        loadVoices(true);
      }
      const metaList = res.voiceover.timeline ?? [];
      if (metaList.length > 0) {
        const byId = new Map(metaList.map((m) => [m.id, m]));
        setCues((prev) =>
          prev.map((r) => {
            const hit = byId.get(r.id);
            return hit ? { ...r, measuredDur: hit.duration_s, measuredEnd: hit.end_s } : r;
          }),
        );
      }
      const warns = res.voiceover.warnings ?? [];
      setTimelineWarnings(warns);
      await onSynthesized(res);
      notify(
        `Zaman çizelgesi üretildi (${res.voiceover.segments ?? activeRows.length} konuşma · toplam ${res.voiceover.duration_s.toFixed(1)} sn · 0 CU).`,
        warns.length > 0 ? "info" : "success",
      );
    } catch (e) {
      notify(e instanceof Error ? e.message : "Zaman çizelgesi sesi üretilemedi.", "error");
    } finally {
      setBusy(false);
    }
  };

  const timelinePreview = useMemo(() => {
    const blocks = cues
      .map((c, idx) => {
        const start = Math.max(0, Number.parseFloat(c.start_s) || 0);
        const words = c.text.trim() ? c.text.trim().split(/\s+/).length : 0;
        const dur = c.measuredDur ?? (words > 0 ? Math.max(1.0, Number((words / (2.5 * speed)).toFixed(1))) : 0);
        return { id: c.id, idx, start, end: start + dur, dur, text: c.text.trim(), measured: c.measuredDur !== undefined };
      })
      .filter((b) => b.dur > 0)
      .sort((a, b) => a.start - b.start);

    const parsedTotal = timelineTotal.trim() ? Number(timelineTotal.trim()) : 0;
    const maxEnd = blocks.reduce((acc, b) => Math.max(acc, b.end), 0);
    const total = Math.max(parsedTotal > 0 ? parsedTotal : 0, maxEnd + 0.2, 5);
    const overlappingIds = new Set<string>();
    for (let i = 1; i < blocks.length; i++) {
      if (blocks[i - 1].end > blocks[i].start + 0.04) {
        overlappingIds.add(blocks[i - 1].id);
        overlappingIds.add(blocks[i].id);
      }
    }
    return { blocks, total, overlappingIds };
  }, [cues, speed, timelineTotal]);

  const activeCueCount = cues.filter((c) => c.text.trim()).length;

  const previewUrl = audioUrl || lastResult?.url || null;
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
  const estSecs = wordCount > 0 ? Math.max(1, Math.round((wordCount / (2.5 * speed)) * 10) / 10) : 0;
  const breezeCanUse = Boolean(breezeStatus?.running || breezeStatus?.installed);
  const breezeIsDesign = isBreezeSelected && (voiceId === "design" || voiceId === "__default__");

  return (
    <div className="flex flex-col gap-2.5">
      {/* Üst durum şeridi */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Mic className="size-3.5" aria-hidden="true" />
          <span>Seslendirme (0 CU)</span>
        </span>
        <div className="flex items-center gap-1">
          {isBreezeSelected ? (
            <>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium",
                  breezeStatus?.running
                    ? "bg-status-ready/15 text-status-ready"
                    : breezeStatus?.starting
                      ? "bg-amber-500/15 text-amber-400"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {breezeStatus?.starting && <Loader2 className="size-2.5 animate-spin" aria-hidden="true" />}
                {breezeStatus?.running
                  ? `Açık · ${breezeStatus.device?.toUpperCase().replace(":0", "") || "MPS"} · 24 kHz`
                  : breezeStatus?.starting
                    ? "Yükleniyor…"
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
                  onClick={handleBreezeToggle}
                  title={breezeStatus.running ? "Breeze-TTS-2 sunucusunu durdur (~7.5 GB RAM boşalt)" : "Breeze-TTS-2 yerel sunucusunu başlat"}
                  className="h-6 gap-1 px-2 text-[10px]"
                >
                  {breezeBusy ? (
                    <Loader2 className="size-2.5 animate-spin" aria-hidden="true" />
                  ) : breezeStatus.running ? (
                    <Square className="size-2.5" aria-hidden="true" />
                  ) : (
                    <Play className="size-2.5" aria-hidden="true" />
                  )}
                  <span>{breezeStatus.running ? "Durdur" : "Başlat"}</span>
                </Button>
              )}
            </>
          ) : (
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px] font-medium",
                vsStatus?.running
                  ? "bg-status-ready/15 text-status-ready"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {vsStatus === null
                ? "Bağlanıyor…"
                : vsStatus.running
                  ? `Açık · ${isVoxCpm2 ? "VoxCPM2 48k" : vsStatus.active_tts || "OmniVoice"}${vsStatus.asr_installed ? " · Whisper" : ""}`
                  : "VoiceStudio Kapalı · Yerel Yedek"}
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="Ses motorlarını ve profilleri yenile"
            disabled={refreshing}
            onClick={() => loadVoices(false)}
            className="size-6"
          >
            <RefreshCw className={cn("size-3", refreshing && "animate-spin")} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Motor + Ses Profili */}
      <div className={cn("grid gap-2", compact ? "grid-cols-1" : "grid-cols-2")}>
        <Select value={engine} onValueChange={(v) => handleEngineChange(v as EngineId)}>
          <SelectTrigger aria-label="Ses motoru" className="h-8 w-full bg-background text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="seed_vc">
              Seed-VC v2 (Ses Dönüştür · Gerçek Oyunculuk · 0 CU)
            </SelectItem>
            <SelectItem value="chatterbox">
              Chatterbox Multilingual v3 (Resmi Türkçe · MLX · 0 CU)
            </SelectItem>
            <SelectItem value="qwen3_tts">
              Qwen3-TTS (Apple MLX · EN / 10 Resmi Dil · 0 CU)
            </SelectItem>
            <SelectItem value="breeze_tts" disabled={!breezeCanUse}>
              Breeze-TTS-2 (TR+EN · Duygu)
            </SelectItem>
            <SelectItem value="voicestudio" disabled={!vsStatus?.running}>
              VoiceStudio (127.0.0.1:3900)
            </SelectItem>
            <SelectItem value="auto">Otomatik (macOS / Edge)</SelectItem>
            <SelectItem value="macos_say">macOS Yerel (Yelda)</SelectItem>
            <SelectItem value="edge_tts">Edge TTS (Neural)</SelectItem>
          </SelectContent>
        </Select>

        <Select value={voiceId} onValueChange={setVoiceId}>
          <SelectTrigger aria-label="Ses profili" className="h-8 w-full bg-background text-xs">
            <SelectValue placeholder="Ses profili seç" />
          </SelectTrigger>
          <SelectContent>
            {isBreezeSelected && (
              <SelectItem value="design" className="text-xs font-medium">
                Metinden Ses Tasarla (Referanssız · TR+EN)
              </SelectItem>
            )}
            {profileVoices.length > 0 && (
              <>
                {profileVoices.map((v) => (
                  <SelectItem
                    key={`p_${v.engine}_${v.id}`}
                    value={v.id}
                    disabled={isBreezeSelected && v.has_ref_text === false}
                    className="text-xs font-medium"
                  >
                    {v.label}
                  </SelectItem>
                ))}
              </>
            )}
            {!isBreezeSelected && (
              <SelectItem value="__default__" className="text-xs text-muted-foreground">
                {isVoxCpm2 ? "Metinden Ses Tasarla (Klon Yok)" : "Varsayılan Motor Sesi"}
              </SelectItem>
            )}
            {otherVoices.map((v) => (
              <SelectItem key={`o_${v.engine}_${v.id}`} value={v.id} className="text-xs">
                {v.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Chatterbox Multilingual v3 (Resmi Türkçe + 22 Dil · Apple Silicon MLX) */}
      {isChatterSelected && (
        <div className="flex flex-col gap-2 rounded-md border border-border/70 bg-background/60 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-foreground">
              Chatterbox Multilingual v3 · Resmi Türkçe + 22 Dil (MLX · 0 CU)
            </span>
            {localEngines?.chatterbox.installed ? (
              <span className="rounded bg-status-ready/15 px-1.5 py-0.5 text-[10px] font-medium text-status-ready">
                Hazır · MLX
              </span>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={Boolean(localEngines?.chatterbox.installing)}
                onClick={() => handleInstallLocalEngine("chatterbox")}
                className="h-6 gap-1 px-2 text-[10px]"
              >
                {localEngines?.chatterbox.installing ? (
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="size-3" aria-hidden="true" />
                )}
                {localEngines?.chatterbox.installing ? "Kuruluyor…" : "Chatterbox Kur"}
              </Button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <Select value={chatterModel} onValueChange={setChatterModel}>
              <SelectTrigger aria-label="Chatterbox modeli" className="h-7 bg-background text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="mlx-community/chatterbox-multilingual-v3" className="text-xs">
                  Multilingual v3 (Resmi TR · Önerilen)
                </SelectItem>
                <SelectItem value="litmudoc/Chatterbox-Multilingual-MLX-v2-fp16" className="text-xs">
                  Multilingual v2 FP16 (TR + 22 Dil)
                </SelectItem>
              </SelectContent>
            </Select>
            <label className="flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-border px-2 text-[11px] font-medium text-foreground hover:bg-muted/50">
              {uploadingAudio === "qwen_ref" ? (
                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="size-3" aria-hidden="true" />
              )}
              <span className="truncate">
                {qwenRefAudio ? qwenRefAudio.split("/").pop() : "Referans Ses Seç (Zorunlu · 3–15 sn)"}
              </span>
              <input
                type="file"
                accept="audio/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadAudioFile(f, "qwen_ref");
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          <div className="flex flex-col gap-1 pt-0.5">
            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
              <span>Duygu / Vurgu Yoğunluğu (Exaggeration)</span>
              <span className="tabular-nums font-medium text-foreground">{chatterExag.toFixed(2)}</span>
            </div>
            <Slider
              value={[chatterExag]}
              min={0.2}
              max={1.0}
              step={0.05}
              onValueChange={(v) => setChatterExag(v[0] ?? 0.55)}
            />
          </div>
        </div>
      )}

      {/* Qwen3-TTS (Apple Silicon MLX · EN / 10 Resmi Dil) */}
      {isQwenSelected && (
        <div className="flex flex-col gap-2 rounded-md border border-border/70 bg-background/60 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-foreground">
              Qwen3-TTS · Apple Silicon MLX (EN / 10 Resmi Dil · Türkçe için Chatterbox önerilir)
            </span>
            {localEngines?.qwen3_tts.installed ? (
              <span className="rounded bg-status-ready/15 px-1.5 py-0.5 text-[10px] font-medium text-status-ready">
                Hazır · MLX
              </span>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={Boolean(localEngines?.qwen3_tts.installing)}
                onClick={() => handleInstallLocalEngine("qwen3_tts")}
                className="h-6 gap-1 px-2 text-[10px]"
              >
                {localEngines?.qwen3_tts.installing ? (
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="size-3" aria-hidden="true" />
                )}
                {localEngines?.qwen3_tts.installing ? "Kuruluyor…" : "Qwen3-TTS Kur"}
              </Button>
            )}
          </div>
          {localEngines?.qwen3_tts.message && !localEngines.qwen3_tts.installed && (
            <p className="text-[10px] text-muted-foreground">{localEngines.qwen3_tts.message}</p>
          )}
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <Select value={qwenModel} onValueChange={setQwenModel}>
              <SelectTrigger aria-label="Qwen3-TTS modeli" className="h-7 bg-background text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16" className="text-xs">
                  Qwen3-TTS 1.7B Base (Yüksek Kalite)
                </SelectItem>
                <SelectItem value="mlx-community/Qwen3-TTS-12Hz-0.6B-Base-bf16" className="text-xs">
                  Qwen3-TTS 0.6B Base (Hızlı)
                </SelectItem>
              </SelectContent>
            </Select>
            <label className="flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-border px-2 text-[11px] font-medium text-foreground hover:bg-muted/50">
              {uploadingAudio === "qwen_ref" ? (
                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="size-3" aria-hidden="true" />
              )}
              <span className="truncate">
                {qwenRefAudio ? qwenRefAudio.split("/").pop() : "Referans Ses Seç (Zorunlu · 3–15 sn)"}
              </span>
              <input
                type="file"
                accept="audio/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUploadAudioFile(f, "qwen_ref");
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          <Input
            value={qwenRefText}
            onChange={(e) => setQwenRefText(e.target.value)}
            placeholder="Referans sesin birebir metni (opsiyonel — klon benzerliğini artırır)"
            className="h-7 bg-background text-[11px]"
          />
        </div>
      )}

      {/* Seed-VC (Speech-to-Speech · Gerçek İnsan Oyunculuğu Aktarımı) */}
      {isSeedVcSelected && (
        <div className="flex flex-col gap-2.5 rounded-md border border-border/70 bg-background/60 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-foreground">
              Seed-VC · Speech-to-Speech (Gerçek Konuşma → Hedef Ses)
            </span>
            {localEngines?.seed_vc.installed ? (
              <span className="rounded bg-status-ready/15 px-1.5 py-0.5 text-[10px] font-medium text-status-ready">
                Hazır · MPS
              </span>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={Boolean(localEngines?.seed_vc.installing)}
                onClick={() => handleInstallLocalEngine("seed_vc")}
                className="h-6 gap-1 px-2 text-[10px]"
              >
                {localEngines?.seed_vc.installing ? (
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="size-3" aria-hidden="true" />
                )}
                {localEngines?.seed_vc.installing ? "Kuruluyor…" : "Seed-VC Kur"}
              </Button>
            )}
          </div>
          {localEngines?.seed_vc.message && !localEngines.seed_vc.installed && (
            <p className="text-[10px] text-muted-foreground">{localEngines.seed_vc.message}</p>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label className="text-[10px] text-muted-foreground">1. Senin Konuşman (Oyunculuk)</Label>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={recording ? "destructive" : "secondary"}
                  onClick={toggleMicRecording}
                  className="h-7 flex-1 gap-1 px-2 text-[11px]"
                >
                  {recording ? <Square className="size-3" /> : <Mic className="size-3" />}
                  {recording ? "Durdur" : "Mikrofonla Kaydet"}
                </Button>
                <label className="flex h-7 cursor-pointer items-center justify-center rounded-md border border-border px-2 text-[11px] hover:bg-muted/50" title="Ses dosyası yükle">
                  <Upload className="size-3" aria-hidden="true" />
                  <input
                    type="file"
                    accept="audio/*"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadAudioFile(f, "s2s_source");
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
              {s2sSource && (
                <span className="truncate text-[10px] text-muted-foreground">{s2sSource.split("/").pop()}</span>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-[10px] text-muted-foreground">2. Hedef Ses Örneği (5–15 sn)</Label>
              <label className="flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-border px-2 text-[11px] font-medium text-foreground hover:bg-muted/50">
                {uploadingAudio === "s2s_target" ? (
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="size-3" aria-hidden="true" />
                )}
                <span className="truncate">
                  {s2sTarget ? s2sTarget.split("/").pop() : "Hedef Ses Seç (WAV/MP3)"}
                </span>
                <input
                  type="file"
                  accept="audio/*"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadAudioFile(f, "s2s_target");
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                <span>Ton Kaydırma</span>
                <span className="tabular-nums font-medium text-foreground">{s2sShift > 0 ? `+${s2sShift}` : s2sShift} yarım ton</span>
              </div>
              <Slider
                value={[s2sShift]}
                min={-12}
                max={12}
                step={1}
                onValueChange={(v) => setS2sShift(v[0] ?? 0)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                <span>Kalite Adımı</span>
                <span className="tabular-nums font-medium text-foreground">{s2sSteps}</span>
              </div>
              <Slider
                value={[s2sSteps]}
                min={10}
                max={50}
                step={5}
                onValueChange={(v) => setS2sSteps(v[0] ?? 25)}
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2">
              <Switch
                id="s2s-convert-style"
                checked={s2sConvertStyle}
                onCheckedChange={setS2sConvertStyle}
                disabled={s2sShift !== 0}
              />
              <Label htmlFor="s2s-convert-style" className="text-[10px] text-muted-foreground">
                Hedef konuşma stilini de aktar (Seed-VC v2 · Ton=0 iken aktif)
              </Label>
            </div>
            <span className="text-[10px] text-muted-foreground">
              {s2sShift === 0 ? "Motor: v2" : "Motor: v1 (ton kaydırma)"}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={busy || !s2sSource || !s2sTarget || !localEngines?.seed_vc.installed}
            onClick={handleSeedVcConvert}
            className="h-8 w-full gap-1.5 text-xs"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
            {busy ? "Ses Dönüştürülüyor…" : "Sesi Dönüştür & Sahneye Bağla (0 CU)"}
          </Button>
        </div>
      )}

      {/* Breeze-TTS-2 Yerel Türkçe / İngilizce Duygu & Ses Tarifi */}
      {isBreezeSelected && (
        <div className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/60 p-2">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-medium text-foreground">
              {breezeIsDesign ? "Ses Tasarımı & Duygu Tarifi (TR / EN)" : "Duygu & Oyunculuk Yönlendirmesi (TR / EN)"}
            </span>
            {emotionPrompt.trim() && (
              <button
                type="button"
                onClick={() => {
                  setEmotionPrompt("");
                  setBreezeCfg(1.5);
                }}
                className="text-[10px] text-muted-foreground hover:text-foreground"
              >
                Temizle
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {BREEZE_DIRECTION_PRESETS.filter((p) => breezeIsDesign || !p.forDesign).map((p) => {
              const active = emotionPrompt.trim() === p.prompt;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    if (active) {
                      setEmotionPrompt("");
                      setBreezeCfg(1.5);
                    } else {
                      setEmotionPrompt(p.prompt);
                      setBreezeCfg(4.0);
                    }
                  }}
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <Input
            aria-label="Breeze duygu ve ses tarifi"
            value={emotionPrompt}
            onChange={(e) => {
              const val = e.target.value;
              setEmotionPrompt(val);
              if (val.trim() && breezeCfg < 2.0) setBreezeCfg(4.0);
            }}
            placeholder={
              breezeIsDesign
                ? "Örn: Sıcak, enerjik ve net diksiyonlu genç bir kadın reklam spikeri sesi."
                : "Örn: Heyecanlı, enerjik ve gülümseyen bir reklam tonuyla konuş."
            }
            className="h-7 bg-background text-[11px]"
          />
        </div>
      )}

      {/* VoiceStudio TTS Model Seçici (OmniVoice vs VoxCPM2) */}
      {isVsSelected && vsModels.length > 1 && (
        <div className="grid grid-cols-2 gap-1.5">
          {vsModels.slice(0, 2).map((m) => {
            const active = vsModel === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => selectVsModel(m.id)}
                className={cn(
                  "flex flex-col items-start rounded-md border px-2.5 py-1.5 text-left transition-colors",
                  active
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border/70 bg-background text-muted-foreground hover:border-border hover:text-foreground",
                )}
              >
                <span className="text-[11px] font-medium leading-tight">
                  {m.id === "voxcpm2" ? "VoxCPM2 · Duygu" : m.id === "omnivoice" ? "OmniVoice · Hızlı" : m.id}
                </span>
                <span className="text-[9px] opacity-75">
                  {m.id === "voxcpm2" ? "48 kHz · parantezli ton" : "24 kHz · 600+ dil"}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* VoiceStudio Kalite Ön Ayarları */}
      {isVsSelected && (
        <div className="grid grid-cols-3 gap-1.5">
          {qualityPresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setNumStep(preset.numStep);
                setGuidanceScale(preset.cfg);
              }}
              className={cn(
                "flex flex-col items-center rounded-md border px-2 py-1.5 text-center transition-colors",
                activePreset === preset.id
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-border/70 bg-background text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              <span className="text-[11px] font-medium leading-tight">{preset.label}</span>
              <span className="text-[9px] opacity-75">{preset.hint}</span>
            </button>
          ))}
        </div>
      )}

      {/* VoxCPM2 Duygu & Tonlama Yönlendirmesi */}
      {isVoxCpm2 && (
        <div className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/60 p-2">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-medium text-foreground">
              Duygu & Tonlama Yönlendirmesi
            </span>
            {emotionPrompt.trim() && (
              <button
                type="button"
                onClick={() => setEmotionPrompt("")}
                className="text-[10px] text-muted-foreground hover:text-foreground"
              >
                Temizle
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {VOXCPM2_EMOTION_PRESETS.map((p) => {
              const active = emotionPrompt.trim() === p.cue;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setEmotionPrompt(active ? "" : p.cue)}
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <Input
            aria-label="Duygu ve tonlama tarifi"
            value={emotionPrompt}
            onChange={(e) => setEmotionPrompt(e.target.value)}
            placeholder="Örn: heyecanlı, sıcak, gülümseyerek (Türkçe veya İngilizce)"
            className="h-7 bg-background text-[11px]"
          />
        </div>
      )}

      {/* Dil + Konuşma Hızı */}
      <div className={cn("grid items-center gap-2", compact ? "grid-cols-1" : "grid-cols-[120px_1fr]")}>
        <Select value={lang} onValueChange={(v) => setLang(v as "tr" | "en" | "auto")}>
          <SelectTrigger aria-label="Konuşma dili" className="h-7 w-full bg-background text-[11px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="tr">Türkçe (TR)</SelectItem>
            <SelectItem value="en">English (EN)</SelectItem>
            <SelectItem value="auto">Otomatik Dil</SelectItem>
          </SelectContent>
        </Select>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
            <span>Konuşma Hızı</span>
            <span className="font-mono tabular-nums text-foreground">{speed.toFixed(2)}×</span>
          </div>
          <Slider
            aria-label="Konuşma hızı"
            value={[speed]}
            min={0.75}
            max={1.35}
            step={0.05}
            onValueChange={([v]) => setSpeed(Number(v.toFixed(2)))}
          />
        </div>
      </div>

      {/* Gelişmiş Breeze-TTS-2 Ayarları (Progressive Disclosure) */}
      {isBreezeSelected && (
        <div className="rounded-md border border-border/70 bg-background/60">
          <button
            type="button"
            onClick={() => setAdvancedOpen((o) => !o)}
            className="flex w-full items-center justify-between px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
          >
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="size-3" aria-hidden="true" />
              <span>Gelişmiş Breeze Ayarları</span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[10px] opacity-80">
              <span>CFG {breezeCfg.toFixed(1)}{seedText.trim() ? ` · #${seedText.trim()}` : ""}</span>
              {advancedOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            </span>
          </button>

          {advancedOpen && (
            <div className="flex flex-col gap-2.5 border-t border-border/60 px-2.5 py-2.5">
              <div className={cn("grid gap-2.5", compact ? "grid-cols-1" : "grid-cols-2")}>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>Yönlendirme Gücü (CFG)</span>
                    <span className="font-mono tabular-nums text-foreground">{breezeCfg.toFixed(1)}</span>
                  </div>
                  <Slider
                    aria-label="Breeze yönlendirme gücü CFG"
                    value={[breezeCfg]}
                    min={1.0}
                    max={6.0}
                    step={0.1}
                    onValueChange={([v]) => setBreezeCfg(Number(v.toFixed(1)))}
                  />
                  <span className="text-[9.5px] text-muted-foreground">
                    Duygu/Tasarım: 4.0 · Saf Klon: 1.5
                  </span>
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor={`bz-seed-${outputPrefix}`} className="text-[10px] text-muted-foreground">
                    Seed (tekrarlanabilir)
                  </Label>
                  <div className="flex gap-1">
                    <Input
                      id={`bz-seed-${outputPrefix}`}
                      type="number"
                      value={seedText}
                      onChange={(e) => setSeedText(e.target.value)}
                      placeholder="Rastgele"
                      className="h-7 flex-1 bg-background text-xs font-mono"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      title="Rastgele seed üret"
                      onClick={() => setSeedText(String(Math.floor(Math.random() * 999999) + 1))}
                      className="size-7 shrink-0"
                    >
                      <Dices className="size-3" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Gelişmiş VoiceStudio Ses Ayarları (Progressive Disclosure) */}
      {isVsSelected && (
        <div className="rounded-md border border-border/70 bg-background/60">
          <button
            type="button"
            onClick={() => setAdvancedOpen((o) => !o)}
            className="flex w-full items-center justify-between px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
          >
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="size-3" aria-hidden="true" />
              <span>Gelişmiş Ses Ayarları</span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[10px] opacity-80">
              <span>{numStep} adım · CFG {guidanceScale.toFixed(1)}</span>
              {advancedOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            </span>
          </button>

          {advancedOpen && (
            <div className="flex flex-col gap-2.5 border-t border-border/60 px-2.5 py-2.5">
              <div className={cn("grid gap-2.5", compact ? "grid-cols-1" : "grid-cols-2")}>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>İnce Adım (num_step)</span>
                    <span className="font-mono tabular-nums text-foreground">{numStep}</span>
                  </div>
                  <Slider
                    aria-label="İnce adım sayısı"
                    value={[numStep]}
                    min={isVoxCpm2 ? 6 : 8}
                    max={isVoxCpm2 ? 40 : 64}
                    step={2}
                    onValueChange={([v]) => setNumStep(Math.round(v))}
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>Klon Sadakati (CFG)</span>
                    <span className="font-mono tabular-nums text-foreground">{guidanceScale.toFixed(1)}</span>
                  </div>
                  <Slider
                    aria-label="Klon sadakati CFG"
                    value={[guidanceScale]}
                    min={1.0}
                    max={4.0}
                    step={0.1}
                    onValueChange={([v]) => setGuidanceScale(Number(v.toFixed(1)))}
                  />
                </div>
              </div>

              {/* OmniVoice için kapalı etiket çipleri */}
              {!isVoxCpm2 && (
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] text-muted-foreground">
                    Ton / Stil Vurgusu (OmniVoice etiketleri)
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {OMNIVOICE_TAGS.map((chip) => {
                      const active = instructTags.includes(chip.tag);
                      return (
                        <button
                          key={chip.tag}
                          type="button"
                          onClick={() => toggleOmniTag(chip.tag, chip.group)}
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-card text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Hedef Süre + Seed */}
              <div className={cn("grid gap-2", compact ? "grid-cols-1" : "grid-cols-2")}>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`vs-dur-${outputPrefix}`} className="text-[10px] text-muted-foreground">
                    Hedef Süre (sn · oto)
                  </Label>
                  <Input
                    id={`vs-dur-${outputPrefix}`}
                    type="number"
                    min={1}
                    max={120}
                    step={0.5}
                    value={targetDuration}
                    onChange={(e) => setTargetDuration(e.target.value)}
                    placeholder="Otomatik"
                    className="h-7 bg-background text-xs font-mono"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`vs-seed-${outputPrefix}`} className="text-[10px] text-muted-foreground">
                    Seed (tekrarlanabilir)
                  </Label>
                  <div className="flex gap-1">
                    <Input
                      id={`vs-seed-${outputPrefix}`}
                      type="number"
                      value={seedText}
                      onChange={(e) => setSeedText(e.target.value)}
                      placeholder="Rastgele"
                      className="h-7 flex-1 bg-background text-xs font-mono"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      title="Rastgele seed üret"
                      onClick={() => setSeedText(String(Math.floor(Math.random() * 999999) + 1))}
                      className="size-7 shrink-0"
                    >
                      <Dices className="size-3" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </div>

              {/* Denoise + Preprocess switches */}
              <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`vs-denoise-${outputPrefix}`} className="text-[10px] text-muted-foreground">
                    Referans gürültü temizleme (Denoise)
                  </Label>
                  <Switch
                    id={`vs-denoise-${outputPrefix}`}
                    checked={denoise}
                    onCheckedChange={setDenoise}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`vs-prep-${outputPrefix}`} className="text-[10px] text-muted-foreground">
                    Referans sessizlik kırpma (Preprocess)
                  </Label>
                  <Switch
                    id={`vs-prep-${outputPrefix}`}
                    checked={preprocessPrompt}
                    onCheckedChange={setPreprocessPrompt}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Metin Modu Seçici: Tek Metin vs Zaman Çizelgesi */}
      <div className="grid grid-cols-2 gap-1 rounded-md border border-border/70 bg-background/60 p-0.5">
        <button
          type="button"
          onClick={() => switchScriptMode("single")}
          className={cn(
            "rounded px-2 py-1 text-[11px] font-medium transition-colors",
            scriptMode === "single"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Tek Metin
        </button>
        <button
          type="button"
          onClick={() => switchScriptMode("timeline")}
          className={cn(
            "inline-flex items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors",
            scriptMode === "timeline"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Clock className="size-3" aria-hidden="true" />
          <span>Zaman Çizelgesi</span>
        </button>
      </div>

      {scriptMode === "single" ? (
        /* Metin alanı + Seslendir */
        <div className="flex flex-col gap-1.5">
          <Textarea
            rows={compact ? 2 : 3}
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            placeholder={
              isBreezeSelected
                ? "Sıradan hediyeleri unut! En güzel anın, parça parça birleşip kalıcı bir hatıraya dönüşsün."
                : isVoxCpm2
                  ? "(fısıldayarak) Yakından bakın…\n(heyecanlı, coşkulu) Tamamen el yapımı yeni koleksiyon!"
                  : placeholder
            }
            className="min-h-[58px] resize-y bg-background text-xs leading-relaxed"
          />
          {isBreezeSelected && (
            <div className="flex flex-wrap items-center justify-between gap-1">
              <div className="flex flex-wrap gap-1">
                {BREEZE_VOCAL_CHIPS.map((c) => (
                  <button
                    key={c.token}
                    type="button"
                    onClick={() => insertVocalEvent(c.token)}
                    className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground hover:border-primary hover:text-foreground"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <span className="text-[9.5px] text-muted-foreground">
                {breezeIsDesign
                  ? "Tek ses kimliği korunur"
                  : "Klonlu seste satır başında (fısıldayarak) gibi ton geçişi desteklenir"}
              </span>
            </div>
          )}
          {isVoxCpm2 && (
            <p className="text-[10px] leading-snug text-muted-foreground">
              İpucu: Klonlu profilde satır başında{" "}
              <code className="rounded bg-muted px-1 font-mono text-[9.5px] text-foreground">(fısıldayarak)</code> …{" "}
              <code className="rounded bg-muted px-1 font-mono text-[9.5px] text-foreground">(heyecanlı)</code> …
              yazabilirsiniz.
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {wordCount > 0 ? `${wordCount} kelime · ~${estSecs} sn` : `${sampleRate / 1000} kHz WAV · 0 CU`}
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy || !text.trim()}
              onClick={runSynthesize}
              className="h-7 gap-1.5 px-3 text-xs"
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="size-3.5" aria-hidden="true" />
              )}
              <span>{busy ? "Üretiliyor…" : "Seslendir"}</span>
            </Button>
          </div>
        </div>
      ) : (
        /* Zaman Çizelgesi Modu — Sessizlik Boşluklu Çok-Satırlı Master WAV */
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-1.5">
            {cues.map((row, idx) => {
              const overlap = timelinePreview.overlappingIds.has(row.id);
              return (
                <div
                  key={row.id}
                  className={cn(
                    "flex flex-col gap-1 rounded-md border p-2",
                    overlap ? "border-amber-500/60 bg-amber-500/5" : "border-border/70 bg-background/60",
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-medium text-muted-foreground">#{idx + 1}</span>
                      <div className="flex items-center gap-1">
                        <Input
                          aria-label={`Satır ${idx + 1} başlangıç saniyesi`}
                          type="number"
                          min={0}
                          max={300}
                          step={0.5}
                          value={row.start_s}
                          onChange={(e) => updateCueRow(row.id, { start_s: e.target.value })}
                          className="h-6 w-[60px] bg-background px-1.5 font-mono text-[11px]"
                        />
                        <span className="text-[10px] text-muted-foreground">sn</span>
                      </div>
                      {row.measuredEnd !== undefined && (
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 font-mono text-[9.5px]",
                            overlap
                              ? "bg-amber-500/20 text-amber-400"
                              : "bg-status-ready/15 text-status-ready",
                          )}
                        >
                          {Number(row.start_s || 0).toFixed(1)}–{row.measuredEnd.toFixed(1)} sn
                        </span>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={cues.length <= 1}
                      title="Satırı sil"
                      onClick={() => removeCueRow(row.id)}
                      className="size-6 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3" aria-hidden="true" />
                    </Button>
                  </div>
                  <Input
                    aria-label={`Satır ${idx + 1} konuşma metni`}
                    value={row.text}
                    onChange={(e) => updateCueRow(row.id, { text: e.target.value })}
                    placeholder={
                      idx === 0
                        ? "Örn: Sıradan hediyeleri unut!"
                        : idx === 1
                          ? "Örn: En güzel anın parça parça birleşsin."
                          : "Örn: Sevdiklerini şaşırtmak için hemen linke tıkla!"
                    }
                    className="h-7 bg-background text-xs"
                  />
                  {(isBreezeSelected || isVoxCpm2) && (
                    <Input
                      aria-label={`Satır ${idx + 1} özel duygu`}
                      value={row.instruct}
                      onChange={(e) => updateCueRow(row.id, { instruct: e.target.value })}
                      placeholder="Bu satıra özel duygu (boş = üstteki varsayılan)"
                      className="h-6 bg-background/80 text-[10.5px]"
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Satır Ekle + Toplam Süre */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addCueRow}
              className="h-6 gap-1 px-2 text-[10.5px]"
            >
              <Plus className="size-3" aria-hidden="true" />
              <span>Satır Ekle</span>
            </Button>

            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-muted-foreground">Toplam:</span>
              {[
                { label: "Oto", val: "" },
                { label: "5.1s", val: "5.1" },
                { label: "10s", val: "10" },
                { label: "14.3s", val: "14.3" },
                { label: "15s", val: "15" },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setTimelineTotal(opt.val)}
                  className={cn(
                    "rounded border px-1.5 py-0.5 font-mono text-[9.5px] transition-colors",
                    timelineTotal.trim() === opt.val
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              ))}
              <Input
                aria-label="Toplam ses süresi saniye"
                type="number"
                min={1}
                max={300}
                step={0.1}
                value={timelineTotal}
                onChange={(e) => setTimelineTotal(e.target.value)}
                placeholder="Oto"
                className="h-6 w-[64px] bg-background px-1.5 font-mono text-[10.5px]"
              />
            </div>
          </div>

          {/* Canlı Sessizlik / Konuşma Zaman Çubuğu */}
          <div className="flex flex-col gap-1 rounded-md border border-border/60 bg-background/70 px-2 py-1.5">
            <div className="relative h-3.5 w-full overflow-hidden rounded bg-muted/70">
              {timelinePreview.blocks.map((b) => {
                const leftPct = Math.min(100, (b.start / timelinePreview.total) * 100);
                const widthPct = Math.max(2, Math.min(100 - leftPct, (b.dur / timelinePreview.total) * 100));
                const isOver = timelinePreview.overlappingIds.has(b.id);
                return (
                  <div
                    key={b.id}
                    title={`#${b.idx + 1} (${b.start.toFixed(1)}–${b.end.toFixed(1)} sn${b.measured ? "" : " tahmini"}): ${b.text}`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className={cn(
                      "absolute inset-y-0.5 rounded-sm transition-all",
                      isOver ? "bg-amber-500/80" : b.measured ? "bg-status-ready/85" : "bg-primary/75",
                    )}
                  />
                );
              })}
            </div>
            <div className="flex items-center justify-between font-mono text-[9.5px] tabular-nums text-muted-foreground">
              <span>0 sn</span>
              <span>{(timelinePreview.total / 2).toFixed(1)} sn · koyu = sessizlik</span>
              <span>{timelinePreview.total.toFixed(1)} sn</span>
            </div>
          </div>

          {timelineWarnings.length > 0 && (
            <div className="flex items-start gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[10px] text-amber-300">
              <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
              <div className="flex flex-col gap-0.5">
                {timelineWarnings.map((w, i) => (
                  <span key={i}>{w}</span>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
              {activeCueCount} satır · {timelineTotal.trim() ? `${timelineTotal.trim()} sn hedef` : "otomatik süre"} · 0 CU
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy || activeCueCount === 0}
              onClick={runSynthesizeTimeline}
              className="h-7 gap-1.5 px-3 text-xs"
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="size-3.5" aria-hidden="true" />
              )}
              <span>{busy ? "Üretiliyor…" : "Zaman Çizelgesini Üret"}</span>
            </Button>
          </div>
        </div>
      )}

      {/* Anında Dinleme Çaları + Gerçek Mekân Akustiği (3D Oda IR Konvolüsyonu) */}
      {previewUrl && (
        <div className="flex flex-col gap-2 rounded-md border border-border/60 bg-background/80 p-2">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
            <span className="truncate font-mono text-foreground">
              {audioName || lastResult?.path?.split("/").pop() || "Ses kaydı"}
            </span>
            {lastResult && (
              <span className="shrink-0 font-mono tabular-nums">
                {lastResult.duration_s.toFixed(1)} sn · {lastResult.sample_rate / 1000} kHz
              </span>
            )}
          </div>
          <audio key={previewUrl} controls src={previewUrl} className="h-8 w-full" />
          {(lastResult?.path || audioName) && (
            <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2">
              <span className="text-[10px] font-medium text-muted-foreground">
                Mekân Akustiği (Gerçek MIT Oda IR · Stereo · De-ASMR · 0 CU)
              </span>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1fr_112px_138px_auto]">
                <Select value={roomPreset} onValueChange={setRoomPreset}>
                  <SelectTrigger aria-label="Mekân akustiği" className="h-7 bg-background text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="living_room_phone" className="text-xs">Oturma Odası · 1m (UGC)</SelectItem>
                    <SelectItem value="living_room_sunlit" className="text-xs">Aydınlık Salon · Pencere</SelectItem>
                    <SelectItem value="bedroom_cozy" className="text-xs">Yatak Odası · Yumuşak</SelectItem>
                    <SelectItem value="kitchen_bright" className="text-xs">Mutfak · Sert Yüzey</SelectItem>
                    <SelectItem value="office_desk" className="text-xs">Çalışma Odası · Masa</SelectItem>
                    <SelectItem value="cafe_ambient" className="text-xs">Kafe · Geniş Ahşap</SelectItem>
                    <SelectItem value="car_interior" className="text-xs">Araç İçi · Vlogger</SelectItem>
                    <SelectItem value="outdoor_street" className="text-xs">Dış Mekân · Açık Hava</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={roomDistance} onValueChange={(v) => setRoomDistance(v as "close" | "arm" | "room")}>
                  <SelectTrigger aria-label="Mikrofon mesafesi" className="h-7 bg-background text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="close" className="text-xs">Yakın (~40 cm)</SelectItem>
                    <SelectItem value="arm" className="text-xs">Normal (~1 m)</SelectItem>
                    <SelectItem value="room" className="text-xs">Uzak (~2 m)</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={roomMicProfile} onValueChange={(v) => setRoomMicProfile(v as "iphone_video" | "camera_shotgun" | "natural_room")}>
                  <SelectTrigger aria-label="Mikrofon profili" className="h-7 bg-background text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="iphone_video" className="text-xs">iPhone Video (UGC)</SelectItem>
                    <SelectItem value="camera_shotgun" className="text-xs">Kamera Mikrofonu</SelectItem>
                    <SelectItem value="natural_room" className="text-xs">Saf Gerçek Oda IR</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={roomBusy}
                  onClick={async () => {
                    const srcPath = lastResult?.path || (audioName ? `04_assets/audio/${audioName}` : "");
                    if (!srcPath) return;
                    setRoomBusy(true);
                    try {
                      const res = await api.voApplyRoomAcoustics(projectName, {
                        source_audio: srcPath,
                        preset: roomPreset,
                        distance: roomDistance,
                        mic_profile: roomMicProfile,
                        add_room_tone: true,
                        tame_breaths: true,
                        head_motion: true,
                        stereo: true,
                        sample_rate: sampleRate,
                      });
                      setLastResult(res.voiceover);
                      await onSynthesized(res);
                      notify("Gerçek MIT Oda IR + stereo mekân akustiği uygulandı (0 CU).", "success");
                    } catch (e) {
                      notify(e instanceof Error ? e.message : "Mekân akustiği uygulanamadı.", "error");
                    } finally {
                      setRoomBusy(false);
                    }
                  }}
                  className="h-7 px-2.5 text-[11px]"
                >
                  {roomBusy ? <Loader2 className="size-3 animate-spin" /> : "Odaya Yerleştir"}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
