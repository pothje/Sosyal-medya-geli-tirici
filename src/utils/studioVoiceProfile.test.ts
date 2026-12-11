import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BANNED_AD_CLICHES_TR,
  DEFAULT_PROJECT_VOICE_PROFILE,
  VOICE_TONE_PRESETS,
  buildVoiceDirectiveBlock,
  detectsNaturalConversationalCue,
  sanitizeProjectVoiceProfile,
} from './studioVoiceProfile';
import {
  buildDirectorChatSystemInstruction,
  buildEtsySeoSystemInstruction,
  buildPhotoAnalysisSystemInstruction,
} from './studioEngine';
import { buildPlatformBlueprintSystemInstruction } from './productionBible';
import { buildSubAgentSystemInstruction } from './studioSubAgents';
import {
  buildUnifiedSkillEngineSystemInstruction,
  createDefaultSkillHarnessState,
} from './skillHarnessEngine';

test('sanitizeProjectVoiceProfile defaults cleanly to everyday_friend with anti-cliché enabled', () => {
  assert.deepEqual(sanitizeProjectVoiceProfile(undefined), DEFAULT_PROJECT_VOICE_PROFILE);
  assert.deepEqual(sanitizeProjectVoiceProfile({ preset: 'unknown_mode' }), {
    preset: 'everyday_friend',
    customNote: '',
    avoidCliches: true,
  });
  assert.deepEqual(
    sanitizeProjectVoiceProfile({
      preset: 'honest_craft',
      customNote: '  Kahve masasında   sohbet eder gibi  ',
      avoidCliches: false,
    }),
    {
      preset: 'honest_craft',
      customNote: 'Kahve masasında sohbet eder gibi',
      avoidCliches: false,
    }
  );
});

test('detectsNaturalConversationalCue recognizes Turkish everyday-speech requests', () => {
  assert.equal(detectsNaturalConversationalCue('doğal bir tonla gündelik konuşma havasında yaz'), true);
  assert.equal(detectsNaturalConversationalCue('reklam gibi olmasın, arkadaşla sohbet gibi'), true);
  assert.equal(detectsNaturalConversationalCue('kamera açısını 50mm yap'), false);
});

test('buildVoiceDirectiveBlock injects Priority #1 voice lock, custom note, and anti-cliché examples', () => {
  assert.equal(VOICE_TONE_PRESETS.length, 4);
  const block = buildVoiceDirectiveBlock(
    {
      preset: 'everyday_friend',
      customNote: 'Kısa, esprili ve abartısız konuş',
      avoidCliches: true,
    },
    'gündelik konuşma havasında olsun'
  );

  assert.ok(block.startsWith('=== 1. ÖNCELİK: KONUŞMA TONU VE DOĞAL DİL KİLİDİ'));
  assert.ok(block.includes('Gündelik Sohbet'));
  assert.ok(block.includes('Kısa, esprili ve abartısız konuş'));
  assert.ok(block.includes('CANLI KULLANICI UYARISI'));
  assert.ok(block.includes(BANNED_AD_CLICHES_TR[0]));
  assert.ok(block.includes('YAPMA'));
  assert.ok(block.includes('BÖYLE YAP'));
});

test('all AI system instructions mount Priority #1 voice lock and remove hardcoded puzzle / ad-agency bias', () => {
  const voice = {
    preset: 'honest_craft' as const,
    customNote: 'Usta ağzıyla sade anlat',
    avoidCliches: true,
  };

  const directorSys = buildDirectorChatSystemInstruction(voice, 'doğal konuş');
  assert.ok(directorSys.startsWith('=== 1. ÖNCELİK: KONUŞMA TONU'));
  assert.ok(directorSys.includes('Samimi Atölye'));
  assert.equal(/puzzle markaları/i.test(directorSys), false);

  const bibleSys = buildPlatformBlueprintSystemInstruction('instagram', voice, 'gündelik olsun');
  assert.ok(bibleSys.startsWith('=== 1. ÖNCELİK: KONUŞMA TONU'));
  assert.equal(/Performans Metin Yazarı/i.test(bibleSys), false);
  assert.equal(/üst düzey reklam prodüksiyon ajansları/i.test(bibleSys), false);

  const seoSys = buildEtsySeoSystemInstruction(voice);
  assert.equal(/puzzle ürün projesi/i.test(seoSys), false);

  const photoSys = buildPhotoAnalysisSystemInstruction();
  assert.equal(/puzzle markaları/i.test(photoSys), false);

  const subAgentSys = buildSubAgentSystemInstruction('sanat_set', voice);
  assert.ok(subAgentSys.includes('1. ÖNCELİK: KONUŞMA TONU'));

  const harness = createDefaultSkillHarnessState();
  const unifiedSys = buildUnifiedSkillEngineSystemInstruction(['sanat_set'], harness, voice);
  assert.ok(unifiedSys.instruction.includes('1. ÖNCELİK: KONUŞMA TONU'));
});
