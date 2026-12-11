import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUTTON_TACTILE_PHYSICS,
  BUTTON_TACTILE_TIMINGS,
  STUDIO_BUTTON_FEEDBACK,
  resolveButtonFeedbackClass,
  type ButtonFeedbackTier,
} from './buttonFeedback';

test('every button feedback tier resolves to its base and tier tactile class', () => {
  const tiers: ButtonFeedbackTier[] = [
    'primary',
    'secondary',
    'ghost',
    'tab',
    'card',
  ];

  for (const tier of tiers) {
    const resolved = resolveButtonFeedbackClass(tier);
    assert.ok(resolved.includes('btn-tactile'));
    assert.ok(resolved.includes(`btn-tactile-${tier}`));
    assert.equal(resolved, STUDIO_BUTTON_FEEDBACK[tier]);
  }
});

test('active option appends selected tactile state marker and optional extra classes', () => {
  const activeTab = resolveButtonFeedbackClass('tab', {
    active: true,
    className: 'px-4 h-10',
  });
  assert.ok(activeTab.includes('btn-tactile-tab'));
  assert.ok(activeTab.includes('btn-tactile-selected'));
  assert.ok(activeTab.includes('px-4 h-10'));

  const idlePrimary = resolveButtonFeedbackClass('primary', { active: false });
  assert.ok(!idlePrimary.includes('btn-tactile-selected'));
});

test('asymmetric tactile timings guarantee instant press-in and crisp release across all tiers', () => {
  assert.ok(BUTTON_TACTILE_TIMINGS.pressDurationMs <= 35);
  assert.ok(
    BUTTON_TACTILE_TIMINGS.pressDurationMs <
      BUTTON_TACTILE_TIMINGS.hoverDurationMs
  );
  assert.ok(
    BUTTON_TACTILE_TIMINGS.hoverDurationMs <=
      BUTTON_TACTILE_TIMINGS.releaseDurationMs
  );

  for (const [tier, spec] of Object.entries(BUTTON_TACTILE_PHYSICS)) {
    assert.ok(
      spec.pressDurationMs <= 40,
      `${tier}: pressDurationMs should be <= 40ms for zero-lag click feel`
    );
    assert.ok(
      spec.pressDurationMs < spec.hoverDurationMs,
      `${tier}: press-in must be faster than hover lift`
    );
    assert.ok(
      spec.hoverDurationMs < spec.releaseDurationMs,
      `${tier}: release spring-back should slightly exceed hover duration`
    );
    assert.ok(
      spec.hoverScale > 1 && spec.activeScale < 1,
      `${tier}: hover must scale up and active must compress down`
    );
    assert.ok(
      spec.hoverTranslateYPx < 0 && spec.activeTranslateYPx > 0,
      `${tier}: hover must lift upward and active must depress downward`
    );
  }
});
