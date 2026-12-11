export type VoiceTonePresetId =
  | 'everyday_friend'
  | 'honest_craft'
  | 'calm_minimal'
  | 'direct_clear';

export interface ProjectVoiceProfile {
  preset: VoiceTonePresetId;
  customNote: string;
  avoidCliches: boolean;
}

export interface VoiceTonePresetMeta {
  id: VoiceTonePresetId;
  label: string;
  shortLabel: string;
  summary: string;
  exampleGood: string;
  exampleBad: string;
  directive: string;
}

export const BANNED_AD_CLICHES_TR: readonly string[] = [
  'keşfet',
  'deneyimle',
  'farkı hisset',
  'eşsiz tasarım',
  'kusursuz şıklık',
  'zamansız zarafet',
  'hayatına değer kat',
  'üst düzey kalite',
  'sınırları zorla',
  'sadece bir ürün değil',
  'şimdi tam zamanı',
  'senin için tasarlandı',
  'bambaşka bir dünya',
  'hayallerindeki',
];

export const VOICE_TONE_PRESETS: readonly VoiceTonePresetMeta[] = [
  {
    id: 'everyday_friend',
    label: 'Gündelik Sohbet',
    shortLabel: 'Gündelik',
    summary: 'Bir arkadaşına kahve içerken anlatır gibi rahat, doğal ve samimi Türkçe.',
    exampleGood:
      'Valla bunu iki yıldır neredeyse her gün kullanıyorum, zamanla elde duruşu daha da güzelleşti.',
    exampleBad:
      'Eşsiz el işçiliğiyle tarzına değer kat, zamansız zarafetin farkını hemen hisset!',
    directive:
      'Bir arkadaşına masada oturup gerçek bir şeyi anlatıyormuş gibi konuş. Kısa, nefes alan, günlük hayatta gerçekten ağızdan çıkacak cümleler kur. Televizyon reklamı spikeri, metin yazarı veya broşür dili KESİNLİKLE kullanma. Slogan değil, gerçek gözlem ve samimi konuşma yaz.',
  },
  {
    id: 'honest_craft',
    label: 'Samimi Atölye',
    shortLabel: 'Atölye',
    summary: 'Ürünü kendi eliyle yapan ustanın dürüst, sade ve malzemeye dayalı dili.',
    exampleGood:
      'Dikiş yerini özellikle kalın bıraktım çünkü en çok orası zorlanıyor; yıllarca kopmasın istedim.',
    exampleBad:
      'Üstün zanaatkârlık ve kusursuz detaylarla benzersiz bir deneyim yaşayın!',
    directive:
      'Ürünü gerçekten kendi eliyle üreten sakin, işinin ehli bir usta gibi konuş. Süslü sıfatlar yerine malzemenin hissini, neden öyle yapıldığını ve günlük kullanımda ne işe yaradığını sade ve dürüstçe anlat.',
  },
  {
    id: 'calm_minimal',
    label: 'Sade & Durgun',
    shortLabel: 'Sade',
    summary: 'Az söz, yüksek gerçeklik; bağırmayan, telaşsız ve gözlemci anlatım.',
    exampleGood:
      'Masaya koyduğunda ilk dikkatini çeken şey ağırlığı oluyor. Ses çıkarmadan oturuyor.',
    exampleBad:
      'Huzurun büyülü kapılarını arala, evinin atmosferini anında dönüştür!',
    directive:
      'Az kelimeyle net ve sakin bir dil kullan. Ünlem işareti, abartılı vaat, süslü benzetme veya heyecanlı satış baskısı kurma; yalnızca görünen, duyulan, dokunulan gerçek detayı söyle.',
  },
  {
    id: 'direct_clear',
    label: 'Net & Doğrudan',
    shortLabel: 'Net',
    summary: 'Lafı uzatmadan ürünün gerçeğini, farkını ve faydasını açıkça söyleyen ton.',
    exampleGood:
      'İnce deriler 3 ayda yamuluyor. Bunu 4 mm tek parça deriden kestik, şeklini bozmuyor.',
    exampleBad:
      'Hayatını değiştirecek yenilikçi çözümle fark yaratmaya hazır mısın?',
    directive:
      'Süslü girişleri, yapay soruları ve reklam klişelerini at. Kullanıcının gerçek sorununu ve ürünün somut farkını düz, anlaşılır, sokaktaki insanın konuştuğu net Türkçe ile söyle.',
  },
];

export const DEFAULT_PROJECT_VOICE_PROFILE: ProjectVoiceProfile = {
  preset: 'everyday_friend',
  customNote: '',
  avoidCliches: true,
};

const VALID_PRESET_IDS = new Set<VoiceTonePresetId>(
  VOICE_TONE_PRESETS.map((p) => p.id)
);

export function isValidVoiceTonePresetId(
  value: unknown
): value is VoiceTonePresetId {
  return (
    typeof value === 'string' && VALID_PRESET_IDS.has(value as VoiceTonePresetId)
  );
}

export function getVoiceTonePresetMeta(
  presetId: VoiceTonePresetId | undefined | null
): VoiceTonePresetMeta {
  return (
    VOICE_TONE_PRESETS.find((p) => p.id === presetId) ?? VOICE_TONE_PRESETS[0]
  );
}

export function sanitizeProjectVoiceProfile(raw: unknown): ProjectVoiceProfile {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PROJECT_VOICE_PROFILE };
  }
  const rec = raw as Record<string, unknown>;
  const preset = isValidVoiceTonePresetId(rec.preset)
    ? rec.preset
    : DEFAULT_PROJECT_VOICE_PROFILE.preset;
  const customNote =
    typeof rec.customNote === 'string'
      ? rec.customNote.replace(/\s+/g, ' ').trim().slice(0, 260)
      : '';
  const avoidCliches =
    typeof rec.avoidCliches === 'boolean' ? rec.avoidCliches : true;

  return {
    preset,
    customNote,
    avoidCliches,
  };
}

export function resolveProjectVoiceProfile(
  project: { voiceProfile?: ProjectVoiceProfile | null } | null | undefined
): ProjectVoiceProfile {
  return sanitizeProjectVoiceProfile(project?.voiceProfile);
}

const NATURAL_TONE_INTENT_RE =
  /(doğal|dogal|gündelik|gundelik|samimi|sohbet|arkadaş|arkadas|abartısız|abartisiz|reklam gibi olmasın|slogan olmasın|düzgün konuş|günlük dil|gunluk dil|yapay olmasın|insan gibi|sade konuş)/i;

/**
 * Detects whether a user's live prompt explicitly requests natural, non-salesy,
 * everyday conversational speech so we reinforce the override at Priority #1.
 */
export function detectsNaturalConversationalCue(text?: string | null): boolean {
  if (!text || typeof text !== 'string') return false;
  return NATURAL_TONE_INTENT_RE.test(text);
}

/**
 * Builds the Priority #1 Voice & Anti-Cliché System Directive injected at the very top
 * of every AI system instruction (Director Chat, Platform Bible, Single/Bundle Sub-Agents).
 */
export function buildVoiceDirectiveBlock(
  voiceProfile?: ProjectVoiceProfile | null,
  liveUserMessage?: string | null
): string {
  const profile = sanitizeProjectVoiceProfile(voiceProfile);
  const preset = getVoiceTonePresetMeta(profile.preset);
  const inlineCasualCue = detectsNaturalConversationalCue(liveUserMessage);

  const lines: string[] = [
    '=== 1. ÖNCELİK: KONUŞMA TONU VE DOĞAL DİL KİLİDİ (TÜM DİĞER ŞABLONLARDAN ÜSTÜNDÜR) ===',
    `SEÇİLİ TON: ${preset.label} — ${preset.directive}`,
  ];

  if (profile.customNote) {
    lines.push(
      `KULLANICININ ÖZEL TON NOTU (KESİN UYULACAK): "${profile.customNote}"`
    );
  }

  if (inlineCasualCue) {
    lines.push(
      'CANLI KULLANICI UYARISI: Kullanıcı bu mesajda özellikle doğal, gündelik ve samimi konuşma istedi. Reklam spikeri, ajans sunumu, slogan, klişe kanca ve resmi/editoryal kalıpların TAMAMINI bırak; gerçekten günlük hayatta birinin ağzından çıkacak sade, insani ve sıcak cümleler yaz.'
    );
  }

  if (profile.avoidCliches || inlineCasualCue) {
    lines.push(
      `YASAKLI REKLAM KLİŞELERİ (ASLA KULLANMA): ${BANNED_AD_CLICHES_TR.join(', ')}.`,
      `YAPMA (Ölü reklam sloganı): "${preset.exampleBad}"`,
      `BÖYLE YAP (Gerçek insan konuşması): "${preset.exampleGood}"`
    );
  }

  lines.push(
    'ÜRÜN SADAKATİ: Yalnızca kullanıcının aktif projesindeki gerçek ürüne (başlık, konsept, fotoğraf analizi) göre yaz; başka ürün kategorilerini (ör. ahşap puzzle vb.) ürün gerçekten o değilse ASLA varsayma.',
    '==============================================================================='
  );

  return lines.join('\n');
}
