import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, Copy, Film, Image as ImageIcon, PackageCheck, ScanSearch } from 'lucide-react';
import type { StudioProject } from '../utils/studioEngine';
import type { ColabStudioAsset } from '../utils/colabStudio';
import type { SceneProductionIntent } from '../utils/pipelineContinuity';
import { buildEtsyQuickCopyPack, copyTextReliably, type QuickCopyKind } from '../utils/studioProductivity';
import { sortStudioCardsByWeight } from '../utils/cardHierarchy';
import { useCardSortPreferences } from '../hooks/useCardSortPreferences';
import { CardPriorityControl } from './CardPriorityControl';
import { HierarchySection } from './HierarchySection';
import { StudioCard } from './StudioCard';
import { ProjectExportMenu } from './ProjectExportMenu';

interface PostDeliveryPanelProps {
  project: StudioProject;
  assets: ColabStudioAsset[];
  sceneIntents: Record<string, SceneProductionIntent>;
  onProduceScene: (sceneId: string, intent: SceneProductionIntent) => void;
  onOpenVideoXray: () => void;
  onJumpToPublish: () => void;
  onNotify: (message: string) => void;
}

export const PostDeliveryPanel: React.FC<PostDeliveryPanelProps> = ({
  project,
  assets,
  sceneIntents,
  onProduceScene,
  onOpenVideoXray,
  onJumpToPublish,
  onNotify,
}) => {
  const { prefs } = useCardSortPreferences();
  const [copiedKind, setCopiedKind] = useState<QuickCopyKind | null>(null);

  const defaultPrioritySceneId = useMemo(() => {
    const firstPending = project.scenes.find((scene) => {
      const intent = sceneIntents[scene.id];
      return !intent?.videoAsset;
    });
    return firstPending?.id ?? project.scenes[0]?.id ?? null;
  }, [project.scenes, sceneIntents]);

  const sortedScenes = useMemo(() => {
    const items = project.scenes.map((scene, idx) => ({
      id: `scene:${scene.id}`,
      tier: (scene.id === defaultPrioritySceneId ? 'primary' : 'secondary') as 'primary' | 'secondary',
      category: 'post' as const,
      baseImportance: scene.id === defaultPrioritySceneId ? 76 : 54,
      orderIndex: idx,
      scene,
    }));
    return sortStudioCardsByWeight(items, prefs);
  }, [project.scenes, defaultPrioritySceneId, prefs]);

  const prioritySceneId = sortedScenes[0]?.scene.id ?? defaultPrioritySceneId;

  const readyVideoCount = useMemo(
    () => project.scenes.filter((s) => Boolean(sceneIntents[s.id]?.videoAsset)).length,
    [project.scenes, sceneIntents]
  );

  const handleCopy = async (kind: QuickCopyKind, message: string) => {
    const ok = await copyTextReliably(buildEtsyQuickCopyPack(project, kind));
    if (ok) {
      setCopiedKind(kind);
      onNotify(message);
      window.setTimeout(() => setCopiedKind(null), 1800);
    } else {
      onNotify('Pano kopyalama izni alınamadı');
    }
  };

  const useAsymmetricFiveCol = project.scenes.length === 4;

  const sortedSections = useMemo(
    () =>
      sortStudioCardsByWeight(
        [
          { id: 'post-scenes-band', tier: 'primary' as const, category: 'post' as const, baseImportance: 75, orderIndex: 0 },
          { id: 'post-export-band', tier: 'utility' as const, category: 'utility' as const, baseImportance: 45, orderIndex: 1 },
        ],
        prefs
      ),
    [prefs]
  );

  const scenesBand = (
    <HierarchySection
      key="post-scenes-band"
      tier="primary"
      title="Sahne Kurgu & Medya Bütünlüğü"
      subtitle="Prodüksiyondan gelen kare ve videolar her sahneyle eşlenir; en yüksek ağırlıklı sahne geniş kartta öne çıkar."
      meta={`${readyVideoCount}/${project.scenes.length} video hazır`}
      testId="post-section-primary"
    >
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          useAsymmetricFiveCol ? 'xl:grid-cols-5' : 'xl:grid-cols-4'
        } gap-4 sm:gap-5 xl:gap-5`}
      >
        {sortedScenes.map(({ scene, id: sortCardId }) => {
          const intent = sceneIntents[scene.id];
          const sceneImage = intent?.imageAsset ?? assets.find((a) => a.sceneId === scene.id && a.mediaType === 'image') ?? null;
          const sceneVideo = intent?.videoAsset ?? assets.find((a) => a.sceneId === scene.id && a.mediaType === 'video') ?? null;
          const isPriority = scene.id === prioritySceneId;

          return (
            <StudioCard
              key={scene.id}
              tier={isPriority ? 'primary' : 'secondary'}
              padding={isPriority ? 'lg' : 'md'}
              impasto={isPriority ? 'gallery' : 'medium'}
              topBloom={isPriority}
              testId={`post-scene-card-${scene.id}`}
              className={`group/post ${
                useAsymmetricFiveCol && isPriority ? 'sm:col-span-2 xl:col-span-2' : ''
              } ${isPriority ? 'min-h-[340px]' : 'min-h-[310px]'} flex flex-col justify-between gap-5`}
            >
              <div className="relative z-10 space-y-3 min-w-0">
                <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-[var(--color-accent)]">{scene.id}</span>
                    {isPriority && (
                      <>
                        <span aria-hidden="true" className="text-[#F2E8D5]/25">·</span>
                        <span className="text-[11px] text-[var(--color-accent)] font-medium truncate">
                          Sıradaki
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[var(--color-ink-muted)]">{scene.durationSec} sn</span>
                    <div className="opacity-0 group-hover/post:opacity-100 focus-within:opacity-100 transition-opacity">
                      <CardPriorityControl
                        cardId={sortCardId}
                        label={`${scene.id} sahnesi`}
                        compact
                        onChanged={(boosted) =>
                          onNotify(boosted ? `${scene.id} sahnesi öne çıkarıldı` : `${scene.id} önceliği sıfırlandı`)
                        }
                      />
                    </div>
                  </div>
                </div>

                {/* Live synced media preview from Stage 02 Colab Video Studio */}
                {(sceneVideo || sceneImage) && (
                  <div
                    className={`relative ${
                      isPriority ? 'aspect-[16/10]' : 'aspect-[4/5]'
                    } rounded-xl overflow-hidden border border-[#F2E8D5]/[0.10] bg-[#120E0B]`}
                  >
                    {sceneVideo ? (
                      <video
                        src={sceneVideo.mediaUrl}
                        controls
                        className="w-full h-full object-cover"
                      />
                    ) : sceneImage ? (
                      <img
                        src={sceneImage.mediaUrl}
                        alt={scene.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : null}
                  </div>
                )}

                <h3
                  className={`font-display font-semibold text-[#F5F1E8] leading-snug ${
                    isPriority ? 'text-lg' : 'text-[15px]'
                  }`}
                >
                  {scene.title}
                </h3>

                <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed line-clamp-4">
                  {scene.visualNote || scene.imagePrompt}
                </p>

                {scene.audioCue && (
                  <p className="text-[11px] text-[var(--color-ink-muted)] line-clamp-2 pt-1">
                    Ses: <span className="text-[var(--color-ink-secondary)]">{scene.audioCue}</span>
                  </p>
                )}
              </div>

              <div className="relative z-10 pt-3.5 border-t border-[#F2E8D5]/[0.08] space-y-2.5">
                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className={`inline-flex items-center gap-1 ${sceneImage ? 'text-[var(--color-ready)]' : 'text-[var(--color-ink-muted)]'}`}>
                    <ImageIcon className="w-3.5 h-3.5" />
                    {sceneImage ? 'FLUX Hazır' : 'Kare Yok'}
                  </span>
                  <span className={`inline-flex items-center gap-1 ${sceneVideo ? 'text-[var(--color-ready)]' : 'text-[var(--color-ink-muted)]'}`}>
                    <Film className="w-3.5 h-3.5" />
                    {sceneVideo ? 'Video Hazır' : 'Video Yok'}
                  </span>
                </div>

                {sceneVideo ? (
                  <button
                    type="button"
                    data-testid={`post-scene-action-${scene.id}`}
                    onClick={onOpenVideoXray}
                    className="w-full inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--color-ready)]/35 bg-[var(--color-ready-soft)] text-xs font-medium text-[var(--color-ready)] hover:text-[#F5F1E8] cursor-pointer transition-colors"
                  >
                    <ScanSearch className="w-3.5 h-3.5" />
                    <span>Röntgende İncele</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid={`post-scene-action-${scene.id}`}
                    onClick={() =>
                      onProduceScene(
                        scene.id,
                        intent ?? {
                          sceneId: scene.id,
                          status: sceneImage ? 'needs_video' : 'needs_image',
                          recommendedEngine: sceneImage ? 'minimax_h3' : 'flux3_klein',
                          firstFrameUrl: sceneImage?.mediaUrl ?? project.productPhoto?.url ?? null,
                          imageAsset: sceneImage,
                          videoAsset: null,
                          actionLabel: sceneImage ? 'MiniMax H3 Videoya Çevir' : 'FLUX 3 Kare Üret',
                        }
                      )
                    }
                    className={`w-full inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      isPriority
                        ? 'bg-[#F5F1E8] hover:bg-white text-[#14100C]'
                        : 'border border-[#F2E8D5]/[0.11] bg-[#F2E8D5]/[0.05] hover:bg-[#F2E8D5]/[0.11] text-[#F5F1E8]'
                    }`}
                  >
                    <span>{intent?.actionLabel ?? (sceneImage ? 'MiniMax H3 Videoya Çevir' : 'FLUX 3 Kare Üret')}</span>
                    <ArrowRight className={`w-3.5 h-3.5 ${isPriority ? '' : 'text-[var(--color-accent)]'}`} />
                  </button>
                )}
              </div>
            </StudioCard>
          );
        })}
      </div>
    </HierarchySection>
  );

  const exportBand = (
    <HierarchySection
      key="post-export-band"
      tier="utility"
      title="Paketleme & Dışa Aktarım"
      testId="post-section-utility"
    >
      <StudioCard tier="utility" impasto={false} padding="sm">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[var(--color-ink-secondary)]">
            <PackageCheck className="w-4 h-4 text-[var(--color-ready)] shrink-0" />
            <span>Tüm sahne promptları ve yayın metinleri tek tıkla dışa aktarılabilir.</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ProjectExportMenu project={project} />
            <button
              type="button"
              onClick={() => void handleCopy('video_prompts', 'Tüm sahne video promptları kopyalandı')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#F2E8D5]/[0.04] hover:bg-[#F2E8D5]/[0.09] text-xs font-medium text-[#F5F1E8] transition-colors cursor-pointer"
            >
              {copiedKind === 'video_prompts' ? <Check className="w-3.5 h-3.5 text-[var(--color-ready)]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>Video Promptları</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopy('full_pack', 'Tam yayın paketi panoya kopyalandı')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#F2E8D5]/[0.12] bg-[#F2E8D5]/[0.07] hover:bg-[#F2E8D5]/[0.12] text-xs font-medium text-[#F5F1E8] transition-colors cursor-pointer"
            >
              {copiedKind === 'full_pack' ? <Check className="w-3.5 h-3.5 text-[var(--color-ready)]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>Tam Paketi Kopyala</span>
            </button>
            <button
              type="button"
              onClick={onJumpToPublish}
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#F5F1E8] hover:bg-white text-[#14100C] text-xs font-semibold transition-colors cursor-pointer"
            >
              <span>Yayın’a Geç</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </StudioCard>
    </HierarchySection>
  );

  return (
    <div data-testid="post-delivery-panel" className="space-y-7">
      {sortedSections.map((sec) => (sec.id === 'post-scenes-band' ? scenesBand : exportBand))}
    </div>
  );
};
