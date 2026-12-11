export type VideoXrayInputMode = 'upload' | 'url' | 'notes';
export type VideoXrayPlatform = 'instagram_reels' | 'tiktok' | 'youtube_shorts' | 'etsy_listing';
export type VideoXrayDepth = 'quick' | 'detailed' | 'brutal';

export interface VideoFrameSample {
  timestampSec: number;
  dataUrl: string;
}

export interface RetentionPoint {
  second: number;
  retentionPct: number;
  note?: string;
}

export interface DropOffIssue {
  timestampSec: number;
  severity: 'high' | 'medium' | 'low';
  issue: string;
  concreteFix: string;
}

export interface AudioDiagnostics {
  hasSpeech: boolean;
  estimatedWpm: number | null;
  pacingVerdict: string;
  clarityScore: number;
  soundNotes: string;
}

export interface TranscriptSegment {
  timestampSec: number;
  text: string;
}

export interface ActualVideoOutcome {
  views: number;
  hold3sPct: number;
  completionPct: number;
  loggedAt: string;
}

export interface VideoXrayReport {
  id: string;
  createdAt: string;
  inputMode: VideoXrayInputMode;
  platform: VideoXrayPlatform;
  depth: VideoXrayDepth;
  sourceLabel: string;
  durationSec: number;
  overallScore: number;
  hook3sScore: number;
  pacingScore: number;
  clarityScore: number;
  ctaScore: number;
  headlineVerdict: string;
  summary: string;
  retentionCurve: RetentionPoint[];
  dropOffIssues: DropOffIssue[];
  whatWorks: string[];
  audioDiagnostics: AudioDiagnostics;
  transcript: TranscriptSegment[];
  nextVideoAngle: string;
  recommendedHook: string;
  outcome?: ActualVideoOutcome;
}

export interface ChannelCalibrationSummary {
  sampleCount: number;
  avgViews: number;
  avgHold3sPct: number;
  avgCompletionPct: number;
  calibrationNote: string;
}

export interface VideoXrayAnalyzeRequest {
  inputMode: VideoXrayInputMode;
  platform: VideoXrayPlatform;
  depth: VideoXrayDepth;
  videoUrl?: string;
  creatorNotes?: string;
  durationSec?: number;
  sourceLabel?: string;
  frames?: VideoFrameSample[];
  audioBase64?: string | null;
  audioMimeType?: string | null;
  projectContext?: {
    title?: string;
    hook?: string;
    concept?: string;
    visualAnchor?: string;
  };
  calibration?: ChannelCalibrationSummary | null;
  forceRefresh?: boolean;
}

export const VIDEO_XRAY_STORAGE_KEY = 'parcastrateji.videoXray.history.v1';

export const VIDEO_XRAY_PLATFORM_LABELS: Record<VideoXrayPlatform, string> = {
  instagram_reels: 'Instagram Reels',
  tiktok: 'TikTok',
  youtube_shorts: 'YouTube Shorts',
  etsy_listing: 'Etsy Vitrin Videosu',
};

export const VIDEO_XRAY_DEPTH_LABELS: Record<VideoXrayDepth, { label: string; hint: string }> = {
  quick: { label: 'Hızlı Tarama', hint: 'En kritik 3–4 kurgu hamlesi' },
  detailed: { label: 'Detaylı Röntgen', hint: 'Saniye saniye izleyici tutma + ses' },
  brutal: { label: '1M+ Acımasız', hint: 'Viral algoritma standardında sert eleştiri' },
};

const ALLOWED_VIDEO_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'instagram.com',
  'www.instagram.com',
]);

export function validateExternalVideoUrl(
  rawUrl: string
): { ok: true; normalizedUrl: string; provider: 'youtube' | 'tiktok' | 'instagram'; youtubeId: string | null } | { ok: false; error: string } {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Lütfen analiz edilecek bir YouTube, TikTok veya Instagram video bağlantısı girin.' };
  }
  if (trimmed.length > 500) {
    return { ok: false, error: 'Video bağlantısı çok uzun.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Geçerli bir https:// video bağlantısı girin.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Güvenlik için yalnızca https:// bağlantıları kabul edilir.' };
  }

  if (parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) {
    return { ok: false, error: 'Geçersiz bağlantı biçimi.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_VIDEO_HOSTS.has(host)) {
    return {
      ok: false,
      error: 'Yalnızca herkese açık YouTube, YouTube Shorts, TikTok veya Instagram Reels bağlantıları desteklenir.',
    };
  }

  const provider: 'youtube' | 'tiktok' | 'instagram' =
    host.includes('youtu') ? 'youtube' : host.includes('tiktok') ? 'tiktok' : 'instagram';
  const youtubeId = provider === 'youtube' ? extractYoutubeVideoId(parsed.toString()) : null;

  if (provider === 'youtube' && !youtubeId) {
    return { ok: false, error: 'YouTube bağlantısında geçerli bir video veya Shorts kimliği bulunamadı.' };
  }

  return {
    ok: true,
    normalizedUrl: parsed.toString(),
    provider,
    youtubeId,
  };
}

export function extractYoutubeVideoId(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split('/').filter(Boolean);
  let candidate: string | null = null;

  if (host === 'youtu.be') {
    candidate = segments[0] ?? null;
  } else if (host.endsWith('youtube.com')) {
    if (parsed.pathname === '/watch') {
      candidate = parsed.searchParams.get('v');
    } else if (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live') {
      candidate = segments[1] ?? null;
    }
  }

  if (!candidate || !/^[A-Za-z0-9_-]{11}$/.test(candidate)) {
    return null;
  }
  return candidate;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

export function parseYoutubeCaptionXml(xml: string, maxSegments = 40): TranscriptSegment[] {
  if (!xml || typeof xml !== 'string') return [];
  const matches = xml.matchAll(/<text\b[^>]*start="([^"]+)"[^>]*>([\s\S]*?)<\/text>/gi);
  const out: TranscriptSegment[] = [];
  for (const m of matches) {
    const startSec = Number(m[1]);
    const cleaned = decodeXmlEntities(m[2].replace(/<[^>]+>/g, ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) continue;
    out.push({
      timestampSec: Number.isFinite(startSec) && startSec >= 0 ? Math.round(startSec) : 0,
      text: cleaned.slice(0, 220),
    });
    if (out.length >= maxSegments) break;
  }
  return out;
}

export function formatSecondsClock(seconds: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function encodeMonoWav(samples: Float32Array, sampleRate = 16000): Uint8Array {
  const safeRate = Math.max(8000, Math.min(48000, Math.round(sampleRate)));
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

export function parseWavDurationSec(wavBytes: Uint8Array): number | null {
  if (!wavBytes || wavBytes.byteLength < 44) return null;
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  const byteRate = view.getUint32(28, true);
  const dataSize = view.getUint32(40, true);
  if (!byteRate || byteRate <= 0) return null;
  return Number((dataSize / byteRate).toFixed(2));
}

export function computeChannelCalibration(reports: VideoXrayReport[]): ChannelCalibrationSummary | null {
  const calibrated = reports.filter(
    (r) =>
      r.outcome &&
      Number.isFinite(r.outcome.views) &&
      r.outcome.views > 0 &&
      Number.isFinite(r.outcome.hold3sPct) &&
      Number.isFinite(r.outcome.completionPct)
  );
  if (calibrated.length === 0) return null;

  const avgViews = Math.round(calibrated.reduce((acc, r) => acc + (r.outcome?.views ?? 0), 0) / calibrated.length);
  const avgHold3sPct = Math.round(
    calibrated.reduce((acc, r) => acc + (r.outcome?.hold3sPct ?? 0), 0) / calibrated.length
  );
  const avgCompletionPct = Math.round(
    calibrated.reduce((acc, r) => acc + (r.outcome?.completionPct ?? 0), 0) / calibrated.length
  );

  const calibrationNote =
    avgHold3sPct < 55
      ? `Kanalın ortalama 3 sn tutma oranı %${avgHold3sPct} (hedef %65+). İlk 2 saniyede görsel hareket ve net kanca önceliklendirilmeli.`
      : avgCompletionPct < 30
      ? `İlk 3 sn kanca güçlü (%${avgHold3sPct}) ancak tamamlanma %${avgCompletionPct}. Orta bölümde gereksiz duraksamalar kısaltılmalı.`
      : `Kanal ortalaması sağlıklı (${avgViews.toLocaleString('tr-TR')} izlenme, %${avgHold3sPct} ilk 3 sn, %${avgCompletionPct} tamamlanma).`;

  return {
    sampleCount: calibrated.length,
    avgViews,
    avgHold3sPct,
    avgCompletionPct,
    calibrationNote,
  };
}

function clampScore(value: unknown, fallback = 68): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function normalizeVideoXrayReport(
  raw: unknown,
  meta: {
    inputMode: VideoXrayInputMode;
    platform: VideoXrayPlatform;
    depth: VideoXrayDepth;
    sourceLabel: string;
    durationSec: number;
    fallbackTranscript?: TranscriptSegment[];
  }
): VideoXrayReport {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const durationSec = Math.max(5, Math.min(300, Math.round(Number(obj.durationSec) || meta.durationSec || 25)));

  const hook3sScore = clampScore(obj.hook3sScore, 70);
  const pacingScore = clampScore(obj.pacingScore, 68);
  const clarityScore = clampScore(obj.clarityScore, 72);
  const ctaScore = clampScore(obj.ctaScore, 65);
  const computedOverall = Math.round(hook3sScore * 0.35 + pacingScore * 0.25 + clarityScore * 0.25 + ctaScore * 0.15);
  const overallScore = clampScore(obj.overallScore, computedOverall);

  const rawCurve = Array.isArray(obj.retentionCurve) ? obj.retentionCurve : [];
  let retentionCurve: RetentionPoint[] = rawCurve
    .map((pt) => {
      const p = pt && typeof pt === 'object' ? (pt as Record<string, unknown>) : {};
      const sec = Math.max(0, Math.min(durationSec, Math.round(Number(p.second) || 0)));
      const pct = clampScore(p.retentionPct, 50);
      const note = typeof p.note === 'string' && p.note.trim() ? p.note.trim().slice(0, 120) : undefined;
      return { second: sec, retentionPct: pct, ...(note ? { note } : {}) };
    })
    .sort((a, b) => a.second - b.second);

  // Deduplicate timestamps & guarantee at least start/end curve points
  const seenSec = new Set<number>();
  retentionCurve = retentionCurve.filter((pt) => {
    if (seenSec.has(pt.second)) return false;
    seenSec.add(pt.second);
    return true;
  });

  if (retentionCurve.length < 3) {
    const mid = Math.round(durationSec * 0.5);
    retentionCurve = [
      { second: 0, retentionPct: 100, note: 'Açılış karesi' },
      { second: Math.min(3, durationSec), retentionPct: Math.max(35, Math.min(95, hook3sScore)), note: '3 sn kanca eşiği' },
      { second: mid, retentionPct: Math.max(20, Math.round((hook3sScore + pacingScore) * 0.38)) },
      { second: durationSec, retentionPct: Math.max(12, Math.round(overallScore * 0.42)), note: 'Bitiş / CTA' },
    ];
  } else {
    if (retentionCurve[0].second > 0) {
      retentionCurve.unshift({ second: 0, retentionPct: 100, note: 'Başlangıç' });
    } else {
      retentionCurve[0].retentionPct = 100;
    }
  }

  const rawIssues = Array.isArray(obj.dropOffIssues) ? obj.dropOffIssues : [];
  const dropOffIssues: DropOffIssue[] = rawIssues
    .map((item) => {
      const d = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const sev = d.severity === 'high' || d.severity === 'low' ? d.severity : 'medium';
      const issue = typeof d.issue === 'string' ? d.issue.trim().slice(0, 220) : '';
      const concreteFix = typeof d.concreteFix === 'string' ? d.concreteFix.trim().slice(0, 260) : '';
      if (!issue || !concreteFix) return null;
      return {
        timestampSec: Math.max(0, Math.min(durationSec, Math.round(Number(d.timestampSec) || 0))),
        severity: sev,
        issue,
        concreteFix,
      };
    })
    .filter((x): x is DropOffIssue => x !== null)
    .slice(0, 6);

  const whatWorks = Array.isArray(obj.whatWorks)
    ? obj.whatWorks
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim().slice(0, 180))
        .filter(Boolean)
        .slice(0, 5)
    : [];

  const audioObj = obj.audioDiagnostics && typeof obj.audioDiagnostics === 'object'
    ? (obj.audioDiagnostics as Record<string, unknown>)
    : {};
  const wpmNum = Number(audioObj.estimatedWpm);
  const audioDiagnostics: AudioDiagnostics = {
    hasSpeech: Boolean(audioObj.hasSpeech),
    estimatedWpm: Number.isFinite(wpmNum) && wpmNum > 0 && wpmNum < 400 ? Math.round(wpmNum) : null,
    pacingVerdict:
      typeof audioObj.pacingVerdict === 'string' && audioObj.pacingVerdict.trim()
        ? audioObj.pacingVerdict.trim().slice(0, 160)
        : 'Ses temposu kısa video ritmi için dengeli görünüyor.',
    clarityScore: clampScore(audioObj.clarityScore, clarityScore),
    soundNotes:
      typeof audioObj.soundNotes === 'string' && audioObj.soundNotes.trim()
        ? audioObj.soundNotes.trim().slice(0, 260)
        : 'İlk 2 saniyede net ürün dokusu / ASMR veya konuşma girişi izleyici tutmayı yükseltir.',
  };

  const rawTranscript = Array.isArray(obj.transcript) ? obj.transcript : [];
  let transcript: TranscriptSegment[] = rawTranscript
    .map((seg) => {
      const s = seg && typeof seg === 'object' ? (seg as Record<string, unknown>) : {};
      const text = typeof s.text === 'string' ? s.text.trim().slice(0, 220) : '';
      if (!text) return null;
      return {
        timestampSec: Math.max(0, Math.min(durationSec, Math.round(Number(s.timestampSec) || 0))),
        text,
      };
    })
    .filter((x): x is TranscriptSegment => x !== null)
    .slice(0, 40);

  if (transcript.length === 0 && meta.fallbackTranscript && meta.fallbackTranscript.length > 0) {
    transcript = meta.fallbackTranscript.slice(0, 40);
  }

  return {
    id: `vx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    inputMode: meta.inputMode,
    platform: meta.platform,
    depth: meta.depth,
    sourceLabel: meta.sourceLabel.slice(0, 120),
    durationSec,
    overallScore,
    hook3sScore,
    pacingScore,
    clarityScore,
    ctaScore,
    headlineVerdict:
      typeof obj.headlineVerdict === 'string' && obj.headlineVerdict.trim()
        ? obj.headlineVerdict.trim().slice(0, 140)
        : overallScore >= 78
        ? 'Yayınlanmaya yakın güçlü kurgu'
        : overallScore >= 60
        ? 'İlk 3 saniye ve tempo cilalanmalı'
        : 'Açılış kancası yeniden kurgulanmalı',
    summary:
      typeof obj.summary === 'string' && obj.summary.trim()
        ? obj.summary.trim().slice(0, 420)
        : 'Video kareleri ve senaryo ritmi kısa video izleyici tutma kriterlerine göre incelendi.',
    retentionCurve,
    dropOffIssues,
    whatWorks: whatWorks.length > 0 ? whatWorks : ['Ürün odağı ve görsel hikâye net tanımlanmış.'],
    audioDiagnostics,
    transcript,
    nextVideoAngle:
      typeof obj.nextVideoAngle === 'string' && obj.nextVideoAngle.trim()
        ? obj.nextVideoAngle.trim().slice(0, 260)
        : 'Son parçanın yerine oturduğu en tatmin edici 2 saniyelik anı videonun en başına taşıyarak yeni varyant çek.',
    recommendedHook:
      typeof obj.recommendedHook === 'string' && obj.recommendedHook.trim()
        ? obj.recommendedHook.trim().slice(0, 180)
        : 'Bu son parçanın yerine oturduğu ana kadar gözünü kırpma.',
  };
}

export function loadVideoXrayHistory(): VideoXrayReport[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(VIDEO_XRAY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VideoXrayReport[]).slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function saveVideoXrayHistory(reports: VideoXrayReport[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VIDEO_XRAY_STORAGE_KEY, JSON.stringify(reports.slice(0, 12)));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

export function updateReportOutcomeInHistory(
  reports: VideoXrayReport[],
  reportId: string,
  outcome: ActualVideoOutcome
): VideoXrayReport[] {
  return reports.map((r) => (r.id === reportId ? { ...r, outcome } : r));
}

// --- Browser-only Media Extractors (HTML5 Video + Canvas + OfflineAudioContext) ---

export async function extractVideoFramesFromFile(
  file: File,
  maxFrames = 8
): Promise<{ frames: VideoFrameSample[]; durationSec: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Video meta verileri okunamadı.')), 12_000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Bu video biçimi tarayıcıda açılamadı. MP4, MOV veya WebM deneyin.'));
      };
    });

    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(300, video.duration) : 15;
    const count = Math.max(3, Math.min(maxFrames, Math.ceil(durationSec / 4)));
    // Emphasize the critical first 3 seconds, then sample evenly across the clip
    const rawTimestamps = new Set<number>([0.2, Math.min(1.5, durationSec * 0.15), Math.min(3.0, durationSec * 0.25)]);
    for (let i = 1; i <= count; i += 1) {
      const t = (durationSec * i) / (count + 0.5);
      rawTimestamps.add(Math.min(Math.max(0.1, durationSec - 0.15), t));
    }
    const timestamps = Array.from(rawTimestamps)
      .sort((a, b) => a - b)
      .slice(0, maxFrames);

    const canvas = document.createElement('canvas');
    const maxDim = 480;
    const vw = video.videoWidth || 480;
    const vh = video.videoHeight || 854;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    canvas.width = Math.max(120, Math.round(vw * scale));
    canvas.height = Math.max(120, Math.round(vh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas kare çıkarıcı başlatılamadı.');

    const frames: VideoFrameSample[] = [];
    for (const ts of timestamps) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 2500);
        video.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        try {
          video.currentTime = Math.min(Math.max(0, ts), Math.max(0, durationSec - 0.05));
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.68);
      if (dataUrl.startsWith('data:image/jpeg;base64,')) {
        frames.push({ timestampSec: Math.round(ts * 10) / 10, dataUrl });
      }
    }

    return { frames, durationSec: Math.round(durationSec) };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function extractMonoWavBase64FromVideoFile(
  file: File,
  maxSeconds = 60
): Promise<{ audioBase64: string; mimeType: 'audio/wav'; durationSec: number } | null> {
  // Skip audio extraction on very large files (>55 MB) to keep browser memory responsive
  if (file.size > 55 * 1024 * 1024) return null;
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') return null;

  const ctx = new AudioCtx();
  try {
    const rawBuf = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
    const clipDuration = Math.min(decoded.duration, maxSeconds);
    if (!Number.isFinite(clipDuration) || clipDuration < 0.3) return null;

    const targetRate = 16000;
    const frameCount = Math.max(1, Math.floor(clipDuration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0, 0, clipDuration);
    const rendered = await offline.startRendering();
    const monoSamples = rendered.getChannelData(0);
    const wavBytes = encodeMonoWav(monoSamples, targetRate);

    // Stay safely within server JSON payload budget (~4.2 MB base64 cap)
    if (wavBytes.byteLength > 3_100_000) return null;
    return {
      audioBase64: uint8ToBase64(wavBytes),
      mimeType: 'audio/wav',
      durationSec: Math.round(clipDuration),
    };
  } catch {
    // Video might not have an audio track (e.g., silent timelapse) — frame-only analysis still works
    return null;
  } finally {
    await ctx.close().catch(() => undefined);
  }
}
