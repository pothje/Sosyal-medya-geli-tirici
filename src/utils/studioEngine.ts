import type { PlatformId, PlatformProductionBible } from './productionBible';
import { getSeedBlueprintsForProject, sanitizePlatformBlueprintsMap } from './productionBible';
import type { SceneStudioPipeline } from './studioSubAgents';
import { buildSeedFirstScenePipeline, sanitizeSceneStudioPipeline } from './studioSubAgents';
import {
  DEFAULT_ETSY_PROFIT_ROAS_INPUTS, normalizeDailyAdEntries,
  type DailyAdPerformanceEntry, type EtsyProfitRoasInputs,
} from './etsyProfitRoas';
import {
  DEFAULT_PROJECT_VOICE_PROFILE, ProjectVoiceProfile, buildVoiceDirectiveBlock,
  getVoiceTonePresetMeta, resolveProjectVoiceProfile, sanitizeProjectVoiceProfile,
} from './studioVoiceProfile';

export type { ProjectVoiceProfile, VoiceTonePresetId } from './studioVoiceProfile';

export type VideoEngine = 'wan' | 'minimax' | 'ltx';
export type AspectRatio = '9:16' | '16:9';
export type CameraAngle = 'macro_closeup' | 'overhead_flatlay' | 'detail_pan' | 'wide_establishing' | 'dolly_push';
export type TrendPlatformScope = 'both' | 'etsy' | 'pinterest';
export type TrendMomentum = 'peak' | 'rising' | 'emerging';

export interface ProductPhotoAnchor {
  filename: string; url: string; mimeType: string; analysisSummary: string;
  palette: string[]; lightingMood: string; materialNotes: string; uploadedAt: string;
}

export interface StudioScene {
  id: string; title: string; durationSec: number; cameraAngle: CameraAngle;
  visualNote: string; imagePrompt: string; motionPrompt: string; audioCue: string;
  studioPipeline?: SceneStudioPipeline;
}

export interface DirectorMessage {
  id: string; role: 'user' | 'director'; text: string; appliedChanges: string[]; createdAt: string;
}

export interface EtsySeoTag { tag: string; category: string; searchIntent: string; }

export interface EtsySeoAnalysis {
  listingTitle?: string; headlineTip: string; strategySummary: string; tags: EtsySeoTag[]; analyzedAt: string;
}

export interface ProjectRoasData {
  inputs: EtsyProfitRoasInputs; entries: DailyAdPerformanceEntry[]; activePresetId: string | null; updatedAt: string;
}

export interface ProjectTrendTip {
  id: string; title: string; platform: 'etsy' | 'pinterest' | 'both'; momentum: TrendMomentum;
  searchVolumeGrowthPercent?: number; summary: string; keywords: string[];
  contentAngle: string; suggestedHook: string; suggestedEngine: VideoEngine; attachedAt: string;
}

export interface StudioProject {
  id: string; title: string; targetEngine: VideoEngine; aspectRatio: AspectRatio;
  concept: string; hook: string; visualAnchor: string; negativePrompt: string;
  sourceTrendTitle: string | null; productPhoto: ProductPhotoAnchor | null;
  scenes: StudioScene[]; messages: DirectorMessage[]; etsySeo: EtsySeoAnalysis | null;
  trendTips?: ProjectTrendTip[]; platformBlueprints?: Partial<Record<PlatformId, PlatformProductionBible>>;
  voiceProfile?: ProjectVoiceProfile; roasData?: ProjectRoasData; createdAt: string; updatedAt: string;
}

export interface TrendItem {
  id: string; title: string; platform: 'etsy' | 'pinterest' | 'both'; momentum: TrendMomentum;
  searchVolumeGrowthPercent?: number; summary: string; keywords: string[];
  contentAngle: string; suggestedHook: string; suggestedEngine: VideoEngine;
}

export interface TrendSource { title: string; uri: string; }
export interface TrendBulletin {
  id: string; scannedAt: string; platformScope: TrendPlatformScope; nicheFocus: string;
  headline: string; editorialSummary: string; trends: TrendItem[]; sources: TrendSource[];
}
export interface WebSearchSnippet { title: string; uri: string; snippet: string; }

export const TREND_DND_MIME = 'application/x-parcastrateji-trend';

export const VIDEO_ENGINE_META: Record<VideoEngine, { label: string; shortLabel: string; styleHint: string }> = {
  wan: { label: 'Wan 2.1 (I2V)', shortLabel: 'Wan 2.1', styleHint: 'Akıcı mikro kamera hareketi, gerçekçi ahşap/kâğıt dokusu ve yumuşak sinematik derinlik' },
  minimax: { label: 'MiniMax H3', shortLabel: 'MiniMax H3', styleHint: 'Doğal el/parça fiziği, istikrarlı ışık geçişi ve net kesim hatları' },
  ltx: { label: 'LTX 2.5', shortLabel: 'LTX 2.5', styleHint: 'Hızlı ritimli kurgu, kontrollü dolly/pan hareketi ve düşük hareket bozulması' },
};

export const CAMERA_ANGLE_META: Record<CameraAngle, { label: string; shortLabel: string; promptCue: string }> = {
  macro_closeup: { label: 'Makro Yakın Çekim', shortLabel: 'Makro Yakın', promptCue: 'extreme macro 85mm close-up, shallow depth of field' },
  overhead_flatlay: { label: 'Üstten Düz (Flatlay)', shortLabel: 'Üstten Düz', promptCue: 'top-down 90-degree flatlay overhead shot' },
  detail_pan: { label: 'Detay Kaydırma (Pan)', shortLabel: 'Detay Pan', promptCue: 'slow horizontal lateral detail pan across puzzle surface' },
  dolly_push: { label: 'Yavaş Yaklaşma (Dolly)', shortLabel: 'Dolly İleri', promptCue: 'smooth slow push-in dolly shot toward center focal piece' },
  wide_establishing: { label: 'Geniş Masa Açısı', shortLabel: 'Geniş Açı', promptCue: 'warm wide-angle studio table establishing shot' },
};

export const DIRECTOR_QUICK_COMMANDS: Array<{ id: string; label: string; prompt: string }> = [
  { id: 'hooks', label: '3 Doğal Açılış Öner', prompt: 'Bu ürün için reklam sloganı gibi durmayan, gerçek bir insanın günlük konuşmasında söyleyeceği 3 doğal açılış cümlesi öner ve en samimi olanı projenin ana kancası yap.' },
  { id: 'flow30', label: '30 sn Akışı Kur', prompt: 'Mevcut ürün ve konuşma tonunu kullanarak toplamı tam 30 saniye eden, 4 veya 5 sahnelik doğal ve uygulanabilir çekim planı ile ilk kare + I2V hareket promptlarını oluştur.' },
  { id: 'prompts', label: 'Dili Doğallaştır', prompt: 'Projedeki başlık, ana kanca ve sahne notlarında reklam/slogan havası taşıyan tüm cümleleri temizleyip günlük konuşma dilinde, sade ve gerçekçi hale getir.' },
  { id: 'tighten', label: 'Süreyi 30 sn Sabitle', prompt: 'Mevcut sahnelerin akışını ve doğal üslubunu bozmadan sürelerini tam 30 saniyeye dengele, gereksiz tekrarları temizle.' },
];

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VALID_PROJECT_ID_RE = /^PRJ-\d{3,6}$/;
const VALID_UPLOAD_FILENAME_RE = /^[a-z0-9_-]{6,64}\.(?:jpg|jpeg|png|webp)$/i;

export const isValidProjectId = (id: string) => typeof id === 'string' && VALID_PROJECT_ID_RE.test(id);
export const isValidUploadFilename = (name: string) => typeof name === 'string' && VALID_UPLOAD_FILENAME_RE.test(name);

export function normalizeVideoEngine(raw: unknown): VideoEngine {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val === 'minimax' || val.includes('minimax') || val.includes('h3')) return 'minimax';
  if (val === 'ltx' || val.includes('ltx')) return 'ltx';
  return 'wan';
}

export const normalizeAspectRatio = (raw: unknown): AspectRatio => (String(raw ?? '').trim() === '16:9' ? '16:9' : '9:16');

export function normalizeCameraAngle(raw: unknown): CameraAngle {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val === 'overhead_flatlay' || val.includes('overhead') || val.includes('flatlay') || val.includes('üstten')) return 'overhead_flatlay';
  if (val === 'detail_pan' || val.includes('pan') || val.includes('detay')) return 'detail_pan';
  if (val === 'dolly_push' || val.includes('dolly') || val.includes('yaklaş')) return 'dolly_push';
  if (val === 'wide_establishing' || val.includes('wide') || val.includes('geniş')) return 'wide_establishing';
  return 'macro_closeup';
}

export const clampDurationSec = (val: unknown) => { const n = Number(val); return Number.isFinite(n) ? Math.max(1, Math.min(20, Math.round(n * 2) / 2)) : 5; };

export function sanitizeHexPalette(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const str = String(item ?? '').trim().toUpperCase();
    if (/^#[0-9A-F]{6}$/.test(str) && !seen.has(str)) { seen.add(str); out.push(str); if (out.length >= 5) break; }
  }
  return out;
}

export function sanitizeScenes(raw: unknown): StudioScene[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 12).map((item, idx) => {
    const rec = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const studioPipeline = sanitizeSceneStudioPipeline(rec.studioPipeline);
    return {
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 32) : `sc-${idx + 1}`,
      title: String(rec.title ?? `Sahne ${idx + 1}`).trim().slice(0, 90) || `Sahne ${idx + 1}`,
      durationSec: clampDurationSec(rec.durationSec ?? rec.durationSeconds ?? 6),
      cameraAngle: normalizeCameraAngle(rec.cameraAngle),
      visualNote: String(rec.visualNote ?? rec.description ?? '').trim().slice(0, 400),
      imagePrompt: String(rec.imagePrompt ?? '').trim().slice(0, 1600),
      motionPrompt: String(rec.motionPrompt ?? rec.videoPrompt ?? '').trim().slice(0, 1600),
      audioCue: String(rec.audioCue ?? '').trim().slice(0, 320),
      ...(studioPipeline ? { studioPipeline } : {}),
    };
  });
}

export function parseOptionalSearchVolumeGrowth(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(Math.max(-50, Math.min(300, raw)));
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[+%\s]/g, '').replace(',', '.');
    if (!cleaned) return undefined;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return Math.round(Math.max(-50, Math.min(300, parsed)));
  }
  return undefined;
}

export function sanitizeTrendTips(raw: unknown): ProjectTrendTip[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ProjectTrendTip[] = [];
  for (let idx = 0; idx < raw.length; idx++) {
    const item = raw[idx];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = String(rec.title ?? '').trim().slice(0, 120);
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const rawPlat = String(rec.platform ?? 'both').toLowerCase();
    const rawMom = String(rec.momentum ?? 'rising').toLowerCase();
    const growth = parseOptionalSearchVolumeGrowth(rec.searchVolumeGrowthPercent);
    out.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 48) : `tip-${idx + 1}`,
      title, platform: rawPlat === 'etsy' ? 'etsy' : rawPlat === 'pinterest' ? 'pinterest' : 'both',
      momentum: rawMom === 'peak' ? 'peak' : rawMom === 'emerging' ? 'emerging' : 'rising',
      ...(growth !== undefined ? { searchVolumeGrowthPercent: growth } : {}),
      summary: String(rec.summary ?? '').trim().slice(0, 340),
      keywords: Array.isArray(rec.keywords) ? rec.keywords.map((k) => String(k ?? '').trim().slice(0, 36)).filter(Boolean).slice(0, 6) : [],
      contentAngle: String(rec.contentAngle ?? '').trim().slice(0, 340),
      suggestedHook: String(rec.suggestedHook ?? '').trim().slice(0, 260),
      suggestedEngine: normalizeVideoEngine(rec.suggestedEngine ?? rec.suggestedModel),
      attachedAt: typeof rec.attachedAt === 'string' && rec.attachedAt.trim() ? rec.attachedAt.trim() : new Date().toISOString(),
    });
    if (out.length >= 8) break;
  }
  return out;
}

export function attachTrendTipToList(existing: ProjectTrendTip[] | undefined, trend: TrendItem, nowIso = new Date().toISOString()): { next: ProjectTrendTip[]; added: boolean } {
  const current = sanitizeTrendTips(existing ?? []);
  const normTitle = trend.title.trim().toLowerCase();
  if (current.some((t) => t.id === trend.id || t.title.trim().toLowerCase() === normTitle)) return { next: current, added: false };
  const growth = parseOptionalSearchVolumeGrowth(trend.searchVolumeGrowthPercent);
  const tip: ProjectTrendTip = {
    id: trend.id || `tip-${Date.now()}`, title: trend.title.trim().slice(0, 120),
    platform: trend.platform, momentum: trend.momentum,
    ...(growth !== undefined ? { searchVolumeGrowthPercent: growth } : {}),
    summary: trend.summary.trim().slice(0, 340), keywords: trend.keywords.slice(0, 6),
    contentAngle: trend.contentAngle.trim().slice(0, 340), suggestedHook: trend.suggestedHook.trim().slice(0, 260),
    suggestedEngine: normalizeVideoEngine(trend.suggestedEngine), attachedAt: nowIso,
  };
  return { next: [tip, ...current].slice(0, 8), added: true };
}

export const removeTrendTipFromList = (existing: ProjectTrendTip[] | undefined, tipId: string) => (existing ?? []).filter((t) => t.id !== tipId);

export function parseDraggedTrendPayload(raw: string): TrendItem | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const title = String(parsed.title ?? '').trim();
    if (!title) return null;
    const rawPlat = String(parsed.platform ?? 'both').toLowerCase();
    const rawMom = String(parsed.momentum ?? 'rising').toLowerCase();
    const growth = parseOptionalSearchVolumeGrowth(parsed.searchVolumeGrowthPercent);
    return {
      id: String(parsed.id ?? `tr-${Date.now()}`), title: title.slice(0, 120),
      platform: rawPlat === 'etsy' ? 'etsy' : rawPlat === 'pinterest' ? 'pinterest' : 'both',
      momentum: rawMom === 'peak' ? 'peak' : rawMom === 'emerging' ? 'emerging' : 'rising',
      ...(growth !== undefined ? { searchVolumeGrowthPercent: growth } : {}),
      summary: String(parsed.summary ?? '').trim().slice(0, 340),
      keywords: Array.isArray(parsed.keywords) ? parsed.keywords.map((k) => String(k ?? '').trim()).filter(Boolean).slice(0, 6) : [],
      contentAngle: String(parsed.contentAngle ?? '').trim().slice(0, 340),
      suggestedHook: String(parsed.suggestedHook ?? '').trim().slice(0, 260),
      suggestedEngine: normalizeVideoEngine(parsed.suggestedEngine),
    };
  } catch { return null; }
}

export interface DurationEvaluation {
  totalSec: number; targetSec: number; deltaSec: number;
  status: 'empty' | 'under' | 'exact' | 'over'; progressPct: number; label: string;
  segments: Array<{ id: string; index: number; title: string; startSec: number; endSec: number; durationSec: number; widthPct: number; timecode: string }>;
}

function formatStamp(sec: number): string {
  const safe = Math.max(0, Math.round(sec * 10) / 10);
  const mins = Math.floor(safe / 60);
  const rem = Math.round((safe - mins * 60) * 10) / 10;
  const whole = Math.floor(rem);
  const frac = Math.round((rem - whole) * 10);
  return frac > 0 ? `${mins}:${String(whole).padStart(2, '0')}.${frac}` : `${mins}:${String(whole).padStart(2, '0')}`;
}

export const formatTimecodeRange = (startSec: number, durationSec: number) => `${formatStamp(startSec)}–${formatStamp(startSec + Math.max(0, durationSec))}`;

export function evaluateDurationTarget(scenes: StudioScene[], targetSec = 30): DurationEvaluation {
  const safeTarget = Math.max(5, targetSec);
  let cursor = 0;
  const rawSegments = scenes.map((scene, index) => {
    const dur = Math.max(0, Number(scene.durationSec) || 0);
    const startSec = Math.round(cursor * 10) / 10;
    const endSec = Math.round((cursor + dur) * 10) / 10;
    cursor = endSec;
    return { id: scene.id, index, title: scene.title, startSec, endSec, durationSec: dur, timecode: formatTimecodeRange(startSec, dur) };
  });
  const totalSec = Math.round(cursor * 10) / 10;
  const deltaSec = Math.round((totalSec - safeTarget) * 10) / 10;
  const denom = Math.max(safeTarget, totalSec, 1);
  const segments = rawSegments.map((seg) => ({ ...seg, widthPct: Math.round((seg.durationSec / denom) * 1000) / 10 }));
  if (!scenes.length || totalSec === 0) {
    return { totalSec: 0, targetSec: safeTarget, deltaSec: -safeTarget, status: 'empty', progressPct: 0, label: `0 / ${safeTarget} sn · Sahne ekleyin`, segments };
  }
  const status: DurationEvaluation['status'] = Math.abs(deltaSec) <= 0.05 ? 'exact' : deltaSec < 0 ? 'under' : 'over';
  const label = status === 'exact' ? `${totalSec} / ${safeTarget} sn · Hedefle tam uyumlu` : status === 'under' ? `${totalSec} / ${safeTarget} sn · ${Math.abs(deltaSec)} sn eksik` : `${totalSec} / ${safeTarget} sn · ${deltaSec} sn fazla`;
  return { totalSec, targetSec: safeTarget, deltaSec, status, progressPct: Math.min(100, Math.round((totalSec / safeTarget) * 100)), label, segments };
}

export function buildProjectMarkdownPack(project: StudioProject): string {
  const engine = VIDEO_ENGINE_META[project.targetEngine];
  const duration = evaluateDurationTarget(project.scenes, 30);
  const lines: string[] = [
    `# ${project.title}`, `- **Proje Kodu**: ${project.id}`, `- **Hedef Video Motoru**: ${engine.label}`,
    `- **En-Boy Oranı**: ${project.aspectRatio}`, `- **Toplam Süre**: ${duration.totalSec} sn (${project.scenes.length} sahne)`, '',
    '## Konsept & Kanca', `**İlk 3 Saniye Kancası:** ${project.hook || '—'}`, `**Konsept:** ${project.concept || '—'}`, '',
    '## Görsel Tutarlılık Çapası (Style Anchor)', project.visualAnchor || '—', '',
    '## Negatif Prompt', project.negativePrompt || '—', '', '## Sahne & Prompt Paketi',
  ];
  duration.segments.forEach((seg, idx) => {
    const scene = project.scenes[idx];
    if (!scene) return;
    lines.push(`### Sahne ${String(idx + 1).padStart(2, '0')} · ${scene.title} (${seg.timecode} · ${scene.durationSec} sn · ${CAMERA_ANGLE_META[scene.cameraAngle]?.label ?? scene.cameraAngle})`);
    if (scene.visualNote) lines.push(`- **Editoryal Not:** ${scene.visualNote}`);
    if (scene.imagePrompt) lines.push(`- **İlk Kare (Image) Prompt:** ${scene.imagePrompt}`);
    if (scene.motionPrompt) lines.push(`- **I2V Hareket Prompt (${engine.shortLabel}):** ${scene.motionPrompt}`);
    if (scene.audioCue) lines.push(`- **Ses / ASMR:** ${scene.audioCue}`);
    lines.push('');
  });
  if (project.trendTips?.length) {
    lines.push('## Bağlı Trend İpuçları');
    for (const tip of project.trendTips) {
      lines.push(`- **${tip.title}** (${tip.platform}): ${tip.summary}`);
      if (tip.suggestedHook) lines.push(`  - Önerilen Kanca: ${tip.suggestedHook}`);
    }
    lines.push('');
  }
  if (project.etsySeo?.tags.length) {
    lines.push('## Etsy 13 SEO Etiketi', project.etsySeo.tags.map((t) => t.tag).join(', '));
  }
  return lines.join('\n').trim();
}

export const INITIAL_SEED_PROJECTS: StudioProject[] = [
  {
    id: 'PRJ-001', title: 'Botanik 500 Parça — Makro ASMR & Altın Saat', targetEngine: 'wan', aspectRatio: '9:16',
    concept: 'Mat ceviz masa üzerinde gün batımı yan ışığıyla tek tek yerine oturan lazer kesim botanik ahşap puzzle parçalarının meditatif, dokunsal kısa videosu.',
    hook: 'Ekranı 30 saniyeliğine sessize al: son parçanın ahşaba oturuşunu izle.',
    visualAnchor: 'Warm golden-hour side window light, matte dark walnut studio desk, botanical laser-cut wooden jigsaw puzzle in muted sage green, terracotta, and warm cream ink, natural wood grain edge bevels, 35mm tactile editorial film aesthetic, shallow depth of field.',
    negativePrompt: 'warped puzzle edges, melting wood texture, extra fingers, flickering shadows, glossy plastic reflection, watermark, on-screen gibberish text, sudden jump cuts',
    sourceTrendTitle: null,
    productPhoto: {
      filename: 'demo-botanical.jpg', url: '__DEMO_BOTANICAL_PHOTO__', mimeType: 'image/jpeg',
      analysisSummary: 'Mat koyu ceviz masa üzerinde gün batımı yan ışığıyla sergilenen 5 mm lazer kesim dairesel botanik ahşap puzzle; ön planda baykuş, eğrelti otu ve mantar figürlü parçalar net derinlik oluşturuyor.',
      palette: ['#2E2218', '#D9C7A7', '#6C8263', '#C98A3A', '#F1ECE1'],
      lightingMood: '5000K altın saat pencere yan ışığı · uzun sıcak gölgeler',
      materialNotes: '5 mm lazer kesim doğal huş ahşap, yansımasız mat botanik baskı, koyu ceviz zemin',
      uploadedAt: '2026-11-28T10:00:00.000Z',
    },
    platformBlueprints: getSeedBlueprintsForProject('PRJ-001'),
    scenes: [
      { id: 'sc-1', title: 'Altın Işıkta Dağınık Parçalar', durationSec: 6, cameraAngle: 'macro_closeup', visualNote: 'Masada özenle açılmış botanik ahşap parçalar; yan güneş ışığı lazer kesim kenarlarda ince sıcak gölgeler bırakıyor.', imagePrompt: 'Extreme macro 85mm vertical 9:16 editorial photograph of handcrafted botanical laser-cut wooden jigsaw puzzle pieces arranged on a matte dark walnut table, muted sage green and terracotta botanical illustration on warm cream matte paper surface, golden hour raking sunlight casting soft long shadows, crisp wood bevel texture, shallow depth of field, Kodak Portra editorial tone.', motionPrompt: 'Slow micro-dolly glide forward across the wooden puzzle pieces, subtle dust motes drifting in warm golden sunlight, gentle rack focus from foreground leaf-shaped piece to center cluster, ultra-stable wood texture, calm cinematic 24fps.', audioCue: 'Hafif ahşap parça tıkırtısı + uzak oda ambiyansı', studioPipeline: buildSeedFirstScenePipeline() },
      { id: 'sc-2', title: 'Üstten Simetrik Kenar Çerçevesi', durationSec: 8, cameraAngle: 'overhead_flatlay', visualNote: 'Üstten tam 90 derece açıyla çerçevenin büyük kısmının tamamlandığı an; sadece orta çiçek motifi boş kalmış.', imagePrompt: 'Top-down 90-degree flatlay 9:16 studio photograph of a nearly completed botanical wooden jigsaw puzzle on matte walnut surface, distinct silhouette gap in the center floral emblem, warm natural daylight from left window, ceramic teacup edge softly visible in top corner, sharp matte paper texture.', motionPrompt: 'Smooth slow top-down descent zooming gradually toward the empty floral center slot, natural hand enters cleanly from right edge holding a single carved wooden puzzle piece, steady realistic motion without warping edges.', audioCue: 'Yavaş nefes ritmi ve kuru ahşap sürtünme sesi' },
      { id: 'sc-3', title: 'Son Parçanın Kilitlenme Anı', durationSec: 9, cameraAngle: 'dolly_push', visualNote: 'Odak noktası: son parçanın tam hizalanıp tatmin edici bir tık sesiyle yuvaya oturması ve parmak ucunun yüzeyi nazikçe düzeltmesi.', imagePrompt: 'Macro 45-degree angle 9:16 close-up of fingertips delicately lowering the final botanical wooden jigsaw piece into its exact matching cavity on a completed matte puzzle, warm amber sunlight skimming the tactile grain, crisp focus on interlocking curved wooden edges.', motionPrompt: 'Delicate slow-motion lowering of the final wooden puzzle piece clicking snugly flush into place, fingertip gently presses once and withdraws smoothly, camera holds steady with subtle breathing push-in, zero morphing.', audioCue: 'Net, tok ahşap oturma "tık" ASMR sesi' },
      { id: 'sc-4', title: 'Tamamlanan Eserin Geniş Finali', durationSec: 7, cameraAngle: 'wide_establishing', visualNote: 'Tamamlanmış 500 parçalık botanik tablonun sıcak masa üstü genel görünümü; sakin Etsy vitrin kapanışı için üstte nefes alanı.', imagePrompt: 'Warm editorial wide studio shot 9:16 of the fully completed botanical wooden jigsaw puzzle resting centered on a dark walnut table, soft linen napkin and dried eucalyptus sprig beside it, golden window light striping the wall, generous clean negative space in upper third for typography.', motionPrompt: 'Slow serene pull-back reveal lifting slightly into a high 3/4 establishing angle, warm sunlight gently shifts across the completed matte puzzle illustration, stable crisp detail throughout.', audioCue: 'Yumuşak akustik gitar akoru ile sakin sönümleme' },
    ],
    messages: [{ id: 'msg-seed-1', role: 'director', text: 'Botanik 500 Parça projen hazır. Soldan gerçek ürün fotoğrafını yükleyebilir veya "2. sahneyi LTX 2.5 için hızlandır" gibi doğrudan revizyonlar isteyebilirsin — yaptığın her yönlendirme sağdaki projeyi canlı günceller.', appliedChanges: ['Başlangıç 30 sn Wan 2.1 paketi yüklendi'], createdAt: '2026-11-28T10:00:00.000Z' }],
    etsySeo: null, createdAt: '2026-11-28T10:00:00.000Z', updatedAt: '2026-11-28T10:00:00.000Z',
  },
  {
    id: 'PRJ-002', title: 'Kedi Kütüphanesi 1000 Parça — Kış Hediye Hikâyesi', targetEngine: 'minimax', aspectRatio: '9:16',
    concept: 'Soğuk akşamda sıcak masa lambası altında kurulan illüstrasyonlu kedi kütüphanesi puzzle’ının Pinterest kaydetme odaklı hediye tanıtımı.',
    hook: 'Kitap ve kedi seven birine alınabilecek en sakin kış akşamı hediyesi.',
    visualAnchor: 'Cozy evening warm tungsten desk lamp light, vintage illustrated cat bookstore jigsaw puzzle in deep burgundy, ochre gold, and forest green, linen table runner, rich matte printed cardboard finish, editorial Scandinavian home mood.',
    negativePrompt: 'cartoonish CGI glow, distorted cat faces, unstable tabletop geometry, blurry puzzle grid, text artifacts, neon lighting',
    sourceTrendTitle: 'Cozy Bookshop & Cat Aesthetic Puzzles', productPhoto: null,
    platformBlueprints: getSeedBlueprintsForProject('PRJ-002'),
    scenes: [
      { id: 'sc-201', title: 'Kutu Kapağı & Sıcak Lamba Açılışı', durationSec: 7, cameraAngle: 'wide_establishing', visualNote: 'Akşam ışığında keten örtülü masada şık puzzle kutusu ve sıcak abajur atmosferi.', imagePrompt: 'Cozy evening 9:16 editorial photo of a boutique illustrated cat bookshop jigsaw puzzle box beside neatly sorted puzzle pieces on a natural beige linen table runner, warm brass desk lamp casting intimate amber pool of light, steaming ceramic mug in soft background bokeh.', motionPrompt: 'Gentle handheld-free dolly forward toward the open puzzle box and warm illuminated pieces, subtle steam curls rising softly from background mug, rich natural shadows.', audioCue: 'Yağmur cam tıklaması + kutu kapağı açılış sesi' },
      { id: 'sc-202', title: 'Kitap Rafları Detay Kaydırma', durationSec: 8, cameraAngle: 'detail_pan', visualNote: 'İllüstrasyondaki minik kedi ve kitap sırtı detayları boyunca ağır yatay kaydırma.', imagePrompt: 'Detailed close-up 9:16 photograph panning over assembled vintage bookstore jigsaw puzzle section showing miniature illustrated cats curled on burgundy and ochre bookshelves, crisp interlocking cut lines, warm tungsten side light.', motionPrompt: 'Smooth slow horizontal pan from left to right across the illustrated bookshelf puzzle pieces, crisp focus maintained across matte paper print texture and cut seams.', audioCue: 'Sıcak lo-fi piyano notaları' },
      { id: 'sc-203', title: 'Kedi Figürünün Tamamlanması', durationSec: 8, cameraAngle: 'macro_closeup', visualNote: 'Uyuyan kedi figüründeki eksik iki parçanın yerine yerleşmesi.', imagePrompt: 'Macro 9:16 close-up of two fingers gently placing an illustrated jigsaw piece depicting a ginger cat tail into a cozy bookshop puzzle under soft amber desk lamp light, fine linen cardboard texture visible.', motionPrompt: 'Natural unhurried hand placement snapping the puzzle piece neatly into the cat illustration, subtle camera push-in emphasizing tactile matte cardboard edge.', audioCue: 'Yumuşak karton parça yerleşme sesi' },
      { id: 'sc-204', title: 'Üstten Tamamlanmış Kış Tablosu', durationSec: 7, cameraAngle: 'overhead_flatlay', visualNote: 'Üstten tüm tablonun sıcak akşam atmosferinde final karesi.', imagePrompt: 'Top-down 9:16 editorial flatlay of completed vintage cat bookshop 1000-piece jigsaw puzzle framed by linen fabric and warm amber lamp glow at top edge, clean visual balance for Pinterest Idea Pin.', motionPrompt: 'Slow top-down pull-out revealing the entire rich illustration symmetrically framed on the table, calm warm glow, crisp stable edges.', audioCue: 'Lo-fi piyano kapanış akoru' },
    ],
    messages: [{ id: 'msg-seed-2', role: 'director', text: 'Kedi Kütüphanesi 1000 Parça projesi MiniMax H3 için 30 saniye olarak kurgulandı. İstersen yeni kancalar üretebilir veya sahneleri Wan 2.1 diline çevirebilirim.', appliedChanges: ['Örnek Pinterest hediye projesi yüklendi'], createdAt: '2026-11-27T14:30:00.000Z' }],
    etsySeo: null, createdAt: '2026-11-27T14:30:00.000Z', updatedAt: '2026-11-27T14:30:00.000Z',
  },
];

export function migrateLegacyVaultNoteToProject(rawNote: unknown, index: number): StudioProject | null {
  if (!rawNote || typeof rawNote !== 'object') return null;
  const note = rawNote as Record<string, unknown>;
  const title = String(note.title ?? '').trim();
  if (!title) return null;
  const arch = note.architecture && typeof note.architecture === 'object' ? (note.architecture as Record<string, unknown>) : {};
  const promptPack = note.promptPack && typeof note.promptPack === 'object' ? (note.promptPack as Record<string, unknown>) : null;
  const legacyFormat = String(note.format ?? '');
  const legacyShots = Array.isArray(note.shotList) ? note.shotList : [];
  const packScenes = promptPack && Array.isArray(promptPack.scenes) ? promptPack.scenes : [];
  const scenes: StudioScene[] = packScenes.length > 0
    ? packScenes.slice(0, 10).map((s, idx) => {
        const rec = s as Record<string, unknown>;
        const shot = legacyShots[idx] as Record<string, unknown> | undefined;
        return {
          id: `sc-m-${idx + 1}`, title: String(rec.role ?? `Sahne ${idx + 1}`).trim().slice(0, 80),
          durationSec: clampDurationSec(shot?.durationSec ?? 6), cameraAngle: normalizeCameraAngle(shot?.cameraAngle ?? rec.cameraMovement),
          visualNote: String(shot?.description ?? rec.cameraMovement ?? '').trim().slice(0, 350),
          imagePrompt: String(rec.imagePrompt ?? '').trim().slice(0, 850),
          motionPrompt: String(rec.videoPrompt ?? '').trim().slice(0, 850),
          audioCue: String(rec.audioCue ?? '').trim().slice(0, 200),
        };
      })
    : legacyShots.slice(0, 10).map((shot, idx) => {
        const rec = shot as Record<string, unknown>;
        return { id: `sc-m-${idx + 1}`, title: `Plan ${idx + 1}`, durationSec: clampDurationSec(rec.durationSec ?? 6), cameraAngle: normalizeCameraAngle(rec.cameraAngle), visualNote: String(rec.description ?? '').trim().slice(0, 350), imagePrompt: '', motionPrompt: '', audioCue: '' };
      });
  const now = new Date().toISOString();
  return {
    id: `PRJ-${String(index + 1).padStart(3, '0')}`, title: title.slice(0, 120),
    targetEngine: normalizeVideoEngine(note.targetVideoModel),
    aspectRatio: legacyFormat === 'etsy_listing_video' || legacyFormat === 'wide' ? '16:9' : '9:16',
    concept: String(arch.concept ?? '').trim().slice(0, 800), hook: String(arch.hook ?? '').trim().slice(0, 400),
    visualAnchor: String(promptPack?.visualConsistencyAnchor ?? arch.visualDirection ?? '').trim().slice(0, 900),
    negativePrompt: String(promptPack?.negativePrompt ?? '').trim().slice(0, 500) || 'warped puzzle edges, extra fingers, text distortion, plastic shine, sudden jump cuts',
    sourceTrendTitle: null, productPhoto: null, scenes,
    messages: [{ id: `msg-migrated-${index + 1}`, role: 'director', text: 'Önceki kasadaki notun yeni tek akışlı stüdyoya aktarıldı. Sağdaki sahneleri doğrudan düzenleyebilir veya sohbetten 30 sn prompt paketini yeniden kurmamı isteyebilirsin.', appliedChanges: ['Eski kasadan aktarıldı'], createdAt: String(note.updatedAt ?? now) }],
    etsySeo: null, createdAt: String(note.createdAt ?? now), updatedAt: String(note.updatedAt ?? now),
  };
}

export type ValidationResult<T> = { ok: true; data: T } | { ok: false; error: string };

export function validateCreateProjectInput(body: unknown): ValidationResult<{
  title: string; targetEngine: VideoEngine; aspectRatio: AspectRatio; concept: string;
  hook: string; visualAnchor: string; sourceTrendTitle: string | null; voiceProfile: ProjectVoiceProfile;
}> {
  const rec = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  return {
    ok: true,
    data: {
      title: String(rec.title ?? '').trim().slice(0, 120) || 'Yeni Ürün Video Projesi',
      targetEngine: normalizeVideoEngine(rec.targetEngine), aspectRatio: normalizeAspectRatio(rec.aspectRatio),
      concept: String(rec.concept ?? '').trim().slice(0, 900), hook: String(rec.hook ?? '').trim().slice(0, 400),
      visualAnchor: String(rec.visualAnchor ?? '').trim().slice(0, 900),
      sourceTrendTitle: rec.sourceTrendTitle ? String(rec.sourceTrendTitle).trim().slice(0, 140) : null,
      voiceProfile: rec.voiceProfile ? sanitizeProjectVoiceProfile(rec.voiceProfile) : { ...DEFAULT_PROJECT_VOICE_PROFILE },
    },
  };
}

export function validateUpdateProjectInput(body: unknown): ValidationResult<Partial<Omit<StudioProject, 'id' | 'createdAt' | 'messages' | 'productPhoto'>>> {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Geçersiz güncelleme verisi.' };
  const rec = body as Record<string, unknown>;
  const patch: Partial<Omit<StudioProject, 'id' | 'createdAt' | 'messages' | 'productPhoto'>> = {};
  if (typeof rec.title === 'string') {
    const t = rec.title.trim().slice(0, 140);
    if (t.length < 2) return { ok: false, error: 'Proje başlığı en az 2 karakter olmalıdır.' };
    patch.title = t;
  }
  if (rec.targetEngine !== undefined) patch.targetEngine = normalizeVideoEngine(rec.targetEngine);
  if (rec.aspectRatio !== undefined) patch.aspectRatio = normalizeAspectRatio(rec.aspectRatio);
  if (typeof rec.concept === 'string') patch.concept = rec.concept.trim().slice(0, 1000);
  if (typeof rec.hook === 'string') patch.hook = rec.hook.trim().slice(0, 500);
  if (typeof rec.visualAnchor === 'string') patch.visualAnchor = rec.visualAnchor.trim().slice(0, 1200);
  if (typeof rec.negativePrompt === 'string') patch.negativePrompt = rec.negativePrompt.trim().slice(0, 700);
  if (Array.isArray(rec.scenes)) patch.scenes = sanitizeScenes(rec.scenes);
  if (Array.isArray(rec.trendTips)) patch.trendTips = sanitizeTrendTips(rec.trendTips);
  if (rec.voiceProfile && typeof rec.voiceProfile === 'object') patch.voiceProfile = sanitizeProjectVoiceProfile(rec.voiceProfile);
  if (rec.etsySeo && typeof rec.etsySeo === 'object') patch.etsySeo = normalizeEtsySeoResponse(rec.etsySeo);
  if (rec.platformBlueprints && typeof rec.platformBlueprints === 'object') patch.platformBlueprints = sanitizePlatformBlueprintsMap(rec.platformBlueprints, typeof patch.title === 'string' ? patch.title : 'Proje');
  if (rec.roasData && typeof rec.roasData === 'object') patch.roasData = sanitizeProjectRoasData(rec.roasData);
  return { ok: true, data: patch };
}

export function sanitizeProjectRoasData(raw: unknown): ProjectRoasData {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawInputs = rec.inputs && typeof rec.inputs === 'object' ? (rec.inputs as Record<string, unknown>) : {};
  const d = DEFAULT_ETSY_PROFIT_ROAS_INPUTS;
  const safeNum = (val: unknown, fb: number, max = 1_000_000) => { const n = Number(val); return Number.isFinite(n) && n >= 0 ? Math.min(max, n) : fb; };
  return {
    inputs: {
      adSpend: safeNum(rawInputs.adSpend, d.adSpend), unitsSold: safeNum(rawInputs.unitsSold, d.unitsSold, 100_000),
      salePricePerUnit: safeNum(rawInputs.salePricePerUnit, d.salePricePerUnit, 50_000), cogsPerUnit: safeNum(rawInputs.cogsPerUnit, d.cogsPerUnit, 50_000),
      shippingCostPerUnit: safeNum(rawInputs.shippingCostPerUnit, d.shippingCostPerUnit, 10_000), etsyFeeRatePercent: safeNum(rawInputs.etsyFeeRatePercent, d.etsyFeeRatePercent, 50),
      fixedFeePerUnit: safeNum(rawInputs.fixedFeePerUnit, d.fixedFeePerUnit, 500),
      offsiteAdsEnabled: typeof rawInputs.offsiteAdsEnabled === 'boolean' ? rawInputs.offsiteAdsEnabled : d.offsiteAdsEnabled,
    },
    entries: Array.isArray(rec.entries) ? normalizeDailyAdEntries(rec.entries as DailyAdPerformanceEntry[]).slice(-60) : [],
    activePresetId: typeof rec.activePresetId === 'string' && rec.activePresetId.trim() ? rec.activePresetId.trim().slice(0, 32) : null,
    updatedAt: typeof rec.updatedAt === 'string' && rec.updatedAt.trim() ? rec.updatedAt : new Date().toISOString(),
  };
}

export function validateChatMessageInput(body: unknown): ValidationResult<{ message: string }> {
  const message = String(body && typeof body === 'object' ? (body as Record<string, unknown>).message ?? '' : '').trim();
  if (message.length < 2) return { ok: false, error: 'Lütfen yönetmen botuna en az birkaç kelimelik bir yönlendirme yazın.' };
  if (message.length > 2000) return { ok: false, error: 'Mesaj çok uzun (en fazla 2000 karakter).' };
  return { ok: true, data: { message } };
}

export function validateProductPhotoUpload(body: unknown): ValidationResult<{ mimeType: string; extension: 'jpg' | 'png' | 'webp'; buffer: Buffer; base64: string }> {
  const dataUrl = typeof (body as Record<string, unknown> | null)?.dataUrl === 'string' ? ((body as Record<string, unknown>).dataUrl as string).trim() : '';
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) return { ok: false, error: 'Sadece JPG, PNG veya WebP formatında ürün fotoğrafı yükleyebilirsiniz.' };
  const mimeType = match[1];
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) return { ok: false, error: 'Desteklenmeyen görsel formatı.' };
  const cleanBase64 = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (!buffer.length) return { ok: false, error: 'Görsel dosyası boş görünüyor.' };
  if (buffer.length > MAX_UPLOAD_BYTES) return { ok: false, error: 'Ürün fotoğrafı en fazla 4 MB olabilir.' };
  return { ok: true, data: { mimeType, extension: mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg', buffer, base64: cleanBase64 } };
}

export function validateTrendScanRequest(body: unknown): ValidationResult<{ platformScope: TrendPlatformScope; nicheFocus: string }> {
  const rec = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const rawScope = String(rec.platformScope ?? 'both').toLowerCase();
  return {
    ok: true,
    data: {
      platformScope: rawScope === 'etsy' ? 'etsy' : rawScope === 'pinterest' ? 'pinterest' : 'both',
      nicheFocus: String(rec.nicheFocus ?? '').trim().slice(0, 120) || 'ahşap puzzle, botanik illüstrasyon, hediye jigsaw',
    },
  };
}

export const buildPhotoAnalysisSystemInstruction = () =>
  'Sen gerçek ürün fotoğrafçılığı ve malzeme gözlemi yapan bir görsel analistsin. Sana verilen ürün fotoğrafını dikkatle incele; ürün ne ise (deri kemer, ahşap obje, seramik, takı, puzzle, tekstil vb.) yalnızca gördüğün gerçek malzemeyi, yüzey dokusunu (mat/parlak/pütürlü), ışık yönünü ve 4-5 gerçek HEX rengi çıkar. Türkçe özet alanlarını sade, abartısız ve somut yaz; visualAnchor alanını ise harici AI görsel/video araçlarında tutarlı referans olarak kullanılacak net İngilizce fiziksel tanım olarak üret. Yalnızca istenen JSON şemasında yanıt ver.';

export const buildPhotoAnalysisUserPrompt = (projectTitle: string) =>
  `Proje: "${projectTitle}". Bu ürün fotoğrafını analiz et: 1) Türkçe kısa görsel analiz özeti (analysisSummary), 2) Malzeme/doku notları (materialNotes), 3) Işık atmosferi (lightingMood), 4) Fotoğraftan çıkan 4-5 gerçek HEX renk kodu (palette), 5) Tüm sahnelerde görsel tutarlılığı koruyacak İngilizce Visual Style Anchor paragrafı (visualAnchor).`;

export function normalizePhotoAnalysisResponse(raw: unknown) {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    analysisSummary: String(rec.analysisSummary ?? '').trim().slice(0, 420) || 'Ürün fotoğrafı analiz edildi; doku ve renk paleti sahne tutarlılık çapasına eklendi.',
    materialNotes: String(rec.materialNotes ?? '').trim().slice(0, 220) || 'Doğal mat yüzey dokusu',
    lightingMood: String(rec.lightingMood ?? '').trim().slice(0, 220) || 'Yumuşak doğal yan ışık',
    palette: sanitizeHexPalette(rec.palette),
    visualAnchor: String(rec.visualAnchor ?? '').trim().slice(0, 900),
  };
}

export function buildDirectorChatSystemInstruction(voiceProfile?: ProjectVoiceProfile | null, liveUserMessage?: string | null): string {
  return [
    buildVoiceDirectiveBlock(voiceProfile, liveUserMessage), '',
    'ROLÜN: Kullanıcının yanında oturan, ürününü gerçekten anlayan samimi bir yaratıcı yol arkadaşısın. Kibirli reklam ajansı dili veya ruhsuz kurumsal üslup kullanmazsın.',
    'Her kullanıcı mesajında:',
    '1) `reply`: Gerçek bir insan gibi, seçili konuşma tonuna %100 sadık, sıcak, net ve yapmacıksız Türkçe cevap ver.',
    '2) Kullanıcının isteği proje alanlarını etkiliyorsa `projectPatch` içinde yalnızca değişen alanları doldur (`shouldPatch: true`) ve `appliedChanges` listesinde neyi güncellediğini 2-4 kelimelik sade maddelerle özetle.',
    '3) `hook`, `concept`, `title` ve sahne `visualNote` metinlerini ASLA slogan/reklam spotu gibi yazma — gerçek bir insanın kameraya veya arkadaşına anlatırken ağzından çıkacak doğal cümleler kur.',
    'Teknik kurallar:',
    '- Eğer sahne listesi (scenes) üretiyor veya revize ediyorsan, toplam süre 30 saniye hedefiyle uyumlu olsun ve her sahnenin `imagePrompt` (İngilizce, net fiziksel ilk kare tarifi) ile `motionPrompt` (İngilizce, seçili video motoruna uygun doğal hareket komutu) alanları dolu olsun.',
    '- `cameraAngle` yalnızca şu değerlerden biri olabilir: macro_closeup, overhead_flatlay, detail_pan, dolly_push, wide_establishing.',
    '- Kullanıcının yüklediği ürün fotoğrafı varsa onun gerçek malzemesini, rengini ve ortamını koru; fotoğrafta olmayan bir ürün türü uydurma.',
    '- Kullanıcı yalnızca sohbet ediyor veya soru soruyorsa `shouldPatch` değerini false yap.',
    '- Yalnızca istenen JSON şemasında yanıt ver.',
  ].join('\n');
}

export function buildDirectorChatUserPrompt(project: StudioProject, userMessage: string): string {
  const engine = VIDEO_ENGINE_META[project.targetEngine];
  const duration = evaluateDurationTarget(project.scenes, 30);
  const voice = resolveProjectVoiceProfile(project);
  const voiceMeta = getVoiceTonePresetMeta(voice.preset);
  const recentHistory = project.messages.slice(-8).map((m) => `${m.role === 'user' ? 'Kullanıcı' : 'Yönetmen'}: ${m.text}`).join('\n');
  const sceneSummary = project.scenes.length ? project.scenes.map((s, i) => `${i + 1}. [${s.durationSec}sn | ${s.cameraAngle}] ${s.title} — ${s.visualNote || 'not yok'}`).join('\n') : '(Henüz sahne yok)';
  return [
    `KONUŞMA TONU KİLİDİ: ${voiceMeta.label}${voice.customNote ? ` — Özel Not: "${voice.customNote}"` : ''}${voice.avoidCliches ? ' (Reklam klişeleri/sloganlar YASAK)' : ''}`, '',
    'AKTİF PROJE BAĞLAMI:', `- Başlık: ${project.title}`, `- Hedef Motor: ${engine.label} (${engine.styleHint})`,
    `- En-Boy Oranı: ${project.aspectRatio}`, `- Konsept: ${project.concept || '(boş)'}`, `- Kanca: ${project.hook || '(boş)'}`,
    `- Görsel Stil Çapası: ${project.visualAnchor || '(boş)'}`, `- Negatif Prompt: ${project.negativePrompt || '(boş)'}`,
    project.productPhoto ? `- Yüklenen Ürün Fotoğrafı Analizi: ${project.productPhoto.analysisSummary} | Malzeme: ${project.productPhoto.materialNotes} | Işık: ${project.productPhoto.lightingMood} | Palet: ${project.productPhoto.palette.join(', ')}` : '- Yüklenen Ürün Fotoğrafı: Yok',
    project.trendTips?.length ? `- Projeye Aktarılan Trend İpuçları:\n${project.trendTips.map((t) => `  * ${t.title} (${t.platform}): ${t.contentAngle || t.summary}${t.suggestedHook ? ` | Kanca: "${t.suggestedHook}"` : ''}`).join('\n')}` : '',
    `- Mevcut Sahneler (Toplam ${duration.totalSec} sn):\n${sceneSummary}`, '',
    recentHistory ? `SON SOHBET GEÇMİŞİ:\n${recentHistory}\n` : '',
    `YENİ KULLANICI MESAJI (TON VE İSTEK ÖNCELİKLİDİR):\n${userMessage}`,
  ].filter(Boolean).join('\n');
}

export interface DirectorChatMutationResult {
  reply: string; appliedChanges: string[];
  updatedFields: Array<'meta' | 'hook' | 'visualAnchor' | 'scenes'>; nextProject: StudioProject;
}

export function applyDirectorChatResponse(project: StudioProject, raw: unknown): DirectorChatMutationResult {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const reply = String(rec.reply ?? '').trim().slice(0, 2000) || 'İsteğin doğrultusunda proje planını güncelledim.';
  const rawPatch = rec.shouldPatch && rec.projectPatch && typeof rec.projectPatch === 'object' ? (rec.projectPatch as Record<string, unknown>) : null;
  const updatedFields: Array<'meta' | 'hook' | 'visualAnchor' | 'scenes'> = [];
  const next: StudioProject = { ...project, scenes: [...project.scenes] };

  if (rawPatch) {
    if (typeof rawPatch.title === 'string' && rawPatch.title.trim().length >= 2) { next.title = rawPatch.title.trim().slice(0, 120); updatedFields.push('meta'); }
    if (typeof rawPatch.concept === 'string' && rawPatch.concept.trim()) { next.concept = rawPatch.concept.trim().slice(0, 1000); if (!updatedFields.includes('meta')) updatedFields.push('meta'); }
    if (typeof rawPatch.hook === 'string' && rawPatch.hook.trim()) { next.hook = rawPatch.hook.trim().slice(0, 500); updatedFields.push('hook'); }
    if (typeof rawPatch.visualAnchor === 'string' && rawPatch.visualAnchor.trim()) { next.visualAnchor = rawPatch.visualAnchor.trim().slice(0, 1200); updatedFields.push('visualAnchor'); }
    if (typeof rawPatch.negativePrompt === 'string' && rawPatch.negativePrompt.trim()) { next.negativePrompt = rawPatch.negativePrompt.trim().slice(0, 700); if (!updatedFields.includes('visualAnchor')) updatedFields.push('visualAnchor'); }
    if (Array.isArray(rawPatch.scenes) && rawPatch.scenes.length) { next.scenes = sanitizeScenes(rawPatch.scenes); updatedFields.push('scenes'); }
  }

  const appliedChanges: string[] = Array.isArray(rec.appliedChanges)
    ? rec.appliedChanges.map((c) => String(c ?? '').trim().slice(0, 80)).filter(Boolean).slice(0, 5)
    : [];
  if (!appliedChanges.length && updatedFields.length) {
    if (updatedFields.includes('hook')) appliedChanges.push('Kanca güncellendi');
    if (updatedFields.includes('visualAnchor')) appliedChanges.push('Görsel çapa güncellendi');
    if (updatedFields.includes('scenes')) appliedChanges.push(`${next.scenes.length} sahne (${evaluateDurationTarget(next.scenes, 30).totalSec} sn)`);
  }
  return { reply, appliedChanges, updatedFields, nextProject: { ...next, updatedAt: new Date().toISOString() } };
}

export function truncateEtsyListingTitle(raw: string, maxChars = 140): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length <= maxChars) return clean;
  let fit = '';
  for (const w of clean.split(' ')) {
    const cand = fit ? `${fit} ${w}` : w;
    if (cand.length <= maxChars) fit = cand;
    else break;
  }
  return (fit || clean.slice(0, maxChars)).replace(/[,|·:\-–—]+$/u, '').trim();
}

const ADVISORY_HEADLINE_TIP_RE = /ilk 40 karakter|başlığın ilk|optimize ettim|etiket(ler)?(i|ine)|trend radarı|arama motoru|tıklama oranı|öneri|içererek|öne çıkarın/i;

export function resolveEtsyListingTitle(seo: EtsySeoAnalysis | null | undefined, fallbackProjectTitle?: string): string {
  const explicit = truncateEtsyListingTitle(seo?.listingTitle ?? '', 140);
  if (explicit.length >= 6) return explicit;
  const rawTip = (seo?.headlineTip ?? '').replace(/\s+/g, ' ').trim();
  if (rawTip.length >= 10 && rawTip.length <= 140 && !ADVISORY_HEADLINE_TIP_RE.test(rawTip)) return rawTip;
  const baseTitle = truncateEtsyListingTitle(fallbackProjectTitle ?? '', 140);
  if (baseTitle.length >= 10) return baseTitle;
  const tagWords = (seo?.tags ?? []).slice(0, 4).map((t) => t.tag.split(' ').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : '')).join(' ')).filter(Boolean);
  return tagWords.length ? truncateEtsyListingTitle(tagWords.join(' | '), 140) : baseTitle;
}

export function buildEtsySeoSystemInstruction(voiceProfile?: ProjectVoiceProfile | null): string {
  return [
    buildVoiceDirectiveBlock(voiceProfile), '',
    'Sen gerçek alıcı arama alışkanlıklarına göre çalışan bir Etsy SEO uzmanısın.',
    'Kullanıcının aktif projesindeki GERÇEK ürün için:',
    '1) listingTitle: Doğrudan Etsy vitrinine yapıştırılacak, EN FAZLA 140 KARAKTERLİK, ilk 40 karakterinde ürün türünü ve ana özelliğini net veren İngilizce ürün başlığı yaz (açıklama veya yorum yazma, sadece gerçek vitrin başlığını yaz).',
    '2) tags: Etsy’nin tam 13 etiket kuralına uygun, her biri EN FAZLA 20 KARAKTER olan (boşluk dahil <= 20), yüksek satın alma niyetli İngilizce 13 benzersiz etiket üret.',
    '3) headlineTip ve strategySummary: Bu başlığın ve etiketlerin neden işe yaradığını reklam klişelerinden uzak, sade ve gerçekçi Türkçe ile kısaca açıkla.',
    'Yalnızca istenen JSON şemasında yanıt ver.',
  ].join('\n');
}

export function buildEtsySeoUserPrompt(project: StudioProject, focusNote?: string): string {
  const cleanFocus = focusNote?.trim() ?? '';
  return [
    `Proje Başlığı: ${project.title}`, `Konsept: ${project.concept || '—'}`, `Kanca: ${project.hook || '—'}`,
    `Görsel Stil Çapası: ${project.visualAnchor || '—'}`,
    project.productPhoto ? `Ürün Fotoğrafı Malzeme & Atmosfer: ${project.productPhoto.materialNotes}, ${project.productPhoto.lightingMood}` : '',
    `Sahneler: ${project.scenes.map((s) => `${s.title}: ${s.visualNote}`).join(' | ') || '—'}`,
    cleanFocus ? `SEO Uzmanı Odak Direktifi: ${cleanFocus}` : '', '',
    'Bu ürün için 140 karakteri aşmayan gerçek bir Etsy vitrin başlığı (listingTitle) ve tam 13 adet, her biri <= 20 karakterlik, tekrarsız Etsy SEO etiketi üret.',
  ].filter(Boolean).join('\n');
}

export function normalizeEtsySeoResponse(raw: unknown): EtsySeoAnalysis {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const seen = new Set<string>();
  const tags: EtsySeoTag[] = [];
  for (const item of Array.isArray(rec.tags) ? rec.tags : []) {
    const t = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    let cleanTag = String(t.tag ?? '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
    if (cleanTag.length > 20) cleanTag = truncateEtsyListingTitle(cleanTag, 20);
    if (!cleanTag || seen.has(cleanTag)) continue;
    seen.add(cleanTag);
    tags.push({ tag: cleanTag, category: String(t.category ?? 'Ürün').trim().slice(0, 32) || 'Ürün', searchIntent: String(t.searchIntent ?? 'Yüksek niyet').trim().slice(0, 64) || 'Yüksek niyet' });
    if (tags.length >= 13) break;
  }
  const listingTitle = truncateEtsyListingTitle(String(rec.listingTitle ?? ''), 140);
  return {
    ...(listingTitle ? { listingTitle } : {}),
    headlineTip: String(rec.headlineTip ?? '').trim().slice(0, 240) || 'Başlığın ilk 40 karakterinde ürün türünü, parça sayısını ve tema stilini öne çıkarın.',
    strategySummary: String(rec.strategySummary ?? '').trim().slice(0, 420) || 'Etiketler hediye niyeti, estetik stil ve malzeme aramalarına dengeli dağıtıldı.',
    tags, analyzedAt: new Date().toISOString(),
  };
}

export function parseRssSearchItems(xml: string, limit = 5): WebSearchSnippet[] {
  const items: WebSearchSnippet[] = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const title = (/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i.exec(block)?.[1] ?? '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim().slice(0, 140);
    const uri = (/<link>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/link>/i.exec(block)?.[1] ?? '').trim();
    const snippet = (/<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i.exec(block)?.[1] ?? '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 260);
    if (title && /^https?:\/\//i.test(uri)) { items.push({ title, uri, snippet }); if (items.length >= limit) break; }
  }
  return items;
}

export function extractGroundingSources(chunks: unknown): TrendSource[] {
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const sources: TrendSource[] = [];
  for (const chunk of chunks) {
    const web = (chunk as { web?: { uri?: string; title?: string } })?.web;
    const uri = typeof web?.uri === 'string' ? web.uri.trim() : '';
    const title = typeof web?.title === 'string' ? web.title.trim() : '';
    if (uri && /^https?:\/\//i.test(uri) && !seen.has(uri)) { seen.add(uri); sources.push({ title: title || uri, uri }); if (sources.length >= 8) break; }
  }
  return sources;
}

const GENERIC_SOURCE_PATH_PATTERNS = [
  /^https?:\/\/(?:www\.|[a-z]{2}\.)?etsy\.com\/?(?:[a-z]{2}\/?)?(?:c\/?|featured\/welcome\/?|signin\/?)?(?:\?.*)?$/i,
  /^https?:\/\/(?:www\.|[a-z]{2}\.)?pinterest\.com\/?(?:login\/?|startpagina\/?|ideas\/?)?(?:\?.*)?$/i,
];

export const isUsefulTrendSourceUrl = (uri: string) => /^https?:\/\//i.test(uri.trim()) && !GENERIC_SOURCE_PATH_PATTERNS.some((re) => re.test(uri.trim()));

export function filterRelevantTrendSources<T extends { uri: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const uri = item?.uri?.trim();
    if (!uri || seen.has(uri) || !isUsefulTrendSourceUrl(uri)) return false;
    seen.add(uri);
    return true;
  });
}

export const extractPrimaryNicheTerm = (nicheFocus: string) => (nicheFocus.split(/[,;|/]+/).map((s) => s.trim()).filter(Boolean)[0] || nicheFocus.trim() || 'handmade gift').slice(0, 72);

export function buildLiveTrendSearchQueries(req: { platformScope: TrendPlatformScope; nicheFocus: string }) {
  const primary = extractPrimaryNicheTerm(req.nicheFocus);
  const quoted = primary.includes(' ') ? `"${primary}"` : primary;
  const newsQueries = req.platformScope === 'etsy'
    ? [`${quoted} Etsy OR handmade OR gift OR custom`, `${quoted} bestseller OR artisanal OR craft trend`]
    : req.platformScope === 'pinterest'
    ? [`${quoted} Pinterest OR aesthetic OR styling OR outfit trend`, `${quoted} fashion OR decor style trend 2026`]
    : [`${quoted} Etsy OR handmade OR gift OR custom`, `${quoted} trend OR style OR aesthetic 2026`, `${quoted} Pinterest OR outfit OR design trend`];
  const autocompleteQueries = req.platformScope === 'etsy'
    ? [`etsy ${primary}`, `${primary} handmade`, `custom ${primary} gift`]
    : req.platformScope === 'pinterest'
    ? [`${primary} aesthetic`, `${primary} outfit ideas`, `${primary} style trend`]
    : [`etsy ${primary}`, `${primary} handmade`, `${primary} gift`];
  return { newsQueries, autocompleteQueries };
}

export function buildTrendScanSystemInstruction(req?: { platformScope?: TrendPlatformScope; nicheFocus?: string }): string {
  const niche = req?.nicheFocus?.trim() || 'kullanıcının belirttiği ürün nişi';
  const scopeLabel = req?.platformScope === 'etsy' ? 'yalnızca Etsy alım ve arama trendlerine' : req?.platformScope === 'pinterest' ? 'yalnızca Pinterest görsel keşif ve stil trendlerine' : 'Etsy alım/arama niyeti ve Pinterest görsel keşif trendlerine';
  return [
    'Sen kıdemli bir Etsy & Pinterest E-Ticaret Ürün, SEO ve Kısa Video Trend Stratejistisin.',
    `KULLANICI NİŞİNE %100 BAĞLI KAL: Üreteceğin tüm başlık, özet, anahtar kelime, çekim açısı ve 3 sn kancalar YALNIZCA "${niche}" ürününe ve onun gerçek alt kategorilerine ait olmalıdır.`,
    'Kullanıcı başka bir ürün arattıysa (ör. leather belt, seramik kupa, gümüş yüzük) asla alakasız başka bir ürün kategorisinden (ör. puzzle, ahşap yapboz vb.) bahsetme.',
    `Odak: ${scopeLabel} odaklan. Genel geçer, boş veya klişe tavsiyeler yerine satıcının BUGÜN hemen ürün listelemesinde, başlığında, 13 Etsy etiketinde ve 15-30 sn dikey videosunda kullanabileceği 4-5 somut mikro-trend üret.`,
    'Her trend kartı şunları içermeli: 1) title (somut Türkçe alt-niş başlık), 2) platform (etsy|pinterest|both), 3) momentum (peak|rising|emerging), 4) searchVolumeGrowthPercent (tam sayı, ör. peak 30-55, rising 20-32, emerging 8-18), 5) summary (2 cümle somut Türkçe), 6) keywords (4-5 adet <=20 karakter İngilizce Etsy arama etiketi), 7) contentAngle (somut ilk-3-sn çekim açısı), 8) suggestedHook (3 sn Türkçe kanca), 9) suggestedEngine (wan|minimax|ltx). Yalnızca geçerli JSON döndür.',
  ].join(' ');
}

export function buildTrendScanUserPrompt(req: { platformScope: TrendPlatformScope; nicheFocus: string }, buyerQueries: string[] = []): string {
  const scopeText = req.platformScope === 'etsy' ? 'Sadece Etsy' : req.platformScope === 'pinterest' ? 'Sadece Pinterest' : 'Etsy + Pinterest';
  const queryHint = buyerQueries.length ? `\nCanlı Alıcı Arama Tamamlamaları (Gerçek kullanıcı aramaları): ${buyerQueries.slice(0, 12).join(', ')}.` : '';
  return `Platform kapsamı: ${scopeText} (${req.platformScope}). Aranan ürün / niş odak: "${req.nicheFocus}".${queryHint}\n\nYalnızca "${req.nicheFocus}" kategorisinde Etsy ve Pinterest'te alıcıların şu an aktif aradığı ve satın aldığı 4-5 somut, uygulanabilir mikro-trendi (alt stil, malzeme/işçilik farkı, kişiselleştirme/hediye senaryosu, yüksek dönüşümlü video/pin açısı) tara ve JSON olarak döndür. Her karttaki keywords alanı doğrudan Etsy'de kullanılabilecek <=20 karakter İngilizce alıcı arama etiketleri olsun. Alanlar: headline, editorialSummary, trends[{ title, platform, momentum, searchVolumeGrowthPercent, summary, keywords, contentAngle, suggestedHook, suggestedEngine }].`;
}

export function buildTrendScanUserPromptWithWebSnippets(req: { platformScope: TrendPlatformScope; nicheFocus: string }, snippets: WebSearchSnippet[], buyerQueries: string[] = []): string {
  const signalText = snippets.length ? snippets.map((s, idx) => `${idx + 1}. ${s.title}${s.snippet ? ` — ${s.snippet}` : ''}`).join('\n') : `"${req.nicheFocus}" için güncel Etsy alıcı arama niyeti ve Pinterest görsel stil trendleri.`;
  const buyerText = buyerQueries.length ? `Canlı Alıcı Arama Önerileri (Etsy / Google Autocomplete):\n- ${buyerQueries.slice(0, 14).join('\n- ')}` : '';
  return [
    `Platform kapsamı: ${req.platformScope}. Aranan ürün / niş odak: "${req.nicheFocus}".`, buyerText,
    `Canlı Web & Editoryal Trend Sinyalleri:\n${signalText}`,
    `Yalnızca "${req.nicheFocus}" ürününe odaklanan, satıcının ürün tasarımında, Etsy başlık/etiketlerinde ve kısa video kancalarında hemen kullanabileceği 4-5 somut mikro-trend kartı JSON olarak sentezle. Tüm keywords değerleri <=20 karakter İngilizce gerçek Etsy arama etiketleri olsun.`,
  ].filter(Boolean).join('\n\n');
}

export function normalizeTrendBulletinResponse(raw: unknown, meta: { platformScope: TrendPlatformScope; nicheFocus: string; sources: TrendSource[] }): TrendBulletin {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const nicheLabel = extractPrimaryNicheTerm(meta.nicheFocus);
  const trends: TrendItem[] = (Array.isArray(rec.trends) ? rec.trends : []).slice(0, 6).map((item, idx) => {
    const t = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const rawPlat = String(t.platform ?? meta.platformScope ?? 'both').toLowerCase();
    const platform: TrendItem['platform'] = meta.platformScope === 'etsy' ? 'etsy' : meta.platformScope === 'pinterest' ? 'pinterest' : rawPlat === 'etsy' ? 'etsy' : rawPlat === 'pinterest' ? 'pinterest' : 'both';
    const rawMom = String(t.momentum ?? 'rising').toLowerCase();
    const seenKw = new Set<string>();
    const keywords: string[] = [];
    for (const k of Array.isArray(t.keywords) ? t.keywords : []) {
      const cleanKw = String(k ?? '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 20).trim();
      if (cleanKw && !seenKw.has(cleanKw)) { seenKw.add(cleanKw); keywords.push(cleanKw); if (keywords.length >= 5) break; }
    }
    const growth = parseOptionalSearchVolumeGrowth(t.searchVolumeGrowthPercent);
    return {
      id: `tr-${Date.now()}-${idx + 1}`, title: String(t.title ?? `${nicheLabel} Trendi ${idx + 1}`).trim().slice(0, 110),
      platform, momentum: rawMom === 'peak' ? 'peak' : rawMom === 'emerging' ? 'emerging' : 'rising',
      ...(growth !== undefined ? { searchVolumeGrowthPercent: growth } : {}),
      summary: String(t.summary ?? '').trim().slice(0, 320), keywords,
      contentAngle: String(t.contentAngle ?? '').trim().slice(0, 320),
      suggestedHook: String(t.suggestedHook ?? '').trim().slice(0, 260),
      suggestedEngine: normalizeVideoEngine(t.suggestedEngine ?? t.suggestedModel),
    };
  });
  return {
    id: `BLT-${Date.now()}`, scannedAt: new Date().toISOString(), platformScope: meta.platformScope, nicheFocus: meta.nicheFocus,
    headline: String(rec.headline ?? '').trim().slice(0, 140) || `${nicheLabel} — Güncel Etsy & Pinterest Trend Radarı`,
    editorialSummary: String(rec.editorialSummary ?? '').trim().slice(0, 420) || `"${nicheLabel}" odağında canlı arama ve editoryal sinyallerden derlenen uygulanabilir ürün ve içerik fırsatları.`,
    trends, sources: filterRelevantTrendSources(meta.sources).slice(0, 8),
  };
}
