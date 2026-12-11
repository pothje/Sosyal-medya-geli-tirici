import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STUDIO_SUBAGENT_CATALOG,
  buildSeedFirstScenePipeline,
  buildSubAgentSystemInstruction,
  buildSubAgentUserPrompt,
  computePipelineProgress,
  deriveShortSceneTheme,
  isValidSubAgentId,
  normalizeSubAgentResponse,
  sanitizeSceneStudioPipeline,
} from './studioSubAgents';
import { INITIAL_SEED_PROJECTS } from './studioEngine';

test('STUDIO_SUBAGENT_CATALOG defines 6 sequential specialist sub-agents', () => {
  assert.equal(STUDIO_SUBAGENT_CATALOG.length, 6);
  assert.deepEqual(
    STUDIO_SUBAGENT_CATALOG.map((a) => a.step),
    [1, 2, 3, 4, 5, 6]
  );
  assert.equal(isValidSubAgentId('sanat_set'), true);
  assert.equal(isValidSubAgentId('master_prompt'), true);
  assert.equal(isValidSubAgentId('unknown_agent'), false);
});

test('deriveShortSceneTheme condenses verbose prompts into concise summary lines', () => {
  const scene = INITIAL_SEED_PROJECTS[0].scenes[0];
  const short = deriveShortSceneTheme(scene);
  assert.ok(short.frameTheme.length > 10 && short.frameTheme.length <= 92);
  assert.ok(short.motionTheme.length > 10 && short.motionTheme.length <= 82);
  assert.ok(short.audioTheme.length > 5 && short.audioTheme.length <= 78);
});

test('buildSubAgentSystemInstruction produces unique domain-specialist rules per department', () => {
  const artPrompt = buildSubAgentSystemInstruction('sanat_set');
  const dopPrompt = buildSubAgentSystemInstruction('goruntu_kamera');
  const lightPrompt = buildSubAgentSystemInstruction('isik_renk');
  const masterPrompt = buildSubAgentSystemInstruction('master_prompt');

  assert.notEqual(artPrompt, dopPrompt);
  assert.notEqual(dopPrompt, lightPrompt);
  assert.ok(artPrompt.includes('Sanat Yönetmeni'));
  assert.ok(dopPrompt.includes('Görüntü Yönetmeni'));
  assert.ok(lightPrompt.includes('Işık Şefi'));
  assert.ok(masterPrompt.includes('Baş Prompt Mimarı'));
});

test('buildSubAgentUserPrompt chains upstream completed specialist outputs sequentially', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  const seedPipeline = buildSeedFirstScenePipeline();
  const scene = { ...project.scenes[0], studioPipeline: seedPipeline };

  const dopInput = buildSubAgentUserPrompt(project, scene, 'goruntu_kamera');
  assert.ok(dopInput.includes('[01. Sanat Yönetmeni & Set Tasarımı]'));
  assert.ok(!dopInput.includes('[03. Işık Şefi'));

  const masterInput = buildSubAgentUserPrompt(project, scene, 'master_prompt', 'Daha sıcak ışık');
  assert.ok(masterInput.includes('[01. Sanat Yönetmeni & Set Tasarımı]'));
  assert.ok(masterInput.includes('[02. Görüntü Yönetmeni'));
  assert.ok(masterInput.includes('[05. Ses Tasarımcısı'));
  assert.ok(masterInput.includes('Daha sıcak ışık'));
});

test('normalizeSubAgentResponse and computePipelineProgress handle specialist and master outputs', () => {
  const seed = buildSeedFirstScenePipeline();
  const fullProgress = computePipelineProgress(seed);
  assert.equal(fullProgress.completedCount, 6);
  assert.equal(fullProgress.isComplete, true);
  assert.equal(fullProgress.nextAgentId, null);

  const emptyProgress = computePipelineProgress(undefined);
  assert.equal(emptyProgress.completedCount, 0);
  assert.equal(emptyProgress.isComplete, false);
  assert.equal(emptyProgress.nextAgentId, 'sanat_set');

  const normalized = normalizeSubAgentResponse(
    {
      summary: 'Master sentez hazır.',
      specs: [{ label: 'Optik', value: '85mm T2.8' }],
      promptDirectives: '85mm macro directive',
      continuityLocks: ['Sabit ahşap kalınlığı'],
      masterPack: {
        firstFramePrompt: 'Cinema still prompt',
        videoMotionPrompt: 'Cinema motion prompt',
        audioPrompt: 'ASMR birch snap',
        negativePrompt: 'warped wood',
        targetModelNotes: 'Motion 4/10',
        qaChecklist: ['Kontrol 1'],
      },
    },
    'master_prompt',
    'gemini-4-hydrogen'
  );
  assert.equal(normalized.agentOutput.agentId, 'master_prompt');
  assert.equal(normalized.masterPack?.firstFramePrompt, 'Cinema still prompt');

  const sanitized = sanitizeSceneStudioPipeline(seed);
  assert.ok(sanitized?.masterPack?.firstFramePrompt.includes('ARRI Alexa Mini LF'));
});
