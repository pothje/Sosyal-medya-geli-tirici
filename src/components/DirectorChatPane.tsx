import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, CheckCircle2, Loader2, PanelLeftClose, X } from 'lucide-react';
import { DIRECTOR_QUICK_COMMANDS, StudioProject } from '../utils/studioEngine';
import {
  getVoiceTonePresetMeta,
  resolveProjectVoiceProfile,
} from '../utils/studioVoiceProfile';
import { ImpastoOrganicOverlay } from './ImpastoSurface';
import { StudioCard } from './StudioCard';

interface DirectorChatPaneProps {
  project: StudioProject | null;
  sendingChat: boolean;
  chatError: string | null;
  draftOverride: string | null;
  variant: 'sidebar' | 'drawer';
  embeddedInInspector?: boolean;
  onClose?: () => void;
  onCollapse?: () => void;
  onConsumeDraftOverride: () => void;
  onSendMessage: (message: string) => Promise<void>;
}

const COMPACT_COMMANDS = DIRECTOR_QUICK_COMMANDS.slice(0, 3);

function summarizeMessageText(raw: string, maxLen = 112): {
  summary: string;
  isTruncated: boolean;
} {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) {
    return { summary: clean, isTruncated: false };
  }
  const firstSentenceMatch = clean.match(/^(.{28,}?[.!?])(?:\s|$)/);
  if (firstSentenceMatch && firstSentenceMatch[1].length <= maxLen + 14) {
    return { summary: firstSentenceMatch[1].trim(), isTruncated: true };
  }
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  return {
    summary: `${(lastSpace > 36 ? sliced.slice(0, lastSpace) : sliced).trim()}…`,
    isTruncated: true,
  };
}

export const DirectorChatPane: React.FC<DirectorChatPaneProps> = ({
  project,
  sendingChat,
  chatError,
  draftOverride,
  variant,
  embeddedInInspector = false,
  onClose,
  onCollapse,
  onConsumeDraftOverride,
  onSendMessage,
}) => {
  const [input, setInput] = useState('');
  const [lastSentMessage, setLastSentMessage] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (draftOverride) {
      setInput(draftOverride);
      onConsumeDraftOverride();
      window.setTimeout(() => textareaRef.current?.focus(), 60);
    }
  }, [draftOverride, onConsumeDraftOverride]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [project?.messages.length, sendingChat]);

  const sendDirectorPrompt = async (messageText: string) => {
    const trimmed = messageText.trim();
    if (!trimmed || sendingChat || !project) return;
    setLastSentMessage(trimmed);
    await onSendMessage(trimmed);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sendingChat || !project) return;
    setInput('');
    await sendDirectorPrompt(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const activeVoiceProfile = resolveProjectVoiceProfile(project);
  const activeVoicePreset = getVoiceTonePresetMeta(activeVoiceProfile.preset);

  const contextPieces: string[] = [];
  if (project?.productPhoto) contextPieces.push('Fotoğraf bağlı');
  if (project) contextPieces.push(`${project.scenes.length} sahne`);
  if ((project?.trendTips ?? []).length > 0) {
    contextPieces.push(`${project!.trendTips!.length} trend`);
  }

  return (
    <div className="flex flex-col h-full min-h-0 bg-[var(--color-panel)]">
      {/* Header: Compact context bar when embedded under unified inspector header, full header in drawer/standalone */}
      {embeddedInInspector && variant === 'sidebar' ? (
        <div className="px-4 py-2 border-b border-white/[0.07] bg-[#1C1713]/85 flex items-center justify-between gap-2 shrink-0">
          <p className="text-[11.5px] font-mono text-[var(--color-ink-secondary)] truncate tabular-nums">
            {project ? contextPieces.join(' · ') : 'Proje bekleniyor'}
          </p>
          <span
            data-testid="director-active-voice-label"
            title={
              activeVoiceProfile.customNote
                ? `${activeVoicePreset.label} — ${activeVoiceProfile.customNote}`
                : activeVoicePreset.label
            }
            className="text-[11px] font-medium text-[var(--color-accent)] shrink-0"
          >
            Ton: {activeVoicePreset.shortLabel}
          </span>
        </div>
      ) : (
        <div className="relative overflow-hidden px-4.5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3 shrink-0 bg-[var(--color-panel)]">
          <ImpastoOrganicOverlay
            placement="header-seam"
            className="opacity-[0.28]"
            testId="director-header-impasto"
          />
          <ImpastoOrganicOverlay
            placement="drawer-seam-h"
            className="bottom-0 z-10 opacity-[0.52]"
            testId="director-header-impasto-seam"
          />

          <div className="relative z-10 min-w-0">
            <h2 className="font-display text-[17px] font-semibold text-[var(--color-ink)] truncate">
              Yaratıcı Yönetmen
            </h2>
            <p className="text-xs font-mono text-[var(--color-ink-secondary)] truncate mt-0.5 tabular-nums">
              {project
                ? [...contextPieces, `Ton: ${activeVoicePreset.shortLabel}`].join(' · ')
                : 'Proje bekleniyor'}
            </p>
          </div>

          {variant === 'sidebar' && onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              aria-label="Yönetmen panelini gizle"
              title="Paneli gizle"
              className="btn-tactile btn-tactile-ghost relative z-10 p-2 rounded-full text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] hover:bg-white/[0.08] cursor-pointer shrink-0"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}

          {variant === 'drawer' && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Yönetmen botunu kapat"
              className="btn-tactile btn-tactile-ghost relative z-10 p-2 rounded-full text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] hover:bg-white/[0.08] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Messages Feed — Deep Nocturne Graphite Surface + Architectural Dark Cards */}
      <div
        data-testid={`director-messages-${variant}`}
        className="flex-1 overflow-y-auto px-4 py-4 space-y-3 min-h-0 studio-panel-texture"
      >
        {!project || project.messages.length === 0 ? (
          <StudioCard
            variant="surface"
            padding="sm"
            className="text-[14.5px] text-[var(--color-ink-secondary)] leading-relaxed"
          >
            Fotoğrafınız, kanca veya sahneler hakkında yazın; proje sağ tarafta canlı güncellenir.
          </StudioCard>
        ) : (
          project.messages.map((msg) => {
            const isUser = msg.role === 'user';
            const isExpanded = Boolean(expandedIds[msg.id]);
            const { summary, isTruncated } = isUser
              ? { summary: msg.text, isTruncated: false }
              : summarizeMessageText(msg.text);

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[94%] px-4 py-3.5 text-[14.5px] leading-relaxed ${
                    isUser
                      ? 'rounded-[20px] rounded-tr-[6px] bg-[#3A3025] border border-white/[0.12] text-[#F3F1EC] shadow-[0_6px_18px_-10px_rgba(0,0,0,0.65)]'
                      : 'rounded-[20px] rounded-tl-[6px] bg-[#241E18] border border-white/[0.08] text-[var(--color-ink)] shadow-[0_6px_18px_-10px_rgba(0,0,0,0.55)]'
                  }`}
                >
                  <p className="whitespace-pre-wrap">
                    {isExpanded ? msg.text : summary}
                  </p>

                  {isTruncated && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({
                          ...prev,
                          [msg.id]: !prev[msg.id],
                        }))
                      }
                      className="mt-1.5 text-xs font-semibold text-[var(--color-accent)] hover:text-[var(--color-accent-strong)] transition-colors cursor-pointer"
                    >
                      {isExpanded ? 'Özete dön' : 'Devamını gör'}
                    </button>
                  )}

                  {!isUser && msg.appliedChanges.length > 0 && (
                    <div className="mt-2.5 pt-2.5 border-t border-white/[0.08] flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      {msg.appliedChanges.map((change, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 text-xs font-mono text-[var(--color-ready)]"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{change}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {sendingChat && (
          <div className="flex items-start">
            <div className="rounded-[20px] rounded-tl-[6px] bg-[#241E18] border border-white/[0.08] px-4 py-3 flex items-center gap-2 text-sm text-[var(--color-ink-secondary)] shadow-xs">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--color-accent)]" />
              <span>Proje güncelleniyor...</span>
            </div>
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Native-App Floating Studio Composer with 2px Soft-Edge Impasto Top Seam */}
      <div
        data-testid={`director-composer-${variant}`}
        className="relative p-3.5 border-t border-white/[0.07] space-y-2.5 bg-[var(--color-panel)] shrink-0"
      >
        <ImpastoOrganicOverlay
          placement="drawer-seam-h"
          className="top-0 z-10 opacity-[0.48]"
          testId="director-composer-impasto-seam"
        />
        {chatError && (
          <StudioCard
            variant="alert"
            role="alert"
            testId="director-chat-error"
            className="flex items-center justify-between gap-2 text-xs text-[#FCA5A5] px-3 py-2"
          >
            <span className="min-w-0 leading-snug">{chatError}</span>
            {lastSentMessage && (
              <button
                type="button"
                disabled={sendingChat}
                onClick={() => void sendDirectorPrompt(lastSentMessage)}
                className="px-2.5 py-1 rounded-full bg-[#F26D6D]/20 hover:bg-[#F26D6D]/30 text-[#F3F1EC] text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55"
              >
                Tekrar Dene
              </button>
            )}
          </StudioCard>
        )}

        <div className="flex flex-wrap gap-1.5">
          {COMPACT_COMMANDS.map((cmd) => (
            <button
              key={cmd.id}
              type="button"
              disabled={!project || sendingChat}
              onClick={() => void sendDirectorPrompt(cmd.prompt)}
              className="btn-tactile btn-tactile-secondary px-3 py-1.5 rounded-full border border-white/[0.09] bg-[#241E18] hover:bg-[#332A21] hover:border-white/[0.18] text-xs font-semibold text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {cmd.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-[22px] border border-white/[0.10] bg-[#1E1914] focus-within:border-[var(--color-accent)] focus-within:ring-2 focus-within:ring-[#E58D45]/15 shadow-[0_8px_22px_-12px_rgba(0,0,0,0.68)] p-2 pl-3.5 flex items-end gap-2 transition-all"
        >
          <label htmlFor={`director-input-${variant}`} className="sr-only">
            Yaratıcı yönetmene mesaj yazın
          </label>
          <textarea
            ref={textareaRef}
            id={`director-input-${variant}`}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={!project || sendingChat}
            placeholder="Yönetmene yeni bir fikir veya dokunuş yaz..."
            className="flex-1 resize-none bg-transparent py-1.5 text-[14.5px] leading-snug text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!project || sendingChat || input.trim().length < 2}
            aria-label="Yönetmene gönder"
            className="btn-tactile btn-tactile-primary h-10 w-10 rounded-full bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] flex items-center justify-center disabled:opacity-35 cursor-pointer shrink-0"
          >
            {sendingChat ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ArrowUp className="w-4.5 h-4.5 stroke-[2.4]" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
