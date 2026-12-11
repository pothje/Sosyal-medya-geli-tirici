import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_SEED_PROJECTS } from './studioEngine';
import {
  computeStatusBoardSummary,
  computeSubAgentStatusRows,
} from './subAgentStatusBoard';

test('computeSubAgentStatusRows returns all 8 specialist sub-agents with real S01 readiness and excerpts', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  const s1 = project.scenes[0];

  const rows = computeSubAgentStatusRows({
    project,
    activeSceneId: s1.id,
    sendingChat: false,
    runningSeo: false,
    runningSubAgent: null,
    runningFullPipelineSceneId: null,
  });

  assert.equal(rows.length, 8);
  assert.equal(rows[0].deskId, 'senarist');
  assert.equal(rows[0].state, 'ready');
  assert.equal(rows[0].progressPercent, 100);
  assert.ok(rows[0].outputExcerpt.length > 10);

  const designer = rows.find((r) => r.deskId === 'sanat_set');
  assert.ok(designer);
  assert.equal(designer.state, 'ready');
  assert.equal(designer.progressPercent, 100);
  assert.ok(designer.outputExcerpt.includes('lazer kesim'));
  assert.ok(designer.workloadDetail.includes('teknik kilit'));
  assert.ok(designer.fullOutputExcerpt.length >= designer.outputExcerpt.length);

  const summary = computeStatusBoardSummary(rows);
  assert.equal(summary.totalCount, 8);
  assert.equal(summary.runningCount, 0);
  assert.equal(summary.queuedCount, 0);
  assert.ok(summary.readyCount >= 7);
});

test('computeSubAgentStatusRows reflects scene switch to S02 with honest cross-scene coverage', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  const s2 = project.scenes[1];

  const rows = computeSubAgentStatusRows({
    project,
    activeSceneId: s2.id,
    sendingChat: false,
    runningSeo: false,
    runningSubAgent: null,
    runningFullPipelineSceneId: null,
  });

  const kurgucu = rows.find((r) => r.deskId === 'kurgu_hareket');
  assert.ok(kurgucu);
  assert.equal(kurgucu.state, 'idle');
  assert.equal(kurgucu.progressPercent, 25); // 1 of 4 scenes has pipeline output
  assert.ok(kurgucu.metricLabel.includes('1/4'));
  assert.ok(kurgucu.workloadDetail.includes('1/4 sahne'));
  assert.ok(kurgucu.outputExcerpt.includes('S01 hazır'));

  // Project-wide Senarist remains ready across scene switches
  const senarist = rows.find((r) => r.deskId === 'senarist');
  assert.equal(senarist?.state, 'ready');
  assert.ok(senarist?.workloadDetail.includes('sn akış'));
});

test('computeSubAgentStatusRows marks active running agent and downstream queued agents during 1->6 pipeline', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  const s2 = project.scenes[1];

  const rows = computeSubAgentStatusRows({
    project,
    activeSceneId: s2.id,
    sendingChat: false,
    runningSeo: false,
    runningSubAgent: { sceneId: s2.id, agentId: 'goruntu_kamera' },
    runningFullPipelineSceneId: s2.id,
  });

  const dop = rows.find((r) => r.deskId === 'goruntu_kamera');
  const light = rows.find((r) => r.deskId === 'isik_renk');
  const kurgucu = rows.find((r) => r.deskId === 'kurgu_hareket');
  const art = rows.find((r) => r.deskId === 'sanat_set');

  assert.equal(dop?.state, 'running');
  assert.equal(dop?.stateLabel, 'İşleniyor');
  assert.equal(light?.state, 'queued');
  assert.equal(kurgucu?.state, 'queued');
  assert.equal(art?.state, 'idle');

  const summary = computeStatusBoardSummary(rows);
  assert.equal(summary.runningCount, 1);
  assert.equal(summary.queuedCount, 4);
  assert.equal(summary.idleCount, 2);
  assert.equal(summary.errorCount, 0);
  assert.equal(
    summary.readyCount + summary.runningCount + summary.queuedCount + summary.idleCount + summary.errorCount,
    summary.totalCount
  );
});

test('computeSubAgentStatusRows reflects live Senarist and Etsy SEO running states', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  const rows = computeSubAgentStatusRows({
    project,
    activeSceneId: project.scenes[0].id,
    sendingChat: true,
    runningSeo: true,
    runningSubAgent: null,
    runningFullPipelineSceneId: null,
  });

  assert.equal(rows.find((r) => r.deskId === 'senarist')?.state, 'running');
  assert.equal(rows.find((r) => r.deskId === 'etsy_seo')?.state, 'running');
});

test('computeSubAgentStatusRows surfaces error state per failing agent without affecting healthy peers', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  const s2 = project.scenes[1];
  const rows = computeSubAgentStatusRows({
    project,
    activeSceneId: s2.id,
    sendingChat: false,
    runningSeo: false,
    runningSubAgent: null,
    runningFullPipelineSceneId: null,
    chatError: 'Senarist sunucu zaman aşımı',
    seoError: 'SEO servisi yanıt vermedi',
    failedSubAgent: {
      sceneId: s2.id,
      agentId: 'isik_renk',
      message: 'Işık şefi yanıtı geçersiz JSON döndü',
    },
  });

  assert.equal(rows.find((r) => r.deskId === 'senarist')?.state, 'error');
  assert.equal(rows.find((r) => r.deskId === 'etsy_seo')?.state, 'error');
  assert.equal(rows.find((r) => r.deskId === 'isik_renk')?.state, 'error');
  assert.equal(rows.find((r) => r.deskId === 'isik_renk')?.stateLabel, 'Hata');
  assert.equal(rows.find((r) => r.deskId === 'sanat_set')?.state, 'idle');

  const summary = computeStatusBoardSummary(rows);
  assert.equal(summary.errorCount, 3);
});
