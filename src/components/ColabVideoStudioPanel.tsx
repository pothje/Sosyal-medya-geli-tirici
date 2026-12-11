import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Code2,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Play,
  PlugZap,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { StudioProject } from '../utils/studioEngine';
import {
  COLAB_CAMERA_MOTION_LABELS,
  COLAB_ENGINE_META,
  buildColabBridgeSnippet,
  buildColabGeneratePayload,
  loadColabAssets,
  loadColabConfig,
  removeColabAsset,
  saveColabAsset,
  saveColabConfig,
  type ColabAspectRatio,
  type ColabCameraMotion,
  type ColabConnectionConfig,
  type ColabEngineId,
  type ColabStudioAsset,
} from '../utils/colabStudio';
import { copyTextReliably } from '../utils/studioProductivity';
import type { StageHandoffIntent } from '../utils/pipelineContinuity';
import { sortStudioCardsByWeight } from '../utils/cardHierarchy';
import { useCardSortPreferences } from '../hooks/useCardSortPreferences';
import { HierarchySection } from './HierarchySection';
import { StudioCard } from './StudioCard';
import { resolveProductPhotoSrc } from './StudioHubView';

interface ColabVideoStudioPanelProps {
  project: StudioProject;
  activeSceneId?: string;
  handoffIntent?: StageHandoffIntent | null;
  onSelectScene?: (sceneId: string) => void;
  onAssetsChanged?: () => void;
  onNotify: (message: string) => void;
  onJumpToPostProduction: (sceneId?: string) => void;
}

const ASPECT_RATIOS: ColabAspectRatio[] = ['9:16', '16:9', '1:1', '4:5'];

export const ColabVideoStudioPanel: React.FC<ColabVideoStudioPanelProps> = ({
  project,
  activeSceneId,
  handoffIntent,
  onSelectScene,
  onAssetsChanged,
  onNotify,
  onJumpToPostProduction,
}) => {
  const { prefs: sortPrefs } = useCardSortPreferences();
  const [config, setConfig] = useState<ColabConnectionConfig>(() => loadColabConfig());
  const [showBridgeSettings, setShowBridgeSettings] = useState(false);
  const [showSnippet, setShowSnippet] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [connStatus, setConnStatus] = useState<{
    state: 'idle' | 'connected' | 'error';
    message: string;
    latencyMs?: number;
  }>({ state: 'idle', message: '' });

  const [engine, setEngine] = useState<ColabEngineId>(handoffIntent?.colabEngine ?? 'flux3_klein');
  const initialSceneId = handoffIntent?.sceneId ?? activeSceneId ?? project.scenes[0]?.id ?? 'S01';
  const [selectedSceneId, setSelectedSceneId] = useState<string>(initialSceneId);
  const initialSceneObj = project.scenes.find((s) => s.id === initialSceneId) ?? project.scenes[0];
  const [prompt, setPrompt] = useState<string>(
    (handoffIntent?.colabEngine ?? 'flux3_klein') === 'minimax_h3'
      ? (initialSceneObj?.motionPrompt || initialSceneObj?.imagePrompt || project.concept)
      : (initialSceneObj?.imagePrompt || project.visualAnchor || '')
  );
  const [negativePrompt, setNegativePrompt] = useState<string>(project.negativePrompt ?? '');
  const [aspectRatio, setAspectRatio] = useState<ColabAspectRatio>(project.aspectRatio === '16:9' ? '16:9' : '9:16');
  const [steps, setSteps] = useState<number>(20);
  const [guidanceScale, setGuidanceScale] = useState<number>(3.5);
  const [seedText, setSeedText] = useState<string>('');
  const [durationSec, setDurationSec] = useState<5 | 6 | 10>(5);
  const [fps, setFps] = useState<24 | 30>(24);
  const [cameraMotion, setCameraMotion] = useState<ColabCameraMotion>('subtle_dolly_in');

  const productPhotoSrc = resolveProductPhotoSrc(project.productPhoto?.url);
  const [referenceImageUrl, setReferenceImageUrl] = useState<string | null>(
    handoffIntent?.referenceImageUrl ?? productPhotoSrc
  );
  const [assets, setAssets] = useState<ColabStudioAsset[]>(() => loadColabAssets(project.id));
  const [assetFilter, setAssetFilter] = useState<'all' | 'image' | 'video'>('all');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  // Reload project-specific assets and default scene prompt when switching active project
  useEffect(() => {
    const nextAssets = loadColabAssets(project.id);
    setAssets(nextAssets);
    const targetScene =
      project.scenes.find((s) => s.id === (handoffIntent?.sceneId ?? activeSceneId)) ?? project.scenes[0];
    const nextEngine = handoffIntent?.colabEngine ?? engine;
    setSelectedSceneId(targetScene?.id ?? 'S01');
    setPrompt(
      nextEngine === 'minimax_h3'
        ? (targetScene?.motionPrompt || targetScene?.imagePrompt || project.concept)
        : (targetScene?.imagePrompt || project.visualAnchor || '')
    );
    setNegativePrompt(project.negativePrompt ?? '');
    setReferenceImageUrl(handoffIntent?.referenceImageUrl ?? resolveProductPhotoSrc(project.productPhoto?.url));
    setGenError(null);
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep reference image synced automatically if user uploaded a photo in Stage 01
  useEffect(() => {
    if (!referenceImageUrl && productPhotoSrc) {
      setReferenceImageUrl(productPhotoSrc);
    }
  }, [productPhotoSrc, referenceImageUrl]);

  // Apply incoming Apple-style cross-stage handoff intents immediately (e.g. from Stage 01 Hook or Stage 03 Scene sc-3)
  useEffect(() => {
    if (!handoffIntent) return;
    const nextEngine = handoffIntent.colabEngine ?? engine;
    const targetSceneId = handoffIntent.sceneId ?? selectedSceneId;
    const sc = project.scenes.find((s) => s.id === targetSceneId) ?? project.scenes[0];
    setEngine(nextEngine);
    if (sc) {
      setSelectedSceneId(sc.id);
      onSelectScene?.(sc.id);
      setPrompt(
        nextEngine === 'minimax_h3'
          ? (sc.motionPrompt || sc.imagePrompt)
          : (sc.imagePrompt || sc.visualNote)
      );
    }
    if (handoffIntent.referenceImageUrl !== undefined) {
      setReferenceImageUrl(
        handoffIntent.referenceImageUrl
          ? resolveProductPhotoSrc(handoffIntent.referenceImageUrl)
          : productPhotoSrc
      );
    } else if (nextEngine === 'minimax_h3' && sc) {
      const kf = assets.find((a) => a.sceneId === sc.id && a.mediaType === 'image');
      if (kf) setReferenceImageUrl(kf.mediaUrl);
    }
    setGenError(null);
  }, [handoffIntent?.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeScene = useMemo(
    () => project.scenes.find((s) => s.id === selectedSceneId) ?? project.scenes[0] ?? null,
    [project.scenes, selectedSceneId]
  );

  const filteredAssets = useMemo(() => {
    if (assetFilter === 'all') return assets;
    return assets.filter((a) => a.mediaType === assetFilter);
  }, [assets, assetFilter]);

  const updateConfig = (patch: Partial<ColabConnectionConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      saveColabConfig(next);
      return next;
    });
  };

  const handleSelectScene = (sceneId: string, nextEngine: ColabEngineId = engine) => {
    setSelectedSceneId(sceneId);
    onSelectScene?.(sceneId);
    const sc = project.scenes.find((s) => s.id === sceneId);
    if (!sc) return;
    setPrompt(nextEngine === 'minimax_h3' ? sc.motionPrompt || sc.imagePrompt : sc.imagePrompt || sc.visualNote);
    // If switching to MiniMax H3 and we already have a FLUX keyframe for this scene, attach it automatically
    if (nextEngine === 'minimax_h3') {
      const sceneKeyframe = assets.find((a) => a.sceneId === sceneId && a.mediaType === 'image');
      if (sceneKeyframe) setReferenceImageUrl(sceneKeyframe.mediaUrl);
    }
  };

  const handleSwitchEngine = (nextEngine: ColabEngineId) => {
    setEngine(nextEngine);
    setGenError(null);
    if (activeScene) {
      setPrompt(
        nextEngine === 'minimax_h3'
          ? activeScene.motionPrompt || activeScene.imagePrompt
          : activeScene.imagePrompt || activeScene.visualNote
      );
      if (nextEngine === 'minimax_h3') {
        const sceneKeyframe = assets.find((a) => a.sceneId === activeScene.id && a.mediaType === 'image');
        if (sceneKeyframe) setReferenceImageUrl(sceneKeyframe.mediaUrl);
      }
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setConnStatus({ state: 'idle', message: '' });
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
      const data = (await res.json()) as { ok?: boolean; latencyMs?: number; error?: string; models?: string[] };
      if (!res.ok || !data.ok) {
        setConnStatus({ state: 'error', message: data.error || 'Colab sunucusuna bağlanılamadı.' });
      } else {
        setConnStatus({
          state: 'connected',
          latencyMs: data.latencyMs,
          message: `Bağlı (${data.latencyMs ?? 0} ms) · ${Array.isArray(data.models) ? data.models.join(', ') : 'FLUX 3 Klein, MiniMax H3'}`,
        });
        onNotify('Colab Video Studio bağlantısı doğrulandı');
      }
    } catch {
      setConnStatus({ state: 'error', message: 'Bağlantı testi sırasında sunucuya ulaşılamadı.' });
    } finally {
      setTestingConn(false);
    }
  };

  const handleGenerate = async () => {
    setGenError(null);
    if (!prompt.trim()) {
      setGenError('Üretim başlatmak için sahne promptunu yaz veya bir sahneden çek.');
      return;
    }
    if (!config.baseUrl.trim()) {
      setShowBridgeSettings(true);
      setGenError('Önce Colab Video Studio sunucu URL’sini bağlayın (ör. https://xxxx.ngrok-free.app).');
      return;
    }

    setGenerating(true);
    try {
      const parsedSeed = seedText.trim() && Number.isFinite(Number(seedText)) ? Number(seedText) : null;
      const payload = buildColabGeneratePayload({
        engine,
        sceneId: activeScene?.id ?? selectedSceneId,
        sceneTitle: activeScene?.title ?? 'Özel Sahne',
        prompt,
        negativePrompt,
        aspectRatio,
        steps,
        guidanceScale,
        seed: parsedSeed,
        durationSec,
        fps,
        cameraMotion,
        referenceImageUrl,
      });

      const endpointPath = engine === 'minimax_h3' ? config.minimaxEndpointPath : config.fluxEndpointPath;
      const res = await fetch('/api/colab/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: config.baseUrl,
          authToken: config.authToken,
          engine,
          endpointPath,
          payload,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        mediaUrl?: string;
        mediaType?: 'image' | 'video';
        seed?: number | null;
        latencyMs?: number;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.mediaUrl) {
        setGenError(data.error || 'Colab üretimi tamamlanamadı.');
        return;
      }

      const newAsset: ColabStudioAsset = {
        id: `COLAB-${Date.now()}`,
        projectId: project.id,
        sceneId: activeScene?.id ?? selectedSceneId,
        sceneTitle: activeScene?.title ?? 'Sahne',
        engine,
        mediaType: data.mediaType ?? (engine === 'minimax_h3' ? 'video' : 'image'),
        mediaUrl: data.mediaUrl,
        prompt: prompt.trim(),
        aspectRatio,
        seed: data.seed ?? parsedSeed,
        durationSec: engine === 'minimax_h3' ? durationSec : undefined,
        cameraMotion: engine === 'minimax_h3' ? cameraMotion : undefined,
        latencyMs: data.latencyMs,
        createdAt: new Date().toISOString(),
      };

      const nextList = saveColabAsset(newAsset);
      setAssets(nextList);
      onAssetsChanged?.();
      onNotify(
        engine === 'flux3_klein'
          ? 'FLUX 3 Klein karesi kütüphaneye kaydedildi'
          : 'MiniMax H3 videosu kütüphaneye kaydedildi'
      );
    } catch {
      setGenError('Colab üretim isteği gönderilemedi. Bağlantıyı kontrol edin.');
    } finally {
      setGenerating(false);
    }
  };

  const handlePipeKeyframeToMinimax = (asset: ColabStudioAsset) => {
    setEngine('minimax_h3');
    setSelectedSceneId(asset.sceneId);
    setReferenceImageUrl(asset.mediaUrl);
    const sc = project.scenes.find((s) => s.id === asset.sceneId);
    setPrompt(sc?.motionPrompt || asset.prompt);
    onNotify(`${asset.sceneId} karesi MiniMax H3 başlangıç karesi olarak aktarıldı`);
  };

  const handleCopyPrompt = async () => {
    const ok = await copyTextReliably(prompt);
    onNotify(ok ? 'Prompt panoya kopyalandı' : 'Pano kopyalama izni alınamadı');
  };

  const handleCopySnippet = async () => {
    const ok = await copyTextReliably(buildColabBridgeSnippet());
    if (ok) {
      setCopiedSnippet(true);
      onNotify('Colab FastAPI köprü kodu panoya kopyalandı');
      window.setTimeout(() => setCopiedSnippet(false), 1800);
    }
  };

  const sortedRows = useMemo(
    () =>
      sortStudioCardsByWeight(
        [
          { id: 'colab-workspace-row', tier: 'primary' as const, category: 'production' as const, baseImportance: 60, orderIndex: 0 },
          { id: 'colab-bridge-row', tier: 'utility' as const, category: 'utility' as const, baseImportance: 50, orderIndex: 1 },
        ],
        sortPrefs
      ),
    [sortPrefs]
  );

  const sortedWorkspaceCols = useMemo(
    () =>
      sortStudioCardsByWeight(
        [
          { id: 'colab-desk', tier: 'primary' as const, category: 'production' as const, baseImportance: 60, orderIndex: 0 },
          { id: 'colab-library', tier: 'secondary' as const, category: 'production' as const, baseImportance: 52, orderIndex: 1 },
        ],
        sortPrefs
      ),
    [sortPrefs]
  );

  const deskSection = (
    <HierarchySection
      key="colab-desk"
      tier="primary"
      singular
      title="Üretim Masası — FLUX 3 Klein & MiniMax H3"
      meta={engine === 'flux3_klein' ? 'Görsel / Keyframe' : 'Video (I2V / T2V)'}
      testId="colab-section-primary"
    >
          <StudioCard tier="primary" padding="lg" impasto="gallery" topBloom>
            <div className="relative z-10 space-y-4">
            {/* Engine Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Colab üretim motoru"
                className="inline-grid grid-cols-2 p-1 rounded-xl bg-[#120E0B] border border-[#F2E8D5]/[0.09] gap-1 w-full sm:w-auto"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={engine === 'flux3_klein'}
                  data-testid="colab-engine-flux3-btn"
                  onClick={() => handleSwitchEngine('flux3_klein')}
                  className={`inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    engine === 'flux3_klein'
                      ? 'bg-[#282019] text-[#F5F1E8] shadow-[0_1px_2px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(242,232,213,0.10)]'
                      : 'text-[var(--color-ink-muted)] hover:text-[#F5F1E8]'
                  }`}
                >
                  <ImageIcon className={`w-3.5 h-3.5 shrink-0 ${engine === 'flux3_klein' ? 'text-[var(--color-accent)]' : ''}`} />
                  <span>FLUX 3 Klein</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={engine === 'minimax_h3'}
                  data-testid="colab-engine-minimax-btn"
                  onClick={() => handleSwitchEngine('minimax_h3')}
                  className={`inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    engine === 'minimax_h3'
                      ? 'bg-[#282019] text-[#F5F1E8] shadow-[0_1px_2px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(242,232,213,0.10)]'
                      : 'text-[var(--color-ink-muted)] hover:text-[#F5F1E8]'
                  }`}
                >
                  <Film className={`w-3.5 h-3.5 shrink-0 ${engine === 'minimax_h3' ? 'text-[var(--color-accent)]' : ''}`} />
                  <span>MiniMax H3</span>
                </button>
              </div>
            </div>

            <p className="text-xs text-[var(--color-ink-secondary)]">
              {COLAB_ENGINE_META[engine].tagline}
            </p>

            {/* Scene Prompt Sync Bar with Live Per-Scene Production Status */}
            {project.scenes.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--color-ink-muted)]">
                  <span>Sahne Seç (Prompt &amp; Medya Senkronu)</span>
                  <span className="font-mono tabular-nums">{project.scenes.length} sahne</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {project.scenes.map((sc) => {
                    const isSelected = sc.id === selectedSceneId;
                    const hasImg = assets.some((a) => a.sceneId === sc.id && a.mediaType === 'image');
                    const hasVid = assets.some((a) => a.sceneId === sc.id && a.mediaType === 'video');
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        data-testid={`colab-scene-${sc.id}`}
                        onClick={() => handleSelectScene(sc.id)}
                        className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#F2E8D5]/[0.10] text-[#F5F1E8] border border-[var(--color-accent)]/60'
                            : 'bg-[#120E0B] text-[var(--color-ink-secondary)] border border-[#F2E8D5]/[0.08] hover:text-[#F5F1E8] hover:border-[#F2E8D5]/[0.16]'
                        }`}
                      >
                        <span className="font-mono text-[var(--color-accent)]">{sc.id}</span>
                        <span className="truncate max-w-[125px]">{sc.title}</span>
                        {hasVid ? (
                          <span className="font-mono text-[10px] text-[var(--color-ready)] shrink-0">✓ Vid</span>
                        ) : hasImg ? (
                          <span className="font-mono text-[10px] text-[var(--color-accent)] shrink-0">✓ Kare</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Reference / First-Frame Image Slot */}
            <div className="rounded-xl border border-[#F2E8D5]/[0.09] bg-[#120E0B] p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {referenceImageUrl ? (
                  <img
                    src={referenceImageUrl}
                    alt="Referans kare"
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-lg object-cover border border-[#F2E8D5]/[0.12] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-lg bg-[#F2E8D5]/[0.03] border border-[#F2E8D5]/[0.08] flex items-center justify-center shrink-0">
                    <ImageIcon className="w-4 h-4 text-[var(--color-ink-muted)]" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#F5F1E8]">
                    {engine === 'minimax_h3' ? 'Başlangıç Karesi (I2V First Frame)' : 'Referans Ürün Görseli (İsteğe Bağlı)'}
                  </div>
                  <p className="text-[11px] text-[var(--color-ink-muted)] truncate">
                    {referenceImageUrl
                      ? 'Aktif görsel Colab isteğine eklenecek'
                      : 'Metinden sıfırdan üretim (T2I / T2V) modunda'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {productPhotoSrc && referenceImageUrl !== productPhotoSrc && (
                  <button
                    type="button"
                    onClick={() => setReferenceImageUrl(productPhotoSrc)}
                    className="h-7 px-2.5 rounded-lg border border-[#F2E8D5]/[0.12] text-[11px] text-[var(--color-ink-secondary)] hover:text-[#F5F1E8] hover:bg-[#F2E8D5]/[0.06] transition-colors cursor-pointer"
                  >
                    Ürün Fotosu
                  </button>
                )}
                {referenceImageUrl && (
                  <button
                    type="button"
                    onClick={() => setReferenceImageUrl(null)}
                    className="h-7 px-2.5 rounded-lg border border-[#F2E8D5]/[0.12] text-[11px] text-[var(--color-ink-muted)] hover:text-[#FCA5A5] transition-colors cursor-pointer"
                  >
                    Temizle
                  </button>
                )}
              </div>
            </div>

            {/* Prompt & Negative Prompt */}
            <div className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#F5F1E8]">
                  {engine === 'flux3_klein' ? 'FLUX 3 Klein Görsel Promptu' : 'MiniMax H3 Hareket & Sahne Promptu'}
                </span>
                <textarea
                  rows={4}
                  data-testid="colab-prompt-input"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Üretmek istediğin kareyi veya kamera hareketini detaylıca yaz..."
                  className="w-full rounded-xl border border-[#F2E8D5]/[0.10] bg-[#120E0B] p-3 text-xs text-[#F5F1E8] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]/60 resize-y transition-colors"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--color-ink-muted)]">Negatif Prompt (Kaçınılacaklar)</span>
                <input
                  type="text"
                  value={negativePrompt}
                  onChange={(e) => setNegativePrompt(e.target.value)}
                  placeholder="blurry, distorted, low-res, watermark, plastic sheen"
                  className="w-full h-9 px-3 rounded-xl border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs text-[var(--color-ink-secondary)] focus:outline-none focus:border-[var(--color-accent)]/60 transition-colors"
                />
              </label>
            </div>

            {/* Engine Controls Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <label className="space-y-1">
                <span className="block text-[11px] text-[var(--color-ink-muted)]">En-Boy Oranı</span>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as ColabAspectRatio)}
                  className="w-full h-9 px-2.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs font-mono text-[#F5F1E8] focus:outline-none focus:border-[var(--color-accent)]/60"
                >
                  {ASPECT_RATIOS.map((r) => (
                    <option key={r} value={r} className="bg-[#14100C]">{r}</option>
                  ))}
                </select>
              </label>

              {engine === 'flux3_klein' ? (
                <>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[var(--color-ink-muted)]">Adım (Steps)</span>
                    <input
                      type="number"
                      min={4}
                      max={50}
                      value={steps}
                      onChange={(e) => setSteps(Number(e.target.value) || 20)}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs font-mono text-[#F5F1E8] tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[var(--color-ink-muted)]">CFG Ölçeği</span>
                    <input
                      type="number"
                      step={0.5}
                      min={1}
                      max={15}
                      value={guidanceScale}
                      onChange={(e) => setGuidanceScale(Number(e.target.value) || 3.5)}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs font-mono text-[#F5F1E8] tabular-nums"
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[var(--color-ink-muted)]">Süre</span>
                    <select
                      value={durationSec}
                      onChange={(e) => setDurationSec(Number(e.target.value) as 5 | 6 | 10)}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs font-mono text-[#F5F1E8]"
                    >
                      <option value={5} className="bg-[#14100C]">5 sn</option>
                      <option value={6} className="bg-[#14100C]">6 sn</option>
                      <option value={10} className="bg-[#14100C]">10 sn</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-[var(--color-ink-muted)]">FPS</span>
                    <select
                      value={fps}
                      onChange={(e) => setFps(Number(e.target.value) as 24 | 30)}
                      className="w-full h-9 px-2.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs font-mono text-[#F5F1E8]"
                    >
                      <option value={24} className="bg-[#14100C]">24 fps</option>
                      <option value={30} className="bg-[#14100C]">30 fps</option>
                    </select>
                  </label>
                </>
              )}

              <label className="space-y-1">
                <span className="block text-[11px] text-[var(--color-ink-muted)]">Seed (Opsiyonel)</span>
                <input
                  type="text"
                  value={seedText}
                  onChange={(e) => setSeedText(e.target.value.replace(/[^\d]/g, ''))}
                  placeholder="Rastgele"
                  className="w-full h-9 px-2.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs font-mono text-[#F5F1E8] tabular-nums"
                />
              </label>
            </div>

            {engine === 'minimax_h3' && (
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--color-ink-muted)]">Kamera Hareketi (MiniMax H3)</span>
                <select
                  value={cameraMotion}
                  onChange={(e) => setCameraMotion(e.target.value as ColabCameraMotion)}
                  className="w-full h-9 px-3 rounded-xl border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs text-[#F5F1E8]"
                >
                  {(Object.keys(COLAB_CAMERA_MOTION_LABELS) as ColabCameraMotion[]).map((m) => (
                    <option key={m} value={m} className="bg-[#14100C]">
                      {COLAB_CAMERA_MOTION_LABELS[m].label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {genError && (
              <p role="alert" className="text-xs text-[#FCA5A5] bg-[#F26D6D]/10 border border-[#F26D6D]/30 rounded-xl px-3.5 py-2.5">
                {genError}
              </p>
            )}

            <div className="pt-3 border-t border-[#F2E8D5]/[0.08] flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                data-testid="colab-generate-btn"
                disabled={generating}
                onClick={() => void handleGenerate()}
                className="inline-flex items-center justify-center gap-2 h-9 px-4 rounded-lg bg-[#F5F1E8] hover:bg-white text-[#14100C] text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {generating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : engine === 'flux3_klein' ? (
                  <Sparkles className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>
                  {generating
                    ? 'Colab GPU Üretiyor…'
                    : engine === 'flux3_klein'
                      ? 'FLUX 3 Klein ile Kare Üret'
                      : 'MiniMax H3 ile Video Üret'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyPrompt()}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#F2E8D5]/[0.04] hover:bg-[#F2E8D5]/[0.09] text-xs font-medium text-[var(--color-ink-secondary)] hover:text-[#F5F1E8] transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Promptu Kopyala</span>
              </button>
            </div>
            </div>
          </StudioCard>
    </HierarchySection>
  );

  const librarySection = (
    <HierarchySection
      key="colab-library"
      tier="secondary"
      singular
      title="Proje Medya Kütüphanesi"
      meta={`${assets.length} çıktı`}
      testId="colab-section-secondary"
    >
          <StudioCard tier="secondary" padding="md" impasto="medium" className="flex flex-col">
            <div className="relative z-10 flex-1 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11.5px] text-[var(--color-ink-muted)]">
                FLUX 3 Klein kareleri ve MiniMax H3 klipleri
              </p>
              <div className="flex items-center gap-0.5 rounded-lg bg-[#120E0B] border border-[#F2E8D5]/[0.09] p-0.5 text-[11px]">
                {(['all', 'image', 'video'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setAssetFilter(f)}
                    className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                      assetFilter === f ? 'bg-[#282019] text-[#F5F1E8] font-medium' : 'text-[var(--color-ink-muted)] hover:text-[#F5F1E8]'
                    }`}
                  >
                    {f === 'all' ? `Tümü (${assets.length})` : f === 'image' ? 'FLUX' : 'MiniMax'}
                  </button>
                ))}
              </div>
            </div>

            {filteredAssets.length === 0 ? (
              <div className="flex-1 rounded-xl border border-dashed border-[#F2E8D5]/[0.12] bg-[#120E0B] px-5 py-16 min-h-[360px] flex flex-col items-center justify-center text-center space-y-2.5">
                <Film className="w-6 h-6 text-[var(--color-ink-muted)] mx-auto" />
                <p className="text-sm font-medium text-[#F5F1E8]">Henüz Colab çıktısı yok</p>
                <p className="text-xs text-[var(--color-ink-muted)] max-w-xs mx-auto leading-relaxed">
                  Soldan bir sahne seçip FLUX 3 Klein ile kare üret, ardından tek tıkla MiniMax H3’e aktar.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[620px] overflow-y-auto pr-1">
                {filteredAssets.map((asset) => {
                  const isPortrait = asset.aspectRatio === '9:16' || asset.aspectRatio === '4:5';
                  return (
                    <div
                      key={asset.id}
                      className="rounded-xl border border-[#F2E8D5]/[0.10] bg-[#120F0C] overflow-hidden flex flex-col justify-between"
                    >
                      <div
                        className={`relative bg-black/40 ${isPortrait ? 'aspect-[4/5]' : 'aspect-[4/3]'} flex items-center justify-center overflow-hidden`}
                      >
                        {asset.mediaType === 'video' ? (
                          <video src={asset.mediaUrl} controls className="w-full h-full object-cover" />
                        ) : (
                          <img src={asset.mediaUrl} alt={asset.sceneTitle} className="w-full h-full object-cover" />
                        )}
                      </div>
                      <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums">
                            <span>
                              <span className="text-[var(--color-accent)] font-semibold">{asset.sceneId}</span> ·{' '}
                              {COLAB_ENGINE_META[asset.engine].shortName}
                            </span>
                            <span>{asset.aspectRatio}</span>
                          </div>
                          <p className="text-xs text-[var(--color-ink-secondary)] line-clamp-2 leading-relaxed">{asset.prompt}</p>
                        </div>
                        <div className="pt-2 border-t border-[#F2E8D5]/[0.07] flex flex-wrap items-center justify-between gap-2">
                          {asset.mediaType === 'image' ? (
                            <button
                              type="button"
                              onClick={() => handlePipeKeyframeToMinimax(asset)}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[var(--color-accent-soft)] hover:bg-[var(--color-accent)]/30 border border-[var(--color-accent)]/40 text-[11px] font-semibold text-[#F5F1E8] cursor-pointer"
                            >
                              <span>MiniMax H3</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onJumpToPostProduction(asset.sceneId)}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[var(--color-ready-soft)] border border-[var(--color-ready)]/40 text-[11px] font-semibold text-[var(--color-ready)] cursor-pointer"
                            >
                              <span>Post-Prod.</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          )}

                          <div className="flex items-center gap-1">
                            <a
                              href={asset.mediaUrl}
                              download={`${asset.sceneId}-${asset.engine}.${asset.mediaType === 'video' ? 'mp4' : 'png'}`}
                              aria-label="İndir"
                              className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--color-ink-muted)] hover:text-[#F5F1E8] hover:bg-[#F2E8D5]/[0.07]"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                setAssets(removeColabAsset(asset.id, project.id));
                                onAssetsChanged?.();
                              }}
                              aria-label="Çıktıyı sil"
                              className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--color-ink-muted)] hover:text-[#FCA5A5] hover:bg-[#F26D6D]/15 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            </div>
          </StudioCard>
    </HierarchySection>
  );

  const bridgeSection = (
    <HierarchySection
      key="colab-bridge-row"
      tier="utility"
      title="Colab Sunucu Köprüsü & Bağlantı Ayarları"
      subtitle="Ngrok / Cloudflare tünelini tek seferde bağla; üretim masası arka planda bu köprüyü kullanır"
      meta={connStatus.state === 'connected' ? 'Bağlı' : config.baseUrl ? 'URL Kayıtlı' : 'Bağlantı Bekliyor'}
      testId="colab-section-utility"
    >
        <StudioCard tier="utility" impasto={false} padding="sm">
          <div className="relative z-10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-[#F2E8D5]/[0.05] border border-[#F2E8D5]/[0.10] flex items-center justify-center shrink-0">
                  <PlugZap className={`w-3.5 h-3.5 ${connStatus.state === 'connected' ? 'text-[var(--color-ready)]' : 'text-[var(--color-accent)]'}`} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#F5F1E8]">Colab Video Studio Köprüsü</div>
                  <p className="text-[11px] text-[var(--color-ink-muted)] truncate">
                    {connStatus.state === 'connected'
                      ? connStatus.message
                      : config.baseUrl
                        ? `Hedef: ${config.baseUrl}`
                        : 'Google Colab notebook tünel URL’ni bağla (Ngrok / Cloudflare / Gradio)'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="colab-toggle-snippet-btn"
                  onClick={() => setShowSnippet((v) => !v)}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#F2E8D5]/[0.04] hover:bg-[#F2E8D5]/[0.09] text-[11px] font-medium text-[var(--color-ink-secondary)] hover:text-[#F5F1E8] transition-colors cursor-pointer"
                >
                  <Code2 className="w-3.5 h-3.5 text-[var(--color-accent)]" />
                  <span>Colab Bağlantı Kodu</span>
                </button>
                <button
                  type="button"
                  data-testid="colab-toggle-settings-btn"
                  onClick={() => setShowBridgeSettings((v) => !v)}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#F2E8D5]/[0.04] hover:bg-[#F2E8D5]/[0.09] text-[11px] font-medium text-[var(--color-ink-secondary)] hover:text-[#F5F1E8] transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Uç Nokta Ayarları</span>
                </button>
              </div>
            </div>

            {/* Compact URL + Test Row */}
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-[var(--color-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="url"
                  data-testid="colab-base-url-input"
                  value={config.baseUrl}
                  onChange={(e) => updateConfig({ baseUrl: e.target.value })}
                  placeholder="https://xxxx.ngrok-free.app veya https://xxxx.trycloudflare.com"
                  aria-label="Colab Video Studio Sunucu URL"
                  className="w-full h-8 pl-9 pr-3 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs font-mono text-[#F5F1E8] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]/60"
                />
              </div>
              <button
                type="button"
                data-testid="colab-test-conn-btn"
                disabled={testingConn}
                onClick={() => void handleTestConnection()}
                className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-[#F2E8D5]/[0.07] hover:bg-[#F2E8D5]/[0.13] border border-[#F2E8D5]/[0.12] text-xs font-medium text-[#F5F1E8] transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {testingConn ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--color-accent)]" /> : <PlugZap className="w-3.5 h-3.5 text-[var(--color-accent)]" />}
                <span>{testingConn ? 'Test Ediliyor…' : 'Bağlantıyı Test Et'}</span>
              </button>
            </div>

            {connStatus.state === 'error' && (
              <p role="alert" className="text-xs text-[#FCA5A5] bg-[#F26D6D]/10 border border-[#F26D6D]/30 rounded-lg px-3 py-2">
                {connStatus.message}
              </p>
            )}

            {showBridgeSettings && (
              <div className="pt-2 border-t border-[#F2E8D5]/[0.08] grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[var(--color-ink-muted)]">Bearer Token (İsteğe Bağlı)</span>
                  <input
                    type="password"
                    value={config.authToken}
                    onChange={(e) => updateConfig({ authToken: e.target.value })}
                    placeholder="Boş bırakılabilir"
                    className="w-full h-8 px-2.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs font-mono text-[#F5F1E8] focus:outline-none focus:border-[var(--color-accent)]/60"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[var(--color-ink-muted)]">FLUX 3 Klein Yolu</span>
                  <input
                    type="text"
                    value={config.fluxEndpointPath}
                    onChange={(e) => updateConfig({ fluxEndpointPath: e.target.value })}
                    className="w-full h-8 px-2.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs font-mono text-[#F5F1E8] focus:outline-none focus:border-[var(--color-accent)]/60"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[var(--color-ink-muted)]">MiniMax H3 Yolu</span>
                  <input
                    type="text"
                    value={config.minimaxEndpointPath}
                    onChange={(e) => updateConfig({ minimaxEndpointPath: e.target.value })}
                    className="w-full h-8 px-2.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#120E0B] text-xs font-mono text-[#F5F1E8] focus:outline-none focus:border-[var(--color-accent)]/60"
                  />
                </label>
              </div>
            )}

            {showSnippet && (
              <div className="pt-2 border-t border-[#F2E8D5]/[0.08] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#F5F1E8]">
                    Mevcut Colab Video Studio Notebook’una Eklenecek FastAPI Köprü Hücresi
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopySnippet()}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[#F5F1E8] hover:bg-white text-[#14100C] text-[11px] font-semibold cursor-pointer"
                  >
                    {copiedSnippet ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedSnippet ? 'Kopyalandı' : 'Kodu Kopyala'}</span>
                  </button>
                </div>
                <pre className="p-3 rounded-xl bg-[#100C09] border border-[#F2E8D5]/[0.09] text-[11px] font-mono text-[var(--color-ink-secondary)] overflow-x-auto max-h-56">
                  {buildColabBridgeSnippet()}
                </pre>
              </div>
            )}
          </div>
        </StudioCard>
    </HierarchySection>
  );

  const deskFirst = sortedWorkspaceCols[0]?.id === 'colab-desk';

  return (
    <div data-testid="colab-video-studio-panel" className="space-y-7">
      {sortedRows.map((row) =>
        row.id === 'colab-workspace-row' ? (
          <div
            key="colab-workspace-row"
            className={`grid grid-cols-1 ${
              deskFirst
                ? 'xl:grid-cols-[minmax(0,1.45fr)_minmax(0,0.85fr)]'
                : 'xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.45fr)]'
            } gap-5 xl:gap-6 items-start`}
          >
            {sortedWorkspaceCols.map((col) => (col.id === 'colab-desk' ? deskSection : librarySection))}
          </div>
        ) : (
          bridgeSection
        )
      )}
    </div>
  );
};
