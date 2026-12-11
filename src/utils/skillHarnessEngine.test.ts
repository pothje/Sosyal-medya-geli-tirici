import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ACTIVE_RULES_PER_SKILL,
  applyUserSkillFeedback,
  buildUnifiedSkillEngineSystemInstruction,
  computeHarnessContextStats,
  createDefaultSkillHarnessState,
  evaluateSkillOutputWithHarness,
  normalizeUnifiedBundleResponse,
  pruneSkillHarnessState,
  recordHarnessRunAndLearn,
  restorePrunedRule,
} from './skillHarnessEngine';
import { STUDIO_SUBAGENT_CATALOG } from './studioSubAgents';

test('Single Studio Engine mounts only active skill rules and omits pruned rules', () => {
  const base = createDefaultSkillHarnessState('2026-12-02T10:00:00Z');
  assert.equal(base.rules.length, STUDIO_SUBAGENT_CATALOG.length * 3);

  const bundlePrompt = buildUnifiedSkillEngineSystemInstruction(
    STUDIO_SUBAGENT_CATALOG.map((m) => m.id),
    base
  );
  assert.equal(bundlePrompt.injectedRuleIds.length, 18);
  assert.ok(bundlePrompt.instruction.includes('Single Studio AI Engine'));
  assert.ok(bundlePrompt.instruction.includes('SKILL 1:'));
  assert.ok(bundlePrompt.instruction.includes('SKILL 6:'));

  // Mark one rule pruned and confirm it disappears from mounted instruction
  const firstRule = base.rules[0];
  const withPruned = {
    ...base,
    rules: base.rules.map((r) => (r.id === firstRule.id ? { ...r, status: 'pruned' as const } : r)),
  };
  const singlePrompt = buildUnifiedSkillEngineSystemInstruction(['sanat_set'], withPruned);
  assert.equal(singlePrompt.injectedRuleIds.length, 2);
  assert.ok(!singlePrompt.instruction.includes(firstRule.text));
});

test('normalizeUnifiedBundleResponse maps 6 skills and masterPack into SceneStudioPipeline', () => {
  const sampleSkill = {
    summary: 'El işçiliği deri ve pirinç toka dokusu kilitlendi.',
    specs: [
      { label: 'Malzeme', value: 'Full-grain vegetable tanned leather' },
      { label: 'Lens', value: '85mm macro T2.0' },
      { label: 'Işık', value: '3800K warm rim light' },
    ],
    promptDirectives:
      'Macro studio photograph of vegetable-tanned full-grain leather belt with brushed brass buckle on dark walnut bench, 85mm cinema lens, soft warm key light.',
    continuityLocks: [
      'Maintain dark walnut worktable grain across every shot without synthetic glare.',
      'Keep solid brushed brass buckle alignment centered in frame.',
    ],
  };

  const normalized = normalizeUnifiedBundleResponse(
    {
      skills: {
        sanat_set: sampleSkill,
        goruntu_kamera: sampleSkill,
        isik_renk: sampleSkill,
        kurgu_hareket: sampleSkill,
        ses_foley: sampleSkill,
        master_prompt: sampleSkill,
      },
      masterPack: {
        firstFramePrompt:
          'Photorealistic 9:16 macro studio frame of a hand-stitched full-grain leather belt resting on dark walnut wood with natural morning rim light.',
        videoMotionPrompt:
          'Slow 5-second slider push-in as artisan hands fasten the brushed brass buckle smoothly with rigid leather physics and zero edge warp.',
        audioPrompt:
          'Close-mic leather creak, crisp solid brass buckle click at 2.1s, warm quiet workshop room tone.',
        negativePrompt: 'warped leather edges, plastic sheen, extra fingers, flickering shadows, text overlays',
        targetModelNotes: 'Wan 2.1 için sabit odak ve düşük hareket gürültüsü optimize edildi.',
        qaChecklist: ['Deri dokusu tutarlı', 'Toka metali sabit', 'Foley zamanı net'],
      },
    },
    'Full-grain leather belt macro reveal',
    'gemini-4-hydrogen'
  );

  assert.equal(Object.keys(normalized.agents).length, 6);
  assert.ok(normalized.masterPack.firstFramePrompt.includes('full-grain leather belt'));
  assert.equal(normalized.pipeline.themeBrief, 'Full-grain leather belt macro reveal');
});

test('Harness evaluates runs, learns novel rules, and Prune trims duplicates and weak rules', () => {
  let state = createDefaultSkillHarnessState('2026-12-02T10:00:00Z');
  const injectedIds = state.rules.filter((r) => r.skillId === 'sanat_set').map((r) => r.id);

  const evaluation = evaluateSkillOutputWithHarness({
    mode: 'single_skill',
    sceneId: 'sc-1',
    projectTitle: 'Full-Grain Leather Belt',
    themeBrief: 'Leather belt macro stitching and brass buckle',
    outputs: {
      sanat_set: {
        agentId: 'sanat_set',
        summary: 'Full-grain leather belt texture and walnut bench locked.',
        specs: [
          { label: 'Doku', value: 'Full-grain leather grain' },
          { label: 'Zemin', value: 'Matte walnut wood' },
          { label: 'Aksesuar', value: 'Brushed brass buckle' },
        ],
        promptDirectives:
          'Full-grain leather belt macro stitching with brushed brass buckle on dark walnut workshop table, crisp tactile edge burnishing.',
        continuityLocks: [
          'Preserve saddle-stitched waxed thread cadence and burnished dark leather bevel across macro cuts.',
          'Keep brushed brass buckle reflection soft under 3800K side window light.',
        ],
        completedAt: '2026-12-02T10:05:00Z',
      },
    },
    injectedRuleCount: injectedIds.length,
    activePromptChars: 1400,
  });

  assert.ok(evaluation.overallScore >= 85);
  assert.ok(evaluation.learnedRule);
  assert.equal(evaluation.learnedRule?.skillId, 'sanat_set');

  const learnedRes = recordHarnessRunAndLearn(state, evaluation, injectedIds);
  state = learnedRes.nextState;
  assert.equal(learnedRes.learnedAdded, true);
  assert.equal(state.totalRuns, 1);
  assert.equal(state.totalLearned, 1);

  // Add a duplicate rule and a weak underperforming rule, plus push above maxActive cap
  state = applyUserSkillFeedback(state, {
    skillId: 'sanat_set',
    customRule: 'Preserve saddle-stitched waxed thread cadence and burnished dark leather bevel across macro shots.',
  });
  state = {
    ...state,
    rules: [
      ...state.rules,
      {
        id: 'rule-weak-test',
        skillId: 'sanat_set',
        text: 'Add neon rainbow smoke effects behind rustic handmade woodwork.',
        origin: 'learned',
        weight: 0.32,
        uses: 4,
        passCount: 0,
        avgScore: 52,
        status: 'active',
        createdAt: '2026-12-02T10:01:00Z',
        updatedAt: '2026-12-02T10:02:00Z',
      },
    ],
  };

  const pruneResult = pruneSkillHarnessState(state);
  assert.ok(pruneResult.prunedRules.length >= 1);
  assert.ok(pruneResult.savedChars > 0);
  const weakAfter = pruneResult.nextState.rules.find((r) => r.id === 'rule-weak-test');
  assert.equal(weakAfter?.status, 'pruned');

  const activeSanatCount = pruneResult.nextState.rules.filter(
    (r) => r.skillId === 'sanat_set' && r.status === 'active'
  ).length;
  assert.ok(activeSanatCount <= MAX_ACTIVE_RULES_PER_SKILL);

  // Restore works cleanly
  const restored = restorePrunedRule(pruneResult.nextState, 'rule-weak-test');
  assert.equal(restored.rules.find((r) => r.id === 'rule-weak-test')?.status, 'active');

  const stats = computeHarnessContextStats(pruneResult.nextState);
  assert.ok(stats.activeRuleCount > 0);
  assert.ok(stats.prunedRuleCount >= 1);
});

test('Skill Insights feed tracks prune removals, rule optimizations, restores, filtering, and legacy synthesis', async () => {
  const { deriveSkillInsightsFeed, sanitizeSkillHarnessState } = await import('./skillHarnessEngine');

  let state = createDefaultSkillHarnessState('2026-12-02T11:00:00Z');
  // Strengthen goruntu_kamera rules -> emits optimized insight
  state = applyUserSkillFeedback(state, {
    skillId: 'goruntu_kamera',
    rating: 'up',
    nowIso: '2026-12-02T11:01:00Z',
  });
  assert.equal(state.insights.length, 1);
  assert.equal(state.insights[0].kind, 'optimized');
  assert.equal(state.insights[0].affectedRules[0].skillId, 'goruntu_kamera');

  // Inject an underperforming rule and run manual Prune -> emits prune insight with removed rule & efficiency gain
  state = {
    ...state,
    rules: [
      ...state.rules,
      {
        id: 'rule-weak-insight',
        skillId: 'isik_renk',
        text: 'Use harsh green fluorescent flicker over warm handcrafted wooden surfaces.',
        origin: 'learned',
        weight: 0.28,
        uses: 3,
        passCount: 0,
        avgScore: 48,
        status: 'active',
        createdAt: '2026-12-02T11:01:30Z',
        updatedAt: '2026-12-02T11:01:40Z',
      },
    ],
  };

  const pruneRes = pruneSkillHarnessState(state, { nowIso: '2026-12-02T11:02:00Z', trigger: 'manual' });
  assert.equal(pruneRes.insight.kind, 'prune');
  assert.ok(pruneRes.insight.savedChars > 0);
  assert.ok(pruneRes.insight.efficiencyGainPct > 0);
  assert.equal(pruneRes.insight.affectedRules[0].ruleId, 'rule-weak-insight');
  assert.equal(pruneRes.insight.affectedRules[0].action, 'removed');

  // Filter checks
  const allFeed = deriveSkillInsightsFeed(pruneRes.nextState, 'all');
  const prunedOnly = deriveSkillInsightsFeed(pruneRes.nextState, 'pruned');
  const optimizedOnly = deriveSkillInsightsFeed(pruneRes.nextState, 'optimized');
  assert.equal(allFeed.length, 2);
  assert.equal(prunedOnly.length, 1);
  assert.equal(prunedOnly[0].kind, 'prune');
  assert.equal(optimizedOnly.length, 1);
  assert.equal(optimizedOnly[0].kind, 'optimized');

  // Restore rule -> appends restored insight
  const restoredState = restorePrunedRule(pruneRes.nextState, 'rule-weak-insight', '2026-12-02T11:03:00Z');
  assert.equal(restoredState.insights[0].kind, 'restored');
  assert.equal(restoredState.insights[0].affectedRules[0].action, 'restored');

  // Sanitize preserves insights cleanly
  const sanitized = sanitizeSkillHarnessState(JSON.parse(JSON.stringify(restoredState)));
  assert.equal(sanitized.insights.length, 3);

  // Legacy synthesis: persisted state without insights array synthesizes accurate pruned & optimized items
  const legacyState = { ...pruneRes.nextState, insights: [] };
  const synthesized = deriveSkillInsightsFeed(legacyState, 'all');
  assert.ok(synthesized.some((e) => e.kind === 'prune' && e.affectedRules.some((r) => r.ruleId === 'rule-weak-insight')));
});

test('Prune Assistant detects low-usage and low-score candidates and prunes only user-approved rules safely', async () => {
  const { detectPruneCandidates, pruneSelectedRules } = await import('./skillHarnessEngine');

  let state = createDefaultSkillHarnessState('2026-12-02T12:00:00Z');
  // Add an explicit low-score rule and a never-used surplus rule on sanat_set
  state = {
    ...state,
    totalRuns: 2,
    rules: [
      ...state.rules.map((r) => ({ ...r, uses: 3, avgScore: 92, weight: 0.9 })),
      {
        id: 'rule-low-score-cand',
        skillId: 'sanat_set',
        text: 'Add distracting glossy neon border frames around handcrafted wooden products.',
        origin: 'learned',
        weight: 0.55,
        uses: 3,
        passCount: 1,
        avgScore: 61,
        status: 'active',
        createdAt: '2026-12-02T12:01:00Z',
        updatedAt: '2026-12-02T12:01:00Z',
      },
      {
        id: 'rule-low-usage-cand',
        skillId: 'goruntu_kamera',
        text: 'Use ultra-wide 14mm fisheye distortion for tabletop product closeups.',
        origin: 'user',
        weight: 0.78,
        uses: 0,
        passCount: 0,
        avgScore: 84,
        status: 'active',
        createdAt: '2026-12-02T12:01:10Z',
        updatedAt: '2026-12-02T12:01:10Z',
      },
    ],
  };

  const candidates = detectPruneCandidates(state);
  assert.equal(candidates.length, 2);
  // Low score candidate should be prioritized first
  assert.equal(candidates[0].ruleId, 'rule-low-score-cand');
  assert.equal(candidates[0].reasonType, 'low_score');
  assert.equal(candidates[1].ruleId, 'rule-low-usage-cand');
  assert.equal(candidates[1].reasonType, 'low_usage');

  // Approve deleting ONLY the low-score rule
  const res = pruneSelectedRules(state, ['rule-low-score-cand'], '2026-12-02T12:02:00Z');
  assert.equal(res.prunedRules.length, 1);
  assert.equal(res.prunedRules[0].id, 'rule-low-score-cand');
  assert.ok(res.savedChars > 0);
  assert.equal(res.insight.kind, 'prune');
  assert.ok(res.insight.summary.includes('Prune Asistanı'));

  // The unapproved low-usage rule must still be active
  assert.equal(res.nextState.rules.find((r) => r.id === 'rule-low-usage-cand')?.status, 'active');
  assert.equal(res.nextState.rules.find((r) => r.id === 'rule-low-score-cand')?.status, 'pruned');

  // Safety guard: attempting to prune ALL rules of a skill must still preserve >= 2 active rules
  const allSanatIds = res.nextState.rules
    .filter((r) => r.skillId === 'sanat_set' && r.status === 'active')
    .map((r) => r.id);
  const guarded = pruneSelectedRules(res.nextState, allSanatIds, '2026-12-02T12:03:00Z');
  const remainingSanat = guarded.nextState.rules.filter(
    (r) => r.skillId === 'sanat_set' && r.status === 'active'
  );
  assert.equal(remainingSanat.length, 2);
});

test('Compare Skill Rules quantifies side-by-side pipeline efficiency, token footprint, and semantic overlap', async () => {
  const { compareSkillRuleVersions, getDefaultComparisonRulePair } = await import('./skillHarnessEngine');

  const base = createDefaultSkillHarnessState('2026-12-02T12:30:00Z');
  const state = {
    ...base,
    rules: [
      ...base.rules,
      {
        id: 'rule-v2-lean',
        skillId: 'sanat_set' as const,
        text: 'Natural birch wood 5mm matte finish with crisp laser-cut grain.',
        origin: 'learned' as const,
        weight: 0.96,
        uses: 4,
        passCount: 4,
        avgScore: 97,
        status: 'active' as const,
        createdAt: '2026-12-02T12:31:00Z',
        updatedAt: '2026-12-02T12:31:00Z',
      },
      {
        id: 'rule-v1-bloated',
        skillId: 'sanat_set' as const,
        text: 'Try to keep natural birch wood material somewhat consistent across every single camera angle and avoid synthetic reflections or glowing glossy plastic textures whenever possible in the shot.',
        origin: 'core' as const,
        weight: 0.58,
        uses: 4,
        passCount: 2,
        avgScore: 68,
        status: 'pruned' as const,
        prunedReason: 'Düşük harness performansı',
        createdAt: '2026-12-02T12:30:10Z',
        updatedAt: '2026-12-02T12:31:30Z',
      },
    ],
  };

  const defaultPair = getDefaultComparisonRulePair(state);
  assert.ok(defaultPair);
  assert.equal(defaultPair?.[0], 'rule-v2-lean');
  assert.equal(defaultPair?.[1], 'rule-v1-bloated');

  const cmp = compareSkillRuleVersions(state, 'rule-v2-lean', 'rule-v1-bloated');
  assert.ok(cmp);
  assert.equal(cmp?.winner, 'A');
  assert.ok((cmp?.efficiencyDeltaPts ?? 0) > 15);
  assert.ok((cmp?.charDelta ?? 0) < 0);
  assert.ok((cmp?.tokenDelta ?? 0) < 0);
  assert.ok((cmp?.latencyDeltaMs ?? 0) < 0);
  assert.ok((cmp?.semanticOverlapPct ?? 0) >= 0);
  assert.ok(cmp?.recommendation.includes('Sürüm A'));
});

test('Skill Rule Sandbox simulates edits non-destructively, analyzes impact, and commits cleanly to production harness', async () => {
  const {
    analyzeSandboxRuleDraft,
    buildSandboxHarnessState,
    commitSandboxRuleUpdate,
  } = await import('./skillHarnessEngine');

  const base = createDefaultSkillHarnessState('2026-12-02T13:00:00Z');
  const target = base.rules.find((r) => r.skillId === 'goruntu_kamera')!;
  const newLogic = 'Lock 85mm macro prime at T2.2 with slow 3cm/s slider push-in and zero zoom drift.';

  // Ephemeral sandbox state must NOT mutate original base state
  const sandboxState = buildSandboxHarnessState(base, {
    ruleId: target.id,
    draftText: newLogic,
    draftWeight: 0.96,
  });
  assert.equal(base.rules.find((r) => r.id === target.id)?.text, target.text);
  assert.equal(sandboxState.rules.find((r) => r.id === target.id)?.text, newLogic);
  assert.equal(sandboxState.rules.find((r) => r.id === target.id)?.weight, 0.96);

  // Instant diagnostics reflect changes and mount modified rule in instruction excerpt
  const analysis = analyzeSandboxRuleDraft(base, {
    ruleId: target.id,
    draftText: newLogic,
    draftWeight: 0.96,
  });
  assert.ok(analysis);
  assert.equal(analysis?.isChanged, true);
  assert.equal(analysis?.isValid, true);
  assert.ok(analysis?.mountedInstructionExcerpt.includes(newLogic));
  assert.ok((analysis?.efficiencyDeltaPts ?? 0) >= 0);

  // Committing persists update and records an optimization insight
  const committed = commitSandboxRuleUpdate(base, {
    ruleId: target.id,
    text: newLogic,
    weight: 0.96,
    sandboxScore: 95,
    nowIso: '2026-12-02T13:05:00Z',
  });
  assert.ok(committed.updatedRule);
  assert.equal(committed.nextState.rules.find((r) => r.id === target.id)?.text, newLogic);
  assert.equal(committed.nextState.rules.find((r) => r.id === target.id)?.avgScore, 95);
  assert.equal(committed.nextState.insights[0]?.kind, 'optimized');
  assert.ok(committed.nextState.insights[0]?.summary.includes('Sandbox'));
});

test('Skill Rule Sandbox supports creating, diagnosing, and committing brand-new rules from Template Library', async () => {
  const {
    analyzeSandboxNewRuleDraft,
    buildSandboxNewRuleHarnessState,
    commitSandboxNewRule,
  } = await import('./skillHarnessEngine');

  const base = createDefaultSkillHarnessState('2026-12-02T13:30:00Z');
  const templateRuleText =
    'Start every scene with an immediate tactile hero action inside the first 1.5 seconds to stop feed scrolling.';

  const ephemeral = buildSandboxNewRuleHarnessState(base, {
    skillId: 'kurgu_hareket',
    draftText: templateRuleText,
    draftWeight: 0.95,
  });
  assert.equal(base.rules.length + 1, ephemeral.rules.length);

  const diag = analyzeSandboxNewRuleDraft(base, {
    skillId: 'kurgu_hareket',
    draftText: templateRuleText,
    draftWeight: 0.95,
  });
  assert.ok(diag);
  assert.equal(diag?.isValid, true);
  assert.equal(diag?.isChanged, true);
  assert.ok(diag?.mountedInstructionExcerpt.includes(templateRuleText));

  const created = commitSandboxNewRule(base, {
    skillId: 'kurgu_hareket',
    text: templateRuleText,
    weight: 0.95,
    templateTitle: 'İlk 1.5 sn Scroll-Stopper Mikro Hareket',
    sandboxScore: 96,
    nowIso: '2026-12-02T13:35:00Z',
  });
  assert.ok(created.createdRule);
  assert.equal(created.nextState.rules.length, base.rules.length + 1);
  assert.equal(created.createdRule?.avgScore, 96);
  assert.equal(created.nextState.insights[0]?.kind, 'optimized');
  assert.ok(created.nextState.insights[0]?.summary.includes('Şablon Kütüphanesi'));
});





