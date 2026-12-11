/**
 * Unified Pipeline Continuity Engine.
 *
 * Establishes one deterministic, chronological logical progression across all 4 stages
 * of a project (01 Tasarım -> 02 Prodüksiyon -> 03 Post-Prodüksiyon -> 04 Yayın & Büyüme)
 * so every stage inherits real context from the previous stage and hands off concrete
 * data, scenes, and next actions to the next stage.
 */

import type { StudioProject, StudioScene } from './studioEngine';
import type { PlatformProductionBible } from './productionBible';
import type { ColabEngineId, ColabStudioAsset } from './colabStudio';
import type { EtsyProfitRoasResult } from './etsyProfitRoas';
import type { StudioSystemCorrelationSnapshot } from './studioSystemCorrelation';
import type {
  DesignSubAppId,
  PostSubAppId,
  ProductionSubAppId,
  ProjectStageId,
  PublishSubAppId,
} from './workspaceArchitecture';

export type StageProgressStatus = 'completed' | 'active' | 'upcoming';

export interface StageCheckpoint {
  id: string;
  label: string;
  done: boolean;
  detail: string;
}

export interface StageContinuityState {
  id: ProjectStageId;
  stepCode: string;
  label: string;
  shortLabel: string;
  status: StageProgressStatus;
  completedCount: number;
  totalCount: number;
  percent: number;
  /** Live compact metric shown on sidebar and cards */
  metric: string;
  /** Concise description of what this stage passes forward */
  outputSummary: string;
  checkpoints: StageCheckpoint[];
}

export interface StageHandoffIntent {
  sceneId?: string;
  colabEngine?: ColabEngineId;
  referenceImageUrl?: string | null;
  sourceLabel?: string;
  revision: number;
}

export interface NextBestAction {
  id: string;
  stage: ProjectStageId;
  designSubApp?: DesignSubAppId;
  productionSubApp?: ProductionSubAppId;
  postSubApp?: PostSubAppId;
  publishSubApp?: PublishSubAppId;
  actionKind: 'navigate' | 'upload_photo' | 'copy_pack';
  label: string;
  reason: string;
  handoff?: Omit<StageHandoffIntent, 'revision'>;
}

export interface SceneProductionIntent {
  sceneId: string;
  status: 'needs_image' | 'needs_video' | 'ready';
  recommendedEngine: ColabEngineId;
  firstFrameUrl: string | null;
  imageAsset: ColabStudioAsset | null;
  videoAsset: ColabStudioAsset | null;
  actionLabel: string;
}

export interface StageContextRibbon {
  stage: ProjectStageId;
  inheritedFromLabel: string | null;
  inheritedItems: string[];
  forwardLabel: string;
  forwardHint: string;
  forwardTarget: {
    stage: ProjectStageId;
    designSubApp?: DesignSubAppId;
    productionSubApp?: ProductionSubAppId;
    postSubApp?: PostSubAppId;
    publishSubApp?: PublishSubAppId;
    actionKind?: 'navigate' | 'copy_pack';
  };
}

export interface PipelineContinuitySnapshot {
  overallPercent: number;
  completedStagesCount: number;
  currentRecommendedStage: ProjectStageId;
  stages: StageContinuityState[];
  stageById: Record<ProjectStageId, StageContinuityState>;
  sceneIntents: Record<string, SceneProductionIntent>;
  imagesReadyCount: number;
  videosReadyCount: number;
  nextAction: NextBestAction;
}

export function resolveSceneProductionIntent(
  project: StudioProject,
  assets: ColabStudioAsset[],
  sceneId: string
): SceneProductionIntent {
  const imageAsset =
    assets.find((a) => a.sceneId === sceneId && a.mediaType === 'image') ?? null;
  const videoAsset =
    assets.find((a) => a.sceneId === sceneId && a.mediaType === 'video') ?? null;

  if (videoAsset) {
    return {
      sceneId,
      status: 'ready',
      recommendedEngine: 'minimax_h3',
      firstFrameUrl: imageAsset?.mediaUrl ?? project.productPhoto?.url ?? null,
      imageAsset,
      videoAsset,
      actionLabel: 'Post-Prodüksiyonda İncele',
    };
  }

  if (imageAsset) {
    return {
      sceneId,
      status: 'needs_video',
      recommendedEngine: 'minimax_h3',
      firstFrameUrl: imageAsset.mediaUrl,
      imageAsset,
      videoAsset: null,
      actionLabel: 'MiniMax H3 Videoya Çevir',
    };
  }

  return {
    sceneId,
    status: 'needs_image',
    recommendedEngine: 'flux3_klein',
    firstFrameUrl: project.productPhoto?.url ?? null,
    imageAsset: null,
    videoAsset: null,
    actionLabel: 'FLUX 3 Kare Üret',
  };
}

export function computePipelineContinuity(
  project: StudioProject | null,
  assets: ColabStudioAsset[],
  roasMetrics: EtsyProfitRoasResult,
  correlation: StudioSystemCorrelationSnapshot
): PipelineContinuitySnapshot {
  if (!project) {
    const emptyStage = (
      id: ProjectStageId,
      stepCode: string,
      label: string,
      shortLabel: string
    ): StageContinuityState => ({
      id,
      stepCode,
      label,
      shortLabel,
      status: 'upcoming',
      completedCount: 0,
      totalCount: 1,
      percent: 0,
      metric: '0/1',
      outputSummary: 'Aktif proje bekleniyor',
      checkpoints: [],
    });

    const stages = [
      emptyStage('design', '01', 'Tasarım', 'Tasarım'),
      emptyStage('production', '02', 'Prodüksiyon', 'Prodüksiyon'),
      emptyStage('post', '03', 'Post-Prodüksiyon', 'Post-Prod.'),
      emptyStage('publish', '04', 'Yayın & Büyüme', 'Yayın'),
    ];

    return {
      overallPercent: 0,
      completedStagesCount: 0,
      currentRecommendedStage: 'design',
      stages,
      stageById: {
        design: stages[0],
        production: stages[1],
        post: stages[2],
        publish: stages[3],
      },
      sceneIntents: {},
      imagesReadyCount: 0,
      videosReadyCount: 0,
      nextAction: {
        id: 'create_project',
        stage: 'design',
        designSubApp: 'overview',
        actionKind: 'navigate',
        label: 'Yeni Proje Başlat',
        reason: 'Tasarım, Prodüksiyon, Post-Prodüksiyon ve Yayın akışını başlatmak için ilk projeni oluştur.',
      },
    };
  }

  const hasIdentity =
    project.title.trim().length >= 4 && project.concept.trim().length >= 8;
  const hasPhoto = Boolean(project.productPhoto?.url);
  const hasHook = project.hook.trim().length >= 10;
  const readyPlatformsCount = Object.keys(project.platformBlueprints ?? {}).length;
  const hasPlatformPlan = readyPlatformsCount > 0;

  const sceneCount = project.scenes.length;
  const hasPrompts =
    sceneCount > 0 &&
    project.scenes.every((s) => Boolean(s.imagePrompt?.trim() || s.motionPrompt?.trim()));
  const hasAudioCues =
    sceneCount > 0 && project.scenes.some((s) => Boolean(s.audioCue?.trim()));

  const sceneIntents: Record<string, SceneProductionIntent> = {};
  let imagesReadyCount = 0;
  let videosReadyCount = 0;
  for (const scene of project.scenes) {
    const intent = resolveSceneProductionIntent(project, assets, scene.id);
    sceneIntents[scene.id] = intent;
    if (intent.imageAsset) imagesReadyCount += 1;
    if (intent.videoAsset) videosReadyCount += 1;
  }

  const hasAnyImage = imagesReadyCount > 0 || assets.some((a) => a.mediaType === 'image');
  const hasAnyVideo = videosReadyCount > 0 || assets.some((a) => a.mediaType === 'video');
  const teamReady = correlation.readyDesksCount >= 4;

  const seoTitle = (project.etsySeo?.listingTitle ?? project.title).trim();
  const hasSeoTitle = seoTitle.length >= 15 && seoTitle.length <= 140;
  const tagCount = project.etsySeo?.tags.length ?? 0;
  const hasAllTags = tagCount >= 13;
  const hasTrendsOrOverlap =
    (project.trendTips?.length ?? 0) > 0 || correlation.trendToSeoOverlapPct >= 50;
  const hasHealthyProfit = roasMetrics.profitPerUnit > 0;

  // Stage 01: Tasarım
  const designCheckpoints: StageCheckpoint[] = [
    {
      id: 'identity',
      label: 'Proje Kimliği',
      done: hasIdentity,
      detail: hasIdentity ? 'Başlık ve konsept tanımlı' : 'Proje adı ve kısa konsept yaz',
    },
    {
      id: 'photo',
      label: 'Referans Görsel',
      done: hasPhoto,
      detail: hasPhoto ? 'FLUX 3 ve Storyboard referansı bağlı' : 'Ürün veya sahne referans görseli yükle',
    },
    {
      id: 'hook',
      label: 'Açılış Kancası',
      done: hasHook,
      detail: hasHook ? 'İlk 2 saniye açılış kancası aktif' : 'İzleyiciyi tutacak açılış kancası seç',
    },
    {
      id: 'platforms',
      label: 'Platform Planı',
      done: hasPlatformPlan,
      detail: hasPlatformPlan
        ? `${readyPlatformsCount}/6 kanal çekim planı hazır`
        : 'En az 1 kanal için çekim incili oluştur',
    },
  ];

  // Stage 02: Prodüksiyon
  const productionCheckpoints: StageCheckpoint[] = [
    {
      id: 'prompts',
      label: 'Sahne Promptları',
      done: hasPrompts,
      detail: hasPrompts ? `${sceneCount} sahne promptu senkronize` : 'Sahne görsel/video promptlarını oluştur',
    },
    {
      id: 'team',
      label: 'Uzman Ekip Planı',
      done: teamReady,
      detail: `${correlation.readyDesksCount}/${correlation.totalDesksCount} uzman masası hazır`,
    },
    {
      id: 'flux_frames',
      label: 'FLUX 3 Klein Kareleri',
      done: hasAnyImage,
      detail: hasAnyImage
        ? `${imagesReadyCount}/${Math.max(1, sceneCount)} sahne karesi hazır`
        : 'Colab Studio ile ilk açılış karesini üret',
    },
    {
      id: 'minimax_videos',
      label: 'MiniMax H3 Klipleri',
      done: hasAnyVideo,
      detail: hasAnyVideo
        ? `${videosReadyCount}/${Math.max(1, sceneCount)} video klibi hazır`
        : 'Üretilen kareyi MiniMax H3 ile canlandır',
    },
  ];

  // Stage 03: Post-Prodüksiyon
  const postCheckpoints: StageCheckpoint[] = [
    {
      id: 'assembly',
      label: 'Sahne Dizilimi',
      done: sceneCount >= 3,
      detail: `${sceneCount} sahne sıralı kurgu akışında`,
    },
    {
      id: 'audio',
      label: 'Ses & ASMR İpuçları',
      done: hasAudioCues,
      detail: hasAudioCues ? 'Sahne ses tasarımı notları bağlı' : 'Sahnelere ses/ASMR notu ekle',
    },
    {
      id: 'media_match',
      label: 'Medya Eşleşmesi',
      done: hasAnyVideo || (hasAnyImage && hasPrompts),
      detail: `${imagesReadyCount} kare · ${videosReadyCount} video eşleşti`,
    },
  ];

  // Stage 04: Yayın & Büyüme
  const publishCheckpoints: StageCheckpoint[] = [
    {
      id: 'seo_title',
      label: 'Vitrin Başlığı',
      done: hasSeoTitle,
      detail: hasSeoTitle ? `${seoTitle.length}/140 karakter sınırında` : 'Vitrin başlığını 15-140 karakter arası ayarla',
    },
    {
      id: 'seo_tags',
      label: '13/13 Arama Etiketi',
      done: hasAllTags,
      detail: `${tagCount}/13 benzersiz etiket`,
    },
    {
      id: 'trend_sync',
      label: 'Pazar & Trend Uyumu',
      done: hasTrendsOrOverlap,
      detail: hasTrendsOrOverlap
        ? `${project.trendTips?.length ?? 0} trend sinyali bağlı`
        : 'Trend Radarından en az 1 fırsat bağla',
    },
    {
      id: 'roas',
      label: 'Birim Kâr & ROAS',
      done: hasHealthyProfit,
      detail: hasHealthyProfit
        ? `+$${roasMetrics.profitPerUnit.toFixed(2)}/adet${roasMetrics.roas !== null ? ` · ${roasMetrics.roas.toFixed(1)}x ROAS` : ''}`
        : 'Fiyat ve maliyet marjını kontrol et',
    },
  ];

  const rawStages = [
    {
      id: 'design' as const,
      stepCode: '01',
      label: 'Tasarım',
      shortLabel: 'Tasarım',
      checkpoints: designCheckpoints,
      outputSummary: `${hasPhoto ? 'Görsel Ref' : 'Görsel Eksik'} · ${hasHook ? 'Kanca Hazır' : 'Kanca Bekliyor'} · ${readyPlatformsCount}/6 Kanal`,
    },
    {
      id: 'production' as const,
      stepCode: '02',
      label: 'Prodüksiyon',
      shortLabel: 'Prodüksiyon',
      checkpoints: productionCheckpoints,
      outputSummary: `${imagesReadyCount} FLUX Kare · ${videosReadyCount} MiniMax Video · ${correlation.readyDesksCount}/${correlation.totalDesksCount} Uzman`,
    },
    {
      id: 'post' as const,
      stepCode: '03',
      label: 'Post-Prodüksiyon',
      shortLabel: 'Post-Prod.',
      checkpoints: postCheckpoints,
      outputSummary: `${sceneCount} Sahne · ${videosReadyCount}/${Math.max(1, sceneCount)} Video Eşleşmesi`,
    },
    {
      id: 'publish' as const,
      stepCode: '04',
      label: 'Yayın & Büyüme',
      shortLabel: 'Yayın',
      checkpoints: publishCheckpoints,
      outputSummary: `${tagCount}/13 Etiket · ${roasMetrics.profitPerUnit >= 0 ? '+' : ''}$${roasMetrics.profitPerUnit.toFixed(2)} Net Kâr`,
    },
  ];

  let foundFirstIncomplete = false;
  let currentRecommendedStage: ProjectStageId = 'publish';

  const stages: StageContinuityState[] = rawStages.map((raw) => {
    const completedCount = raw.checkpoints.filter((c) => c.done).length;
    const totalCount = raw.checkpoints.length;
    const percent = Math.round((completedCount / Math.max(1, totalCount)) * 100);
    const isDone = completedCount === totalCount;

    let status: StageProgressStatus;
    if (isDone) {
      status = 'completed';
    } else if (!foundFirstIncomplete) {
      status = 'active';
      foundFirstIncomplete = true;
      currentRecommendedStage = raw.id;
    } else {
      status = 'upcoming';
    }

    return {
      id: raw.id,
      stepCode: raw.stepCode,
      label: raw.label,
      shortLabel: raw.shortLabel,
      status,
      completedCount,
      totalCount,
      percent,
      metric: isDone ? 'Hazır' : `${completedCount}/${totalCount}`,
      outputSummary: raw.outputSummary,
      checkpoints: raw.checkpoints,
    };
  });

  const totalDone = stages.reduce((acc, s) => acc + s.completedCount, 0);
  const totalPossible = stages.reduce((acc, s) => acc + s.totalCount, 0);
  const overallPercent = Math.round((totalDone / Math.max(1, totalPossible)) * 100);
  const completedStagesCount = stages.filter((s) => s.status === 'completed').length;

  // Deterministic Chronological Next Best Action (01 -> 02 -> 03 -> 04)
  const firstScene = project.scenes[0];
  const firstSceneMissingImage = project.scenes.find((s) => sceneIntents[s.id]?.status === 'needs_image');
  const firstSceneMissingVideo = project.scenes.find((s) => sceneIntents[s.id]?.status === 'needs_video');

  let nextAction: NextBestAction;
  if (!hasPhoto) {
    nextAction = {
      id: 'next_upload_photo',
      stage: 'design',
      designSubApp: 'overview',
      actionKind: 'upload_photo',
      label: 'Referans Görsel Yükle',
      reason: 'Yüklediğin görsel FLUX 3 Klein, Storyboard ve tüm kanal çekim planlarına otomatik aktarılır.',
    };
  } else if (!hasHook) {
    nextAction = {
      id: 'next_pick_hook',
      stage: 'design',
      designSubApp: 'hooks',
      actionKind: 'navigate',
      label: 'Açılış Kancasını Seç',
      reason: 'İlk 2 saniye kancası seçildiğinde açılış sahnesi (sc-1) ve Video Röntgeni hedefi otomatik güncellenir.',
    };
  } else if (!hasPlatformPlan) {
    nextAction = {
      id: 'next_platform_plan',
      stage: 'design',
      designSubApp: 'platforms',
      actionKind: 'navigate',
      label: 'İlk Kanal Planını Oluştur',
      reason: 'Instagram, TikTok veya Etsy çekim planını açıp sahnelerini tek tıkla Prodüksiyona aktarabilirsin.',
    };
  } else if (!hasAnyImage && (firstSceneMissingImage || firstScene)) {
    const targetScene = firstSceneMissingImage ?? firstScene!;
    nextAction = {
      id: 'next_flux_frame',
      stage: 'production',
      productionSubApp: 'colab_studio',
      actionKind: 'navigate',
      label: `${targetScene.id} için FLUX 3 Kare Üret`,
      reason: 'Tasarım aşamasındaki ürün referansı ve sahne promptu Colab Video Studio’ya hazır aktarıldı.',
      handoff: {
        sceneId: targetScene.id,
        colabEngine: 'flux3_klein',
        referenceImageUrl: project.productPhoto?.url ?? null,
        sourceLabel: '01 · Tasarım → 02 · Prodüksiyon',
      },
    };
  } else if (!hasAnyVideo && (firstSceneMissingVideo || firstScene)) {
    const targetScene = firstSceneMissingVideo ?? firstScene!;
    const intent = sceneIntents[targetScene.id];
    nextAction = {
      id: 'next_minimax_video',
      stage: 'production',
      productionSubApp: 'colab_studio',
      actionKind: 'navigate',
      label: `${targetScene.id} Karesini MiniMax H3 Videoya Çevir`,
      reason: 'Hazır FLUX 3 karesi başlangıç karesi (I2V) olarak otomatik bağlanır ve hareketli klibe dönüşür.',
      handoff: {
        sceneId: targetScene.id,
        colabEngine: 'minimax_h3',
        referenceImageUrl: intent?.firstFrameUrl ?? project.productPhoto?.url ?? null,
        sourceLabel: 'FLUX 3 Klein → MiniMax H3',
      },
    };
  } else if (!hasAllTags) {
    nextAction = {
      id: 'next_seo_tags',
      stage: 'publish',
      publishSubApp: 'seo',
      actionKind: 'navigate',
      label: `Vitrin SEO Etiketlerini Tamamla (${tagCount}/13)`,
      reason: 'Üretim hazır — eksik arama etiketlerini tamamlayıp tüm yayın paketini tek tıkla dışa aktarabilirsin.',
    };
  } else if (!hasHealthyProfit) {
    nextAction = {
      id: 'next_roas_check',
      stage: 'publish',
      publishSubApp: 'finance',
      actionKind: 'navigate',
      label: 'Fiyat & ROAS Marjını Netleştir',
      reason: 'Yayına çıkmadan önce birim net kâr ve başa baş ROAS eşiğini doğrula.',
    };
  } else {
    nextAction = {
      id: 'next_copy_launch_pack',
      stage: 'publish',
      publishSubApp: 'seo',
      actionKind: 'copy_pack',
      label: 'Tam Yayın Paketini Kopyala',
      reason: 'Tasarım, Prodüksiyon, Post-Prodüksiyon ve Yayın adımları tamamlandı — proje yayına hazır.',
    };
  }

  return {
    overallPercent,
    completedStagesCount,
    currentRecommendedStage,
    stages,
    stageById: {
      design: stages[0],
      production: stages[1],
      post: stages[2],
      publish: stages[3],
    },
    sceneIntents,
    imagesReadyCount,
    videosReadyCount,
    nextAction,
  };
}

/**
 * Computes the inherited-from-previous-stage & handoff-to-next-stage context ribbon
 * for whichever stage the user is currently viewing.
 */
export function buildStageContextRibbon(
  stage: ProjectStageId,
  project: StudioProject,
  continuity: PipelineContinuitySnapshot
): StageContextRibbon {
  const readyPlatforms = Object.keys(project.platformBlueprints ?? {}).length;
  const tagCount = project.etsySeo?.tags.length ?? 0;

  switch (stage) {
    case 'design':
      return {
        stage: 'design',
        inheritedFromLabel: null,
        inheritedItems: [
          project.productPhoto?.url ? 'Referans görsel bağlı' : 'Referans görsel bekleniyor',
          project.hook.trim() ? 'Açılış kancası aktif' : 'Açılış kancası eksik',
          `${readyPlatforms}/6 kanal planı`,
          `${project.scenes.length} sahne omurgası`,
        ],
        forwardLabel: '02 · Prodüksiyona Aktar',
        forwardHint: 'Görsel referans, kanca ve sahne promptları Colab Studio’ya hazır taşınır.',
        forwardTarget: {
          stage: 'production',
          productionSubApp: 'colab_studio',
          actionKind: 'navigate',
        },
      };
    case 'production':
      return {
        stage: 'production',
        inheritedFromLabel: '01 · Tasarımdan Aktarıldı',
        inheritedItems: [
          project.productPhoto?.url ? 'Referans Görsel Bağlı' : 'Metinden Üretim Modu',
          project.hook.trim()
            ? `Kanca: “${project.hook.trim().slice(0, 42)}${project.hook.trim().length > 42 ? '…' : ''}”`
            : 'Kanca henüz seçilmedi',
          `${project.scenes.length} Sahne Promptu`,
        ],
        forwardLabel: '03 · Post-Prodüksiyona Geç',
        forwardHint: `${continuity.imagesReadyCount} kare ve ${continuity.videosReadyCount} video kurgu masasına otomatik eşlenir.`,
        forwardTarget: {
          stage: 'post',
          postSubApp: 'delivery',
          actionKind: 'navigate',
        },
      };
    case 'post':
      return {
        stage: 'post',
        inheritedFromLabel: '02 · Prodüksiyondan Aktarıldı',
        inheritedItems: [
          `${project.scenes.length} Sahne Dizilimi`,
          `${continuity.imagesReadyCount} FLUX 3 Kare`,
          `${continuity.videosReadyCount} MiniMax H3 Video`,
        ],
        forwardLabel: '04 · Yayın & Büyümeye Geç',
        forwardHint: 'Onaylanan sahne ve kanca vitrin SEO, trendler ve kâr hesabına bağlanır.',
        forwardTarget: {
          stage: 'publish',
          publishSubApp: 'seo',
          actionKind: 'navigate',
        },
      };
    case 'publish':
      return {
        stage: 'publish',
        inheritedFromLabel: '01–03 · Üretimden Aktarıldı',
        inheritedItems: [
          project.hook.trim() ? 'Açılış Kancası Hazır' : 'Kanca Eksik',
          `${continuity.imagesReadyCount} Kare · ${continuity.videosReadyCount} Video`,
          `${tagCount}/13 SEO Etiketi`,
        ],
        forwardLabel: 'Tam Yayın Paketini Kopyala',
        forwardHint: 'Başlık, 13 etiket, viral kanca ve tüm sahne promptları tek panoda birleşir.',
        forwardTarget: {
          stage: 'publish',
          publishSubApp: 'seo',
          actionKind: 'copy_pack',
        },
      };
  }
}

/**
 * Pure helper: Applies a chosen hook to the project AND syncs it into the opening scene (sc-1)
 * so Stage 02 (Colab Video Studio & Uzman Ekip) immediately works with the chosen hook.
 */
export function applyHookToProjectScenes(
  scenes: StudioScene[],
  hook: string
): StudioScene[] {
  const cleanHook = hook.trim();
  if (!cleanHook || scenes.length === 0) return scenes;

  return scenes.map((scene, index) => {
    if (index !== 0) return scene;
    const cleanedNote = scene.visualNote
      .replace(/^\[Açılış Kancası:[^\]]*\]\s*/i, '')
      .trim();
    const cleanedMotion = scene.motionPrompt
      .replace(/^Opening hook beat:\s*"[^"]*"\.\s*/i, '')
      .trim();

    return {
      ...scene,
      visualNote: `[Açılış Kancası: ${cleanHook}] ${cleanedNote}`.trim(),
      motionPrompt: `Opening hook beat: "${cleanHook}". ${cleanedMotion}`.trim(),
    };
  });
}

/**
 * Pure helper: Converts a generated Platform Production Bible's scene list
 * into unified `StudioScene[]` so Stage 01 Platform Plans flow directly into
 * Stage 02 Colab Video Studio & Stage 03 Post-Production.
 */
export function extractScenesFromPlatformBible(
  bible: PlatformProductionBible,
  existingScenes: StudioScene[]
): StudioScene[] {
  if (!bible.scenes || bible.scenes.length === 0) return existingScenes;

  return bible.scenes.map((shot, idx) => {
    const fallback = existingScenes[idx];
    const id = `sc-${idx + 1}`;
    const rawDuration = Number(shot.durationSec);
    const durationSec = Math.max(
      3,
      Math.min(20, Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : fallback?.durationSec ?? 6)
    );

    const cameraSummary = [shot.cameraAngle, shot.cameraMovement, shot.lensSpec, shot.lightingSetup]
      .filter(Boolean)
      .join(' · ');

    const composedImagePrompt = [
      shot.blockingAction,
      cameraSummary,
      shot.onScreenText ? `Text framing space for "${shot.onScreenText}"` : '',
    ]
      .filter(Boolean)
      .join('. ');

    const composedMotionPrompt = [shot.blockingAction, shot.cameraMovement]
      .filter(Boolean)
      .join('. ');

    return {
      id,
      title: shot.title?.trim() || fallback?.title || `Sahne ${idx + 1}`,
      durationSec,
      cameraAngle: fallback?.cameraAngle ?? 'macro_closeup',
      visualNote: shot.blockingAction?.trim() || fallback?.visualNote || '',
      imagePrompt: shot.keyframePrompt?.trim() || composedImagePrompt || fallback?.imagePrompt || '',
      motionPrompt: shot.motionPrompt?.trim() || composedMotionPrompt || fallback?.motionPrompt || '',
      audioCue: [shot.dialogueOrVo, shot.soundCue].filter(Boolean).join(' · ') || fallback?.audioCue || '',
      studioPipeline: fallback?.studioPipeline,
    };
  });
}
