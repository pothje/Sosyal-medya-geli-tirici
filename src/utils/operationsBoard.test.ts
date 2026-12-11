import test from 'node:test';
import assert from 'node:assert/strict';
import type { StudioProject } from './studioEngine';
import { computePipelineContinuity } from './pipelineContinuity';
import { calculateEtsyProfitRoas, DEFAULT_ETSY_PROFIT_ROAS_INPUTS } from './etsyProfitRoas';
import type { ColabStudioAsset } from './colabStudio';
import type { StudioSystemCorrelationSnapshot } from './studioSystemCorrelation';
import type { PlatformProductionBible } from './productionBible';
import {
  buildProjectPortfolioSummary,
  buildSceneOperationRows,
  createNextBlankScene,
  resolveCheckpointNavigationTarget,
} from './operationsBoard';

const SAMPLE_PHOTO = {
  filename: 'ceramic_ref.jpg',
  url: '/uploads/ceramic.jpg',
  mimeType: 'image/jpeg',
  analysisSummary: 'Natural warm matte ceramic on linen table',
  palette: ['#3B2E24', '#D6B88D'],
  lightingMood: 'Soft side daylight',
  materialNotes: 'Handcrafted matte stoneware',
  uploadedAt: '2026-12-09T10:00:00.000Z',
};

const BASE_CORRELATION: StudioSystemCorrelationSnapshot = {
  readyDesksCount: 5,
  totalDesksCount: 8,
  deskReadinessPct: 63,
  readyPlatformsCount: 1,
  blendedRoas: 5.4,
  roasTrendDeltaPct: 12,
  totalNetProfit: 270,
  trendOpportunityCount: 2,
  topTrendGrowthPct: 42,
  attachedTrendsCount: 0,
  trendBulletinNicheMismatch: false,
  trendBulletinNicheFocus: null,
  seoTagCount: 0,
  seoAlgorithmAlertLevel: null,
  trendToSeoOverlapCount: 0,
  trendToSeoOverlapPct: 0,
  missingTrendSeoKeywords: [],
  crossModuleSyncScorePct: 60,
  harnessScorePct: 80,
  activeRulesCount: 4,
  pruneCandidateCount: 0,
  highImpactRulesCount: 2,
  resourceDrainRulesCount: 0,
  headlineInsight: 'Hazır',
  recommendedActionLabel: 'SEO',
  recommendedTarget: 'seo_desk',
};

function makeProject(overrides: Partial<StudioProject> = {}): StudioProject {
  return {
    id: 'PRJ-OPS-01',
    title: 'Botanik Seramik Vazo',
    concept: 'Doğal gün ışığında el yapımı mat seramik vazo tanıtım filmi.',
    hook: 'İlk 3 saniyede el yapımı doku farkı',
    visualAnchor: 'Warm natural sunlit studio table',
    negativePrompt: 'plastic glare, blurry',
    sourceTrendTitle: null,
    productPhoto: null,
    etsySeo: null,
    aspectRatio: '9:16',
    targetEngine: 'wan',
    createdAt: '2026-12-09T10:00:00.000Z',
    updatedAt: '2026-12-09T10:00:00.000Z',
    messages: [],
    platformBlueprints: {},
    trendTips: [],
    scenes: [
      {
        id: 'sc-1',
        title: 'Açılış Karesi',
        durationSec: 5,
        cameraAngle: 'macro_closeup',
        visualNote: 'Sıcak gün ışığında doku yakın çekim',
        imagePrompt: 'Macro editorial handcrafted ceramic vase on linen table',
        motionPrompt: 'Slow macro push-in across matte ceramic texture',
        audioCue: 'Doğal ortam sesi',
      },
      {
        id: 'sc-2',
        title: 'Detay Geçişi',
        durationSec: 6,
        cameraAngle: 'overhead_flatlay',
        visualNote: 'Üstten simetrik kadraj',
        imagePrompt: 'Overhead flatlay of artisan ceramic vase with dried stems',
        motionPrompt: 'Smooth top-down glide across rim contour',
        audioCue: 'Yumuşak fırça sesi',
      },
      {
        id: 'sc-3',
        title: 'Final Kapanışı',
        durationSec: 7,
        cameraAngle: 'wide_establishing',
        visualNote: 'Mekanda sıcak final',
        imagePrompt: 'Artisan ceramic vase styled in sunlit living room',
        motionPrompt: 'Gentle pull-back revealing warm room styling',
        audioCue: 'Akustik kapanış',
      },
    ],
    ...overrides,
  };
}

function makeAsset(overrides: Partial<ColabStudioAsset>): ColabStudioAsset {
  return {
    id: 'asset-1',
    projectId: 'PRJ-OPS-01',
    sceneId: 'sc-1',
    sceneTitle: 'Açılış Karesi',
    engine: 'flux3_klein',
    mediaType: 'image',
    mediaUrl: 'data:image/png;base64,abc',
    prompt: 'test prompt',
    aspectRatio: '9:16',
    seed: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

test('buildSceneOperationRows tracks prompt, FLUX image, and MiniMax video progression per scene', () => {
  const project = makeProject();
  const assets: ColabStudioAsset[] = [
    makeAsset({ id: 'img-1', projectId: project.id, sceneId: 'sc-1', mediaType: 'image', engine: 'flux3_klein' }),
    makeAsset({ id: 'img-2', projectId: project.id, sceneId: 'sc-2', sceneTitle: 'Detay Geçişi', mediaType: 'image', engine: 'flux3_klein' }),
    makeAsset({ id: 'vid-2', projectId: project.id, sceneId: 'sc-2', sceneTitle: 'Detay Geçişi', mediaType: 'video', engine: 'minimax_h3', mediaUrl: 'https://example.com/sc2.mp4' }),
  ];

  const roas = calculateEtsyProfitRoas(DEFAULT_ETSY_PROFIT_ROAS_INPUTS);
  const continuity = computePipelineContinuity(project, assets, roas, BASE_CORRELATION);

  const rows = buildSceneOperationRows(project, assets, continuity.sceneIntents);
  assert.equal(rows.length, project.scenes.length);

  // sc-1 has prompt + FLUX image -> next action should be H3 Video
  const r1 = rows.find((r) => r.scene.id === 'sc-1')!;
  assert.equal(r1.hasImage, true);
  assert.equal(r1.hasVideo, false);
  assert.equal(r1.statusLabel, 'Video Bekliyor');
  assert.equal(r1.actionLabel, 'H3 Video Üret');
  assert.equal(r1.recommendedEngine, 'minimax_h3');
  assert.equal(r1.actionTarget, 'colab');

  // sc-2 has FLUX image + MiniMax video -> ready for X-Ray
  const r2 = rows.find((r) => r.scene.id === 'sc-2')!;
  assert.equal(r2.hasVideo, true);
  assert.equal(r2.statusLabel, 'Yayına Hazır');
  assert.equal(r2.actionTarget, 'post_xray');

  // sc-3 has only prompt -> needs FLUX frame
  const r3 = rows.find((r) => r.scene.id === 'sc-3')!;
  assert.equal(r3.hasImage, false);
  assert.equal(r3.statusLabel, 'Kare Bekliyor');
  assert.equal(r3.actionLabel, 'FLUX Kare Üret');
  assert.equal(r3.recommendedEngine, 'flux3_klein');
});

test('buildProjectPortfolioSummary computes accurate stage bottleneck and counts', () => {
  const project = makeProject();
  // Without product photo -> bottleneck is photo upload in Stage 01
  const summaryNoPhoto = buildProjectPortfolioSummary({ ...project, productPhoto: null }, []);
  assert.equal(summaryNoPhoto.currentStageId, 'design');
  assert.equal(summaryNoPhoto.nextStepLabel, 'Referans görsel ekle');

  // With photo + hook, without platform plan -> bottleneck is platform plan in Stage 01
  const withPhotoNoPlatform = makeProject({ productPhoto: SAMPLE_PHOTO });
  const summaryNeedsPlatform = buildProjectPortfolioSummary(withPhotoNoPlatform, []);
  assert.equal(summaryNeedsPlatform.currentStageId, 'design');
  assert.equal(summaryNeedsPlatform.nextStepLabel, 'İlk kanal planını oluştur');

  // With photo + hook + platform blueprint -> next bottleneck becomes FLUX frame in Stage 02
  const withDesignReady = makeProject({
    productPhoto: SAMPLE_PHOTO,
    platformBlueprints: {
      instagram: { platformId: 'instagram' } as PlatformProductionBible,
    },
  });
  const summaryNeedsFlux = buildProjectPortfolioSummary(withDesignReady, []);
  assert.equal(summaryNeedsFlux.currentStageId, 'production');
  assert.equal(summaryNeedsFlux.nextStepLabel, 'FLUX 3 ilk kareyi üret');

  // With FLUX image present -> next bottleneck becomes MiniMax video
  const summaryNeedsVideo = buildProjectPortfolioSummary(withDesignReady, [
    makeAsset({ projectId: withDesignReady.id, sceneId: 'sc-1', mediaType: 'image' }),
  ]);
  assert.equal(summaryNeedsVideo.currentStageId, 'production');
  assert.equal(summaryNeedsVideo.nextStepLabel, 'MiniMax H3 video üret');
  assert.equal(summaryNeedsVideo.imageCount, 1);
  assert.equal(summaryNeedsVideo.videoCount, 0);
});

test('resolveCheckpointNavigationTarget maps every stage checkpoint to its exact sub-app', () => {
  assert.equal(resolveCheckpointNavigationTarget('design', 'photo').actionKind, 'upload_photo');
  assert.equal(resolveCheckpointNavigationTarget('design', 'hook').designSubApp, 'hooks');
  assert.equal(resolveCheckpointNavigationTarget('design', 'platforms').designSubApp, 'platforms');
  assert.equal(resolveCheckpointNavigationTarget('production', 'team').productionSubApp, 'team');
  assert.equal(resolveCheckpointNavigationTarget('production', 'flux_frames').productionSubApp, 'colab_studio');
  assert.equal(resolveCheckpointNavigationTarget('post', 'media_match').postSubApp, 'delivery');
  assert.equal(resolveCheckpointNavigationTarget('publish', 'trend_sync').publishSubApp, 'trends');
  assert.equal(resolveCheckpointNavigationTarget('publish', 'roas').publishSubApp, 'finance');
  assert.equal(resolveCheckpointNavigationTarget('publish', 'seo_tags').publishSubApp, 'seo');
});

test('createNextBlankScene generates sequential sc-N identifiers safely', () => {
  const project = makeProject();
  const next = createNextBlankScene(project.scenes, project.title);
  assert.equal(next.id, `sc-${project.scenes.length + 1}`);
  assert.ok(next.imagePrompt.length > 10);
  assert.ok(next.motionPrompt.length > 10);
});
