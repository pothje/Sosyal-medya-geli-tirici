import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HUB_NAVBAR_DOCK_ORDER,
  INITIAL_HUB_DOCK_REVEAL_STATE,
  buildHubNavBarDockItems,
  isWorkspaceTabModule,
  reduceHubDockReveal,
  resolveDockRevealFrameClasses,
  resolveRevealedDockModule,
} from './studioDockReveal';
import { INITIAL_SEED_PROJECTS } from './studioEngine';
import {
  createInitialStudioSystemState,
  selectActiveProject,
  selectResolvedSceneId,
  studioSystemReducer,
} from './studioSystemReducer';
import { computeHistoricalPerformanceSeries } from './etsyProfitRoas';
import { computeStudioSystemCorrelation } from './studioSystemCorrelation';
import { createDefaultSkillHarnessState } from './skillHarnessEngine';

test('buildHubNavBarDockItems unifies all 6 StudioHubView modules into one compact NavBar Dock', () => {
  let state = studioSystemReducer(createInitialStudioSystemState(), {
    type: 'BOOT_HYDRATE',
    projects: INITIAL_SEED_PROJECTS,
    harness: createDefaultSkillHarnessState(),
  });
  state = studioSystemReducer(state, { type: 'BOOT_COMPLETE' });

  const project = selectActiveProject(state);
  const selectedSceneId = selectResolvedSceneId(state);
  const roasSummary = computeHistoricalPerformanceSeries(
    state.roas.entries,
    state.roas.inputs
  );
  const correlation = computeStudioSystemCorrelation({
    project,
    activeSceneId: selectedSceneId,
    trendBulletin: state.trend.bulletin,
    roasSummary,
    harness: state.studio.skillHarness,
  });

  const items = buildHubNavBarDockItems({
    state,
    activeProject: project,
    correlation,
  });

  assert.deepEqual(
    items.map((item) => item.id),
    [...HUB_NAVBAR_DOCK_ORDER]
  );
  assert.equal(items.length, 6);
  assert.equal(items.find((i) => i.id === 'platforms')?.panelTitle, 'Platformlar');
  assert.equal(items.find((i) => i.id === 'desks')?.panelTitle, 'Uzman Ekip');
  assert.equal(items.find((i) => i.id === 'director')?.panelTitle, 'Yaratıcı Yönetmen');
});

test('reduceHubDockReveal reveals smoothly on hover and fades away on leave when unpinned', () => {
  const initialView = resolveRevealedDockModule(INITIAL_HUB_DOCK_REVEAL_STATE);
  assert.equal(initialView.isVisible, false);
  assert.equal(initialView.visibleModule, null);

  const hovered = reduceHubDockReveal(INITIAL_HUB_DOCK_REVEAL_STATE, {
    type: 'hover_enter',
    moduleId: 'seo',
  });
  const hoveredView = resolveRevealedDockModule(hovered);
  assert.equal(hoveredView.isVisible, true);
  assert.equal(hoveredView.visibleModule, 'seo');
  assert.equal(hoveredView.source, 'hover');
  assert.equal(hoveredView.isPinned, false);

  const afterLeave = reduceHubDockReveal(hovered, { type: 'hover_leave' });
  const afterLeaveView = resolveRevealedDockModule(afterLeave);
  assert.equal(afterLeaveView.isVisible, false);
  assert.equal(afterLeaveView.visibleModule, null);
});

test('reduceHubDockReveal supports click-pin, hover preview over another icon, and toggle-close', () => {
  const pinned = reduceHubDockReveal(INITIAL_HUB_DOCK_REVEAL_STATE, {
    type: 'toggle_pin',
    moduleId: 'platforms',
  });
  assert.equal(resolveRevealedDockModule(pinned).visibleModule, 'platforms');
  assert.equal(resolveRevealedDockModule(pinned).isPinned, true);

  // Hovering another icon temporarily previews it; leaving restores pinned module
  const previewing = reduceHubDockReveal(pinned, {
    type: 'hover_enter',
    moduleId: 'roas',
  });
  assert.equal(resolveRevealedDockModule(previewing).visibleModule, 'roas');
  assert.equal(resolveRevealedDockModule(previewing).source, 'hover');

  const restored = reduceHubDockReveal(previewing, { type: 'hover_leave' });
  assert.equal(resolveRevealedDockModule(restored).visibleModule, 'platforms');
  assert.equal(resolveRevealedDockModule(restored).source, 'pinned');

  // Clicking the already-pinned icon toggles it closed cleanly
  const toggledOff = reduceHubDockReveal(restored, {
    type: 'toggle_pin',
    moduleId: 'platforms',
  });
  assert.equal(resolveRevealedDockModule(toggledOff).isVisible, false);
});

test('resolveDockRevealFrameClasses enforces impasto-soft-frame-medium texture and fade-in class', () => {
  const spec = resolveDockRevealFrameClasses();
  assert.match(spec.frameClass, /impasto-soft-frame-medium/);
  assert.match(spec.fadeInClass, /animate-impasto-reveal-fade-in/);
  assert.equal(isWorkspaceTabModule('platforms'), true);
  assert.equal(isWorkspaceTabModule('desks'), true);
  assert.equal(isWorkspaceTabModule('director'), false);
});
