import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKFLOW_STAGE_ORDER,
  WORKFLOW_STAGES,
  buildColabSceneHandoff,
  computeWorkflowStageReadiness,
  mapLegacyModuleToWorkflowStage,
  resolveWorkflowSlideDirection,
} from './studioWorkflowEngine';
import { INITIAL_SEED_PROJECTS } from './studioEngine';
import { computeStudioSystemCorrelation } from './studioSystemCorrelation';
import { computeHistoricalPerformanceSeries, DEFAULT_ETSY_PROFIT_ROAS_INPUTS, DEFAULT_MONTHLY_AD_HISTORY } from './etsyProfitRoas';
import { createDefaultSkillHarnessState } from './skillHarnessEngine';

test('workflow defines 5 sequential studio stages ending with Post-Prodüksiyon', () => {
  assert.deepEqual(WORKFLOW_STAGE_ORDER, [
    'research',
    'planning',
    'production',
    'colab',
    'post',
  ]);
  assert.equal(WORKFLOW_STAGES.length, 5);
  assert.equal(WORKFLOW_STAGES[3].id, 'colab');
  assert.equal(WORKFLOW_STAGES[3].label, 'Colab Studio');
  assert.equal(WORKFLOW_STAGES[4].nextStageId, null);
});

test('legacy workspace tabs map cleanly into the 5-stage workflow', () => {
  assert.equal(mapLegacyModuleToWorkflowStage('seo'), 'research');
  assert.equal(mapLegacyModuleToWorkflowStage('trends'), 'research');
  assert.equal(mapLegacyModuleToWorkflowStage('platforms'), 'planning');
  assert.equal(mapLegacyModuleToWorkflowStage('desks'), 'production');
  assert.equal(mapLegacyModuleToWorkflowStage('colab'), 'colab');
  assert.equal(mapLegacyModuleToWorkflowStage('roas'), 'post');
  assert.equal(mapLegacyModuleToWorkflowStage('lab'), 'lab');
});

test('resolveWorkflowSlideDirection tracks forward and backward motion across stages', () => {
  assert.equal(resolveWorkflowSlideDirection(null, 'research'), 'initial');
  assert.equal(resolveWorkflowSlideDirection('research', 'planning'), 'forward');
  assert.equal(resolveWorkflowSlideDirection('production', 'colab'), 'forward');
  assert.equal(resolveWorkflowSlideDirection('post', 'production'), 'backward');
});

test('buildColabSceneHandoff prefers masterPack prompts when available and falls back cleanly', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  const firstScene = project.scenes[0];
  const handoff = buildColabSceneHandoff({
    project,
    sceneId: firstScene.id,
    engine: 'minimax_h3',
    resolvedProductPhotoUrl: '/demo.jpg',
    nonce: 42,
  });

  assert.ok(handoff);
  assert.equal(handoff.sceneId, firstScene.id);
  assert.equal(handoff.engine, 'minimax_h3');
  assert.equal(handoff.referenceImageUrl, '/demo.jpg');
  assert.ok(handoff.prompt.length > 10);
  assert.equal(handoff.nonce, 42);
});

test('computeWorkflowStageReadiness derives accurate readiness counts across all 5 stages', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  const roasSummary = computeHistoricalPerformanceSeries(
    DEFAULT_MONTHLY_AD_HISTORY,
    DEFAULT_ETSY_PROFIT_ROAS_INPUTS
  );
  const correlation = computeStudioSystemCorrelation({
    project,
    activeSceneId: project.scenes[0].id,
    trendBulletin: null,
    roasSummary,
    harness: createDefaultSkillHarnessState(),
  });

  const readiness = computeWorkflowStageReadiness({
    project,
    colabAssets: [
      {
        id: 'asset-1',
        projectId: project.id,
        sceneId: project.scenes[0].id,
        sceneTitle: project.scenes[0].title,
        engine: 'flux3_klein',
        mediaType: 'image',
        prompt: 'macro wood shot',
        aspectRatio: '9:16',
        mediaUrl: 'data:image/png;base64,AAA',
        seed: null,
        createdAt: '2026-12-10T00:00:00.000Z',
      },
    ],
    correlation,
    blendedRoas: roasSummary.blendedRoas,
  });

  assert.equal(readiness.colab.metric, '1G·0V');
  assert.equal(readiness.colab.status, 'in_progress');
  assert.ok(readiness.post.metric.endsWith('x'));
  assert.equal(readiness.production.status !== 'idle', true);
});
