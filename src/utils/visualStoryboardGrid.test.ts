import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORYBOARD_2X2_PAGE_SIZE,
  buildVisualStoryboardGrid,
  getStoryboardSheetIndexForScene,
} from './visualStoryboardGrid';
import type { ProductPhotoAnchor, StudioScene } from './studioEngine';

const SAMPLE_SCENES: StudioScene[] = [
  {
    id: 'sc-1',
    title: 'Kanca & Dokunsal Açılış',
    durationSec: 4,
    cameraAngle: 'macro_closeup',
    visualNote: 'Ahşap kutu kapağı açılır, avuç içinde baykuş figürlü parça güneşe döner.',
    imagePrompt: '',
    motionPrompt: '',
    audioCue: '',
  },
  {
    id: 'sc-2',
    title: 'Lazer Kesim Detayı',
    durationSec: 5,
    cameraAngle: 'overhead_flatlay',
    visualNote: 'Üstten 90 derece açıyla 5 mm huş ağacı dokusu ve parça birleşimi.',
    imagePrompt: '',
    motionPrompt: '',
    audioCue: '',
  },
  {
    id: 'sc-3',
    title: 'Son Parça Oturuşu',
    durationSec: 4,
    cameraAngle: 'dolly_push',
    visualNote: '',
    imagePrompt: '',
    motionPrompt: '',
    audioCue: '',
  },
  {
    id: 'sc-4',
    title: 'Hediye Sunumu Final',
    durationSec: 4,
    cameraAngle: 'wide_establishing',
    visualNote: 'Tamamlanmış ahşap puzzle ve keten hediye kutusu geniş vitrin finali.',
    imagePrompt: '',
    motionPrompt: '',
    audioCue: '',
  },
  {
    id: 'sc-5',
    title: 'Kapanış Logo & CTA',
    durationSec: 3,
    cameraAngle: 'detail_pan',
    visualNote: 'Ahşap kenar gravür detayı boyunca yumuşak yatay kaydırma.',
    imagePrompt: '',
    motionPrompt: '',
    audioCue: '',
  },
];

const SAMPLE_PHOTO: ProductPhotoAnchor = {
  filename: 'botanik-puzzle.jpg',
  url: 'demo://botanical-wooden-puzzle',
  mimeType: 'image/jpeg',
  analysisSummary: 'Koyu ceviz masa üstünde 5 mm huş ağacı botanik figürlü ahşap puzzle.',
  palette: ['#3B281E', '#C98A4B', '#2E5A47', '#F3F1EC', 'invalid-color'],
  lightingMood: '3600K sıcak yan pencere ışığı ve yumuşak uzun gölgeler',
  materialNotes: 'Mat lazer kesim 5 mm doğal huş ağacı, sıfır parlama',
  uploadedAt: '2026-12-01T10:00:00.000Z',
};

test('buildVisualStoryboardGrid emits Görsel Keyframe placeholders and 2x2 sheet structure when no product photo is uploaded', () => {
  const model = buildVisualStoryboardGrid({
    scenes: SAMPLE_SCENES.slice(0, 3),
    productPhoto: null,
    visualAnchor: '',
    aspectRatio: '9:16',
  });

  assert.equal(model.gridColumns, 2);
  assert.equal(model.gridRows, 2);
  assert.equal(model.pageSize, STORYBOARD_2X2_PAGE_SIZE);
  assert.equal(model.hasPhotoReference, false);
  assert.equal(model.styleSummary, null);
  assert.equal(model.cards.length, 3);
  assert.equal(model.sheets.length, 1);
  assert.equal(model.totalSheets, 1);

  assert.equal(model.cards[0].sceneCode, 'S01');
  assert.equal(model.cards[0].keyframeRefCode, 'KF-01');
  assert.equal(model.cards[0].focalLabel, 'Makro Doku');
  assert.equal(model.cards[0].timecode, '00:00–00:04');
  assert.equal(model.cards[0].keyframeLabel, 'Görsel Keyframe');
  assert.equal(model.cards[0].hasStyleReference, false);
  assert.equal(model.cards[0].styleCue, null);
  assert.deepEqual(model.cards[0].paletteSwatches, []);
  assert.ok(model.cards[0].shotDescription.includes('Ahşap kutu kapağı'));

  // Scene with empty visualNote receives clean camera-framed fallback shot description
  assert.equal(model.cards[2].timecode, '00:09–00:13');
  assert.equal(model.cards[2].keyframeRefCode, 'KF-03');
  assert.ok(model.cards[2].shotDescription.length > 12);
});

test('buildVisualStoryboardGrid auto-populates 2x2 sheets, style references, palette swatches, and optical crops when a product photo exists', () => {
  const model = buildVisualStoryboardGrid({
    scenes: SAMPLE_SCENES,
    productPhoto: SAMPLE_PHOTO,
    visualAnchor: 'Doğal mat ahşap dokusu korunur.',
    aspectRatio: '9:16',
  });

  assert.equal(model.hasPhotoReference, true);
  assert.ok(model.styleSummary);
  assert.equal(model.styleSummary.filename, 'botanik-puzzle.jpg');
  assert.deepEqual(model.styleSummary.palette, ['#3B281E', '#C98A4B', '#2E5A47', '#F3F1EC']);
  assert.ok(model.styleSummary.materialCue.includes('huş ağacı'));
  assert.ok(model.styleSummary.lightingCue.includes('3600K'));

  // 5 scenes split cleanly into two 2x2 sheets (4 + 1)
  assert.equal(model.totalSheets, 2);
  assert.equal(model.sheets[0].length, 4);
  assert.equal(model.sheets[1].length, 1);
  assert.equal(getStoryboardSheetIndexForScene(model.sheets, 'sc-2'), 0);
  assert.equal(getStoryboardSheetIndexForScene(model.sheets, 'sc-5'), 1);

  for (const card of model.cards) {
    assert.equal(card.hasStyleReference, true);
    assert.equal(card.keyframeLabel, 'Görsel Keyframe');
    assert.ok(card.keyframeRefCode.startsWith('KF-'));
    assert.ok(card.styleRoleTag && card.styleRoleTag.length > 4);
    assert.ok(card.styleCue && card.styleCue.length > 8);
    assert.equal(card.paletteSwatches.length, 4);
    assert.ok(card.suggestedDirective.includes(card.sceneCode));
  }

  // Distinct camera angles receive distinct optical framing crops
  assert.notEqual(model.cards[0].cropClass, model.cards[1].cropClass);
});
