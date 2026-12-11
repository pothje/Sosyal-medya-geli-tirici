import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STUDIO_WORKSPACE_DESKS,
  appendDeskQuickChip,
  buildSenaristActionMessage,
  getDeskImpastoBackdropConfig,
  getWorkspaceDeskMeta,
  isSceneSubAgentDesk,
} from './studioSubAgentDesks';
import { isValidSubAgentId } from './studioSubAgents';

test('STUDIO_WORKSPACE_DESKS exposes 8 ordered specialist desks including Senarist, Görsel Tasarımcı, and Kurgucu', () => {
  assert.equal(STUDIO_WORKSPACE_DESKS.length, 8);

  const orders = STUDIO_WORKSPACE_DESKS.map((d) => d.order);
  assert.deepEqual(orders, [1, 2, 3, 4, 5, 6, 7, 8]);

  assert.equal(STUDIO_WORKSPACE_DESKS[0].title, 'Senarist');
  assert.equal(STUDIO_WORKSPACE_DESKS[1].title, 'Görsel Tasarımcı');
  assert.equal(STUDIO_WORKSPACE_DESKS[2].title, 'Kurgucu');

  for (const desk of STUDIO_WORKSPACE_DESKS) {
    assert.ok(desk.title.length >= 6);
    assert.ok(desk.promptPlaceholder.length >= 10);
    assert.equal(desk.quickChips.length, 3);
    if (isSceneSubAgentDesk(desk.id)) {
      assert.equal(desk.requiresScene, true);
      assert.equal(isValidSubAgentId(desk.id), true);
    } else {
      assert.ok(desk.id === 'senarist' || desk.id === 'etsy_seo');
      assert.equal(desk.requiresScene, false);
    }
  }
});

test('getWorkspaceDeskMeta resolves exact desk and falls back safely', () => {
  assert.equal(getWorkspaceDeskMeta('senarist').title, 'Senarist');
  assert.equal(getWorkspaceDeskMeta('sanat_set').title, 'Görsel Tasarımcı');
  assert.equal(getWorkspaceDeskMeta('sanat_set').shortTitle, 'Görsel Tasarımcı');
  assert.equal(getWorkspaceDeskMeta('kurgu_hareket').title, 'Kurgucu');
  assert.equal(getWorkspaceDeskMeta('goruntu_kamera').shortTitle, 'Yönetmen');
  assert.equal(getWorkspaceDeskMeta('etsy_seo').shortTitle, 'Etsy SEO');
});

test('getDeskImpastoBackdropConfig provides unique oil-paint crops and alternating brush mask classes', () => {
  const configs = STUDIO_WORKSPACE_DESKS.map((d) => getDeskImpastoBackdropConfig(d.id));
  const uniqueCrops = new Set(configs.map((c) => c.cropClass));
  assert.equal(uniqueCrops.size, 8);

  for (let i = 0; i < configs.length; i++) {
    const cfg = configs[i];
    assert.match(cfg.maskClass, /^impasto-tab-bg-mask-[0-3]$/);
    assert.match(cfg.brushSilhouetteClass, /^impasto-vtab-silhouette-[0-3]$/);
    assert.match(cfg.pigmentHex, /^#[0-9A-Fa-f]{6}$/);
    assert.ok(cfg.dividerVariant >= 0 && cfg.dividerVariant <= 2);
    if (i > 0) {
      assert.notEqual(cfg.maskVariant, configs[i - 1].maskVariant);
    }
  }
});

test('appendDeskQuickChip composes concise directives without duplicates', () => {
  assert.equal(
    appendDeskQuickChip('', 'Sakin ASMR temposuna çek'),
    'Sakin ASMR temposuna çek'
  );
  assert.equal(
    appendDeskQuickChip('İlk kare sıcak olsun', 'Sakin ASMR temposuna çek'),
    'İlk kare sıcak olsun · Sakin ASMR temposuna çek'
  );
  assert.equal(
    appendDeskQuickChip('Sakin ASMR temposuna çek', 'sakin asmr temposuna çek'),
    'Sakin ASMR temposuna çek'
  );
});

test('buildSenaristActionMessage embeds project title and user directive cleanly', () => {
  const msg = buildSenaristActionMessage(
    { title: 'Botanik Ahşap Puzzle', hook: 'İlk bakış', scenes: [] },
    'İlk 2 saniyede merak uyandır'
  );
  assert.ok(msg.includes('[Senarist Sub-Agent]'));
  assert.ok(msg.includes('Botanik Ahşap Puzzle'));
  assert.ok(msg.includes('İlk 2 saniyede merak uyandır'));
});
