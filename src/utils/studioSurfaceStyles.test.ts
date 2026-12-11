import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STUDIO_SHADOW_TOKENS,
  resolveDockSlideTransition,
  resolveStudioCardStyle,
  resolveStudioDockButtonStyle,
  resolveStudioDockImpastoLayers,
  resolveStudioModalStyle,
  resolveStudioModuleCardProps,
  resolveStudioTabClasses,
} from './studioSurfaceStyles';

test('resolveStudioCardStyle returns impasto and atelier shadow tokens for primary variants', () => {
  const shell = resolveStudioCardStyle({ variant: 'shell', padding: 'md' });
  assert.equal(shell.impastoEnabled, true);
  assert.equal(shell.impastoThickness, 'medium');
  assert.equal(shell.trackLightDefault, true);
  assert.ok(shell.containerClass.includes(STUDIO_SHADOW_TOKENS.shell));
  assert.ok(shell.containerClass.includes('p-5 sm:p-6'));

  const moduleDefaults = resolveStudioModuleCardProps();
  const moduleCard = resolveStudioCardStyle(moduleDefaults);
  assert.equal(moduleDefaults.variant, 'module');
  assert.equal(moduleDefaults.padding, 'organic');
  assert.equal(moduleDefaults.headerSeam, false);
  assert.equal(moduleCard.impastoEnabled, true);
  assert.equal(moduleCard.impastoThickness, 'medium');
  assert.equal(moduleCard.impastoVariant, 'organic');
  assert.equal(moduleCard.topBloomDefault, true);
  assert.equal(moduleCard.trackLightDefault, true);
  assert.ok(moduleCard.containerClass.includes('rounded-[26px]'));
  assert.ok(moduleCard.containerClass.includes('p-4'));
  assert.ok(moduleCard.containerClass.includes(STUDIO_SHADOW_TOKENS.elevated));

  const elevated = resolveStudioCardStyle({ variant: 'elevated' });
  assert.equal(elevated.impastoEnabled, true);
  assert.equal(elevated.impastoThickness, 'thin');
  assert.equal(elevated.topBloomDefault, true);
  assert.ok(elevated.containerClass.includes(STUDIO_SHADOW_TOKENS.elevated));

  const interactive = resolveStudioCardStyle({ variant: 'interactive' });
  assert.equal(interactive.impastoVariant, 'hover');
  assert.ok(interactive.containerClass.includes('impasto-card-item'));
  assert.ok(interactive.containerClass.includes('btn-tactile-card'));

  const dock = resolveStudioCardStyle({ variant: 'dock' });
  assert.equal(dock.impastoEnabled, true);
  assert.equal(dock.impastoThickness, 'medium');
  assert.equal(dock.impastoVariant, 'organic');
  assert.equal(dock.impastoTone, 'canvas');
  assert.equal(dock.topBloomDefault, true);
  assert.equal(dock.trackLightDefault, true);
  assert.ok(dock.containerClass.includes('studio-panel-texture'));
  assert.ok(dock.containerClass.includes('impasto-css-emboss-dock'));
  assert.ok(dock.containerClass.includes(STUDIO_SHADOW_TOKENS.dock));
});

test('resolveStudioCardStyle enforces single-elevation depth on inset variant', () => {
  const inset = resolveStudioCardStyle({ variant: 'inset', padding: 'sm' });
  assert.equal(inset.impastoEnabled, false);
  assert.equal(inset.trackLightDefault, false);
  assert.equal(inset.topBloomDefault, false);
  assert.ok(inset.containerClass.includes('shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'));
  assert.ok(!inset.containerClass.includes('rgba(0,0,0,0.8'));
});

test('resolveStudioCardStyle respects explicit impasto and overflow overrides', () => {
  const custom = resolveStudioCardStyle({
    variant: 'inset',
    impasto: 'gallery',
    impastoVariant: 'full',
    overflowVisible: true,
    topBloom: true,
  });
  assert.equal(custom.impastoEnabled, true);
  assert.equal(custom.impastoThickness, 'gallery');
  assert.equal(custom.impastoVariant, 'full');
  assert.equal(custom.topBloomDefault, true);
  assert.ok(custom.containerClass.includes('overflow-visible'));

  const disabled = resolveStudioCardStyle({
    variant: 'hero',
    impasto: false,
  });
  assert.equal(disabled.impastoEnabled, false);
});

test('resolveStudioModalStyle resolves modal and directional drawer overlays cleanly', () => {
  const modal = resolveStudioModalStyle({ mode: 'modal', size: 'xl' });
  assert.equal(modal.zIndexClass, 'z-[80]');
  assert.equal(modal.sizeClass, 'max-w-4xl');
  assert.equal(modal.panelShadowClass, STUDIO_SHADOW_TOKENS.modal);
  assert.deepEqual(modal.drawerEdgeOverlays, []);

  const leftDrawer = resolveStudioModalStyle({ mode: 'drawer', side: 'left', size: 'sm' });
  assert.equal(leftDrawer.zIndexClass, 'z-50');
  assert.equal(leftDrawer.sizeClass, 'w-full max-w-[380px]');
  assert.deepEqual(leftDrawer.drawerEdgeOverlays, ['drawer-edge-right']);

  const rightDrawer = resolveStudioModalStyle({ mode: 'drawer', side: 'right', size: 'xl' });
  assert.equal(rightDrawer.sizeClass, 'w-full max-w-[660px]');
  assert.deepEqual(rightDrawer.drawerEdgeOverlays, ['drawer-edge']);

  const responsiveDrawer = resolveStudioModalStyle({
    mode: 'drawer',
    side: 'responsive-director',
    size: 'md',
  });
  assert.deepEqual(responsiveDrawer.drawerEdgeOverlays, ['drawer-edge-right', 'drawer-edge']);
});

test('resolveStudioTabClasses enforces whitespace-nowrap and requested shape', () => {
  const roundedSm = resolveStudioTabClasses({ size: 'sm', shape: 'rounded' });
  assert.ok(roundedSm.includes('whitespace-nowrap'));
  assert.ok(roundedSm.includes('rounded-xl'));

  const pillXs = resolveStudioTabClasses({ size: 'xs', shape: 'pill' });
  assert.ok(pillXs.includes('rounded-full'));
  assert.ok(pillXs.includes('text-[11px]'));
});

test('resolveStudioDockButtonStyle aligns every dock button with interactive card texture, shadow, and impasto rim', () => {
  const idle = resolveStudioDockButtonStyle({ isSelected: false });
  assert.equal(idle.impastoThickness, 'thin');
  assert.equal(idle.impastoVariant, 'hover');
  assert.equal(idle.impastoTone, 'frosted');
  assert.ok(idle.buttonClass.includes('studio-panel-texture'));
  assert.ok(idle.buttonClass.includes('impasto-card-item'));
  assert.ok(idle.buttonClass.includes(STUDIO_SHADOW_TOKENS.interactive));
  assert.ok(idle.buttonClass.includes('btn-tactile-tab'));

  const active = resolveStudioDockButtonStyle({ isSelected: true });
  assert.equal(active.impastoVariant, 'organic');
  assert.ok(active.buttonClass.includes('studio-panel-texture'));
  assert.ok(active.buttonClass.includes('impasto-card-item'));
  assert.ok(active.buttonClass.includes('border-white/[0.24]'));

  const errored = resolveStudioDockButtonStyle({ isSelected: false, isError: true });
  assert.ok(errored.buttonClass.includes('border-[#F26D6D]/30'));
});

test('resolveDockSlideTransition resolves directional impasto slide-in classes for module switches', () => {
  const initial = resolveDockSlideTransition(null, 'platforms');
  assert.equal(initial.direction, 'initial');
  assert.equal(initial.stageAnimationClass, 'animate-impasto-slide-in-up');
  assert.equal(initial.dockSweepClass, '');

  const forward = resolveDockSlideTransition('platforms', 'roas');
  assert.equal(forward.direction, 'forward');
  assert.equal(forward.stageAnimationClass, 'animate-impasto-slide-in-right');
  assert.equal(forward.dockSweepClass, 'animate-impasto-dock-sweep-forward');
  assert.equal(forward.activeTabSlideClass, 'animate-impasto-tab-slide-forward');

  const backward = resolveDockSlideTransition('trends', 'seo');
  assert.equal(backward.direction, 'backward');
  assert.equal(backward.stageAnimationClass, 'animate-impasto-slide-in-left');
  assert.equal(backward.dockSweepClass, 'animate-impasto-dock-sweep-backward');
  assert.equal(backward.activeTabSlideClass, 'animate-impasto-tab-slide-backward');

  const same = resolveDockSlideTransition('seo', 'seo');
  assert.equal(same.direction, 'initial');
});

test('resolveStudioDockImpastoLayers provides impasto-soft-frame-medium and CSS impasto texture layers', () => {
  const layers = resolveStudioDockImpastoLayers();
  assert.ok(layers.frameClass.includes('impasto-soft-frame-medium'));
  assert.ok(layers.frameClass.includes('impasto-css-frame-pigment'));
  assert.ok(layers.surfaceGrainClass.includes('impasto-css-canvas-grain'));
  assert.ok(layers.brushGlazeClass.includes('impasto-css-brush-glaze'));
  assert.ok(layers.sweepGlazeClass.includes('impasto-organic-sweep'));
});
