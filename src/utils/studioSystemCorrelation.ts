import {
  HistoricalPerformanceSummary,
  TREND_OPPORTUNITY_GROWTH_THRESHOLD,
  buildTrendSignalsFromRadarAndProject,
  computeRoasTrendOpportunities,
  compute30DayProfitProjection,
} from './etsyProfitRoas';
import type { EtsyAlgorithmAlertPayload } from './etsyAlgorithmAlert';
import { SkillHarnessState, computeHarnessContextStats, detectPruneCandidates } from './skillHarnessEngine';
import { buildHarnessCorrelationScatterData } from './harnessCorrelationScatter';
import { EtsySeoAnalysis, EtsySeoTag, StudioProject, TrendBulletin } from './studioEngine';
import { STUDIO_WORKSPACE_DESKS } from './studioSubAgentDesks';
import { computeSubAgentStatusRows } from './subAgentStatusBoard';

export type StudioCorrelationFocusTarget =
  | 'platforms' | 'roas' | 'trends' | 'seo_desk' | 'analytics_scatter' | 'analytics_roas' | 'analytics_efficiency';

export interface TrendToSeoAlignment {
  totalTrendKeywords: number;
  matchedCount: number;
  overlapPct: number;
  missingKeywords: string[];
  nicheMismatch: boolean;
  bulletinNicheFocus: string | null;
}

export interface StudioSystemCorrelationSnapshot {
  readyDesksCount: number;
  totalDesksCount: number;
  deskReadinessPct: number;
  readyPlatformsCount: number;
  blendedRoas: number | null;
  roasTrendDeltaPct: number | null;
  totalNetProfit: number;
  trendOpportunityCount: number;
  topTrendGrowthPct: number | null;
  attachedTrendsCount: number;
  trendBulletinNicheMismatch: boolean;
  trendBulletinNicheFocus: string | null;
  seoTagCount: number;
  seoAlgorithmAlertLevel: EtsyAlgorithmAlertPayload['alertLevel'] | null;
  trendToSeoOverlapCount: number;
  trendToSeoOverlapPct: number;
  missingTrendSeoKeywords: string[];
  crossModuleSyncScorePct: number;
  harnessScorePct: number;
  activeRulesCount: number;
  pruneCandidateCount: number;
  highImpactRulesCount: number;
  resourceDrainRulesCount: number;
  headlineInsight: string;
  recommendedActionLabel: string;
  recommendedTarget: StudioCorrelationFocusTarget;
}

export interface StudioSystemCorrelationInput {
  project: StudioProject | null;
  activeSceneId?: string | null;
  trendBulletin: TrendBulletin | null;
  roasSummary: HistoricalPerformanceSummary;
  harness: SkillHarnessState | null;
  algorithmAlert?: EtsyAlgorithmAlertPayload | null;
}

const normalizeEtsyKeyword = (raw: string) => raw.trim().replace(/\s+/g, ' ').replace(/^#+/, '').toLowerCase();

const GENERIC_NICHE_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'gift', 'gifts', 'hediye', 'hediyesi', 'handmade',
  'custom', 'unique', 'personalized', 'kişiselleştirilmiş', 'etsy', 'pinterest', 'tiktok', 'trend', 'trends',
  '2025', '2026', 'seo', 'strategy', 'matrix', 'decor', 'art', 'design', 'set', 'piece', 'pieces', 'parça',
  'ürün', 'el', 'yapımı', 'özel', 'short', 'form', 'style', 'premium', 'modern', 'classic', 'vintage',
  'home', 'wall', 'idea', 'ideas', 'yeni', 'proje',
]);

const NICHE_BRIDGES: string[][] = [
  ['ahşap', 'wood', 'wooden', 'huş', 'birch'],
  ['puzzle', 'jigsaw', 'yapboz'],
  ['deri', 'leather'],
  ['kemer', 'belt'],
];

function extractNicheTokens(text: string): Set<string> {
  const tokens = new Set<string>();
  const norm = text.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
  for (const raw of norm.split(' ')) {
    if (raw.length < 3) continue;
    const word = raw.endsWith('s') && raw.length > 4 ? raw.slice(0, -1) : raw;
    if (!GENERIC_NICHE_STOPWORDS.has(word) && !GENERIC_NICHE_STOPWORDS.has(raw)) tokens.add(word);
  }
  return tokens;
}

function expandBridge(set: Set<string>): Set<string> {
  const out = new Set(set);
  for (const group of NICHE_BRIDGES) {
    if (group.some((t) => out.has(t))) group.forEach((t) => out.add(t));
  }
  return out;
}

export function isTrendBulletinRelevantToProject(project: StudioProject | null, trendBulletin: TrendBulletin | null): boolean {
  if (!project || !trendBulletin) return true;
  const nicheText = (trendBulletin.nicheFocus ?? '').trim();
  if (!nicheText) return true;
  const bulletinTokens = extractNicheTokens(nicheText);
  if (!bulletinTokens.size) return true;

  const projectTokens = extractNicheTokens([
    project.title, project.concept, project.hook, project.visualAnchor,
    ...(project.etsySeo?.tags ?? []).map((t) => t.tag),
    ...(project.trendTips ?? []).map((t) => `${t.title} ${t.keywords.join(' ')}`),
  ].filter(Boolean).join(' '));
  if (!projectTokens.size) return true;

  const expandedProject = expandBridge(projectTokens);
  for (const token of expandBridge(bulletinTokens)) if (expandedProject.has(token)) return true;
  return false;
}

export function computeTrendToSeoAlignment(project: StudioProject | null, trendBulletin: TrendBulletin | null): TrendToSeoAlignment {
  const pool: string[] = [];
  const seen = new Set<string>();
  const relevant = isTrendBulletinRelevantToProject(project, trendBulletin);
  const nicheMismatch = Boolean(project && trendBulletin && !relevant);
  const bulletinNicheFocus = trendBulletin?.nicheFocus?.trim() || null;

  const pushKw = (raw: string) => {
    const clean = normalizeEtsyKeyword(raw);
    if (clean.length >= 3 && clean.length <= 20 && !seen.has(clean)) { seen.add(clean); pool.push(clean); }
  };
  for (const tip of project?.trendTips ?? []) for (const kw of tip.keywords ?? []) pushKw(kw);
  if (relevant) for (const item of trendBulletin?.trends ?? []) for (const kw of item.keywords ?? []) pushKw(kw);

  if (!pool.length) {
    return { totalTrendKeywords: 0, matchedCount: 0, overlapPct: project?.etsySeo?.tags.length ? 100 : 0, missingKeywords: [], nicheMismatch, bulletinNicheFocus };
  }

  const normalizedTags = new Set((project?.etsySeo?.tags ?? []).map((t) => normalizeEtsyKeyword(t.tag)));
  const normalizedTitle = normalizeEtsyKeyword(project?.title ?? '');
  let matchedCount = 0;
  const missingKeywords: string[] = [];
  for (const kw of pool) {
    if (normalizedTags.has(kw) || (normalizedTitle && normalizedTitle.includes(kw))) matchedCount += 1;
    else if (missingKeywords.length < 5) missingKeywords.push(kw);
  }
  return { totalTrendKeywords: pool.length, matchedCount, overlapPct: Math.round((matchedCount / pool.length) * 100), missingKeywords, nicheMismatch, bulletinNicheFocus };
}

export function buildMergedTrendSeoTags(currentSeo: EtsySeoAnalysis | null, keywordsToAdd: string[]): { nextSeo: EtsySeoAnalysis; addedTags: string[] } {
  const existingTags: EtsySeoTag[] = [...(currentSeo?.tags ?? [])];
  const seen = new Set(existingTags.map((t) => normalizeEtsyKeyword(t.tag)));
  const addedTags: string[] = [];

  for (const raw of keywordsToAdd) {
    const clean = normalizeEtsyKeyword(raw);
    if (clean.length < 3 || clean.length > 20 || seen.has(clean)) continue;
    const nextTag: EtsySeoTag = { tag: clean, category: 'Trend Radarı', searchIntent: 'Canlı yükselen arama hacmi eşleşmesi' };
    if (existingTags.length < 13) {
      existingTags.push(nextTag); seen.add(clean); addedTags.push(clean);
    } else {
      const replaceIdx = [...existingTags].map((t) => t.category).lastIndexOf(existingTags.slice().reverse().find((t) => t.category !== 'Trend Radarı')?.category ?? '__NONE__');
      let idx = -1;
      for (let i = existingTags.length - 1; i >= 0; i -= 1) if (existingTags[i].category !== 'Trend Radarı') { idx = i; break; }
      const targetIdx = idx >= 0 ? idx : replaceIdx >= 0 && existingTags[replaceIdx].category !== 'Trend Radarı' ? replaceIdx : -1;
      if (targetIdx >= 0) { existingTags[targetIdx] = nextTag; seen.add(clean); addedTags.push(clean); }
      else break;
    }
  }

  return {
    addedTags,
    nextSeo: {
      ...(currentSeo?.listingTitle ? { listingTitle: currentSeo.listingTitle } : {}),
      headlineTip: currentSeo?.headlineTip || 'Trend Radarı yükselen anahtar kelimeleri Etsy SEO etiketlerine işlendi.',
      strategySummary: currentSeo?.strategySummary || 'Aktif Trend sinyalleri ile Etsy 13 etiket paketi merkezi korelasyonla eşitlendi.',
      tags: existingTags.slice(0, 13),
      analyzedAt: new Date().toISOString(),
    },
  };
}

export function computeStudioSystemCorrelation(input: StudioSystemCorrelationInput): StudioSystemCorrelationSnapshot {
  const { project, activeSceneId = null, trendBulletin, roasSummary, harness, algorithmAlert = null } = input;
  const totalDesksCount = STUDIO_WORKSPACE_DESKS.length;
  let readyDesksCount = 0, deskReadinessPct = 0, readyPlatformsCount = 0, attachedTrendsCount = 0;

  if (project) {
    const rows = computeSubAgentStatusRows({
      project, activeSceneId: activeSceneId ?? project.scenes[0]?.id ?? null,
      sendingChat: false, runningSeo: false, runningSubAgent: null, runningFullPipelineSceneId: null,
      chatError: null, seoError: null, failedSubAgent: null,
    });
    readyDesksCount = rows.filter((r) => r.state === 'ready').length;
    deskReadinessPct = rows.length ? Math.round(rows.reduce((s, r) => s + r.progressPercent, 0) / rows.length) : 0;
    readyPlatformsCount = Object.keys(project.platformBlueprints ?? {}).length;
    attachedTrendsCount = project.trendTips?.length ?? 0;
  }

  const bulletinRelevant = isTrendBulletinRelevantToProject(project, trendBulletin);
  const trendSignals = buildTrendSignalsFromRadarAndProject(bulletinRelevant ? trendBulletin : null, project?.trendTips ?? []);
  const projection = compute30DayProfitProjection(roasSummary.points, 30);
  const opportunities = computeRoasTrendOpportunities({
    points: roasSummary.points, projection, projectionVisible: projection.hasProjection,
    trendSignals, thresholdPercent: TREND_OPPORTUNITY_GROWTH_THRESHOLD, maxWindows: 3,
  });
  const topTrendGrowthPct = opportunities.length ? Math.max(...opportunities.map((o) => o.searchVolumeGrowthPercent)) : null;

  const seoTagCount = project?.etsySeo?.tags.length ?? 0;
  const trendSeo = computeTrendToSeoAlignment(project, trendBulletin);
  const harnessStats = harness ? computeHarnessContextStats(harness) : null;
  const pruneCandidateCount = detectPruneCandidates(harness).length;
  const scatter = buildHarnessCorrelationScatterData({
    harness, roasPoints: roasSummary.points, blendedRoas: roasSummary.blendedRoas, roasTrendDeltaPct: roasSummary.trendDeltaPercent,
  });
  const harnessScorePct = harnessStats?.averageHarnessScore ?? 0;
  const activeRulesCount = harnessStats?.activeRuleCount ?? 0;
  const highImpactRulesCount = scatter.highImpactCount;
  const resourceDrainRulesCount = scatter.resourceDrainCount;

  const trendFactor = attachedTrendsCount > 0 || opportunities.length > 0 ? 100 : 40;
  const roasFactor = roasSummary.blendedRoas !== null ? Math.min(100, Math.round((roasSummary.blendedRoas / 4) * 100)) : 35;
  const seoCov = Math.min(100, Math.round((seoTagCount / 13) * 100));
  const seoFactor = trendSeo.totalTrendKeywords > 0 ? Math.round(seoCov * 0.6 + trendSeo.overlapPct * 0.4) : seoCov;
  const crossModuleSyncScorePct = project ? Math.round((trendFactor + roasFactor + seoFactor + (harnessScorePct > 0 ? harnessScorePct : 50)) * 0.25) : 0;

  let headlineInsight: string, recommendedActionLabel: string, recommendedTarget: StudioCorrelationFocusTarget;
  if (resourceDrainRulesCount > 0 && pruneCandidateCount > 0) {
    headlineInsight = `${resourceDrainRulesCount} verimsiz kural ROAS getirisini aşağı çekiyor; ${pruneCandidateCount} budama adayı hazır.`;
    recommendedActionLabel = 'Korelasyonu İncele'; recommendedTarget = 'analytics_scatter';
  } else if (opportunities.length > 0 && topTrendGrowthPct !== null && trendSeo.missingKeywords.length > 0) {
    headlineInsight = `+%${topTrendGrowthPct} hacimli ${opportunities.length} Trend Fırsatı ROAS'a bağlı; ${trendSeo.missingKeywords.length} yükselen kelime henüz SEO etiketlerinde yok.`;
    recommendedActionLabel = 'SEO & Trend Eşitle'; recommendedTarget = 'seo_desk';
  } else if (opportunities.length > 0 && topTrendGrowthPct !== null) {
    headlineInsight = `+%${topTrendGrowthPct} hacimli ${opportunities.length} Trend Fırsatı ROAS grafiğine işlendi.`;
    recommendedActionLabel = 'ROAS & Fırsatları Gör'; recommendedTarget = 'roas';
  } else if (seoTagCount < 13 && project) {
    headlineInsight = `Etsy SEO paketinde ${seoTagCount}/13 etiket dolu; 13 etiket tamamlanarak ROAS dönüşümü artırılabilir.`;
    recommendedActionLabel = 'SEO Masasını Aç'; recommendedTarget = 'seo_desk';
  } else if (readyPlatformsCount === 0) {
    headlineInsight = 'Henüz platform prodüksiyon planı oluşturulmadı; ilk kanal planını açarak akışı başlatın.';
    recommendedActionLabel = 'Platformları Aç'; recommendedTarget = 'platforms';
  } else {
    headlineInsight = `${readyDesksCount}/${totalDesksCount} uzman masa · ${seoTagCount}/13 SEO etiketi · ${highImpactRulesCount} yüksek etkili kural canlı ROAS ile eşleşiyor.`;
    recommendedActionLabel = 'ROAS Raporunu Aç'; recommendedTarget = 'analytics_roas';
  }

  return {
    readyDesksCount, totalDesksCount, deskReadinessPct, readyPlatformsCount,
    blendedRoas: roasSummary.blendedRoas, roasTrendDeltaPct: roasSummary.trendDeltaPercent, totalNetProfit: roasSummary.totalNetProfit,
    trendOpportunityCount: opportunities.length, topTrendGrowthPct, attachedTrendsCount,
    trendBulletinNicheMismatch: trendSeo.nicheMismatch, trendBulletinNicheFocus: trendSeo.bulletinNicheFocus,
    seoTagCount, seoAlgorithmAlertLevel: algorithmAlert?.alertLevel ?? null,
    trendToSeoOverlapCount: trendSeo.matchedCount, trendToSeoOverlapPct: trendSeo.overlapPct,
    missingTrendSeoKeywords: trendSeo.missingKeywords, crossModuleSyncScorePct, harnessScorePct, activeRulesCount,
    pruneCandidateCount, highImpactRulesCount, resourceDrainRulesCount, headlineInsight, recommendedActionLabel, recommendedTarget,
  };
}
