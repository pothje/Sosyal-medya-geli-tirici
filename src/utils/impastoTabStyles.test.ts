import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IMPASTO_SIDE_PANEL_CLASS,
  getImpastoSidePanelAttrs,
  getImpastoTabPreset,
  getImpastoTabSurfaceClass,
} from './impastoTabStyles';

test('getImpastoTabPreset cycles cleanly across masks, crops, and hex pigments', () => {
  const p0 = getImpastoTabPreset(0);
  const p1 = getImpastoTabPreset(1);
  const p4 = getImpastoTabPreset(4);
  const pNeg = getImpastoTabPreset(-3);

  assert.equal(p0.maskClass, 'impasto-tab-bg-mask-0');
  assert.equal(p1.maskClass, 'impasto-tab-bg-mask-1');
  assert.equal(p4.maskClass, 'impasto-tab-bg-mask-0');
  assert.notEqual(p0.cropClass, p4.cropClass);
  assert.match(p0.pigmentHex, /^#[0-9A-F]{6}$/i);
  assert.match(pNeg.maskClass, /^impasto-tab-bg-mask-[0-3]$/);
});

test('getImpastoTabSurfaceClass always includes impasto-tab-item and distinguishes active/idle/error states', () => {
  const selectedPill = getImpastoTabSurfaceClass({ isSelected: true });
  const idlePill = getImpastoTabSurfaceClass({ isSelected: false });
  const errorCard = getImpastoTabSurfaceClass({ isSelected: false, isError: true, variant: 'card' });
  const navActive = getImpastoTabSurfaceClass({ isSelected: true, variant: 'nav' });

  assert.ok(selectedPill.includes('impasto-tab-item'));
  assert.ok(selectedPill.includes('impasto-tab-emboss-active'));
  assert.ok(idlePill.includes('impasto-tab-emboss-idle'));
  assert.ok(errorCard.includes('#F26D6D'));
  assert.ok(navActive.includes('impasto-tab-emboss-active'));
  // Ensure active dark-mode tabs never use opaque white fill that breaks screen-blend impasto
  assert.equal(selectedPill.includes('bg-[#F3F1EC]'), false);
  assert.equal(navActive.includes('bg-[#F3F1EC]'), false);
});

test('getImpastoSidePanelAttrs emits impasto-side-panel class and explicit open state', () => {
  const openAttrs = getImpastoSidePanelAttrs(true);
  const closedAttrs = getImpastoSidePanelAttrs(false);

  assert.equal(openAttrs.className, IMPASTO_SIDE_PANEL_CLASS);
  assert.equal(openAttrs['data-open'], 'true');
  assert.equal(closedAttrs.className, IMPASTO_SIDE_PANEL_CLASS);
  assert.equal(closedAttrs['data-open'], 'false');
});
