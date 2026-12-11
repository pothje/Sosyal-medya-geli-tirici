import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  PlugZap,
  Sparkles,
  Trash2,
  Video,
  Wand2,
} from 'lucide-react';
import type { StudioProject } from '../utils/studioEngine';
import {
  COLAB_CAMERA_MOTION_LABELS,
  COLAB_ENGINE_META,
  buildColabBridgeSnippet,
  buildColabGeneratePayload,
  loadColabConfig,
  saveColabConfig,
  type ColabAspectRatio,
  type ColabCameraMotion,
  type ColabConnectionConfig,
  type ColabEngineId,
  type ColabStudioAsset,
} from '../utils/colabStudio';
import type { ColabSceneHandoff } from '../utils/studioWorkflowEngine';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';

interface ColabStudioStageProps {
  project: StudioProject;
  resolvedProductPhotoUrl: string | null;
  handoff: ColabSceneHandoff | null;
  assets: ColabStudioAsset[];
  onAssetCreated: (asset: ColabStudioAsset) => void;
  onAssetRemoved: (assetId: string) => void;
  onGoToPost: () => void;
}

const ASPECT_RATIOS: ColabAspectRatio[] = ['9:16', '16:9', '1:1', '4:5'];
const DURATIONS: Array<5 | 6 | 10> = [5, 6, 10];
const CAMERA_MOTIONS = Object.keys(COLAB_CAMERA_MOTION_LABELS) as ColabCameraMotion[];

export const ColabStudioStage: React.FC<ColabStudioStageProps> = ({
  project,
  resolvedProductPhotoUrl,
  handoff,
  assets,
  onAssetCreated,
  onAssetRemoved,
  onGoToPost,
}) => {
  const [config, setConfig] = useState<ColabConnectionConfig>(() => loadColabConfig());
  const [showBridgeSetup, setShowBridgeSetup] = useState(false);
  const [showSnippet, setShowSnippet] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const [testingHealth, setTestingHealth] = useState(false);
  const [healthStatus, setHealthStatus] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [engine, setEngine] = useState<ColabEngineId>('flux3_klein');
  const [selectedSceneId, setSelectedSceneId] = useState<string>(
    project.scenes[0]?.id ?? 'custom'
  );
  const [prompt, setPrompt] = useState<string>(
    project.scenes[0]?.studioPipeline?.masterPack?.firstFramePrompt ||
      project.scenes[0]?.imagePrompt ||
      project.visualAnchor ||
      project.concept ||
      ''
  );
  const [negativePrompt, setNegativePrompt] = useState<string>(
    project.scenes[0]?.studioPipeline?.masterPack?.negativePrompt ||
      project.negativePrompt ||
      'warped edges, plastic gloss, flickering shadows, text artifacts'
  );
  const [aspectRatio, setAspectRatio] = useState<ColabAspectRatio>(
    project.aspectRatio === '16:9' ? '16:9' : '9:16'
  );
  const [steps, setSteps] = useState(20);
  const [guidanceScale, setGuidanceScale] = useState(3.5);
  const [durationSec, setDurationSec] = useState<5 | 6 | 10>(5);
  const [fps, setFps] = useState<24 | 30>(24);
  const [cameraMotion, setCameraMotion] = useState<ColabCameraMotion>('subtle_dolly_in');
  const [referenceImageUrl, setReferenceImageUrl] = useState<string | null>(
    resolvedProductPhotoUrl
  );

  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);

  // Sync handoff directly whenever a Production scene dispatches to Colab Studio
  useEffect(() => {
    if (!handoff) return;
    setEngine(handoff.engine);
    setSelectedSceneId(handoff.sceneId);
    setPrompt(handoff.prompt);
    setNegativePrompt(handoff.negativePrompt);
    setAspectRatio(handoff.aspectRatio);
    setReferenceImageUrl(handoff.referenceImageUrl ?? resolvedProductPhotoUrl);
    setGenerateError(null);
  }, [handoff, resolvedProductPhotoUrl]);

  // Reset scene default when switching active project
  useEffect(() => {
    if (handoff && project.scenes.some((s) => s.id === handoff.sceneId)) return;
    const first = project.scenes[0];
    if (first) {
      setSelectedSceneId(first.id);
      setPrompt(
        first.studioPipeline?.masterPack?.firstFramePrompt ||
          first.imagePrompt ||
          project.visualAnchor ||
          ''
      );
      setNegativePrompt(
        first.studioPipeline?.masterPack?.negativePrompt || project.negativePrompt || ''
      );
    }
    setReferenceImageUrl(resolvedProductPhotoUrl);
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedScene = useMemo(
    () => project.scenes.find((s) => s.id === selectedSceneId) ?? null,
    [project.scenes, selectedSceneId]
  );

  const applyScenePrompt = (sceneId: string, nextEngine: ColabEngineId) => {
    setSelectedSceneId(sceneId);
    const sc = project.scenes.find((s) => s.id === sceneId);
    if (!sc) return;
    const mp = sc.studioPipeline?.masterPack;
    const nextPrompt =
      nextEngine === 'minimax_h3'
        ? mp?.videoMotionPrompt || sc.motionPrompt || sc.imagePrompt || sc.title
        : mp?.firstFramePrompt || sc.imagePrompt || project.visualAnchor || sc.title;
    setPrompt(nextPrompt.trim());
    setNegativePrompt((mp?.negativePrompt || project.negativePrompt || '').trim());
  };

  const updateConfig = (patch: Partial<ColabConnectionConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    saveColabConfig(next);
  };

  const handleTestHealth = async () => {
    setTestingHealth(true);
    setHealthStatus(null);
    try {
      const res = await fetch('/api/colab/health', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: config.baseUrl,
          authToken: config.authToken,
          healthEndpointPath: config.healthEndpointPath,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latencyMs?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setHealthStatus({
          ok: false,
          message:
            data.error ||
            'Colab sunucusuna erişilemedi. Tünel adresini ve açık notebook hücresini kontrol edin.',
        });
      } else {
        setHealthStatus({
          ok: true,
          message: `Colab köprüsü aktif (${data.latencyMs ?? 0} ms)`,
        });
        setShowBridgeSetup(false);
      }
    } catch {
      setHealthStatus({
        ok: false,
        message: 'Bağlantı testi başarısız oldu.',
      });
    } finally {
      setTestingHealth(false);
    }
  };

  const handleGenerate = async () => {
    if (generating) return;
    if (!config.baseUrl.trim()) {
      setShowBridgeSetup(true);
      setGenerateError(
        'Önce Colab Studio tünel adresinizi (ngrok / Cloudflare / Gradio) girin.'
      );
      return;
    }
    if (!prompt.trim()) {
      setGenerateError('Üretim başlatmak için sahne promptunu doldurun.');
      return;
    }

    setGenerating(true);
    setGenerateError(null);
    try {
      const endpointPath =
        engine === 'flux3_klein' ? config.fluxEndpointPath : config.minimaxEndpointPath;

      const payload = buildColabGeneratePayload({
        engine,
        sceneId: selectedSceneId,
        sceneTitle: selectedScene?.title ?? project.title,
        prompt,
        negativePrompt,
        aspectRatio,
        steps,
        guidanceScale,
        seed: null,
        durationSec,
        fps,
        cameraMotion,
        referenceImageUrl,
      });

      const res = await fetch('/api/colab/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: config.baseUrl,
          authToken: config.authToken,
          endpointPath,
          engine,
          payload,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        mediaUrl?: string;
        mediaType?: 'image' | 'video';
        seed?: number | null;
        latencyMs?: number;
        error?: string;
      };

      if (!res.ok || !data.mediaUrl) {
        setGenerateError(
          data.error || 'Colab Studio üretim yanıtı alınamadı. Notebook loglarını kontrol edin.'
        );
        return;
      }

      const created: ColabStudioAsset = {
        id: `CA-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: project.id,
        sceneId: selectedSceneId,
        sceneTitle: selectedScene?.title ?? project.title,
        engine,
        mediaType: data.mediaType ?? COLAB_ENGINE_META[engine].mediaType,
        mediaUrl: data.mediaUrl,
        prompt: prompt.trim(),
        aspectRatio,
        seed: data.seed ?? null,
        durationSec: engine === 'minimax_h3' ? durationSec : undefined,
        cameraMotion: engine === 'minimax_h3' ? cameraMotion : undefined,
        latencyMs: data.latencyMs,
        createdAt: new Date().toISOString(),
      };
      onAssetCreated(created);
    } catch {
      setGenerateError('Colab Studio üretim isteği gönderilemedi.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(buildColabBridgeSnippet());
      setCopiedSnippet(true);
      window.setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const engineMeta = COLAB_ENGINE_META[engine];

  return (
    <section
      aria-label="Colab Studio görsel ve video üretimi"
      data-testid="colab-studio-stage"
      className="space-y-5 pb-4"
    >
      {/* Header + Engine Switcher + Bridge Toggle */}
      <StudioCard variant="elevated" padding="md" className="space-y-4">
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Film className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
            <h2 className="font-display text-[17px] sm:text-[18px] font-semibold text-[#F3F1EC] tracking-tight">
              04 · Colab Studio
            </h2>
          </div>

          <button
            type="button"
            data-testid="colab-bridge-toggle"
            onClick={() => setShowBridgeSetup((v) => !v)}
            className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/[0.14] bg-[#14110E] hover:bg-[#221C16] hover:border-[var(--color-accent)]/60 text-xs font-medium text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] cursor-pointer shrink-0"
          >
            <PlugZap
              className={`w-3.5 h-3.5 ${
                config.baseUrl.trim() ? 'text-[var(--color-ready)]' : 'text-[var(--color-accent)]'
              }`}
            />
            <span>
              {config.baseUrl.trim() ? 'Colab Bağlantısı Ayarlı' : 'Colab Sunucusu Bağla'}
            </span>
            {showBridgeSetup ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* Collapsible Colab Bridge Configuration */}
        {showBridgeSetup && (
          <div
            data-testid="colab-bridge-panel"
            className="relative z-10 rounded-xl border border-white/[0.09] bg-[#120F0C] p-4 space-y-3"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="text-[11px] font-medium text-[var(--color-ink-muted)]">
                  Colab Tünel URL (ngrok / trycloudflare / gradio.live / localhost)
                </span>
                <input
                  type="url"
                  data-testid="colab-url-input"
                  value={config.baseUrl}
                  onChange={(e) => updateConfig({ baseUrl: e.target.value })}
                  placeholder="https://xxxx.ngrok-free.app"
                  className="w-full h-9 rounded-lg bg-[#1A1511] border border-white/[0.10] px-3 text-xs text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[11px] font-medium text-[var(--color-ink-muted)]">
                  Güvenlik Token’ı (Opsiyonel Bearer)
                </span>
                <input
                  type="password"
                  value={config.authToken}
                  onChange={(e) => updateConfig({ authToken: e.target.value })}
                  placeholder="BRIDGE_TOKEN tanımladıysanız girin"
                  className="w-full h-9 rounded-lg bg-[#1A1511] border border-white/[0.10] px-3 text-xs text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="colab-health-btn"
                  disabled={testingHealth}
                  onClick={() => void handleTestHealth()}
                  className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E18] hover:bg-[#332920] border border-white/[0.14] text-xs font-semibold text-[#F3F1EC] cursor-pointer disabled:opacity-50"
                >
                  {testingHealth ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <PlugZap className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                  )}
                  <span>Bağlantıyı Test Et</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowSnippet((v) => !v)}
                  className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.10] bg-[#1A1511] hover:bg-[#241D17] text-xs text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] cursor-pointer"
                >
                  <Code2 className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                  <span>{showSnippet ? 'Notebook Kodunu Gizle' : 'Colab Köprü Kodu'}</span>
                </button>
              </div>

              {healthStatus && (
                <span
                  className={`text-xs font-medium ${
                    healthStatus.ok ? 'text-[var(--color-ready)]' : 'text-[#FCA5A5]'
                  }`}
                >
                  {healthStatus.message}
                </span>
              )}
            </div>

            {showSnippet && (
              <div className="rounded-lg border border-white/[0.08] bg-[#0B0907] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-[var(--color-ink-muted)]">
                    FastAPI Köprü Hücresi (FLUX 3 Klein + MiniMax H3)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopySnippet()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-accent)] hover:text-[#F3F1EC] cursor-pointer"
                  >
                    {copiedSnippet ? (
                      <>
                        <Check className="w-3 h-3 text-[var(--color-ready)]" />
                        <span className="text-[var(--color-ready)]">Kopyalandı</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Kodu Kopyala</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="text-[11px] font-mono text-[var(--color-ink-secondary)] overflow-x-auto max-h-56 leading-relaxed">
                  {buildColabBridgeSnippet()}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Engine Switcher & Scene Selector */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 pt-1">
          <StudioTabBar ariaLabel="Colab üretim motoru" className="gap-1.5">
            {(['flux3_klein', 'minimax_h3'] as const).map((engId, idx) => (
              <StudioTabButton
                key={engId}
                idKey={`colab-eng-${engId}`}
                index={idx}
                selected={engine === engId}
                role="button"
                size="sm"
                testId={`colab-engine-${engId}`}
                onClick={() => {
                  setEngine(engId);
                  if (selectedScene) {
                    applyScenePrompt(selectedScene.id, engId);
                  }
                }}
              >
                {engId === 'flux3_klein' ? (
                  <ImageIcon className="w-3.5 h-3.5" />
                ) : (
                  <Video className="w-3.5 h-3.5" />
                )}
                <span>{COLAB_ENGINE_META[engId].name}</span>
              </StudioTabButton>
            ))}
          </StudioTabBar>

          {project.scenes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[var(--color-ink-muted)] mr-1">Sahne:</span>
              {project.scenes.map((scene, idx) => {
                const active = selectedSceneId === scene.id;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    data-testid={`colab-scene-btn-${scene.id}`}
                    data-active={active ? 'true' : 'false'}
                    onClick={() => applyScenePrompt(scene.id, engine)}
                    title={scene.title}
                    className={`btn-tactile btn-tactile-tab px-2.5 py-1 rounded-lg font-mono text-[11px] font-semibold cursor-pointer ${
                      active
                        ? 'btn-tactile-selected bg-[var(--color-accent)] text-[#0E0B09]'
                        : 'bg-[#14110E] border border-white/[0.10] text-[var(--color-ink-secondary)] hover:bg-[#241D17] hover:text-[#F3F1EC]'
                    }`}
                  >
                    S{String(idx + 1).padStart(2, '0')}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Prompt + Controls Grid */}
        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 space-y-3">
            <label className="space-y-1 block">
              <span className="flex items-center justify-between text-[11.5px] font-medium text-[var(--color-ink-secondary)]">
                <span>
                  {engine === 'flux3_klein'
                    ? 'İlk Kare / Ürün Fotoğrafı Promptu (T2I)'
                    : 'Video Hareket Promptu (I2V / T2V)'}
                </span>
                {selectedScene && (
                  <span className="font-mono text-[10.5px] text-[var(--color-accent)]">
                    {selectedScene.title}
                  </span>
                )}
              </span>
              <textarea
                rows={4}
                data-testid="colab-prompt-textarea"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={engineMeta.tagline}
                className="w-full rounded-xl bg-[#120F0C] border border-white/[0.10] focus:border-[var(--color-accent)] p-3 text-xs text-[#F3F1EC] leading-relaxed focus:outline-none"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] text-[var(--color-ink-muted)]">Negatif Prompt</span>
              <input
                type="text"
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
                className="w-full h-9 rounded-xl bg-[#120F0C] border border-white/[0.08] focus:border-[var(--color-accent)] px-3 text-xs font-mono text-[var(--color-ink-secondary)] focus:outline-none"
              />
            </label>
          </div>

          <div className="lg:col-span-4 rounded-xl border border-white/[0.08] bg-[#120F0C] p-3.5 flex flex-col justify-between gap-3">
            <div className="space-y-3">
              {/* Aspect Ratio */}
              <div className="space-y-1">
                <span className="text-[11px] text-[var(--color-ink-muted)]">Kadraj Oranı</span>
                <div className="grid grid-cols-4 gap-1">
                  {ASPECT_RATIOS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      data-active={aspectRatio === r ? 'true' : 'false'}
                      onClick={() => setAspectRatio(r)}
                      className={`btn-tactile btn-tactile-tab py-1.5 rounded-lg font-mono text-[11px] font-semibold cursor-pointer ${
                        aspectRatio === r
                          ? 'btn-tactile-selected bg-[#2C241D] text-[#F3F1EC] border border-[var(--color-accent)]/70'
                          : 'bg-[#181410] text-[var(--color-ink-muted)] border border-white/[0.08] hover:bg-[#241D17] hover:text-[#F3F1EC]'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              {engine === 'flux3_klein' ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1 block">
                    <span className="text-[11px] text-[var(--color-ink-muted)]">
                      Adım ({steps})
                    </span>
                    <input
                      type="range"
                      min={8}
                      max={40}
                      value={steps}
                      onChange={(e) => setSteps(Number(e.target.value))}
                      className="w-full accent-[var(--color-accent)]"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-[11px] text-[var(--color-ink-muted)]">
                      CFG ({guidanceScale.toFixed(1)})
                    </span>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      step={0.5}
                      value={guidanceScale}
                      onChange={(e) => setGuidanceScale(Number(e.target.value))}
                      className="w-full accent-[var(--color-accent)]"
                    />
                  </label>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-[11px] text-[var(--color-ink-muted)]">Süre</span>
                      <div className="grid grid-cols-3 gap-1">
                        {DURATIONS.map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setDurationSec(d)}
                            className={`py-1 rounded-md font-mono text-[11px] cursor-pointer ${
                              durationSec === d
                                ? 'bg-[#2C241D] text-[#F3F1EC] border border-[var(--color-accent)]/60'
                                : 'bg-[#181410] text-[var(--color-ink-muted)] border border-white/[0.06]'
                            }`}
                          >
                            {d}s
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] text-[var(--color-ink-muted)]">FPS</span>
                      <div className="grid grid-cols-2 gap-1">
                        {([24, 30] as const).map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => setFps(f)}
                            className={`py-1 rounded-md font-mono text-[11px] cursor-pointer ${
                              fps === f
                                ? 'bg-[#2C241D] text-[#F3F1EC] border border-[var(--color-accent)]/60'
                                : 'bg-[#181410] text-[var(--color-ink-muted)] border border-white/[0.06]'
                            }`}
                          >
                            {f}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <label className="space-y-1 block">
                    <span className="text-[11px] text-[var(--color-ink-muted)]">Kamera Hareketi</span>
                    <select
                      value={cameraMotion}
                      onChange={(e) => setCameraMotion(e.target.value as ColabCameraMotion)}
                      className="w-full h-8 rounded-lg bg-[#1A1511] border border-white/[0.10] px-2.5 text-xs text-[#F3F1EC] focus:outline-none focus:border-[var(--color-accent)]"
                    >
                      {CAMERA_MOTIONS.map((m) => (
                        <option key={m} value={m}>
                          {COLAB_CAMERA_MOTION_LABELS[m].label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {/* Reference Frame Indicator */}
              {referenceImageUrl && (
                <div className="flex items-center gap-2.5 pt-1 border-t border-white/[0.07]">
                  <img
                    src={referenceImageUrl}
                    alt="Referans kare"
                    className="w-10 h-10 rounded-lg object-cover border border-white/[0.12] shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-[#F3F1EC] truncate">
                      {engine === 'minimax_h3' ? 'İlk Kare (I2V) Bağlı' : 'Referans Ürün Bağlı'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setReferenceImageUrl(null)}
                      className="text-[10.5px] text-[var(--color-ink-muted)] hover:text-[#FCA5A5] cursor-pointer"
                    >
                      Referansı kaldır
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              data-testid="colab-generate-btn"
              disabled={generating}
              onClick={() => void handleGenerate()}
              className="btn-tactile btn-tactile-primary w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#0E0B09] text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {generating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Colab’da Üretiliyor…</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>
                    {engine === 'flux3_klein'
                      ? 'FLUX 3 Klein ile Görsel Üret'
                      : 'MiniMax H3 ile Video Üret'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {generateError && (
          <div
            data-testid="colab-generate-error"
            className="relative z-10 rounded-xl px-3.5 py-2.5 bg-[#F26D6D]/12 border border-[#F26D6D]/30 text-xs text-[#FCA5A5]"
          >
            {generateError}
          </div>
        )}
      </StudioCard>

      {/* Project Generated Assets Gallery */}
      <StudioCard variant="surface" padding="md" className="space-y-3.5">
        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--color-accent)]" />
            <h3 className="font-display text-[15px] font-semibold text-[#F3F1EC]">
              Üretilen Proje Medyaları
            </h3>
            <span className="font-mono text-xs text-[var(--color-ink-muted)] tabular-nums">
              ({assets.length})
            </span>
          </div>

          <button
            type="button"
            data-testid="colab-next-post-btn"
            onClick={onGoToPost}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-accent)] hover:text-[#F3F1EC] transition-colors cursor-pointer"
          >
            <span>Post-Prodüksiyon’a Geç</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {assets.length === 0 ? (
          <div className="relative z-10 rounded-xl border border-dashed border-white/[0.10] bg-[#120F0C] p-5 text-center">
            <p className="text-xs text-[var(--color-ink-muted)]">
              Henüz medya üretilmedi.
            </p>
          </div>
        ) : (
          <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {assets.map((asset) => (
              <article
                key={asset.id}
                className="rounded-xl border border-white/[0.08] bg-[#120F0C] overflow-hidden flex flex-col"
              >
                <div className="relative aspect-[9/12] bg-[#0B0907] overflow-hidden">
                  {asset.mediaType === 'video' ? (
                    <video
                      src={asset.mediaUrl}
                      controls
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <img
                      src={asset.mediaUrl}
                      alt={asset.sceneTitle}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>

                <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono text-[var(--color-ink-muted)]">
                      <span className="text-[var(--color-accent)] font-semibold">
                        {COLAB_ENGINE_META[asset.engine].shortName}
                      </span>
                      <span>{asset.aspectRatio}</span>
                    </div>
                    <p className="text-xs font-semibold text-[#F3F1EC] truncate">
                      {asset.sceneTitle}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                    {asset.mediaType === 'image' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEngine('minimax_h3');
                          setReferenceImageUrl(asset.mediaUrl);
                          if (asset.sceneId) applyScenePrompt(asset.sceneId, 'minimax_h3');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-accent)] hover:text-[#F3F1EC] cursor-pointer"
                      >
                        <Video className="w-3 h-3" />
                        <span>Video Yap (I2V)</span>
                      </button>
                    ) : (
                      <span className="text-[11px] font-mono text-[var(--color-ready)]">
                        {asset.durationSec ?? 5} sn video
                      </span>
                    )}

                    <div className="flex items-center gap-2">
                      <a
                        href={asset.mediaUrl}
                        download={`${asset.sceneId}-${asset.engine}.${
                          asset.mediaType === 'video' ? 'mp4' : 'png'
                        }`}
                        className="text-[var(--color-ink-muted)] hover:text-[#F3F1EC]"
                        title="İndir"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => onAssetRemoved(asset.id)}
                        className="text-[var(--color-ink-muted)] hover:text-[#FCA5A5] cursor-pointer"
                        title="Sil"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </StudioCard>
    </section>
  );
};
