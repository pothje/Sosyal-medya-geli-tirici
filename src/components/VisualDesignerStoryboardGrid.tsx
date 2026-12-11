import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Copy, Frame, ImagePlus, Loader2, Plus, Sparkles, Tag } from 'lucide-react';
import type { StudioProject } from '../utils/studioEngine';
import { STORYBOARD_2X2_PAGE_SIZE, buildVisualStoryboardGrid, getStoryboardSheetIndexForScene } from '../utils/visualStoryboardGrid';
import { computeEtsy2026AlgorithmScore, type VisualEtsyTagSuggestion } from '../utils/visualSceneEtsyTags';
import { getImpastoTabPreset } from '../utils/impastoTabStyles';
import { ImpastoTabBackdrop } from './ImpastoSurface';
import { StudioCard } from './StudioCard';

interface VisualDesignerStoryboardGridProps {
  project: StudioProject;
  resolvedProductPhotoUrl: string | null;
  selectedSceneId: string;
  isDocked: boolean;
  uploadingPhoto?: boolean;
  onSelectScene: (sceneId: string) => void;
  onRequestPhotoUpload?: () => void;
  onCreateScenesPrompt?: () => void;
  onApplyKeyframeDirective?: (directive: string) => void;
  onAddTagsToEtsySeo?: (tags: VisualEtsyTagSuggestion[]) => { addedCount: number; atCapacity: boolean } | void;
}

function useAnimatedPercent(target: number): number {
  const [displayed, setDisplayed] = useState(target);
  const currentRef = useRef(target);
  useEffect(() => {
    const prefersReduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) { currentRef.current = target; setDisplayed(target); return undefined; }
    const from = currentRef.current;
    if (from === target) return undefined;
    const start = performance.now();
    let rafId = 0;
    const tick = (now: number) => {
      const elapsed = Math.min(1, (now - start) / 420);
      const next = Math.round(from + (target - from) * (1 - Math.pow(1 - elapsed, 3)));
      currentRef.current = next;
      setDisplayed(next);
      if (elapsed < 1) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target]);
  return displayed;
}

export const VisualDesignerStoryboardGrid: React.FC<VisualDesignerStoryboardGridProps> = ({
  project, resolvedProductPhotoUrl, selectedSceneId, isDocked, uploadingPhoto = false,
  onSelectScene, onRequestPhotoUpload, onCreateScenesPrompt, onApplyKeyframeDirective, onAddTagsToEtsySeo,
}) => {
  const grid = useMemo(() => buildVisualStoryboardGrid(project), [project]);
  const [imgFailed, setImgFailed] = useState(false);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [copiedTagKey, setCopiedTagKey] = useState<string | null>(null);
  const [seoFeedback, setSeoFeedback] = useState<string | null>(null);
  const [deselectedByScene, setDeselectedByScene] = useState<Record<string, Record<string, boolean>>>({});

  useEffect(() => { setImgFailed(false); }, [resolvedProductPhotoUrl]);
  useEffect(() => { setSheetIndex(getStoryboardSheetIndexForScene(grid.sheets, selectedSceneId)); setSeoFeedback(null); }, [grid.sheets, selectedSceneId]);

  const photoReady = grid.hasPhotoReference && Boolean(resolvedProductPhotoUrl) && !imgFailed;
  const safeSheetIndex = Math.min(sheetIndex, Math.max(0, grid.totalSheets - 1));
  const currentSheet = grid.sheets[safeSheetIndex] ?? [];
  const fillerSlotCount = currentSheet.length > 0 && currentSheet.length < STORYBOARD_2X2_PAGE_SIZE ? STORYBOARD_2X2_PAGE_SIZE - currentSheet.length : 0;

  const activeCard = grid.cards.find((c) => c.sceneId === selectedSceneId) ?? currentSheet[0] ?? null;
  const activeDeselectedMap = activeCard ? deselectedByScene[activeCard.sceneId] ?? {} : {};
  const activeSelectedTags = useMemo(() => (activeCard ? activeCard.etsyAssistant.allTags.filter((i) => !activeDeselectedMap[i.tag]) : []), [activeCard, activeDeselectedMap]);
  const algoScore = useMemo(() => computeEtsy2026AlgorithmScore(activeSelectedTags), [activeSelectedTags]);
  const animatedSuccessPct = useAnimatedPercent(algoScore.successPercent);

  const ringRadius = 15.5;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (ringCircumference * algoScore.successPercent) / 100;
  const ringStrokeColor = algoScore.successPercent >= 78 ? '#3CD09E' : algoScore.successPercent >= 55 ? '#E58D45' : '#F26D6D';
  const existingSeoTagSet = useMemo(() => new Set((project.etsySeo?.tags ?? []).map((t) => t.tag.trim().toLowerCase())), [project.etsySeo]);

  const handleToggleTagSelection = (sceneId: string, tag: string) => {
    setDeselectedByScene((prev) => {
      const m = { ...(prev[sceneId] ?? {}) };
      if (m[tag]) delete m[tag]; else m[tag] = true;
      return { ...prev, [sceneId]: m };
    });
  };

  const handleCopyTag = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); } catch { /* ignore */ }
    setCopiedTagKey(key);
    window.setTimeout(() => setCopiedTagKey((p) => (p === key ? null : p)), 1500);
  };

  const handleSyncToSeo = (tags: VisualEtsyTagSuggestion[]) => {
    if (!onAddTagsToEtsySeo || tags.length === 0) return;
    const res = onAddTagsToEtsySeo(tags);
    if (res) {
      setSeoFeedback(res.addedCount > 0 ? `+${res.addedCount} SEO'ya eklendi` : res.atCapacity ? '13/13 limit dolu' : 'SEO listesinde mevcut');
      window.setTimeout(() => setSeoFeedback(null), 2200);
    }
  };

  return (
    <section aria-label="Görsel Tasarımcı 2×2 Storyboard Izgarası" data-testid="visual-designer-storyboard-section" data-has-photo-ref={photoReady ? 'true' : 'false'} data-grid-layout="2x2" className="space-y-2.5">
      <StudioCard variant="inset" impasto={false} testId="storyboard-style-reference-bar" className={`px-3 py-2 transition-colors ${photoReady ? 'border-[var(--color-ready)]/28' : 'border-dashed border-white/[0.14]'}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {photoReady && resolvedProductPhotoUrl ? (
              <img src={resolvedProductPhotoUrl} alt="Ürün keyframe stil referansı" referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setImgFailed(true)} className="w-8 h-8 rounded-lg object-cover border border-white/[0.14] shrink-0" />
            ) : (
              <span className="w-8 h-8 rounded-lg bg-[#29221B] border border-white/[0.08] flex items-center justify-center text-[var(--color-ink-muted)] shrink-0"><Frame className="w-3.5 h-3.5" /></span>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className={`text-[10.5px] font-semibold truncate ${photoReady ? 'text-[var(--color-ready)]' : 'text-[var(--color-ink)]'}`}>
                  {photoReady ? 'Ürün Keyframe Ref' : 'Ürün Fotoğrafı Bekleniyor'}
                </span>
                {photoReady && <Check className="w-3 h-3 text-[var(--color-ready)] shrink-0" />}
              </div>
              <p className="text-[10px] text-[var(--color-ink-muted)] truncate leading-snug">
                {photoReady && grid.styleSummary ? grid.styleSummary.materialCue : 'Fotoğraf yüklendiğinde 2×2 keyframe kareleri otomatik dolar'}
              </p>
            </div>
          </div>
          {onRequestPhotoUpload && (
            <button type="button" disabled={uploadingPhoto} onClick={onRequestPhotoUpload} data-testid="storyboard-upload-photo-btn"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2A231C] hover:bg-[#3A3025] border border-white/[0.12] text-[10px] font-semibold text-[#F3F1EC] transition-colors shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50">
              {uploadingPhoto ? <><Loader2 className="w-3 h-3 animate-spin text-[var(--color-accent)]" /><span>Analiz...</span></> : <><ImagePlus className="w-3 h-3 text-[var(--color-accent)]" /><span>{photoReady ? 'Değiştir' : 'Fotoğraf Yükle'}</span></>}
            </button>
          )}
        </div>
        {photoReady && grid.styleSummary && (
          <div className="mt-2 pt-1.5 border-t border-white/[0.07] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 shrink-0" aria-label="Ürün renk paleti">
              {grid.styleSummary.palette.map((hex) => <span key={hex} title={hex} className="w-2.5 h-2.5 rounded-full border border-white/25" style={{ backgroundColor: hex }} />)}
            </div>
            <p className="text-[9.5px] font-mono text-[var(--color-ink-secondary)] truncate">{grid.styleSummary.lightingCue}</p>
          </div>
        )}
      </StudioCard>

      {grid.cards.length === 0 ? (
        <StudioCard variant="inset" impasto={false} padding="sm" className="border-dashed border-white/[0.14] text-center space-y-2">
          <p className="text-xs font-semibold text-[var(--color-ink)]">2×2 Storyboard sahneleri henüz oluşturulmadı</p>
          <p className="text-[11px] text-[var(--color-ink-muted)]">Sahne akışı kurulduğunda yüklenen ürün fotoğrafından 2×2 keyframe referansları otomatik üretilir.</p>
          {onCreateScenesPrompt && (
            <button type="button" onClick={onCreateScenesPrompt} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#120F0C] text-[11px] font-semibold transition-colors cursor-pointer">
              <Sparkles className="w-3 h-3" /><span>Sahne Akışı Oluştur</span>
            </button>
          )}
        </StudioCard>
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5 text-[10px] font-mono text-[var(--color-ink-muted)] tabular-nums">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[var(--color-ink-secondary)] font-semibold">2×2 Storyboard</span><span aria-hidden="true">·</span>
              <span>{grid.cards.length} Keyframe</span><span aria-hidden="true">·</span><span>{project.aspectRatio}</span>
            </div>
            {grid.totalSheets > 1 && (
              <div className="flex items-center gap-1 shrink-0">
                <button type="button" onClick={() => setSheetIndex((p) => Math.max(0, p - 1))} disabled={safeSheetIndex === 0} aria-label="Önceki 2×2 storyboard sayfası" data-testid="storyboard-sheet-prev" className="w-5 h-5 rounded-md bg-[#241E18] hover:bg-[#332A21] border border-white/[0.1] flex items-center justify-center text-[var(--color-ink-secondary)] disabled:opacity-35 cursor-pointer">
                  <ChevronLeft className="w-3 h-3" />
                </button>
                <span data-testid="storyboard-sheet-indicator" className="px-1 text-[9.5px]">{safeSheetIndex + 1}/{grid.totalSheets}</span>
                <button type="button" onClick={() => setSheetIndex((p) => Math.min(grid.totalSheets - 1, p + 1))} disabled={safeSheetIndex >= grid.totalSheets - 1} aria-label="Sonraki 2×2 storyboard sayfası" data-testid="storyboard-sheet-next" className="w-5 h-5 rounded-md bg-[#241E18] hover:bg-[#332A21] border border-white/[0.1] flex items-center justify-center text-[var(--color-ink-secondary)] disabled:opacity-35 cursor-pointer">
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          <div data-testid="visual-designer-storyboard-grid" className={`impasto-tab-group grid ${isDocked ? 'grid-cols-2 gap-2.5' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 xl:gap-6'}`}>
            {currentSheet.map((card) => {
              const isSelected = card.sceneId === selectedSceneId;
              const preset = getImpastoTabPreset(card.sceneIndex);
              return (
                <button
                  key={card.sceneId} type="button" onClick={() => onSelectScene(card.sceneId)} aria-pressed={isSelected}
                  data-active={isSelected ? 'true' : 'false'} data-keyframe-code={card.keyframeRefCode}
                  data-testid={`storyboard-keyframe-card-${card.sceneIndex + 1}`}
                  className={`group impasto-tab-item text-left rounded-[16px] border flex flex-col overflow-hidden transition-all cursor-pointer ${
                    isSelected ? 'bg-[#2E261E] border-[var(--color-ready)]/60 impasto-tab-emboss-active ring-1 ring-[var(--color-ready)]/25' : 'bg-[#1C1713] hover:bg-[#251F19] border-white/[0.08] hover:border-white/[0.22] impasto-tab-emboss-idle'
                  }`}
                >
                  <ImpastoTabBackdrop deskId={`sb-frame-${card.sceneIndex + 1}`} maskClass={preset.maskClass} cropClass={preset.cropClass} pigmentHex={preset.pigmentHex} isSelected={isSelected} density="compact" />
                  <div data-testid={`storyboard-keyframe-visual-${card.sceneIndex + 1}`} className={`relative z-10 w-full overflow-hidden bg-[#120F0C] border-b border-white/[0.08] ${isDocked ? 'aspect-[4/5]' : 'aspect-[3/4]'}`}>
                    {photoReady && resolvedProductPhotoUrl ? (
                      <>
                        <img src={resolvedProductPhotoUrl} alt={`${card.sceneCode} ${card.title} otomatik keyframe referansı`} referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setImgFailed(true)} className={`w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.08] ${card.cropClass} ${card.toneClass}`} />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#090B0E]/92 via-[#090B0E]/12 to-[#090B0E]/60" />
                      </>
                    ) : (
                      <div className="relative w-full h-full flex flex-col items-center justify-center px-2 text-center bg-[radial-gradient(circle_at_50%_35%,rgba(60,208,158,0.08),transparent_68%)]">
                        {['top-2 left-2 border-t border-l', 'top-2 right-2 border-t border-r', 'bottom-2 left-2 border-b border-l', 'bottom-2 right-2 border-b border-r'].map((cls) => (
                          <span key={cls} aria-hidden="true" className={`absolute w-2 h-2 border-white/25 ${cls}`} />
                        ))}
                        <Frame className="w-3.5 h-3.5 text-[var(--color-ink-muted)]/80 mb-0.5" />
                        <span className="font-mono text-[9.5px] font-semibold tracking-wide text-[var(--color-ink-secondary)]">{card.keyframeRefCode}</span>
                        <span className="text-[8.5px] text-[var(--color-ink-muted)]">{card.focalLabel}</span>
                      </div>
                    )}
                    <div className="absolute top-1.5 inset-x-2 flex items-center justify-between gap-1 font-mono tabular-nums">
                      <span className={`text-[9.5px] font-bold tracking-tight ${isSelected ? 'text-[var(--color-ready)]' : 'text-[#F3F1EC]'}`}>{card.sceneCode}</span>
                      <span className="text-[8.5px] text-[#E6E2DA]/85">{card.timecode}</span>
                    </div>
                    <div className="absolute bottom-1.5 inset-x-2 flex items-center justify-between gap-1.5">
                      <span className="font-mono text-[8.5px] font-semibold text-[#F3F1EC]/95 truncate">{card.keyframeRefCode} · {card.focalLabel}</span>
                      {photoReady && card.paletteSwatches.length > 0 && (
                        <span className="inline-flex items-center -space-x-0.5 shrink-0">
                          {card.paletteSwatches.slice(0, 3).map((hex) => <span key={hex} className="w-2 h-2 rounded-full border border-[#090B0E]" style={{ backgroundColor: hex }} />)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className={`relative z-10 flex-1 ${isDocked ? 'px-2.5 py-2 space-y-1.5' : 'p-3.5 sm:p-4 space-y-2.5'} flex flex-col justify-between`}>
                    <div className="space-y-1">
                      <p className="font-display text-[12px] font-semibold text-[#F3F1EC] truncate leading-tight">{card.title}</p>
                      <p data-testid={`storyboard-shot-desc-${card.sceneIndex + 1}`} className="text-[10.5px] text-[var(--color-ink-secondary)] leading-snug line-clamp-2">{card.shotDescription}</p>
                    </div>
                    <div data-testid={`storyboard-card-tag-preview-${card.sceneIndex + 1}`} title={`Etsy Etiketleri: ${card.etsyAssistant.allTags.map((t) => t.tag).join(', ')}`} className="pt-2 border-t border-white/[0.07] space-y-0.5">
                      <div className="flex items-center justify-between gap-1 text-[8.5px] font-mono text-[var(--color-ink-muted)] tabular-nums">
                        <span className="text-[var(--color-accent)] font-semibold truncate">{card.etsyAssistant.difficultyLabel.split('·')[0].trim()}</span>
                        <span className="shrink-0">{card.etsyAssistant.allTags.length} Etsy</span>
                      </div>
                      <p data-testid={`storyboard-style-cue-${card.sceneIndex + 1}`} className="text-[9px] font-mono text-[var(--color-ready)]/90 truncate">{card.etsyAssistant.previewTags.slice(0, 2).join(' · ')}</p>
                    </div>
                  </div>
                </button>
              );
            })}
            {Array.from({ length: fillerSlotCount }).map((_, idx) => {
              const slotNum = safeSheetIndex * STORYBOARD_2X2_PAGE_SIZE + currentSheet.length + idx + 1;
              return (
                <button key={`filler-slot-${slotNum}`} type="button" onClick={onCreateScenesPrompt} disabled={!onCreateScenesPrompt} data-testid={`storyboard-empty-slot-${slotNum}`}
                  className={`rounded-[16px] border border-dashed border-white/[0.12] bg-[#191511]/75 hover:bg-[#211B16] hover:border-white/[0.22] flex flex-col items-center justify-center gap-1.5 p-4 ${isDocked ? 'min-h-[168px]' : 'min-h-[260px]'} text-center transition-colors cursor-pointer disabled:cursor-default`}>
                  <Plus className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
                  <span className="font-mono text-[9.5px] font-semibold text-[var(--color-ink-secondary)]">KF-{String(slotNum).padStart(2, '0')}</span>
                  <span className="text-[9.5px] text-[var(--color-ink-muted)]">Yeni Sahne Karesi</span>
                </button>
              );
            })}
          </div>

          {activeCard && (
            <StudioCard variant="inset" testId="storyboard-active-keyframe-detail" className="px-3 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 font-mono text-[10px] tabular-nums">
                  <span className="font-bold text-[var(--color-ready)] whitespace-nowrap shrink-0">{activeCard.sceneCode}</span><span aria-hidden="true" className="text-white/25 shrink-0">·</span>
                  <span className="text-[#F3F1EC] font-semibold whitespace-nowrap shrink-0">{activeCard.keyframeRefCode}</span><span aria-hidden="true" className="text-white/25 shrink-0">·</span>
                  <span className="text-[var(--color-ink-muted)] truncate">{activeCard.focalLabel}</span>
                </div>
                {onApplyKeyframeDirective && (
                  <button type="button" onClick={() => onApplyKeyframeDirective(activeCard.suggestedDirective)} data-testid="storyboard-apply-directive-btn" className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--color-accent)] hover:text-[#F3F1EC] transition-colors whitespace-nowrap shrink-0 cursor-pointer">
                    <span>Direktife Aktar</span><ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#F3F1EC]/92 leading-relaxed"><span className="font-semibold">{activeCard.title}:</span> {activeCard.fullShotDescription}</p>
              {photoReady && activeCard.styleCue && <p className="text-[10px] font-mono text-[var(--color-ready)]/90 leading-snug">{activeCard.styleRoleTag}: {activeCard.styleCue}</p>}
            </StudioCard>
          )}

          {activeCard && (
            <StudioCard variant="inset" impasto="thin" role="region" aria-label={`Görsel Etiket Asistanı — ${activeCard.sceneCode}`} testId="visual-tag-assistant-box" data-scene-code={activeCard.sceneCode} className="px-3 py-2.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.07]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Tag className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                  <h4 className="font-display text-[11.5px] font-semibold text-[#F3F1EC] whitespace-nowrap">Görsel Etiket Asistanı</h4>
                  <span aria-hidden="true" className="text-white/25 text-[10px]">·</span>
                  <span className="font-mono text-[10px] text-[var(--color-ready)] font-semibold whitespace-nowrap tabular-nums">{activeCard.sceneCode}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button type="button" disabled={activeSelectedTags.length === 0} onClick={() => void handleCopyTag(`all-${activeCard.sceneId}`, activeSelectedTags.map((t) => t.tag).join(', '))} data-testid="visual-tag-assistant-copy-all" className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer">
                    {copiedTagKey === `all-${activeCard.sceneId}` ? <><Check className="w-3 h-3 text-[var(--color-ready)]" /><span className="text-[var(--color-ready)]">Kopyalandı</span></> : <><Copy className="w-3 h-3" /><span>Tümünü Kopyala</span></>}
                  </button>
                  {onAddTagsToEtsySeo && (
                    <button type="button" disabled={activeSelectedTags.length === 0} onClick={() => handleSyncToSeo(activeSelectedTags)} data-testid="visual-tag-assistant-add-seo" className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#29221B] hover:bg-[#352C22] border border-white/[0.10] text-[10px] font-semibold text-[var(--color-accent)] hover:text-[#F3F1EC] disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer">
                      <Plus className="w-2.5 h-2.5" /><span>{seoFeedback ?? "SEO'ya Ekle"}</span>
                    </button>
                  )}
                </div>
              </div>

              <div data-testid="etsy-2026-algo-score" data-success-percent={algoScore.successPercent} data-selected-count={algoScore.selectedTagCount} className="rounded-xl bg-[#120F0C] border border-white/[0.07] px-2.5 py-2 flex items-center gap-3">
                <div className="relative w-10 h-10 shrink-0 flex items-center justify-center" role="progressbar" aria-label="Etsy 2026 algoritma başarı yüzdesi" aria-valuemin={0} aria-valuemax={100} aria-valuenow={algoScore.successPercent}>
                  <svg viewBox="0 0 38 38" className="w-10 h-10 -rotate-90" aria-hidden="true">
                    <circle cx="19" cy="19" r={ringRadius} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="3" />
                    <circle cx="19" cy="19" r={ringRadius} fill="none" stroke={ringStrokeColor} strokeWidth="3" strokeLinecap="round" strokeDasharray={ringCircumference} strokeDashoffset={ringOffset} className="transition-[stroke-dashoffset,stroke] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none" />
                  </svg>
                  <span data-testid="etsy-2026-success-pct" className="absolute font-mono text-[10.5px] font-bold text-[#F3F1EC] tabular-nums">%{animatedSuccessPct}</span>
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono tabular-nums">
                    <span className="text-[#F3F1EC] font-semibold truncate">Etsy 2026 Skoru</span>
                    <span className="text-[var(--color-ink-muted)] shrink-0">{algoScore.selectedTagCount}/{activeCard.etsyAssistant.allTags.length} seçili</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { label: 'Arama Hacmi', val: algoScore.searchVolumeScore, sub: algoScore.searchVolumeLabel, testId: 'etsy-2026-volume-score', barCls: 'bg-[var(--color-ready)]', txtCls: 'text-[var(--color-ready)]' },
                      { label: 'Rekabet', val: algoScore.competitionScore, sub: algoScore.competitionLabel, testId: 'etsy-2026-competition-score', barCls: 'bg-[var(--color-accent)]', txtCls: 'text-[var(--color-accent)]' },
                    ].map((m) => (
                      <div key={m.label} className="space-y-0.5 min-w-0">
                        <div className="flex items-center justify-between gap-1 text-[8.5px] font-mono tabular-nums">
                          <span className="text-[var(--color-ink-muted)] truncate">{m.label}</span>
                          <span data-testid={m.testId} className={`${m.txtCls} font-semibold shrink-0`}>{m.val}</span>
                        </div>
                        <div className="h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
                          <div className={`h-full rounded-full ${m.barCls} transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none`} style={{ width: `${m.val}%` }} />
                        </div>
                        <p className="text-[8.5px] text-[var(--color-ink-muted)] truncate">{m.sub}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {activeCard.etsyAssistant.dimensions.map((dim) => (
                  <div key={dim.key} data-testid={`visual-tag-dim-${dim.key}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono font-semibold text-[var(--color-ink-secondary)] whitespace-nowrap shrink-0">{dim.label}</span>
                        <span aria-hidden="true" className="text-white/25 shrink-0">·</span>
                        <span className="text-[var(--color-ink-muted)] truncate">{dim.traitSummary}</span>
                      </div>
                      {dim.key === 'renk' && dim.swatches && dim.swatches.length > 0 && (
                        <span className="inline-flex items-center gap-1 shrink-0" aria-label="Sahne renk örnekleri">
                          {dim.swatches.slice(0, 4).map((hex) => <span key={hex} title={hex} className="w-2 h-2 rounded-full border border-white/25" style={{ backgroundColor: hex }} />)}
                        </span>
                      )}
                    </div>
                    <div className={`grid ${isDocked ? 'grid-cols-1 gap-1' : 'grid-cols-2 gap-1.5'}`}>
                      {dim.tags.map((item) => {
                        const tagKey = `${activeCard.sceneId}-${item.tag}`;
                        const isCopied = copiedTagKey === tagKey;
                        const isInSeo = existingSeoTagSet.has(item.tag.toLowerCase());
                        const isChecked = !activeDeselectedMap[item.tag];
                        return (
                          <div key={item.tag} className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg border transition-colors ${
                            isCopied ? 'bg-[var(--color-ready)]/12 border-[var(--color-ready)]/45 text-[var(--color-ready)]'
                              : !isChecked ? 'bg-[#15110D]/60 border-white/[0.05] text-[var(--color-ink-muted)] opacity-65'
                                : isInSeo ? 'bg-[#1D241C] border-[var(--color-ready)]/25 text-[#F3F1EC]'
                                  : 'bg-[#241E18] border-white/[0.08] hover:border-[var(--color-accent)]/40 text-[#F3F1EC]'
                          }`}>
                            <button type="button" aria-pressed={isChecked} onClick={() => handleToggleTagSelection(activeCard.sceneId, item.tag)} data-testid={`visual-tag-toggle-${dim.key}`}
                              title={isChecked ? `${item.tag} seçili — skordan çıkarmak için tıklayın` : `${item.tag} seçili değil — skora dahil etmek için tıklayın`}
                              className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer">
                              <span aria-hidden="true" className={`w-3.5 h-3.5 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${isChecked ? 'bg-[var(--color-ready)]/18 border-[var(--color-ready)]/60 text-[var(--color-ready)]' : 'bg-transparent border-white/20 text-transparent'}`}>
                                <Check className="w-2.5 h-2.5" />
                              </span>
                              <span className="font-mono text-[10.5px] font-medium whitespace-nowrap truncate">{item.tag}</span>
                            </button>
                            <button type="button" onClick={() => void handleCopyTag(tagKey, item.tag)} aria-label={`${item.tag} etiketini kopyala`} data-testid={`visual-tag-btn-${dim.key}`} title={`${item.searchIntent} (${item.charCount}/20 karakter) — kopyala`}
                              className="font-mono text-[8.5px] text-[var(--color-ink-muted)] hover:text-[#F3F1EC] tabular-nums shrink-0 flex items-center gap-1 pl-1.5 border-l border-white/[0.08] cursor-pointer">
                              {isCopied ? <Check className="w-2.5 h-2.5 text-[var(--color-ready)]" /> : <><span>{item.charCount}/20</span><Copy className="w-2.5 h-2.5 opacity-75" /></>}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </StudioCard>
          )}
        </div>
      )}
    </section>
  );
};
