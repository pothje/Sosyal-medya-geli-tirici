import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PUZZLE_HOOK_TYPES,
  generatePuzzleHooks,
  inferPuzzleHookTypeFromProject,
  resolveHookProductLabel,
} from './hookGenerator';
import { BANNED_AD_CLICHES_TR } from './studioVoiceProfile';

test('generatePuzzleHooks always outputs 3 distinct Pinterest/TikTok viral hooks for every puzzle type', () => {
  for (const puzzleMeta of PUZZLE_HOOK_TYPES) {
    for (const language of ['en', 'tr'] as const) {
      const result = generatePuzzleHooks({
        puzzleType: puzzleMeta.id,
        language,
        variationIndex: 0,
      });

      assert.equal(result.puzzleType, puzzleMeta.id);
      assert.equal(result.language, language);
      assert.equal(result.hooks.length, 3);
      assert.equal(result.variationCount, 3);

      const channels = new Set(result.hooks.map((h) => h.channel));
      assert.ok(channels.has('TikTok'));
      assert.ok(channels.has('Pinterest'));

      const headlines = new Set(result.hooks.map((h) => h.headline));
      assert.equal(headlines.size, 3);

      for (const hook of result.hooks) {
        assert.ok(hook.headline.length >= 24);
        assert.ok(hook.visualCue.length >= 16);
        assert.ok(hook.angle.length >= 3);
      }
    }
  }
});

test('generatePuzzleHooks supports gradient, landscape, and kid_friendly specifically and cycles variations cleanly', () => {
  const gradientV0 = generatePuzzleHooks({
    puzzleType: 'gradient',
    language: 'en',
    variationIndex: 0,
  });
  const gradientV1 = generatePuzzleHooks({
    puzzleType: 'gradient',
    language: 'en',
    variationIndex: 1,
  });
  const landscape = generatePuzzleHooks({
    puzzleType: 'landscape',
    language: 'en',
    variationIndex: 0,
  });
  const kidFriendly = generatePuzzleHooks({
    puzzleType: 'kid_friendly',
    language: 'en',
    variationIndex: 0,
  });

  assert.notEqual(gradientV0.hooks[0].headline, gradientV1.hooks[0].headline);
  assert.notEqual(gradientV0.hooks[0].headline, landscape.hooks[0].headline);
  assert.notEqual(landscape.hooks[0].headline, kidFriendly.hooks[0].headline);

  // Modulo wraparound for variationIndex
  const wrapped = generatePuzzleHooks({
    puzzleType: 'gradient',
    language: 'en',
    variationIndex: 3,
  });
  assert.equal(wrapped.variationIndex, 0);
  assert.equal(wrapped.hooks[0].headline, gradientV0.hooks[0].headline);
});

test('generatePuzzleHooks injects custom product focus cleanly into all 3 headlines', () => {
  const result = generatePuzzleHooks({
    puzzleType: 'gradient',
    customFocus: 'Sunset Pastel 500pc Puzzle',
    language: 'en',
  });

  assert.equal(result.resolvedProduct, 'Sunset Pastel 500pc Puzzle');
  for (const hook of result.hooks) {
    assert.ok(
      hook.headline.includes('Sunset Pastel 500pc Puzzle'),
      `Expected custom product in headline: ${hook.headline}`
    );
  }
});

test('generated hooks avoid banned corporate ad clichés and adjacent duplicate words across all variations', () => {
  const adjacentDuplicateWordRe = /\b([\p{L}]{2,})\s+\1\b/giu;
  const allowedTurkishReduplications = new Set([
    'parça parça',
    'tek tek',
    'yavaş yavaş',
    'adım adım',
  ]);

  for (const puzzleMeta of PUZZLE_HOOK_TYPES) {
    for (const language of ['en', 'tr'] as const) {
      for (let v = 0; v < 3; v += 1) {
        const result = generatePuzzleHooks({
          puzzleType: puzzleMeta.id,
          language,
          variationIndex: v,
        });
        for (const hook of result.hooks) {
          const matches = Array.from(hook.headline.matchAll(adjacentDuplicateWordRe)).map(
            (m) => m[0].toLowerCase()
          );
          const unexpectedDuplicates = matches.filter(
            (pair) => !allowedTurkishReduplications.has(pair)
          );
          assert.equal(
            unexpectedDuplicates.length,
            0,
            `Found duplicate adjacent word (${unexpectedDuplicates.join(', ')}) in "${hook.headline}"`
          );

          if (language === 'tr') {
            const lower = hook.headline.toLowerCase();
            for (const cliche of BANNED_AD_CLICHES_TR) {
              assert.ok(
                !lower.includes(cliche),
                `Found banned cliché "${cliche}" in "${hook.headline}"`
              );
            }
          }
        }
      }
    }
  }
});

test('inferPuzzleHookTypeFromProject and resolveHookProductLabel handle long Etsy titles cleanly', () => {
  assert.equal(
    inferPuzzleHookTypeFromProject(
      'Hand Painted Wooden Puzzle 500 Piece | Botanical Art Jigsaw'
    ),
    'botanical_wooden'
  );
  assert.equal(
    inferPuzzleHookTypeFromProject('Pastel Rainbow Gradient Jigsaw 1000pc'),
    'gradient'
  );
  assert.equal(
    inferPuzzleHookTypeFromProject('Montessori Toddler Animal Wooden Puzzle'),
    'kid_friendly'
  );
  assert.equal(
    inferPuzzleHookTypeFromProject('Mountain Sunset Landscape Puzzle'),
    'landscape'
  );

  // Strips pipe-separated SEO tail when title matches puzzle type
  const resolved = resolveHookProductLabel({
    puzzleType: 'botanical_wooden',
    language: 'en',
    productTitle: 'Hand Painted Wooden Puzzle 500 Piece | Botanical Art Jigsaw | Gift',
  });
  assert.equal(resolved, 'hand painted wooden puzzle 500 piece');

  // Falls back cleanly to type-specific default when user switches to a different puzzle type
  const switched = resolveHookProductLabel({
    puzzleType: 'kid_friendly',
    language: 'en',
    productTitle: 'Hand Painted Wooden Puzzle 500 Piece | Botanical Art Jigsaw',
  });
  assert.equal(switched, 'wooden kids puzzle');
});

test('AI hook prompt builders and response normalizer produce 3 clean deduplicated hooks', async () => {
  const {
    buildAiHookSystemInstruction,
    buildAiHookUserPrompt,
    normalizeAiHooksResponse,
  } = await import('./hookGenerator');

  const sysTr = buildAiHookSystemInstruction({ language: 'tr' });
  assert.ok(sysTr.includes('Pinterest'));
  assert.ok(sysTr.includes('Türkçe'));

  const userPrompt = buildAiHookUserPrompt({
    puzzleType: 'gradient',
    language: 'en',
    productTitle: 'Sunset Ombre 500pc Puzzle',
    customFocus: 'Pastel Sunset 500pc Puzzle',
  });
  assert.ok(userPrompt.includes('Pastel Sunset 500pc Puzzle'));

  const normalized = normalizeAiHooksResponse(
    {
      hooks: [
        {
          channel: 'TikTok',
          angle: 'ASMR Reset',
          headline: '“Wait for the last pastel corner piece to snap flush into place.”',
          visualCue: 'Macro top-down close-up in warm daylight.',
        },
        {
          channel: 'TikTok',
          angle: 'Duplicate',
          headline: 'Wait for the last pastel corner piece to snap flush into place.',
          visualCue: 'Should be skipped as duplicate.',
        },
        {
          channel: 'Pinterest',
          angle: 'Gift Idea',
          headline: 'Screen-free pastel sunset puzzle that doubles as oak-framed wall art',
          visualCue: 'Split frame from scattered pieces to framed wall.',
        },
        {
          channel: 'TikTok & Pinterest',
          angle: 'Color Test',
          headline: 'Think you spot subtle tones fast? Try sorting these 500 gradient pieces.',
          visualCue: 'Quick color tray reveal.',
        },
      ],
    },
    { puzzleType: 'gradient', language: 'en' }
  );

  assert.equal(normalized.length, 3);
  assert.equal(normalized[0].headline.startsWith('“'), false);
  assert.equal(normalized[1].channel, 'Pinterest');
  assert.equal(normalized[2].index, 3);
});
