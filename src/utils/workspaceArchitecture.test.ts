import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WORKSPACE_ROUTE,
  PROJECT_STAGES,
  STORE_SECTIONS,
  buildWorkspaceBreadcrumb,
  mapLegacyModuleToProjectRoute,
  mapProjectStageToLegacyModule,
  resolveProjectSwitchRoute,
} from './workspaceArchitecture';

test('architecture exposes exactly 3 studio sections and 4 ordered production stages without duplicate IDs', () => {
  assert.equal(STORE_SECTIONS.length, 3);
  assert.equal(PROJECT_STAGES.length, 4);

  const ids = [...STORE_SECTIONS, ...PROJECT_STAGES].map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(
    STORE_SECTIONS.map((s) => s.id),
    ['projects', 'radar', 'system']
  );
  assert.deepEqual(
    PROJECT_STAGES.map((s) => s.id),
    ['design', 'production', 'post', 'publish']
  );
  assert.deepEqual(
    PROJECT_STAGES.map((s) => s.stepCode),
    ['01', '02', '03', '04']
  );
});

test('buildWorkspaceBreadcrumb reflects store scope vs 4-stage project scope with sub-app detail', () => {
  const storeCrumb = buildWorkspaceBreadcrumb({
    route: { ...DEFAULT_WORKSPACE_ROUTE, scope: 'store', storeSection: 'radar' },
    activeProjectTitle: 'Seramik Kupa Kampanyası',
    activePlatformLabel: null,
  });
  assert.deepEqual(storeCrumb, {
    rootLabel: 'Stüdyo',
    projectTitle: null,
    sectionLabel: 'Trend Radarı',
    detailLabel: null,
  });

  const prodCrumb = buildWorkspaceBreadcrumb({
    route: {
      ...DEFAULT_WORKSPACE_ROUTE,
      scope: 'project',
      projectStage: 'production',
      productionSubApp: 'colab_studio',
    },
    activeProjectTitle: 'Seramik Kupa Kampanyası',
    activePlatformLabel: null,
  });
  assert.deepEqual(prodCrumb, {
    rootLabel: 'Projeler',
    projectTitle: 'Seramik Kupa Kampanyası',
    sectionLabel: '02 · Prodüksiyon',
    detailLabel: 'Colab Video Studio',
  });

  const platformCrumb = buildWorkspaceBreadcrumb({
    route: {
      ...DEFAULT_WORKSPACE_ROUTE,
      scope: 'project',
      projectStage: 'design',
      designSubApp: 'platforms',
    },
    activeProjectTitle: 'Seramik Kupa Kampanyası',
    activePlatformLabel: 'Instagram Reels',
  });
  assert.equal(platformCrumb.detailLabel, 'Instagram Reels');
});

test('legacy reducer modules map cleanly into the 4 production stages', () => {
  const seoRoute = mapLegacyModuleToProjectRoute('seo');
  assert.equal(seoRoute.projectStage, 'publish');
  assert.equal(seoRoute.publishSubApp, 'seo');
  assert.equal(mapProjectStageToLegacyModule('publish', 'seo'), 'seo');

  const trendsRoute = mapLegacyModuleToProjectRoute('trends');
  assert.equal(trendsRoute.projectStage, 'publish');
  assert.equal(trendsRoute.publishSubApp, 'trends');
  assert.equal(mapProjectStageToLegacyModule('publish', 'trends'), 'trends');

  const roasRoute = mapLegacyModuleToProjectRoute('roas');
  assert.equal(roasRoute.projectStage, 'publish');
  assert.equal(roasRoute.publishSubApp, 'finance');
  assert.equal(mapProjectStageToLegacyModule('publish', 'finance'), 'roas');

  const desksRoute = mapLegacyModuleToProjectRoute('desks');
  assert.equal(desksRoute.projectStage, 'production');
  assert.equal(desksRoute.productionSubApp, 'team');
  assert.equal(mapProjectStageToLegacyModule('production', 'seo', 'team'), 'desks');
});

test('selecting a project from Store enters Stage 01 Tasarım while preserving current stage when inside a Project', () => {
  const fromStore = resolveProjectSwitchRoute({
    ...DEFAULT_WORKSPACE_ROUTE,
    scope: 'store',
    storeSection: 'projects',
  });
  assert.equal(fromStore.scope, 'project');
  assert.equal(fromStore.projectStage, 'design');
  assert.equal(fromStore.designSubApp, 'overview');

  const fromProduction = resolveProjectSwitchRoute({
    ...DEFAULT_WORKSPACE_ROUTE,
    scope: 'project',
    projectStage: 'production',
    productionSubApp: 'colab_studio',
  });
  assert.equal(fromProduction.scope, 'project');
  assert.equal(fromProduction.projectStage, 'production');
  assert.equal(fromProduction.productionSubApp, 'colab_studio');
});
