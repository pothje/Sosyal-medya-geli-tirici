import type { StudioProject } from './studioEngine.ts';
import { PUZZLE_HOOK_TYPES, type PuzzleHookTypeId, isValidPuzzleHookType } from './hookGenerator.ts';
import { buildVoiceDirectiveBlock } from './studioVoiceProfile.ts';

export type AiProviderId = 'gemini' | 'openai' | 'anthropic' | 'local_cli' | 'manual_bridge';
export type LocalCliToolId = 'claude' | 'gemini' | 'codex';
export type DesktopAppTarget = 'claude' | 'chatgpt' | 'gemini';
export type DesktopBridgeTaskId = 'etsy_seo' | 'hooks' | 'director_revision';

export interface AiProviderConfig {
  activeProvider: AiProviderId;
  geminiPrimaryModel: string;
  geminiFallbackModel: string;
  openaiModel: string;
  anthropicModel: string;
  localCliTool: LocalCliToolId;
  updatedAt: string;
}

export interface ProviderEnvReadiness { gemini: boolean; openai: boolean; anthropic: boolean; }
export interface LocalCliAvailability {
  claude: { installed: boolean; version: string | null };
  gemini: { installed: boolean; version: string | null };
  codex: { installed: boolean; version: string | null };
}
export interface SettingsAuthStatus {
  mode: 'env_passcode' | 'claimed_password' | 'unclaimed';
  authenticated: boolean;
  requiresSetup: boolean;
}
export interface StudioSettingsStatusResponse {
  auth: SettingsAuthStatus;
  config: AiProviderConfig;
  envReadiness: ProviderEnvReadiness;
  localCli: LocalCliAvailability;
}

export const AI_PROVIDER_IDS: readonly AiProviderId[] = ['gemini', 'openai', 'anthropic', 'local_cli', 'manual_bridge'] as const;
export const LOCAL_CLI_TOOL_IDS: readonly LocalCliToolId[] = ['claude', 'gemini', 'codex'] as const;

export const DEFAULT_GEMINI_PRIMARY_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-4-20250514';

export const MODEL_PRESETS: Record<'gemini' | 'openai' | 'anthropic', readonly string[]> = {
  gemini: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-pro'],
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  anthropic: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
};

export const isValidProviderId = (v: unknown): v is AiProviderId => typeof v === 'string' && (AI_PROVIDER_IDS as readonly string[]).includes(v);
export const isValidLocalCliTool = (v: unknown): v is LocalCliToolId => typeof v === 'string' && (LOCAL_CLI_TOOL_IDS as readonly string[]).includes(v);
export const isValidDesktopBridgeTask = (v: unknown): v is DesktopBridgeTaskId => v === 'etsy_seo' || v === 'hooks' || v === 'director_revision';
export const isValidModelName = (v: unknown): v is string => typeof v === 'string' && v.trim().length >= 2 && v.trim().length <= 80 && /^[a-zA-Z0-9._:/-]+$/.test(v.trim());

const pickModel = (v: unknown, fb: string) => (isValidModelName(v) ? v.trim() : fb);

export function createDefaultAiProviderConfig(env?: {
  GEMINI_PRIMARY_MODEL?: string; GEMINI_FALLBACK_MODEL?: string; OPENAI_MODEL?: string; ANTHROPIC_MODEL?: string;
}): AiProviderConfig {
  return {
    activeProvider: 'gemini',
    geminiPrimaryModel: pickModel(env?.GEMINI_PRIMARY_MODEL, DEFAULT_GEMINI_PRIMARY_MODEL),
    geminiFallbackModel: pickModel(env?.GEMINI_FALLBACK_MODEL, DEFAULT_GEMINI_FALLBACK_MODEL),
    openaiModel: pickModel(env?.OPENAI_MODEL, DEFAULT_OPENAI_MODEL),
    anthropicModel: pickModel(env?.ANTHROPIC_MODEL, DEFAULT_ANTHROPIC_MODEL),
    localCliTool: 'claude',
    updatedAt: new Date().toISOString(),
  };
}

export function sanitizeAiProviderConfig(raw: unknown, fallback?: AiProviderConfig): AiProviderConfig {
  const base = fallback ?? createDefaultAiProviderConfig();
  if (!raw || typeof raw !== 'object') return { ...base };
  const obj = raw as Record<string, unknown>;
  return {
    activeProvider: isValidProviderId(obj.activeProvider) ? obj.activeProvider : base.activeProvider,
    geminiPrimaryModel: pickModel(obj.geminiPrimaryModel, base.geminiPrimaryModel),
    geminiFallbackModel: pickModel(obj.geminiFallbackModel, base.geminiFallbackModel),
    openaiModel: pickModel(obj.openaiModel, base.openaiModel),
    anthropicModel: pickModel(obj.anthropicModel, base.anthropicModel),
    localCliTool: isValidLocalCliTool(obj.localCliTool) ? obj.localCliTool : base.localCliTool,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt.trim() ? obj.updatedAt : new Date().toISOString(),
  };
}

export function buildLocalEnvSnippet(c: AiProviderConfig): string {
  return [
    '# ParçaStrateji — Yerel Mac / PC Ortam Değişkenleri (.env)',
    '# Kullanmak istediğin sağlayıcının anahtarını doldur; diğerlerini boş bırakabilirsin.',
    'GEMINI_API_KEY=', `GEMINI_PRIMARY_MODEL=${c.geminiPrimaryModel}`, `GEMINI_FALLBACK_MODEL=${c.geminiFallbackModel}`,
    'OPENAI_API_KEY=', `OPENAI_MODEL=${c.openaiModel}`,
    'ANTHROPIC_API_KEY=', `ANTHROPIC_MODEL=${c.anthropicModel}`,
    '# İsteğe bağlı: Ayarlar ekranı için sabit yönetici şifresi', 'STUDIO_ADMIN_PASSCODE=',
  ].join('\n');
}

export function extractJsonFromBridgeReply(rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) throw new SyntaxError('Boş yanıt yapıştırıldı. Lütfen JSON çıktısını yapıştırın.');
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const first = candidate.indexOf('{');
    const last = candidate.lastIndexOf('}');
    if (first >= 0 && last > first) return JSON.parse(candidate.slice(first, last + 1));
    throw new SyntaxError('Yanıt içinde geçerli JSON bulunamadı. Lütfen modelin döndürdüğü JSON bloğunu eksiksiz yapıştırın.');
  }
}

export function buildDesktopBridgePrompt({ task, project, focusInput, puzzleType }: {
  task: DesktopBridgeTaskId;
  project: StudioProject;
  focusInput?: string;
  puzzleType?: PuzzleHookTypeId;
}): string {
  const focus = (focusInput ?? '').trim();
  const voiceBlock = buildVoiceDirectiveBlock(project.voiceProfile);
  const jsonBlock = (obj: unknown) => ['```json', JSON.stringify(obj, null, 2), '```'].join('\n');

  if (task === 'etsy_seo') {
    return [
      'Sen kıdemli bir 2026 Etsy SEO ve vitrin dönüşüm stratejistisin.',
      'Aşağıdaki ürün projesi için SADECE geçerli bir JSON nesnesi döndür (ekstra açıklama, giriş veya kapanış cümlesi yazma).',
      '', `Proje Başlığı: ${project.title}`, `Konsept: ${project.concept}`, `Görsel Çapa: ${project.visualAnchor}`, `Kanca: ${project.hook}`,
      focus ? `Kullanıcı SEO Odağı: ${focus}` : '', '', 'Kurallar:',
      '- listingTitle: İngilizce, EN FAZLA 140 karakter, gerçek Etsy listeleme başlığı.',
      '- headlineTip: Türkçe, başlığın ilk 40 karakterinin neden güçlü olduğunu açıklayan 1-2 cümle.',
      '- strategySummary: Türkçe, 2-3 cümle genel SEO özeti.',
      '- tags: TAM OLARAK 13 adet benzersiz İngilizce Etsy etiketi, HER BİRİ EN FAZLA 20 karakter (boşluk dahil).',
      '', 'Beklenen JSON formatı:',
      jsonBlock({
        listingTitle: 'Handcrafted Wooden Puzzle 500 Piece | Botanical Art Jigsaw | Unique Gift',
        headlineTip: 'İlk 40 karakterde ürün tipi ve parça sayısını netleştirerek arama niyetini yakalar.',
        strategySummary: 'Satın alma niyeti yüksek hediye ve zanaat aramalarına odaklanan 13 benzersiz etiket oluşturuldu.',
        tags: [{ tag: 'wooden puzzle adult', category: 'Product Type', searchIntent: 'Yüksek satın alma niyeti' }],
      }),
    ].filter(Boolean).join('\n');
  }

  if (task === 'hooks') {
    const safeType: PuzzleHookTypeId = isValidPuzzleHookType(puzzleType) ? puzzleType : 'landscape';
    const option = PUZZLE_HOOK_TYPES.find((i) => i.id === safeType) ?? PUZZLE_HOOK_TYPES[0];
    return [
      'Sen Pinterest ve TikTok kısa video dönüşüm stratejistisin.',
      'Aşağıdaki ürün ve kategori için SADECE geçerli bir JSON nesnesi döndür (ekstra metin yazma).',
      '', voiceBlock, '', `Proje: ${project.title}`, `Konsept: ${project.concept}`, `Mevcut Kanca: ${project.hook}`,
      `Seçilen Kategori: ${option.trLabel} (${option.shortHint})`, focus ? `Ek İstek: ${focus}` : '', '', 'Kurallar:',
      '- Tam olarak 3 farklı Türkçe kanca üret (id: h1, h2, h3).',
      '- platform alanı sadece "TikTok", "Pinterest" veya "Pinterest & TikTok" olsun.',
      '- Gerçekçi, kısa ve izleyiciyi ilk 2 saniyede yakalayan başlıklar yaz.', '', 'Beklenen JSON formatı:',
      jsonBlock({
        hooks: [
          { id: 'h1', platform: 'TikTok', angle: 'İlk 2 sn doku kancası', headline: '...' },
          { id: 'h2', platform: 'Pinterest', angle: 'Kaydetme & hediye niyeti', headline: '...' },
          { id: 'h3', platform: 'Pinterest & TikTok', angle: 'Tamamlama tatmini', headline: '...' },
        ],
      }),
    ].filter(Boolean).join('\n');
  }

  return [
    'Sen ParçaStrateji yaratıcı video yönetmenisin.',
    'Aşağıdaki proje ve kullanıcı talimatına göre revizyon üret ve SADECE geçerli bir JSON nesnesi döndür.',
    '', voiceBlock, '', `Proje Başlığı: ${project.title}`, `Konsept: ${project.concept}`, `Kanca: ${project.hook}`, `Görsel Çapa: ${project.visualAnchor}`,
    `Sahneler: ${project.scenes.map((s, i) => `${i + 1}) ${s.title} (${s.durationSec}sn): ${s.visualNote}`).join(' | ')}`,
    `Kullanıcı Talimatı: ${focus || 'Kancayı daha merak uyandırıcı yap ve ilk sahneyi güçlendir.'}`,
    '', 'Beklenen JSON formatı (sadece değiştirmek istediğin alanları doldurabilirsin):',
    jsonBlock({
      reply: 'Türkçe kısa yönetmen açıklaması.',
      appliedChanges: ['Kanca güncellendi', '1. sahne notu sıkılaştırıldı'],
      hook: 'Yeni kısa ve vurucu Türkçe kanca',
      concept: project.concept,
      sceneUpdates: [{ sceneIndex: 0, title: project.scenes[0]?.title ?? 'Açılış Planı', visualNote: 'Güncellenmiş kısa Türkçe görsel not' }],
    }),
  ].join('\n');
}
