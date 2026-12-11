import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLATFORM_CATALOG,
  SEED_INSTAGRAM_BOTANICAL_BIBLE,
  buildPlatformBibleMarkdown,
  buildPlatformBlueprintUserPrompt,
  computeBlueprintStats,
  isValidPlatformId,
  normalizePlatformBlueprintResponse,
  sanitizePlatformBlueprintsMap,
} from './productionBible';
import { INITIAL_SEED_PROJECTS } from './studioEngine';

test('PLATFORM_CATALOG defines 6 distinct platforms and validates platform IDs', () => {
  assert.equal(PLATFORM_CATALOG.length, 6);
  assert.equal(isValidPlatformId('instagram'), true);
  assert.equal(isValidPlatformId('youtube'), true);
  assert.equal(isValidPlatformId('meta_ads'), true);
  assert.equal(isValidPlatformId('unknown_platform'), false);
});

test('computeBlueprintStats summarizes scenes, duration, photos, stories, and ad variants', () => {
  const stats = computeBlueprintStats(SEED_INSTAGRAM_BOTANICAL_BIBLE);
  assert.equal(stats.sceneCount, 5);
  assert.equal(stats.totalDurationSec, 30);
  assert.equal(stats.photoCount, 4);
  assert.equal(stats.storyCount, 5);
  assert.equal(stats.adVariantCount, 3);

  const empty = computeBlueprintStats(null);
  assert.equal(empty.sceneCount, 0);
  assert.equal(empty.totalDurationSec, 0);
});

test('normalizePlatformBlueprintResponse safely fills defaults and computes cumulative timecodes', () => {
  const normalized = normalizePlatformBlueprintResponse(
    {
      campaignTitle: 'Test TikTok Kampanyası',
      scenes: [
        { title: 'Kanca', durationSec: 4, dialogueOrVo: 'Dur ve dinle.' },
        { title: 'Detay', durationSec: 6, lensSpec: '100mm Macro f/2.8' },
      ],
      photoPlan: [{ title: 'Kapak', aspectRatio: '9:16' }],
      deliverables: {
        adVariants: [{ label: 'Hook A', hook: '3 saniyede farkı gör' }],
        storySequence: [{ goal: 'Anket', overlayText: 'Hangisi?' }],
      },
    },
    'tiktok',
    'Örnek Puzzle'
  );

  assert.equal(normalized.platformId, 'tiktok');
  assert.equal(normalized.campaignTitle, 'Test TikTok Kampanyası');
  assert.equal(normalized.scenes.length, 2);
  assert.equal(normalized.scenes[0].timecode, '0:00–0:04');
  assert.equal(normalized.scenes[1].timecode, '0:04–0:10');
  assert.equal(normalized.scenes[1].lensSpec, '100mm Macro f/2.8');
  assert.equal(normalized.photoPlan.length, 1);
  assert.equal(normalized.deliverables.adVariants.length, 1);
});

test('sanitizePlatformBlueprintsMap drops invalid platform keys and preserves valid ones', () => {
  const map = sanitizePlatformBlueprintsMap(
    {
      instagram: SEED_INSTAGRAM_BOTANICAL_BIBLE,
      invalidKey: { campaignTitle: 'Should drop' },
    },
    'Botanik'
  );
  assert.ok(map.instagram);
  assert.equal(Object.keys(map).length, 1);
});

test('buildPlatformBlueprintUserPrompt and buildPlatformBibleMarkdown include full structured sections', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  const prompt = buildPlatformBlueprintUserPrompt(project, 'youtube', 'Atölye ağırlıklı olsun');
  assert.match(prompt, /YouTube/);
  assert.match(prompt, /Atölye ağırlıklı olsun/);
  assert.match(prompt, /Botanik 500 Parça/);

  const md = buildPlatformBibleMarkdown(SEED_INSTAGRAM_BOTANICAL_BIBLE);
  assert.match(md, /## 2\. Oyuncu, Cast, Kostüm & Set Tasarımı/);
  assert.match(md, /## 3\. Sahne Sahne Çekim Planı, Kamera & Replikler/);
  assert.match(md, /## 5\. Ses Tasarımı & Miksaj/);
  assert.match(md, /## 6\. Kurgu & Post-Prodüksiyon/);
});
