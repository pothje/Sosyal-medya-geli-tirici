import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAlgorithmTagAdjustments,
  buildAlgorithmTitlePatch,
  normalizeEtsyAlgorithmAlertResponse,
  sanitizeEtsy2026Tag,
} from './etsyAlgorithmAlert';

test('sanitizeEtsy2026Tag enforces lowercase <=20 char Etsy tag limits without mid-word ugliness', () => {
  assert.equal(sanitizeEtsy2026Tag('  Botanical Wooden Puzzle!!  '), 'botanical wooden');
  assert.ok(sanitizeEtsy2026Tag('wooden jigsaw gift').length <= 20);
  assert.equal(sanitizeEtsy2026Tag('wooden jigsaw gift'), 'wooden jigsaw gift');
});

test('normalizeEtsyAlgorithmAlertResponse sanitizes signals, title <=140 chars, and <=20-char tags while keeping grounded sources', () => {
  const payload = normalizeEtsyAlgorithmAlertResponse(
    {
      alertLevel: 'critical',
      headline: 'Etsy 2026 Search Shift: First-40-Char Clarity & Gift Mode',
      summary: 'Mobile search now prioritizes concise front-loaded titles and multi-word gift intent tags.',
      signals: [
        {
          factor: 'Front-Loaded Title Clarity',
          impact: 'critical',
          updateSummary: 'Etsy truncates titles past 40 chars on mobile search feeds.',
          actionCue: 'Place wooden puzzle + piece count at the start of the title.',
        },
        {
          factor: 'Semantic Gift Tags',
          impact: 'high',
          updateSummary: 'AI Gift Mode rewards recipient + aesthetic multi-word phrases.',
          actionCue: 'Swap broad single-word tags for cozy gift long-tail phrases.',
        },
      ],
      adjustments: {
        suggestedTitle:
          '500 Piece Botanical Wooden Jigsaw Puzzle, Laser Cut Nature Art Gift for Adults, Mindful Cozy Desk Decor',
        titleReason: 'Front-loads piece count, material, and theme within first 40 characters.',
        tagsToAdd: [
          {
            tag: 'botanical wood gift',
            category: 'Hediye',
            searchIntent: 'Doğa hediyesi araması',
            reason: '2026 Gift Mode yüksek dönüşüm',
          },
          {
            tag: 'wooden puzzle', // already exists in currentTags -> should be skipped
            category: 'Ürün',
            searchIntent: 'Genel',
            reason: 'Mevcut',
          },
          {
            tag: 'super ridiculously long etsy tag over twenty chars',
            category: 'Uzun Kuyruk',
            searchIntent: 'Detaylı arama',
            reason: 'Uzunluk sınırı testi',
          },
        ],
        tagsToReplace: [
          {
            currentTag: 'puzzle',
            replacementTag: 'adult wood jigsaw',
            reason: 'Tek kelimelik yüksek rekabet etiketi yerine uzun kuyruk',
          },
          {
            currentTag: 'nonexistent tag',
            replacementTag: 'laser cut art',
            reason: 'Should be ignored since not in currentTags',
          },
        ],
      },
    },
    {
      projectId: 'PRJ-001',
      fallbackTitle: 'Fallback Title',
      currentTags: ['wooden puzzle', 'puzzle'],
      sourceMode: 'live_search',
      sources: [{ title: 'Etsy Seller Handbook 2026', uri: 'https://www.etsy.com/seller-handbook' }],
    }
  );

  assert.equal(payload.alertLevel, 'critical');
  assert.equal(payload.sourceMode, 'live_search');
  assert.equal(payload.signals.length, 2);
  assert.ok(payload.adjustments.suggestedTitle.length <= 140);
  // Duplicate 'wooden puzzle' filtered out
  assert.equal(payload.adjustments.tagsToAdd.length, 2);
  assert.ok(payload.adjustments.tagsToAdd.every((t) => t.tag.length <= 20));
  // Only existing 'puzzle' replacement kept
  assert.equal(payload.adjustments.tagsToReplace.length, 1);
  assert.equal(payload.adjustments.tagsToReplace[0].replacementTag, 'adult wood jigsaw');
  assert.equal(payload.sources.length, 1);
});

test('applyAlgorithmTagAdjustments replaces weak tags, appends new tags, and enforces 13-tag ceiling', () => {
  const existing = {
    headlineTip: 'Old tip',
    strategySummary: 'Old summary',
    analyzedAt: '2026-11-30T10:00:00.000Z',
    tags: [
      { tag: 'puzzle', category: 'Genel', searchIntent: 'Genel' },
      { tag: 'wooden puzzle', category: 'Ürün', searchIntent: 'Ürün' },
    ],
  };

  const result = applyAlgorithmTagAdjustments(
    existing,
    {
      suggestedTitle: '500 Piece Botanical Wooden Puzzle',
      titleReason: 'Front-loaded clarity',
      tagsToReplace: [
        {
          currentTag: 'puzzle',
          replacementTag: 'adult wood jigsaw',
          reason: 'Long tail',
        },
      ],
      tagsToAdd: [
        {
          tag: 'botanical gift art',
          category: 'Hediye',
          searchIntent: 'Hediye',
          reason: 'Gift Mode',
        },
        {
          tag: 'laser cut jigsaw',
          category: 'Malzeme',
          searchIntent: 'El yapımı',
          reason: 'Material match',
        },
      ],
    },
    '2026-12-02T10:00:00.000Z'
  );

  assert.equal(result.replacedCount, 1);
  assert.equal(result.addedCount, 2);
  assert.equal(result.nextSeo.tags.length, 4);
  assert.equal(result.nextSeo.tags[0].tag, 'adult wood jigsaw');
  assert.ok(result.nextSeo.tags.some((t) => t.tag === 'botanical gift art'));
  assert.ok(result.nextSeo.tags.every((t) => t.tag.length <= 20));

  const titlePatch = buildAlgorithmTitlePatch(
    { title: 'Old Title' },
    '500 Piece Botanical Wooden Puzzle — Cozy Nature Gift'
  );
  assert.equal(titlePatch.changed, true);
  assert.equal(titlePatch.title, '500 Piece Botanical Wooden Puzzle — Cozy Nature Gift');
});
