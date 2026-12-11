import {
  SkillHarnessState,
  computeRuleSimilarity,
} from './skillHarnessEngine';
import { StudioSubAgentId } from './studioSubAgents';

export type EtsyNicheScenarioId =
  | 'high_competition'
  | 'low_trend_volume'
  | 'gift_season_peak'
  | 'premium_handmade';

export interface EtsyNicheScenarioMeta {
  id: EtsyNicheScenarioId;
  label: string;
  englishTag: string;
  description: string;
}

export interface SkillRuleTemplate {
  id: string;
  scenarioId: EtsyNicheScenarioId;
  skillId: StudioSubAgentId;
  title: string;
  rationale: string;
  ruleText: string;
  recommendedWeight: number;
  impactLabel: string;
}

export interface TemplateOverlapDiagnostics {
  alreadyCovered: boolean;
  maxSimilarityPct: number;
  closestRuleText: string | null;
}

export const ETSY_NICHE_SCENARIOS: EtsyNicheScenarioMeta[] = [
  {
    id: 'high_competition',
    label: 'Yüksek Rekabet',
    englishTag: 'High Competition',
    description:
      'Yoğun Etsy kategorilerinde ilk 1.5 saniyede scroll durduran güçlü görsel farklılaşma ve net doku kontrastı.',
  },
  {
    id: 'low_trend_volume',
    label: 'Düşük Trend Hacmi',
    englishTag: 'Low Trend Volume',
    description:
      'Niş ve düşük arama hacimli ürünlerde kullanım senaryosunu anında anlatan talep yaratıcı hikaye kurgusu.',
  },
  {
    id: 'gift_season_peak',
    label: 'Hediye Sezonu',
    englishTag: 'Gift Season Peak',
    description:
      'Hediye alıcıları için kutu açılışı, sıcaklık ve duygusal bağ odaklı dönüşüm artırıcı sahne kuralları.',
  },
  {
    id: 'premium_handmade',
    label: 'Premium El Yapımı',
    englishTag: 'High-Ticket Craft',
    description:
      'Yüksek fiyatlı el işçiliği ürünlerde zanaat detayını, malzeme gerçekliğini ve stüdyo kalitesini kanıtlayan kurallar.',
  },
];

export const SKILL_RULE_TEMPLATE_LIBRARY: SkillRuleTemplate[] = [
  // ── HIGH COMPETITION (Yüksek Rekabet) ─────────────────────────────────────────
  {
    id: 'tpl-hc-sanat-contrast',
    scenarioId: 'high_competition',
    skillId: 'sanat_set',
    title: 'Rakip Kırıcı Yüzey & Prop Kontrastı',
    rationale:
      'Benzer ahşap/el işi listelemeler arasında ürün siluetini anında ayırmak için koyu-mat zemin ve tek odak prop kullanır.',
    ruleText:
      'Use a high-contrast matte background with at most two complementary props so the hero product silhouette pops instantly in crowded Etsy search feeds.',
    recommendedWeight: 0.94,
    impactLabel: 'CTR + · Görsel Ayrışma',
  },
  {
    id: 'tpl-hc-kurgu-hook',
    scenarioId: 'high_competition',
    skillId: 'kurgu_hareket',
    title: 'İlk 1.5 sn Scroll-Stopper Mikro Hareket',
    rationale:
      'Rekabetçi feed akışında izleyiciyi tutmak için ilk 1.5 saniyeye net bir fiziksel aksiyon (parça yerleşimi veya dönüş) sabitler.',
    ruleText:
      'Start every scene with an immediate tactile hero action inside the first 1.5 seconds before settling into a clean 24fps glide to stop feed scrolling.',
    recommendedWeight: 0.95,
    impactLabel: 'Tutunma + · İlk 1.5sn',
  },
  {
    id: 'tpl-hc-kamera-macro',
    scenarioId: 'high_competition',
    skillId: 'goruntu_kamera',
    title: 'Makro Doku + Güvenli Metin Kadrajı',
    rationale:
      'Mobil Etsy ve Reels ekranlarında hem kaliteyi kanıtlayan 85mm makro detayı hem de kapak başlığı için temiz üst boşluk korur.',
    ruleText:
      'Frame hero craftsmanship at 85mm shallow depth of field while reserving top 18% negative space for crisp Etsy video thumbnail clarity.',
    recommendedWeight: 0.91,
    impactLabel: 'Kalite Algısı · 9:16',
  },
  {
    id: 'tpl-hc-master-differentiator',
    scenarioId: 'high_competition',
    skillId: 'master_prompt',
    title: 'Rekabetçi Farklılaştırıcı Master Kilit',
    rationale:
      'Final video promptunda jenerik stok görünümünü engelleyip benzersiz el işçiliği kusurlarını ve gerçek optik derinliği kilitler.',
    ruleText:
      'Reject generic stock-video gloss in the final prompt; lock authentic handcrafted micro-imperfections, crisp edge contrast, and true optical bokeh.',
    recommendedWeight: 0.93,
    impactLabel: 'Stok Görünüm Engeli',
  },

  // ── LOW TREND VOLUME (Düşük Trend Hacmi) ──────────────────────────────────────
  {
    id: 'tpl-ltv-sanat-context',
    scenarioId: 'low_trend_volume',
    skillId: 'sanat_set',
    title: 'Kullanım Senaryosu & Yaşam Alanı Bağlamı',
    rationale:
      'Düşük arama hacimli niş ürünlerde alıcının “bunu nerede kullanırım?” sorusunu ilk karede yanıtlayan gerçek yaşam mekanı kurar.',
    ruleText:
      'Stage the product inside a clear real-life home or desk setting so first-time viewers immediately understand scale, purpose, and gifting context.',
    recommendedWeight: 0.92,
    impactLabel: 'Anlaşılırlık + · Niş',
  },
  {
    id: 'tpl-ltv-kurgu-story',
    scenarioId: 'low_trend_volume',
    skillId: 'kurgu_hareket',
    title: 'Problem-Çözüm / Dönüşüm Ritim Akışı',
    rationale:
      'Ürünü önceden aramayan izleyicilerde merak uyandırmak için ham parçadan tamamlanmış deneyime doğru 3 adımlı görsel keşif kurgular.',
    ruleText:
      'Structure motion as a 3-beat discovery arc (curiosity detail -> hands-on interaction -> finished reveal) to create demand in low-search niches.',
    recommendedWeight: 0.91,
    impactLabel: 'Keşif & Kaydetme +',
  },
  {
    id: 'tpl-ltv-isik-editorial',
    scenarioId: 'low_trend_volume',
    skillId: 'isik_renk',
    title: 'Pinterest & Etsy Keşfet Doğal Gün Işığı',
    rationale:
      'Düşük trend hacminde organik Pinterest ve sosyal paylaşım kaydetmelerini artırmak için sıcak-doğal editoryal renk dengesi uygular.',
    ruleText:
      'Use warm natural window key light (4200K) with soft organic shadows and true-to-life saturation tailored for Pinterest saves and Etsy discovery.',
    recommendedWeight: 0.9,
    impactLabel: 'Organik Kaydetme +',
  },
  {
    id: 'tpl-ltv-ses-asmr',
    scenarioId: 'low_trend_volume',
    skillId: 'ses_foley',
    title: 'Merak Uyandıran Dokunsal ASMR Girişi',
    rationale:
      'Sessiz niş kategorilerde izlenme süresini uzatmak için ürün malzemesine özgü temiz, abartısız foley sesiyle dikkat çeker.',
    ruleText:
      'Lead with a crisp, authentic material foley sound (wood click, linen brush, leather tap) under a calm ambient bed to boost watch completion.',
    recommendedWeight: 0.89,
    impactLabel: 'İzlenme Süresi +',
  },

  // ── GIFT SEASON PEAK (Hediye Sezonu) ──────────────────────────────────────────
  {
    id: 'tpl-gs-sanat-unboxing',
    scenarioId: 'gift_season_peak',
    skillId: 'sanat_set',
    title: 'Hediye Kutu Açılışı & Mevsimsel Dokunuş',
    rationale:
      'Hediye alıcılarına paket kalitesini ve özel an hissini göstermek için rafine kraft/keten ambalaj ve sade sezon aksanı ekler.',
    ruleText:
      'Include refined gift-ready packaging cues (kraft box, linen ribbon, subtle seasonal botanicals) without overcrowding or hiding the hero craft.',
    recommendedWeight: 0.93,
    impactLabel: 'Hediye Dönüşümü +',
  },
  {
    id: 'tpl-gs-isik-warmth',
    scenarioId: 'gift_season_peak',
    skillId: 'isik_renk',
    title: 'Altın Saat 3200K Sıcak Hediye Atmosferi',
    rationale:
      'Duygusal satın alma kararını güçlendirmek için 3200K sıcak yan ışık ve hafif arka plan derinliği ile davetkar atmosfer yaratır.',
    ruleText:
      'Apply warm 3200K golden-hour side lighting with soft amber rim highlights while preserving accurate natural product colors for buyer trust.',
    recommendedWeight: 0.92,
    impactLabel: 'Duygusal Bağ +',
  },

  // ── PREMIUM HANDMADE (Premium El Yapımı) ──────────────────────────────────────
  {
    id: 'tpl-ph-kamera-artisan',
    scenarioId: 'premium_handmade',
    skillId: 'goruntu_kamera',
    title: 'Zanaat Kanıtı Yavaş Dolly-In & El Ölçeği',
    rationale:
      'Yüksek fiyatlı el yapımı ürünlerde güven ve değer algısını artırmak için kontrollü yavaş yaklaşma ve doğal el etkileşimi çeker.',
    ruleText:
      'Execute a slow, stabilized macro dolly-in with natural human hand scale so craftsmanship precision justifies premium Etsy pricing.',
    recommendedWeight: 0.94,
    impactLabel: 'Premium Değer Algısı',
  },
  {
    id: 'tpl-ph-ses-atelier',
    scenarioId: 'premium_handmade',
    skillId: 'ses_foley',
    title: 'Minimalist Atölye Akustiği & Sıfır Gürültü',
    rationale:
      'Ucuz stok müzik yerine yakın mikrofonlanmış atölye dokuları ve ferah akustik boşlukla lüks zanaat imajı oluşturur.',
    ruleText:
      'Layer intimate close-mic material textures with restrained acoustic room tone and zero harsh synth transients to reinforce luxury artisan quality.',
    recommendedWeight: 0.9,
    impactLabel: 'Lüks Atölye Hissi',
  },
];

export function getScenarioMeta(scenarioId: EtsyNicheScenarioId): EtsyNicheScenarioMeta {
  return (
    ETSY_NICHE_SCENARIOS.find((s) => s.id === scenarioId) ?? ETSY_NICHE_SCENARIOS[0]
  );
}

export function filterSkillRuleTemplates(
  templates: SkillRuleTemplate[],
  filters: {
    scenarioId?: EtsyNicheScenarioId | 'all';
    skillId?: StudioSubAgentId | 'all';
    query?: string;
  }
): SkillRuleTemplate[] {
  const q = (filters.query ?? '').trim().toLowerCase();
  return templates.filter((tpl) => {
    if (filters.scenarioId && filters.scenarioId !== 'all' && tpl.scenarioId !== filters.scenarioId) {
      return false;
    }
    if (filters.skillId && filters.skillId !== 'all' && tpl.skillId !== filters.skillId) {
      return false;
    }
    if (q) {
      const scenario = getScenarioMeta(tpl.scenarioId);
      const haystack = `${tpl.title} ${tpl.rationale} ${tpl.ruleText} ${tpl.impactLabel} ${scenario.label} ${scenario.englishTag}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function detectTemplateOverlapWithHarness(
  template: SkillRuleTemplate,
  harness: SkillHarnessState | null
): TemplateOverlapDiagnostics {
  if (!harness) {
    return { alreadyCovered: false, maxSimilarityPct: 0, closestRuleText: null };
  }
  const activePeers = harness.rules.filter(
    (r) => r.skillId === template.skillId && r.status === 'active'
  );
  let maxSim = 0;
  let closestRuleText: string | null = null;
  for (const peer of activePeers) {
    const sim = computeRuleSimilarity(template.ruleText, peer.text);
    if (sim > maxSim) {
      maxSim = sim;
      closestRuleText = peer.text;
    }
  }
  const pct = Math.round(maxSim * 100);
  return {
    alreadyCovered: pct >= 55,
    maxSimilarityPct: pct,
    closestRuleText: pct >= 35 ? closestRuleText : null,
  };
}
