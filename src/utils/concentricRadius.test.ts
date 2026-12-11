import assert from 'node:assert/strict';
import test from 'node:test';
import {
  STUDIO_CONCENTRIC_PAIRS,
  STUDIO_CONCENTRIC_RADII,
  computeConcentricInnerRadius,
  computeConcentricOuterRadius,
  computeCornerArcLengthDelta,
  isConcentricPair,
} from './concentricRadius';

test('computeConcentricInnerRadius and OuterRadius enforce shared corner center math', () => {
  assert.equal(computeConcentricInnerRadius(26, 16), 10);
  assert.equal(computeConcentricInnerRadius(26, 12), 14);
  assert.equal(computeConcentricInnerRadius(18, 6), 12);
  assert.equal(computeConcentricInnerRadius(14, 4), 10);
  assert.equal(computeConcentricInnerRadius(12, 16), 0);
  assert.equal(computeConcentricInnerRadius(28, 16, 1), 11);

  assert.equal(computeConcentricOuterRadius(10, 24), 34);
  assert.equal(computeConcentricOuterRadius(12, 6), 18);
});

test('quarter-circle π/2 corner arc delta scales linearly with radial gap', () => {
  const delta = computeCornerArcLengthDelta(26, 10);
  assert.ok(Math.abs(delta - (Math.PI / 2) * 16) < 1e-9);
  assert.equal(computeCornerArcLengthDelta(10, 10), 0);
});

test('every defined studio nested surface pair satisfies exact concentricity', () => {
  for (const pair of STUDIO_CONCENTRIC_PAIRS) {
    assert.equal(
      isConcentricPair(pair, 0),
      true,
      `Expected ${pair.id} (${pair.outerRadiusPx} - ${pair.paddingPx} = ${pair.innerRadiusPx}) to be strictly concentric`
    );
  }
});

test('primary and secondary studio buttons share one unified corner radius', () => {
  assert.equal(STUDIO_CONCENTRIC_RADII.buttonPrimary, STUDIO_CONCENTRIC_RADII.buttonSecondary);
  assert.equal(STUDIO_CONCENTRIC_RADII.buttonPrimary, STUDIO_CONCENTRIC_RADII.input);
  assert.equal(STUDIO_CONCENTRIC_RADII.buttonPrimary, STUDIO_CONCENTRIC_RADII.inset);
});
