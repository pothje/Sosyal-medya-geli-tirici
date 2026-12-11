import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ETSY_NICHE_SCENARIOS,
  SKILL_RULE_TEMPLATE_LIBRARY,
  detectTemplateOverlapWithHarness,
  filterSkillRuleTemplates,
  getScenarioMeta,
} from './skillRuleTemplates';
import { createDefaultSkillHarnessState } from './skillHarnessEngine';
import { STUDIO_SUBAGENT_CATALOG } from './studioSubAgents';

test('Template Library covers High Competition, Low Trend Volume, and all 6 studio sub-agent skills', () => {
  const scenarioIds = new Set(ETSY_NICHE_SCENARIOS.map((s) => s.id));
  assert.ok(scenarioIds.has('high_competition'));
  assert.ok(scenarioIds.has('low_trend_volume'));

  // Every scenario has at least 2 curated templates
  for (const scenario of ETSY_NICHE_SCENARIOS) {
    const matched = filterSkillRuleTemplates(SKILL_RULE_TEMPLATE_LIBRARY, {
      scenarioId: scenario.id,
    });
    assert.ok(matched.length >= 2, `Expected >=2 templates for ${scenario.id}`);
  }

  // Every studio sub-agent department has at least 1 template
  const coveredSkills = new Set(SKILL_RULE_TEMPLATE_LIBRARY.map((t) => t.skillId));
  for (const meta of STUDIO_SUBAGENT_CATALOG) {
    assert.ok(coveredSkills.has(meta.id), `Expected template coverage for ${meta.id}`);
  }

  // Every template obeys Harness length & weight bounds
  for (const tpl of SKILL_RULE_TEMPLATE_LIBRARY) {
    assert.ok(tpl.ruleText.length >= 20 && tpl.ruleText.length <= 220);
    assert.ok(tpl.recommendedWeight >= 0.5 && tpl.recommendedWeight <= 1);
  }
});

test('filterSkillRuleTemplates filters accurately by Etsy scenario, department, and search query', () => {
  const highComp = filterSkillRuleTemplates(SKILL_RULE_TEMPLATE_LIBRARY, {
    scenarioId: 'high_competition',
  });
  assert.ok(highComp.length >= 3);
  assert.ok(highComp.every((t) => t.scenarioId === 'high_competition'));

  const lowVolAudio = filterSkillRuleTemplates(SKILL_RULE_TEMPLATE_LIBRARY, {
    scenarioId: 'low_trend_volume',
    skillId: 'ses_foley',
  });
  assert.equal(lowVolAudio.length, 1);
  assert.equal(lowVolAudio[0].skillId, 'ses_foley');

  const queryMatch = filterSkillRuleTemplates(SKILL_RULE_TEMPLATE_LIBRARY, {
    query: 'High Competition',
  });
  assert.equal(queryMatch.length, highComp.length);
  assert.equal(getScenarioMeta('low_trend_volume').englishTag, 'Low Trend Volume');
});

test('detectTemplateOverlapWithHarness identifies net-new templates vs already-active rules', () => {
  const harness = createDefaultSkillHarnessState('2026-12-01T10:00:00.000Z');
  const template = SKILL_RULE_TEMPLATE_LIBRARY[0];

  const initialDiag = detectTemplateOverlapWithHarness(template, harness);
  assert.equal(initialDiag.alreadyCovered, false);

  const harnessWithTemplate = {
    ...harness,
    rules: [
      ...harness.rules,
      {
        id: 'rule-existing-tpl',
        skillId: template.skillId,
        text: template.ruleText,
        origin: 'user' as const,
        weight: template.recommendedWeight,
        uses: 2,
        passCount: 2,
        avgScore: 95,
        status: 'active' as const,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    ],
  };

  const coveredDiag = detectTemplateOverlapWithHarness(template, harnessWithTemplate);
  assert.equal(coveredDiag.alreadyCovered, true);
  assert.equal(coveredDiag.maxSimilarityPct, 100);
});
