import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyHookToProjectScenes,
  buildStageContextRibbon,
  computePipelineContinuity,
  extractScenesFromPlatformBible,
  resolveSceneProductionIntent,
} from './pipelineContinuity';
import type { StudioProject } from './studioEngine';
import type { ColabStudioAsset } from './colabStudio';
import type { EtsyProfitRoasResult } from './etsyProfitRoas';
import type { StudioSystemCorrelationSnapshot } from './studioSystemCorrelation';
import type { PlatformProductionBible } from './productionBible';

function makeProject(overrides: Partial<StudioProject> = {}): StudioProject {
  return {
    id: 'PRJ-001',
    title: 'Botanik Ahşap Puzzle 500 Parça',
    concept: 'Gün batımı ışığında doğal ceviz masa üzerinde lazer kesim botanik ahşap puzzle ASMR videosu.',
    hook: '',
    visualAnchor: 'Warm sunlit walnut desk',
    negativePrompt: 'blurry, plastic sheen',
    sourceTrendTitle: null,
    productPhoto: null,
    etsySeo: null,
    aspectRatio: '9:16',
    targetEngine: 'wan',
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    scenes: [
      {
        id: 'sc-1',
        title: 'Açılış Karesi',
        durationSec: 5,
        cameraAngle: 'macro_closeup',
        visualNote: 'Sıcak gün ışığında ilk parça yerleştirilir',
        imagePrompt: 'Macro editorial wooden puzzle piece on walnut desk',
        motionPrompt: 'Slow macro push-in as hand places wooden puzzle piece',
        audioCue: 'Tok ahşap tıklama ASMR',
      },
      {
        id: 'sc-2',
        title: 'Detay Geçişi',
        durationSec: 6,
        cameraAngle: 'overhead_flatlay',
        visualNote: 'Üstten simetrik kadraj',
        imagePrompt: 'Overhead flatlay of botanical wooden puzzle frame',
        motionPrompt: 'Smooth top-down glide across botanical edges',
        audioCue: 'Kuru ahşap sürtünme sesi',
      },
      {
        id: 'sc-3',
        title: 'Final Kapanışı',
        durationSec: 7,
        cameraAngle: 'wide_establishing',
        visualNote: 'Tamamlanan eserin sıcak finali',
        imagePrompt: 'Completed botanical wooden puzzle glowing in warm dusk light',
        motionPrompt: 'Gentle pull-back revealing full finished puzzle artwork',
        audioCue: 'Akustik gitar akoru',
      },
    ],
    messages: [],
    platformBlueprints: {},
    trendTips: [],
    ...overrides,
  };
}

const SAMPLE_PHOTO = {
  filename: 'puzzle_ref.jpg',
  url: '/uploads/puzzle.jpg',
  mimeType: 'image/jpeg',
  analysisSummary: 'Natural walnut and sage tones',
  palette: ['#3B2E24', '#7C8E74'],
  lightingMood: 'Golden hour raking light',
  materialNotes: 'Matte laser-cut birch wood',
  uploadedAt: '2026-12-08T10:00:00.000Z',
};

const HEALTHY_ROAS: EtsyProfitRoasResult = {
  grossRevenue: 1392,
  roas: 5.47,
  breakEvenRoas: 2.63,
  adSpendPerUnit: 10.6,
  etsyFeesPerUnit: 6.4,
  effectiveFeeRatePercent: 9.5,
  profitBeforeAdsPerUnit: 22,
  profitPerUnit: 11.4,
  totalNetProfit: 273.6,
  profitMarginPercent: 19.6,
  status: 'profitable',
  statusLabel: 'Kârlı',
  roasMeterPercent: 85,
};

const BASE_CORRELATION: StudioSystemCorrelationSnapshot = {
  readyDesksCount: 5,
  totalDesksCount: 8,
  deskReadinessPct: 63,
  readyPlatformsCount: 0,
  blendedRoas: 5.47,
  roasTrendDeltaPct: 12,
  totalNetProfit: 273.6,
  trendOpportunityCount: 2,
  topTrendGrowthPct: 45,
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

test('computePipelineContinuity advances chronologically from Stage 01 photo -> hook -> platform -> FLUX -> MiniMax -> SEO -> Ready', () => {
  // 1. Missing photo -> recommends uploading photo in Stage 01
  const p1 = makeProject();
  const c1 = computePipelineContinuity(p1, [], HEALTHY_ROAS, BASE_CORRELATION);
  assert.equal(c1.currentRecommendedStage, 'design');
  assert.equal(c1.nextAction.id, 'next_upload_photo');
  assert.equal(c1.nextAction.actionKind, 'upload_photo');

  // 2. Photo added, missing hook -> recommends picking hook in Stage 01
  const p2 = makeProject({ productPhoto: SAMPLE_PHOTO });
  const c2 = computePipelineContinuity(p2, [], HEALTHY_ROAS, BASE_CORRELATION);
  assert.equal(c2.nextAction.id, 'next_pick_hook');
  assert.equal(c2.nextAction.designSubApp, 'hooks');

  // 3. Photo + Hook + Platform ready -> recommends FLUX 3 Klein frame for sc-1 in Stage 02
  const p3 = makeProject({
    productPhoto: SAMPLE_PHOTO,
    hook: 'Bu son parça yerine otururken çıkan sesi dinle.',
    platformBlueprints: {
      instagram: { platformId: 'instagram' } as PlatformProductionBible,
    },
  });
  const c3 = computePipelineContinuity(p3, [], HEALTHY_ROAS, {
    ...BASE_CORRELATION,
    readyPlatformsCount: 1,
  });
  assert.equal(c3.stageById.design.status, 'completed');
  assert.equal(c3.currentRecommendedStage, 'production');
  assert.equal(c3.nextAction.id, 'next_flux_frame');
  assert.equal(c3.nextAction.handoff?.sceneId, 'sc-1');
  assert.equal(c3.nextAction.handoff?.colabEngine, 'flux3_klein');

  // 4. FLUX image produced for sc-1 -> automatically recommends MiniMax H3 I2V with that exact image attached
  const fluxAsset: ColabStudioAsset = {
    id: 'asset-img-1',
    projectId: p3.id,
    sceneId: 'sc-1',
    sceneTitle: 'Açılış Karesi',
    engine: 'flux3_klein',
    mediaType: 'image',
    mediaUrl: 'https://cdn.example.com/sc1-flux.png',
    prompt: p3.scenes[0].imagePrompt,
    aspectRatio: '9:16',
    seed: null,
    createdAt: '2026-12-08T10:05:00.000Z',
  };
  const c4 = computePipelineContinuity(p3, [fluxAsset], HEALTHY_ROAS, {
    ...BASE_CORRELATION,
    readyPlatformsCount: 1,
  });
  assert.equal(c4.nextAction.id, 'next_minimax_video');
  assert.equal(c4.nextAction.handoff?.sceneId, 'sc-1');
  assert.equal(c4.nextAction.handoff?.colabEngine, 'minimax_h3');
  assert.equal(c4.nextAction.handoff?.referenceImageUrl, 'https://cdn.example.com/sc1-flux.png');

  // 5. Video produced -> moves chronologically to Stage 04 SEO tags
  const videoAsset: ColabStudioAsset = {
    id: 'asset-vid-1',
    projectId: p3.id,
    sceneId: 'sc-1',
    sceneTitle: 'Açılış Karesi',
    engine: 'minimax_h3',
    mediaType: 'video',
    mediaUrl: 'https://cdn.example.com/sc1-h3.mp4',
    prompt: p3.scenes[0].motionPrompt,
    aspectRatio: '9:16',
    seed: null,
    createdAt: '2026-12-08T10:06:00.000Z',
  };
  const c5 = computePipelineContinuity(p3, [fluxAsset, videoAsset], HEALTHY_ROAS, {
    ...BASE_CORRELATION,
    readyPlatformsCount: 1,
  });
  assert.equal(c5.stageById.production.status, 'completed');
  assert.equal(c5.stageById.post.status, 'completed');
  assert.equal(c5.nextAction.id, 'next_seo_tags');
  assert.equal(c5.nextAction.stage, 'publish');
});

test('resolveSceneProductionIntent adapts per scene between FLUX 3, MiniMax H3 I2V, and Ready', () => {
  const project = makeProject({ productPhoto: SAMPLE_PHOTO });
  const assets: ColabStudioAsset[] = [
    {
      id: 'img-sc2',
      projectId: project.id,
      sceneId: 'sc-2',
      sceneTitle: 'Detay Geçişi',
      engine: 'flux3_klein',
      mediaType: 'image',
      mediaUrl: 'https://cdn.example.com/sc2.png',
      prompt: 'test',
      aspectRatio: '9:16',
      seed: null,
      createdAt: '2026-12-08T10:00:00.000Z',
    },
  ];

  const sc1 = resolveSceneProductionIntent(project, assets, 'sc-1');
  assert.equal(sc1.status, 'needs_image');
  assert.equal(sc1.recommendedEngine, 'flux3_klein');
  assert.equal(sc1.firstFrameUrl, '/uploads/puzzle.jpg');

  const sc2 = resolveSceneProductionIntent(project, assets, 'sc-2');
  assert.equal(sc2.status, 'needs_video');
  assert.equal(sc2.recommendedEngine, 'minimax_h3');
  assert.equal(sc2.firstFrameUrl, 'https://cdn.example.com/sc2.png');
});

test('applyHookToProjectScenes updates opening scene cleanly without duplicating hook prefix', () => {
  const project = makeProject();
  const once = applyHookToProjectScenes(project.scenes, 'İlk 2 saniyede yakalayan kanca');
  assert.ok(once[0].visualNote.includes('[Açılış Kancası: İlk 2 saniyede yakalayan kanca]'));
  assert.ok(once[0].motionPrompt.includes('Opening hook beat: "İlk 2 saniyede yakalayan kanca"'));
  assert.equal(once[1].visualNote, project.scenes[1].visualNote);

  const twice = applyHookToProjectScenes(once, 'Yeni güncellenmiş kanca');
  assert.equal(twice[0].visualNote.match(/\[Açılış Kancası:/g)?.length, 1);
  assert.ok(twice[0].visualNote.includes('Yeni güncellenmiş kanca'));
});

test('extractScenesFromPlatformBible maps platform shots cleanly into StudioScene format', () => {
  const project = makeProject();
  const bible = {
    platformId: 'tiktok',
    scenes: [
      {
        id: 'b-sc-1',
        number: 1,
        timecode: '0:00–0:04',
        durationSec: 4,
        title: 'Hızlı Kutu Açılışı',
        shotType: 'Macro',
        cameraAngle: 'Macro 85mm',
        lensSpec: '85mm f/2.8',
        cameraMovement: 'Whip pan',
        fpsShutter: '24fps 1/50',
        lightingSetup: 'Golden hour rim light',
        blockingAction: 'Hands open linen box revealing botanical wooden pieces',
        dialogueOrVo: 'Sadece 3 saniyede günün stresini sil.',
        deliveryTone: 'Warm natural',
        onScreenText: 'ASMR Ahşap Puzzle',
        soundCue: 'Crisp wood tap',
        keyframePrompt: 'Macro 85mm linen box opening with botanical wooden puzzle in warm golden light',
        motionPrompt: 'Whip pan revealing handcrafted wooden pieces',
      },
    ],
  } as unknown as PlatformProductionBible;

  const extracted = extractScenesFromPlatformBible(bible, project.scenes);
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].id, 'sc-1');
  assert.equal(extracted[0].durationSec, 4);
  assert.equal(extracted[0].title, 'Hızlı Kutu Açılışı');
  assert.ok(extracted[0].imagePrompt.includes('Macro 85mm'));
  assert.ok(extracted[0].audioCue.includes('Crisp wood tap'));
});

test('buildStageContextRibbon reflects inherited outputs across stages', () => {
  const project = makeProject({
    productPhoto: SAMPLE_PHOTO,
    hook: 'Doğal ceviz kokusu ve ahşap sesinin uyumu.',
  });
  const continuity = computePipelineContinuity(project, [], HEALTHY_ROAS, BASE_CORRELATION);
  const prodRibbon = buildStageContextRibbon('production', project, continuity);
  assert.equal(prodRibbon.inheritedFromLabel, '01 · Tasarımdan Aktarıldı');
  assert.ok(prodRibbon.inheritedItems.some((item) => item.includes('Referans Görsel Bağlı')));
  assert.equal(prodRibbon.forwardTarget.stage, 'post');
});
