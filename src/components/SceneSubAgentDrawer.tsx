import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Layers,
  Loader2,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import type { StudioProject, StudioScene } from '../utils/studioEngine';
import {
  STUDIO_SUBAGENT_CATALOG,
  computePipelineProgress,
  deriveShortSceneTheme,
  type StudioSubAgentId,
} from '../utils/studioSubAgents';
import { SlideDrawer } from './SlideDrawer';

interface SceneSubAgentDrawerProps {
  open: boolean;
  project: StudioProject;
  scene: StudioScene | null;
  sceneIndex: number;
  runningAgentId: StudioSubAgentId | null;
  runningFullPipeline: boolean;
  pipelineError: string | null;
  onClose: () => void;
  onRunSingleAgent: (
    sceneId: string,
    agentId: StudioSubAgentId,
    options?: { themeBrief?: string; directorNote?: string }
  ) => Promise<boolean>;
  onRunFullPipeline: (sceneId: string, themeBrief: string) => Promise<void>;
}

export const SceneSubAgentDrawer: React.FC<SceneSubAgentDrawerProps> = ({
  open,
  scene,
  sceneIndex,
  runningAgentId,
  runningFullPipeline,
  pipelineError,
  onClose,
  onRunSingleAgent,
  onRunFullPipeline,
}) => {
  const [themeBrief, setThemeBrief] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!scene) return;
    const derived = deriveShortSceneTheme(scene);
    setThemeBrief(scene.studioPipeline?.themeBrief?.trim() || derived.frameTheme);
  }, [scene]);

  const progress = computePipelineProgress(scene?.studioPipeline);
  const masterPack = scene?.studioPipeline?.masterPack ?? null;
  const isBusy = runningFullPipeline || Boolean(runningAgentId);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <SlideDrawer
      open={open && Boolean(scene)}
      side="right"
      ariaLabel="6 Branşlı Sahne Prodüksiyon Hattı"
      panelClassName="w-full max-w-[540px] bg-[var(--color-bg-panel)] flex flex-col"
      testId="scene-subagent-drawer"
      onClose={onClose}
    >
      {scene && (
        <>
          <header className="px-5 py-4 border-b border-[var(--color-rule)] flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-mono text-[var(--color-accent)]">
                <Layers className="w-3.5 h-3.5" />
                <span>Sahne {String(sceneIndex + 1).padStart(2, '0')}</span>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--color-ink-muted)]">
                  {progress.completedCount}/{progress.totalCount} Branş
                </span>
              </div>
              <h2 className="font-display text-base font-semibold text-[#F3F1EC] truncate mt-0.5">
                {scene.title}
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="btn-tactile btn-tactile-ghost p-2 rounded-lg text-[var(--color-ink-muted)] hover:text-[#F3F1EC] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {/* Theme Brief & Full Pipeline Run */}
            <div className="rounded-xl border border-white/[0.08] bg-[var(--color-surface)] p-3.5 space-y-2.5">
              <label
                htmlFor="scene-theme-brief"
                className="block text-[11px] font-mono text-[var(--color-ink-muted)]"
              >
                Sahne Kısa Teması
              </label>
              <textarea
                id="scene-theme-brief"
                value={themeBrief}
                onChange={(e) => setThemeBrief(e.target.value)}
                rows={2}
                className="w-full rounded-lg border border-white/[0.08] bg-[#14110E] px-3 py-2 text-xs text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]/60 resize-none"
                placeholder="Sahnenin ana görsel ve fizik teması..."
              />
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onRunFullPipeline(scene.id, themeBrief)}
                className="btn-tactile btn-tactile-primary w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#0E0B09] text-xs font-semibold cursor-pointer"
              >
                {runningFullPipeline ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>1 → 6 Branş Hattı Çalışıyor...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Tüm 6 Branşı Sırayla Çalıştır</span>
                  </>
                )}
              </button>
            </div>

            {pipelineError && (
              <div className="rounded-xl border border-[#F07A8C]/40 bg-[#F07A8C]/10 px-3.5 py-2.5 text-xs text-[#F7B2BD]">
                {pipelineError}
              </div>
            )}

            {/* 6 Sequential Specialist Branches */}
            <div className="space-y-2.5">
              {STUDIO_SUBAGENT_CATALOG.map((agent) => {
                const output = scene.studioPipeline?.agents?.[agent.id];
                const isRunningThis = runningAgentId === agent.id;
                return (
                  <div
                    key={agent.id}
                    className="rounded-xl border border-white/[0.08] bg-[var(--color-surface)] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-[var(--color-ink-muted)]">
                          <span className="text-[var(--color-accent)] font-semibold">
                            0{agent.step}
                          </span>
                          <span>{agent.shortName}</span>
                          {output && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--color-ready)]" />
                          )}
                        </div>
                        <p className="text-xs font-semibold text-[#F3F1EC] mt-0.5">
                          {agent.name}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void onRunSingleAgent(scene.id, agent.id, { themeBrief })
                        }
                        className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.12] bg-white/[0.03] hover:border-[var(--color-accent)]/60 text-[11px] font-medium text-[#F3F1EC] cursor-pointer shrink-0"
                      >
                        {isRunningThis ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Play className="w-3 h-3" />
                        )}
                        <span>{output ? 'Yenile' : 'Çalıştır'}</span>
                      </button>
                    </div>

                    {output ? (
                      <div className="space-y-2 pt-2 border-t border-white/[0.06] text-xs">
                        <p className="text-[var(--color-ink-secondary)] leading-relaxed">
                          {output.summary}
                        </p>
                        {output.specs.length > 0 && (
                          <div className="grid grid-cols-1 gap-1.5">
                            {output.specs.map((spec, idx) => (
                              <div
                                key={`${agent.id}-spec-${idx}`}
                                className="rounded-lg bg-black/20 px-2.5 py-1.5 text-[11px]"
                              >
                                <span className="font-mono text-[var(--color-ink-muted)]">
                                  {spec.label}:{' '}
                                </span>
                                <span className="text-[#F3F1EC]">{spec.value}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[var(--color-ink-muted)]">
                        {agent.handoffDelivers}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Final Synthesized Master Prompt Pack */}
            {masterPack && (
              <div className="rounded-xl border border-[var(--color-ready)]/35 bg-[var(--color-surface)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F3F1EC]">
                    Final Master Prompt Paketi
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        'all-master',
                        `FIRST FRAME (T2I):\n${masterPack.firstFramePrompt}\n\nVIDEO MOTION (I2V):\n${masterPack.videoMotionPrompt}\n\nAUDIO / FOLEY:\n${masterPack.audioPrompt}\n\nNEGATIVE:\n${masterPack.negativePrompt}`
                      )
                    }
                    className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/[0.12] text-[11px] text-[#F3F1EC] cursor-pointer"
                  >
                    {copiedKey === 'all-master' ? (
                      <>
                        <Check className="w-3 h-3 text-[var(--color-ready)]" />
                        <span className="text-[var(--color-ready)]">Kopyalandı</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Tümünü Kopyala</span>
                      </>
                    )}
                  </button>
                </div>

                {[
                  { key: 't2i', label: 'İlk Kare (T2I)', value: masterPack.firstFramePrompt },
                  { key: 'i2v', label: 'Hareket (I2V)', value: masterPack.videoMotionPrompt },
                  { key: 'sfx', label: 'Ses & Foley', value: masterPack.audioPrompt },
                  { key: 'neg', label: 'Negatif Prompt', value: masterPack.negativePrompt },
                ]
                  .filter((item) => item.value.trim().length > 0)
                  .map((item) => (
                    <div key={item.key} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono text-[var(--color-ink-muted)]">
                          {item.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(item.key, item.value)}
                          className="btn-tactile btn-tactile-ghost px-1.5 py-0.5 rounded text-[10px] text-[var(--color-ink-muted)] hover:text-[#F3F1EC] cursor-pointer"
                        >
                          {copiedKey === item.key ? 'Kopyalandı' : 'Kopyala'}
                        </button>
                      </div>
                      <p className="rounded-lg bg-black/25 p-2.5 text-[11px] font-mono text-[var(--color-ink-secondary)] leading-relaxed">
                        {item.value}
                      </p>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </>
      )}
    </SlideDrawer>
  );
};
