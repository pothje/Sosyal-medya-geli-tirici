import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHarnessEfficiencyDashboardData,
  buildLastNDates,
  formatShortCalendarLabel,
} from './harnessEfficiencyAnalytics.ts';
import { createDefaultSkillHarnessState } from './skillHarnessEngine.ts';

test('buildLastNDates returns exact 30 chronological UTC dates ending at referenceDateIso', () => {
  const dates = buildLastNDates(30, '2026-12-02T15:30:00.000Z');
  assert.equal(dates.length, 30);
  assert.equal(dates[0].date, '2026-11-03');
  assert.equal(dates[29].date, '2026-12-02');
  assert.equal(formatShortCalendarLabel('2026-12-02'), '2 Ara');
  assert.equal(formatShortCalendarLabel('2026-11-03'), '3 Kas');
});

test('buildHarnessEfficiencyDashboardData plots all 6 studio agents over 30 days and reflects pruned rule drag', () => {
  const state = createDefaultSkillHarnessState('2026-12-02T12:00:00.000Z');
  // Simulate heavy pruning on sanat_set and strong passes on master_prompt
  state.rules = state.rules.map((r) => {
    if (r.skillId === 'sanat_set' && (r.id.endsWith('-2') || r.id.endsWith('-3'))) {
      return {
        ...r,
        status: 'pruned',
        uses: 2,
        passCount: 1,
        avgScore: 70,
        updatedAt: '2026-11-28T10:00:00.000Z',
      };
    }
    if (r.skillId === 'master_prompt') {
      return {
        ...r,
        uses: 6,
        passCount: 6,
        avgScore: 98,
      };
    }
    return { ...r, uses: 3, passCount: 3, avgScore: 94 };
  });

  const data = buildHarnessEfficiencyDashboardData(state, {
    windowDays: 30,
    referenceDateIso: '2026-12-02T15:00:00.000Z',
  });

  assert.equal(data.windowDays, 30);
  assert.equal(data.dates.length, 30);
  assert.equal(data.agents.length, 6);
  assert.equal(data.totalPrunedRules, 2);

  const master = data.agents.find((a) => a.agentId === 'master_prompt');
  const sanat = data.agents.find((a) => a.agentId === 'sanat_set');
  assert.ok(master && sanat);
  assert.equal(master.points.length, 30);
  assert.equal(sanat.points.length, 30);
  assert.ok(
    master.currentRatio > sanat.currentRatio,
    `Expected master_prompt ratio (${master.currentRatio}) > heavily pruned sanat_set (${sanat.currentRatio})`
  );
  assert.equal(data.topAgent?.agentId, 'master_prompt');
  assert.equal(data.mostPrunedAgent?.agentId, 'sanat_set');
  assert.equal(
    sanat.points.some((pt) => pt.hadPruneEvent),
    true
  );
});

test('buildHarnessEfficiencyDashboardData supports 7D and 14D zoom windows and handles null harness cleanly', () => {
  const empty = buildHarnessEfficiencyDashboardData(null);
  assert.equal(empty.agents.length, 0);
  assert.equal(empty.blendedCurrentRatio, 0);
  assert.equal(empty.topAgent, null);

  const state = createDefaultSkillHarnessState('2026-12-02T12:00:00.000Z');
  const w14 = buildHarnessEfficiencyDashboardData(state, {
    windowDays: 14,
    referenceDateIso: '2026-12-02T15:00:00.000Z',
  });
  assert.equal(w14.dates.length, 14);
  assert.equal(w14.agents[0].points.length, 14);
});
