import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  FileText,
  Film,
  Link2,
  Loader2,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import { StudioModal } from './StudioModal';
import type { StudioProject } from '../utils/studioEngine';
import { copyTextReliably } from '../utils/studioProductivity';
import {
  VIDEO_XRAY_DEPTH_LABELS,
  VIDEO_XRAY_PLATFORM_LABELS,
  computeChannelCalibration,
  extractMonoWavBase64FromVideoFile,
  extractVideoFramesFromFile,
  formatSecondsClock,
  loadVideoXrayHistory,
  saveVideoXrayHistory,
  updateReportOutcomeInHistory,
  validateExternalVideoUrl,
  type RetentionPoint,
  type VideoFrameSample,
  type VideoXrayDepth,
  type VideoXrayInputMode,
  type VideoXrayPlatform,
  type VideoXrayReport,
} from '../utils/videoXray';

interface VideoXrayDrawerProps {
  open: boolean;
  embedded?: boolean;
  project: StudioProject | null;
  onClose: () => void;
  onApplyHookToProject: (hook: string) => void;
  onSendFixToDirector: (prompt: string) => void;
  onNotify: (message: string) => void;
}

function buildProjectDraftNotes(project: StudioProject | null): string {
  if (!project) return '';
  const lines: string[] = [];
  if (project.hook.trim()) lines.push(`İlk 2 sn Kanca: ${project.hook.trim()}`);
  if (project.concept.trim()) lines.push(`Konsept: ${project.concept.trim()}`);
  if (project.scenes.length > 0) {
    lines.push('Sahneler:');
    project.scenes.slice(0, 5).forEach((s, i) => {
      lines.push(`${i + 1}. ${s.title} (${s.durationSec} sn) — ${s.visualNote || s.motionPrompt.slice(0, 120)}`);
    });
  }
  return lines.join('\n');
}

function scoreColorClass(score: number): string {
  if (score >= 78) return 'text-[var(--color-ready)]';
  if (score >= 60) return 'text-[var(--color-accent)]';
  return 'text-[#FCA5A5]';
}

const RetentionCurveChart: React.FC<{ curve: RetentionPoint[]; durationSec: number }> = ({
  curve,
  durationSec,
}) => {
  const width = 600;
  const height = 176;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const safeDur = Math.max(1, durationSec);

  const coords = curve.map((pt) => {
    const x = padL + (Math.min(safeDur, Math.max(0, pt.second)) / safeDur) * innerW;
    const y = padT + (1 - Math.min(100, Math.max(0, pt.retentionPct)) / 100) * innerH;
    return { ...pt, x, y };
  });

  const linePath = coords
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : '';

  return (
    <div className="rounded-xl border border-[#F2E8D5]/[0.09] bg-[#120F0C] p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#F5F1E8]">Tahmini İzleyici Tutma Eğrisi</span>
        <span className="font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums">
          00:00 → {formatSecondsClock(durationSec)}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block"
        role="img"
        aria-label="Video izleyici tutma grafiği"
      >
        <defs>
          <linearGradient id="vxRetentionFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D98A46" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#D98A46" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[100, 75, 50, 25].map((pct) => {
          const y = padT + (1 - pct / 100) * innerH;
          return (
            <g key={pct}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke="rgba(242,232,213,0.09)"
                strokeDasharray={pct === 50 ? '4 4' : undefined}
              />
              <text
                x={padL - 8}
                y={y + 3.5}
                textAnchor="end"
                fill="#938876"
                fontSize="10"
                fontFamily="monospace"
              >
                %{pct}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#vxRetentionFill)" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="#D98A46"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {coords.map((pt, idx) => (
          <g key={`${pt.second}-${idx}`}>
            <circle
              cx={pt.x}
              cy={pt.y}
              r="4"
              fill={pt.retentionPct >= 65 ? '#73B87E' : pt.retentionPct >= 45 ? '#D98A46' : '#F26D6D'}
              stroke="#120F0C"
              strokeWidth="1.5"
            />
            {(idx === 0 || idx === coords.length - 1 || idx === 1 || coords.length <= 6) && (
              <text
                x={pt.x}
                y={height - 8}
                textAnchor={idx === 0 ? 'start' : idx === coords.length - 1 ? 'end' : 'middle'}
                fill="#938876"
                fontSize="10"
                fontFamily="monospace"
              >
                {formatSecondsClock(pt.second)}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
};

export const VideoXrayDrawer: React.FC<VideoXrayDrawerProps> = ({
  open,
  embedded = false,
  project,
  onClose,
  onApplyHookToProject,
  onSendFixToDirector,
  onNotify,
}) => {
  const [inputMode, setInputMode] = useState<VideoXrayInputMode>('upload');
  const [platform, setPlatform] = useState<VideoXrayPlatform>('instagram_reels');
  const [depth, setDepth] = useState<VideoXrayDepth>('detailed');

  const [videoUrl, setVideoUrl] = useState('');
  const [creatorNotes, setCreatorNotes] = useState(() => buildProjectDraftNotes(project));
  const [extraNote, setExtraNote] = useState('');
  const [durationSec, setDurationSec] = useState<number>(24);
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [frames, setFrames] = useState<VideoFrameSample[]>([]);
  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioStatus, setAudioStatus] = useState<string>('');
  const [extracting, setExtracting] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<VideoXrayReport | null>(null);
  const [lastMeta, setLastMeta] = useState<{ cacheHit: boolean; elapsedMs: number; model: string } | null>(null);
  const [history, setHistory] = useState<VideoXrayReport[]>(() => loadVideoXrayHistory());

  const [showCalForm, setShowCalForm] = useState(false);
  const [calViews, setCalViews] = useState('4500');
  const [calHold3s, setCalHold3s] = useState('64');
  const [calCompletion, setCalCompletion] = useState('32');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if ((open || embedded) && !creatorNotes.trim() && project) {
      setCreatorNotes(buildProjectDraftNotes(project));
    }
  }, [open, embedded, project, creatorNotes]);

  const calibration = useMemo(() => computeChannelCalibration(history), [history]);

  const handleVideoFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('video/')) {
      setError('Lütfen MP4, MOV veya WebM formatında bir video seçin.');
      return;
    }
    if (file.size > 85 * 1024 * 1024) {
      setError('Video dosyası 85 MB sınırını aşıyor. Daha kısa bir klip seçin.');
      return;
    }

    setExtracting(true);
    setSourceLabel(file.name);
    setAudioStatus('Kareler ve ses çıkarılıyor…');
    try {
      const [{ frames: extractedFrames, durationSec: dur }, audioRes] = await Promise.all([
        extractVideoFramesFromFile(file, 8),
        extractMonoWavBase64FromVideoFile(file, 60),
      ]);
      setFrames(extractedFrames);
      setDurationSec(dur);
      if (audioRes) {
        setAudioBase64(audioRes.audioBase64);
        setAudioStatus(`16 kHz ses çıkarıldı (${audioRes.durationSec} sn)`);
      } else {
        setAudioBase64(null);
        setAudioStatus('Sessiz klip veya büyük dosya — görsel karelerle analiz edilecek');
      }
      onNotify(`${extractedFrames.length} video karesi röntgene hazırlandı`);
    } catch (err) {
      setFrames([]);
      setAudioBase64(null);
      setAudioStatus('');
      setError(err instanceof Error ? err.message : 'Video kareleri çıkarılamadı.');
    } finally {
      setExtracting(false);
    }
  };

  const runAnalysis = async (forceRefresh = false) => {
    setError(null);

    if (inputMode === 'url') {
      const check = validateExternalVideoUrl(videoUrl);
      if (!check.ok) {
        setError(check.error);
        return;
      }
    } else if (inputMode === 'upload' && frames.length === 0 && !extraNote.trim()) {
      setError('Önce bir video dosyası seçin veya Taslak Kontrolü sekmesine geçin.');
      return;
    } else if (inputMode === 'notes' && !creatorNotes.trim() && !project) {
      setError('Analiz için kısa bir senaryo veya video notu yazın.');
      return;
    }

    setAnalyzing(true);
    try {
      const effectiveNotes = inputMode === 'notes' ? creatorNotes.trim() : extraNote.trim();
      const res = await fetch('/api/video-xray/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inputMode,
          platform,
          depth,
          videoUrl: inputMode === 'url' ? videoUrl.trim() : undefined,
          creatorNotes: effectiveNotes || undefined,
          durationSec,
          sourceLabel:
            inputMode === 'upload'
              ? sourceLabel || 'Yüklenen Video'
              : inputMode === 'url'
              ? videoUrl.trim()
              : project?.title || 'Taslak Senaryo',
          frames: inputMode === 'upload' ? frames : [],
          audioBase64: inputMode === 'upload' ? audioBase64 : null,
          audioMimeType: 'audio/wav',
          projectContext: project
            ? {
                title: project.title,
                hook: project.hook,
                concept: project.concept,
                visualAnchor: project.visualAnchor,
              }
            : undefined,
          calibration,
          forceRefresh,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Video röntgeni tamamlanamadı.');
      }

      const nextReport = data.report as VideoXrayReport;
      setReport(nextReport);
      setLastMeta({
        cacheHit: Boolean(data.cacheHit),
        elapsedMs: Number(data.elapsedMs) || 0,
        model: String(data.model || ''),
      });
      const nextHistory = [nextReport, ...history.filter((h) => h.id !== nextReport.id)].slice(0, 12);
      setHistory(nextHistory);
      saveVideoXrayHistory(nextHistory);
      onNotify(data.cacheHit ? 'Video röntgeni önbellekten anında yüklendi' : 'Video röntgeni hazır');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Video röntgeni sırasında hata oluştu.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSaveCalibration = () => {
    if (!report) return;
    const views = Math.max(1, Math.round(Number(calViews) || 0));
    const hold3sPct = Math.max(0, Math.min(100, Math.round(Number(calHold3s) || 0)));
    const completionPct = Math.max(0, Math.min(100, Math.round(Number(calCompletion) || 0)));
    const outcome = { views, hold3sPct, completionPct, loggedAt: new Date().toISOString() };
    const nextHistory = updateReportOutcomeInHistory(history, report.id, outcome);
    setHistory(nextHistory);
    setReport({ ...report, outcome });
    saveVideoXrayHistory(nextHistory);
    setShowCalForm(false);
    onNotify('Gerçek izlenme sonucu kaydedildi — sonraki analizler buna göre kalibre edilecek');
  };

  const handleCopyHook = async (text: string) => {
    const ok = await copyTextReliably(text);
    onNotify(ok ? 'Önerilen kanca kopyalandı' : 'Pano kopyalama izni alınamadı');
  };

  const xrayBody = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void handleVideoFile(f);
        }}
        className="hidden"
        data-testid="vx-file-input"
      />

      {/* Input Mode Tabs */}
      <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[#120F0C] border border-white/[0.08]">
        {(
          [
            { id: 'upload' as VideoXrayInputMode, label: 'Video Yükle', icon: Upload },
            { id: 'url' as VideoXrayInputMode, label: 'Video Linki', icon: Link2 },
            { id: 'notes' as VideoXrayInputMode, label: 'Taslak Kontrolü', icon: FileText },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = inputMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`vx-tab-${tab.id}`}
              onClick={() => {
                setInputMode(tab.id);
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#29221B] text-[#F3F1EC] border border-white/[0.12]'
                  : 'text-[var(--color-ink-muted)] hover:text-[#F3F1EC]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Mode-Specific Input Surface */}
      <div className="rounded-2xl border border-white/[0.09] bg-[#1C1713] p-4 space-y-4">
        {inputMode === 'upload' && (
          <div className="space-y-3">
            <button
              type="button"
              data-testid="vx-pick-file-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={extracting}
              className="w-full rounded-xl border border-dashed border-white/[0.18] hover:border-[var(--color-accent)]/70 bg-[#120F0C] px-4 py-6 text-center transition-colors cursor-pointer disabled:opacity-60"
            >
              <div className="flex flex-col items-center gap-2">
                {extracting ? (
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--color-accent)]" />
                ) : (
                  <Film className="w-6 h-6 text-[var(--color-accent)]" />
                )}
                <div className="text-sm font-semibold text-[#F3F1EC]">
                  {extracting
                    ? 'Video kareleri ve ses çıkarılıyor…'
                    : sourceLabel
                    ? `${sourceLabel} (${durationSec} sn)`
                    : 'MP4, MOV veya WebM videonu seç'}
                </div>
                <p className="text-xs text-[var(--color-ink-muted)]">
                  Video tarayıcında işlenir; yalnızca seçilmiş kareler ve konuşma sesi analiz edilir.
                </p>
              </div>
            </button>

            {frames.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#F3F1EC] font-medium">
                    Çıkarılan Kareler ({frames.length})
                  </span>
                  <span className="text-[var(--color-ink-muted)]">{audioStatus}</span>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                  {frames.map((fr, idx) => (
                    <div
                      key={`${fr.timestampSec}-${idx}`}
                      className="rounded-lg overflow-hidden border border-white/[0.10] bg-[#120F0C]"
                    >
                      <img
                        src={fr.dataUrl}
                        alt={`Kare ${formatSecondsClock(fr.timestampSec)}`}
                        className="w-full aspect-[9/16] object-cover"
                      />
                      <div className="px-1 py-0.5 text-center font-mono text-[10px] text-[var(--color-ink-muted)] tabular-nums">
                        {formatSecondsClock(fr.timestampSec)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {inputMode === 'url' && (
          <div className="space-y-2">
            <label htmlFor="vx-url-field" className="block text-xs font-semibold text-[#F3F1EC]">
              Herkese Açık Video Linki (YouTube, Shorts, TikTok, Instagram Reels)
            </label>
            <input
              id="vx-url-field"
              data-testid="vx-url-input"
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://www.youtube.com/shorts/..."
              className="w-full h-11 rounded-xl bg-[#120F0C] border border-white/[0.14] focus:border-[var(--color-accent)] px-3.5 text-sm text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none"
            />
            <p className="text-[11.5px] text-[var(--color-ink-muted)]">
              YouTube linklerinde başlık ve altyazılar otomatik okunur; TikTok/Reels için aşağıya kısa çekim notu da ekleyebilirsin.
            </p>
          </div>
        )}

        {inputMode === 'notes' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="vx-notes-field" className="text-xs font-semibold text-[#F3F1EC]">
                Video Akışı / Kanca / Sahne Notların
              </label>
              {project && (
                <button
                  type="button"
                  onClick={() => setCreatorNotes(buildProjectDraftNotes(project))}
                  className="text-[11.5px] font-medium text-[var(--color-accent)] hover:text-[#F3F1EC] transition-colors cursor-pointer"
                >
                  Aktif Projeden Doldur
                </button>
              )}
            </div>
            <textarea
              id="vx-notes-field"
              data-testid="vx-notes-input"
              rows={4}
              value={creatorNotes}
              onChange={(e) => setCreatorNotes(e.target.value)}
              placeholder="Örn: İlk 2 saniyede ahşap parçanın tık sesini gösteriyorum, 5. saniyede fiyat ve kutu açılışına geçiyorum..."
              className="w-full rounded-xl bg-[#120F0C] border border-white/[0.14] focus:border-[var(--color-accent)] px-3.5 py-2.5 text-sm text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none resize-y"
            />
          </div>
        )}

        {inputMode !== 'notes' && (
          <div className="space-y-1.5">
            <label htmlFor="vx-extra-note" className="block text-[11.5px] text-[var(--color-ink-secondary)]">
              Ek bağlam veya hedef (isteğe bağlı)
            </label>
            <input
              id="vx-extra-note"
              type="text"
              value={extraNote}
              onChange={(e) => setExtraNote(e.target.value)}
              placeholder="Örn: Etsy mağazama hediye alıcılarını çekmek istiyorum"
              className="w-full h-10 rounded-xl bg-[#120F0C] border border-white/[0.10] focus:border-[var(--color-accent)] px-3 text-xs text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none"
            />
          </div>
        )}

        {/* Platform & Depth selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/[0.07]">
          <div className="space-y-1.5">
            <label htmlFor="vx-platform-select" className="block text-[11.5px] text-[var(--color-ink-secondary)]">
              Hedef Platform
            </label>
            <select
              id="vx-platform-select"
              data-testid="vx-platform-select"
              value={platform}
              onChange={(e) => setPlatform(e.target.value as VideoXrayPlatform)}
              className="w-full h-10 rounded-xl bg-[#120F0C] border border-white/[0.12] px-3 text-xs font-medium text-[#F3F1EC] focus:border-[var(--color-accent)] focus:outline-none"
            >
              {(Object.keys(VIDEO_XRAY_PLATFORM_LABELS) as VideoXrayPlatform[]).map((p) => (
                <option key={p} value={p} className="bg-[#120F0C]">
                  {VIDEO_XRAY_PLATFORM_LABELS[p]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="vx-depth-select" className="block text-[11.5px] text-[var(--color-ink-secondary)]">
              Teşhis Sertliği
            </label>
            <select
              id="vx-depth-select"
              data-testid="vx-depth-select"
              value={depth}
              onChange={(e) => setDepth(e.target.value as VideoXrayDepth)}
              className="w-full h-10 rounded-xl bg-[#120F0C] border border-white/[0.12] px-3 text-xs font-medium text-[#F3F1EC] focus:border-[var(--color-accent)] focus:outline-none"
            >
              {(Object.keys(VIDEO_XRAY_DEPTH_LABELS) as VideoXrayDepth[]).map((d) => (
                <option key={d} value={d} className="bg-[#120F0C]">
                  {VIDEO_XRAY_DEPTH_LABELS[d].label} — {VIDEO_XRAY_DEPTH_LABELS[d].hint}
                </option>
              ))}
            </select>
          </div>
        </div>

        {calibration && (
          <div className="rounded-xl bg-[#120F0C] border border-white/[0.07] px-3.5 py-2.5 text-xs text-[var(--color-ink-secondary)] flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong className="text-[#F3F1EC]">Kanal Kalibrasyonu Aktif ({calibration.sampleCount} video):</strong>{' '}
              Ort. {calibration.avgViews.toLocaleString('tr-TR')} izlenme · %{calibration.avgHold3sPct} 3sn tutma
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            data-testid="vx-run-btn"
            disabled={analyzing || extracting}
            onClick={() => void runAnalysis(false)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-full bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-xs font-semibold transition-all active:scale-[0.98] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {analyzing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>{analyzing ? 'Video Röntgeni Çekiliyor…' : 'Video Röntgenini Çek'}</span>
          </button>

          {report && (
            <button
              type="button"
              disabled={analyzing}
              onClick={() => void runAnalysis(true)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full border border-white/[0.12] bg-white/[0.03] hover:bg-white/[0.08] text-xs font-medium text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Önbelleksiz Yenile</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="vx-error-banner"
          className="rounded-xl border border-[#F26D6D]/35 bg-[#F26D6D]/10 px-4 py-3 text-xs text-[#FCA5A5] flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Analysis Report Output */}
      {report && (
        <section data-testid="vx-report-view" className="space-y-4">
          {/* Scoreboard */}
          <div className="rounded-2xl border border-white/[0.10] bg-[#1C1713] p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--color-ink-muted)]">
                  <span>{VIDEO_XRAY_PLATFORM_LABELS[report.platform]}</span>
                  <span>·</span>
                  <span>{report.durationSec} sn</span>
                  {lastMeta?.cacheHit && (
                    <>
                      <span>·</span>
                      <span className="text-[var(--color-ready)] inline-flex items-center gap-1">
                        <Zap className="w-3 h-3" />
                        Önbellekten anında ({lastMeta.elapsedMs} ms)
                      </span>
                    </>
                  )}
                </div>
                <h3 className="text-base font-semibold text-[#F3F1EC]">{report.headlineVerdict}</h3>
                <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">{report.summary}</p>
              </div>
              <div className="text-right shrink-0">
                <div className={`font-mono text-3xl font-bold tabular-nums leading-none ${scoreColorClass(report.overallScore)}`}>
                  {report.overallScore}
                  <span className="text-xs font-normal text-[var(--color-ink-muted)]">/100</span>
                </div>
                <span className="text-[11px] text-[var(--color-ink-muted)]">Genel Skor</span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-white/[0.07]">
              {[
                { label: 'İlk 3 sn Kanca', val: report.hook3sScore },
                { label: 'Tempo & Ritim', val: report.pacingScore },
                { label: 'Görsel Netlik', val: report.clarityScore },
                { label: 'Eylem Çağrısı', val: report.ctaScore },
              ].map((m) => (
                <div key={m.label} className="rounded-xl bg-[#120F0C] border border-white/[0.07] px-3 py-2.5">
                  <div className="text-[11px] text-[var(--color-ink-muted)]">{m.label}</div>
                  <div className={`font-mono text-lg font-semibold tabular-nums mt-0.5 ${scoreColorClass(m.val)}`}>
                    {m.val}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Retention Curve SVG */}
          <RetentionCurveChart curve={report.retentionCurve} durationSec={report.durationSec} />

          {/* Timestamped Drop-Off Issues & Fixes */}
          {report.dropOffIssues.length > 0 && (
            <div className="rounded-2xl border border-white/[0.09] bg-[#1C1713] p-4 space-y-3">
              <h4 className="text-sm font-semibold text-[#F3F1EC]">
                İzleyici Kaybı Noktaları &amp; Somut Kurgu Düzeltmeleri
              </h4>
              <div className="space-y-2.5">
                {report.dropOffIssues.map((item, idx) => (
                  <div
                    key={`${item.timestampSec}-${idx}`}
                    className="rounded-xl border border-white/[0.08] bg-[#120F0C] p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--color-accent)] tabular-nums">
                          {formatSecondsClock(item.timestampSec)}
                        </span>
                        <span
                          className={`text-[11px] font-medium ${
                            item.severity === 'high'
                              ? 'text-[#FCA5A5]'
                              : item.severity === 'medium'
                              ? 'text-[var(--color-accent)]'
                              : 'text-[var(--color-ink-muted)]'
                          }`}
                        >
                          {item.severity === 'high' ? 'Kritik Kayıp' : item.severity === 'medium' ? 'Orta Risk' : 'İyileştirme'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSendFixToDirector(
                            `Video Röntgeni ${formatSecondsClock(item.timestampSec)} uyarısını uygula: "${item.issue}". Çözüm: ${item.concreteFix}`
                          );
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--color-accent)] hover:text-[#F3F1EC] transition-colors cursor-pointer"
                      >
                        <MessageSquare className="w-3 h-3" />
                        <span>Yönetmene Gönder</span>
                      </button>
                    </div>
                    <p className="text-xs text-[#F3F1EC] font-medium">{item.issue}</p>
                    <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">
                      <strong className="text-[var(--color-ready)]">Düzeltme:</strong> {item.concreteFix}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Audio Diagnostics + What Works */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="rounded-2xl border border-white/[0.09] bg-[#1C1713] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F3F1EC]">
                  <Volume2 className="w-4 h-4 text-[var(--color-accent)]" />
                  Ses &amp; Konuşma Röntgeni
                </span>
                <span className="font-mono text-xs tabular-nums text-[var(--color-ink-muted)]">
                  {report.audioDiagnostics.estimatedWpm ? `${report.audioDiagnostics.estimatedWpm} kel/dk` : `Netlik ${report.audioDiagnostics.clarityScore}`}
                </span>
              </div>
              <p className="text-xs font-medium text-[#F3F1EC]">{report.audioDiagnostics.pacingVerdict}</p>
              <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">{report.audioDiagnostics.soundNotes}</p>
            </div>

            <div className="rounded-2xl border border-white/[0.09] bg-[#1C1713] p-4 space-y-2.5">
              <span className="text-xs font-semibold text-[#F3F1EC] block">Güçlü Çalışan Yönler</span>
              <ul className="space-y-1.5">
                {report.whatWorks.map((w, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-xs text-[var(--color-ink-secondary)]">
                    <Check className="w-3.5 h-3.5 text-[var(--color-ready)] shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Recommended Hook + Next Angle (1-Click Apply) */}
          <div className="rounded-2xl border border-[var(--color-accent)]/35 bg-[#1C1713] p-4 space-y-3">
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-[var(--color-accent)]">Önerilen İlk 2 Saniye Kancası</span>
              <p className="text-sm font-semibold text-[#F3F1EC] leading-snug">{report.recommendedHook}</p>
            </div>
            <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">
              <strong className="text-[#F3F1EC]">Sonraki Çekim Açısı:</strong> {report.nextVideoAngle}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {project && (
                <button
                  type="button"
                  data-testid="vx-apply-hook-btn"
                  onClick={() => {
                    onApplyHookToProject(report.recommendedHook);
                    onNotify('Önerilen kanca aktif projeye uygulandı');
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Proje Kancasına Uygula</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCopyHook(report.recommendedHook)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.10] text-xs font-medium text-[#F3F1EC] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Kancayı Kopyala</span>
              </button>
            </div>
          </div>

          {/* Optional Channel Outcome Calibration */}
          <div className="rounded-xl border border-white/[0.08] bg-[#120F0C] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F3F1EC]">
                {report.outcome
                  ? `Gerçek Sonuç Kayıtlı: ${report.outcome.views.toLocaleString('tr-TR')} izlenme · %${report.outcome.hold3sPct} 3sn · %${report.outcome.completionPct} tamamlanma`
                  : 'Bu videoyu yayınladıktan sonra gerçek izlenmeni gir (sonraki röntgenleri kalibre eder)'}
              </span>
              <button
                type="button"
                onClick={() => setShowCalForm((v) => !v)}
                className="text-xs font-semibold text-[var(--color-accent)] hover:text-[#F3F1EC] transition-colors cursor-pointer whitespace-nowrap"
              >
                {showCalForm ? 'Gizle' : report.outcome ? 'Güncelle' : 'Sonuç Gir'}
              </button>
            </div>

            {showCalForm && (
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/[0.07]">
                <label className="space-y-1 text-[11px] text-[var(--color-ink-muted)]">
                  <span>İzlenme</span>
                  <input
                    type="number"
                    min="1"
                    value={calViews}
                    onChange={(e) => setCalViews(e.target.value)}
                    className="w-full h-9 rounded-lg bg-[#1C1713] border border-white/[0.12] px-2.5 font-mono text-xs text-[#F3F1EC] tabular-nums"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-[var(--color-ink-muted)]">
                  <span>3 sn Tutma (%)</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={calHold3s}
                    onChange={(e) => setCalHold3s(e.target.value)}
                    className="w-full h-9 rounded-lg bg-[#1C1713] border border-white/[0.12] px-2.5 font-mono text-xs text-[#F3F1EC] tabular-nums"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-[var(--color-ink-muted)]">
                  <span>Tamamlanma (%)</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={calCompletion}
                    onChange={(e) => setCalCompletion(e.target.value)}
                    className="w-full h-9 rounded-lg bg-[#1C1713] border border-white/[0.12] px-2.5 font-mono text-xs text-[#F3F1EC] tabular-nums"
                  />
                </label>
                <div className="col-span-3 flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={handleSaveCalibration}
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-4 rounded-full bg-[var(--color-ready)] text-[#120F0C] text-xs font-semibold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Kalibrasyonu Kaydet</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Recent X-Ray History */}
      {history.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-white/[0.08]">
          <span className="text-xs font-semibold text-[var(--color-ink-secondary)]">
            Son Video Röntgenleri ({history.length})
          </span>
          <div className="space-y-1.5">
            {history.slice(0, 4).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setReport(item)}
                className={`w-full text-left rounded-xl border px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  report?.id === item.id
                    ? 'bg-white/[0.07] border-[var(--color-accent)]/60'
                    : 'bg-[#120F0C] border-white/[0.07] hover:border-white/[0.16]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#F3F1EC] truncate">{item.sourceLabel}</div>
                  <div className="text-[11px] text-[var(--color-ink-muted)] truncate">
                    {VIDEO_XRAY_PLATFORM_LABELS[item.platform]} · {item.headlineVerdict}
                  </div>
                </div>
                <span className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${scoreColorClass(item.overallScore)}`}>
                  {item.overallScore}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );

  if (embedded) {
    return (
      <div data-testid="video-xray-embedded" className="space-y-5">
        {xrayBody}
      </div>
    );
  }

  return (
    <StudioModal
      open={open}
      onClose={onClose}
      mode="drawer"
      side="right"
      size="xl"
      ariaLabel="Video Röntgeni"
      testId="video-xray-modal"
      panelClassName="max-w-[780px] w-full"
      kicker="İzleyici Tutma & Ses Teşhisi"
      title="Video Röntgeni"
      subtitle="İlk 3 saniye kancasını, izleyici kaybı saniyelerini ve somut kurgu düzeltmelerini saniyeler içinde gör."
      icon={<Activity className="w-5 h-5 text-[var(--color-accent)]" />}
      bodyClassName="p-5 space-y-5"
    >
      {xrayBody}
    </StudioModal>
  );
};
