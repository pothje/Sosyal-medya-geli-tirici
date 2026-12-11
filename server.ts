import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  DirectorMessage,
  INITIAL_SEED_PROJECTS,
  StudioProject,
  TrendBulletin,
  TrendPlatformScope,
  WebSearchSnippet,
  applyDirectorChatResponse,
  buildDirectorChatSystemInstruction,
  buildDirectorChatUserPrompt,
  buildEtsySeoSystemInstruction,
  buildEtsySeoUserPrompt,
  buildLiveTrendSearchQueries,
  buildPhotoAnalysisSystemInstruction,
  buildPhotoAnalysisUserPrompt,
  buildTrendScanSystemInstruction,
  buildTrendScanUserPrompt,
  buildTrendScanUserPromptWithWebSnippets,
  extractGroundingSources,
  filterRelevantTrendSources,
  isValidProjectId,
  isValidUploadFilename,
  migrateLegacyVaultNoteToProject,
  normalizeEtsySeoResponse,
  normalizePhotoAnalysisResponse,
  normalizeTrendBulletinResponse,
  parseRssSearchItems,
  sanitizeProjectRoasData,
  sanitizeTrendTips,
  validateChatMessageInput,
  validateCreateProjectInput,
  validateProductPhotoUpload,
  validateTrendScanRequest,
  validateUpdateProjectInput,
} from './src/utils/studioEngine.ts';
import {
  buildAiHookSystemInstruction,
  buildAiHookUserPrompt,
  isValidPuzzleHookType,
  normalizeAiHooksResponse,
} from './src/utils/hookGenerator.ts';
import {
  buildPlatformBlueprintSystemInstruction,
  buildPlatformBlueprintUserPrompt,
  getSeedBlueprintsForProject,
  isValidPlatformId,
  normalizePlatformBlueprintResponse,
  sanitizePlatformBlueprintsMap,
} from './src/utils/productionBible.ts';
import {
  buildSeedFirstScenePipeline,
  buildSubAgentSystemInstruction,
  buildSubAgentUserPrompt,
  isValidSubAgentId,
  normalizeSubAgentResponse,
  sanitizeSceneStudioPipeline,
} from './src/utils/studioSubAgents.ts';
import {
  EtsyAlgorithmAlertPayload,
  buildEtsyAlgorithmAlertSystemInstruction,
  buildEtsyAlgorithmAlertUserPrompt,
  normalizeEtsyAlgorithmAlertResponse,
} from './src/utils/etsyAlgorithmAlert.ts';
import {
  STUDIO_SUBAGENT_CATALOG,
} from './src/utils/studioSubAgents.ts';
import {
  SkillHarnessState,
  analyzeSandboxNewRuleDraft,
  analyzeSandboxRuleDraft,
  applyUserSkillFeedback,
  buildSandboxHarnessState,
  buildSandboxNewRuleHarnessState,
  buildUnifiedBundleUserPrompt,
  buildUnifiedSkillEngineSystemInstruction,
  commitSandboxNewRule,
  commitSandboxRuleUpdate,
  createDefaultSkillHarnessState,
  evaluateSkillOutputWithHarness,
  normalizeUnifiedBundleResponse,
  pruneSelectedRules,
  pruneSkillHarnessState,
  recordHarnessRunAndLearn,
  restorePrunedRule,
  sanitizeSkillHarnessState,
} from './src/utils/skillHarnessEngine.ts';
import {
  areAllModelsCoolingDown,
  buildResilientAttemptPlan,
  computeJitteredBackoffDelayMs,
  createModelHealthTracker,
  extractApiErrorStatus,
  formatRetryTelemetry,
  isTransientGeminiError,
} from './src/utils/geminiRetry.ts';
import { sanitizeProjectVoiceProfile } from './src/utils/studioVoiceProfile.ts';
import {
  extractJsonFromBridgeReply,
  isValidDesktopBridgeTask,
  sanitizeAiProviderConfig,
} from './src/utils/aiProviderSettings.ts';
import {
  claimFirstRunAdminPassword,
  detectLocalClis,
  getProviderEnvReadiness,
  getSettingsAuthStatus,
  invokeNonGeminiStructuredAi,
  isRequestAuthenticated,
  loadAiProviderConfig,
  persistAiProviderConfig,
  revokeSessionToken,
  testProviderReadiness,
  verifyAdminLogin,
} from './src/server/aiSettingsRouter.ts';
import { serverEfficiencyCache } from './src/server/efficiencyCache.ts';
import {
  VIDEO_XRAY_DEPTH_LABELS,
  VIDEO_XRAY_PLATFORM_LABELS,
  normalizeVideoXrayReport,
  parseYoutubeCaptionXml,
  validateExternalVideoUrl,
  type ChannelCalibrationSummary,
  type TranscriptSegment,
  type VideoXrayDepth,
  type VideoXrayInputMode,
  type VideoXrayPlatform,
} from './src/utils/videoXray.ts';
import {
  buildColabTargetUrl,
  extractColabMediaOutput,
  normalizeEndpointPath,
  validateColabEndpointUrl,
} from './src/utils/colabStudio.ts';
import {
  WORKFLOW_STAGE_ORDER,
  type WorkflowStageId,
} from './src/utils/studioWorkflowEngine.ts';
import {
  buildAbExperimentSystemInstruction,
  buildAbExperimentUserPrompt,
  createInitialExperimentLabState,
  normalizeAbExperimentResponse,
  sanitizeExperimentLabState,
  type ExperimentLabState,
} from './src/utils/experimentLabEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const PRIMARY_MODEL = process.env.GEMINI_PRIMARY_MODEL?.trim() || 'gemini-4-hydrogen';
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL?.trim() || 'gemini-3.1-flash-lite';

// Fixed, server-confined persistent storage paths
const DATA_DIR = path.resolve(__dirname, 'data');
const PROJECTS_FILE = path.resolve(DATA_DIR, 'studio-projects.json');
const LEGACY_VAULT_FILE = path.resolve(DATA_DIR, 'editorial-vault.json');
const TREND_BULLETIN_FILE = path.resolve(DATA_DIR, 'trend-bulletin.json');
const ALGORITHM_ALERT_FILE = path.resolve(DATA_DIR, 'etsy-algorithm-alert.json');
const SKILL_HARNESS_FILE = path.resolve(DATA_DIR, 'skill-harness.json');
const EXPERIMENT_LAB_FILE = path.resolve(DATA_DIR, 'experiment-lab.json');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');

// --- Strict Structured JSON Schemas (Concise Builders, Identical Runtime Shape) ---
const S = { type: Type.STRING };
const N = { type: Type.NUMBER };
const I = { type: Type.INTEGER };
const B = { type: Type.BOOLEAN };
const A = (items: unknown) => ({ type: Type.ARRAY, items });
const O = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: Type.OBJECT,
  properties,
  ...(required.length ? { required } : {}),
});

const PHOTO_ANALYSIS_SCHEMA = O({
  analysisSummary: S, materialNotes: S, lightingMood: S, palette: A(S), visualAnchor: S,
});

const DIRECTOR_CHAT_SCHEMA = O(
  {
    reply: S,
    shouldPatch: B,
    appliedChanges: A(S),
    projectPatch: O(
      {
        title: S, concept: S, hook: S, visualAnchor: S, negativePrompt: S,
        scenes: A(
          O(
            { id: S, title: S, durationSec: N, cameraAngle: S, visualNote: S, imagePrompt: S, motionPrompt: S, audioCue: S },
            ['title', 'durationSec', 'cameraAngle', 'visualNote', 'imagePrompt', 'motionPrompt', 'audioCue']
          )
        ),
      },
      []
    ),
  },
  ['reply', 'shouldPatch', 'appliedChanges']
);

const ETSY_SEO_SCHEMA = O({
  listingTitle: S, headlineTip: S, strategySummary: S,
  tags: A(O({ tag: S, category: S, searchIntent: S })),
});

const HOOK_GENERATOR_SCHEMA = O({
  hooks: A(O({ channel: S, angle: S, headline: S, visualCue: S })),
});

const AB_EVAL_BLOCK_SCHEMA = O({
  generatedSample: S,
  openingHook: S,
  visualDirection: S,
  overallScore: N,
  hookScore: N,
  fidelityScore: N,
  clarityScore: N,
  strengths: A(S),
  risks: A(S),
});

const AB_EXPERIMENT_SCHEMA = O({
  resultA: AB_EVAL_BLOCK_SCHEMA,
  resultB: AB_EVAL_BLOCK_SCHEMA,
  recommendedWinner: S,
  comparisonSummary: S,
});

const TREND_BULLETIN_SCHEMA = O({
  headline: S, editorialSummary: S,
  trends: A(O({
    title: S, platform: S, momentum: S, searchVolumeGrowthPercent: I,
    summary: S, keywords: A(S), contentAngle: S, suggestedHook: S, suggestedEngine: S,
  })),
});

const ETSY_ALGORITHM_ALERT_SCHEMA = O({
  alertLevel: S, headline: S, summary: S,
  signals: A(O({ factor: S, impact: S, updateSummary: S, actionCue: S })),
  adjustments: O({
    suggestedTitle: S, titleReason: S,
    tagsToAdd: A(O({ tag: S, category: S, searchIntent: S, reason: S })),
    tagsToReplace: A(O({ currentTag: S, replacementTag: S, reason: S })),
  }),
});

const VIDEO_XRAY_SCHEMA = O({
  durationSec: N,
  overallScore: N,
  hook3sScore: N,
  pacingScore: N,
  clarityScore: N,
  ctaScore: N,
  headlineVerdict: S,
  summary: S,
  retentionCurve: A(O({ second: N, retentionPct: N, note: S }, ['second', 'retentionPct'])),
  dropOffIssues: A(O({ timestampSec: N, severity: S, issue: S, concreteFix: S })),
  whatWorks: A(S),
  audioDiagnostics: O({
    hasSpeech: B,
    estimatedWpm: N,
    pacingVerdict: S,
    clarityScore: N,
    soundNotes: S,
  }, ['hasSpeech', 'pacingVerdict', 'clarityScore', 'soundNotes']),
  transcript: A(O({ timestampSec: N, text: S })),
  nextVideoAngle: S,
  recommendedHook: S,
});

const PLATFORM_BLUEPRINT_SCHEMA = O({
  campaignTitle: S, summary: S,
  direction: O({
    creativeTreatment: S, visualStyle: S, colorTemperature: S, pacingNote: S,
    targetAudience: S, coreMessage: S, keyHook: S, formatDeliverables: A(S),
  }),
  castingAndWardrobe: O({
    talentProfile: S, actingDirection: S, wardrobeSpecs: S, hairMakeupHands: S, avoidList: S,
    setDesignAndProps: A(O({ item: S, placement: S, purpose: S })),
  }),
  scenes: A(
    O(
      {
        title: S, timecode: S, durationSec: N, shotType: S, cameraAngle: S, lensSpec: S,
        cameraMovement: S, fpsShutter: S, lightingSetup: S, blockingAction: S,
        dialogueOrVo: S, deliveryTone: S, onScreenText: S, soundCue: S, keyframePrompt: S, motionPrompt: S,
      },
      [
        'title', 'durationSec', 'shotType', 'cameraAngle', 'lensSpec', 'cameraMovement', 'fpsShutter',
        'lightingSetup', 'blockingAction', 'dialogueOrVo', 'deliveryTone', 'onScreenText', 'soundCue',
        'keyframePrompt', 'motionPrompt',
      ]
    )
  ),
  photoPlan: A(O({
    title: S, usageSlot: S, aspectRatio: S, composition: S, lensAndAperture: S,
    lighting: S, propsAndSurface: S, retouchNote: S, prompt: S,
  })),
  soundDesign: O({
    musicDirection: S, bpmRange: S, instruments: S,
    foleyLayers: A(O({ timecode: S, sound: S, micNote: S, levelDb: S })),
    mixTargetLufs: S, dialogueDucking: S, transitionSfx: S,
  }),
  postProduction: O({
    editingRhythm: S, transitionStyle: S, speedRamps: S, colorGradingLut: S,
    colorNotes: S, typographyAndSafeZone: S, vfxAndMotionGraphics: S, exportSpecs: S,
  }),
  deliverables: O({
    adVariants: A(O({ label: S, angle: S, hook: S, primaryText: S, headline: S, cta: S })),
    postPlan: O({
      format: S,
      slides: A(O({ slideNo: N, visual: S, headline: S, body: S })),
      caption: S, hashtags: A(S),
    }),
    storySequence: A(O({ frameNo: N, goal: S, visualAction: S, overlayText: S, interactiveSticker: S })),
    platformExtra: O({ sectionTitle: S, items: A(O({ label: S, detail: S })) }),
  }),
});

const STUDIO_SUBAGENT_SCHEMA = O({
  summary: S, specs: A(O({ label: S, value: S })), promptDirectives: S, continuityLocks: A(S),
});

const MASTER_PACK_SCHEMA = O({
  firstFramePrompt: S, videoMotionPrompt: S, audioPrompt: S,
  negativePrompt: S, targetModelNotes: S, qaChecklist: A(S),
});

const MASTER_PROMPT_SUBAGENT_SCHEMA = O({
  summary: S, specs: A(O({ label: S, value: S })), promptDirectives: S,
  continuityLocks: A(S), masterPack: MASTER_PACK_SCHEMA,
});

const UNIFIED_SKILL_BUNDLE_SCHEMA = O({
  skills: O({
    sanat_set: STUDIO_SUBAGENT_SCHEMA, goruntu_kamera: STUDIO_SUBAGENT_SCHEMA,
    isik_renk: STUDIO_SUBAGENT_SCHEMA, kurgu_hareket: STUDIO_SUBAGENT_SCHEMA,
    ses_foley: STUDIO_SUBAGENT_SCHEMA, master_prompt: STUDIO_SUBAGENT_SCHEMA,
  }),
  masterPack: MASTER_PACK_SCHEMA,
});

// --- Write-Through In-Memory Cached Atomic JSON Persistence ---
const writeChains = new Map<string, Promise<void>>();

async function writeAtomicJson(filePath: string, data: unknown): Promise<void> {
  const prev = writeChains.get(filePath) ?? Promise.resolve();
  const run = async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${filePath}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
    await fs.rename(tmp, filePath);
  };
  const next = prev.then(run, run);
  writeChains.set(filePath, next);
  await next;
}

let projectsCache: StudioProject[] | null = null;
let trendCache: TrendBulletin | null | undefined = undefined;
let alertCache: EtsyAlgorithmAlertPayload | null | undefined = undefined;
let harnessCache: SkillHarnessState | null = null;

async function persistProjects(projects: StudioProject[]): Promise<void> {
  projectsCache = projects;
  await writeAtomicJson(PROJECTS_FILE, projects);
}

async function loadProjects(): Promise<StudioProject[]> {
  if (projectsCache) return projectsCache;
  try {
    const parsed = JSON.parse(await fs.readFile(PROJECTS_FILE, 'utf-8'));
    if (Array.isArray(parsed) && parsed.length > 0) {
      const hydrated = await Promise.all(
        (parsed as StudioProject[]).map(async (p) => {
          const sanitizedBibles = sanitizePlatformBlueprintsMap(p.platformBlueprints, p.title);
          const hydratedBibles =
            Object.keys(sanitizedBibles).length > 0
              ? sanitizedBibles
              : p.id === 'PRJ-001' || p.id === 'PRJ-003'
                ? getSeedBlueprintsForProject(p.id)
                : {};
          const hydratedScenes = Array.isArray(p.scenes)
            ? p.scenes.map((scene, idx) => {
                const pipe = sanitizeSceneStudioPipeline(scene.studioPipeline);
                if (pipe) return { ...scene, studioPipeline: pipe };
                return idx === 0 && (p.id === 'PRJ-001' || p.id === 'PRJ-003')
                  ? { ...scene, studioPipeline: buildSeedFirstScenePipeline() }
                  : scene;
              })
            : [];

          let hydratedPhoto = p.productPhoto;
          if (hydratedPhoto?.url?.startsWith('/api/uploads/')) {
            const target = resolveConfinedUploadPath(hydratedPhoto.url.slice('/api/uploads/'.length));
            const exists = target ? await fs.access(target).then(() => true, () => false) : false;
            if (!exists) hydratedPhoto = { ...hydratedPhoto, url: '__DEMO_BOTANICAL_PHOTO__' };
          }

          return {
            ...p,
            voiceProfile: sanitizeProjectVoiceProfile(p.voiceProfile),
            roasData: p.roasData ? sanitizeProjectRoasData(p.roasData) : undefined,
            productPhoto: hydratedPhoto,
            scenes: hydratedScenes,
            trendTips: sanitizeTrendTips(p.trendTips),
            platformBlueprints: hydratedBibles,
          };
        })
      );
      projectsCache = hydrated;
      return hydrated;
    }
  } catch {
    // Fall back to legacy migration or seed
  }

  try {
    const legacyParsed = JSON.parse(await fs.readFile(LEGACY_VAULT_FILE, 'utf-8'));
    if (Array.isArray(legacyParsed) && legacyParsed.length > 0) {
      const migrated = legacyParsed
        .map((n, idx) => migrateLegacyVaultNoteToProject(n, idx))
        .filter((p): p is StudioProject => p !== null);
      if (migrated.length > 0) {
        const combined = [
          ...INITIAL_SEED_PROJECTS,
          ...migrated.map((m, i) => ({
            ...m,
            id: `PRJ-${String(INITIAL_SEED_PROJECTS.length + i + 1).padStart(3, '0')}`,
          })),
        ];
        await persistProjects(combined);
        return combined;
      }
    }
  } catch {
    // No legacy file
  }

  const seeded = [...INITIAL_SEED_PROJECTS];
  await persistProjects(seeded);
  return seeded;
}

async function readLatestTrendBulletin(): Promise<TrendBulletin | null> {
  if (trendCache !== undefined) return trendCache;
  try {
    const parsed = JSON.parse(await fs.readFile(TREND_BULLETIN_FILE, 'utf-8')) as TrendBulletin;
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.trends)) {
      trendCache = normalizeTrendBulletinResponse(parsed, {
        platformScope: parsed.platformScope ?? 'both',
        nicheFocus: parsed.nicheFocus ?? 'ahşap puzzle',
        sources: Array.isArray(parsed.sources) ? parsed.sources : [],
      });
      return trendCache;
    }
  } catch {
    // None yet
  }
  trendCache = null;
  return null;
}

async function persistTrendBulletin(bulletin: TrendBulletin): Promise<void> {
  trendCache = bulletin;
  await writeAtomicJson(TREND_BULLETIN_FILE, bulletin);
}

async function readLatestAlgorithmAlert(): Promise<EtsyAlgorithmAlertPayload | null> {
  if (alertCache !== undefined) return alertCache;
  try {
    const parsed = JSON.parse(await fs.readFile(ALGORITHM_ALERT_FILE, 'utf-8')) as EtsyAlgorithmAlertPayload;
    alertCache = parsed && typeof parsed === 'object' && Array.isArray(parsed.signals) ? parsed : null;
    return alertCache;
  } catch {
    alertCache = null;
    return null;
  }
}

async function persistAlgorithmAlert(alert: EtsyAlgorithmAlertPayload): Promise<void> {
  alertCache = alert;
  await writeAtomicJson(ALGORITHM_ALERT_FILE, alert);
}

async function loadSkillHarnessState(): Promise<SkillHarnessState> {
  if (harnessCache) return harnessCache;
  try {
    harnessCache = sanitizeSkillHarnessState(JSON.parse(await fs.readFile(SKILL_HARNESS_FILE, 'utf-8')));
    return harnessCache;
  } catch {
    const initial = createDefaultSkillHarnessState();
    await persistSkillHarnessState(initial);
    return initial;
  }
}

async function persistSkillHarnessState(state: SkillHarnessState): Promise<void> {
  harnessCache = state;
  await writeAtomicJson(SKILL_HARNESS_FILE, state);
}

let experimentLabCache: ExperimentLabState | null = null;

async function loadExperimentLabState(): Promise<ExperimentLabState> {
  if (experimentLabCache) return experimentLabCache;
  try {
    experimentLabCache = sanitizeExperimentLabState(
      JSON.parse(await fs.readFile(EXPERIMENT_LAB_FILE, 'utf-8'))
    );
    return experimentLabCache;
  } catch {
    const initial = createInitialExperimentLabState();
    await persistExperimentLabState(initial);
    return initial;
  }
}

async function persistExperimentLabState(state: ExperimentLabState): Promise<void> {
  experimentLabCache = state;
  await writeAtomicJson(EXPERIMENT_LAB_FILE, state);
}

function generateNextProjectId(projects: StudioProject[]): string {
  let maxNum = 0;
  for (const p of projects) {
    const m = /^PRJ-(\d+)$/.exec(p.id);
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `PRJ-${String(maxNum + 1).padStart(3, '0')}`;
}

function resolveConfinedUploadPath(filename: string): string | null {
  if (!isValidUploadFilename(filename)) return null;
  const target = path.resolve(UPLOADS_DIR, filename);
  return target.startsWith(UPLOADS_DIR + path.sep) ? target : null;
}

async function removeUploadFileSafe(filename: string | undefined | null): Promise<void> {
  const target = filename ? resolveConfinedUploadPath(filename) : null;
  if (!target) return;
  try { await fs.unlink(target); } catch { /* already removed */ }
}

async function readProjectImage(
  project: StudioProject,
  skipDemo = true
): Promise<{ mimeType: string; data: string } | null> {
  const photo = project.productPhoto;
  if (!photo || (skipDemo && photo.url === '__DEMO_BOTANICAL_PHOTO__')) return null;
  const target = resolveConfinedUploadPath(photo.filename);
  if (!target) return null;
  try {
    return { mimeType: photo.mimeType, data: (await fs.readFile(target)).toString('base64') };
  } catch {
    return null;
  }
}

// --- Unified AI Provider & Resilient Gemini Invocation ---
function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: 45_000, headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseGeminiJson(rawText: string): unknown {
  const cleaned = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first >= 0 && last > first) return JSON.parse(cleaned.slice(first, last + 1));
    throw new SyntaxError('Malformed JSON response from AI');
  }
}

const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms));
const modelHealthTracker = createModelHealthTracker(45_000);

async function callWithFallback<T>(
  runner: (modelName: string) => Promise<T>,
  maxAttempts = 4
): Promise<{ model: string; value: T }> {
  const aiConfig = await loadAiProviderConfig(DATA_DIR);
  const plan = buildResilientAttemptPlan(
    aiConfig.geminiPrimaryModel || PRIMARY_MODEL,
    aiConfig.geminiFallbackModel || FALLBACK_MODEL,
    maxAttempts,
    Date.now(),
    modelHealthTracker
  );
  let lastErr: unknown = null;

  for (let i = 0; i < plan.length; i += 1) {
    const modelName = plan[i];
    if (i > 0) await sleepMs(computeJitteredBackoffDelayMs(i - 1, { baseDelayMs: 900, maxDelayMs: 4500 }));
    try {
      const value = await runner(modelName);
      modelHealthTracker.markSuccess(modelName);
      return { model: modelName, value };
    } catch (err) {
      if (!isTransientGeminiError(err)) throw err;
      modelHealthTracker.markTransientFailure(modelName);
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('Gemini request failed after resilient retries');
}

class MissingAiKeyError extends Error {
  status = 503;
  constructor(msg = 'Gemini API anahtarı yapılandırılmamış. Ayarlar panelinden sağlayıcı seçebilir veya Masaüstü Köprüsünü kullanabilirsiniz.') {
    super(msg);
  }
}

async function runStructuredJsonAi<T>(opts: {
  systemInstruction: string;
  userPrompt: string;
  schema: unknown;
  image?: { mimeType: string; data: string } | null;
  extraMediaParts?: Array<{ inlineData: { mimeType: string; data: string } }>;
  timeoutMs?: number;
  fallbackTimeoutMs?: number;
  thinkingLevel?: ThinkingLevel;
  fallbackThinkingLevel?: ThinkingLevel;
  parse: (parsedJson: unknown, modelName: string) => T;
}): Promise<{ model: string; value: T }> {
  const aiConfig = await loadAiProviderConfig(DATA_DIR);
  if (aiConfig.activeProvider !== 'gemini') {
    const ext = await invokeNonGeminiStructuredAi({
      config: aiConfig,
      systemInstruction: opts.systemInstruction,
      userPrompt: opts.userPrompt,
      image: opts.image ?? opts.extraMediaParts?.[0]?.inlineData ?? null,
    });
    return { model: ext.model, value: opts.parse(parseGeminiJson(ext.rawText), ext.model) };
  }

  const ai = createGeminiClient();
  if (!ai) throw new MissingAiKeyError();

  const textParts = [{ text: opts.userPrompt }];
  const inlineParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
  if (opts.image) inlineParts.push({ inlineData: opts.image });
  if (opts.extraMediaParts?.length) inlineParts.push(...opts.extraMediaParts);
  const mediaParts = inlineParts.length ? [...inlineParts, ...textParts] : textParts;

  const invoke = async (modelName: string, useMedia: boolean) => {
    const isFallback = modelName === (aiConfig.geminiFallbackModel || FALLBACK_MODEL);
    const timeout = isFallback ? (opts.fallbackTimeoutMs ?? opts.timeoutMs ?? 24_000) : (opts.timeoutMs ?? 24_000);
    const thinking = isFallback
      ? (opts.fallbackThinkingLevel ?? opts.thinkingLevel ?? ThinkingLevel.LOW)
      : (opts.thinkingLevel ?? ThinkingLevel.LOW);
    const response = await ai.models.generateContent({
      model: modelName,
      contents: { parts: useMedia ? mediaParts : textParts },
      config: {
        abortSignal: AbortSignal.timeout(timeout),
        systemInstruction: opts.systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: opts.schema,
        thinkingConfig: { thinkingLevel: thinking },
      },
    });
    const rawText = (response.text ?? '').trim();
    if (!rawText) throw new SyntaxError('Empty AI response');
    return opts.parse(parseGeminiJson(rawText), modelName);
  };

  return callWithFallback(async (modelName) => {
    try {
      return await invoke(modelName, inlineParts.length > 0);
    } catch (err) {
      if (inlineParts.length > 0 && extractApiErrorStatus(err) === 400) return await invoke(modelName, false);
      throw err;
    }
  });
}

async function fetchPublicVideoMetadata(validated: {
  normalizedUrl: string;
  provider: 'youtube' | 'tiktok' | 'instagram';
  youtubeId: string | null;
}): Promise<{ title: string; author: string; captions: TranscriptSegment[] }> {
  let title = '';
  let author = '';
  let captions: TranscriptSegment[] = [];

  try {
    const oembedUrl =
      validated.provider === 'youtube'
        ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(validated.normalizedUrl)}`
        : validated.provider === 'tiktok'
        ? `https://www.tiktok.com/oembed?url=${encodeURIComponent(validated.normalizedUrl)}`
        : null;

    if (oembedUrl) {
      const r = await fetch(oembedUrl, {
        signal: AbortSignal.timeout(5_500),
        headers: { 'User-Agent': 'ParcaStrateji-VideoXray/1.0', Accept: 'application/json' },
      });
      if (r.ok) {
        const data = (await r.json()) as { title?: unknown; author_name?: unknown };
        if (typeof data.title === 'string') title = data.title.trim().slice(0, 180);
        if (typeof data.author_name === 'string') author = data.author_name.trim().slice(0, 80);
      }
    }
  } catch {
    // Public oEmbed is best-effort enrichment
  }

  if (validated.provider === 'youtube' && validated.youtubeId && /^[A-Za-z0-9_-]{11}$/.test(validated.youtubeId)) {
    for (const lang of ['tr', 'en']) {
      try {
        const capUrl = `https://video.google.com/timedtext?v=${validated.youtubeId}&lang=${lang}`;
        const r = await fetch(capUrl, {
          signal: AbortSignal.timeout(4_500),
          headers: { 'User-Agent': 'ParcaStrateji-VideoXray/1.0', Accept: 'application/xml, text/xml' },
        });
        if (!r.ok) continue;
        const xml = (await r.text()).slice(0, 140_000);
        const parsed = parseYoutubeCaptionXml(xml, 40);
        if (parsed.length > 0) {
          captions = parsed;
          break;
        }
      } catch {
        // Ignore caption fetch timeouts
      }
    }
  }

  return { title, author, captions };
}

async function transcribeUploadedAudioIfGemini(audioBase64: string, mimeType: string): Promise<string> {
  const aiConfig = await loadAiProviderConfig(DATA_DIR);
  if (aiConfig.activeProvider !== 'gemini') return '';
  const ai = createGeminiClient();
  if (!ai) return '';
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          { inlineData: { mimeType, data: audioBase64 } },
          { text: 'Transcribe this short video audio accurately in its spoken language. Include approximate timestamps like [00:03] if speech is present. If there is only ASMR/music/ambient sound without speech, briefly note that in one short line.' },
        ],
      },
      config: { abortSignal: AbortSignal.timeout(25_000) },
    });
    return (response.text ?? '').trim().slice(0, 3_500);
  } catch {
    return '';
  }
}

function sendGeminiError(res: express.Response, err: unknown, ctx: string) {
  if (err instanceof MissingAiKeyError) {
    res.status(503).json({ error: err.message });
    return;
  }
  const status = extractApiErrorStatus(err);
  const message = err instanceof Error ? err.message : '';
  const name = err instanceof Error ? err.name : '';

  if (isTransientGeminiError(err)) {
    console.log(`[${ctx}] deferred due to ${formatRetryTelemetry(err)}`);
  } else {
    console.error(`[${ctx}] error:`, { status, name, message: message.slice(0, 240) });
  }

  if (name === 'TimeoutError' || name === 'AbortError' || /timeout|aborted/i.test(message)) {
    res.status(504).json({ error: 'AI yanıtı zaman aşımına uğradı. Lütfen birkaç saniye sonra tekrar deneyin.', retryable: true });
  } else if (status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(message)) {
    res.status(403).json({ error: 'API anahtarı doğrulanamadı. Lütfen Ayarlar panelinden veya .env dosyasından kontrol edin.' });
  } else if (status === 400) {
    res.status(400).json({ error: 'İstek görsel veya metin formatı nedeniyle işlenemedi. Lütfen tekrar deneyin.' });
  } else if (status === 429 || /RESOURCE_EXHAUSTED/i.test(message)) {
    res.status(429).json({ error: 'İstek kotası geçici olarak doldu. Birkaç saniye bekleyip tekrar deneyin.', retryable: true });
  } else if (status === 503 || /UNAVAILABLE|high demand/i.test(message)) {
    res.status(503).json({ error: 'AI modeli şu an geçici olarak yoğun. Birkaç saniye sonra tekrar deneyin.', retryable: true });
  } else {
    res.status(500).json({ error: message && /Masaüstü|CLI|OPENAI|ANTHROPIC/i.test(message) ? message : 'AI işlemi sırasında bir sunucu hatası oluştu.' });
  }
}

async function fetchRssBatch(urls: string[], maxPerFeed: number, timeoutMs: number, ua: string): Promise<WebSearchSnippet[]> {
  const settled = await Promise.allSettled(
    urls.map(async (url) => {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'User-Agent': ua, Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8' },
      });
      return res.ok ? parseRssSearchItems(await res.text(), maxPerFeed) : ([] as WebSearchSnippet[]);
    })
  );
  return settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

async function fetchLiveTrendSignals(req: { platformScope: TrendPlatformScope; nicheFocus: string }) {
  const { newsQueries, autocompleteQueries } = buildLiveTrendSearchQueries(req);
  const [rawSnippets, suggestSettled] = await Promise.all([
    fetchRssBatch(
      newsQueries.map((q) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`),
      5, 3_500, 'Mozilla/5.0 (compatible; ParcaStratejiTrendBot/1.0)'
    ),
    Promise.allSettled(
      autocompleteQueries.map(async (q) => {
        const res = await fetch(`https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(q)}`, {
          signal: AbortSignal.timeout(2_500),
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ParcaStratejiTrendBot/1.0)', Accept: 'application/json' },
        });
        if (!res.ok) return [] as string[];
        const payload = (await res.json()) as unknown;
        return Array.isArray(payload) && Array.isArray(payload[1])
          ? payload[1].map((item) => String(item ?? '').trim()).filter((s) => Boolean(s) && !/\breddit\b/i.test(s)).slice(0, 6)
          : [];
      })
    ),
  ]);

  const seen = new Set<string>();
  const buyerQueries: string[] = [];
  for (const r of suggestSettled) {
    if (r.status !== 'fulfilled') continue;
    for (const q of r.value) {
      const key = q.toLowerCase();
      if (!seen.has(key) && buyerQueries.length < 14) {
        seen.add(key);
        buyerQueries.push(q);
      }
    }
  }
  return { snippets: filterRelevantTrendSources(rawSnippets).slice(0, 10), buyerQueries };
}

async function fetchLiveEtsyAlgorithmWebSignals(): Promise<WebSearchSnippet[]> {
  const raw = await fetchRssBatch(
    [
      `https://www.bing.com/search?q=${encodeURIComponent('Etsy search algorithm update 2026 ranking factors SEO')}&format=rss`,
      `https://www.bing.com/search?q=${encodeURIComponent('Etsy SEO titles tags update 2026 seller handbook')}&format=rss`,
      `https://news.google.com/rss/search?q=${encodeURIComponent('Etsy search algorithm ranking update 2026')}&hl=en-US&gl=US&ceid=US:en`,
    ],
    4, 4_500, 'Mozilla/5.0 (compatible; ParcaStratejiAlgoBot/1.0)'
  );
  const seen = new Set<string>();
  return raw.filter((item) => (seen.has(item.uri) ? false : (seen.add(item.uri), true))).slice(0, 8);
}

async function runGroundedOrRssSynthesis<T>(opts: {
  ai: GoogleGenAI;
  schema: unknown;
  systemInstruction: string;
  stage1Prompt: string;
  stage1TimeoutMs: number;
  stage1Parse: (parsed: unknown, chunks: unknown) => T | null;
  stage2BuildPrompt: () => Promise<{ prompt: string; sources: Array<{ title: string; uri: string }> }>;
  stage2Parse: (parsed: unknown, sources: Array<{ title: string; uri: string }>) => T | null;
  logTag: string;
  throwOnStage1NonTransient?: boolean;
}): Promise<{ model: string; value: T; lastTransientErr: unknown }> {
  let lastTransientErr: unknown = null;

  if (!modelHealthTracker.isCoolingDown(PRIMARY_MODEL)) {
    try {
      const response = await opts.ai.models.generateContent({
        model: PRIMARY_MODEL,
        contents: opts.stage1Prompt,
        config: {
          abortSignal: AbortSignal.timeout(opts.stage1TimeoutMs),
          systemInstruction: opts.systemInstruction,
          tools: [{ googleSearch: {} }],
          responseMimeType: 'application/json',
          responseSchema: opts.schema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const rawText = (response.text ?? '').trim();
      if (!rawText) throw new SyntaxError('Empty grounded response');
      const parsed = opts.stage1Parse(
        parseGeminiJson(rawText),
        response.candidates?.[0]?.groundingMetadata?.groundingChunks
      );
      if (!parsed) throw new SyntaxError('Grounded response returned empty results');
      modelHealthTracker.markSuccess(PRIMARY_MODEL);
      return { model: PRIMARY_MODEL, value: parsed, lastTransientErr: null };
    } catch (err) {
      const transient = isTransientGeminiError(err);
      if (transient) {
        modelHealthTracker.markTransientFailure(PRIMARY_MODEL);
        lastTransientErr = err;
      } else if (opts.throwOnStage1NonTransient) {
        throw err;
      }
      console.log(`[${opts.logTag}] stage1 switched to RSS synthesis (${formatRetryTelemetry(err)})`);
    }
  }

  const { prompt: stage2Prompt, sources } = await opts.stage2BuildPrompt();
  const attemptCount = areAllModelsCoolingDown([PRIMARY_MODEL, FALLBACK_MODEL], modelHealthTracker) ? 2 : 4;
  const plan = buildResilientAttemptPlan(FALLBACK_MODEL, PRIMARY_MODEL, attemptCount, Date.now(), modelHealthTracker);

  for (let i = 0; i < plan.length; i += 1) {
    const modelName = plan[i];
    if (i > 0 || lastTransientErr) {
      await sleepMs(computeJitteredBackoffDelayMs(i, { baseDelayMs: 900, maxDelayMs: 4500 }));
    }
    try {
      const response = await opts.ai.models.generateContent({
        model: modelName,
        contents: stage2Prompt,
        config: {
          abortSignal: AbortSignal.timeout(15_000),
          systemInstruction: opts.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: opts.schema,
          thinkingConfig: { thinkingLevel: modelName === FALLBACK_MODEL ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW },
        },
      });
      const rawText = (response.text ?? '').trim();
      if (!rawText) throw new SyntaxError('Empty RSS synthesis');
      const parsed = opts.stage2Parse(parseGeminiJson(rawText), sources);
      if (!parsed) throw new SyntaxError('RSS synthesis returned empty results');
      modelHealthTracker.markSuccess(modelName);
      return { model: modelName, value: parsed, lastTransientErr: null };
    } catch (err) {
      if (!isTransientGeminiError(err)) throw err;
      modelHealthTracker.markTransientFailure(modelName);
      lastTransientErr = err;
    }
  }
  throw lastTransientErr ?? new Error(`${opts.logTag} synthesis failed`);
}

// Helper to validate projectId and locate project in cache/disk
async function findProjectOrRespond(
  id: string,
  res: express.Response
): Promise<{ projects: StudioProject[]; idx: number; project: StudioProject } | null> {
  if (!isValidProjectId(id)) {
    res.status(400).json({ error: 'Geçersiz proje kimliği.' });
    return null;
  }
  const projects = await loadProjects();
  const idx = projects.findIndex((p) => p.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Proje bulunamadı.' });
    return null;
  }
  return { projects, idx, project: projects[idx] };
}

async function saveProjectAt(projects: StudioProject[], idx: number, updated: StudioProject): Promise<StudioProject> {
  const next = [...projects];
  next[idx] = updated;
  await persistProjects(next);
  return updated;
}

const bodyObj = (req: express.Request): Record<string, unknown> =>
  req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  // --- Server Efficiency Cache Diagnostics ---
  app.get('/api/cache/stats', (_req, res) => {
    res.json({ stats: serverEfficiencyCache.getStats() });
  });

  app.post('/api/cache/clear', (req, res) => {
    if (!isRequestAuthenticated(req)) {
      return void res.status(401).json({ error: 'Önbelleği temizlemek için yönetici girişi yapın.' });
    }
    serverEfficiencyCache.clear();
    res.json({ ok: true, stats: serverEfficiencyCache.getStats() });
  });

  // --- Video X-Ray (Retention, Hook & Audio Diagnostics) ---
  app.post('/api/video-xray/analyze', async (req, res) => {
    const body = bodyObj(req);
    const inputMode: VideoXrayInputMode =
      body.inputMode === 'upload' || body.inputMode === 'url' ? body.inputMode : 'notes';
    const platform: VideoXrayPlatform =
      body.platform === 'tiktok' || body.platform === 'youtube_shorts' || body.platform === 'etsy_listing'
        ? body.platform
        : 'instagram_reels';
    const depth: VideoXrayDepth =
      body.depth === 'quick' || body.depth === 'brutal' ? body.depth : 'detailed';
    const forceRefresh = Boolean(body.forceRefresh);
    const creatorNotes = typeof body.creatorNotes === 'string' ? body.creatorNotes.trim().slice(0, 2400) : '';
    const requestedDuration = Math.max(5, Math.min(300, Math.round(Number(body.durationSec) || 24)));
    const sourceLabelRaw = typeof body.sourceLabel === 'string' ? body.sourceLabel.trim().slice(0, 120) : '';

    // Validate frames (up to 8 JPEGs)
    const rawFrames = Array.isArray(body.frames) ? body.frames.slice(0, 8) : [];
    const frames: Array<{ timestampSec: number; base64: string }> = [];
    for (const f of rawFrames) {
      if (!f || typeof f !== 'object') continue;
      const obj = f as Record<string, unknown>;
      const dataUrl = typeof obj.dataUrl === 'string' ? obj.dataUrl : '';
      const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!match || match[2].length > 550_000) continue;
      frames.push({
        timestampSec: Math.max(0, Math.min(300, Number(obj.timestampSec) || 0)),
        base64: match[2],
      });
    }

    // Optional extracted 16kHz mono WAV audio
    const audioBase64 =
      typeof body.audioBase64 === 'string' &&
      body.audioBase64.length > 100 &&
      body.audioBase64.length <= 4_300_000 &&
      /^[A-Za-z0-9+/=]+$/.test(body.audioBase64)
        ? body.audioBase64
        : null;
    const audioMimeType = body.audioMimeType === 'audio/wav' ? 'audio/wav' : 'audio/wav';

    // Validate mode-specific requirements
    let validatedUrl: { normalizedUrl: string; provider: 'youtube' | 'tiktok' | 'instagram'; youtubeId: string | null } | null = null;
    if (inputMode === 'url') {
      const check = validateExternalVideoUrl(typeof body.videoUrl === 'string' ? body.videoUrl : '');
      if (!check.ok) return void res.status(400).json({ error: check.error });
      validatedUrl = { normalizedUrl: check.normalizedUrl, provider: check.provider, youtubeId: check.youtubeId };
    } else if (inputMode === 'upload') {
      if (frames.length === 0 && !creatorNotes) {
        return void res.status(400).json({ error: 'Video dosyasından kare çıkarılamadı. Lütfen MP4/MOV/WebM yükleyin veya kısa not ekleyin.' });
      }
    } else if (!creatorNotes && !(body.projectContext && typeof body.projectContext === 'object')) {
      return void res.status(400).json({ error: 'Analiz için video fikri, kanca veya çekim notu girin.' });
    }

    const projectCtx =
      body.projectContext && typeof body.projectContext === 'object'
        ? (body.projectContext as Record<string, unknown>)
        : {};
    const projectTitle = typeof projectCtx.title === 'string' ? projectCtx.title.trim().slice(0, 140) : '';
    const projectHook = typeof projectCtx.hook === 'string' ? projectCtx.hook.trim().slice(0, 260) : '';
    const projectConcept = typeof projectCtx.concept === 'string' ? projectCtx.concept.trim().slice(0, 500) : '';
    const calibration =
      body.calibration && typeof body.calibration === 'object'
        ? (body.calibration as ChannelCalibrationSummary)
        : null;

    const frameSignature = frames.map((f) => `${f.timestampSec}:${f.base64.slice(0, 32)}:${f.base64.length}`);
    const cacheKey = {
      inputMode,
      platform,
      depth,
      url: validatedUrl?.normalizedUrl ?? '',
      creatorNotes,
      requestedDuration,
      projectTitle,
      projectHook,
      frameSignature,
      hasAudio: Boolean(audioBase64),
      audioSig: audioBase64 ? `${audioBase64.slice(0, 24)}:${audioBase64.length}` : '',
      calSamples: calibration?.sampleCount ?? 0,
    };

    try {
      const cached = await serverEfficiencyCache.runCached(
        'video-xray',
        cacheKey,
        async () => {
          const [publicMeta, spokenTranscriptText] = await Promise.all([
            validatedUrl ? fetchPublicVideoMetadata(validatedUrl) : Promise.resolve({ title: '', author: '', captions: [] as TranscriptSegment[] }),
            audioBase64 ? transcribeUploadedAudioIfGemini(audioBase64, audioMimeType) : Promise.resolve(''),
          ]);

          const effectiveSourceLabel =
            sourceLabelRaw ||
            publicMeta.title ||
            validatedUrl?.normalizedUrl ||
            projectTitle ||
            'Kısa Video Taslağı';

          const depthInstruction =
            depth === 'brutal'
              ? '1M+ izlenme ve yüksek Etsy dönüşümü hedefleyen acımasız bir kısa video kurgu yönetmeni gibi değerlendir; ilk 1.5 saniyedeki en ufak durağanlığı bile affetme.'
              : depth === 'quick'
              ? 'Hızlı, pratik ve doğrudan uygulanabilir en kritik 3 kurgu hamlesini öne çıkar.'
              : 'Saniye saniye izleyici tutma eğrisi, ilk 3 saniye kancası, ses/ASMR ritmi ve somut kurgu düzeltmeleri üret.';

          const systemInstruction = [
            'Sen Etsy ahşap/tasarım ürün mağazaları için kısa video (Reels, TikTok, Shorts, Etsy Vitrin) izleyici tutma (retention) ve kurgu teşhis uzmanısın.',
            'Tüm alanları yalın, anlaşılır ve eyleme dönük TÜRKÇE yaz.',
            depthInstruction,
            'retentionCurve 0. saniyede 100 ile başlamalı ve video süresi boyunca gerçekçi azalan/tutunan 5-8 nokta içermelidir.',
            'dropOffIssues dizisinde en az 2, en fazla 5 somut zaman damgalı kurgu/ses sorunu ve doğrudan uygulanabilir çözüm (concreteFix) ver.',
            'recommendedHook tek satır, vurucu ve hemen projeye uygulanabilir bir ilk 2 saniye açılış cümlesi olmalıdır.',
          ].join(' ');

          const promptLines = [
            `Hedef Platform: ${VIDEO_XRAY_PLATFORM_LABELS[platform]}`,
            `Analiz Modu: ${VIDEO_XRAY_DEPTH_LABELS[depth].label}`,
            `Kaynak Türü: ${inputMode === 'upload' ? 'Yüklenen Video Kareleri + Ses' : inputMode === 'url' ? 'Herkese Açık Video Bağlantısı' : 'Proje Taslağı / Senaryo'}`,
            `Tahmini Süre: ${requestedDuration} saniye`,
            `Kaynak Başlığı: ${effectiveSourceLabel}`,
            validatedUrl ? `Video URL: ${validatedUrl.normalizedUrl}` : '',
            publicMeta.author ? `Kanal / Yaratıcı: ${publicMeta.author}` : '',
            projectTitle ? `Aktif Ürün Başlığı: ${projectTitle}` : '',
            projectHook ? `Mevcut Kanca: ${projectHook}` : '',
            projectConcept ? `Ürün Konsepti: ${projectConcept}` : '',
            creatorNotes ? `İçerik Üreticisi Notu / Senaryo:\n${creatorNotes}` : '',
            frames.length > 0
              ? `Ekli Görsel Kare Zaman Damgaları: ${frames.map((f) => `${f.timestampSec}s`).join(', ')}`
              : '',
            spokenTranscriptText ? `Videodan Çıkarılan Ses/Konuşma Transkripti:\n${spokenTranscriptText}` : '',
            publicMeta.captions.length > 0
              ? `YouTube Altyazı Parçaları:\n${publicMeta.captions.slice(0, 20).map((c) => `[${c.timestampSec}s] ${c.text}`).join('\n')}`
              : '',
            calibration && calibration.sampleCount > 0
              ? `Kanal Kalibrasyonu (${calibration.sampleCount} gerçek video): Ortalama ${calibration.avgViews} izlenme, %${calibration.avgHold3sPct} 3sn tutma, %${calibration.avgCompletionPct} tamamlanma. Not: ${calibration.calibrationNote}`
              : '',
          ].filter(Boolean);

          const extraMediaParts = frames.map((f) => ({
            inlineData: { mimeType: 'image/jpeg', data: f.base64 },
          }));

          const { model, value: report } = await runStructuredJsonAi({
            systemInstruction,
            userPrompt: promptLines.join('\n\n'),
            schema: VIDEO_XRAY_SCHEMA,
            extraMediaParts,
            timeoutMs: 42_000,
            fallbackTimeoutMs: 36_000,
            thinkingLevel: depth === 'quick' ? ThinkingLevel.LOW : ThinkingLevel.MEDIUM,
            fallbackThinkingLevel: ThinkingLevel.LOW,
            parse: (json) =>
              normalizeVideoXrayReport(json, {
                inputMode,
                platform,
                depth,
                sourceLabel: effectiveSourceLabel,
                durationSec: requestedDuration,
                fallbackTranscript: publicMeta.captions,
              }),
          });

          return { model, report };
        },
        { ttlMs: 20 * 60 * 1000, bypassCache: forceRefresh }
      );

      res.json({
        model: cached.value.model,
        report: cached.value.report,
        cacheHit: cached.cacheHit,
        coalesced: cached.coalesced,
        elapsedMs: cached.elapsedMs,
      });
    } catch (err) {
      sendGeminiError(res, err, 'video-xray');
    }
  });

  // --- AI Provider Settings, Admin Auth & Desktop Bridge Routes ---
  app.get('/api/settings/status', async (req, res) => {
    try {
      const [auth, config, localCli] = await Promise.all([
        getSettingsAuthStatus(DATA_DIR, req),
        loadAiProviderConfig(DATA_DIR),
        detectLocalClis(req.query.refresh === '1'),
      ]);
      res.json({ auth, config, envReadiness: getProviderEnvReadiness(), localCli });
    } catch {
      res.status(500).json({ error: 'Ayarlar durumu okunamadı.' });
    }
  });

  app.post('/api/settings/auth/claim', async (req, res) => {
    const pwd = typeof bodyObj(req).password === 'string' ? (bodyObj(req).password as string) : '';
    const r = await claimFirstRunAdminPassword(DATA_DIR, pwd);
    if (!r.ok) return void res.status(r.status).json({ error: r.error });
    res.status(201).json({ token: r.token });
  });

  app.post('/api/settings/auth/login', async (req, res) => {
    const pwd = typeof bodyObj(req).password === 'string' ? (bodyObj(req).password as string) : '';
    const r = await verifyAdminLogin(DATA_DIR, pwd);
    if (!r.ok) return void res.status(r.status).json({ error: r.error });
    res.json({ token: r.token });
  });

  app.post('/api/settings/auth/logout', (req, res) => {
    revokeSessionToken(req);
    res.json({ ok: true });
  });

  app.patch('/api/settings/config', async (req, res) => {
    if (!isRequestAuthenticated(req)) return void res.status(401).json({ error: 'Ayarları değiştirmek için yönetici girişi yapın.' });
    try {
      const current = await loadAiProviderConfig(DATA_DIR);
      const saved = await persistAiProviderConfig(DATA_DIR, sanitizeAiProviderConfig({ ...current, ...bodyObj(req) }, current));
      res.json({ config: saved, envReadiness: getProviderEnvReadiness() });
    } catch {
      res.status(500).json({ error: 'AI sağlayıcı ayarları kaydedilemedi.' });
    }
  });

  app.post('/api/settings/test', async (req, res) => {
    if (!isRequestAuthenticated(req)) return void res.status(401).json({ error: 'Bağlantı testi için yönetici girişi yapın.' });
    try {
      const current = await loadAiProviderConfig(DATA_DIR);
      res.json(await testProviderReadiness(sanitizeAiProviderConfig({ ...current, ...bodyObj(req) }, current)));
    } catch {
      res.status(500).json({ ok: false, provider: 'unknown', message: 'Bağlantı testi başarısız.' });
    }
  });

  app.post('/api/projects/:id/bridge/apply', async (req, res) => {
    const body = bodyObj(req);
    if (!isValidDesktopBridgeTask(body.task)) return void res.status(400).json({ error: 'Geçersiz masaüstü köprü görevi.' });
    const rawReply = typeof body.rawReply === 'string' ? body.rawReply : '';
    if (!rawReply.trim() || rawReply.length > 60_000) {
      return void res.status(400).json({ error: 'Lütfen masaüstü uygulamasından kopyaladığınız geçerli JSON yanıtını yapıştırın.' });
    }
    let parsed: unknown;
    try {
      parsed = extractJsonFromBridgeReply(rawReply);
    } catch (e) {
      return void res.status(400).json({ error: e instanceof Error ? e.message : 'Yapıştırılan yanıt geçerli JSON formatında değil.' });
    }
    try {
      const ctx = await findProjectOrRespond(req.params.id, res);
      if (!ctx) return;
      const now = new Date().toISOString();

      if (body.task === 'etsy_seo') {
        const analysis = normalizeEtsySeoResponse(parsed);
        const updated = await saveProjectAt(ctx.projects, ctx.idx, { ...ctx.project, etsySeo: analysis, updatedAt: now });
        return void res.json({ task: 'etsy_seo', project: updated, summary: `Etsy SEO uygulandı (${analysis.tags.length} etiket · ${(analysis.listingTitle ?? '').length}/140 karakter başlık).` });
      }
      if (body.task === 'hooks') {
        const hooks = normalizeAiHooksResponse(parsed, { puzzleType: isValidPuzzleHookType(body.puzzleType) ? body.puzzleType : 'landscape', language: 'tr' });
        if (!hooks.length) return void res.status(400).json({ error: 'JSON içinde geçerli "hooks" dizisi bulunamadı.' });
        const updated = await saveProjectAt(ctx.projects, ctx.idx, { ...ctx.project, hook: hooks[0].headline, updatedAt: now });
        return void res.json({ task: 'hooks', project: updated, hooks, summary: `${hooks.length} kanca ayrıştırıldı ve 1. kanca aktif projeye uygulandı.` });
      }
      const mutation = applyDirectorChatResponse(ctx.project, parsed);
      const bridgeMsg: DirectorMessage = {
        id: `msg-bridge-${Date.now()}`, role: 'director', text: mutation.reply,
        appliedChanges: mutation.appliedChanges.length ? mutation.appliedChanges : ['Masaüstü AI köprüsünden uygulandı'],
        createdAt: now,
      };
      const updated = await saveProjectAt(ctx.projects, ctx.idx, {
        ...mutation.nextProject, messages: [...ctx.project.messages, bridgeMsg].slice(-40), updatedAt: now,
      });
      res.json({ task: 'director_revision', project: updated, summary: `Yönetmen revizyonu uygulandı (${bridgeMsg.appliedChanges.join(', ')}).` });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Masaüstü yanıtı projeye uygulanamadı.' });
    }
  });

  // --- Safe Static Serving for Uploaded Product Photos ---
  app.get('/api/uploads/:filename', async (req, res) => {
    const target = resolveConfinedUploadPath(req.params.filename);
    if (!target) return void res.status(400).json({ error: 'Geçersiz dosya adı.' });
    try {
      const buf = await fs.readFile(target);
      const ext = path.extname(target).toLowerCase();
      res.setHeader('Content-Type', ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(buf);
    } catch {
      res.status(404).json({ error: 'Görsel bulunamadı.' });
    }
  });

  // --- Studio Projects CRUD ---
  app.get('/api/projects', async (_req, res) => {
    try {
      const projects = await loadProjects();
      res.json({ projects: [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) });
    } catch (err) {
      console.error('[projects-list] error:', err);
      res.status(500).json({ error: 'Projeler yüklenemedi.' });
    }
  });

  app.post('/api/projects', async (req, res) => {
    const validated = validateCreateProjectInput(req.body);
    if (!validated.ok) return void res.status(400).json({ error: validated.error });
    try {
      const projects = await loadProjects();
      const now = new Date().toISOString();
      const rawBody = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const seededScenes = Array.isArray(rawBody.scenes)
        ? (rawBody.scenes as StudioProject['scenes']).slice(0, 12).map((s, idx) => ({
            id: typeof s?.id === 'string' && s.id.trim() ? s.id.trim() : `sc-${idx + 1}`,
            title: String(s?.title ?? `Sahne ${idx + 1}`).slice(0, 120),
            durationSec: Math.max(2, Math.min(30, Number(s?.durationSec) || 6)),
            cameraAngle: s?.cameraAngle ?? 'macro_closeup',
            visualNote: String(s?.visualNote ?? '').slice(0, 400),
            imagePrompt: String(s?.imagePrompt ?? '').slice(0, 1200),
            motionPrompt: String(s?.motionPrompt ?? '').slice(0, 1200),
            audioCue: String(s?.audioCue ?? '').slice(0, 260),
          }))
        : [];
      const seededSeo =
        rawBody.etsySeo && typeof rawBody.etsySeo === 'object' && Array.isArray((rawBody.etsySeo as { tags?: unknown }).tags)
          ? (rawBody.etsySeo as StudioProject['etsySeo'])
          : null;
      const seededBlueprints =
        rawBody.platformBlueprints && typeof rawBody.platformBlueprints === 'object'
          ? (rawBody.platformBlueprints as StudioProject['platformBlueprints'])
          : {};
      const seededRoas =
        rawBody.roasData && typeof rawBody.roasData === 'object'
          ? sanitizeProjectRoasData(rawBody.roasData)
          : undefined;
      const project: StudioProject = {
        id: generateNextProjectId(projects),
        title: validated.data.title,
        targetEngine: validated.data.targetEngine,
        aspectRatio: validated.data.aspectRatio,
        concept: validated.data.concept,
        hook: validated.data.hook,
        visualAnchor: validated.data.visualAnchor,
        voiceProfile: validated.data.voiceProfile,
        negativePrompt: 'warped edges, melting texture, extra fingers, flickering shadows, text artifacts, sudden jump cuts',
        sourceTrendTitle: validated.data.sourceTrendTitle,
        productPhoto: null,
        scenes: seededScenes,
        messages: [{
          id: `msg-${Date.now()}`, role: 'director',
          text: validated.data.sourceTrendTitle
            ? `"${validated.data.sourceTrendTitle}" trendi baz alınarak yeni proje açıldı. İstersen hemen ürün fotoğrafını yükle veya "30 sn Akışı Kur" düğmesine bas; sahneleri ve I2V promptlarını birlikte oluşturalım.`
            : seededScenes.length > 0 || seededSeo
            ? 'Şablon verileri (Etsy 13 etiket, sahne promptları ve kâr hedefi) projeye yüklendi. Şimdi ürün fotoğrafını ekleyip platform çekim incillerini oluşturabilirsin.'
            : 'Yeni proje hazır. Ürün fotoğrafını soldan yükleyebilir ya da bana ürününü ve hissini tek cümleyle anlatabilirsin; sağdaki sahne ve prompt paketini anında kuracağım.',
          appliedChanges: [validated.data.sourceTrendTitle ? 'Trend verisi projeye işlendi' : seededSeo ? 'Hazır ürün şablonu yüklendi' : 'Yeni çalışma alanı açıldı'],
          createdAt: now,
        }],
        etsySeo: seededSeo,
        ...(seededRoas ? { roasData: seededRoas } : {}),
        trendTips: Array.isArray(rawBody.trendTips) ? sanitizeTrendTips(rawBody.trendTips) : [],
        platformBlueprints: seededBlueprints,
        createdAt: now,
        updatedAt: now,
      };
      await persistProjects([project, ...projects]);
      res.status(201).json({ project });
    } catch (err) {
      console.error('[projects-create] error:', err);
      res.status(500).json({ error: 'Yeni proje oluşturulamadı.' });
    }
  });

  app.post('/api/projects/:id/duplicate', async (req, res) => {
    try {
      const ctx = await findProjectOrRespond(req.params.id, res);
      if (!ctx) return;
      const now = new Date().toISOString();
      const copyTitle = `${ctx.project.title.replace(/\s*\(Kopya\)\s*$/i, '').slice(0, 130)} (Kopya)`;
      const cloned: StudioProject = {
        ...JSON.parse(JSON.stringify(ctx.project)),
        id: generateNextProjectId(ctx.projects),
        title: copyTitle,
        createdAt: now,
        updatedAt: now,
      };
      await persistProjects([cloned, ...ctx.projects]);
      res.status(201).json({ project: cloned });
    } catch (err) {
      console.error('[projects-duplicate] error:', err);
      res.status(500).json({ error: 'Proje kopyalanamadı.' });
    }
  });

  app.patch('/api/projects/:id', async (req, res) => {
    const validated = validateUpdateProjectInput(req.body);
    if (!validated.ok) return void res.status(400).json({ error: validated.error });
    try {
      const ctx = await findProjectOrRespond(req.params.id, res);
      if (!ctx) return;
      const updated = await saveProjectAt(ctx.projects, ctx.idx, { ...ctx.project, ...validated.data, updatedAt: new Date().toISOString() });
      res.json({ project: updated });
    } catch (err) {
      console.error('[projects-patch] error:', err);
      res.status(500).json({ error: 'Proje güncellenemedi.' });
    }
  });

  app.delete('/api/projects/:id', async (req, res) => {
    try {
      const ctx = await findProjectOrRespond(req.params.id, res);
      if (!ctx) return;
      await persistProjects(ctx.projects.filter((p) => p.id !== req.params.id));
      await removeUploadFileSafe(ctx.project.productPhoto?.filename);
      res.json({ deletedId: req.params.id });
    } catch (err) {
      console.error('[projects-delete] error:', err);
      res.status(500).json({ error: 'Proje silinemedi.' });
    }
  });

  // --- Multimodal Product Photo Upload & Vision Analysis ---
  app.post('/api/projects/:id/product-image', async (req, res) => {
    const validated = validateProductPhotoUpload(req.body);
    if (!validated.ok) return void res.status(400).json({ error: validated.error });
    try {
      const ctx = await findProjectOrRespond(req.params.id, res);
      if (!ctx) return;
      await fs.mkdir(UPLOADS_DIR, { recursive: true });
      const filename = `${req.params.id.toLowerCase()}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${validated.data.extension}`;
      const targetPath = resolveConfinedUploadPath(filename);
      if (!targetPath) return void res.status(500).json({ error: 'Dosya yolu doğrulanamadı.' });
      await fs.writeFile(targetPath, validated.data.buffer);
      await removeUploadFileSafe(ctx.project.productPhoto?.filename);

      let analysis = {
        analysisSummary: 'Ürün fotoğrafı projeye bağlandı.',
        materialNotes: 'Doğal yüzey dokusu',
        lightingMood: 'Stüdyo gün ışığı',
        palette: [] as string[],
        visualAnchor: '',
      };
      try {
        const resAi = await runStructuredJsonAi({
          systemInstruction: buildPhotoAnalysisSystemInstruction(),
          userPrompt: buildPhotoAnalysisUserPrompt(ctx.project.title),
          schema: PHOTO_ANALYSIS_SCHEMA,
          image: { mimeType: validated.data.mimeType, data: validated.data.base64 },
          timeoutMs: 40_000,
          parse: (j) => normalizePhotoAnalysisResponse(j),
        });
        analysis = resAi.value;
      } catch (visionErr) {
        if (!(visionErr instanceof MissingAiKeyError)) console.error('[product-image-vision] warning:', visionErr);
      }

      const now = new Date().toISOString();
      const updated = await saveProjectAt(ctx.projects, ctx.idx, {
        ...ctx.project,
        visualAnchor: analysis.visualAnchor || ctx.project.visualAnchor,
        productPhoto: {
          filename, url: `/api/uploads/${filename}`, mimeType: validated.data.mimeType,
          analysisSummary: analysis.analysisSummary, palette: analysis.palette,
          lightingMood: analysis.lightingMood, materialNotes: analysis.materialNotes, uploadedAt: now,
        },
        messages: [...ctx.project.messages, {
          id: `msg-photo-${Date.now()}`, role: 'director' as const,
          text: `Ürün fotoğrafını inceledim: ${analysis.analysisSummary} Renk ve doku karakterini projenin Görsel Stil Çapasına ekledim. Şimdi "30 sn Akışı Kur" diyerek tüm sahneleri bu gerçek ürüne göre kurgulayabiliriz.`,
          appliedChanges: ['Ürün fotoğrafı analiz edildi', 'Görsel Stil Çapası güncellendi'],
          createdAt: now,
        }].slice(-40),
        updatedAt: now,
      });
      res.json({ project: updated });
    } catch (err) {
      console.error('[product-image-upload] error:', err);
      res.status(500).json({ error: 'Ürün fotoğrafı yüklenemedi.' });
    }
  });

  app.delete('/api/projects/:id/product-image', async (req, res) => {
    try {
      const ctx = await findProjectOrRespond(req.params.id, res);
      if (!ctx) return;
      await removeUploadFileSafe(ctx.project.productPhoto?.filename);
      const updated = await saveProjectAt(ctx.projects, ctx.idx, { ...ctx.project, productPhoto: null, updatedAt: new Date().toISOString() });
      res.json({ project: updated });
    } catch (err) {
      console.error('[product-image-delete] error:', err);
      res.status(500).json({ error: 'Ürün fotoğrafı kaldırılamadı.' });
    }
  });

  // --- Conversational Editorial Director Bot ---
  app.post('/api/projects/:id/chat', async (req, res) => {
    const validated = validateChatMessageInput(req.body);
    if (!validated.ok) return void res.status(400).json({ error: validated.error });
    try {
      const ctx = await findProjectOrRespond(req.params.id, res);
      if (!ctx) return;
      const image = await readProjectImage(ctx.project, false);
      const { model, value: mutation } = await runStructuredJsonAi({
        systemInstruction: buildDirectorChatSystemInstruction(ctx.project.voiceProfile, validated.data.message),
        userPrompt: buildDirectorChatUserPrompt(ctx.project, validated.data.message),
        schema: DIRECTOR_CHAT_SCHEMA,
        image,
        timeoutMs: 34_000,
        thinkingLevel: ThinkingLevel.MEDIUM,
        fallbackThinkingLevel: ThinkingLevel.MINIMAL,
        parse: (j) => applyDirectorChatResponse(ctx.project, j),
      });

      const nowMs = Date.now();
      const botTs = new Date(nowMs + 1).toISOString();
      const updated = await saveProjectAt(ctx.projects, ctx.idx, {
        ...mutation.nextProject,
        messages: [
          ...ctx.project.messages,
          { id: `msg-u-${nowMs}`, role: 'user' as const, text: validated.data.message, appliedChanges: [], createdAt: new Date(nowMs).toISOString() },
          { id: `msg-d-${nowMs + 1}`, role: 'director' as const, text: mutation.reply, appliedChanges: mutation.appliedChanges, createdAt: botTs },
        ].slice(-40),
        updatedAt: botTs,
      });
      res.json({ model, project: updated, updatedFields: mutation.updatedFields, appliedChanges: mutation.appliedChanges });
    } catch (err) {
      sendGeminiError(res, err, 'director-chat');
    }
  });

  // --- Etsy 13-Tag SEO Analyzer ---
  app.post('/api/projects/:id/etsy-seo', async (req, res) => {
    try {
      const ctx = await findProjectOrRespond(req.params.id, res);
      if (!ctx) return;
      const body = bodyObj(req);
      const focusNote = typeof body.focusNote === 'string' ? body.focusNote.trim().slice(0, 320) : '';
      const forceRefresh = Boolean(body.forceRefresh);
      const cached = await serverEfficiencyCache.runCached(
        'etsy-seo',
        {
          id: ctx.project.id,
          title: ctx.project.title,
          concept: ctx.project.concept,
          hook: ctx.project.hook,
          visualAnchor: ctx.project.visualAnchor,
          focusNote,
          voiceProfile: ctx.project.voiceProfile,
        },
        () =>
          runStructuredJsonAi({
            systemInstruction: buildEtsySeoSystemInstruction(ctx.project.voiceProfile),
            userPrompt: buildEtsySeoUserPrompt(ctx.project, focusNote),
            schema: ETSY_SEO_SCHEMA,
            timeoutMs: 22_000,
            parse: (j) => normalizeEtsySeoResponse(j),
          }),
        { ttlMs: 15 * 60 * 1000, bypassCache: forceRefresh }
      );
      const { model, value: analysis } = cached.value;
      const updated = await saveProjectAt(ctx.projects, ctx.idx, { ...ctx.project, etsySeo: analysis, updatedAt: new Date().toISOString() });
      res.json({ model, project: updated, analysis, cacheHit: cached.cacheHit, elapsedMs: cached.elapsedMs });
    } catch (err) {
      sendGeminiError(res, err, 'etsy-seo');
    }
  });

  // --- AI-Powered Viral Pinterest/TikTok Hook Generator ---
  app.post('/api/projects/:id/hooks', async (req, res) => {
    const body = bodyObj(req);
    const puzzleType = isValidPuzzleHookType(body.puzzleType) ? body.puzzleType : 'gradient';
    const language = body.language === 'tr' ? 'tr' : 'en';
    const customFocus = typeof body.customFocus === 'string' ? body.customFocus.trim().slice(0, 120) : '';
    const forceRefresh = Boolean(body.forceRefresh);
    try {
      const ctx = await findProjectOrRespond(req.params.id, res);
      if (!ctx) return;
      const cached = await serverEfficiencyCache.runCached(
        'hooks',
        {
          id: ctx.project.id,
          title: ctx.project.title,
          concept: ctx.project.concept,
          puzzleType,
          language,
          customFocus,
          photo: ctx.project.productPhoto?.filename ?? '',
          voiceProfile: ctx.project.voiceProfile,
        },
        async () => {
          const image = await readProjectImage(ctx.project, true);
          return runStructuredJsonAi({
            systemInstruction: buildAiHookSystemInstruction({ language, voiceProfile: ctx.project.voiceProfile }),
            userPrompt: buildAiHookUserPrompt({
              puzzleType, language, productTitle: ctx.project.title, concept: ctx.project.concept, customFocus,
              materialNotes: ctx.project.productPhoto?.materialNotes, lightingMood: ctx.project.productPhoto?.lightingMood,
            }),
            schema: HOOK_GENERATOR_SCHEMA,
            image,
            timeoutMs: 18_000,
            parse: (j) => {
              const parsed = normalizeAiHooksResponse(j, { puzzleType, language });
              if (parsed.length < 3) throw new SyntaxError('Incomplete hook generator response');
              return parsed;
            },
          });
        },
        { ttlMs: 15 * 60 * 1000, bypassCache: forceRefresh }
      );
      const { model, value: hooks } = cached.value;
      res.json({ model, hooks, source: 'ai', cacheHit: cached.cacheHit, elapsedMs: cached.elapsedMs });
    } catch (err) {
      sendGeminiError(res, err, 'hook-generator');
    }
  });

  // --- Platform Production Bible Generator ---
  app.post('/api/projects/:id/platforms/:platformId/generate', async (req, res) => {
    const { id, platformId } = req.params;
    if (!isValidPlatformId(platformId)) return void res.status(400).json({ error: 'Geçersiz platform kimliği.' });
    const body = bodyObj(req);
    const customBrief = typeof body.customBrief === 'string' ? body.customBrief.trim().slice(0, 600) : '';
    const forceRefresh = Boolean(body.forceRefresh);
    try {
      const ctx = await findProjectOrRespond(id, res);
      if (!ctx) return;
      const cached = await serverEfficiencyCache.runCached(
        'platform-blueprint',
        {
          id: ctx.project.id,
          platformId,
          title: ctx.project.title,
          concept: ctx.project.concept,
          hook: ctx.project.hook,
          visualAnchor: ctx.project.visualAnchor,
          customBrief,
          photo: ctx.project.productPhoto?.filename ?? '',
          voiceProfile: ctx.project.voiceProfile,
        },
        async () => {
          const image = await readProjectImage(ctx.project, true);
          return runStructuredJsonAi({
            systemInstruction: buildPlatformBlueprintSystemInstruction(platformId, ctx.project.voiceProfile, customBrief),
            userPrompt: buildPlatformBlueprintUserPrompt(ctx.project, platformId, customBrief),
            schema: PLATFORM_BLUEPRINT_SCHEMA,
            image,
            timeoutMs: 45_000,
            thinkingLevel: ThinkingLevel.MEDIUM,
            fallbackThinkingLevel: ThinkingLevel.LOW,
            parse: (j) => normalizePlatformBlueprintResponse(j, platformId, ctx.project.title),
          });
        },
        { ttlMs: 20 * 60 * 1000, bypassCache: forceRefresh }
      );
      const { model, value: blueprint } = cached.value;
      const updated = await saveProjectAt(ctx.projects, ctx.idx, {
        ...ctx.project,
        platformBlueprints: { ...(ctx.project.platformBlueprints ?? {}), [platformId]: blueprint },
        updatedAt: new Date().toISOString(),
      });
      res.json({ model, project: updated, blueprint, cacheHit: cached.cacheHit, elapsedMs: cached.elapsedMs });
    } catch (err) {
      sendGeminiError(res, err, 'platform-blueprint');
    }
  });

  // --- Skill Harness Management & Sandbox Endpoints ---
  app.get('/api/skill-harness', async (_req, res) => {
    try { res.json({ harness: await loadSkillHarnessState() }); }
    catch { res.status(500).json({ error: 'Skill Harness durumu okunamadı.' }); }
  });

  app.post('/api/skill-harness/prune', async (req, res) => {
    try {
      const current = await loadSkillHarnessState();
      const body = bodyObj(req);
      const cleanIds = Array.isArray(body.ruleIds)
        ? body.ruleIds.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, 64)).filter(Boolean).slice(0, 24)
        : [];
      const maxRaw = Number(body.maxActivePerSkill);
      const maxActivePerSkill = Number.isFinite(maxRaw) && maxRaw >= 2 && maxRaw <= 6 ? Math.round(maxRaw) : undefined;
      const r = cleanIds.length ? pruneSelectedRules(current, cleanIds) : pruneSkillHarnessState(current, { maxActivePerSkill, trigger: 'manual' });
      await persistSkillHarnessState(r.nextState);
      res.json({ harness: r.nextState, prunedCount: r.prunedRules.length, savedChars: r.savedChars, prunedRules: r.prunedRules, insight: r.insight });
    } catch {
      res.status(500).json({ error: 'Kurallar budanırken bir hata oluştu.' });
    }
  });

  app.post('/api/skill-harness/feedback', async (req, res) => {
    const body = bodyObj(req);
    if (!isValidSubAgentId(body.skillId)) return void res.status(400).json({ error: 'Geçersiz skill kimliği.' });
    const rating = body.rating === 'up' ? 'up' : body.rating === 'down' ? 'down' : undefined;
    const customRule = typeof body.customRule === 'string' ? body.customRule.trim().slice(0, 180) : '';
    if (!rating && customRule.length < 8) return void res.status(400).json({ error: 'Geçerli bir değerlendirme veya en az 8 karakterlik kural girin.' });
    try {
      const updated = applyUserSkillFeedback(await loadSkillHarnessState(), { skillId: body.skillId, rating, customRule });
      await persistSkillHarnessState(updated);
      res.json({ harness: updated });
    } catch {
      res.status(500).json({ error: 'Geri bildirim kaydedilemedi.' });
    }
  });

  app.post('/api/skill-harness/rules/:ruleId/restore', async (req, res) => {
    const ruleId = String(req.params.ruleId ?? '').trim().slice(0, 64);
    if (!ruleId) return void res.status(400).json({ error: 'Geçersiz kural kimliği.' });
    try {
      const updated = restorePrunedRule(await loadSkillHarnessState(), ruleId);
      await persistSkillHarnessState(updated);
      res.json({ harness: updated });
    } catch {
      res.status(500).json({ error: 'Kural geri yüklenemedi.' });
    }
  });

  app.post('/api/skill-harness/rules', async (req, res) => {
    const body = bodyObj(req);
    const skillId = typeof body.skillId === 'string' ? body.skillId.trim() : '';
    if (!isValidSubAgentId(skillId)) return void res.status(400).json({ error: 'Geçersiz Studio Sub-Agent departmanı.' });
    const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim().slice(0, 220) : '';
    if (text.length < 8) return void res.status(400).json({ error: 'Kural metni en az 8 karakter olmalıdır.' });
    try {
      const { nextState, createdRule } = commitSandboxNewRule(await loadSkillHarnessState(), {
        skillId, text,
        weight: Number.isFinite(Number(body.weight)) ? Number(body.weight) : undefined,
        sandboxScore: Number.isFinite(Number(body.sandboxScore)) ? Number(body.sandboxScore) : undefined,
        templateTitle: typeof body.templateTitle === 'string' ? body.templateTitle.trim().slice(0, 100) : undefined,
      });
      if (!createdRule) return void res.status(400).json({ error: 'Yeni kural oluşturulamadı.' });
      await persistSkillHarnessState(nextState);
      res.status(201).json({ harness: nextState, createdRule });
    } catch {
      res.status(500).json({ error: 'Yeni kural kaydedilirken bir hata oluştu.' });
    }
  });

  app.put('/api/skill-harness/rules/:ruleId', async (req, res) => {
    const ruleId = String(req.params.ruleId ?? '').trim().slice(0, 64);
    if (!ruleId) return void res.status(400).json({ error: 'Geçersiz kural kimliği.' });
    const body = bodyObj(req);
    const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim().slice(0, 220) : '';
    if (text.length < 8) return void res.status(400).json({ error: 'Kural metni en az 8 karakter olmalıdır.' });
    try {
      const { nextState, updatedRule } = commitSandboxRuleUpdate(await loadSkillHarnessState(), {
        ruleId, text,
        weight: Number.isFinite(Number(body.weight)) ? Number(body.weight) : undefined,
        sandboxScore: Number.isFinite(Number(body.sandboxScore)) ? Number(body.sandboxScore) : undefined,
      });
      if (!updatedRule) return void res.status(404).json({ error: 'Düzenlenecek kural bulunamadı.' });
      await persistSkillHarnessState(nextState);
      res.json({ harness: nextState, updatedRule });
    } catch {
      res.status(500).json({ error: 'Kural güncellenirken bir hata oluştu.' });
    }
  });

  app.post('/api/projects/:id/scenes/:sceneId/skills/sandbox-preview', async (req, res) => {
    const { id, sceneId } = req.params;
    if (!sceneId || sceneId.length > 48) return void res.status(400).json({ error: 'Geçersiz sahne kimliği.' });
    const body = bodyObj(req);
    const mode = body.mode === 'create' ? 'create' : 'edit';
    const ruleId = typeof body.ruleId === 'string' ? body.ruleId.trim().slice(0, 64) : '';
    const requestedSkillId = typeof body.skillId === 'string' ? body.skillId.trim() : '';
    const draftText = typeof body.draftText === 'string' ? body.draftText.replace(/\s+/g, ' ').trim().slice(0, 220) : '';
    const draftWeight = Number.isFinite(Number(body.draftWeight)) ? Number(body.draftWeight) : undefined;
    if (draftText.length < 8) return void res.status(400).json({ error: 'En az 8 karakterlik geçerli bir kural taslağı girin.' });
    if (mode === 'edit' && !ruleId) return void res.status(400).json({ error: 'Düzenlenecek kural kimliği eksik.' });
    if (mode === 'create' && !isValidSubAgentId(requestedSkillId)) return void res.status(400).json({ error: 'Yeni kural için geçerli bir departman seçin.' });

    try {
      const [ctx, harnessState] = await Promise.all([findProjectOrRespond(id, res), loadSkillHarnessState()]);
      if (!ctx) return;
      const targetScene = ctx.project.scenes.find((s) => s.id === sceneId);
      if (!targetScene) return void res.status(404).json({ error: 'Sahne bulunamadı.' });

      let agentId: import('./src/utils/studioSubAgents.ts').StudioSubAgentId;
      let sandboxHarness: SkillHarnessState;
      let analysis: ReturnType<typeof analyzeSandboxRuleDraft>;
      if (mode === 'create') {
        agentId = requestedSkillId as import('./src/utils/studioSubAgents.ts').StudioSubAgentId;
        sandboxHarness = buildSandboxNewRuleHarnessState(harnessState, { skillId: agentId, draftText, draftWeight });
        analysis = analyzeSandboxNewRuleDraft(harnessState, { skillId: agentId, draftText, draftWeight });
      } else {
        const targetRule = harnessState.rules.find((r) => r.id === ruleId);
        if (!targetRule) return void res.status(404).json({ error: 'Sandbox kuralı bulunamadı.' });
        agentId = targetRule.skillId;
        sandboxHarness = buildSandboxHarnessState(harnessState, { ruleId, draftText, draftWeight });
        analysis = analyzeSandboxRuleDraft(harnessState, { ruleId, draftText, draftWeight });
      }

      const existingPipeline = targetScene.studioPipeline;
      const effectiveTheme = existingPipeline?.themeBrief || targetScene.visualNote || targetScene.title;
      const sceneForPrompt = {
        ...targetScene,
        studioPipeline: { themeBrief: effectiveTheme, agents: { ...(existingPipeline?.agents ?? {}) }, masterPack: existingPipeline?.masterPack ?? null, updatedAt: new Date().toISOString() },
      };
      const mounted = buildUnifiedSkillEngineSystemInstruction([agentId], sandboxHarness, ctx.project.voiceProfile, draftText);
      const { model, value } = await runStructuredJsonAi({
        systemInstruction: `${mounted.instruction}\n\n${buildSubAgentSystemInstruction(agentId, ctx.project.voiceProfile, draftText)}`,
        userPrompt: buildSubAgentUserPrompt(ctx.project, sceneForPrompt, agentId, `SANDBOX ÖNİZLEME ODAĞI: Güncellenen kuralı ("${draftText}") çıktıda net ve ölçülebilir şekilde uygula.`),
        schema: agentId === 'master_prompt' ? MASTER_PROMPT_SUBAGENT_SCHEMA : STUDIO_SUBAGENT_SCHEMA,
        timeoutMs: 14_000,
        fallbackTimeoutMs: 20_000,
        parse: (j, m) => normalizeSubAgentResponse(j, agentId, m),
      });

      const evaluation = evaluateSkillOutputWithHarness({
        mode: 'single_skill', sceneId, projectTitle: ctx.project.title, themeBrief: effectiveTheme,
        outputs: { [agentId]: value.agentOutput }, masterPack: value.masterPack ?? null,
        injectedRuleCount: mounted.injectedRuleIds.length, activePromptChars: mounted.promptChars,
      });
      res.json({ model, skillId: agentId, sandboxOutput: value.agentOutput, sandboxMasterPack: value.masterPack ?? null, evaluation, analysis, baselineOutput: existingPipeline?.agents?.[agentId] ?? null });
    } catch (err) {
      sendGeminiError(res, err, 'skills-sandbox-preview');
    }
  });

  app.post('/api/projects/:id/scenes/:sceneId/skills/run-bundle', async (req, res) => {
    const { id, sceneId } = req.params;
    if (!sceneId || sceneId.length > 48) return void res.status(400).json({ error: 'Geçersiz sahne kimliği.' });
    const body = bodyObj(req);
    const themeBrief = typeof body.themeBrief === 'string' ? body.themeBrief.trim().slice(0, 240) : '';
    const directorNote = typeof body.directorNote === 'string' ? body.directorNote.trim().slice(0, 420) : '';

    try {
      const [ctx, harnessState] = await Promise.all([findProjectOrRespond(id, res), loadSkillHarnessState()]);
      if (!ctx) return;
      const sceneIdx = ctx.project.scenes.findIndex((s) => s.id === sceneId);
      if (sceneIdx === -1) return void res.status(404).json({ error: 'Sahne bulunamadı.' });
      const targetScene = ctx.project.scenes[sceneIdx];
      const effectiveTheme = themeBrief || targetScene.studioPipeline?.themeBrief || targetScene.visualNote || targetScene.title;
      const mounted = buildUnifiedSkillEngineSystemInstruction(STUDIO_SUBAGENT_CATALOG.map((m) => m.id), harnessState, ctx.project.voiceProfile, directorNote);
      const image = await readProjectImage(ctx.project, true);

      const { model, value } = await runStructuredJsonAi({
        systemInstruction: mounted.instruction,
        userPrompt: buildUnifiedBundleUserPrompt(ctx.project, targetScene, effectiveTheme, directorNote),
        schema: UNIFIED_SKILL_BUNDLE_SCHEMA,
        image,
        timeoutMs: 18_000,
        fallbackTimeoutMs: 24_000,
        parse: (j, m) => normalizeUnifiedBundleResponse(j, effectiveTheme, m),
      });

      const evaluation = evaluateSkillOutputWithHarness({
        mode: 'unified_bundle', sceneId, projectTitle: ctx.project.title, themeBrief: effectiveTheme,
        outputs: value.agents, masterPack: value.masterPack,
        injectedRuleCount: mounted.injectedRuleIds.length, activePromptChars: mounted.promptChars,
      });
      const { nextState: nextHarness, autoPrunedCount, learnedAdded } = recordHarnessRunAndLearn(harnessState, evaluation, mounted.injectedRuleIds);

      const nextScenes = [...ctx.project.scenes];
      nextScenes[sceneIdx] = {
        ...targetScene,
        imagePrompt: value.masterPack.firstFramePrompt,
        motionPrompt: value.masterPack.videoMotionPrompt,
        audioCue: value.masterPack.audioPrompt.slice(0, 320),
        studioPipeline: value.pipeline,
      };
      const updated: StudioProject = { ...ctx.project, scenes: nextScenes, updatedAt: new Date().toISOString() };
      const nextProjects = [...ctx.projects];
      nextProjects[ctx.idx] = updated;
      await Promise.all([persistProjects(nextProjects), persistSkillHarnessState(nextHarness)]);
      res.json({ model, project: updated, evaluation, harness: nextHarness, autoPrunedCount, learnedAdded });
    } catch (err) {
      sendGeminiError(res, err, 'skills-run-bundle');
    }
  });

  const handleSingleSkillRun: express.RequestHandler = async (req, res) => {
    const { id, sceneId, agentId } = req.params;
    if (!sceneId || sceneId.length > 48) return void res.status(400).json({ error: 'Geçersiz sahne kimliği.' });
    if (!isValidSubAgentId(agentId)) return void res.status(400).json({ error: 'Geçersiz uzman skill kimliği.' });
    const body = bodyObj(req);
    const themeBrief = typeof body.themeBrief === 'string' ? body.themeBrief.trim().slice(0, 240) : '';
    const directorNote = typeof body.directorNote === 'string' ? body.directorNote.trim().slice(0, 420) : '';

    try {
      const [ctx, harnessState] = await Promise.all([findProjectOrRespond(id, res), loadSkillHarnessState()]);
      if (!ctx) return;
      const sceneIdx = ctx.project.scenes.findIndex((s) => s.id === sceneId);
      if (sceneIdx === -1) return void res.status(404).json({ error: 'Sahne bulunamadı.' });
      const targetScene = ctx.project.scenes[sceneIdx];
      const existingPipeline = targetScene.studioPipeline;
      const effectiveTheme = themeBrief || existingPipeline?.themeBrief || targetScene.visualNote || targetScene.title;
      const sceneForPrompt = {
        ...targetScene,
        studioPipeline: { themeBrief: effectiveTheme, agents: { ...(existingPipeline?.agents ?? {}) }, masterPack: existingPipeline?.masterPack ?? null, updatedAt: new Date().toISOString() },
      };
      const mounted = buildUnifiedSkillEngineSystemInstruction([agentId], harnessState, ctx.project.voiceProfile, directorNote);
      const image = await readProjectImage(ctx.project, true);

      const { model, value } = await runStructuredJsonAi({
        systemInstruction: `${mounted.instruction}\n\n${buildSubAgentSystemInstruction(agentId, ctx.project.voiceProfile, directorNote)}`,
        userPrompt: buildSubAgentUserPrompt(ctx.project, sceneForPrompt, agentId, directorNote),
        schema: agentId === 'master_prompt' ? MASTER_PROMPT_SUBAGENT_SCHEMA : STUDIO_SUBAGENT_SCHEMA,
        image,
        timeoutMs: 16_000,
        fallbackTimeoutMs: 22_000,
        parse: (j, m) => normalizeSubAgentResponse(j, agentId, m),
      });

      const evaluation = evaluateSkillOutputWithHarness({
        mode: 'single_skill', sceneId, projectTitle: ctx.project.title, themeBrief: effectiveTheme,
        outputs: { [agentId]: value.agentOutput }, masterPack: value.masterPack ?? null,
        injectedRuleCount: mounted.injectedRuleIds.length, activePromptChars: mounted.promptChars,
      });
      const { nextState: nextHarness, autoPrunedCount, learnedAdded } = recordHarnessRunAndLearn(harnessState, evaluation, mounted.injectedRuleIds);

      const nextPipeline = {
        themeBrief: effectiveTheme,
        agents: { ...(existingPipeline?.agents ?? {}), [agentId]: value.agentOutput },
        masterPack: agentId === 'master_prompt' && value.masterPack ? value.masterPack : existingPipeline?.masterPack ?? null,
        updatedAt: new Date().toISOString(),
      };
      const nextScenes = [...ctx.project.scenes];
      nextScenes[sceneIdx] = {
        ...targetScene,
        ...(agentId === 'master_prompt' && value.masterPack
          ? { imagePrompt: value.masterPack.firstFramePrompt, motionPrompt: value.masterPack.videoMotionPrompt, audioCue: value.masterPack.audioPrompt.slice(0, 320) }
          : {}),
        studioPipeline: nextPipeline,
      };
      const updated: StudioProject = { ...ctx.project, scenes: nextScenes, updatedAt: new Date().toISOString() };
      const nextProjects = [...ctx.projects];
      nextProjects[ctx.idx] = updated;
      await Promise.all([persistProjects(nextProjects), persistSkillHarnessState(nextHarness)]);
      res.json({ model, project: updated, agentOutput: value.agentOutput, masterPack: nextPipeline.masterPack, evaluation, harness: nextHarness, autoPrunedCount, learnedAdded });
    } catch (err) {
      sendGeminiError(res, err, `skill-${agentId}`);
    }
  };

  app.post('/api/projects/:id/scenes/:sceneId/subagents/:agentId', handleSingleSkillRun);
  app.post('/api/projects/:id/scenes/:sceneId/skills/:agentId', handleSingleSkillRun);

  // --- Live Etsy & Pinterest Trend Radar ---
  app.get('/api/trends/latest', async (_req, res) => {
    try { res.json({ bulletin: await readLatestTrendBulletin() }); }
    catch { res.status(500).json({ error: 'Son trend bülteni okunamadı.' }); }
  });

  app.post('/api/trends/scan', async (req, res) => {
    const validated = validateTrendScanRequest(req.body);
    if (!validated.ok) return void res.status(400).json({ error: validated.error });
    const ai = createGeminiClient();
    if (!ai) return void res.status(503).json({ error: 'Gemini API anahtarı yapılandırılmamış. Lütfen Ayarlar panelini kontrol edin.' });
    const scanReq = validated.data;
    const forceRefresh = Boolean(bodyObj(req).forceRefresh);
    try {
      const cached = await serverEfficiencyCache.runCached(
        'trends-scan',
        scanReq,
        async () => {
          const liveSignalsPromise = fetchLiveTrendSignals(scanReq).catch(() => ({ snippets: [] as WebSearchSnippet[], buyerQueries: [] as string[] }));
          const resScan = await runGroundedOrRssSynthesis<TrendBulletin>({
            ai, schema: TREND_BULLETIN_SCHEMA, systemInstruction: buildTrendScanSystemInstruction(scanReq),
            stage1Prompt: buildTrendScanUserPrompt(scanReq), stage1TimeoutMs: 8_000, logTag: 'trends-scan',
            stage1Parse: (j, chunks) => {
              const p = normalizeTrendBulletinResponse(j, { platformScope: scanReq.platformScope, nicheFocus: scanReq.nicheFocus, sources: filterRelevantTrendSources(extractGroundingSources(chunks)) });
              return p.trends.length ? p : null;
            },
            stage2BuildPrompt: async () => {
              const { snippets, buyerQueries } = await liveSignalsPromise;
              return { prompt: buildTrendScanUserPromptWithWebSnippets(scanReq, snippets, buyerQueries), sources: snippets.map((s) => ({ title: s.title, uri: s.uri })) };
            },
            stage2Parse: (j, sources) => {
              const p = normalizeTrendBulletinResponse(j, { platformScope: scanReq.platformScope, nicheFocus: scanReq.nicheFocus, sources });
              return p.trends.length ? p : null;
            },
          });
          await persistTrendBulletin(resScan.value);
          return resScan;
        },
        { ttlMs: 10 * 60 * 1000, bypassCache: forceRefresh }
      );
      res.json({ model: cached.value.model, bulletin: cached.value.value, cacheHit: cached.cacheHit, elapsedMs: cached.elapsedMs });
    } catch (err) {
      sendGeminiError(res, err, 'trends-scan');
    }
  });

  // --- Real-Time 2026 Etsy Algorithm Alert Banner Endpoint ---
  app.get('/api/etsy-algorithm/alert', async (req, res) => {
    try {
      const cached = await readLatestAlgorithmAlert();
      const pid = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : '';
      res.json(cached ? { alert: cached, projectMatched: !pid || !cached.projectId || cached.projectId === pid } : { alert: null, projectMatched: false });
    } catch {
      res.status(500).json({ error: 'Algoritma uyarısı okunamadı.' });
    }
  });

  type AlgorithmAlertRunResult = { model: string; alert: EtsyAlgorithmAlertPayload; fromCache?: boolean; liveRefreshBusy?: boolean; warning?: string };
  const inFlightAlgorithmAlerts = new Map<string, Promise<AlgorithmAlertRunResult>>();

  app.post('/api/etsy-algorithm/alert', async (req, res) => {
    const ai = createGeminiClient();
    if (!ai) return void res.status(503).json({ error: 'Gemini API anahtarı yapılandırılmamış. Lütfen Ayarlar panelini kontrol edin.' });
    const body = bodyObj(req);
    const projectId = typeof body.projectId === 'string' && isValidProjectId(body.projectId.trim()) ? body.projectId.trim() : null;
    const title = String(body.title ?? '').trim().slice(0, 140) || 'Wooden Jigsaw Puzzle';
    const currentTags = Array.isArray(body.currentTags) ? body.currentTags.map((t) => String(t ?? '').trim().slice(0, 32)).filter(Boolean).slice(0, 13) : [];
    const promptInput = {
      title, concept: String(body.concept ?? '').trim().slice(0, 500),
      hook: String(body.hook ?? '').trim().slice(0, 260),
      visualAnchor: String(body.visualAnchor ?? '').trim().slice(0, 320), currentTags,
    };
    const inflightKey = projectId ?? title;

    if (Boolean(body.backgroundRefresh) && areAllModelsCoolingDown([PRIMARY_MODEL, FALLBACK_MODEL], modelHealthTracker)) {
      const cached = await readLatestAlgorithmAlert();
      if (cached) {
        return void res.json({ model: 'cached', alert: cached, fromCache: true, liveRefreshBusy: true, warning: 'AI modeli şu an geçici olarak yoğun. Son gerçek canlı tarama verileri gösteriliyor; birkaç saniye sonra tekrar yenileyebilirsiniz.' });
      }
    }

    const existing = inFlightAlgorithmAlerts.get(inflightKey);
    if (existing) {
      try { res.json(await existing); } catch (err) { sendGeminiError(res, err, 'etsy-algorithm-alert'); }
      return;
    }

    const runPromise: Promise<AlgorithmAlertRunResult> = (async () => {
      const rssSignalsPromise = fetchLiveEtsyAlgorithmWebSignals().catch(() => [] as WebSearchSnippet[]);
      try {
        const { model, value: alert } = await runGroundedOrRssSynthesis<EtsyAlgorithmAlertPayload>({
          ai, schema: ETSY_ALGORITHM_ALERT_SCHEMA, systemInstruction: buildEtsyAlgorithmAlertSystemInstruction(),
          stage1Prompt: buildEtsyAlgorithmAlertUserPrompt(promptInput), stage1TimeoutMs: 10_000,
          logTag: 'etsy-algorithm-alert', throwOnStage1NonTransient: true,
          stage1Parse: (j, chunks) => {
            const p = normalizeEtsyAlgorithmAlertResponse(j, { projectId, fallbackTitle: title, currentTags, sourceMode: 'live_search', sources: extractGroundingSources(chunks) });
            return p.signals.length ? p : null;
          },
          stage2BuildPrompt: async () => {
            const snippets = await rssSignalsPromise;
            return { prompt: buildEtsyAlgorithmAlertUserPrompt(promptInput, snippets), sources: snippets.map((s) => ({ title: s.title, uri: s.uri })) };
          },
          stage2Parse: (j, sources) => {
            const p = normalizeEtsyAlgorithmAlertResponse(j, { projectId, fallbackTitle: title, currentTags, sourceMode: 'rss_synthesis', sources });
            return p.signals.length ? p : null;
          },
        });
        await persistAlgorithmAlert(alert);
        return { model, alert };
      } catch (err) {
        const cached = await readLatestAlgorithmAlert();
        if (cached && isTransientGeminiError(err)) {
          return { model: 'cached', alert: cached, fromCache: true, liveRefreshBusy: true, warning: 'AI modeli şu an geçici olarak yoğun. Son gerçek canlı tarama verileri gösteriliyor; birkaç saniye sonra tekrar yenileyebilirsiniz.' };
        }
        throw err;
      }
    })();

    inFlightAlgorithmAlerts.set(inflightKey, runPromise);
    try { res.json(await runPromise); }
    catch (err) { sendGeminiError(res, err, 'etsy-algorithm-alert'); }
    finally { inFlightAlgorithmAlerts.delete(inflightKey); }
  });

  // ── Colab Video Studio Bridge Proxy (FLUX 3 Klein & MiniMax H3) ──
  app.post('/api/colab/health', async (req, res) => {
    const body = bodyObj(req);
    const check = validateColabEndpointUrl(String(body.baseUrl ?? ''));
    if (!check.ok) return void res.status(400).json({ ok: false, error: check.error });

    const healthPath = normalizeEndpointPath(typeof body.healthEndpointPath === 'string' ? body.healthEndpointPath : '/health', '/health');
    const targetUrl = buildColabTargetUrl(check.normalizedBaseUrl, healthPath);
    const authToken = typeof body.authToken === 'string' ? body.authToken.trim().slice(0, 256) : '';
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);

    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const upstream = await fetch(targetUrl, { method: 'GET', headers, signal: controller.signal });
      const latencyMs = Date.now() - started;
      const rawText = await upstream.text();
      let details: Record<string, unknown> = {};
      try { details = JSON.parse(rawText); } catch { /* plain text health response */ }
      if (!upstream.ok) {
        return void res.status(502).json({
          ok: false,
          status: upstream.status,
          latencyMs,
          error: `Colab sunucusu HTTP ${upstream.status} döndürdü. Tünelin ve FastAPI hücresinin çalıştığını kontrol edin.`,
        });
      }
      return void res.json({
        ok: true,
        status: upstream.status,
        latencyMs,
        models: Array.isArray(details.models) ? details.models : ['flux-3-klein', 'minimax-h3'],
      });
    } catch (err) {
      const msg = err instanceof Error && err.name === 'AbortError'
        ? 'Colab sunucusuna bağlanırken zaman aşımı oldu (12 sn).'
        : 'Colab sunucusuna ulaşılamadı. Ngrok/Cloudflare tünel adresinin güncel olduğundan emin olun.';
      return void res.status(502).json({ ok: false, error: msg });
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/colab/generate', async (req, res) => {
    const body = bodyObj(req);
    const check = validateColabEndpointUrl(String(body.baseUrl ?? ''));
    if (!check.ok) return void res.status(400).json({ ok: false, error: check.error });

    const engine = body.engine === 'minimax_h3' ? 'minimax_h3' : 'flux3_klein';
    const mediaType: 'image' | 'video' = engine === 'minimax_h3' ? 'video' : 'image';
    const defaultPath = engine === 'minimax_h3' ? '/generate/minimax-h3' : '/generate/flux-klein';
    const endpointPath = normalizeEndpointPath(typeof body.endpointPath === 'string' ? body.endpointPath : defaultPath, defaultPath);
    const targetUrl = buildColabTargetUrl(check.normalizedBaseUrl, endpointPath);
    const authToken = typeof body.authToken === 'string' ? body.authToken.trim().slice(0, 256) : '';
    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};

    const started = Date.now();
    const controller = new AbortController();
    const timeoutMs = engine === 'minimax_h3' ? 180_000 : 90_000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const latencyMs = Date.now() - started;
      const rawText = await upstream.text();
      let parsed: unknown = null;
      try { parsed = JSON.parse(rawText); } catch { /* non-JSON */ }

      if (!upstream.ok) {
        const detail = parsed && typeof parsed === 'object' && 'detail' in parsed
          ? String((parsed as Record<string, unknown>).detail)
          : `Colab üretim hatası (HTTP ${upstream.status}).`;
        return void res.status(502).json({ ok: false, latencyMs, error: detail });
      }

      const extracted = extractColabMediaOutput(parsed, mediaType);
      if (!extracted) {
        return void res.status(502).json({
          ok: false,
          latencyMs,
          error: mediaType === 'video'
            ? 'Colab yanıtında video_url veya video_base64 alanı bulunamadı.'
            : 'Colab yanıtında image_url veya image_base64 alanı bulunamadı.',
        });
      }

      return void res.json({
        ok: true,
        engine,
        mediaType,
        mediaUrl: extracted.mediaUrl,
        seed: extracted.seed,
        latencyMs,
      });
    } catch (err) {
      const msg = err instanceof Error && err.name === 'AbortError'
        ? 'Colab GPU üretimi zaman aşımına uğradı. Notebook çıktısını kontrol edin.'
        : 'Colab Video Studio uç noktasına bağlanılamadı.';
      return void res.status(502).json({ ok: false, error: msg });
    } finally {
      clearTimeout(timer);
    }
  });

  // ── Experiment Lab (A/B Varyasyon, Bulgular/Prune & Kanıtlanmış Reçeteler) ──
  app.get('/api/experiment-lab', async (_req, res) => {
    try {
      const lab = await loadExperimentLabState();
      res.json({ lab });
    } catch (err) {
      console.error('[experiment-lab] GET error:', err);
      res.status(500).json({ error: 'Deney Lab verileri yüklenemedi.' });
    }
  });

  app.put('/api/experiment-lab/state', async (req, res) => {
    try {
      const body = bodyObj(req);
      const next = sanitizeExperimentLabState(body.lab ?? body);
      await persistExperimentLabState(next);
      res.json({ lab: next });
    } catch (err) {
      console.error('[experiment-lab] PUT error:', err);
      res.status(500).json({ error: 'Deney Lab durumu kaydedilemedi.' });
    }
  });

  app.post('/api/experiment-lab/run-ab', async (req, res) => {
    const body = bodyObj(req);
    const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
    const stageRaw = typeof body.stage === 'string' ? body.stage.trim() : 'planning';
    const stage: WorkflowStageId = WORKFLOW_STAGE_ORDER.includes(stageRaw as WorkflowStageId)
      ? (stageRaw as WorkflowStageId)
      : 'planning';
    const focusLabel =
      typeof body.focusLabel === 'string' && body.focusLabel.trim()
        ? body.focusLabel.trim().slice(0, 140)
        : 'Tema ve açılış varyasyon testi';

    const rawA = body.variantA && typeof body.variantA === 'object' ? (body.variantA as Record<string, unknown>) : {};
    const rawB = body.variantB && typeof body.variantB === 'object' ? (body.variantB as Record<string, unknown>) : {};

    const variantA = {
      label: String(rawA.label ?? 'Varyasyon A').trim().slice(0, 80) || 'Varyasyon A',
      theme: String(rawA.theme ?? '').trim().slice(0, 220),
      promptOrAngle: String(rawA.promptOrAngle ?? rawA.promptOrApproach ?? '').trim().slice(0, 1000),
      settingsNote: String(rawA.settingsNote ?? '').trim().slice(0, 220),
    };
    const variantB = {
      label: String(rawB.label ?? 'Varyasyon B').trim().slice(0, 80) || 'Varyasyon B',
      theme: String(rawB.theme ?? '').trim().slice(0, 220),
      promptOrAngle: String(rawB.promptOrAngle ?? rawB.promptOrApproach ?? '').trim().slice(0, 1000),
      settingsNote: String(rawB.settingsNote ?? '').trim().slice(0, 220),
    };

    if (!variantA.promptOrAngle || !variantB.promptOrAngle) {
      return void res.status(400).json({
        error: 'A/B deneyi için hem Varyasyon A hem de Varyasyon B yaklaşımını doldurun.',
      });
    }

    try {
      const projects = await loadProjects();
      const project =
        (projectId && projects.find((p) => p.id === projectId)) || projects[0] || null;
      if (!project) {
        return void res.status(404).json({ error: 'Aktif proje bulunamadı.' });
      }

      const { model, value: experiment } = await runStructuredJsonAi({
        systemInstruction: buildAbExperimentSystemInstruction(stage),
        userPrompt: buildAbExperimentUserPrompt({
          project,
          stage,
          focusLabel,
          variantA,
          variantB,
        }),
        schema: AB_EXPERIMENT_SCHEMA,
        timeoutMs: 28_000,
        thinkingLevel: ThinkingLevel.LOW,
        parse: (parsed) =>
          normalizeAbExperimentResponse({
            raw: parsed,
            project,
            stage,
            focusLabel,
            variantA,
            variantB,
          }),
      });

      const currentLab = await loadExperimentLabState();
      const updatedLab: ExperimentLabState = {
        ...currentLab,
        experiments: [experiment, ...currentLab.experiments].slice(0, 24),
        updatedAt: new Date().toISOString(),
      };
      await persistExperimentLabState(updatedLab);

      res.json({ model, experiment, lab: updatedLab });
    } catch (err) {
      sendGeminiError(res, err, 'experiment-lab-ab');
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use('/assets', express.static(path.join(distDir, 'assets'), { maxAge: '1y', immutable: true }));
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => { res.sendFile(path.join(distDir, 'index.html')); });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ParcaStrateji Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

