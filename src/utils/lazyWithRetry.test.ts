import test from 'node:test';
import assert from 'node:assert/strict';
import { isDynamicImportError, retryDynamicImport } from './lazyWithRetry.ts';

test('isDynamicImportError identifies dynamic module fetch and chunk load errors', () => {
  assert.equal(
    isDynamicImportError(
      new TypeError('Failed to fetch dynamically imported module: https://example.com/src/components/ProjectsDrawer.tsx')
    ),
    true
  );
  assert.equal(isDynamicImportError(new Error('ChunkLoadError: Loading chunk 12 failed')), true);
  assert.equal(isDynamicImportError(new Error('504 (Outdated Optimize Dep)')), true);
  assert.equal(isDynamicImportError(new Error('Syntax error in component')), false);
  assert.equal(isDynamicImportError(null), false);
});

test('retryDynamicImport recovers after transient dynamic import failure', async () => {
  let attempts = 0;
  const delays: number[] = [];

  const mod = await retryDynamicImport(
    async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new TypeError('Failed to fetch dynamically imported module: /src/components/ProjectsDrawer.tsx');
      }
      return { ok: true };
    },
    {
      retries: 2,
      baseDelayMs: 50,
      sleep: async (ms) => {
        delays.push(ms);
      },
    }
  );

  assert.deepEqual(mod, { ok: true });
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [50, 100]);
});

test('retryDynamicImport does not retry non-fetch programming errors', async () => {
  let attempts = 0;
  await assert.rejects(
    retryDynamicImport(
      async () => {
        attempts += 1;
        throw new ReferenceError('undefinedVar is not defined');
      },
      { retries: 3, sleep: async () => {} }
    ),
    /undefinedVar is not defined/
  );
  assert.equal(attempts, 1);
});
