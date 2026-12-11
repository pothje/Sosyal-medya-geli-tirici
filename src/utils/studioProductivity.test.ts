import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_SEED_PROJECTS } from './studioEngine';
import { calculateEtsyProfitRoas, DEFAULT_ETSY_PROFIT_ROAS_INPUTS } from './etsyProfitRoas';
import {
  PROJECT_STARTER_TEMPLATES,
  buildCommandPaletteItems,
  buildEtsyQuickCopyPack,
  computeLaunchReadiness,
  filterCommandPaletteItems,
  parseImportedProjectJson,
} from './studioProductivity';

test('computeLaunchReadiness reports factual completion and prioritizes missing Etsy SEO step', () => {
  const seed = INITIAL_SEED_PROJECTS[0];
  const roas = calculateEtsyProfitRoas(DEFAULT_ETSY_PROFIT_ROAS_INPUTS);
  const summary = computeLaunchReadiness(seed, roas);

  assert.equal(summary.totalCount, 7);
  assert.equal(summary.steps.find((s) => s.id === 'photo')?.done, true);
  assert.equal(summary.steps.find((s) => s.id === 'seo')?.done, false);
  assert.equal(summary.nextStep?.id, 'seo');
  assert.equal(summary.isLaunchReady, false);

  const completed = computeLaunchReadiness(
    { ...seed, etsySeo: PROJECT_STARTER_TEMPLATES[0].starterSeo },
    roas
  );
  assert.equal(completed.completedCount, 7);
  assert.equal(completed.isLaunchReady, true);
  assert.equal(completed.nextStep, null);
});

test('buildEtsyQuickCopyPack formats ready-to-paste Etsy listing, CSV tags, and video prompts', () => {
  const tpl = PROJECT_STARTER_TEMPLATES[0];
  const proj = { ...INITIAL_SEED_PROJECTS[0], title: tpl.title, etsySeo: tpl.starterSeo };

  const tagsCsv = buildEtsyQuickCopyPack(proj, 'tags_csv');
  assert.equal(tagsCsv.split(',').length, 13);

  const listing = buildEtsyQuickCopyPack(proj, 'etsy_listing');
  assert.match(listing, /ETSY BAŞLIK/);
  assert.match(listing, /13\/13/);
  assert.match(listing, /VİDEO KANCASI/);

  const prompts = buildEtsyQuickCopyPack(proj, 'video_prompts');
  assert.match(prompts, /SAHNE 1:/);
  assert.match(prompts, /NEGATİF PROMPT:/);
});

test('PROJECT_STARTER_TEMPLATES ship valid <=140-char titles and 13 <=20-char tags each', () => {
  assert.equal(PROJECT_STARTER_TEMPLATES.length, 4);
  for (const tpl of PROJECT_STARTER_TEMPLATES) {
    assert.ok(tpl.title.length >= 20 && tpl.title.length <= 140, `${tpl.id} title out of range`);
    assert.equal(tpl.starterSeo.tags.length, 13, `${tpl.id} must have 13 tags`);
    for (const t of tpl.starterSeo.tags) {
      assert.ok(t.tag.length > 0 && t.tag.length <= 20, `${tpl.id} tag too long: ${t.tag}`);
    }
    assert.ok(tpl.starterScenes.length >= 2);
  }
});

test('parseImportedProjectJson validates good backups and rejects malformed JSON', () => {
  const bad = parseImportedProjectJson('{not-json');
  assert.equal(bad.ok, false);

  const missingTitle = parseImportedProjectJson(JSON.stringify({ concept: 'Only concept' }));
  assert.equal(missingTitle.ok, false);

  const valid = parseImportedProjectJson(
    JSON.stringify({
      project: {
        title: 'Custom Sunset Puzzle 500 Piece',
        concept: 'Warm evening puzzle showcase',
        hook: 'Watch the final piece click into place',
        targetEngine: 'minimax',
        aspectRatio: '9:16',
        etsySeo: PROJECT_STARTER_TEMPLATES[1].starterSeo,
      },
    })
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.payload.title, 'Custom Sunset Puzzle 500 Piece');
    assert.equal(valid.payload.targetEngine, 'minimax');
    assert.equal(valid.payload.etsySeo?.tags.length, 13);
  }
});

test('buildCommandPaletteItems and filterCommandPaletteItems index and match Turkish queries', () => {
  const items = buildCommandPaletteItems({
    projects: INITIAL_SEED_PROJECTS,
    activeProject: INITIAL_SEED_PROJECTS[0],
  });
  assert.ok(items.length >= 25);

  const roasHits = filterCommandPaletteItems(items, 'roas');
  assert.ok(roasHits.some((i) => i.id === 'module:roas'));

  const copyHits = filterCommandPaletteItems(items, 'etsy etiket kopyala');
  assert.ok(copyHits.some((i) => i.id === 'copy:etsy_listing'));

  const instaHits = filterCommandPaletteItems(items, 'instagram');
  assert.ok(instaHits.some((i) => i.id === 'platform:instagram'));
});
