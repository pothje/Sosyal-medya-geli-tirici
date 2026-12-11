import type { EtsySeoAnalysis, EtsySeoTag, StudioProject, TrendSource, WebSearchSnippet } from './studioEngine';

export type EtsyRankingFactorImpact = 'critical' | 'high' | 'moderate';
export type EtsyAlertLevel = 'critical' | 'elevated' | 'advisory';
export type EtsyAlertSourceMode = 'live_search' | 'rss_synthesis';

export interface EtsyAlgorithmSignal {
  id: string;
  factor: string;
  impact: EtsyRankingFactorImpact;
  updateSummary: string;
  actionCue: string;
}

export interface EtsyTagAdditionSuggestion { tag: string; category: string; searchIntent: string; reason: string; }
export interface EtsyTagReplacementSuggestion { currentTag: string; replacementTag: string; reason: string; }
export interface EtsyAlgorithmAdjustments {
  suggestedTitle: string;
  titleReason: string;
  tagsToAdd: EtsyTagAdditionSuggestion[];
  tagsToReplace: EtsyTagReplacementSuggestion[];
}

export interface EtsyAlgorithmAlertPayload {
  id: string;
  projectId: string | null;
  fetchedAt: string;
  sourceMode: EtsyAlertSourceMode;
  alertLevel: EtsyAlertLevel;
  headline: string;
  summary: string;
  signals: EtsyAlgorithmSignal[];
  adjustments: EtsyAlgorithmAdjustments;
  sources: TrendSource[];
}

export function sanitizeEtsy2026Tag(raw: unknown): string {
  const clean = String(raw ?? '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length <= 20) return clean;
  let fit = '';
  for (const word of clean.split(' ')) {
    const next = fit ? `${fit} ${word}` : word;
    if (next.length <= 20) fit = next; else break;
  }
  return (fit || clean.slice(0, 20)).trim();
}

export const buildEtsyAlgorithmAlertSystemInstruction = (): string => [
  'Sen 2026 Etsy arama sıralaması, semantik eşleştirme (AI gift discovery) ve dönüşüm algoritmalarını anlık izleyen kıdemli bir Etsy SEO stratejistisin.',
  'Güncel web kaynaklarına dayanarak 2026 Etsy sıralama faktörlerindeki (başlığın ilk 40 karakterinde net anahtar kelime, mobil başlık okunabilirliği, yapay zeka destekli hediye araması, 13 benzersiz <=20 karakter çok kelimeli uzun kuyruk etiket, kategori/öznitelik uyumu, liste kalite skoru ve kargo/dönüşüm sinyalleri) gerçek zamanlı değişiklikleri özetle.',
  'Ardından kullanıcının aktif ahşap/illüstrasyon puzzle projesi için hemen uygulanabilir bir başlık önerisi (suggestedTitle, en fazla 140 karakter) ve mevcut etiket setini güçlendirecek somut etiket ekleme/değiştirme önerileri üret.',
  'Tüm önerilen Etsy etiketleri İngilizce, küçük harfli ve boşluk dahil EN FAZLA 20 KARAKTER olmalıdır.',
  'Açıklama ve uyarı metinleri net, kısa ve Türkçe olmalıdır. Yalnızca istenen JSON şemasında yanıt ver.',
].join(' ');

export function buildEtsyAlgorithmAlertUserPrompt(
  input: { title: string; concept?: string; hook?: string; visualAnchor?: string; currentTags: string[] },
  webSnippets?: WebSearchSnippet[]
): string {
  const tagsLine = input.currentTags.length > 0 ? input.currentTags.join(', ') : '(Henüz 13 Etsy etiketi tanımlanmamış — baştan yüksek dönüşümlü etiket öner)';
  const lines = [
    'GÖREV: 2026 Etsy arama algoritması ve sıralama faktörlerindeki güncel değişiklikleri tara ve bu puzzle listesi için acil başlık/etiket düzeltmeleri üret.',
    '', `Mevcut Proje Başlığı: ${input.title || 'Wooden Jigsaw Puzzle'}`,
    input.concept ? `Konsept: ${input.concept}` : '',
    input.hook ? `Kanca: ${input.hook}` : '',
    input.visualAnchor ? `Görsel Stil: ${input.visualAnchor.slice(0, 260)}` : '',
    `Mevcut Etsy Etiketleri (${input.currentTags.length}/13): ${tagsLine}`,
  ];
  if (webSnippets?.length) lines.push('', 'Canlı Web / Haber Sinyalleri:', ...webSnippets.map((s, i) => `${i + 1}. ${s.title} — ${s.snippet || s.uri}`));
  lines.push('', 'Çıktıda 3 adet somut 2026 sıralama faktörü sinyali (signals), 1 adet hemen uygulanabilir başlık önerisi (suggestedTitle <= 140 karakter), 3-5 adet eklenecek <=20 karakter İngilizce etiket (tagsToAdd) ve mevcut etiketler varsa 1-3 adet değiştirilecek etiket (tagsToReplace) üret.');
  return lines.filter(Boolean).join('\n');
}

export function normalizeEtsyAlgorithmAlertResponse(
  raw: unknown,
  meta: { projectId: string | null; fallbackTitle: string; currentTags: string[]; sourceMode: EtsyAlertSourceMode; sources: TrendSource[] }
): EtsyAlgorithmAlertPayload {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const lvl = String(rec.alertLevel ?? 'elevated').toLowerCase();
  const alertLevel: EtsyAlertLevel = lvl === 'critical' ? 'critical' : lvl === 'advisory' ? 'advisory' : 'elevated';

  const signals: EtsyAlgorithmSignal[] = (Array.isArray(rec.signals) ? rec.signals : []).slice(0, 4).map((item, idx) => {
    const s = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const imp = String(s.impact ?? 'high').toLowerCase();
    return {
      id: `sig-${Date.now()}-${idx + 1}`,
      factor: String(s.factor ?? `Sıralama Faktörü ${idx + 1}`).trim().slice(0, 96),
      impact: (imp === 'critical' ? 'critical' : imp === 'moderate' ? 'moderate' : 'high') as EtsyRankingFactorImpact,
      updateSummary: String(s.updateSummary ?? '').trim().slice(0, 260),
      actionCue: String(s.actionCue ?? '').trim().slice(0, 200),
    };
  }).filter((s) => Boolean(s.factor && s.updateSummary));

  const adj = rec.adjustments && typeof rec.adjustments === 'object' ? (rec.adjustments as Record<string, unknown>) : {};
  const suggestedTitle = String(adj.suggestedTitle ?? '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140) || meta.fallbackTitle.slice(0, 140);
  const titleReason = String(adj.titleReason ?? '').trim().slice(0, 220) || 'İlk 40 karakterde ürün tipi, parça sayısı ve hediye niyeti öne çıkarıldı.';

  const existingSet = new Set(meta.currentTags.map(sanitizeEtsy2026Tag).filter(Boolean));
  const seenAdd = new Set<string>();
  const tagsToAdd: EtsyTagAdditionSuggestion[] = [];
  for (const item of Array.isArray(adj.tagsToAdd) ? adj.tagsToAdd : []) {
    const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const tag = sanitizeEtsy2026Tag(typeof item === 'string' ? item : obj.tag);
    if (!tag || seenAdd.has(tag) || existingSet.has(tag)) continue;
    seenAdd.add(tag);
    tagsToAdd.push({
      tag,
      category: String(obj.category ?? '2026 SEO').trim().slice(0, 28) || '2026 SEO',
      searchIntent: String(obj.searchIntent ?? 'Yüksek alım niyeti').trim().slice(0, 56) || 'Yüksek alım niyeti',
      reason: String(obj.reason ?? '2026 semantik eşleşme artışı').trim().slice(0, 140),
    });
    if (tagsToAdd.length >= 6) break;
  }

  const seenRep = new Set<string>();
  const tagsToReplace: EtsyTagReplacementSuggestion[] = [];
  for (const item of Array.isArray(adj.tagsToReplace) ? adj.tagsToReplace : []) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const currentTag = sanitizeEtsy2026Tag(obj.currentTag);
    const replacementTag = sanitizeEtsy2026Tag(obj.replacementTag);
    if (!currentTag || !replacementTag || currentTag === replacementTag || seenRep.has(replacementTag)) continue;
    if (existingSet.size > 0 && !existingSet.has(currentTag)) continue;
    seenRep.add(replacementTag);
    tagsToReplace.push({ currentTag, replacementTag, reason: String(obj.reason ?? 'Daha düşük rekabetli uzun kuyruk ifade').trim().slice(0, 140) });
    if (tagsToReplace.length >= 4) break;
  }

  return {
    id: `EAA-${Date.now()}`, projectId: meta.projectId, fetchedAt: new Date().toISOString(), sourceMode: meta.sourceMode, alertLevel,
    headline: String(rec.headline ?? '').trim().slice(0, 150) || '2026 Etsy Algoritması: Başlık İlk 40 Karakter & Semantik Etiket Güncellemesi',
    summary: String(rec.summary ?? '').trim().slice(0, 320) || 'Etsy arama sıralamasında mobil başlık netliği, hediye niyetli uzun kuyruk etiketler ve öznitelik uyumu öncelik kazandı.',
    signals, adjustments: { suggestedTitle, titleReason, tagsToAdd, tagsToReplace }, sources: meta.sources.slice(0, 6),
  };
}

export function applyAlgorithmTagAdjustments(
  existingSeo: EtsySeoAnalysis | null | undefined,
  adjustments: EtsyAlgorithmAdjustments,
  nowIso: string = new Date().toISOString()
): { nextSeo: EtsySeoAnalysis; addedCount: number; replacedCount: number } {
  const baseTags: EtsySeoTag[] = (Array.isArray(existingSeo?.tags) ? existingSeo.tags : []).map((t) => ({
    tag: sanitizeEtsy2026Tag(t.tag), category: t.category || 'Ürün', searchIntent: t.searchIntent || 'Yüksek niyet',
  }));
  const repMap = new Map<string, EtsyTagReplacementSuggestion>();
  for (const r of adjustments.tagsToReplace) {
    const from = sanitizeEtsy2026Tag(r.currentTag);
    const to = sanitizeEtsy2026Tag(r.replacementTag);
    if (from && to && from !== to) repMap.set(from, { ...r, currentTag: from, replacementTag: to });
  }

  const seen = new Set<string>();
  const nextTags: EtsySeoTag[] = [];
  let replacedCount = 0;
  for (const item of baseTags) {
    if (!item.tag) continue;
    const rep = repMap.get(item.tag);
    if (rep && !seen.has(rep.replacementTag)) {
      seen.add(rep.replacementTag);
      nextTags.push({ tag: rep.replacementTag, category: '2026 Alg.', searchIntent: rep.reason.slice(0, 64) || item.searchIntent });
      replacedCount += 1;
    } else if (!seen.has(item.tag)) {
      seen.add(item.tag);
      nextTags.push(item);
    }
  }

  let addedCount = 0;
  for (const s of adjustments.tagsToAdd) {
    const clean = sanitizeEtsy2026Tag(s.tag);
    if (!clean || seen.has(clean) || nextTags.length >= 13) continue;
    seen.add(clean);
    nextTags.push({ tag: clean, category: s.category || '2026 Alg.', searchIntent: s.searchIntent || '2026 yüksek niyet' });
    addedCount += 1;
  }

  return {
    nextSeo: {
      headlineTip: adjustments.titleReason || existingSeo?.headlineTip || 'Başlığın ilk 40 karakterinde ürün türünü, parça sayısını ve hediye niyetini netleştirin.',
      strategySummary: existingSeo?.strategySummary || '2026 Etsy algoritma uyarılarına göre yüksek niyetli uzun kuyruk etiketlerle güncellendi.',
      tags: nextTags.slice(0, 13), analyzedAt: nowIso,
    },
    addedCount, replacedCount,
  };
}

export function buildAlgorithmTitlePatch(project: Pick<StudioProject, 'title'>, suggestedTitle: string): { title: string; changed: boolean } {
  const clean = suggestedTitle.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
  return clean.length < 2 ? { title: project.title, changed: false } : { title: clean, changed: clean !== project.title.trim() };
}
