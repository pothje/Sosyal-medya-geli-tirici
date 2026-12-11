import test from 'node:test';
import assert from 'node:assert/strict';
import { STUDIO_WORKSPACE_DESKS } from './studioSubAgentDesks';
import { INITIAL_SEED_PROJECTS } from './studioEngine';
import { computeSubAgentStatusRows } from './subAgentStatusBoard';
import {
  buildUzmanInsightGridCards,
  getAllSubAgentCompetencyCards,
  getSubAgentCompetencyCard,
  resolveUzmanGridLayoutSpec,
} from './subAgentCompetencyCards';

test('getAllSubAgentCompetencyCards covers every specialist subagent desk with mission and output format', () => {
  const cards = getAllSubAgentCompetencyCards();
  assert.equal(cards.length, STUDIO_WORKSPACE_DESKS.length);

  for (const card of cards) {
    assert.equal(card.cardTitle, 'Yetkinlik Kartı');
    assert.ok(card.disciplineLabel.trim().length > 4);
    assert.ok(card.missionSummary.trim().length > 24);
    assert.ok(card.outputFormatTitle.trim().length > 6);
    assert.ok(card.outputFields.length >= 3);
    assert.ok(card.deliveryScope.trim().length > 6);
    assert.match(card.brushMaskClass, /^impasto-competency-brush-[0-3]$/);
    assert.match(card.pigmentHex, /^#[0-9a-fA-F]{6}$/);
  }
});

test('core subagents (Senarist, Görsel Tasarımcı, Kurgucu, Yönetmen) expose distinct domain-specific competency definitions', () => {
  const senarist = getSubAgentCompetencyCard('senarist');
  const designer = getSubAgentCompetencyCard('sanat_set');
  const editor = getSubAgentCompetencyCard('kurgu_hareket');
  const director = getSubAgentCompetencyCard('goruntu_kamera');

  assert.ok(senarist.missionSummary.includes('kanca'));
  assert.ok(senarist.outputFields.some((f) => f.includes('Kanca')));

  assert.ok(designer.missionSummary.includes('storyboard'));
  assert.ok(designer.outputFields.some((f) => f.includes('Keyframe')));

  assert.ok(editor.missionSummary.includes('mikro-beat'));
  assert.ok(editor.outputFields.some((f) => f.includes('Match-Cut')));

  assert.ok(director.missionSummary.includes('kamera'));
  assert.ok(director.outputFields.some((f) => f.includes('Lens')));

  // Unique pigments and brush masks across the 4 primary desks
  const masks = new Set([
    senarist.brushMaskClass,
    designer.brushMaskClass,
    editor.brushMaskClass,
    director.brushMaskClass,
  ]);
  assert.equal(masks.size, 4);
});

test('buildUzmanInsightGridCards returns all 8 specialist insight cards with impasto-organic-sweep and live excerpts', () => {
  const project = INITIAL_SEED_PROJECTS[0];
  const rows = computeSubAgentStatusRows({
    project,
    activeSceneId: project.scenes[0]?.id ?? '',
    sendingChat: false,
    runningSeo: false,
    runningSubAgent: null,
    runningFullPipelineSceneId: null,
  });

  const gridCards = buildUzmanInsightGridCards(rows, 'sanat_set');
  assert.equal(gridCards.length, 8);
  assert.equal(gridCards.filter((c) => c.isSelected).length, 1);
  assert.equal(gridCards.find((c) => c.isSelected)?.deskId, 'sanat_set');

  for (const card of gridCards) {
    assert.equal(card.sweepClass, 'impasto-organic-sweep');
    assert.match(card.orderLabel, /^0[1-8]$/);
    assert.ok(card.insightExcerpt.trim().length > 10);
    assert.ok(card.stateLabel.trim().length > 2);
    assert.ok(card.deliveryScope.trim().length > 6);
    assert.ok(card.outputFormatTitle.trim().length > 6);
  }
});

test('resolveUzmanGridLayoutSpec provides minimalist, tight-padded 2-col docked and 4-col expanded card grids with impasto-organic-sweep', () => {
  const docked = resolveUzmanGridLayoutSpec({ isDocked: true, focusMode: false });
  assert.ok(docked.gridClass.includes('sm:grid-cols-2'));
  assert.ok(docked.gridClass.includes('gap-1.5'));
  assert.equal(docked.cardMinHeightClass, 'min-h-[96px]');
  assert.equal(docked.cardPaddingClass, 'px-2.5 py-2');
  assert.ok(docked.sweepOverlayClass.includes('impasto-organic-sweep'));
  assert.equal(docked.isCompactFocus, false);

  const expanded = resolveUzmanGridLayoutSpec({ isDocked: false, focusMode: true });
  assert.ok(expanded.gridClass.includes('lg:grid-cols-4'));
  assert.ok(expanded.gridClass.includes('gap-2'));
  assert.equal(expanded.cardMinHeightClass, 'min-h-[108px]');
  assert.equal(expanded.cardPaddingClass, 'px-3 py-2.5');
  assert.equal(expanded.isCompactFocus, true);
});
