import React, { useMemo, useState } from 'react';
import { Check, Copy, Loader2, MessageSquarePlus, Quote, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  PUZZLE_HOOK_TYPES, generatePuzzleHooks,
  type GeneratedHookItem, type HookLanguage, type PuzzleHookTypeId,
} from '../utils/hookGenerator';
import { resolveStudioModuleCardProps } from '../utils/studioSurfaceStyles';
import { useStudioSystem } from '../hooks/useStudioSystemState';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';

interface HookGeneratorCardProps {
  onAskDirector?: (prefill: string) => void;
  onApplyAndProduce?: (headline: string) => void;
}

export const HookGeneratorCard: React.FC<HookGeneratorCardProps> = ({ onAskDirector }) => {
  const { activeProject: project, actions } = useStudioSystem();
  const [selectedType, setSelectedType] = useState<PuzzleHookTypeId>('gradient');
  const [language, setLanguage] = useState<HookLanguage>('en');
  const [variationIndex, setVariationIndex] = useState(0);
  const [customFocus, setCustomFocus] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [aiHooks, setAiHooks] = useState<GeneratedHookItem[] | null>(null);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const result = useMemo(
    () => generatePuzzleHooks({
      puzzleType: selectedType, productTitle: project?.title, customFocus,
      language, variationIndex, voiceProfile: project?.voiceProfile,
    }),
    [selectedType, project?.title, project?.voiceProfile, customFocus, language, variationIndex]
  );

  const isAiMode = Boolean(aiHooks && aiHooks.length === 3);
  const activeHooks = isAiMode ? aiHooks! : result.hooks;
  const activeProjectHook = project?.hook?.trim() ?? '';

  const resetAi = () => { setAiHooks(null); setAiError(null); };

  const handleGenerateAiHooks = async () => {
    if (!project || generatingAi) return;
    setGeneratingAi(true);
    setAiError(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/hooks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzleType: selectedType, customFocus: customFocus.trim(), language }),
      });
      const data = (await res.json().catch(() => ({}))) as { hooks?: GeneratedHookItem[]; error?: string };
      if (!res.ok || !Array.isArray(data.hooks) || data.hooks.length < 3) {
        setAiError(data.error || 'AI kanca üretimi şu an tamamlanamadı. Lütfen tekrar deneyin.');
        return;
      }
      setAiHooks(data.hooks.slice(0, 3));
    } catch {
      setAiError('Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.');
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try { await navigator.clipboard.writeText(text); } catch { /* fallback confirmation */ }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1600);
  };

  const handleSendToDirector = (headline: string, channel: string) => {
    const prompt = `${channel} için şu viral kanca başlığını açılış sahnesine ve çekim planına uyarla: "${headline}"`;
    if (onAskDirector) onAskDirector(prompt);
    else actions.studio.openDirectorWithDraft(prompt);
  };

  return (
    <StudioCard
      as="section" {...resolveStudioModuleCardProps()} testId="hook-generator-card" aria-label="Viral Kanca Üretici"
      data-puzzle-type={selectedType} data-hook-language={language} data-variation-index={result.variationIndex}
      className="flex flex-col gap-4"
    >
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Quote className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
          <h2 className="font-display text-[15.5px] sm:text-[16.5px] font-semibold text-[#F3F1EC] tracking-tight">Viral Kanca Üretici</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div role="group" aria-label="Kanca dili" className="inline-flex items-center p-[3px] rounded-[10px] bg-[#130F0C] border border-[#F2E8D5]/[0.09]">
            {(['en', 'tr'] as const).map((lang) => (
              <button
                key={lang} type="button" data-testid={`hook-lang-${lang}`} aria-pressed={language === lang}
                onClick={() => { setLanguage(lang); resetAi(); }}
                className={`btn-tactile btn-tactile-tab px-2 py-1 rounded-[7px] text-[11px] font-mono font-semibold uppercase cursor-pointer whitespace-nowrap ${language === lang ? 'btn-tactile-selected bg-[#332A21] text-[#F3F1EC]' : 'text-[var(--color-ink-muted)] hover:text-[#F3F1EC]'}`}
              >
                {lang}
              </button>
            ))}
          </div>

          <button
            type="button" data-testid="hook-shuffle-btn" disabled={generatingAi}
            onClick={() => { resetAi(); setVariationIndex((p) => (p + 1) % result.variationCount); }}
            className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] bg-[#211B16] hover:bg-[#332A21] border border-[#F2E8D5]/[0.12] text-xs font-semibold text-[#F3F1EC] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[var(--color-accent)]" />
            <span>Yeni 3 Fikir</span>
            <span className="font-mono text-[10.5px] text-[var(--color-ink-muted)] tabular-nums">{isAiMode ? 'AI' : `${result.variationIndex + 1}/${result.variationCount}`}</span>
          </button>

          <button
            type="button" data-testid="hook-ai-generate-btn" onClick={() => void handleGenerateAiHooks()} disabled={!project || generatingAi}
            className="btn-tactile btn-tactile-primary inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#0E0B09] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {generatingAi ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /><span>Üretiliyor…</span></> : <><Sparkles className="w-3.5 h-3.5" /><span>AI ile Özel Üret</span></>}
          </button>
        </div>
      </div>

      <div className="relative z-10 flex flex-col gap-2.5">
        <StudioTabBar role="group" ariaLabel="Puzzle türü seçimi" testId="hook-puzzle-type-bar" className="gap-1.5">
          {PUZZLE_HOOK_TYPES.map((typeItem, idx) => (
            <StudioTabButton
              key={typeItem.id} idKey={`hook-type-${typeItem.id}`} index={idx} selected={selectedType === typeItem.id}
              role="button" size="sm" shape="rounded" aria-pressed={selectedType === typeItem.id}
              testId={`hook-type-${typeItem.id}`} onClick={() => { setSelectedType(typeItem.id); setVariationIndex(0); resetAi(); }}
            >
              {language === 'tr' ? typeItem.trLabel : typeItem.label}
            </StudioTabButton>
          ))}
        </StudioTabBar>

        <div className="relative flex items-center">
          <label htmlFor="hook-product-focus" className="sr-only">Ürün adı veya özel odak</label>
          <input
            id="hook-product-focus" type="text" value={customFocus} onChange={(e) => setCustomFocus(e.target.value)}
            data-testid="hook-product-input"
            placeholder={language === 'tr' ? `Ürün odağı (isteğe bağlı)...` : `Product focus (optional)...`}
            className="w-full h-9 rounded-[10px] bg-[#130F0C] border border-[#F2E8D5]/[0.10] focus:border-[var(--color-accent)] pl-3.5 pr-9 text-[12.5px] text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none transition-colors"
          />
          {customFocus.trim().length > 0 && (
            <button type="button" onClick={() => setCustomFocus('')} aria-label="Ürün odağını temizle" data-testid="hook-product-clear-btn" className="absolute right-2.5 p-1 rounded-md text-[var(--color-ink-muted)] hover:text-[#F3F1EC] hover:bg-white/[0.06] transition-colors cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {aiError && (
        <div data-testid="hook-ai-error" className="relative z-10 rounded-xl px-3.5 py-2 bg-[#F26D6D]/12 border border-[#F26D6D]/30 text-xs text-[#FCA5A5] flex items-center justify-between gap-2">
          <span>{aiError}</span>
          <button type="button" onClick={() => setAiError(null)} className="text-[11px] font-semibold text-[#FCA5A5]/80 hover:text-white cursor-pointer shrink-0">Kapat</button>
        </div>
      )}

      <div data-testid="hook-output-grid" data-hook-source={isAiMode ? 'ai' : 'template'} className="relative z-10 grid grid-cols-1 md:grid-cols-3 gap-3">
        {activeHooks.map((item, idx) => {
          const isCopied = copiedId === item.id;
          const isApplied = activeProjectHook.length > 0 && activeProjectHook === item.headline;
          return (
            <StudioCard key={item.id} as="article" variant="inset" padding="sm" testId={`hook-output-card-${idx}`} className="flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-ink-muted)] min-w-0">
                  <span className="font-mono font-semibold text-[var(--color-accent)] tabular-nums shrink-0">0{item.index}</span>
                  <span aria-hidden="true" className="text-white/20 shrink-0">·</span>
                  <span className="font-medium text-[var(--color-ink-secondary)] whitespace-nowrap shrink-0">{item.channel}</span>
                  <span aria-hidden="true" className="text-white/20 shrink-0">·</span>
                  <span className="truncate">{item.angle}</span>
                </div>
                <p data-testid={`hook-headline-${idx}`} className="text-[13.5px] font-semibold text-[#F3F1EC] leading-snug text-balance">“{item.headline}”</p>
                <p className="text-[11.5px] text-[var(--color-ink-muted)] leading-relaxed">{item.visualCue}</p>
              </div>
              <div className="pt-2.5 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button" data-testid={`hook-copy-btn-${idx}`} aria-label={`Kancayı kopyala: ${item.headline}`}
                    onClick={() => void handleCopy(item.id, item.headline)}
                    className="btn-tactile btn-tactile-ghost inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] cursor-pointer whitespace-nowrap"
                  >
                    {isCopied ? <><Check className="w-3.5 h-3.5 text-[var(--color-ready)]" /><span className="text-[var(--color-ready)]">Kopyalandı</span></> : <><Copy className="w-3.5 h-3.5" /><span>Kopyala</span></>}
                  </button>
                  <button
                    type="button" data-testid={`hook-director-btn-${idx}`} onClick={() => handleSendToDirector(item.headline, item.channel)}
                    title="Yaratıcı Yönetmene gönder" aria-label={`Yönetmene aktar: ${item.headline}`}
                    className="btn-tactile btn-tactile-ghost inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--color-ink-secondary)] hover:text-[var(--color-accent)] cursor-pointer whitespace-nowrap"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    <span>Yönetmen</span>
                  </button>
                </div>
                <button
                  type="button" data-testid={`hook-apply-btn-${idx}`} data-applied={isApplied ? 'true' : 'false'}
                  onClick={() => project && actions.studio.patchActiveProject({ hook: item.headline })} disabled={!project}
                  className={`btn-tactile btn-tactile-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-40 ${
                    isApplied ? 'bg-[#18221A] border border-[#3CD09E]/45 text-[var(--color-ready)]' : 'bg-[#2A231C] hover:bg-[#F3F1EC] text-[#F3F1EC] hover:text-[#0E0B09] border border-[#F2E8D5]/[0.14]'
                  }`}
                >
                  {isApplied ? <><Check className="w-3 h-3" /><span>Aktif Kanca</span></> : <span>Projeye Uygula</span>}
                </button>
              </div>
            </StudioCard>
          );
        })}
      </div>

      {activeProjectHook && (
        <div data-testid="hook-active-project-readout" className="relative z-10 pt-2.5 border-t border-white/[0.07] flex items-center gap-2 text-[11.5px] min-w-0">
          <span className="text-[var(--color-ink-muted)] whitespace-nowrap shrink-0">Aktif proje kancası:</span>
          <span className="text-[#F3F1EC] font-medium truncate">“{activeProjectHook}”</span>
        </div>
      )}
    </StudioCard>
  );
};
