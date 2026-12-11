import test from 'node:test';
import assert from 'node:assert/strict';
import { EfficiencyCache, buildCacheKey } from '../server/efficiencyCache.ts';
import {
  computeChannelCalibration,
  encodeMonoWav,
  extractYoutubeVideoId,
  formatSecondsClock,
  normalizeVideoXrayReport,
  parseWavDurationSec,
  parseYoutubeCaptionXml,
  updateReportOutcomeInHistory,
  validateExternalVideoUrl,
} from './videoXray.ts';

test('EfficiencyCache caches identical payloads, respects TTL, evicts LRU, and coalesces concurrent requests', async () => {
  let fakeNow = 10_000;
  const cache = new EfficiencyCache({ maxEntries: 8, defaultTtlMs: 5_000, now: () => fakeNow });

  let calls = 0;
  const first = await cache.runCached('seo', { projectId: 'P1', b: 2, a: 1 }, async () => {
    calls += 1;
    return { score: 91 };
  });
  assert.equal(first.cacheHit, false);
  assert.equal(first.value.score, 91);

  // Key order invariance
  const second = await cache.runCached('seo', { a: 1, b: 2, projectId: 'P1' }, async () => {
    calls += 1;
    return { score: 50 };
  });
  assert.equal(second.cacheHit, true);
  assert.equal(second.value.score, 91);
  assert.equal(calls, 1);

  // bypassCache forces fresh producer call
  const bypassed = await cache.runCached(
    'seo',
    { a: 1, b: 2, projectId: 'P1' },
    async () => {
      calls += 1;
      return { score: 95 };
    },
    { bypassCache: true }
  );
  assert.equal(bypassed.cacheHit, false);
  assert.equal(bypassed.value.score, 95);
  assert.equal(calls, 2);

  // TTL expiry
  fakeNow += 6_000;
  const expired = await cache.runCached('seo', { a: 1, b: 2, projectId: 'P1' }, async () => {
    calls += 1;
    return { score: 99 };
  });
  assert.equal(expired.cacheHit, false);
  assert.equal(expired.value.score, 99);
  assert.equal(calls, 3);

  // In-flight coalescing
  let concurrentCalls = 0;
  const slowProducer = async () => {
    concurrentCalls += 1;
    await new Promise((r) => setTimeout(r, 25));
    return { ok: true };
  };
  const [c1, c2] = await Promise.all([
    cache.runCached('xray', { url: 'https://youtu.be/dQw4w9WgXcQ' }, slowProducer),
    cache.runCached('xray', { url: 'https://youtu.be/dQw4w9WgXcQ' }, slowProducer),
  ]);
  assert.equal(concurrentCalls, 1);
  assert.equal(c1.coalesced || c2.coalesced, true);

  // LRU eviction beyond maxEntries (8)
  for (let i = 0; i < 12; i += 1) {
    cache.set(buildCacheKey('evict', { i }), i, 10_000);
  }
  const stats = cache.getStats();
  assert.ok(stats.entries <= 8);
  assert.ok(stats.evictions >= 4);
});

test('validateExternalVideoUrl accepts allowlisted video URLs and blocks private/SSRF hosts', () => {
  const yt = validateExternalVideoUrl('https://www.youtube.com/shorts/abcDEF12345?feature=share');
  assert.equal(yt.ok, true);
  if (yt.ok) {
    assert.equal(yt.provider, 'youtube');
    assert.equal(yt.youtubeId, 'abcDEF12345');
  }

  const tt = validateExternalVideoUrl('https://www.tiktok.com/@craftshop/video/7349912345678901234');
  assert.equal(tt.ok, true);

  const ig = validateExternalVideoUrl('https://www.instagram.com/reel/C8xYz123456/');
  assert.equal(ig.ok, true);

  // Security / SSRF rejection
  assert.equal(validateExternalVideoUrl('http://127.0.0.1:3000/api/projects').ok, false);
  assert.equal(validateExternalVideoUrl('https://169.254.169.254/latest/meta-data/').ok, false);
  assert.equal(validateExternalVideoUrl('https://localhost/admin').ok, false);
  assert.equal(validateExternalVideoUrl('https://evil.example.com/youtube.com').ok, false);
  assert.equal(validateExternalVideoUrl('javascript:alert(1)').ok, false);
  assert.equal(validateExternalVideoUrl('http://www.youtube.com/watch?v=dQw4w9WgXcQ').ok, false);
});

test('extractYoutubeVideoId and parseYoutubeCaptionXml parse timedtext cleanly', () => {
  assert.equal(extractYoutubeVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYoutubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5s'), 'dQw4w9WgXcQ');
  assert.equal(extractYoutubeVideoId('https://www.youtube.com/shorts/short'), null);

  const xml = `
    <transcript>
      <text start="0.4" dur="2.1">Watch this &amp; hear the wooden click!</text>
      <text start="3.6" dur="2.0">Every piece is <b>laser-cut</b>&#39;s perfection.</text>
    </transcript>
  `;
  const segs = parseYoutubeCaptionXml(xml);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].timestampSec, 0);
  assert.equal(segs[0].text, 'Watch this & hear the wooden click!');
  assert.equal(segs[1].timestampSec, 4);
  assert.equal(segs[1].text, "Every piece is laser-cut's perfection.");
});

test('encodeMonoWav produces a valid 16kHz RIFF WAVE buffer with accurate duration', () => {
  const sampleRate = 16000;
  const samples = new Float32Array(sampleRate * 2); // 2 seconds
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.25;
  }
  const wav = encodeMonoWav(samples, sampleRate);
  assert.equal(String.fromCharCode(wav[0], wav[1], wav[2], wav[3]), 'RIFF');
  assert.equal(String.fromCharCode(wav[8], wav[9], wav[10], wav[11]), 'WAVE');
  assert.equal(parseWavDurationSec(wav), 2);
  assert.equal(formatSecondsClock(65), '01:05');
});

test('normalizeVideoXrayReport and computeChannelCalibration produce safe, deterministic structures', () => {
  const report = normalizeVideoXrayReport(
    {
      overallScore: 84,
      hook3sScore: 76,
      pacingScore: 88,
      clarityScore: 90,
      ctaScore: 72,
      headlineVerdict: 'Güçlü doku, açılış 1 saniye hızlanabilir',
      summary: 'Ahşap tık sesi izleyiciyi yakalıyor fakat ilk kare biraz durağan.',
      retentionCurve: [
        { second: 0, retentionPct: 100 },
        { second: 3, retentionPct: 74, note: 'İlk kanca' },
        { second: 12, retentionPct: 52 },
        { second: 22, retentionPct: 38 },
      ],
      dropOffIssues: [
        {
          timestampSec: 2,
          severity: 'high',
          issue: 'İlk 1.5 saniyede hareket başlamıyor',
          concreteFix: 'Videoyu son ahşap parçanın yuvaya tık diye oturduğu anla başlat.',
        },
      ],
      whatWorks: ['Mat ceviz masa ışığı ürünü çok temiz öne çıkarıyor'],
      audioDiagnostics: {
        hasSpeech: true,
        estimatedWpm: 148,
        pacingVerdict: 'Akıcı konuşma temposu',
        clarityScore: 89,
        soundNotes: 'ASMR tık sesi net duyuluyor.',
      },
      nextVideoAngle: 'Kutu açılışından doğrudan son parça kilidine hızlı kesme yap.',
      recommendedHook: 'Bu 500 ahşap parçanın sonuncusunu izlemeden geçme.',
    },
    {
      inputMode: 'upload',
      platform: 'instagram_reels',
      depth: 'detailed',
      sourceLabel: 'botanical-reel.mp4',
      durationSec: 22,
    }
  );

  assert.equal(report.overallScore, 84);
  assert.equal(report.retentionCurve[0].retentionPct, 100);
  assert.equal(report.dropOffIssues.length, 1);

  const updatedHistory = updateReportOutcomeInHistory([report], report.id, {
    views: 12400,
    hold3sPct: 68,
    completionPct: 36,
    loggedAt: '2026-12-08T16:00:00.000Z',
  });
  const calibration = computeChannelCalibration(updatedHistory);
  assert.ok(calibration);
  assert.equal(calibration.sampleCount, 1);
  assert.equal(calibration.avgViews, 12400);
  assert.equal(calibration.avgHold3sPct, 68);
});
