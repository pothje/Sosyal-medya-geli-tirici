import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_PROVEN_PLAYBOOKS,
  addStudioFinding,
  applyPlaybookToProject,
  computeLabSummaryStats,
  createInitialExperimentLabState,
  extractPlaybookFromProject,
  filterPlaybooksBySource,
  normalizeAbExperimentResponse,
  promoteAbExperimentWinner,
  sanitizeExperimentLabState,
  toggleFindingPruneStatus,
} from './experimentLabEngine';
import { INITIAL_SEED_PROJECTS } from './studioEngine';

test('Experiment Lab supports promoting A/B winner as any finding kind (hook, technique, experiment, setting, rule)', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  let state = createInitialExperimentLabState('2026-12-10T00:00:00.000Z');

  const exp = normalizeAbExperimentResponse({
    raw: {
      resultA: {
        generatedSample: 'Warm workshop reveal',
        openingHook: '5 mm ahşap tıkırtısını dinle.',
        visualDirection: 'Macro 85mm side light',
        overallScore: 84,
        hookScore: 82,
        fidelityScore: 88,
        clarityScore: 82,
        strengths: ['Warm tone'],
        risks: ['Slower start'],
      },
      resultB: {
        generatedSample: 'Fast tactile snap + reveal',
        openingHook: 'İlk 1.5 saniyede bu ses neden rahatlatıyor?',
        visualDirection: 'Overhead 60 deg snap cut',
        overallScore: 93,
        hookScore: 95,
        fidelityScore: 91,
        clarityScore: 93,
        strengths: ['Instant hook'],
        risks: ['Needs crisp audio'],
      },
      recommendedWinner: 'B',
      comparisonSummary: 'B varyasyonu ilk 3 saniyede daha yüksek merak uyandırdı.',
    },
    project,
    stage: 'planning',
    focusLabel: 'Açılış Kancası',
    variantA: {
      label: 'Varyasyon A',
      theme: 'Sakin Atölye',
      promptOrAngle: 'Yavaş açılış',
      settingsNote: '3200K',
    },
    variantB: {
      label: 'Varyasyon B',
      theme: 'ASMR Hızlı Kanca',
      promptOrAngle: 'İlk 1.5 saniyede sesle aç',
      settingsNote: 'Makro mikrofon',
    },
  });

  state = { ...state, experiments: [exp, ...state.experiments] };

  // Promote Winner B specifically as a 'hook' (opening line), NOT locked to a skill rule
  const { nextState, promotedFinding } = promoteAbExperimentWinner(state, {
    experimentId: exp.id,
    winner: 'B',
    kind: 'hook',
  });

  assert.ok(promotedFinding);
  assert.equal(promotedFinding.kind, 'hook');
  assert.equal(promotedFinding.origin, 'ab_winner');
  assert.equal(promotedFinding.content, 'İlk 1.5 saniyede bu ses neden rahatlatıyor?');
  assert.equal(nextState.experiments[0].selectedWinner, 'B');
  assert.equal(nextState.experiments[0].promotedKind, 'hook');

  // Prune & restore round-trip works cleanly
  const pruned = toggleFindingPruneStatus(nextState, promotedFinding.id, 'Sezon değişti');
  assert.equal(pruned.findings.find((f) => f.id === promotedFinding.id)?.status, 'pruned');
  const restored = toggleFindingPruneStatus(pruned, promotedFinding.id);
  assert.equal(restored.findings.find((f) => f.id === promotedFinding.id)?.status, 'active');
});

test('Proven Playbooks unify curated recipes, platform presets, and user-extracted project templates', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  let state = createInitialExperimentLabState('2026-12-10T00:00:00.000Z');

  assert.ok(filterPlaybooksBySource(BUILTIN_PROVEN_PLAYBOOKS, 'curated_recipe').length >= 2);
  assert.ok(filterPlaybooksBySource(BUILTIN_PROVEN_PLAYBOOKS, 'platform_preset').length >= 2);

  // Extract a Proven Playbook from the active project
  const extracted = extractPlaybookFromProject({
    project,
    colabAssets: [],
    blendedRoas: 4.1,
    activeFindings: state.findings,
  });
  assert.equal(extracted.source, 'user_project');
  assert.ok(extracted.provenMetricLabel.includes('4.1x ROAS'));
  assert.ok(extracted.stagePacks.length >= 2);

  state = { ...state, playbooks: [...state.playbooks, extracted] };
  const applied = applyPlaybookToProject(state, project.id, extracted.id);
  assert.equal(applied.nextState.activePlaybookByProject[project.id], extracted.id);
  assert.ok(applied.addedFindingsCount >= 1);

  const sanitized = sanitizeExperimentLabState(applied.nextState);
  assert.equal(sanitized.activePlaybookByProject[project.id], extracted.id);
  assert.ok(computeLabSummaryStats(sanitized).playbookCount >= 5);

  const added = addStudioFinding(sanitized, {
    kind: 'experiment',
    stage: 'colab',
    title: 'Yeni kamera denemesi',
    content: 'Orbit arc ile 18 adım test et',
  });
  assert.equal(added.finding.kind, 'experiment');
});
