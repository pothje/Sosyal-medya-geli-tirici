import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEtsy2026AlgorithmScore,
  deriveSceneVisualEtsyTags,
  mergeVisualTagsIntoEtsySeo,
} from './visualSceneEtsyTags';
import type { EtsySeoAnalysis, ProductPhotoAnchor, StudioScene } from './studioEngine';

const PHOTO: ProductPhotoAnchor = {
  filename: 'botanik-puzzle.jpg',
  url: 'demo://botanical-wooden-puzzle',
  mimeType: 'image/jpeg',
  analysisSummary: 'Koyu mat ceviz masa üzerinde 5 mm lazer kesim huş ahşap baykuş figürlü puzzle.',
  palette: ['#2E1B13', '#C49D6A', '#2E5A47', '#4B6888'],
  lightingMood: '3600K sıcak gün batımı yan pencere ışığı',
  materialNotes: '5 mm lazer kesim doğal huş ağacı, mat yüzey',
  uploadedAt: '2026-12-01T10:00:00.000Z',
};

const SCENES: StudioScene[] = [
  {
    id: 'sc-1',
    title: 'Kanca & Dokunsal Açılış',
    durationSec: 4,
    cameraAngle: 'macro_closeup',
    visualNote: 'Ahşap kutu kapağı açılır, avuç içinde baykuş figürlü parça döner.',
    imagePrompt: '',
    motionPrompt: '',
    audioCue: '',
  },
  {
    id: 'sc-2',
    title: 'Figürlü Parça Detay Turu',
    durationSec: 4,
    cameraAngle: 'detail_pan',
    visualNote: '5 mm lazer kesim huş dokusu ve 5 farklı doğa figürlü parça makro turu.',
    imagePrompt: '',
    motionPrompt: '',
    audioCue: '',
  },
  {
    id: 'sc-3',
    title: 'Tatmin Edici Son Parça Anı',
    durationSec: 5,
    cameraAngle: 'macro_closeup',
    visualNote: 'Son parçanın yerine net tık sesiyle oturması ve elin mat yüzeyde gezmesi.',
    imagePrompt: '',
    motionPrompt: '',
    audioCue: '',
  },
  {
    id: 'sc-4',
    title: 'Hediye Sunumu & Kapanış CTA',
    durationSec: 3,
    cameraAngle: 'wide_establishing',
    visualNote: 'Tamamlanmış puzzle, gravürlü hediye kutusu ve seramik fincan geniş çekim final.',
    imagePrompt: '',
    motionPrompt: '',
    audioCue: '',
  },
];

test('deriveSceneVisualEtsyTags generates valid <=20-char Etsy tags across color, texture, and difficulty per scene', () => {
  const project = {
    title: 'Botanik Ahşap Figürlü Puzzle',
    concept: '5 mm lazer kesim huş ağacı yetişkin hediye puzzle',
    visualAnchor: 'Doğal mat ceviz ve sıcak pencere ışığı',
    productPhoto: PHOTO,
  };

  const results = SCENES.map((scene, idx) =>
    deriveSceneVisualEtsyTags(scene, idx, project)
  );

  for (const res of results) {
    assert.equal(res.dimensions.length, 3);
    assert.deepEqual(
      res.dimensions.map((d) => d.key),
      ['renk', 'doku', 'zorluk']
    );
    assert.equal(res.allTags.length, 6);
    assert.equal(res.previewTags.length, 3);

    const unique = new Set<string>();
    for (const item of res.allTags) {
      assert.ok(item.tag.length > 0 && item.tag.length <= 20, `Tag exceeds 20 chars: ${item.tag}`);
      assert.equal(item.charCount, item.tag.length);
      assert.equal(unique.has(item.tag), false, `Duplicate tag in scene: ${item.tag}`);
      unique.add(item.tag);
    }
  }

  // Distinct scenes adapt difficulty & visual cues specifically to scene content
  assert.equal(results[1].difficultyTier, 'ileri');
  assert.equal(results[3].difficultyTier, 'kolay');
  assert.notDeepEqual(
    results[0].allTags.map((t) => t.tag),
    results[3].allTags.map((t) => t.tag)
  );
});

test('mergeVisualTagsIntoEtsySeo deduplicates and enforces Etsy 13-tag ceiling safely', () => {
  const assistant = deriveSceneVisualEtsyTags(SCENES[0], 0, {
    title: 'Botanik Ahşap Puzzle',
    concept: '',
    visualAnchor: '',
    productPhoto: PHOTO,
  });

  // Case 1: initializing when existingSeo is null
  const fresh = mergeVisualTagsIntoEtsySeo(null, assistant.allTags, 'Botanik Ahşap Puzzle');
  assert.equal(fresh.addedCount, 6);
  assert.equal(fresh.nextSeo.tags.length, 6);
  assert.equal(fresh.atCapacity, false);

  // Case 2: re-adding same tags yields 0 duplicates
  const dup = mergeVisualTagsIntoEtsySeo(fresh.nextSeo, assistant.allTags, 'Botanik Ahşap Puzzle');
  assert.equal(dup.addedCount, 0);
  assert.equal(dup.nextSeo.tags.length, 6);

  // Case 3: respects 13-tag cap
  const almostFull: EtsySeoAnalysis = {
    headlineTip: 'Wooden Puzzle',
    strategySummary: 'Test',
    analyzedAt: '2026-12-01T10:00:00.000Z',
    tags: Array.from({ length: 12 }, (_, i) => ({
      tag: `existing tag ${i + 1}`,
      category: 'Genel',
      searchIntent: 'Test',
    })),
  };
  const capped = mergeVisualTagsIntoEtsySeo(almostFull, assistant.allTags, 'Botanik Ahşap Puzzle');
  assert.equal(capped.addedCount, 1);
  assert.equal(capped.nextSeo.tags.length, 13);
});

test('computeEtsy2026AlgorithmScore scores search volume, competition advantage, and composite success percentage dynamically', () => {
  const emptyScore = computeEtsy2026AlgorithmScore([]);
  assert.equal(emptyScore.successPercent, 0);
  assert.equal(emptyScore.selectedTagCount, 0);

  const assistant = deriveSceneVisualEtsyTags(SCENES[1], 1, {
    title: 'Botanik Ahşap Figürlü Puzzle',
    concept: '5 mm lazer kesim huş ağacı yetişkin hediye puzzle',
    visualAnchor: 'Doğal mat ceviz',
    productPhoto: PHOTO,
  });

  const fullScore = computeEtsy2026AlgorithmScore(assistant.allTags);
  assert.equal(fullScore.selectedTagCount, 6);
  assert.ok(fullScore.successPercent >= 70 && fullScore.successPercent <= 98);
  assert.ok(fullScore.searchVolumeScore >= 60 && fullScore.searchVolumeScore <= 98);
  assert.ok(fullScore.competitionScore >= 55 && fullScore.competitionScore <= 96);

  // Selecting only 1 dimension (2 tags) scores lower than full 3-dimension coverage
  const singleDimScore = computeEtsy2026AlgorithmScore(assistant.allTags.slice(0, 2));
  assert.equal(singleDimScore.selectedTagCount, 2);
  assert.ok(singleDimScore.successPercent < fullScore.successPercent);
});
