import type { StudioProject } from './studioEngine';
import type { ColabEngineId, ColabStudioAsset } from './colabStudio';
import type { StudioSystemCorrelationSnapshot } from './studioSystemCorrelation';
import { computePipelineProgress } from './studioSubAgents';

export type WorkflowStageId =
  | 'research'
  | 'planning'
  | 'production'
  | 'colab'
  | 'post';

export type StudioViewMode = WorkflowStageId | 'lab';

export interface WorkflowStageMeta {
  id: WorkflowStageId;
  step: number;
  stepLabel: string;
  label: string;
  shortLabel: string;
  subtitle: string;
  nextStageId: WorkflowStageId | null;
  nextStageCta: string | null;
}

export const WORKFLOW_STAGE_ORDER: WorkflowStageId[] = [
  'research',
  'planning',
  'production',
  'colab',
  'post',
];

export const WORKFLOW_STAGES: WorkflowStageMeta[] = [
  {
    id: 'research',
    step: 1,
    stepLabel: '01',
    label: 'Araştırma',
    shortLabel: 'Araştırma',
    subtitle: 'Trend sinyalleri, alıcı niyeti ve Etsy SEO anahtar kelime araştırması',
    nextStageId: 'planning',
    nextStageCta: 'Planlamaya Geç',
  },
  {
    id: 'planning',
    step: 2,
    stepLabel: '02',
    label: 'Planlama',
    shortLabel: 'Planlama',
    subtitle: '6 platform çekim rehberi, ilk 3 saniye kancaları ve içerik stratejisi',
    nextStageId: 'production',
    nextStageCta: 'Prodüksiyona Geç',
  },
  {
    id: 'production',
    step: 3,
    stepLabel: '03',
    label: 'Prodüksiyon',
    shortLabel: 'Prodüksiyon',
    subtitle: 'Sahne storyboard kartları, 6 branş teknik kilitleri ve master promptlar',
    nextStageId: 'colab',
    nextStageCta: "Colab Studio'ya Geç",
  },
  {
    id: 'colab',
    step: 4,
    stepLabel: '04',
    label: 'Colab Studio',
    shortLabel: 'Colab Studio',
    subtitle: 'FLUX 3 Klein ilk kare görsel ve MiniMax H3 video üretimi',
    nextStageId: 'post',
    nextStageCta: "Post-Prodüksiyon'a Geç",
  },
  {
    id: 'post',
    step: 5,
    stepLabel: '05',
    label: 'Post-Prodüksiyon',
    shortLabel: 'Post & Yayın',
    subtitle: 'Teslimat kontrolü, dışa aktarım, ROAS kâr takibi ve kanıtlanmış reçete kaydı',
    nextStageId: null,
    nextStageCta: null,
  },
];

export interface WorkflowStageReadiness {
  id: WorkflowStageId;
  metric: string;
  detail: string;
  status: 'idle' | 'in_progress' | 'ready';
  percent: number;
}

export interface ColabSceneHandoff {
  sceneId: string;
  sceneTitle: string;
  engine: ColabEngineId;
  prompt: string;
  negativePrompt: string;
  aspectRatio: '9:16' | '16:9';
  referenceImageUrl: string | null;
  nonce: number;
}

export function getWorkflowStageMeta(stageId: WorkflowStageId): WorkflowStageMeta {
  return WORKFLOW_STAGES.find((s) => s.id === stageId) ?? WORKFLOW_STAGES[0];
}

/**
 * Maps legacy workspace module identifiers to the unified 5-stage production workflow
 * so older reducer actions and correlation links route predictably.
 */
export function mapLegacyModuleToWorkflowStage(moduleId: string): StudioViewMode {
  switch (moduleId) {
    case 'research':
    case 'seo':
    case 'trends':
      return 'research';
    case 'planning':
    case 'platforms':
      return 'planning';
    case 'production':
    case 'desks':
      return 'production';
    case 'colab':
      return 'colab';
    case 'post':
    case 'roas':
      return 'post';
    case 'lab':
      return 'lab';
    default:
      return 'research';
  }
}

export function resolveWorkflowSlideDirection(
  prevMode: StudioViewMode | null,
  nextMode: StudioViewMode
): 'initial' | 'forward' | 'backward' {
  if (!prevMode || prevMode === nextMode) return 'initial';
  const order: StudioViewMode[] = [...WORKFLOW_STAGE_ORDER, 'lab'];
  const prevIdx = order.indexOf(prevMode);
  const nextIdx = order.indexOf(nextMode);
  if (prevIdx === -1 || nextIdx === -1) return 'initial';
  return nextIdx >= prevIdx ? 'forward' : 'backward';
}

export function computeWorkflowStageReadiness(params: {
  project: StudioProject | null;
  colabAssets: ColabStudioAsset[];
  correlation: StudioSystemCorrelationSnapshot;
  blendedRoas: number | null;
}): Record<WorkflowStageId, WorkflowStageReadiness> {
  const { project, colabAssets, correlation, blendedRoas } = params;

  // 01. Araştırma: SEO tags + attached trend tips
  const seoTagCount = project?.etsySeo?.tags.length ?? 0;
  const trendCount = project?.trendTips?.length ?? 0;
  const researchReady = seoTagCount >= 10 || (seoTagCount >= 5 && trendCount >= 1);
  const researchPercent = Math.min(
    100,
    Math.round((Math.min(13, seoTagCount) / 13) * 65 + (Math.min(2, trendCount) / 2) * 35)
  );

  // 02. Planlama: Platform blueprints + hook
  const readyPlatforms = correlation.readyPlatformsCount;
  const hasHook = Boolean(project?.hook?.trim());
  const planningPercent = Math.min(
    100,
    Math.round((readyPlatforms / 6) * 70 + (hasHook ? 30 : 0))
  );

  // 03. Prodüksiyon: Scene count & 6-branch studio pipeline readiness
  const scenes = project?.scenes ?? [];
  const totalScenes = scenes.length;
  const completedScenes = scenes.filter(
    (s) => computePipelineProgress(s.studioPipeline).completedCount >= 4
  ).length;
  const productionPercent =
    totalScenes > 0
      ? Math.min(100, Math.round(25 + (completedScenes / totalScenes) * 75))
      : 0;

  // 04. Colab Studio: Generated images & videos for project scenes
  const imageCount = colabAssets.filter((a) => a.mediaType === 'image').length;
  const videoCount = colabAssets.filter((a) => a.mediaType === 'video').length;
  const colabTotal = colabAssets.length;
  const colabPercent =
    totalScenes > 0
      ? Math.min(100, Math.round((Math.min(totalScenes, colabTotal) / totalScenes) * 100))
      : colabTotal > 0
      ? 100
      : 0;

  // 05. Post-Prodüksiyon: SEO + media + ROAS readiness
  const postChecks = [
    seoTagCount >= 8,
    hasHook,
    colabTotal > 0 || readyPlatforms > 0,
    blendedRoas !== null,
  ].filter(Boolean).length;
  const postPercent = Math.round((postChecks / 4) * 100);

  return {
    research: {
      id: 'research',
      metric: `${seoTagCount}/13 · ${trendCount}T`,
      detail: `${seoTagCount}/13 Etsy etiketi · ${trendCount} projeye bağlı trend`,
      status: researchReady ? 'ready' : seoTagCount > 0 || trendCount > 0 ? 'in_progress' : 'idle',
      percent: researchPercent,
    },
    planning: {
      id: 'planning',
      metric: `${readyPlatforms}/6`,
      detail: `${readyPlatforms}/6 platform rehberi · ${hasHook ? 'Kanca hazır' : 'Kanca bekleniyor'}`,
      status: readyPlatforms >= 2 && hasHook ? 'ready' : readyPlatforms > 0 || hasHook ? 'in_progress' : 'idle',
      percent: planningPercent,
    },
    production: {
      id: 'production',
      metric: totalScenes > 0 ? `${completedScenes}/${totalScenes}` : '0',
      detail:
        totalScenes > 0
          ? `${totalScenes} sahne · ${completedScenes} sahnede branş kilitleri hazır`
          : 'Henüz sahne tanımlanmadı',
      status:
        totalScenes > 0 && completedScenes === totalScenes
          ? 'ready'
          : totalScenes > 0
          ? 'in_progress'
          : 'idle',
      percent: productionPercent,
    },
    colab: {
      id: 'colab',
      metric: colabTotal > 0 ? `${imageCount}G·${videoCount}V` : 'Hazır',
      detail:
        colabTotal > 0
          ? `${imageCount} görsel · ${videoCount} video üretildi`
          : 'FLUX 3 Klein & MiniMax H3 üretime hazır',
      status: videoCount > 0 ? 'ready' : colabTotal > 0 ? 'in_progress' : 'idle',
      percent: colabPercent,
    },
    post: {
      id: 'post',
      metric: blendedRoas !== null ? `${blendedRoas.toFixed(1)}x` : `${postPercent}%`,
      detail:
        blendedRoas !== null
          ? `Canlı ROAS ${blendedRoas.toFixed(1)}x · Teslimat %${postPercent}`
          : `Teslimat hazırlığı %${postPercent}`,
      status: postPercent >= 75 ? 'ready' : postPercent > 0 ? 'in_progress' : 'idle',
      percent: postPercent,
    },
  };
}

/**
 * Builds a clean Colab Studio handoff payload directly from a Production scene,
 * prioritizing the 6-branch Master Prompt pack when available.
 */
export function buildColabSceneHandoff(params: {
  project: StudioProject;
  sceneId: string;
  engine: ColabEngineId;
  resolvedProductPhotoUrl: string | null;
  nonce?: number;
}): ColabSceneHandoff | null {
  const { project, sceneId, engine, resolvedProductPhotoUrl } = params;
  const scene = project.scenes.find((s) => s.id === sceneId) ?? project.scenes[0];
  if (!scene) return null;

  const masterPack = scene.studioPipeline?.masterPack;
  const prompt =
    engine === 'minimax_h3'
      ? masterPack?.videoMotionPrompt ||
        scene.motionPrompt ||
        scene.imagePrompt ||
        project.concept ||
        scene.title
      : masterPack?.firstFramePrompt ||
        scene.imagePrompt ||
        project.visualAnchor ||
        scene.title;

  const negativePrompt =
    masterPack?.negativePrompt ||
    project.negativePrompt ||
    'warped edges, plastic gloss, flickering shadows, text artifacts';

  return {
    sceneId: scene.id,
    sceneTitle: scene.title,
    engine,
    prompt: prompt.trim(),
    negativePrompt: negativePrompt.trim(),
    aspectRatio: project.aspectRatio === '16:9' ? '16:9' : '9:16',
    referenceImageUrl: resolvedProductPhotoUrl,
    nonce: params.nonce ?? Date.now(),
  };
}
