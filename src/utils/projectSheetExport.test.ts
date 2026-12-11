import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_SEED_PROJECTS } from './studioEngine';
import {
  buildProjectExportFilename,
  buildProjectExportSheetModel,
} from './projectSheetExport';

test('buildProjectExportFilename transliterates Turkish characters cleanly', () => {
  const fn = buildProjectExportFilename(
    { id: 'PRJ-001', title: 'Botanik Şehir & Çiçekli Öğlen Işığı' },
    'pdf'
  );
  assert.equal(fn, 'PRJ-001-botanik-sehir-cicekli-oglen-isigi-senaryo.pdf');

  const pngFn = buildProjectExportFilename(
    { id: 'PRJ-002', title: 'Kedi Kütüphanesi' },
    'png'
  );
  assert.equal(pngFn, 'PRJ-002-kedi-kutuphanesi-senaryo.png');
});

test('buildProjectExportSheetModel maps cumulative timecodes, prompts, and Etsy tags', () => {
  const base = INITIAL_SEED_PROJECTS[0];
  const model = buildProjectExportSheetModel(
    {
      ...base,
      etsySeo: {
        headlineTip: 'Test tip',
        strategySummary: 'Test summary',
        analyzedAt: '2026-11-30T10:00:00.000Z',
        tags: [{ tag: 'wooden puzzle', category: 'Ürün', searchIntent: 'Yüksek' }],
      },
    },
    new Date('2026-11-30T12:00:00.000Z')
  );

  assert.equal(model.projectId, 'PRJ-001');
  assert.equal(model.totalDurationSec, 30);
  assert.equal(model.sceneCount, 4);
  assert.equal(model.scenes[0].timecodeLabel, '0:00–0:06');
  assert.equal(model.scenes[3].timecodeLabel, '0:23–0:30');
  assert.ok(model.scenes[0].imagePrompt.length > 10);
  assert.ok(model.scenes[0].motionPrompt.length > 10);
  assert.deepEqual(model.etsyTags, ['wooden puzzle']);
});
