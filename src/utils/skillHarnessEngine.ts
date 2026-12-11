import type { StudioProject, StudioScene } from './studioEngine';
import { VIDEO_ENGINE_META } from './studioEngine';
import {
  MasterPromptPack, STUDIO_SUBAGENT_CATALOG, SceneStudioPipeline, StudioSubAgentId,
  SubAgentRunOutput, getSubAgentMeta, isValidSubAgentId, normalizeSubAgentResponse,
} from './studioSubAgents';
import {
  type ProjectVoiceProfile, buildVoiceDirectiveBlock, getVoiceTonePresetMeta, resolveProjectVoiceProfile,
} from './studioVoiceProfile';

export type SkillRuleOrigin = 'core' | 'learned' | 'user';
export type SkillRuleStatus = 'active' | 'pruned';

export interface SkillRule {
  id: string; skillId: StudioSubAgentId; text: string; origin: SkillRuleOrigin;
  weight: number; uses: number; passCount: number; avgScore: number;
  status: SkillRuleStatus; prunedReason?: string; createdAt: string; updatedAt: string;
}

export interface HarnessCheckResult { criterion: string; passed: boolean; score: number; note: string; }

export interface HarnessEvaluation {
  runId: string; mode: 'single_skill' | 'unified_bundle'; sceneId: string;
  skillsEvaluated: StudioSubAgentId[]; overallScore: number; checks: HarnessCheckResult[];
  learnedRule: { skillId: StudioSubAgentId; text: string } | null;
  injectedRuleCount: number; activePromptChars: number; evaluatedAt: string;
}

export interface SkillInsightRuleHighlight {
  ruleId: string; skillId: StudioSubAgentId; text: string;
  action: 'removed' | 'optimized' | 'restored'; reason: string;
}

export interface SkillInsightEvent {
  id: string; kind: 'prune' | 'prune_clean' | 'optimized' | 'restored';
  trigger: 'manual' | 'auto' | 'harness' | 'feedback'; summary: string;
  savedChars: number; efficiencyGainPct: number;
  affectedRules: SkillInsightRuleHighlight[]; createdAt: string;
}

export interface SkillHarnessState {
  version: number; rules: SkillRule[]; history: HarnessEvaluation[]; insights: SkillInsightEvent[];
  totalRuns: number; totalPruned: number; totalLearned: number; lastPrunedAt: string | null; updatedAt: string;
}

export interface PruneResult {
  nextState: SkillHarnessState;
  prunedRules: Array<{ id: string; skillId: StudioSubAgentId; text: string; reason: string }>;
  savedChars: number; insight: SkillInsightEvent;
}

export const MAX_ACTIVE_RULES_PER_SKILL = 4;
export const PRUNE_MIN_USES = 2;
export const PRUNE_SCORE_THRESHOLD = 72;
export const PRUNE_WEIGHT_THRESHOLD = 0.45;
export const DUPLICATE_JACCARD_THRESHOLD = 0.58;
export const PRUNE_ASSISTANT_SCORE_THRESHOLD = 78;
export const PRUNE_ASSISTANT_WEIGHT_THRESHOLD = 0.72;

const DEFAULT_CORE_RULES: Record<StudioSubAgentId, string[]> = {
  sanat_set: [
    'Lock physical product material texture, grain, and surface finish strictly to the uploaded photo without inventing plastic gloss.',
    'Keep prop layering minimal (max 2 supporting props) so the hero product silhouette stays dominant.',
    'Specify exact foreground, midground, and background surface planes for multi-shot continuity.',
  ],
  goruntu_kamera: [
    'Specify exact cinema focal length (mm), T-stop aperture, focal plane lock, and physical camera rig path.',
    'Use micro-dolly, slider, or macro push-in motion with zero handheld jitter or sudden zoom jumps.',
    'Respect the project aspect ratio (9:16 or 16:9) with clear headroom and safe margins for social overlays.',
  ],
  isik_renk: [
    'Define key-to-fill contrast ratio, Kelvin color temperature, and directional rim light to sculpt tactile edges.',
    'Preserve true product brand colors and skin/wood/leather tones without over-saturated neon casts.',
    'Control specular highlights on matte or brushed surfaces to avoid blown-out hotspots.',
  ],
  kurgu_hareket: [
    'Break the scene into explicit time-stamped micro-beats (0.0s-end) matching the exact scene duration.',
    'Enforce rigid-body physics: zero warped edges, zero melting surfaces, and natural hand kinematics.',
    'End each scene with a clean motion-match or visual anchor cut point for seamless transitions.',
  ],
  ses_foley: [
    'Design close-mic tactile foley synced to the exact physical contact beat (click, snap, brush, rustle).',
    'Balance subtle room tone and brief silence pockets to amplify ASMR clarity over heavy background music.',
    'Provide a concise English audio/foley generation prompt ready for external sound tools.',
  ],
  master_prompt: [
    'Synthesize all 5 skill locks (set, lens, lighting, motion beats, foley) into cohesive English first-frame and I2V prompts.',
    'Keep firstFramePrompt focused on static composition/texture and videoMotionPrompt strictly on physics and camera vector.',
    'Include an explicit negativePrompt preventing warped geometry, flickering shadows, and text artifacts.',
  ],
};

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const round2 = (n: number) => Math.round(n * 100) / 100;
const cleanRuleText = (text: string, max = 220) => text.replace(/\s+/g, ' ').trim().slice(0, max);
const makeInsightId = (prefix: string) => `ins-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export function tokenizeRuleText(text: string): Set<string> {
  return new Set(text.toLowerCase().replace(/[^a-z0-9çğıöşü\s]/gi, ' ').split(/\s+/).map((t) => t.trim()).filter((t) => t.length >= 3));
}

export function computeRuleSimilarity(a: string, b: string): number {
  const setA = tokenizeRuleText(a);
  const setB = tokenizeRuleText(b);
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const tok of setA) if (setB.has(tok)) intersection += 1;
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function createDefaultSkillHarnessState(nowIso = new Date().toISOString()): SkillHarnessState {
  const rules: SkillRule[] = [];
  for (const meta of STUDIO_SUBAGENT_CATALOG) {
    (DEFAULT_CORE_RULES[meta.id] ?? []).forEach((text, idx) => {
      rules.push({
        id: `rule-core-${meta.id}-${idx + 1}`, skillId: meta.id, text, origin: 'core',
        weight: 0.85, uses: 0, passCount: 0, avgScore: 86, status: 'active', createdAt: nowIso, updatedAt: nowIso,
      });
    });
  }
  return { version: 1, rules, history: [], insights: [], totalRuns: 0, totalPruned: 0, totalLearned: 0, lastPrunedAt: null, updatedAt: nowIso };
}

export function sanitizeSkillHarnessState(raw: unknown): SkillHarnessState {
  const fallback = createDefaultSkillHarnessState();
  if (!raw || typeof raw !== 'object') return fallback;
  const rec = raw as Record<string, unknown>;
  const rules: SkillRule[] = [];
  const seenIds = new Set<string>();

  for (const item of Array.isArray(rec.rules) ? rec.rules : []) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (!isValidSubAgentId(r.skillId)) continue;
    const id = String(r.id ?? '').trim().slice(0, 64);
    const text = cleanRuleText(String(r.text ?? ''));
    if (!id || !text || seenIds.has(id)) continue;
    seenIds.add(id);
    rules.push({
      id, skillId: r.skillId, text,
      origin: r.origin === 'learned' ? 'learned' : r.origin === 'user' ? 'user' : 'core',
      weight: round2(clamp(Number(r.weight ?? 0.8) || 0.8, 0.1, 1)),
      uses: Math.max(0, Math.round(Number(r.uses ?? 0) || 0)),
      passCount: Math.max(0, Math.round(Number(r.passCount ?? 0) || 0)),
      avgScore: Math.round(clamp(Number(r.avgScore ?? 80) || 80, 0, 100)),
      status: r.status === 'pruned' ? 'pruned' : 'active',
      prunedReason: typeof r.prunedReason === 'string' ? r.prunedReason.slice(0, 140) : undefined,
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : fallback.updatedAt,
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : fallback.updatedAt,
    });
  }
  if (!rules.length) return fallback;

  for (const meta of STUDIO_SUBAGENT_CATALOG) {
    if (!rules.some((r) => r.skillId === meta.id && r.status === 'active')) {
      const seedRule = fallback.rules.find((r) => r.skillId === meta.id);
      if (seedRule && !seenIds.has(seedRule.id)) rules.push(seedRule);
    }
  }

  const history: HarnessEvaluation[] = Array.isArray(rec.history) ? (rec.history as HarnessEvaluation[]).slice(0, 12) : [];
  const insights: SkillInsightEvent[] = Array.isArray(rec.insights)
    ? (rec.insights as unknown[])
        .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === 'object'))
        .slice(0, 16)
        .map((item, idx): SkillInsightEvent => ({
          id: String(item.id ?? `ins-${idx}`).slice(0, 64),
          kind: (item.kind === 'prune' || item.kind === 'prune_clean' || item.kind === 'optimized' || item.kind === 'restored' ? item.kind : 'optimized') as SkillInsightEvent['kind'],
          trigger: (item.trigger === 'manual' || item.trigger === 'auto' || item.trigger === 'harness' || item.trigger === 'feedback' ? item.trigger : 'manual') as SkillInsightEvent['trigger'],
          summary: String(item.summary ?? '').trim().slice(0, 220),
          savedChars: Math.max(0, Math.round(Number(item.savedChars ?? 0) || 0)),
          efficiencyGainPct: round2(clamp(Number(item.efficiencyGainPct ?? 0) || 0, 0, 100)),
          affectedRules: (Array.isArray(item.affectedRules) ? item.affectedRules : [])
            .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
            .filter((r) => isValidSubAgentId(r.skillId))
            .slice(0, 8)
            .map((r): SkillInsightRuleHighlight => ({
              ruleId: String(r.ruleId ?? '').slice(0, 64),
              skillId: r.skillId as StudioSubAgentId,
              text: cleanRuleText(String(r.text ?? '')),
              action: r.action === 'removed' ? 'removed' : r.action === 'restored' ? 'restored' : 'optimized',
              reason: String(r.reason ?? '').trim().slice(0, 160),
            }))
            .filter((r) => r.text.length > 0),
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : fallback.updatedAt,
        }))
        .filter((ev) => ev.summary.length > 0)
    : [];

  return {
    version: 1, rules, history, insights,
    totalRuns: Math.max(0, Math.round(Number(rec.totalRuns ?? history.length) || 0)),
    totalPruned: Math.max(0, Math.round(Number(rec.totalPruned ?? rules.filter((r) => r.status === 'pruned').length) || 0)),
    totalLearned: Math.max(0, Math.round(Number(rec.totalLearned ?? rules.filter((r) => r.origin === 'learned').length) || 0)),
    lastPrunedAt: typeof rec.lastPrunedAt === 'string' ? rec.lastPrunedAt : null,
    updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : fallback.updatedAt,
  };
}

export function getActiveRulesForSkills(state: SkillHarnessState, skillIds: StudioSubAgentId[]): SkillRule[] {
  const targetSet = new Set(skillIds);
  return state.rules.filter((r) => r.status === 'active' && targetSet.has(r.skillId)).sort((a, b) => b.weight - a.weight || b.avgScore - a.avgScore);
}

export function computeHarnessContextStats(state: SkillHarnessState) {
  let activeRuleCount = 0, prunedRuleCount = 0, learnedRuleCount = 0, activePromptChars = 0, prunedSavedChars = 0, activeScoreSum = 0;
  for (const r of state.rules) {
    if (r.origin === 'learned' || r.origin === 'user') learnedRuleCount += 1;
    if (r.status === 'active') { activeRuleCount += 1; activePromptChars += r.text.length; activeScoreSum += r.avgScore; }
    else { prunedRuleCount += 1; prunedSavedChars += r.text.length; }
  }
  const averageHarnessScore = state.history.length > 0
    ? Math.round(state.history.reduce((a, h) => a + h.overallScore, 0) / state.history.length)
    : activeRuleCount > 0 ? Math.round(activeScoreSum / activeRuleCount) : 85;
  return { activeRuleCount, prunedRuleCount, learnedRuleCount, activePromptChars, prunedSavedChars, averageHarnessScore };
}

export function buildUnifiedSkillEngineSystemInstruction(
  activeSkillIds: StudioSubAgentId[],
  harnessState: SkillHarnessState,
  voiceProfile?: ProjectVoiceProfile | null,
  directorNote?: string | null
): { instruction: string; injectedRuleIds: string[]; promptChars: number } {
  const activeRules = getActiveRulesForSkills(harnessState, activeSkillIds);
  const voiceLock = buildVoiceDirectiveBlock(voiceProfile, directorNote);
  const skillBlocks = activeSkillIds.map((skillId) => {
    const meta = getSubAgentMeta(skillId);
    const rulesList = activeRules.filter((r) => r.skillId === skillId).map((r) => `  - [${Math.round(r.weight * 100)}%] ${r.text}`).join('\n');
    return `### SKILL ${meta.step}: ${meta.name} (${skillId})\nUzmanlık: ${meta.specialty}\nAktif Kurallar:\n${rulesList}`;
  });
  const instruction = [
    voiceLock, '',
    'Sen tek bir birleşik Yaratıcı Stüdyo Yapay Zeka Motorusun (Single Studio AI Engine).',
    'Ayrı ayrı ajanlar gibi birbirinden kopuk çalışmak yerine, aşağıda takılı olan modüler SKILL paketlerini tek bir ortak zihinle ve tam çapraz tutarlılıkla çalıştırırsın.',
    'Türkçe alanları (summary, specs, continuityLocks, targetModelNotes, qaChecklist) abartısız, doğal, sade ve somut Türkçe yaz; reklam klişesi kullanma.',
    'Harici AI görsel/video/ses araçlarına gidecek prompt alanlarını (promptDirectives, firstFramePrompt, videoMotionPrompt, audioPrompt, negativePrompt) akıcı, fiziksel ve fotogerçekçi İngilizce üret.',
    activeSkillIds.length > 1
      ? 'TÜM 6 SKILL çıktısını (sanat_set, goruntu_kamera, isik_renk, kurgu_hareket, ses_foley, master_prompt) ve masterPack paketini TEK BİR TUTARLI JSON NESNESİNDE üret. Bir skillde kilitlediğin lens, ışık ve malzeme kurallarını diğer tüm skiller ve masterPack içinde birebir koru.'
      : 'Yalnızca aktif edilen tek SKILL çıktısını istenen JSON şemasında üret ve önceki onaylı sahne kilitleriyle %100 uyumlu kal.',
    '', skillBlocks.join('\n\n'), '', 'Yalnızca geçerli JSON döndür.',
  ].join('\n');
  return { instruction, injectedRuleIds: activeRules.map((r) => r.id), promptChars: instruction.length };
}

export function buildUnifiedBundleUserPrompt(project: StudioProject, scene: StudioScene, themeBrief: string, directorNote = ''): string {
  const engineLabel = VIDEO_ENGINE_META[project.targetEngine]?.label ?? 'Wan 2.1';
  const sceneIndex = Math.max(0, project.scenes.findIndex((s) => s.id === scene.id));
  const voice = resolveProjectVoiceProfile(project);
  const voiceMeta = getVoiceTonePresetMeta(voice.preset);
  return [
    `KONUŞMA TONU KİLİDİ: ${voiceMeta.label}${voice.customNote ? ` — "${voice.customNote}"` : ''}`,
    `PROJE: "${project.title}" | Hedef Video Motoru: ${engineLabel} | Format: ${project.aspectRatio}`,
    `KONSEPT: ${project.concept || 'Belirtilmedi'}`,
    `ANA KANCA: ${project.hook || 'Belirtilmedi'}`,
    `GÖRSEL STİL ÇAPASI: ${project.visualAnchor || 'Ürün fotoğrafındaki gerçek malzeme ve ışık dokusunu koru.'}`,
    `SAHNE ${sceneIndex + 1}/${Math.max(1, project.scenes.length)}: "${scene.title}" (${scene.durationSec} sn)`,
    `SAHNE TEMA BRİFİ: ${themeBrief || scene.visualNote || scene.title}`,
    directorNote.trim() ? `KULLANICI EK DİREKTİFİ (ÖNCELİKLİ): ${directorNote.trim()}` : '',
    '',
    'GÖREV: Tek Stüdyo Motoru olarak tüm 6 skill paketini (sanat_set, goruntu_kamera, isik_renk, kurgu_hareket, ses_foley, master_prompt) ve bunların birleşimi olan masterPack paketini tek seferde, birbirini tamamlayan kesin teknik kilitlerle JSON olarak üret.',
    'Her skill için: summary, specs (3-5 adet {label, value}), promptDirectives (İngilizce), continuityLocks (2-4 adet kilit).',
    'masterPack için: firstFramePrompt, videoMotionPrompt, audioPrompt, negativePrompt, targetModelNotes, qaChecklist (3-4 madde).',
  ].filter(Boolean).join('\n');
}

export function normalizeUnifiedBundleResponse(
  raw: unknown, themeBrief: string, modelName?: string, nowIso = new Date().toISOString()
): { pipeline: SceneStudioPipeline; agents: Record<StudioSubAgentId, SubAgentRunOutput>; masterPack: MasterPromptPack } {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawSkills = rec.skills && typeof rec.skills === 'object' ? (rec.skills as Record<string, unknown>) : rec;
  const agents = {} as Record<StudioSubAgentId, SubAgentRunOutput>;
  let masterPack: MasterPromptPack | null = null;

  for (const meta of STUDIO_SUBAGENT_CATALOG) {
    const skillRaw = rawSkills[meta.id];
    const payload = meta.id === 'master_prompt'
      ? { ...(skillRaw && typeof skillRaw === 'object' ? (skillRaw as Record<string, unknown>) : {}), masterPack: rec.masterPack ?? (skillRaw as Record<string, unknown> | undefined)?.masterPack }
      : skillRaw;
    const normalized = normalizeSubAgentResponse(payload, meta.id, modelName);
    agents[meta.id] = { ...normalized.agentOutput, completedAt: nowIso };
    if (meta.id === 'master_prompt' && normalized.masterPack) masterPack = normalized.masterPack;
  }

  const finalMasterPack: MasterPromptPack = masterPack ?? {
    firstFramePrompt: agents.sanat_set.promptDirectives || 'Studio macro first frame of the hero product.',
    videoMotionPrompt: agents.kurgu_hareket.promptDirectives || 'Slow macro push-in with natural rigid-body physics.',
    audioPrompt: agents.ses_foley.promptDirectives || 'Close-mic tactile ASMR foley with warm room tone.',
    negativePrompt: 'warped edges, melting texture, flickering shadows, text artifacts, sudden jump cuts',
    targetModelNotes: 'Tek Stüdyo Motoru birleşik sahne çıktısı.',
    qaChecklist: ['Ürün dokusu referansla uyumlu', 'Kamera hareketi pürüzsüz', 'Foley zamanlaması net'],
  };

  return {
    agents, masterPack: finalMasterPack,
    pipeline: { themeBrief: themeBrief.trim().slice(0, 220), agents, masterPack: finalMasterPack, updatedAt: nowIso },
  };
}

export function evaluateSkillOutputWithHarness(params: {
  mode: 'single_skill' | 'unified_bundle'; sceneId: string; projectTitle: string; themeBrief: string;
  outputs: Partial<Record<StudioSubAgentId, SubAgentRunOutput>>; masterPack?: MasterPromptPack | null;
  injectedRuleCount: number; activePromptChars: number; nowIso?: string;
}): HarnessEvaluation {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const skillsEvaluated = STUDIO_SUBAGENT_CATALOG.map((m) => m.id).filter((id) => Boolean(params.outputs[id]));
  const outputList = skillsEvaluated.map((id) => params.outputs[id]).filter((o): o is SubAgentRunOutput => Boolean(o));

  const totalSpecs = outputList.reduce((acc, o) => acc + o.specs.length, 0);
  const expectedSpecs = Math.max(3, outputList.length * 3);
  const specScore = Math.round(55 + Math.min(1, totalSpecs / expectedSpecs) * 45);

  const uniqueLocks = new Set(outputList.flatMap((o) => o.continuityLocks).map((l) => l.trim().toLowerCase()).filter(Boolean));
  const expectedLocks = Math.max(2, outputList.length * 2);
  const continuityScore = Math.round(50 + Math.min(1, uniqueLocks.size / expectedLocks) * 50);

  const avgDirectiveLen = outputList.length ? outputList.reduce((a, o) => a + o.promptDirectives.trim().length, 0) / outputList.length : 0;
  let promptScore = avgDirectiveLen >= 80 ? 92 : avgDirectiveLen >= 40 ? 78 : 54;
  if (params.masterPack) {
    const hasCore = params.masterPack.firstFramePrompt.length >= 40 && params.masterPack.videoMotionPrompt.length >= 40 && params.masterPack.audioPrompt.length >= 25 && params.masterPack.negativePrompt.length >= 20;
    promptScore = hasCore ? Math.max(promptScore, 95) : Math.min(promptScore, 70);
  }

  const combinedText = [
    ...outputList.map((o) => `${o.summary} ${o.promptDirectives} ${o.continuityLocks.join(' ')}`),
    params.masterPack?.firstFramePrompt ?? '', params.masterPack?.videoMotionPrompt ?? '',
  ].join(' ').toLowerCase();
  const focusTokens = Array.from(tokenizeRuleText(`${params.projectTitle} ${params.themeBrief}`)).slice(0, 8);
  const matchedFocus = focusTokens.filter((t) => combinedText.includes(t)).length;
  const alignmentRatio = focusTokens.length > 0 ? Math.min(1, matchedFocus / Math.min(3, focusTokens.length)) : 1;
  const fidelityScore = Math.round(clamp(58 + alignmentRatio * 30 + (params.activePromptChars <= 2600 ? 12 : 4), 45, 100));

  const checks: HarnessCheckResult[] = [
    { criterion: 'Teknik Parametre Yoğunluğu', passed: specScore >= 80, score: specScore, note: `${totalSpecs} teknik parametre kilitlendi (hedef ≥${expectedSpecs}).` },
    { criterion: 'Çapraz Süreklilik Kilitleri', passed: continuityScore >= 80, score: continuityScore, note: `${uniqueLocks.size} benzersiz süreklilik kuralı doğrulandı.` },
    { criterion: 'Üretim Promptu Hazırlığı', passed: promptScore >= 80, score: promptScore, note: params.masterPack ? 'İlk kare, I2V hareket, ses ve negatif prompt bütünlüğü tam.' : `Ortalama direktif derinliği ${Math.round(avgDirectiveLen)} karakter.` },
    { criterion: 'Ürün Sadakati & Bağlam Verimliliği', passed: fidelityScore >= 80, score: fidelityScore, note: `${params.injectedRuleCount} aktif kural (${params.activePromptChars} krk) ile ürün bağlamı korundu.` },
  ];
  const overallScore = Math.round(checks.reduce((acc, c) => acc + c.score, 0) / checks.length);

  let learnedRule: { skillId: StudioSubAgentId; text: string } | null = null;
  if (overallScore >= 84) {
    for (const out of outputList) {
      const candidate = out.continuityLocks.find((l) => l.trim().length >= 24 && l.trim().length <= 150);
      if (candidate) { learnedRule = { skillId: out.agentId, text: candidate.trim() }; break; }
    }
  }

  return {
    runId: `HRN-${Date.now()}`, mode: params.mode, sceneId: params.sceneId, skillsEvaluated,
    overallScore, checks, learnedRule, injectedRuleCount: params.injectedRuleCount,
    activePromptChars: params.activePromptChars, evaluatedAt: nowIso,
  };
}

export function recordHarnessRunAndLearn(
  state: SkillHarnessState, evaluation: HarnessEvaluation, injectedRuleIds: string[], nowIso = new Date().toISOString()
): { nextState: SkillHarnessState; autoPrunedCount: number; learnedAdded: boolean } {
  const injectedSet = new Set(injectedRuleIds);
  const passed = evaluation.overallScore >= 80;
  const normalizedScore = clamp(evaluation.overallScore / 100, 0.2, 1);

  const updatedRules: SkillRule[] = state.rules.map((rule) => {
    if (!injectedSet.has(rule.id)) return rule;
    const nextUses = rule.uses + 1;
    return {
      ...rule, uses: nextUses, passCount: rule.passCount + (passed ? 1 : 0),
      avgScore: Math.round((rule.avgScore * rule.uses + evaluation.overallScore) / nextUses),
      weight: round2(clamp(rule.weight * 0.72 + normalizedScore * 0.28, 0.15, 1)),
      updatedAt: nowIso,
    };
  });

  let learnedAdded = false;
  let newLearnedRule: SkillRule | null = null;
  if (evaluation.learnedRule) {
    const { skillId, text } = evaluation.learnedRule;
    const isDuplicate = updatedRules.some((r) => r.skillId === skillId && r.status === 'active' && computeRuleSimilarity(r.text, text) >= DUPLICATE_JACCARD_THRESHOLD);
    if (!isDuplicate) {
      newLearnedRule = {
        id: `rule-lrn-${skillId}-${Date.now()}`, skillId, text, origin: 'learned',
        weight: round2(clamp(normalizedScore, 0.75, 0.96)), uses: 1, passCount: 1,
        avgScore: evaluation.overallScore, status: 'active', createdAt: nowIso, updatedAt: nowIso,
      };
      updatedRules.push(newLearnedRule);
      learnedAdded = true;
    }
  }

  const nextInsights = [...(state.insights ?? [])];
  if (newLearnedRule) {
    const meta = getSubAgentMeta(newLearnedRule.skillId);
    nextInsights.unshift({
      id: makeInsightId('lrn'), kind: 'optimized', trigger: 'harness',
      summary: `Harness (%${evaluation.overallScore}) ${meta.shortName} için yeni yüksek verimli kural öğrendi.`,
      savedChars: 0, efficiencyGainPct: 0,
      affectedRules: [{ ruleId: newLearnedRule.id, skillId: newLearnedRule.skillId, text: newLearnedRule.text, action: 'optimized', reason: `Harness skoru %${evaluation.overallScore} · Ağırlık %${Math.round(newLearnedRule.weight * 100)}` }],
      createdAt: nowIso,
    });
  }

  let nextState: SkillHarnessState = {
    ...state, rules: updatedRules, history: [evaluation, ...state.history].slice(0, 12),
    insights: nextInsights.slice(0, 16), totalRuns: state.totalRuns + 1,
    totalLearned: state.totalLearned + (learnedAdded ? 1 : 0), updatedAt: nowIso,
  };

  let autoPrunedCount = 0;
  if (STUDIO_SUBAGENT_CATALOG.some((m) => nextState.rules.filter((r) => r.skillId === m.id && r.status === 'active').length > MAX_ACTIVE_RULES_PER_SKILL)) {
    const pruned = pruneSkillHarnessState(nextState, { nowIso, trigger: 'auto' });
    nextState = pruned.nextState;
    autoPrunedCount = pruned.prunedRules.length;
  }
  return { nextState, autoPrunedCount, learnedAdded };
}

export function pruneSkillHarnessState(
  state: SkillHarnessState,
  options?: { maxActivePerSkill?: number; nowIso?: string; trigger?: 'manual' | 'auto' }
): PruneResult {
  const maxActive = Math.max(2, options?.maxActivePerSkill ?? MAX_ACTIVE_RULES_PER_SKILL);
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const trigger = options?.trigger ?? 'manual';
  const activeCharsBefore = state.rules.filter((r) => r.status === 'active').reduce((a, r) => a + r.text.length, 0);
  const prunedRules: PruneResult['prunedRules'] = [];
  let savedChars = 0;
  const rulesById = new Map(state.rules.map((r) => [r.id, { ...r }]));

  const markPruned = (rule: SkillRule, reason: string) => {
    const target = rulesById.get(rule.id)!;
    target.status = 'pruned'; target.prunedReason = reason; target.updatedAt = nowIso;
    prunedRules.push({ id: rule.id, skillId: rule.skillId, text: rule.text, reason });
    savedChars += rule.text.length;
  };

  for (const meta of STUDIO_SUBAGENT_CATALOG) {
    const active = Array.from(rulesById.values()).filter((r) => r.skillId === meta.id && r.status === 'active').sort((a, b) => b.weight - a.weight || b.avgScore - a.avgScore);
    if (active.length <= 2) continue;
    const kept: SkillRule[] = [];
    for (const rule of active) {
      const remainingIfPruned = active.length - prunedRules.filter((p) => p.skillId === meta.id).length;
      if (kept.some((k) => computeRuleSimilarity(k.text, rule.text) >= DUPLICATE_JACCARD_THRESHOLD) && remainingIfPruned > 2) {
        markPruned(rule, 'Tekrarlayan kural (daha güçlü kuralla örtüşüyor)'); continue;
      }
      if (rule.uses >= PRUNE_MIN_USES && (rule.avgScore < PRUNE_SCORE_THRESHOLD || rule.weight < PRUNE_WEIGHT_THRESHOLD) && kept.length >= 2) {
        markPruned(rule, `Düşük harness performansı (%${rule.avgScore} skor, %${Math.round(rule.weight * 100)} ağırlık)`); continue;
      }
      if (kept.length >= maxActive) {
        markPruned(rule, `Bağlam bütçesi optimizasyonu (skill başına maks ${maxActive} kural)`); continue;
      }
      kept.push(rule);
    }
  }

  const efficiencyGainPct = activeCharsBefore > 0 && savedChars > 0 ? round2(clamp((savedChars / activeCharsBefore) * 100, 0.1, 100)) : 0;
  const skillNames = Array.from(new Set(prunedRules.map((p) => getSubAgentMeta(p.skillId).shortName)));
  const insight: SkillInsightEvent = prunedRules.length > 0
    ? {
        id: makeInsightId('prn'), kind: 'prune', trigger,
        summary: trigger === 'auto' ? `Otomatik Prune: ${skillNames.join(', ')} için ${prunedRules.length} kural kaldırıldı.` : `Prune tamamlandı: ${skillNames.join(', ')} alanında ${prunedRules.length} kural kaldırıldı.`,
        savedChars, efficiencyGainPct,
        affectedRules: prunedRules.map((p) => ({ ruleId: p.id, skillId: p.skillId, text: p.text, action: 'removed', reason: p.reason })),
        createdAt: nowIso,
      }
    : {
        id: makeInsightId('cln'), kind: 'prune_clean', trigger,
        summary: 'Prune taraması tamamlandı: tüm aktif skill kuralları zaten yalın ve yüksek verimli.',
        savedChars: 0, efficiencyGainPct: 0, affectedRules: [], createdAt: nowIso,
      };

  const nextState: SkillHarnessState = {
    ...state, rules: Array.from(rulesById.values()),
    insights: prunedRules.length > 0 || trigger === 'manual' ? [insight, ...(state.insights ?? [])].slice(0, 16) : state.insights ?? [],
    totalPruned: state.totalPruned + prunedRules.length,
    lastPrunedAt: prunedRules.length > 0 ? nowIso : state.lastPrunedAt, updatedAt: nowIso,
  };
  return { nextState, prunedRules, savedChars, insight };
}

export function applyUserSkillFeedback(
  state: SkillHarnessState,
  params: { skillId: StudioSubAgentId; rating?: 'up' | 'down'; customRule?: string; nowIso?: string }
): SkillHarnessState {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const touchedRules: SkillRule[] = [];
  const nextRules: SkillRule[] = state.rules.map((r) => {
    if (r.skillId !== params.skillId || r.status !== 'active' || !params.rating) return r;
    const updated: SkillRule = {
      ...r, uses: r.uses + 1, passCount: r.passCount + (params.rating === 'up' ? 1 : 0),
      weight: round2(clamp(r.weight + (params.rating === 'up' ? 0.08 : -0.18), 0.15, 1)),
      avgScore: Math.round(clamp(r.avgScore + (params.rating === 'up' ? 4 : -14), 25, 100)),
      updatedAt: nowIso,
    };
    touchedRules.push(updated);
    return updated;
  });

  const cleanCustom = cleanRuleText(params.customRule ?? '', 180);
  let learnedDelta = 0;
  let addedCustomRule: SkillRule | null = null;
  if (cleanCustom.length >= 8 && !nextRules.some((r) => r.skillId === params.skillId && r.status === 'active' && computeRuleSimilarity(r.text, cleanCustom) >= DUPLICATE_JACCARD_THRESHOLD)) {
    addedCustomRule = {
      id: `rule-usr-${params.skillId}-${Date.now()}`, skillId: params.skillId, text: cleanCustom,
      origin: 'user', weight: 0.94, uses: 1, passCount: 1, avgScore: 94, status: 'active', createdAt: nowIso, updatedAt: nowIso,
    };
    nextRules.push(addedCustomRule);
    learnedDelta = 1;
  }

  const nextInsights = [...(state.insights ?? [])];
  const meta = getSubAgentMeta(params.skillId);
  if (addedCustomRule) {
    nextInsights.unshift({
      id: makeInsightId('usr'), kind: 'optimized', trigger: 'feedback',
      summary: `${meta.shortName} için yeni özel kural eklendi (%94 başlangıç ağırlığı).`,
      savedChars: 0, efficiencyGainPct: 0,
      affectedRules: [{ ruleId: addedCustomRule.id, skillId: addedCustomRule.skillId, text: addedCustomRule.text, action: 'optimized', reason: 'Kullanıcı tarafından öğretildi' }],
      createdAt: nowIso,
    });
  } else if (params.rating && touchedRules.length > 0) {
    const top = touchedRules[0];
    nextInsights.unshift({
      id: makeInsightId('fb'), kind: 'optimized', trigger: 'feedback',
      summary: params.rating === 'up' ? `${meta.shortName} aktif kuralları güçlendirildi (${touchedRules.length} kural optimize edildi).` : `${meta.shortName} kuralları zayıflatıldı — Prune için aday işaretlendi.`,
      savedChars: 0, efficiencyGainPct: 0,
      affectedRules: [{ ruleId: top.id, skillId: top.skillId, text: top.text, action: 'optimized', reason: params.rating === 'up' ? `Ağırlık yükseltildi (%${Math.round(top.weight * 100)})` : `Ağırlık düşürüldü (%${Math.round(top.weight * 100)} · Prune adayı)` }],
      createdAt: nowIso,
    });
  }

  return { ...state, rules: nextRules, insights: nextInsights.slice(0, 16), totalLearned: state.totalLearned + learnedDelta, updatedAt: nowIso };
}

export function restorePrunedRule(state: SkillHarnessState, ruleId: string, nowIso = new Date().toISOString()): SkillHarnessState {
  const target = state.rules.find((r) => r.id === ruleId);
  const nextInsights = [...(state.insights ?? [])];
  if (target) {
    nextInsights.unshift({
      id: makeInsightId('rst'), kind: 'restored', trigger: 'manual',
      summary: `${getSubAgentMeta(target.skillId).shortName} için budanan kural tekrar aktif edildi.`,
      savedChars: 0, efficiencyGainPct: 0,
      affectedRules: [{ ruleId: target.id, skillId: target.skillId, text: target.text, action: 'restored', reason: 'Tekrar aktif edildi (ağırlık ≥%75)' }],
      createdAt: nowIso,
    });
  }
  return {
    ...state,
    rules: state.rules.map((r) => (r.id === ruleId ? { ...r, status: 'active', weight: Math.max(0.75, r.weight), prunedReason: undefined, updatedAt: nowIso } : r)),
    insights: nextInsights.slice(0, 16), updatedAt: nowIso,
  };
}

export type SkillInsightsFilter = 'all' | 'pruned' | 'optimized';

export function deriveSkillInsightsFeed(state: SkillHarnessState | null, filter: SkillInsightsFilter = 'all'): SkillInsightEvent[] {
  if (!state) return [];
  const items: SkillInsightEvent[] = [...(state.insights ?? [])];
  if (!items.length) {
    const activeChars = state.rules.filter((r) => r.status === 'active').reduce((a, r) => a + r.text.length, 0);
    const prunedRules = state.rules.filter((r) => r.status === 'pruned');
    if (prunedRules.length) {
      const savedChars = prunedRules.reduce((a, r) => a + r.text.length, 0);
      const totalBefore = activeChars + savedChars;
      const skillNames = Array.from(new Set(prunedRules.map((r) => getSubAgentMeta(r.skillId).shortName)));
      items.push({
        id: 'ins-sync-pruned', kind: 'prune', trigger: 'manual',
        summary: `Son Prune: ${skillNames.join(', ')} için ${prunedRules.length} kural kaldırıldı.`,
        savedChars, efficiencyGainPct: totalBefore > 0 ? round2((savedChars / totalBefore) * 100) : 0,
        affectedRules: prunedRules.map((r) => ({ ruleId: r.id, skillId: r.skillId, text: r.text, action: 'removed', reason: r.prunedReason || 'Verimlilik için budandı' })),
        createdAt: state.lastPrunedAt || prunedRules[0].updatedAt || state.updatedAt,
      });
    }
    const optimizedRules = state.rules.filter((r) => r.status === 'active' && r.origin !== 'core').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (optimizedRules.length) {
      const skillNames = Array.from(new Set(optimizedRules.map((r) => getSubAgentMeta(r.skillId).shortName)));
      items.push({
        id: 'ins-sync-optimized', kind: 'optimized', trigger: 'harness',
        summary: `${skillNames.join(', ')} için ${optimizedRules.length} kural optimize edilip aktif edildi.`,
        savedChars: 0, efficiencyGainPct: 0,
        affectedRules: optimizedRules.slice(0, 4).map((r) => ({
          ruleId: r.id, skillId: r.skillId, text: r.text, action: 'optimized',
          reason: r.origin === 'user' ? `Özel kural · Ağırlık %${Math.round(r.weight * 100)}` : `Harness öğrenimi · Skor %${r.avgScore}`,
        })),
        createdAt: optimizedRules[0].updatedAt || state.updatedAt,
      });
    }
  }
  if (filter === 'pruned') return items.filter((ev) => ev.kind === 'prune' || ev.kind === 'prune_clean');
  if (filter === 'optimized') return items.filter((ev) => ev.kind === 'optimized' || ev.kind === 'restored');
  return items;
}

export type PruneCandidateReason = 'low_usage' | 'low_score' | 'both';
export interface PruneCandidate {
  ruleId: string; skillId: StudioSubAgentId; text: string; origin: SkillRuleOrigin;
  uses: number; avgScore: number; weight: number; reasonType: PruneCandidateReason;
  reasonLabel: string; savedChars: number; efficiencyGainPct: number;
}

export function detectPruneCandidates(state: SkillHarnessState | null): PruneCandidate[] {
  if (!state) return [];
  const activeCharsTotal = state.rules.filter((r) => r.status === 'active').reduce((a, r) => a + r.text.length, 0);
  const candidates: PruneCandidate[] = [];
  for (const meta of STUDIO_SUBAGENT_CATALOG) {
    const active = state.rules.filter((r) => r.skillId === meta.id && r.status === 'active').sort((a, b) => b.weight - a.weight || b.avgScore - a.avgScore || b.uses - a.uses);
    if (active.length <= 2) continue;
    for (const rule of active.slice(2)) {
      const isLowScore = rule.avgScore < PRUNE_ASSISTANT_SCORE_THRESHOLD || rule.weight < PRUNE_ASSISTANT_WEIGHT_THRESHOLD;
      const isLowUsage = rule.uses === 0 || (state.totalRuns >= 1 && rule.uses <= 1);
      if (!isLowScore && !isLowUsage) continue;
      const reasonType: PruneCandidateReason = isLowScore && isLowUsage ? 'both' : isLowScore ? 'low_score' : 'low_usage';
      const reasonLabel = reasonType === 'both'
        ? `Az kullanılan (${rule.uses}) & düşük skor (%${rule.avgScore})`
        : reasonType === 'low_score'
        ? `Düşük başarı skoru (%${rule.avgScore} · ağırlık %${Math.round(rule.weight * 100)})`
        : rule.uses === 0 ? 'Hiç kullanılmadı (0 kullanım)' : `Az kullanılan kural (${rule.uses} kullanım)`;
      const savedChars = rule.text.length;
      candidates.push({
        ruleId: rule.id, skillId: rule.skillId, text: rule.text, origin: rule.origin,
        uses: rule.uses, avgScore: rule.avgScore, weight: rule.weight, reasonType, reasonLabel, savedChars,
        efficiencyGainPct: activeCharsTotal > 0 ? round2(clamp((savedChars / activeCharsTotal) * 100, 0.1, 100)) : 0,
      });
    }
  }
  const severity: Record<PruneCandidateReason, number> = { both: 0, low_score: 1, low_usage: 2 };
  return candidates.sort((a, b) => severity[a.reasonType] - severity[b.reasonType] || a.avgScore - b.avgScore || a.uses - b.uses || a.weight - b.weight);
}

export function pruneSelectedRules(state: SkillHarnessState, ruleIds: string[], nowIso = new Date().toISOString()): PruneResult {
  const requestedSet = new Set(ruleIds.map((id) => id.trim()).filter(Boolean));
  const activeCharsBefore = state.rules.filter((r) => r.status === 'active').reduce((a, r) => a + r.text.length, 0);
  const candidateMap = new Map(detectPruneCandidates(state).map((c) => [c.ruleId, c]));
  const activeCountBySkill = new Map<StudioSubAgentId, number>();
  for (const r of state.rules) if (r.status === 'active') activeCountBySkill.set(r.skillId, (activeCountBySkill.get(r.skillId) ?? 0) + 1);

  const prunedRules: PruneResult['prunedRules'] = [];
  let savedChars = 0;
  const nextRules: SkillRule[] = state.rules.map((rule) => {
    if (rule.status !== 'active' || !requestedSet.has(rule.id)) return rule;
    const remaining = activeCountBySkill.get(rule.skillId) ?? 0;
    if (remaining <= 2) return rule;
    activeCountBySkill.set(rule.skillId, remaining - 1);
    const cand = candidateMap.get(rule.id);
    const reason = cand ? `Prune Asistanı onayı: ${cand.reasonLabel}` : 'Prune Asistanı onayı ile kaldırıldı';
    prunedRules.push({ id: rule.id, skillId: rule.skillId, text: rule.text, reason });
    savedChars += rule.text.length;
    return { ...rule, status: 'pruned', prunedReason: reason, updatedAt: nowIso };
  });

  const efficiencyGainPct = activeCharsBefore > 0 && savedChars > 0 ? round2(clamp((savedChars / activeCharsBefore) * 100, 0.1, 100)) : 0;
  const skillNames = Array.from(new Set(prunedRules.map((p) => getSubAgentMeta(p.skillId).shortName)));
  const insight: SkillInsightEvent = prunedRules.length > 0
    ? {
        id: makeInsightId('asst'), kind: 'prune', trigger: 'manual',
        summary: `Prune Asistanı onayıyla ${skillNames.join(', ')} için ${prunedRules.length} kural silindi.`,
        savedChars, efficiencyGainPct,
        affectedRules: prunedRules.map((p) => ({ ruleId: p.id, skillId: p.skillId, text: p.text, action: 'removed', reason: p.reason })),
        createdAt: nowIso,
      }
    : {
        id: makeInsightId('asst-cln'), kind: 'prune_clean', trigger: 'manual',
        summary: 'Prune Asistanı kontrolü: seçili kurallar güvenlik alt sınırı (skill başına ≥2) nedeniyle korundu.',
        savedChars: 0, efficiencyGainPct: 0, affectedRules: [], createdAt: nowIso,
      };

  return {
    nextState: {
      ...state, rules: nextRules, insights: [insight, ...(state.insights ?? [])].slice(0, 16),
      totalPruned: state.totalPruned + prunedRules.length,
      lastPrunedAt: prunedRules.length > 0 ? nowIso : state.lastPrunedAt, updatedAt: nowIso,
    },
    prunedRules, savedChars, insight,
  };
}

export interface SkillRulePipelineMetrics {
  ruleId: string; skillId: StudioSubAgentId; skillName: string; versionTag: string; text: string;
  origin: SkillRuleOrigin; status: SkillRuleStatus; weight: number; avgScore: number; uses: number;
  passRatePct: number; charCost: number; estimatedTokens: number; contextSharePct: number;
  pipelineEfficiencyScore: number; estimatedLatencyDeltaMs: number; pipelineImpactSummary: string;
}

export interface SkillRuleComparisonResult {
  ruleA: SkillRulePipelineMetrics; ruleB: SkillRulePipelineMetrics; winner: 'A' | 'B' | 'tie';
  efficiencyDeltaPts: number; scoreDeltaPts: number; weightDeltaPct: number;
  charDelta: number; tokenDelta: number; latencyDeltaMs: number; semanticOverlapPct: number; recommendation: string;
}

const ORIGIN_TAG_TR: Record<SkillRuleOrigin, string> = { core: 'Çekirdek', learned: 'Öğrenildi', user: 'Özel Kural' };

export function evaluateRulePipelineMetrics(rule: SkillRule, state: SkillHarnessState, versionNumber = 1): SkillRulePipelineMetrics {
  const activeCharsTotal = Math.max(1, state.rules.filter((r) => r.status === 'active').reduce((a, r) => a + r.text.length, 0));
  const charCost = rule.text.length;
  const estimatedTokens = Math.max(1, Math.ceil(charCost / 4));
  const contextSharePct = round2(clamp((charCost / (rule.status === 'active' ? activeCharsTotal : activeCharsTotal + charCost)) * 100, 0.1, 100));
  const passRatePct = rule.uses > 0 ? Math.round(clamp((rule.passCount / rule.uses) * 100, 0, 100)) : rule.avgScore;
  const concisenessScore = charCost <= 95 ? 98 : charCost <= 135 ? 88 : charCost <= 175 ? 74 : 58;
  const pipelineEfficiencyScore = Math.round(clamp(rule.avgScore * 0.45 + rule.weight * 100 * 0.25 + passRatePct * 0.15 + concisenessScore * 0.15, 10, 100));
  const estimatedLatencyDeltaMs = Math.round(estimatedTokens * 4.5 + (rule.weight < 0.7 ? 35 : 0));
  const pipelineImpactSummary = pipelineEfficiencyScore >= 90 && charCost <= 110
    ? 'Yüksek sinyal/token oranıyla 6-skill hattında minimum bağlam maliyetiyle güçlü tutarlılık sağlar.'
    : rule.avgScore < 76 || rule.weight < 0.65
    ? 'Düşük başarı skoru veya zayıf ağırlık nedeniyle alt-ajan hattında gürültü yaratma riski taşır.'
    : charCost > 130
    ? 'Yüksek kaliteli fakat uzun bağlam maliyetiyle prompt bütçesini daha hızlı tüketir.'
    : 'Dengeli bağlam boyutu ve güvenilir ağırlığıyla istikrarlı üretim hattı performansı sunar.';

  return {
    ruleId: rule.id, skillId: rule.skillId, skillName: getSubAgentMeta(rule.skillId).shortName,
    versionTag: `v${versionNumber} · ${ORIGIN_TAG_TR[rule.origin]} (${rule.status === 'active' ? 'Aktif' : 'Budandı'})`,
    text: rule.text, origin: rule.origin, status: rule.status, weight: rule.weight, avgScore: rule.avgScore,
    uses: rule.uses, passRatePct, charCost, estimatedTokens, contextSharePct, pipelineEfficiencyScore,
    estimatedLatencyDeltaMs, pipelineImpactSummary,
  };
}

export function getDefaultComparisonRulePair(state: SkillHarnessState | null): [string, string] | null {
  if (!state || state.rules.length < 2) return null;
  for (const meta of STUDIO_SUBAGENT_CATALOG) {
    const skillRules = state.rules.filter((r) => r.skillId === meta.id);
    if (skillRules.length < 2) continue;
    const primary = skillRules.find((r) => r.status === 'active' && r.origin !== 'core') ?? skillRules.find((r) => r.status === 'active') ?? skillRules[0];
    const secondary = skillRules.find((r) => r.id !== primary.id && r.status === 'pruned') ?? skillRules.find((r) => r.id !== primary.id && r.origin !== primary.origin) ?? skillRules.find((r) => r.id !== primary.id);
    if (primary && secondary) return [primary.id, secondary.id];
  }
  return [state.rules[0].id, state.rules[1].id];
}

export function compareSkillRuleVersions(state: SkillHarnessState | null, ruleIdA: string, ruleIdB: string): SkillRuleComparisonResult | null {
  if (!state) return null;
  const rawA = state.rules.find((r) => r.id === ruleIdA);
  const rawB = state.rules.find((r) => r.id === ruleIdB);
  if (!rawA || !rawB) return null;
  const versionOf = (rule: SkillRule) => Math.max(1, state.rules.filter((r) => r.skillId === rule.skillId).sort((x, y) => x.createdAt.localeCompare(y.createdAt)).findIndex((r) => r.id === rule.id) + 1);
  const ruleA = evaluateRulePipelineMetrics(rawA, state, versionOf(rawA));
  const ruleB = evaluateRulePipelineMetrics(rawB, state, versionOf(rawB));
  const efficiencyDeltaPts = ruleA.pipelineEfficiencyScore - ruleB.pipelineEfficiencyScore;
  const charDelta = ruleA.charCost - ruleB.charCost;
  const semanticOverlapPct = Math.round(computeRuleSimilarity(rawA.text, rawB.text) * 100);
  const winner: 'A' | 'B' | 'tie' = efficiencyDeltaPts >= 2 ? 'A' : efficiencyDeltaPts <= -2 ? 'B' : charDelta <= -12 ? 'A' : charDelta >= 12 ? 'B' : 'tie';

  const makeRec = (side: 'A' | 'B', win: SkillRulePipelineMetrics, lose: SkillRulePipelineMetrics, pts: number) => {
    const saved = Math.max(0, lose.estimatedTokens - win.estimatedTokens);
    return saved > 0
      ? `Sürüm ${side} (${win.skillName}) genel hat verimliliğinde +${Math.max(0, pts)} puan önde ve çağrı başına ~${saved} token daha yalın.`
      : `Sürüm ${side} (${win.skillName}) daha yüksek ağırlık ve Harness skoruyla genel hat verimliliğinde +${Math.max(0, pts)} puan avantaj sağlıyor.`;
  };
  const recommendation = winner === 'A' ? makeRec('A', ruleA, ruleB, efficiencyDeltaPts)
    : winner === 'B' ? makeRec('B', ruleB, ruleA, -efficiencyDeltaPts)
    : semanticOverlapPct >= 45
    ? `İki sürüm birbirine yakın (%${semanticOverlapPct} anlamsal örtüşme) — yalnızca daha kısa olanı aktif tutarak bağlam tasarrufu sağlayabilirsiniz.`
    : 'Her iki sürüm de genel üretim hattı verimliliğinde dengeli performans sergiliyor.';

  return {
    ruleA, ruleB, winner, efficiencyDeltaPts, scoreDeltaPts: ruleA.avgScore - ruleB.avgScore,
    weightDeltaPct: Math.round((ruleA.weight - ruleB.weight) * 100), charDelta,
    tokenDelta: ruleA.estimatedTokens - ruleB.estimatedTokens,
    latencyDeltaMs: ruleA.estimatedLatencyDeltaMs - ruleB.estimatedLatencyDeltaMs,
    semanticOverlapPct, recommendation,
  };
}

export interface SandboxRuleAnalysis {
  ruleId: string; skillId: StudioSubAgentId; skillName: string; originalText: string; draftText: string;
  originalWeight: number; draftWeight: number; isChanged: boolean; isValid: boolean; validationMessage: string | null;
  charDelta: number; tokenDelta: number; baselineEfficiencyScore: number; projectedEfficiencyScore: number;
  efficiencyDeltaPts: number; highestSiblingOverlapPct: number; overlappingRuleText: string | null;
  mountedInstructionExcerpt: string; mountedPromptChars: number;
}

const extractMountedExcerpt = (instruction: string) => {
  const idx = instruction.indexOf('### SKILL');
  return idx >= 0 ? instruction.slice(idx).replace(/\nYalnızca geçerli JSON döndür\.\s*$/, '').trim() : instruction;
};

const findHighestOverlap = (text: string, siblings: SkillRule[]) => {
  let highest = 0;
  let matchText: string | null = null;
  if (text.length > 0) {
    for (const sib of siblings) {
      const sim = computeRuleSimilarity(text, sib.text);
      if (sim > highest) { highest = sim; matchText = sib.text; }
    }
  }
  return { pct: Math.round(highest * 100), overlappingRuleText: highest >= 0.4 ? matchText : null };
};

export function buildSandboxHarnessState(state: SkillHarnessState, params: { ruleId: string; draftText: string; draftWeight?: number }): SkillHarnessState {
  const cleanText = cleanRuleText(params.draftText);
  return {
    ...state,
    rules: state.rules.map((r) => (r.id !== params.ruleId ? r : {
      ...r, text: cleanText || r.text, status: 'active',
      weight: typeof params.draftWeight === 'number' && Number.isFinite(params.draftWeight) ? round2(clamp(params.draftWeight, 0.15, 1)) : r.weight,
    })),
  };
}

export function analyzeSandboxRuleDraft(state: SkillHarnessState | null, params: { ruleId: string; draftText: string; draftWeight?: number }): SandboxRuleAnalysis | null {
  if (!state) return null;
  const original = state.rules.find((r) => r.id === params.ruleId);
  if (!original) return null;
  const cleanText = cleanRuleText(params.draftText);
  const draftWeight = typeof params.draftWeight === 'number' && Number.isFinite(params.draftWeight) ? round2(clamp(params.draftWeight, 0.15, 1)) : original.weight;
  const sandboxState = buildSandboxHarnessState(state, { ruleId: params.ruleId, draftText: cleanText || original.text, draftWeight });
  const draftRule = sandboxState.rules.find((r) => r.id === params.ruleId) ?? original;
  const baseline = evaluateRulePipelineMetrics(original, state, 1);
  const projected = evaluateRulePipelineMetrics(draftRule, sandboxState, 1);
  const siblings = state.rules.filter((r) => r.skillId === original.skillId && r.status === 'active' && r.id !== original.id);
  const overlap = findHighestOverlap(cleanText || original.text, siblings);
  const mounted = buildUnifiedSkillEngineSystemInstruction([original.skillId], sandboxState);

  return {
    ruleId: original.id, skillId: original.skillId, skillName: getSubAgentMeta(original.skillId).shortName,
    originalText: original.text, draftText: cleanText, originalWeight: original.weight, draftWeight,
    isChanged: cleanText !== original.text || draftWeight !== original.weight, isValid: cleanText.length >= 8,
    validationMessage: cleanText.length >= 8 ? null : 'Kural mantığı en az 8 karakter uzunluğunda olmalıdır.',
    charDelta: cleanText.length - original.text.length, tokenDelta: Math.ceil(cleanText.length / 4) - Math.ceil(original.text.length / 4),
    baselineEfficiencyScore: baseline.pipelineEfficiencyScore, projectedEfficiencyScore: projected.pipelineEfficiencyScore,
    efficiencyDeltaPts: projected.pipelineEfficiencyScore - baseline.pipelineEfficiencyScore,
    highestSiblingOverlapPct: overlap.pct, overlappingRuleText: overlap.overlappingRuleText,
    mountedInstructionExcerpt: extractMountedExcerpt(mounted.instruction), mountedPromptChars: mounted.promptChars,
  };
}

export function commitSandboxRuleUpdate(
  state: SkillHarnessState,
  params: { ruleId: string; text: string; weight?: number; sandboxScore?: number; nowIso?: string }
): { nextState: SkillHarnessState; updatedRule: SkillRule | null } {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const cleanText = cleanRuleText(params.text);
  if (cleanText.length < 8) return { nextState: state, updatedRule: null };
  let updatedRule: SkillRule | null = null;
  const nextRules = state.rules.map((r) => {
    if (r.id !== params.ruleId) return r;
    updatedRule = {
      ...r, text: cleanText, status: 'active', prunedReason: undefined, updatedAt: nowIso,
      weight: typeof params.weight === 'number' && Number.isFinite(params.weight) ? round2(clamp(params.weight, 0.15, 1)) : r.weight,
      avgScore: typeof params.sandboxScore === 'number' && Number.isFinite(params.sandboxScore) ? Math.round(clamp(params.sandboxScore, 20, 100)) : r.avgScore,
    };
    return updatedRule;
  });
  if (!updatedRule) return { nextState: state, updatedRule: null };
  const committed: SkillRule = updatedRule;
  const insight: SkillInsightEvent = {
    id: makeInsightId('sbx'), kind: 'optimized', trigger: 'manual',
    summary: `Sandbox onayıyla ${getSubAgentMeta(committed.skillId).shortName} kural mantığı prodüksiyon Harness'a kaydedildi.`,
    savedChars: 0, efficiencyGainPct: 0,
    affectedRules: [{
      ruleId: committed.id, skillId: committed.skillId, text: committed.text, action: 'optimized',
      reason: typeof params.sandboxScore === 'number' ? `Sandbox önizleme skoru %${committed.avgScore} · Ağırlık %${Math.round(committed.weight * 100)}` : `Sandbox düzenlemesi · Ağırlık %${Math.round(committed.weight * 100)}`,
    }],
    createdAt: nowIso,
  };
  return {
    updatedRule: committed,
    nextState: { ...state, rules: nextRules, insights: [insight, ...(state.insights ?? [])].slice(0, 16), updatedAt: nowIso },
  };
}

const SANDBOX_DRAFT_RULE_ID = '__sandbox_new_rule__';

export function buildSandboxNewRuleHarnessState(state: SkillHarnessState, params: { skillId: StudioSubAgentId; draftText: string; draftWeight?: number }): SkillHarnessState {
  const cleanText = cleanRuleText(params.draftText);
  const nextWeight = typeof params.draftWeight === 'number' && Number.isFinite(params.draftWeight) ? round2(clamp(params.draftWeight, 0.15, 1)) : 0.92;
  const nowIso = state.updatedAt || new Date().toISOString();
  const syntheticRule: SkillRule = {
    id: SANDBOX_DRAFT_RULE_ID, skillId: params.skillId, text: cleanText, origin: 'user',
    weight: nextWeight, uses: 1, passCount: 1, avgScore: 92, status: 'active', createdAt: nowIso, updatedAt: nowIso,
  };
  return { ...state, rules: cleanText.length >= 8 ? [...state.rules, syntheticRule] : state.rules };
}

export function analyzeSandboxNewRuleDraft(state: SkillHarnessState | null, params: { skillId: StudioSubAgentId; draftText: string; draftWeight?: number }): SandboxRuleAnalysis | null {
  if (!state) return null;
  const cleanText = cleanRuleText(params.draftText);
  const draftWeight = typeof params.draftWeight === 'number' && Number.isFinite(params.draftWeight) ? round2(clamp(params.draftWeight, 0.15, 1)) : 0.92;
  const sandboxState = buildSandboxNewRuleHarnessState(state, { skillId: params.skillId, draftText: cleanText, draftWeight });
  const siblings = state.rules.filter((r) => r.skillId === params.skillId && r.status === 'active');
  const overlap = findHighestOverlap(cleanText, siblings);
  const baselineAvgEfficiency = siblings.length > 0
    ? Math.round(siblings.reduce((acc, r) => acc + evaluateRulePipelineMetrics(r, state, 1).pipelineEfficiencyScore, 0) / siblings.length)
    : 86;
  const draftRule = sandboxState.rules.find((r) => r.id === SANDBOX_DRAFT_RULE_ID);
  const projectedEfficiencyScore = draftRule ? evaluateRulePipelineMetrics(draftRule, sandboxState, 1).pipelineEfficiencyScore : baselineAvgEfficiency;
  const mounted = buildUnifiedSkillEngineSystemInstruction([params.skillId], sandboxState);

  return {
    ruleId: SANDBOX_DRAFT_RULE_ID, skillId: params.skillId, skillName: getSubAgentMeta(params.skillId).shortName,
    originalText: '', draftText: cleanText, originalWeight: 0.92, draftWeight,
    isChanged: cleanText.length > 0, isValid: cleanText.length >= 8,
    validationMessage: cleanText.length >= 8 ? null : 'Yeni kural mantığı en az 8 karakter uzunluğunda olmalıdır.',
    charDelta: cleanText.length, tokenDelta: Math.ceil(cleanText.length / 4),
    baselineEfficiencyScore: baselineAvgEfficiency, projectedEfficiencyScore,
    efficiencyDeltaPts: projectedEfficiencyScore - baselineAvgEfficiency,
    highestSiblingOverlapPct: overlap.pct, overlappingRuleText: overlap.overlappingRuleText,
    mountedInstructionExcerpt: extractMountedExcerpt(mounted.instruction), mountedPromptChars: mounted.promptChars,
  };
}

export function commitSandboxNewRule(
  state: SkillHarnessState,
  params: { skillId: StudioSubAgentId; text: string; weight?: number; templateTitle?: string; sandboxScore?: number; nowIso?: string }
): { nextState: SkillHarnessState; createdRule: SkillRule | null } {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const cleanText = cleanRuleText(params.text);
  if (cleanText.length < 8) return { nextState: state, createdRule: null };
  const createdRule: SkillRule = {
    id: `rule-sbx-${params.skillId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    skillId: params.skillId, text: cleanText, origin: 'user',
    weight: typeof params.weight === 'number' && Number.isFinite(params.weight) ? round2(clamp(params.weight, 0.15, 1)) : 0.92,
    uses: 1, passCount: 1,
    avgScore: typeof params.sandboxScore === 'number' && Number.isFinite(params.sandboxScore) ? Math.round(clamp(params.sandboxScore, 20, 100)) : 94,
    status: 'active', createdAt: nowIso, updatedAt: nowIso,
  };
  const meta = getSubAgentMeta(params.skillId);
  const templateLabel = params.templateTitle?.trim();
  const insight: SkillInsightEvent = {
    id: makeInsightId('tpl'), kind: 'optimized', trigger: 'manual',
    summary: templateLabel ? `Şablon Kütüphanesi (“${templateLabel}”) ile ${meta.shortName} için yeni kural eklendi.` : `Sandbox üzerinden ${meta.shortName} için yeni stüdyo kuralı eklendi.`,
    savedChars: 0, efficiencyGainPct: 0,
    affectedRules: [{
      ruleId: createdRule.id, skillId: createdRule.skillId, text: createdRule.text, action: 'optimized',
      reason: typeof params.sandboxScore === 'number' ? `Sandbox önizleme skoru %${createdRule.avgScore} · Ağırlık %${Math.round(createdRule.weight * 100)}` : `Yeni Sandbox kuralı · Ağırlık %${Math.round(createdRule.weight * 100)}`,
    }],
    createdAt: nowIso,
  };
  return {
    createdRule,
    nextState: {
      ...state, rules: [...state.rules, createdRule],
      insights: [insight, ...(state.insights ?? [])].slice(0, 16),
      totalLearned: state.totalLearned + 1, updatedAt: nowIso,
    },
  };
}
