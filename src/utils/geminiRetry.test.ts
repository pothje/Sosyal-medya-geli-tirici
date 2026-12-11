import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areAllModelsCoolingDown,
  buildResilientAttemptPlan,
  computeBackoffDelayMs,
  computeJitteredBackoffDelayMs,
  createModelHealthTracker,
  extractApiErrorStatus,
  formatRetryTelemetry,
  formatShortErrorSummary,
  isTransientGeminiError,
  shouldAutoRefreshCachedAlert,
} from './geminiRetry.ts';

test('isTransientGeminiError detects 503 high demand, 429 quota, and nested ApiError payloads', () => {
  const highDemandErr = Object.assign(
    new Error(
      '{"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary."}}'
    ),
    { status: 503, name: 'ApiError' }
  );
  assert.equal(extractApiErrorStatus(highDemandErr), 503);
  assert.equal(isTransientGeminiError(highDemandErr), true);

  const nestedErr = { error: { code: 429, status: 'RESOURCE_EXHAUSTED' } };
  assert.equal(extractApiErrorStatus(nestedErr), 429);
  assert.equal(isTransientGeminiError(nestedErr), true);

  const authErr = Object.assign(new Error('PERMISSION_DENIED: invalid key'), {
    status: 403,
  });
  assert.equal(isTransientGeminiError(authErr), false);
});

test('computeBackoffDelayMs scales exponentially and respects maxDelayMs ceiling', () => {
  assert.equal(computeBackoffDelayMs(0, { baseDelayMs: 800, maxDelayMs: 5000 }), 800);
  assert.equal(computeBackoffDelayMs(1, { baseDelayMs: 800, maxDelayMs: 5000 }), 1600);
  assert.equal(computeBackoffDelayMs(2, { baseDelayMs: 800, maxDelayMs: 5000 }), 3200);
  assert.equal(computeBackoffDelayMs(3, { baseDelayMs: 800, maxDelayMs: 5000 }), 5000);
});

test('computeJitteredBackoffDelayMs stays within 0.8x-1.2x band and never exceeds maxDelayMs', () => {
  assert.equal(
    computeJitteredBackoffDelayMs(0, { baseDelayMs: 1000, maxDelayMs: 5000 }, () => 0),
    800
  );
  assert.equal(
    computeJitteredBackoffDelayMs(0, { baseDelayMs: 1000, maxDelayMs: 5000 }, () => 1),
    1200
  );
  assert.equal(
    computeJitteredBackoffDelayMs(3, { baseDelayMs: 1000, maxDelayMs: 5000 }, () => 1),
    5000
  );
});

test('createModelHealthTracker prioritizes healthier model during cooldown and recovers after expiry or success', () => {
  const tracker = createModelHealthTracker(30_000);
  const t0 = 1_000_000;

  assert.deepEqual(tracker.orderModels('gemini-4-hydrogen', 'gemini-3.1-flash-lite', t0), [
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
  ]);

  tracker.markTransientFailure('gemini-4-hydrogen', t0);
  assert.deepEqual(
    tracker.orderModels('gemini-4-hydrogen', 'gemini-3.1-flash-lite', t0 + 5_000),
    ['gemini-3.1-flash-lite', 'gemini-4-hydrogen']
  );

  // Alternating 4-step plan starts with healthier model
  assert.deepEqual(
    buildResilientAttemptPlan('gemini-4-hydrogen', 'gemini-3.1-flash-lite', 4, t0 + 5_000, tracker),
    [
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
    ]
  );

  // After cooldown expires, primary returns to first slot
  assert.deepEqual(
    tracker.orderModels('gemini-4-hydrogen', 'gemini-3.1-flash-lite', t0 + 35_000),
    ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
  );

  // Marking success clears cooldown immediately
  tracker.markTransientFailure('gemini-4-hydrogen', t0 + 40_000);
  tracker.markSuccess('gemini-4-hydrogen');
  assert.equal(tracker.isCoolingDown('gemini-4-hydrogen', t0 + 41_000), false);
});

test('shouldAutoRefreshCachedAlert honors TTL window and handles missing/invalid dates', () => {
  const ttlMs = 6 * 60 * 60 * 1000;
  const now = Date.parse('2026-12-02T15:21:36.000Z');

  // 93 minutes old -> still fresh within 6-hour TTL
  assert.equal(
    shouldAutoRefreshCachedAlert('2026-12-02T13:48:56.766Z', now, ttlMs),
    false
  );

  // 7 hours old -> stale, should auto-refresh
  assert.equal(
    shouldAutoRefreshCachedAlert('2026-12-02T08:00:00.000Z', now, ttlMs),
    true
  );

  assert.equal(shouldAutoRefreshCachedAlert(null, now, ttlMs), true);
  assert.equal(shouldAutoRefreshCachedAlert('invalid-date', now, ttlMs), true);
});

test('formatShortErrorSummary compacts long ApiError messages cleanly', () => {
  const err = Object.assign(new Error('  Line 1\n\n  Line 2  '), { status: 503 });
  assert.equal(formatShortErrorSummary(err), 'HTTP 503: Line 1 Line 2');
});

test('areAllModelsCoolingDown detects simultaneous model demand spikes', () => {
  const tracker = createModelHealthTracker(30_000);
  const t0 = 2_000_000;
  const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];

  assert.equal(areAllModelsCoolingDown(models, tracker, t0), false);
  tracker.markTransientFailure('gemini-4-hydrogen', t0);
  assert.equal(areAllModelsCoolingDown(models, tracker, t0 + 1_000), false);
  tracker.markTransientFailure('gemini-3.1-flash-lite', t0 + 1_000);
  assert.equal(areAllModelsCoolingDown(models, tracker, t0 + 2_000), true);
  assert.equal(areAllModelsCoolingDown(models, tracker, t0 + 35_000), false);
});

test('formatRetryTelemetry strips raw JSON error payloads into clean diagnostic labels', () => {
  const highDemandErr = Object.assign(
    new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand."}}'),
    { status: 503, name: 'ApiError' }
  );
  const label = formatRetryTelemetry(highDemandErr);
  assert.equal(label, 'upstream_busy(503)');
  assert.equal(label.includes('"error"'), false);

  assert.equal(formatRetryTelemetry({ error: { code: 429 } }), 'quota_busy(429)');
  assert.equal(formatRetryTelemetry(new SyntaxError('bad json')), 'malformed_json');
});

