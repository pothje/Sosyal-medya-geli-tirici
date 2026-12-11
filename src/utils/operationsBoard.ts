/**
 * Unified Operations Board & Production Tracking Logic.
 *
 * Provides ONE single source of truth for tracking every project and every scene
 * across the 4-stage pipeline so Sidebar, Project Portfolio, and the Project
 * Operations Board always display identical, non-contradictory progress numbers
 * and deterministic 1-click next actions.
 */

import type { StudioProject, StudioScene } from './studioEngine';
import type { ColabStudioAsset, ColabEngineId } from './colabStudio';
import type {
  NextBestAction,
  PipelineContinuitySnapshot,
  SceneProductionIntent,
} from './pipelineContinuity';
import type { ProjectStageId } from './workspaceArchitecture';

export type SceneOpStepStatus = 'ready' | 'missing';

export interface SceneOperationRow {
  scene: StudioScene;
  index: number;
  hasPrompt: boolean;
  hasImage: boolean;
  hasVideo: boolean;
  hasAudio: boolean;
  imageUrl: string | null;
  videoUrl: string | null;
  completedSteps: number;
  totalSteps: number;
  statusLabel: 'Yayına Hazır' | 'Video Bekliyor' | 'Kare Bekliyor' | 'Prompt Bekliyor';
  actionLabel: string;
  actionTarget: 'colab' | 'post_xray' | 'team';
  recommendedEngine: ColabEngineId;
  firstFrameUrl: string | null;
}

export interface ProjectPortfolioOperationSummary {
  projectId: string;
  overallPercent: number;
  completedCheckpoints: number;
  totalCheckpoints: number;
  currentStageId: ProjectStageId;
  currentStageLabel: string;
  nextStepLabel: string;
  imageCount: number;
  videoCount: number;
  platformCount: number;
  tagCount: number;
  sceneCount: number;
}

/**
 * Maps every scene in a project into an actionable Operations Table row
 * with live prompt/image/video/audio status and a single 1-click production action.
 */
export function buildSceneOperationRows(
  project: StudioProject,
  assets: ColabStudioAsset[],
  sceneIntents: Record<string, SceneProductionIntent>
): SceneOperationRow[] {
  return project.scenes.map((scene, index) => {
    const intent = sceneIntents[scene.id];
    const imageAsset =
      intent?.imageAsset ??
      assets.find((a) => a.sceneId === scene.id && a.mediaType === 'image') ??
      null;
    const videoAsset =
      intent?.videoAsset ??
      assets.find((a) => a.sceneId === scene.id && a.mediaType === 'video') ??
      null;

    const hasPrompt = Boolean(scene.imagePrompt?.trim() || scene.motionPrompt?.trim());
    const hasImage = Boolean(imageAsset);
    const hasVideo = Boolean(videoAsset);
    const hasAudio = Boolean(scene.audioCue?.trim());

    const completedSteps = [hasPrompt, hasImage, hasVideo].filter(Boolean).length;

    let statusLabel: SceneOperationRow['statusLabel'];
    let actionLabel: string;
    let actionTarget: SceneOperationRow['actionTarget'];
    let recommendedEngine: ColabEngineId;

    if (hasVideo) {
      statusLabel = 'Yayına Hazır';
      actionLabel = 'Röntgende İncele';
      actionTarget = 'post_xray';
      recommendedEngine = 'minimax_h3';
    } else if (hasImage) {
      statusLabel = 'Video Bekliyor';
      actionLabel = 'H3 Video Üret';
      actionTarget = 'colab';
      recommendedEngine = 'minimax_h3';
    } else if (hasPrompt) {
      statusLabel = 'Kare Bekliyor';
      actionLabel = 'FLUX Kare Üret';
      actionTarget = 'colab';
      recommendedEngine = 'flux3_klein';
    } else {
      statusLabel = 'Prompt Bekliyor';
      actionLabel = 'Prompt Yaz';
      actionTarget = 'team';
      recommendedEngine = 'flux3_klein';
    }

    return {
      scene,
      index,
      hasPrompt,
      hasImage,
      hasVideo,
      hasAudio,
      imageUrl: imageAsset?.mediaUrl ?? null,
      videoUrl: videoAsset?.mediaUrl ?? null,
      completedSteps,
      totalSteps: 3,
      statusLabel,
      actionLabel,
      actionTarget,
      recommendedEngine,
      firstFrameUrl: imageAsset?.mediaUrl ?? project.productPhoto?.url ?? null,
    };
  });
}

/**
 * Computes a clean, consistent operational summary for any project row in the
 * Projects Portfolio view using the exact same checkpoint definitions as the pipeline.
 */
export function buildProjectPortfolioSummary(
  project: StudioProject,
  assets: ColabStudioAsset[]
): ProjectPortfolioOperationSummary {
  const hasIdentity =
    project.title.trim().length >= 4 && project.concept.trim().length >= 8;
  const hasPhoto = Boolean(project.productPhoto?.url);
  const hasHook = project.hook.trim().length >= 10;
  const platformCount = Object.keys(project.platformBlueprints ?? {}).length;
  const hasPlatformPlan = platformCount > 0;

  const sceneCount = project.scenes.length;
  const hasPrompts =
    sceneCount > 0 &&
    project.scenes.every((s) => Boolean(s.imagePrompt?.trim() || s.motionPrompt?.trim()));
  const imageCount = assets.filter((a) => a.mediaType === 'image').length;
  const videoCount = assets.filter((a) => a.mediaType === 'video').length;
  const hasAudio = sceneCount > 0 && project.scenes.some((s) => Boolean(s.audioCue?.trim()));
  const hasMediaMatch = imageCount > 0 || videoCount > 0;
  // Team desk readiness heuristic aligned with pipelineContinuity (ready when prompt & core identity are structured)
  const hasTeamPlan = hasIdentity && hasPrompts;

  const seoTitle = (project.etsySeo?.listingTitle ?? project.title).trim();
  const hasSeoTitle = seoTitle.length >= 15 && seoTitle.length <= 140;
  const tagCount = project.etsySeo?.tags.length ?? 0;
  const hasAllTags = tagCount >= 13;
  const hasTrends = (project.trendTips?.length ?? 0) > 0;
  const hasProfitDefault = true;

  // Exact 15 checkpoints matching computePipelineContinuity (4 Design + 4 Production + 3 Post + 4 Publish)
  const checks = [
    // Stage 01: Design (4)
    hasIdentity,
    hasPhoto,
    hasHook,
    hasPlatformPlan,
    // Stage 02: Production (4)
    hasPrompts,
    hasTeamPlan,
    imageCount > 0,
    videoCount > 0,
    // Stage 03: Post (3)
    sceneCount >= 3,
    hasAudio,
    hasMediaMatch,
    // Stage 04: Publish (4)
    hasSeoTitle,
    hasAllTags,
    hasTrends,
    hasProfitDefault,
  ];
  const completedCheckpoints = checks.filter(Boolean).length;
  const totalCheckpoints = checks.length;
  const overallPercent = Math.round((completedCheckpoints / totalCheckpoints) * 100);

  let currentStageId: ProjectStageId = 'publish';
  let currentStageLabel = '04 · Yayın';
  let nextStepLabel = 'Yayına hazır';

  if (!hasPhoto) {
    currentStageId = 'design';
    currentStageLabel = '01 · Tasarım';
    nextStepLabel = 'Referans görsel ekle';
  } else if (!hasHook) {
    currentStageId = 'design';
    currentStageLabel = '01 · Tasarım';
    nextStepLabel = 'Açılış kancası seç';
  } else if (!hasPlatformPlan) {
    currentStageId = 'design';
    currentStageLabel = '01 · Tasarım';
    nextStepLabel = 'İlk kanal planını oluştur';
  } else if (imageCount === 0) {
    currentStageId = 'production';
    currentStageLabel = '02 · Prodüksiyon';
    nextStepLabel = 'FLUX 3 ilk kareyi üret';
  } else if (videoCount === 0) {
    currentStageId = 'production';
    currentStageLabel = '02 · Prodüksiyon';
    nextStepLabel = 'MiniMax H3 video üret';
  } else if (!hasAllTags) {
    currentStageId = 'publish';
    currentStageLabel = '04 · Yayın';
    nextStepLabel = `SEO etiketlerini tamamla (${tagCount}/13)`;
  }

  return {
    projectId: project.id,
    overallPercent,
    completedCheckpoints,
    totalCheckpoints,
    currentStageId,
    currentStageLabel,
    nextStepLabel,
    imageCount,
    videoCount,
    platformCount,
    tagCount,
    sceneCount,
  };
}

/**
 * Resolves the exact target route for clicking any stage checkpoint in the
 * Unified 4-Stage Operations Tracker so every single item is directly actionable.
 */
export function resolveCheckpointNavigationTarget(
  stageId: ProjectStageId,
  checkpointId: string
): Pick<
  NextBestAction,
  'stage' | 'designSubApp' | 'productionSubApp' | 'postSubApp' | 'publishSubApp' | 'actionKind'
> {
  if (stageId === 'design') {
    if (checkpointId === 'photo') {
      return { stage: 'design', designSubApp: 'overview', actionKind: 'upload_photo' };
    }
    if (checkpointId === 'hook') {
      return { stage: 'design', designSubApp: 'hooks', actionKind: 'navigate' };
    }
    if (checkpointId === 'platforms') {
      return { stage: 'design', designSubApp: 'platforms', actionKind: 'navigate' };
    }
    return { stage: 'design', designSubApp: 'overview', actionKind: 'navigate' };
  }

  if (stageId === 'production') {
    if (checkpointId === 'team') {
      return { stage: 'production', productionSubApp: 'team', actionKind: 'navigate' };
    }
    return { stage: 'production', productionSubApp: 'colab_studio', actionKind: 'navigate' };
  }

  if (stageId === 'post') {
    return { stage: 'post', postSubApp: 'delivery', actionKind: 'navigate' };
  }

  // stageId === 'publish'
  if (checkpointId === 'trend_sync') {
    return { stage: 'publish', publishSubApp: 'trends', actionKind: 'navigate' };
  }
  if (checkpointId === 'roas') {
    return { stage: 'publish', publishSubApp: 'finance', actionKind: 'navigate' };
  }
  return { stage: 'publish', publishSubApp: 'seo', actionKind: 'navigate' };
}

/**
 * Creates a clean sequential scene (`sc-5`, `sc-6`, ...) ready to be appended
 * directly from the Project Operations Board.
 */
export function createNextBlankScene(
  existingScenes: StudioScene[],
  projectTitle = ''
): StudioScene {
  let maxNum = existingScenes.length;
  for (const s of existingScenes) {
    const match = /^sc-(\d+)$/i.exec(s.id.trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const nextIndex = maxNum + 1;
  const subject = projectTitle.trim() || 'Ürün';
  return {
    id: `sc-${nextIndex}`,
    title: `Sahne ${nextIndex}`,
    durationSec: 6,
    cameraAngle: 'macro_closeup',
    visualNote: `${subject} detay planı ve doğal ışık geçişi.`,
    imagePrompt: `Editorial macro product photograph of ${subject}, natural side lighting, clean textured background, crisp shallow depth of field.`,
    motionPrompt: `Smooth slow push-in dolly shot highlighting tactile details of ${subject}.`,
    audioCue: 'Yumuşak ortam sesi ve doğal dokunma detayı',
  };
}

/**
 * Helper to summarize how many total scenes have FLUX frames vs MiniMax videos
 * directly from a `PipelineContinuitySnapshot` for single-line ops headers.
 */
export function formatOperationsMediaSummary(continuity: PipelineContinuitySnapshot, sceneCount: number): string {
  return `${continuity.imagesReadyCount}/${sceneCount} FLUX kare · ${continuity.videosReadyCount}/${sceneCount} H3 video`;
}
