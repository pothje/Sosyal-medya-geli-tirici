import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeStudioSystemCorrelation } from './studioSystemCorrelation';
import {
  DEFAULT_ETSY_PROFIT_ROAS_INPUTS,
  DEFAULT_MONTHLY_AD_HISTORY,
  computeHistoricalPerformanceSeries,
} from './etsyProfitRoas';
import { createDefaultSkillHarnessState } from './skillHarnessEngine';
import type { StudioProject } from './studioEngine';

function makeTestProject(title: string): StudioProject {
  return {
    id: 'proj-test-1',
    title,
    concept: 'Sıcak atölye ışığında el yapımı botanik ahşap puzzle deneyimi',
    hook: 'İlk parçayı yerleştirdiğiniz an atölye sesi başlar.',
    targetEngine: 'wan',
    aspectRatio: '9:16',
    visualAnchor: 'Warm sunlit birch plywood puzzle table',
    negativePrompt: 'blurry, low contrast, watermark',
    sourceTrendTitle: null,
    productPhoto: null,
    scenes: [
      {
        id: 'scene-1',
        title: 'Açılış',
        durationSec: 4,
        cameraAngle: 'macro_closeup',
        visualNote: 'Ahşap parçanın yuvaya oturması',
        imagePrompt: 'Macro sunlit wooden puzzle piece snapping in',
        motionPrompt: 'Slow macro push-in across birch grain',
        audioCue: 'Crisp wood click',
      },
    ],
    messages: [],
    etsySeo: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };
}

describe('computeStudioSystemCorrelation', () => {
  it('links project readiness, live ROAS summary, Trend Radar >=20% opportunities, and Harness scatter quadrants', () => {
    const project = makeTestProject('Botanik Ahşap Puzzle');
    const roasSummary = computeHistoricalPerformanceSeries(
      DEFAULT_MONTHLY_AD_HISTORY,
      DEFAULT_ETSY_PROFIT_ROAS_INPUTS
    );
    const harness = createDefaultSkillHarnessState();

    const snapshot = computeStudioSystemCorrelation({
      project,
      activeSceneId: project.scenes[0]?.id ?? null,
      trendBulletin: {
        id: 'bull-1',
        scannedAt: '2026-12-01T10:00:00Z',
        platformScope: 'both',
        nicheFocus: 'wooden botanical puzzle',
        headline: 'Botanik Hediye Yükselişi',
        editorialSummary: 'El yapımı ahşap puzzle aramalarında sert artış.',
        trends: [
          {
            id: 'tr-1',
            title: 'Whimsical Botanical Wooden Puzzle',
            platform: 'etsy',
            momentum: 'peak',
            summary: 'Arama hacmi son 30 günde +44% yükseldi.',
            keywords: ['wooden puzzle', 'botanical gift'],
            contentAngle: 'Macro ahşap yerleştirme',
            suggestedHook: '3 saniyede ilk parça sesi',
            suggestedEngine: 'wan',
            searchVolumeGrowthPercent: 44,
          },
        ],
        sources: [],
      },
      roasSummary,
      harness,
    });

    assert.equal(snapshot.totalDesksCount, 8);
    assert.ok(snapshot.blendedRoas !== null && snapshot.blendedRoas > 0);
    assert.equal(snapshot.trendOpportunityCount, 1);
    assert.equal(snapshot.topTrendGrowthPct, 44);
    assert.ok(snapshot.activeRulesCount > 0);
    assert.ok(snapshot.harnessScorePct >= 70);
    assert.ok(snapshot.headlineInsight.length > 10);
  });

  it('reactively updates ROAS & resource drain counts when harness contains underperforming rules', () => {
    const project = makeTestProject('Test Puzzle');
    const roasSummary = computeHistoricalPerformanceSeries(
      DEFAULT_MONTHLY_AD_HISTORY,
      DEFAULT_ETSY_PROFIT_ROAS_INPUTS
    );
    const harness = createDefaultSkillHarnessState();
    harness.rules.push({
      id: 'drain-test-rule',
      skillId: 'sanat_set',
      text: 'Aşırı karmaşık arka plan katmanları ekleyerek odak noktasını dağıt.',
      origin: 'learned',
      status: 'active',
      weight: 0.42,
      uses: 18,
      passCount: 6,
      avgScore: 52,
      createdAt: '2026-11-10T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    });

    const snapshot = computeStudioSystemCorrelation({
      project,
      trendBulletin: null,
      roasSummary,
      harness,
    });

    assert.ok(snapshot.pruneCandidateCount >= 1);
    assert.ok(snapshot.resourceDrainRulesCount >= 1);
    assert.equal(snapshot.recommendedTarget, 'analytics_scatter');
  });

  it('handles null project and null harness gracefully without throwing', () => {
    const roasSummary = computeHistoricalPerformanceSeries(
      [],
      DEFAULT_ETSY_PROFIT_ROAS_INPUTS
    );
    const snapshot = computeStudioSystemCorrelation({
      project: null,
      trendBulletin: null,
      roasSummary,
      harness: null,
    });

    assert.equal(snapshot.readyDesksCount, 0);
    assert.equal(snapshot.totalDesksCount, 8);
    assert.equal(snapshot.blendedRoas, null);
    assert.equal(snapshot.activeRulesCount, 0);
    assert.equal(snapshot.crossModuleSyncScorePct, 0);
  });

  it('correlates Trend keywords directly with Etsy SEO tags and merges missing Trend terms within Etsy 13-tag ceiling', async () => {
    const { computeTrendToSeoAlignment, buildMergedTrendSeoTags } = await import(
      './studioSystemCorrelation'
    );
    const project = makeTestProject('Botanical Wooden Puzzle');
    project.etsySeo = {
      headlineTip: 'Test tip',
      strategySummary: 'Test strategy',
      analyzedAt: '2026-12-01T00:00:00Z',
      tags: [
        { tag: 'wooden puzzle', category: 'Core', searchIntent: 'Buying' },
        { tag: 'jigsaw gift', category: 'Gift', searchIntent: 'Buying' },
      ],
    };
    project.trendTips = [
      {
        id: 'tip-1',
        title: 'Botanical Owl Gift',
        platform: 'etsy',
        momentum: 'peak',
        searchVolumeGrowthPercent: 38,
        summary: 'Surging botanical wooden puzzle trend',
        keywords: ['wooden puzzle', 'botanical gift', 'owl wood art'],
        contentAngle: 'Macro',
        suggestedHook: 'Listen to wood',
        suggestedEngine: 'wan',
        attachedAt: '2026-12-02T00:00:00Z',
      },
    ];

    const alignment = computeTrendToSeoAlignment(project, null);
    assert.equal(alignment.totalTrendKeywords, 3);
    assert.equal(alignment.matchedCount, 1);
    assert.deepEqual(alignment.missingKeywords, ['botanical gift', 'owl wood art']);

    const { nextSeo, addedTags } = buildMergedTrendSeoTags(
      project.etsySeo,
      alignment.missingKeywords
    );
    assert.deepEqual(addedTags, ['botanical gift', 'owl wood art']);
    assert.equal(nextSeo.tags.length, 4);

    // Re-evaluating alignment after merge yields 100% overlap
    project.etsySeo = nextSeo;
    const afterAlignment = computeTrendToSeoAlignment(project, null);
    assert.equal(afterAlignment.overlapPct, 100);
    assert.equal(afterAlignment.missingKeywords.length, 0);
  });

  it('filters out off-niche global Trend Radar bulletins (e.g. leather belt) from wooden puzzle SEO alignment', async () => {
    const { isTrendBulletinRelevantToProject, computeTrendToSeoAlignment } = await import(
      './studioSystemCorrelation'
    );
    const puzzleProject = makeTestProject('Hand Painted Wooden Puzzle 500 Piece');
    const leatherBulletin = {
      id: 'bull-leather',
      scannedAt: '2026-12-01T10:00:00Z',
      platformScope: 'both' as const,
      nicheFocus: 'leather belt',
      headline: 'Leather Belt Trend Matrix',
      editorialSummary: 'Handmade leather belts rising on Etsy.',
      trends: [
        {
          id: 'tr-belt-1',
          title: 'Mens Full Grain Leather Belt',
          platform: 'etsy' as const,
          momentum: 'rising' as const,
          summary: '+35% search volume growth',
          keywords: ['durable leather', 'handmade belt', 'mens leather belt'],
          contentAngle: 'Workshop craft',
          suggestedHook: 'One belt for 20 years',
          suggestedEngine: 'wan' as const,
          searchVolumeGrowthPercent: 35,
        },
      ],
      sources: [],
    };

    assert.equal(isTrendBulletinRelevantToProject(puzzleProject, leatherBulletin), false);
    const alignment = computeTrendToSeoAlignment(puzzleProject, leatherBulletin);
    assert.equal(alignment.nicheMismatch, true);
    assert.equal(alignment.bulletinNicheFocus, 'leather belt');
    assert.equal(alignment.missingKeywords.length, 0);
  });

  it('resolves true <=140-char Etsy listingTitle instead of rendering long advisory headlineTip prose', async () => {
    const { resolveEtsyListingTitle, normalizeEtsySeoResponse } = await import('./studioEngine');
    const legacySeo = normalizeEtsySeoResponse({
      headlineTip:
        "İlk 40 karakter 'Wooden Jigsaw Puzzle 500 Piece' ifadesini içererek hem arama motoruna hem de kullanıcıya net bilgi veriyor. Hediye niyetini (Christmas Gift) başlığın ortasına çekerek tıklama oranını optimize ettim.",
      strategySummary: 'Strateji özeti.',
      tags: [{ tag: 'wooden puzzle', category: 'Core', searchIntent: 'Buying' }],
    });

    const resolvedFallback = resolveEtsyListingTitle(
      legacySeo,
      'Hand Painted Wooden Puzzle 500 Piece | Botanical Art Jigsaw'
    );
    assert.ok(resolvedFallback.length <= 140);
    assert.equal(
      resolvedFallback,
      'Hand Painted Wooden Puzzle 500 Piece | Botanical Art Jigsaw'
    );

    const explicitSeo = normalizeEtsySeoResponse({
      listingTitle:
        'Botanical Wooden Jigsaw Puzzle 500 Piece | Laser Cut Birch Art Gift for Adults & Nature Lovers',
      headlineTip: 'İlk 40 karakterde ana ürün terimini öne çıkardık.',
      strategySummary: 'Özet.',
      tags: [{ tag: 'wooden puzzle', category: 'Core', searchIntent: 'Buying' }],
    });
    const resolvedExplicit = resolveEtsyListingTitle(explicitSeo, 'Fallback');
    assert.ok(resolvedExplicit.length <= 140);
    assert.ok(resolvedExplicit.startsWith('Botanical Wooden Jigsaw Puzzle'));
  });

  it('hydrates per-project ROAS data cleanly when switching active projects', async () => {
    const { createInitialStudioSystemState, studioSystemReducer } = await import(
      './studioSystemReducer'
    );
    const projA = makeTestProject('Project A');
    projA.id = 'PRJ-001';
    projA.roasData = {
      inputs: { ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS, adSpend: 420, unitsSold: 38 },
      entries: DEFAULT_MONTHLY_AD_HISTORY,
      activePresetId: null,
      updatedAt: '2026-12-06T12:00:00Z',
    };
    const projB = makeTestProject('Project B');
    projB.id = 'PRJ-002';
    projB.roasData = {
      inputs: { ...DEFAULT_ETSY_PROFIT_ROAS_INPUTS, adSpend: 95, unitsSold: 12 },
      entries: DEFAULT_MONTHLY_AD_HISTORY.slice(0, 3),
      activePresetId: 'scale',
      updatedAt: '2026-12-06T12:05:00Z',
    };

    let st = createInitialStudioSystemState();
    st = studioSystemReducer(st, { type: 'BOOT_HYDRATE', projects: [projA, projB] });
    assert.equal(st.roas.inputs.adSpend, 420);
    assert.equal(st.roas.inputs.unitsSold, 38);

    st = studioSystemReducer(st, { type: 'STUDIO_SELECT_PROJECT', projectId: 'PRJ-002' });
    assert.equal(st.roas.inputs.adSpend, 95);
    assert.equal(st.roas.entries.length, 3);
    assert.equal(st.roas.activePresetId, 'scale');
  });
});
