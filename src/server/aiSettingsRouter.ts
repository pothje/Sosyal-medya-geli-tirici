import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type express from 'express';
import {
  type AiProviderConfig,
  type LocalCliAvailability,
  type LocalCliToolId,
  type ProviderEnvReadiness,
  type SettingsAuthStatus,
  createDefaultAiProviderConfig,
  isValidLocalCliTool,
  sanitizeAiProviderConfig,
} from '../utils/aiProviderSettings.ts';

interface StoredAdminCredential {
  saltHex: string;
  hashHex: string;
  claimedAt: string;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const CLI_CACHE_TTL_MS = 30_000;
const sessions = new Map<string, { createdAt: number; expiresAt: number }>();
const configCache = new Map<string, AiProviderConfig>();
const credentialCache = new Map<string, StoredAdminCredential | null>();
let cachedCliStatus: { checkedAt: number; data: LocalCliAvailability } | null = null;

const getDataPaths = (dataDir: string) => ({
  configFile: path.resolve(dataDir, 'studio-ai-settings.json'),
  authFile: path.resolve(dataDir, 'studio-auth.json'),
});

const isRealEnvKey = (val: string | undefined): boolean => {
  const t = val?.trim() ?? '';
  return t.length >= 8 && !/^MY_[A-Z0-9_]+$/i.test(t);
};

export const getProviderEnvReadiness = (): ProviderEnvReadiness => ({
  gemini: isRealEnvKey(process.env.GEMINI_API_KEY),
  openai: isRealEnvKey(process.env.OPENAI_API_KEY),
  anthropic: isRealEnvKey(process.env.ANTHROPIC_API_KEY),
});

export const getEnvDefaultConfig = (): AiProviderConfig =>
  createDefaultAiProviderConfig({
    GEMINI_PRIMARY_MODEL: process.env.GEMINI_PRIMARY_MODEL,
    GEMINI_FALLBACK_MODEL: process.env.GEMINI_FALLBACK_MODEL,
    OPENAI_MODEL: process.env.OPENAI_MODEL,
    ANTHROPIC_MODEL: process.env.ANTHROPIC_MODEL,
  });

export async function loadAiProviderConfig(dataDir: string): Promise<AiProviderConfig> {
  const cached = configCache.get(dataDir);
  if (cached) return cached;
  const defaults = getEnvDefaultConfig();
  try {
    const raw = await fs.readFile(getDataPaths(dataDir).configFile, 'utf-8');
    const parsed = sanitizeAiProviderConfig(JSON.parse(raw), defaults);
    configCache.set(dataDir, parsed);
    return parsed;
  } catch {
    configCache.set(dataDir, defaults);
    return defaults;
  }
}

export async function persistAiProviderConfig(
  dataDir: string,
  config: AiProviderConfig
): Promise<AiProviderConfig> {
  const { configFile } = getDataPaths(dataDir);
  await fs.mkdir(dataDir, { recursive: true });
  const sanitized = sanitizeAiProviderConfig(
    { ...config, updatedAt: new Date().toISOString() },
    getEnvDefaultConfig()
  );
  const tmp = `${configFile}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(sanitized, null, 2), 'utf-8');
  await fs.rename(tmp, configFile);
  configCache.set(dataDir, sanitized);
  return sanitized;
}

const hashPasswordScrypt = (password: string, saltHex: string) =>
  crypto.scryptSync(password, saltHex, 64).toString('hex');

const safeEqualStrings = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
};

async function loadClaimedCredential(dataDir: string): Promise<StoredAdminCredential | null> {
  if (credentialCache.has(dataDir)) return credentialCache.get(dataDir) ?? null;
  try {
    const raw = await fs.readFile(getDataPaths(dataDir).authFile, 'utf-8');
    const p = JSON.parse(raw) as Partial<StoredAdminCredential>;
    const cred =
      typeof p.saltHex === 'string' && typeof p.hashHex === 'string' && p.saltHex.length >= 16 && p.hashHex.length >= 64
        ? { saltHex: p.saltHex, hashHex: p.hashHex, claimedAt: typeof p.claimedAt === 'string' ? p.claimedAt : new Date().toISOString() }
        : null;
    credentialCache.set(dataDir, cred);
    return cred;
  } catch {
    credentialCache.set(dataDir, null);
    return null;
  }
}

const extractBearerToken = (req: express.Request): string | null => {
  const h = req.headers.authorization;
  const m = typeof h === 'string' ? h.match(/^Bearer\s+([a-f0-9]{64})$/i) : null;
  return m ? m[1] : null;
};

export function isRequestAuthenticated(req: express.Request): boolean {
  const token = extractBearerToken(req);
  if (!token) return false;
  const entry = sessions.get(token);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function issueSessionToken(): string {
  const now = Date.now();
  for (const [k, v] of sessions.entries()) {
    if (now > v.expiresAt) sessions.delete(k);
  }
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { createdAt: now, expiresAt: now + SESSION_TTL_MS });
  return token;
}

export function revokeSessionToken(req: express.Request): void {
  const token = extractBearerToken(req);
  if (token) sessions.delete(token);
}

export async function getSettingsAuthStatus(
  dataDir: string,
  req: express.Request
): Promise<SettingsAuthStatus> {
  const authenticated = isRequestAuthenticated(req);
  if ((process.env.STUDIO_ADMIN_PASSCODE?.trim() ?? '').length > 0) {
    return { mode: 'env_passcode', authenticated, requiresSetup: false };
  }
  const claimed = await loadClaimedCredential(dataDir);
  return claimed
    ? { mode: 'claimed_password', authenticated, requiresSetup: false }
    : { mode: 'unclaimed', authenticated, requiresSetup: true };
}

export async function claimFirstRunAdminPassword(
  dataDir: string,
  password: string
): Promise<{ ok: true; token: string } | { ok: false; status: number; error: string }> {
  if ((process.env.STUDIO_ADMIN_PASSCODE?.trim() ?? '').length > 0) {
    return { ok: false, status: 409, error: 'Sunucuda STUDIO_ADMIN_PASSCODE tanımlı; lütfen mevcut yönetici şifresiyle giriş yapın.' };
  }
  if (await loadClaimedCredential(dataDir)) {
    return { ok: false, status: 409, error: 'Yönetici şifresi zaten oluşturulmuş. Lütfen giriş yapın.' };
  }
  const clean = password.trim();
  if (clean.length < 6 || clean.length > 128) {
    return { ok: false, status: 400, error: 'Yönetici şifresi en az 6 karakter olmalıdır.' };
  }
  const saltHex = crypto.randomBytes(16).toString('hex');
  const payload: StoredAdminCredential = {
    saltHex,
    hashHex: hashPasswordScrypt(clean, saltHex),
    claimedAt: new Date().toISOString(),
  };
  await fs.mkdir(dataDir, { recursive: true });
  try {
    await fs.writeFile(getDataPaths(dataDir).authFile, JSON.stringify(payload, null, 2), { encoding: 'utf-8', flag: 'wx' });
    credentialCache.set(dataDir, payload);
  } catch {
    return { ok: false, status: 409, error: 'Yönetici şifresi az önce oluşturuldu. Lütfen giriş yapın.' };
  }
  return { ok: true, token: issueSessionToken() };
}

export async function verifyAdminLogin(
  dataDir: string,
  password: string
): Promise<{ ok: true; token: string } | { ok: false; status: number; error: string }> {
  const clean = password.trim();
  if (!clean) return { ok: false, status: 400, error: 'Lütfen şifrenizi girin.' };

  const envPasscode = process.env.STUDIO_ADMIN_PASSCODE?.trim() ?? '';
  if (envPasscode.length > 0) {
    const exp = crypto.createHash('sha256').update(envPasscode).digest('hex');
    const got = crypto.createHash('sha256').update(clean).digest('hex');
    return safeEqualStrings(exp, got)
      ? { ok: true, token: issueSessionToken() }
      : { ok: false, status: 401, error: 'Yönetici şifresi hatalı.' };
  }

  const claimed = await loadClaimedCredential(dataDir);
  if (!claimed) {
    return { ok: false, status: 400, error: 'Henüz yönetici şifresi oluşturulmamış. Önce ilk kurulum şifresi belirleyin.' };
  }
  return safeEqualStrings(hashPasswordScrypt(clean, claimed.saltHex), claimed.hashHex)
    ? { ok: true, token: issueSessionToken() }
    : { ok: false, status: 401, error: 'Yönetici şifresi hatalı.' };
}

const probeSingleCli = (binary: LocalCliToolId): Promise<{ installed: boolean; version: string | null }> =>
  new Promise((resolve) => {
    execFile(binary, ['--version'], { shell: false, timeout: 1500, maxBuffer: 64 * 1024 }, (err, stdout, stderr) => {
      if (err) return resolve({ installed: false, version: null });
      const firstLine = (stdout || stderr || '').trim().split(/\r?\n/)[0]?.slice(0, 60);
      resolve({ installed: true, version: firstLine || 'yüklü' });
    });
  });

export async function detectLocalClis(force = false): Promise<LocalCliAvailability> {
  if (!force && cachedCliStatus && Date.now() - cachedCliStatus.checkedAt < CLI_CACHE_TTL_MS) {
    return cachedCliStatus.data;
  }
  const [claude, gemini, codex] = await Promise.all([
    probeSingleCli('claude'),
    probeSingleCli('gemini'),
    probeSingleCli('codex'),
  ]);
  const data: LocalCliAvailability = { claude, gemini, codex };
  cachedCliStatus = { checkedAt: Date.now(), data };
  return data;
}

const CLI_ARGS: Record<LocalCliToolId, (prompt: string) => string[]> = {
  claude: (p) => ['-p', p, '--output-format', 'text'],
  gemini: (p) => ['-p', p],
  codex: (p) => ['exec', p],
};

function runAllowlistedLocalCli(tool: LocalCliToolId, combinedPrompt: string): Promise<string> {
  if (!isValidLocalCliTool(tool)) throw new Error('Desteklenmeyen yerel CLI aracı.');
  return new Promise((resolve, reject) => {
    execFile(tool, CLI_ARGS[tool](combinedPrompt), { shell: false, timeout: 45_000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          return reject(new Error(`Yerel "${tool}" CLI aracı bu bilgisayarda kurulu değil. Mac/PC kurulum rehberinden kurup giriş yapabilir veya Masaüstü Uygulama Köprüsünü kullanabilirsiniz.`));
        }
        return reject(new Error(`Yerel ${tool} CLI hatası: ${(stderr || err.message || '').trim().slice(0, 220) || 'Yanıt alınamadı.'}`));
      }
      const out = stdout.trim();
      if (!out) return reject(new Error(`Yerel ${tool} CLI boş yanıt döndürdü.`));
      resolve(out);
    });
  });
}

export async function invokeNonGeminiStructuredAi(params: {
  config: AiProviderConfig;
  systemInstruction: string;
  userPrompt: string;
  image?: { mimeType: string; data: string } | null;
}): Promise<{ model: string; rawText: string }> {
  const { config, systemInstruction, userPrompt, image } = params;

  if (config.activeProvider === 'manual_bridge') {
    throw new Error('Aktif mod "Masaüstü Uygulama Köprüsü (API\'siz)". Sağ üstteki Ayarlar > Masaüstü Köprüsü sekmesinden promptu kopyalayıp Claude, ChatGPT veya Gemini uygulamasından gelen cevabı doğrudan projeye uygulayabilirsiniz.');
  }
  if (config.activeProvider === 'local_cli') {
    const prompt = `SYSTEM INSTRUCTIONS:\n${systemInstruction}\n\nCRITICAL OUTPUT RULE: Return ONLY a single valid JSON object matching the requested schema. No markdown prose outside JSON.\n\nUSER REQUEST:\n${userPrompt}`;
    return { model: `local-cli:${config.localCliTool}`, rawText: await runAllowlistedLocalCli(config.localCliTool, prompt) };
  }
  if (config.activeProvider === 'openai') {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!isRealEnvKey(apiKey)) {
      throw new Error('OPENAI_API_KEY sunucu ortam değişkenlerinde (.env) tanımlı değil. Lütfen .env dosyanıza ekleyip sunucuyu yeniden başlatın.');
    }
    const userContent = image
      ? [{ type: 'text', text: userPrompt }, { type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.data}` } }]
      : userPrompt;
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(35_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: config.openaiModel,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: `${systemInstruction}\nReturn ONLY valid JSON.` },
          { role: 'user', content: userContent },
        ],
      }),
    });
    if (!resp.ok) throw new Error(`OpenAI API hatası (${resp.status}): ${(await resp.text()).slice(0, 200)}`);
    const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const rawText = data.choices?.[0]?.message?.content?.trim() ?? '';
    if (!rawText) throw new SyntaxError('OpenAI boş yanıt döndürdü.');
    return { model: config.openaiModel, rawText };
  }
  if (config.activeProvider === 'anthropic') {
    const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
    if (!isRealEnvKey(apiKey)) {
      throw new Error('ANTHROPIC_API_KEY sunucu ortam değişkenlerinde (.env) tanımlı değil. Lütfen .env dosyanıza ekleyip sunucuyu yeniden başlatın.');
    }
    const userContent: Array<Record<string, unknown>> = [
      ...(image ? [{ type: 'image', source: { type: 'base64', media_type: image.mimeType, data: image.data } }] : []),
      { type: 'text', text: `${userPrompt}\n\nSadece geçerli bir JSON nesnesi döndür.` },
    ];
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: AbortSignal.timeout(35_000),
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey!, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: config.anthropicModel, max_tokens: 4096, system: systemInstruction, messages: [{ role: 'user', content: userContent }] }),
    });
    if (!resp.ok) throw new Error(`Anthropic API hatası (${resp.status}): ${(await resp.text()).slice(0, 200)}`);
    const data = (await resp.json()) as { content?: Array<{ type?: string; text?: string }> };
    const rawText = data.content?.filter((c) => c.type === 'text' && typeof c.text === 'string').map((c) => c.text).join('\n').trim() ?? '';
    if (!rawText) throw new SyntaxError('Anthropic boş yanıt döndürdü.');
    return { model: config.anthropicModel, rawText };
  }
  throw new Error('Desteklenmeyen sağlayıcı yönlendirmesi.');
}

export async function testProviderReadiness(
  config: AiProviderConfig
): Promise<{ ok: boolean; provider: string; message: string }> {
  const env = getProviderEnvReadiness();
  if (config.activeProvider === 'manual_bridge') {
    return { ok: true, provider: 'manual_bridge', message: 'Masaüstü Uygulama Köprüsü hazır. API anahtarı olmadan Claude, ChatGPT veya Gemini uygulamalarından çıktı yapıştırıp projeye uygulayabilirsiniz.' };
  }
  if (config.activeProvider === 'local_cli') {
    const info = (await detectLocalClis(true))[config.localCliTool];
    return info.installed
      ? { ok: true, provider: `local_cli:${config.localCliTool}`, message: `Yerel "${config.localCliTool}" CLI algılandı (${info.version}). API anahtarı olmadan mevcut oturumunuzla kullanılmaya hazır.` }
      : { ok: false, provider: `local_cli:${config.localCliTool}`, message: `Bu makinede "${config.localCliTool}" CLI bulunamadı. Mac/PC yerel kurulumda yükleyebilir veya Masaüstü Uygulama Köprüsü sekmesini hemen kullanabilirsiniz.` };
  }
  const map = {
    gemini: { ready: env.gemini, label: 'Google Gemini', envKey: 'GEMINI_API_KEY', model: config.geminiPrimaryModel },
    openai: { ready: env.openai, label: 'OpenAI (ChatGPT)', envKey: 'OPENAI_API_KEY', model: config.openaiModel },
    anthropic: { ready: env.anthropic, label: 'Anthropic (Claude)', envKey: 'ANTHROPIC_API_KEY', model: config.anthropicModel },
  }[config.activeProvider];
  return map.ready
    ? { ok: true, provider: `${config.activeProvider}:${map.model}`, message: `${map.label} hazır (.env ${map.envKey} aktif · Model: ${map.model}).` }
    : { ok: false, provider: config.activeProvider, message: `${map.envKey} sunucuda tanımlı değil. Yerel Mac/PC kurulumunda .env dosyanıza ekleyin.` };
}
