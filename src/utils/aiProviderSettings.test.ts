import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDesktopBridgePrompt,
  buildLocalEnvSnippet,
  createDefaultAiProviderConfig,
  extractJsonFromBridgeReply,
  isValidModelName,
  isValidProviderId,
  sanitizeAiProviderConfig,
} from './aiProviderSettings.ts';
import { INITIAL_SEED_PROJECTS } from './studioEngine.ts';

describe('aiProviderSettings', () => {
  it('sanitizes provider config and rejects invalid model names or provider ids', () => {
    const defaults = createDefaultAiProviderConfig();
    assert.equal(defaults.activeProvider, 'gemini');
    assert.equal(isValidProviderId('anthropic'), true);
    assert.equal(isValidProviderId('unknown_provider'), false);
    assert.equal(isValidModelName('gpt-4o-mini'), true);
    assert.equal(isValidModelName('bad model; rm -rf /'), false);

    const sanitized = sanitizeAiProviderConfig(
      {
        activeProvider: 'openai',
        openaiModel: 'gpt-4.1-mini',
        geminiPrimaryModel: 'bad model; echo hi',
        localCliTool: 'codex',
      },
      defaults
    );

    assert.equal(sanitized.activeProvider, 'openai');
    assert.equal(sanitized.openaiModel, 'gpt-4.1-mini');
    assert.equal(sanitized.geminiPrimaryModel, defaults.geminiPrimaryModel);
    assert.equal(sanitized.localCliTool, 'codex');
  });

  it('extracts valid JSON from plain, markdown-fenced, or prose-wrapped desktop app replies', () => {
    const fenced =
      'İşte istediğin Etsy SEO çıktısı:\n```json\n{"listingTitle":"Wooden Puzzle 500","tags":[{"tag":"wooden puzzle"}]}\n```\nBaşarılar!';
    const parsed = extractJsonFromBridgeReply(fenced) as Record<string, unknown>;
    assert.equal(parsed.listingTitle, 'Wooden Puzzle 500');

    const proseWrapped =
      'Sure! Here is the JSON: {"hooks":[{"id":"h1","headline":"Test"}]} Hope that helps.';
    const parsed2 = extractJsonFromBridgeReply(proseWrapped) as Record<
      string,
      unknown
    >;
    assert.equal(Array.isArray(parsed2.hooks), true);

    assert.throws(() => extractJsonFromBridgeReply('no json here at all'));
  });

  it('builds structured desktop bridge prompts for etsy_seo, hooks, and director_revision', () => {
    const project = INITIAL_SEED_PROJECTS[0];

    const seoPrompt = buildDesktopBridgePrompt({
      task: 'etsy_seo',
      project,
      focusInput: 'anniversary gift',
    });
    assert.match(seoPrompt, /140 karakter/);
    assert.match(seoPrompt, /anniversary gift/);
    assert.match(seoPrompt, /listingTitle/);

    const hookPrompt = buildDesktopBridgePrompt({
      task: 'hooks',
      project,
      puzzleType: 'gradient',
    });
    assert.match(hookPrompt, /Renk Geçişli/);
    assert.match(hookPrompt, /"hooks"/);

    const dirPrompt = buildDesktopBridgePrompt({
      task: 'director_revision',
      project,
      focusInput: 'Kancayı kısalt',
    });
    assert.match(dirPrompt, /Kancayı kısalt/);
    assert.match(dirPrompt, /"appliedChanges"/);
  });

  it('generates a safe local .env snippet without any embedded secret values', () => {
    const snippet = buildLocalEnvSnippet(createDefaultAiProviderConfig());
    assert.match(snippet, /^GEMINI_API_KEY=$/m);
    assert.match(snippet, /^OPENAI_API_KEY=$/m);
    assert.match(snippet, /^ANTHROPIC_API_KEY=$/m);
    assert.match(snippet, /^STUDIO_ADMIN_PASSCODE=$/m);
  });
});
