import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Film,
  Layers,
  Loader2,
  MessageSquare,
} from 'lucide-react';
import type { ColabEngineId } from '../utils/colabStudio';
import {
  AspectRatio,
  CAMERA_ANGLE_META,
  StudioProject,
  VIDEO_ENGINE_META,
  VideoEngine,
  evaluateDurationTarget,
} from '../utils/studioEngine';
import {
  StudioSubAgentId,
  computePipelineProgress,
  deriveShortSceneTheme,
} from '../utils/studioSubAgents';
import { ImpastoBorderFrame, ImpastoTabBackdrop } from './ImpastoSurface';
import {
  getImpastoTabPreset,
  getImpastoTabSurfaceClass,
} from '../utils/impastoTabStyles';
import { SceneSubAgentDrawer } from './SceneSubAgentDrawer';

interface HubStoryboardPanelProps {
  project: StudioProject;
  runningSubAgent: { sceneId: string; agentId: StudioSubAgentId } | null;
  runningFullPipelineSceneId: string | null;
  subAgentError: string | null;
  onPatchProject: (patch: Partial<StudioProject>) => void;
  onAskDirector: (prefill: string) => void;
  onRunSingleSubAgent: (
    sceneId: string,
    agentId: StudioSubAgentId,
    options?: { themeBrief?: string; directorNote?: string }
  ) => Promise<boolean>;
  onRunFullSubAgentPipeline: (
    sceneId: string,
    themeBrief: string
  ) => Promise<void>;
  onSendToColab?: (sceneId: string, engine: ColabEngineId) => void;
}

const ENGINES: VideoEngine[] = ['wan', 'minimax', 'ltx'];
const RATIOS: AspectRatio[] = ['9:16', '16:9'];

function formatTimecode(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const HubStoryboardPanel: React.FC<HubStoryboardPanelProps> = ({
  project,
  runningSubAgent,
  runningFullPipelineSceneId,
  subAgentError,
  onPatchProject,
  onAskDirector,
  onRunSingleSubAgent,
  onRunFullSubAgentPipeline,
  onSendToColab,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showDna, setShowDna] = useState(false);
  const [activePipelineSceneId, setActivePipelineSceneId] = useState<string | null>(null);

  const duration = evaluateDurationTarget(project.scenes);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((curr) => (curr === key ? null : curr)), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const activeSceneIndex = activePipelineSceneId
    ? project.scenes.findIndex((s) => s.id === activePipelineSceneId)
    : -1;
  const activeScene = activeSceneIndex >= 0 ? project.scenes[activeSceneIndex] : null;

  let runningSec = 0;

  return (
    <div data-testid="hub-storyboard-panel" className="space-y-5">
      {/* Compact Technical Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--color-rule)]">
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[var(--color-ink-muted)] tabular-nums">
          <span className="text-[var(--color-ink)] font-semibold">
            {project.scenes.length} Sahne
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={
              duration.status === 'exact'
                ? 'text-[var(--color-ready)]'
                : 'text-[var(--color-accent)]'
            }
          >
            {duration.totalSec} sn / 30 sn
          </span>
          <span aria-hidden="true">·</span>
          <span>{VIDEO_ENGINE_META[project.targetEngine].label}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Video motoru"
            className="impasto-tab-group inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)]"
          >
            {ENGINES.map((engine, idx) => {
              const selected = project.targetEngine === engine;
              const preset = getImpastoTabPreset(idx);
              return (
                <button
                  key={engine}
                  type="button"
                  data-active={selected ? 'true' : 'false'}
                  onClick={() => onPatchProject({ targetEngine: engine })}
                  className={`group px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap cursor-pointer ${getImpastoTabSurfaceClass({
                    isSelected: selected,
                  })}`}
                >
                  <ImpastoTabBackdrop
                    deskId={`sb-engine-${engine}`}
                    maskClass={preset.maskClass}
                    cropClass={preset.cropClass}
                    pigmentHex={preset.pigmentHex}
                    isSelected={selected}
                    density="compact"
                  />
                  <span className="relative z-10">{VIDEO_ENGINE_META[engine].shortLabel}</span>
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Kadraj oranı"
            className="impasto-tab-group inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)]"
          >
            {RATIOS.map((ratio, idx) => {
              const selected = project.aspectRatio === ratio;
              const preset = getImpastoTabPreset(idx + 3);
              return (
                <button
                  key={ratio}
                  type="button"
                  data-active={selected ? 'true' : 'false'}
                  onClick={() => onPatchProject({ aspectRatio: ratio })}
                  className={`group px-2.5 py-1 rounded-md border text-[11px] font-mono whitespace-nowrap cursor-pointer ${getImpastoTabSurfaceClass({
                    isSelected: selected,
                  })}`}
                >
                  <ImpastoTabBackdrop
                    deskId={`sb-ratio-${ratio}`}
                    maskClass={preset.maskClass}
                    cropClass={preset.cropClass}
                    pigmentHex={preset.pigmentHex}
                    isSelected={selected}
                    density="compact"
                  />
                  <span className="relative z-10">{ratio}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Collapsible Technical Visual DNA */}
      {(project.productPhoto || project.visualAnchor) && (
        <div className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-surface)]">
          <button
            type="button"
            onClick={() => setShowDna((v) => !v)}
            aria-expanded={showDna}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <span className="text-xs font-semibold text-[var(--color-ink)]">
              Görsel DNA & Teknik Referans
            </span>
            {showDna ? (
              <ChevronUp className="w-4 h-4 text-[var(--color-ink-muted)] shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[var(--color-ink-muted)] shrink-0" />
            )}
          </button>

          {showDna && (
            <div className="px-4 pb-4 pt-3 border-t border-[var(--color-rule)] grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {project.productPhoto?.materialNotes && (
                <div className="space-y-1">
                  <p className="text-[var(--color-ink-muted)]">Malzeme & Doku</p>
                  <p className="text-[var(--color-ink-secondary)] leading-relaxed">
                    {project.productPhoto.materialNotes}
                  </p>
                </div>
              )}
              {project.productPhoto?.lightingMood && (
                <div className="space-y-1">
                  <p className="text-[var(--color-ink-muted)]">Işık Atmosferi</p>
                  <p className="text-[var(--color-ink-secondary)] leading-relaxed">
                    {project.productPhoto.lightingMood}
                  </p>
                </div>
              )}
              {project.visualAnchor && (
                <div className="space-y-1">
                  <p className="text-[var(--color-ink-muted)]">Görsel Çapa</p>
                  <p className="text-[var(--color-ink-secondary)] leading-relaxed">
                    {project.visualAnchor}
                  </p>
                </div>
              )}
              {project.negativePrompt && (
                <div className="space-y-1">
                  <p className="text-[var(--color-ink-muted)]">Negatif Prompt</p>
                  <p className="font-mono text-[11px] text-[var(--color-ink-muted)] leading-relaxed">
                    {project.negativePrompt}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Concise Visual Storyboard Cards -> Dispatch to 6-Department Studio Sub-Agents */}
      {project.scenes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--color-rule-strong)] bg-[var(--color-surface)] p-8 text-center space-y-3">
          <p className="text-sm text-[var(--color-ink-secondary)]">
            Bu projede henüz sahne teması oluşturulmadı.
          </p>
          <button
            type="button"
            onClick={() =>
              onAskDirector(
                'Bu ürün için 30 saniyelik, 5 sahneli kısa storyboard teması kur.'
              )
            }
            className="btn-tactile btn-tactile-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#0B0D10] text-xs font-semibold cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Yönetmenden Sahne Akışı İste</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {project.scenes.map((scene, index) => {
            const start = runningSec;
            runningSec += scene.durationSec;
            const cameraMeta = CAMERA_ANGLE_META[scene.cameraAngle];
            const theme = deriveShortSceneTheme(scene);
            const progress = computePipelineProgress(scene.studioPipeline);
            const masterPack = scene.studioPipeline?.masterPack ?? null;
            const isRunningThisScene =
              runningFullPipelineSceneId === scene.id ||
              runningSubAgent?.sceneId === scene.id;
            const copyKey = `master-${scene.id}`;

            return (
              <article
                key={scene.id}
                data-testid="storyboard-scene-card"
                className="group relative overflow-hidden rounded-2xl border border-[var(--color-rule)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-3.5 transition-shadow duration-300 hover:shadow-[0_14px_30px_-14px_rgba(0,0,0,0.60)]"
              >
                <ImpastoBorderFrame
                  thickness="thin"
                  variant="hover"
                  className="z-10"
                />
                {/* Compact Header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[var(--color-ink-muted)] tabular-nums">
                      <span className="text-[var(--color-accent)] font-semibold">
                        Sahne {String(index + 1).padStart(2, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {formatTimecode(start)} – {formatTimecode(runningSec)} ({scene.durationSec} sn)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{cameraMeta?.shortLabel ?? scene.cameraAngle}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          progress.isComplete
                            ? 'text-[var(--color-ready)]'
                            : 'text-[var(--color-ink-muted)]'
                        }
                      >
                        {progress.isComplete
                          ? '6/6 Branş Hazır'
                          : progress.completedCount > 0
                          ? `${progress.completedCount}/6 Branş`
                          : 'Kısa Tema'}
                      </span>
                    </div>
                    <h3 className="font-display text-base font-semibold text-[var(--color-ink)]">
                      {scene.title}
                    </h3>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {masterPack && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(
                            copyKey,
                            `FIRST FRAME (T2I):\n${masterPack.firstFramePrompt}\n\nVIDEO MOTION (I2V):\n${masterPack.videoMotionPrompt}\n\nAUDIO / FOLEY:\n${masterPack.audioPrompt}\n\nNEGATIVE:\n${masterPack.negativePrompt}`
                          )
                        }
                        className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--color-rule-strong)] hover:border-[var(--color-ink)] text-[11px] font-medium text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] cursor-pointer whitespace-nowrap"
                      >
                        {copiedId === copyKey ? (
                          <>
                            <Check className="w-3 h-3 text-[var(--color-ready)]" />
                            <span className="text-[var(--color-ready)]">Kopyalandı</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Master Prompt</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid={`open-subagents-btn-${scene.id}`}
                      onClick={() => setActivePipelineSceneId(scene.id)}
                      className={`btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                        progress.isComplete
                          ? 'btn-tactile-secondary border border-[var(--color-ready)]/50 bg-[var(--color-surface-raised)] text-[var(--color-ink)] hover:border-[var(--color-ready)]'
                          : 'btn-tactile-primary bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#0B0D10]'
                      }`}
                    >
                      {isRunningThisScene ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Layers className="w-3 h-3" />
                      )}
                      <span>
                        {progress.isComplete ? 'Stüdyo Hattını Aç' : 'Branşlara Gönder'}
                      </span>
                      <ArrowRight className="w-3 h-3" />
                    </button>

                    {onSendToColab && (
                      <button
                        type="button"
                        data-testid={`scene-send-colab-${scene.id}`}
                        onClick={() => onSendToColab(scene.id, 'flux3_klein')}
                        className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--color-accent)]/50 bg-[var(--color-accent)]/14 hover:bg-[var(--color-accent)] hover:text-[#0B0D10] text-[11px] font-semibold text-[var(--color-accent)] cursor-pointer whitespace-nowrap"
                      >
                        <Film className="w-3 h-3" />
                        <span>Colab’da Üret</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        onAskDirector(
                          `Sahne ${index + 1} ("${scene.title}") kısa temasını yeniden kurgula: `
                        )
                      }
                      className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--color-rule-strong)] hover:border-[var(--color-accent)] text-[11px] font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer whitespace-nowrap"
                    >
                      <MessageSquare className="w-3 h-3 text-[var(--color-accent)]" />
                      <span>Revize</span>
                    </button>
                  </div>
                </div>

                {/* Focused 3-Column Short Prompt Themes (Concise Overview — Full Detail Lives in Sub-Agent Pipeline) */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-[var(--color-rule)] text-xs">
                  <div className="space-y-1">
                    <p className="text-[11px] font-mono text-[var(--color-ink-muted)]">
                      İlk Kare Teması
                    </p>
                    <p className="text-xs text-[var(--color-ink-secondary)] leading-snug line-clamp-2">
                      {theme.frameTheme}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] font-mono text-[var(--color-ink-muted)]">
                      Kamera & Hareket
                    </p>
                    <p className="text-xs text-[var(--color-ink-secondary)] leading-snug line-clamp-2">
                      {theme.motionTheme}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] font-mono text-[var(--color-ink-muted)]">
                      Ses & Atmosfer
                    </p>
                    <p className="text-xs text-[var(--color-ink-secondary)] leading-snug line-clamp-2">
                      {theme.audioTheme}
                    </p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Sequential 6-Department Studio Sub-Agent Pipeline Drawer */}
      <SceneSubAgentDrawer
        open={Boolean(activeScene)}
        project={project}
        scene={activeScene}
        sceneIndex={activeSceneIndex >= 0 ? activeSceneIndex : 0}
        runningAgentId={
          activeScene && runningSubAgent?.sceneId === activeScene.id
            ? runningSubAgent.agentId
            : null
        }
        runningFullPipeline={
          Boolean(activeScene && runningFullPipelineSceneId === activeScene.id)
        }
        pipelineError={subAgentError}
        onClose={() => setActivePipelineSceneId(null)}
        onRunSingleAgent={onRunSingleSubAgent}
        onRunFullPipeline={onRunFullSubAgentPipeline}
      />
    </div>
  );
};
