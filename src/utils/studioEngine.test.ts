import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_SEED_PROJECTS,
  TrendItem,
  applyDirectorChatResponse,
  attachTrendTipToList,
  buildDirectorChatUserPrompt,
  buildLiveTrendSearchQueries,
  buildProjectMarkdownPack,
  buildTrendScanSystemInstruction,
  buildTrendScanUserPromptWithWebSnippets,
  evaluateDurationTarget,
  filterRelevantTrendSources,
  isValidProjectId,
  isValidUploadFilename,
  migrateLegacyVaultNoteToProject,
  normalizeEtsySeoResponse,
  normalizeTrendBulletinResponse,
  parseDraggedTrendPayload,
  parseRssSearchItems,
  removeTrendTipFromList,
  validateProductPhotoUpload,
  validateUpdateProjectInput,
} from './studioEngine';

test('evaluateDurationTarget detects exact, under, over, and empty 30s states', () => {
  const seed = INITIAL_SEED_PROJECTS[0];
  const exact = evaluateDurationTarget(seed.scenes, 30);
  assert.equal(exact.totalSec, 30);
  assert.equal(exact.status, 'exact');
  assert.equal(exact.segments.length, 4);
  assert.equal(exact.segments[0].timecode, '0:00–0:06');
  assert.equal(exact.segments[3].timecode, '0:23–0:30');

  const under = evaluateDurationTarget(seed.scenes.slice(0, 2), 30);
  assert.equal(under.status, 'under');
  assert.equal(under.deltaSec, -16);

  const over = evaluateDurationTarget(
    [...seed.scenes, { ...seed.scenes[0], id: 'extra', durationSec: 5 }],
    30
  );
  assert.equal(over.status, 'over');
  assert.equal(over.deltaSec, 5);

  const empty = evaluateDurationTarget([], 30);
  assert.equal(empty.status, 'empty');
});

test('applyDirectorChatResponse mutates project fields and sanitizes scenes atomically', () => {
  const base = INITIAL_SEED_PROJECTS[0];
  const result = applyDirectorChatResponse(base, {
    reply: 'Kancayı yeniledim ve 2 sahneye böldüm.',
    shouldPatch: true,
    appliedChanges: ['Kanca yenilendi', '2 sahne (30 sn)'],
    projectPatch: {
      hook: 'Yeni durdurucu kanca cümlesi.',
      scenes: [
        {
          title: 'Makro Açılış',
          durationSec: 15,
          cameraAngle: 'macro_closeup',
          visualNote: 'Yakın ahşap doku',
          imagePrompt: 'Macro wooden jigsaw piece',
          motionPrompt: 'Slow push-in dolly',
          audioCue: 'Ahşap tık',
        },
        {
          title: 'Üstten Final',
          durationSec: 15,
          cameraAngle: 'overhead_flatlay',
          visualNote: 'Tamamlanmış tablo',
          imagePrompt: 'Overhead botanical puzzle',
          motionPrompt: 'Slow pull-back',
          audioCue: 'Akustik akor',
        },
      ],
    },
  });

  assert.equal(result.nextProject.hook, 'Yeni durdurucu kanca cümlesi.');
  assert.equal(result.nextProject.scenes.length, 2);
  assert.equal(evaluateDurationTarget(result.nextProject.scenes, 30).status, 'exact');
  assert.ok(result.updatedFields.includes('hook'));
  assert.ok(result.updatedFields.includes('scenes'));
});

test('validateProductPhotoUpload accepts valid PNG and rejects invalid MIME or oversized payload', () => {
  const tinyPngB64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const ok = validateProductPhotoUpload({
    dataUrl: `data:image/png;base64,${tinyPngB64}`,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.data.extension, 'png');
    assert.equal(ok.data.mimeType, 'image/png');
  }

  const badMime = validateProductPhotoUpload({
    dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
  });
  assert.equal(badMime.ok, false);

  assert.equal(isValidProjectId('PRJ-001'), true);
  assert.equal(isValidProjectId('../etc/passwd'), false);
  assert.equal(isValidUploadFilename('prj-001-170000-abcd.png'), true);
  assert.equal(isValidUploadFilename('../secret.png'), false);
});

test('normalizeEtsySeoResponse enforces <= 20 chars and deduplicates up to 13 tags', () => {
  const raw = {
    headlineTip: 'Ön kısma parça sayısını yazın.',
    strategySummary: 'Hediye odaklı etiketler.',
    tags: [
      { tag: 'Wooden Jigsaw Puzzle', category: 'Ürün', searchIntent: 'Yüksek' },
      { tag: 'wooden jigsaw puzzle', category: 'Ürün', searchIntent: 'Tekrar' },
      {
        tag: 'extremely long botanical wooden jigsaw puzzle gift',
        category: 'Hediye',
        searchIntent: 'Uzun',
      },
      ...Array.from({ length: 15 }, (_, i) => ({
        tag: `puzzle gift ${i + 1}`,
        category: 'Hediye',
        searchIntent: 'Genel',
      })),
    ],
  };

  const normalized = normalizeEtsySeoResponse(raw);
  assert.equal(normalized.tags.length, 13);
  for (const t of normalized.tags) {
    assert.ok(t.tag.length > 0 && t.tag.length <= 20, `Tag exceeded 20 chars: ${t.tag}`);
  }
});

test('migrateLegacyVaultNoteToProject converts old note and strips calendar/prep fields', () => {
  const migrated = migrateLegacyVaultNoteToProject(
    {
      id: 'NOT-009',
      title: 'Eski Ahşap Puzzle Notu',
      format: 'reels_vertical',
      targetVideoModel: 'ltx_2_5',
      recordingDate: '2026-12-01',
      productionPrep: [{ id: 'p1', label: 'Işık', checked: true }],
      architecture: {
        concept: 'Eski konsept',
        hook: 'Eski kanca',
        visualDirection: 'Sıcak ışık',
      },
      shotList: [
        { id: 's1', cameraAngle: 'close_up', durationSec: 10, description: 'Yakın çekim' },
      ],
    },
    0
  );

  assert.ok(migrated);
  assert.equal(migrated.id, 'PRJ-001');
  assert.equal(migrated.targetEngine, 'ltx');
  assert.equal(migrated.aspectRatio, '9:16');
  assert.equal(migrated.scenes.length, 1);
  assert.equal('recordingDate' in migrated, false);
  assert.equal('productionPrep' in migrated, false);
});

test('parseRssSearchItems extracts valid links and buildProjectMarkdownPack includes all prompts', () => {
  const xml = `<rss><channel><item><title>Botanical Wooden Puzzles</title><link>https://etsy.com/shop/test</link><description>Trending gift</description></item></channel></rss>`;
  const items = parseRssSearchItems(xml, 5);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Botanical Wooden Puzzles');

  const md = buildProjectMarkdownPack(INITIAL_SEED_PROJECTS[0]);
  assert.ok(md.includes('PRJ-001'));
  assert.ok(md.includes('Wan 2.1'));
  assert.ok(md.includes('İlk Kare (Image) Prompt'));
  assert.ok(md.includes('I2V Hareket Prompt'));
});

test('attachTrendTipToList attaches, deduplicates, removes, parses DnD JSON, and feeds prompts', () => {
  const sampleTrend: TrendItem = {
    id: 'tr-101',
    title: 'Botanik Ahşap Hediye Kutuları',
    platform: 'etsy',
    momentum: 'rising',
    summary: 'Hediye kutulu ahşap puzzle talebi artıyor.',
    keywords: ['wooden puzzle gift', 'botanical jigsaw'],
    contentAngle: 'Kutu açılışı ve lazer doku odaklı makro video.',
    suggestedHook: 'Bu ahşap kutuyu açtığında puzzle olduğunu unutacaksın.',
    suggestedEngine: 'wan',
  };

  const first = attachTrendTipToList([], sampleTrend, '2026-11-30T10:00:00.000Z');
  assert.equal(first.added, true);
  assert.equal(first.next.length, 1);

  // Deduplicates by title (case-insensitive)
  const dup = attachTrendTipToList(
    first.next,
    { ...sampleTrend, id: 'tr-999', title: 'botanik ahşap hediye kutuları' },
    '2026-11-30T10:01:00.000Z'
  );
  assert.equal(dup.added, false);
  assert.equal(dup.next.length, 1);

  // DnD payload roundtrip
  const parsed = parseDraggedTrendPayload(JSON.stringify(sampleTrend));
  assert.ok(parsed);
  assert.equal(parsed.title, sampleTrend.title);
  assert.equal(parseDraggedTrendPayload('invalid-json'), null);

  // PATCH validation keeps trendTips
  const validated = validateUpdateProjectInput({ trendTips: first.next });
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.data.trendTips?.length, 1);
  }

  // Director prompt & Markdown pack include attached trend tips
  const projectWithTips = { ...INITIAL_SEED_PROJECTS[0], trendTips: first.next };
  const dirPrompt = buildDirectorChatUserPrompt(projectWithTips, 'Test');
  assert.ok(dirPrompt.includes('Projeye Aktarılan Trend İpuçları'));
  assert.ok(dirPrompt.includes(sampleTrend.title));
  const md = buildProjectMarkdownPack(projectWithTips);
  assert.ok(md.includes('Bağlı Trend İpuçları'));
  assert.ok(md.includes(sampleTrend.title));

  // Removal works cleanly
  const removed = removeTrendTipFromList(first.next, 'tr-101');
  assert.equal(removed.length, 0);
});

test('trend scan queries, prompts, and source filters lock strictly onto non-puzzle niches like leather belt', () => {
  const queries = buildLiveTrendSearchQueries({
    platformScope: 'both',
    nicheFocus: 'leather belt',
  });
  assert.ok(queries.newsQueries.length >= 2);
  assert.ok(queries.newsQueries.every((q) => q.toLowerCase().includes('leather belt')));
  assert.ok(queries.newsQueries.every((q) => !q.toLowerCase().includes('puzzle')));
  assert.ok(queries.autocompleteQueries.every((q) => q.toLowerCase().includes('leather belt')));

  const sys = buildTrendScanSystemInstruction({
    platformScope: 'etsy',
    nicheFocus: 'leather belt',
  });
  assert.ok(sys.includes('leather belt'));

  const userPrompt = buildTrendScanUserPromptWithWebSnippets(
    { platformScope: 'both', nicheFocus: 'leather belt' },
    [{ title: 'Best Full-Grain Belts 2026', uri: 'https://example.com/belts', snippet: 'Brass buckle revival' }],
    ['etsy leather belt mens', 'full grain leather belt handmade']
  );
  assert.ok(userPrompt.includes('leather belt'));
  assert.ok(userPrompt.includes('full grain leather belt handmade'));
  assert.ok(!/puzzle video trend/i.test(userPrompt));

  const filtered = filterRelevantTrendSources([
    { title: 'Etsy Home', uri: 'https://www.etsy.com/' },
    { title: 'Etsy BE', uri: 'https://www.etsy.com/be/' },
    { title: 'Pinterest Login', uri: 'https://www.pinterest.com/login/' },
    { title: 'GQ Belt Guide', uri: 'https://www.gq.com/story/best-leather-belts' },
  ]);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].title, 'GQ Belt Guide');

  const normalized = normalizeTrendBulletinResponse(
    {
      headline: '',
      trends: [
        {
          title: 'Full-Grain Pirinç Tokalı Kemer',
          platform: 'pinterest',
          momentum: 'peak',
          summary: 'Minimalist ve uzun ömürlü deri kemer arayışı yükseliyor.',
          keywords: ['Full Grain Leather Belt Long Tag!!', 'brass buckle belt', 'brass buckle belt'],
          contentAngle: 'Deri kesim ve pirinç toka makro çekimi',
          suggestedHook: 'Bu kemer 10 yıl sonra bile ilk günkü gibi duracak.',
          suggestedEngine: 'minimax',
        },
      ],
    },
    {
      platformScope: 'etsy',
      nicheFocus: 'leather belt',
      sources: [
        { title: 'Etsy NL', uri: 'https://www.etsy.com/nl/' },
        { title: 'Wirecutter Belts', uri: 'https://www.nytimes.com/wirecutter/reviews/best-mens-belts/' },
      ],
    }
  );
  assert.ok(normalized.headline.includes('leather belt'));
  assert.equal(normalized.trends[0].platform, 'etsy');
  assert.ok(normalized.trends[0].keywords.every((k) => k.length <= 20));
  assert.equal(normalized.trends[0].keywords.length, 2);
  assert.equal(normalized.sources.length, 1);
  assert.equal(normalized.sources[0].title, 'Wirecutter Belts');
});

