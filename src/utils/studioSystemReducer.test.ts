import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialStudioSystemState,
  selectActiveProject,
  selectActiveScene,
  selectResolvedSceneId,
  selectSubAgentModuleHealth,
  studioSystemReducer,
} from './studioSystemReducer';
import { INITIAL_SEED_PROJECTS } from './studioEngine';
import { computeHistoricalPerformanceSeries } from './etsyProfitRoas';
import { computeStudioSystemCorrelation } from './studioSystemCorrelation';
import { createDefaultSkillHarnessState } from './skillHarnessEngine';

test('studioSystemReducer hydrates all 4 domains cleanly and resolves active project/scene', () => {
  const demoProjects = INITIAL_SEED_PROJECTS;
  const harness = createDefaultSkillHarnessState();
  const initial = createInitialStudioSystemState();

  const hydrated = studioSystemReducer(initial, {
    type: 'BOOT_HYDRATE',
    projects: demoProjects,
    harness,
  });
  const ready = studioSystemReducer(hydrated, { type: 'BOOT_COMPLETE' });

  assert.equal(ready.studio.loadingProjects, false);
  assert.equal(selectActiveProject(ready)?.id, demoProjects[0].id);
  assert.equal(selectResolvedSceneId(ready), demoProjects[0].scenes[0].id);
  assert.equal(selectActiveScene(ready)?.id, demoProjects[0].scenes[0].id);
  assert.equal(ready.studio.skillHarness?.rules.length, harness.rules.length);
  assert.equal(ready.correlationMeta.revision, 1);
});

test('switching or creating projects clears stale cross-domain errors and resets active scene', () => {
  const demoProjects = INITIAL_SEED_PROJECTS;
  let state = studioSystemReducer(createInitialStudioSystemState(), {
    type: 'BOOT_HYDRATE',
    projects: demoProjects,
  });

  state = studioSystemReducer(state, { type: 'STUDIO_SET_CHAT_ERROR', error: 'chat failed' });
  state = studioSystemReducer(state, { type: 'SEO_SET_ERROR', error: 'seo failed' });
  state = studioSystemReducer(state, { type: 'STUDIO_SELECT_PLATFORM', platformId: 'instagram' });

  const targetProject = demoProjects[1];
  const switched = studioSystemReducer(state, {
    type: 'STUDIO_SELECT_PROJECT',
    projectId: targetProject.id,
  });

  assert.equal(switched.studio.activeProjectId, targetProject.id);
  assert.equal(switched.studio.selectedPlatform, null);
  assert.equal(switched.studio.chatError, null);
  assert.equal(switched.seo.seoError, null);
  assert.equal(switched.studio.selectedSceneId, targetProject.scenes[0]?.id ?? '');
});

test('Trend, ROAS, and SEO updates bump cross-module correlation metadata and sync cleanly', () => {
  const demoProjects = INITIAL_SEED_PROJECTS;
  let state = studioSystemReducer(createInitialStudioSystemState(), {
    type: 'BOOT_HYDRATE',
    projects: demoProjects,
    harness: createDefaultSkillHarnessState(),
  });
  const projId = demoProjects[0].id;

  // 1. Trend tip attach bumps flash token, activates Trends tab, and updates correlationMeta
  state = studioSystemReducer(state, {
    type: 'TREND_TIPS_UPDATED',
    projectId: projId,
    trendTips: [
      {
        id: 'tip-1',
        title: 'Botanical Owl Gift Puzzle',
        platform: 'both',
        momentum: 'peak',
        searchVolumeGrowthPercent: 34,
        summary: 'Rising botanical puzzle gift trend',
        keywords: ['wooden owl puzzle', 'botanical gift'],
        contentAngle: 'Macro tactile assembly',
        suggestedHook: '5 mm ahşap tıkırtısını dinle.',
        suggestedEngine: 'ltx',
        attachedAt: '2026-12-03T10:00:00.000Z',
      },
    ],
    flash: true,
    activateTrendsTab: true,
  });
  assert.equal(state.correlationMeta.lastSyncedDomain, 'trend');
  assert.equal(state.trend.trendFlashToken, 1);
  assert.equal(state.workspace.activeHubTab, 'trends');
  assert.equal(selectActiveProject(state)?.trendTips?.length, 1);

  // 2. ROAS entries update normalizes & marks roas domain synced
  state = studioSystemReducer(state, {
    type: 'ROAS_SET_ENTRIES',
    entries: [
      { id: 'r-2', date: '2026-12-02', adSpend: 30, attributedRevenue: 180 },
      { id: 'r-1', date: '2026-12-01', adSpend: 25, attributedRevenue: 125 },
    ],
  });
  assert.equal(state.correlationMeta.lastSyncedDomain, 'roas');
  assert.equal(state.roas.entries[0].date, '2026-12-01');
  assert.equal(state.roas.entries[1].date, '2026-12-02');

  // 3. SEO algorithm alert hydration marks seo domain synced
  state = studioSystemReducer(state, {
    type: 'SEO_ALERT_HYDRATED',
    alert: {
      id: 'EAA-1',
      projectId: projId,
      fetchedAt: '2026-12-03T12:00:00.000Z',
      sourceMode: 'live_search',
      alertLevel: 'elevated',
      headline: '2026 Etsy Semantic Gift Discovery',
      summary: 'Prioritize first 40 characters.',
      signals: [],
      adjustments: {
        suggestedTitle: 'Wooden Puzzle 500 Piece',
        titleReason: 'Clear front-loaded noun',
        tagsToAdd: [],
        tagsToReplace: [],
      },
      sources: [],
    },
  });
  assert.equal(state.correlationMeta.lastSyncedDomain, 'seo');
  assert.equal(state.seo.algorithmAlert?.id, 'EAA-1');

  // 4. Unified module health selector correlates all 4 pillars accurately
  const roasSummary = computeHistoricalPerformanceSeries(state.roas.entries, state.roas.inputs);
  const correlation = computeStudioSystemCorrelation({
    project: selectActiveProject(state),
    activeSceneId: selectResolvedSceneId(state),
    trendBulletin: state.trend.bulletin,
    roasSummary,
    harness: state.studio.skillHarness,
  });
  const health = selectSubAgentModuleHealth(state, correlation);

  assert.equal(health.trend.attachedCount, 1);
  assert.equal(health.trend.status, 'ready');
  assert.equal(health.roas.status, 'ready');
  assert.equal(health.roas.entryCount, 2);
  assert.equal(health.studio.status, 'ready');
  assert.equal(health.seo.status, 'ready');
  assert.equal(health.seo.hasAlgorithmAlert, true);
});

test('WORKSPACE_JUMP_CORRELATION_TARGET and WORKSPACE_FOCUS_SKILL_DESK route overlays atomically', () => {
  let state = createInitialStudioSystemState();

  state = studioSystemReducer(state, {
    type: 'WORKSPACE_JUMP_CORRELATION_TARGET',
    target: 'analytics_roas',
  });
  assert.equal(state.workspace.analyticsDrawer.open, true);
  assert.equal(state.workspace.analyticsDrawer.tab, 'roas_report');

  state = studioSystemReducer(state, {
    type: 'WORKSPACE_FOCUS_SKILL_DESK',
    deskId: 'etsy_seo',
  });
  assert.equal(state.studio.selectedDeskId, 'etsy_seo');
  assert.equal(state.workspace.subAgentPanelOpen, true);
  assert.equal(state.workspace.analyticsDrawer.open, false);

  state = studioSystemReducer(state, {
    type: 'WORKSPACE_JUMP_CORRELATION_TARGET',
    target: 'roas',
  });
  assert.equal(state.workspace.activeModule, 'roas');
  assert.equal(state.workspace.activeHubTab, 'roas');

  state = studioSystemReducer(state, {
    type: 'WORKSPACE_SET_ACTIVE_MODULE',
    module: 'trends',
  });
  assert.equal(state.workspace.activeModule, 'trends');
  assert.equal(state.workspace.activeHubTab, 'trends');
  assert.equal(state.correlationMeta.lastSyncedDomain, 'trend');

  state = studioSystemReducer(state, {
    type: 'WORKSPACE_JUMP_CORRELATION_TARGET',
    target: 'seo_desk',
  });
  assert.equal(state.workspace.activeModule, 'seo');
  assert.equal(state.studio.selectedDeskId, 'etsy_seo');
  assert.equal(state.workspace.rightInspectorMode, 'desks');
  assert.equal(state.workspace.subAgentPanelOpen, true);
});

test('centralized ROAS, Trend, and SEO orchestration actions update state & derived correlation atomically', async () => {
  const { selectStudioSystemDerived } = await import('./studioSystemReducer');
  let state = studioSystemReducer(createInitialStudioSystemState(), {
    type: 'BOOT_HYDRATE',
    projects: INITIAL_SEED_PROJECTS,
    harness: createDefaultSkillHarnessState(),
  });

  state = studioSystemReducer(state, { type: 'TREND_SET_SCOPE', scope: 'etsy' });
  state = studioSystemReducer(state, {
    type: 'TREND_SET_NICHE_FOCUS',
    nicheFocus: 'wooden botanical jigsaw',
  });
  assert.equal(state.trend.scope, 'etsy');
  assert.equal(state.trend.nicheFocus, 'wooden botanical jigsaw');

  state = studioSystemReducer(state, {
    type: 'ROAS_SAVE_AD_DATA',
    entries: [
      { id: 'd1', date: '2026-12-01', adSpend: 40, attributedRevenue: 240 },
      { id: 'd2', date: '2026-12-02', adSpend: 50, attributedRevenue: 300 },
    ],
    syncTotalsToCalculator: true,
  });
  assert.equal(state.roas.entries.length, 2);
  assert.equal(state.roas.inputs.adSpend, 90);
  assert.equal(state.roas.entryModalOpen, false);
  assert.equal(state.correlationMeta.lastSyncedDomain, 'roas');

  state = studioSystemReducer(state, {
    type: 'SEO_SET_BANNER_EXPANDED',
    expanded: true,
  });
  assert.equal(state.seo.bannerExpanded, true);

  const derived = selectStudioSystemDerived(state);
  assert.equal(derived.roasSummary.totalAdSpend, 90);
  assert.ok(derived.roasMetrics.grossRevenue > 0);
  assert.ok(derived.roasMetrics.roas !== null && derived.roasMetrics.roas > 0);
  assert.ok(derived.correlation.crossModuleSyncScorePct > 0);

  state = studioSystemReducer(state, {
    type: 'WORKSPACE_JUMP_CORRELATION_TARGET',
    target: 'seo_desk',
  });
  assert.equal(state.studio.selectedDeskId, 'etsy_seo');
  assert.equal(state.workspace.rightInspectorMode, 'desks');
  assert.equal(state.workspace.subAgentPanelOpen, true);
});
