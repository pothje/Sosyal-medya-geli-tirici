import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, MessageCircle, ShieldCheck } from 'lucide-react';
import {
  ProjectVoiceProfile,
  VOICE_TONE_PRESETS,
  VoiceTonePresetId,
  getVoiceTonePresetMeta,
  sanitizeProjectVoiceProfile,
} from '../utils/studioVoiceProfile';
import { StudioCard } from './StudioCard';

interface VoiceProfileSelectorProps {
  value?: ProjectVoiceProfile | null;
  onChange: (nextProfile: ProjectVoiceProfile) => void;
}

interface PopoverCoords {
  top: number;
  left: number;
}

const POPOVER_WIDTH = 348;
const POPOVER_ESTIMATED_HEIGHT = 436;

export const VoiceProfileSelector: React.FC<VoiceProfileSelectorProps> = ({
  value,
  onChange,
}) => {
  const profile = sanitizeProjectVoiceProfile(value);
  const activePreset = getVoiceTonePresetMeta(profile.preset);

  const [open, setOpen] = useState(false);
  const [draftNote, setDraftNote] = useState(profile.customNote);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraftNote(profile.customNote);
  }, [profile.customNote, open]);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const padding = 12;

    const preferredLeft = rect.right - POPOVER_WIDTH;
    const clampedLeft = Math.max(
      padding,
      Math.min(preferredLeft, window.innerWidth - POPOVER_WIDTH - padding)
    );

    const spaceBelow = window.innerHeight - rect.bottom - padding;
    const openUpward =
      spaceBelow < POPOVER_ESTIMATED_HEIGHT && rect.top > POPOVER_ESTIMATED_HEIGHT;
    const top = openUpward
      ? Math.max(padding, rect.top - POPOVER_ESTIMATED_HEIGHT - 8)
      : rect.bottom + 8;

    setCoords({ top, left: clampedLeft });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    const onReposition = () => updatePosition();

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);

    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open, updatePosition]);

  const handleSelectPreset = (presetId: VoiceTonePresetId) => {
    onChange({
      ...profile,
      preset: presetId,
      customNote: draftNote.replace(/\s+/g, ' ').trim().slice(0, 260),
    });
  };

  const handleToggleAvoidCliches = () => {
    onChange({
      ...profile,
      avoidCliches: !profile.avoidCliches,
      customNote: draftNote.replace(/\s+/g, ' ').trim().slice(0, 260),
    });
  };

  const handleSaveNoteAndClose = () => {
    const cleanNote = draftNote.replace(/\s+/g, ' ').trim().slice(0, 260);
    if (cleanNote !== profile.customNote) {
      onChange({
        ...profile,
        customNote: cleanNote,
      });
    }
    setOpen(false);
  };

  return (
    <div className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="voice-profile-trigger"
        title={`Yapay zeka konuşma tonu: ${activePreset.label}`}
        className="inline-flex items-center gap-1.5 text-[12px] text-[var(--color-ink-secondary)] hover:text-[#F4F4F5] transition-colors cursor-pointer whitespace-nowrap"
      >
        <MessageCircle className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
        <span className="font-medium">Ton · {activePreset.shortLabel}</span>
        <ChevronDown
          className={`w-3 h-3 opacity-60 transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${POPOVER_WIDTH}px`,
            }}
            className="z-[72]"
          >
            <StudioCard
              variant="elevated"
              impasto={false}
              role="dialog"
              aria-label="Konuşma tonu ayarları"
              testId="voice-profile-popover"
              className="backdrop-blur-md p-3.5 space-y-3"
            >
              <div className="flex items-start justify-between gap-2 pb-2 border-b border-white/[0.07]">
                <div className="space-y-0.5">
                  <p className="font-display text-[13.5px] font-semibold text-[#F4F4F5]">
                    Konuşma Tonu
                  </p>
                  <p className="text-[11px] text-[var(--color-ink-muted)] leading-snug">
                    Yönetmen, çekim planları ve uzman ekip aynı dille konuşur.
                  </p>
                </div>
                <span className="text-[10.5px] font-mono text-[var(--color-ready)] shrink-0 pt-0.5">
                  1. Öncelik
                </span>
              </div>

              <div className="space-y-1.5" role="radiogroup" aria-label="Konuşma tonu seçimi">
                {VOICE_TONE_PRESETS.map((preset) => {
                  const selected = preset.id === profile.preset;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`voice-preset-${preset.id}`}
                      onClick={() => handleSelectPreset(preset.id)}
                      className={`w-full text-left rounded-xl px-3 py-2.5 border transition-all cursor-pointer ${
                        selected
                          ? 'bg-[var(--color-accent)]/[0.10] border-[var(--color-accent)]/40'
                          : 'bg-white/[0.025] border-white/[0.06] hover:bg-white/[0.05] hover:border-white/[0.12]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-[#F4F4F5]">
                          {preset.label}
                        </span>
                        {selected && (
                          <Check className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--color-ink-secondary)] leading-snug mt-0.5">
                        {preset.summary}
                      </p>
                      {selected && (
                        <p className="mt-1.5 pt-1.5 border-t border-white/[0.06] text-[11px] italic text-[var(--color-ink-muted)] leading-snug">
                          “{preset.exampleGood}”
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5 pt-1">
                <label
                  htmlFor="voice-custom-note-input"
                  className="block text-[11px] font-medium text-[var(--color-ink-secondary)]"
                >
                  Özel ton notu (isteğe bağlı)
                </label>
                <textarea
                  id="voice-custom-note-input"
                  data-testid="voice-custom-note-input"
                  rows={2}
                  maxLength={260}
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  placeholder="Örn: Kahve sohbeti gibi, kısa cümlelerle ve abartısız anlat..."
                  className="w-full resize-none rounded-xl border border-white/[0.08] bg-[#0B0B0E] px-2.5 py-2 text-[12px] leading-snug text-[#F4F4F5] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]/60 transition-colors"
                />
              </div>

              <div className="pt-2 border-t border-white/[0.07] flex items-center justify-between gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={profile.avoidCliches}
                  data-testid="voice-avoid-cliches-toggle"
                  onClick={handleToggleAvoidCliches}
                  className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--color-ink-secondary)] hover:text-[#F4F4F5] transition-colors cursor-pointer"
                >
                  <ShieldCheck
                    className={`w-3.5 h-3.5 shrink-0 ${
                      profile.avoidCliches
                        ? 'text-[var(--color-ready)]'
                        : 'text-[var(--color-ink-muted)]'
                    }`}
                  />
                  <span>
                    Reklam klişelerini yasakla:{' '}
                    <strong className="font-semibold text-[#F4F4F5]">
                      {profile.avoidCliches ? 'Açık' : 'Kapalı'}
                    </strong>
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="voice-profile-save-btn"
                  onClick={handleSaveNoteAndClose}
                  className="px-3.5 py-1.5 rounded-lg bg-[#F4F4F5] hover:bg-white text-[#09090B] text-[11.5px] font-semibold transition-all active:scale-95 cursor-pointer shrink-0"
                >
                  Uygula
                </button>
              </div>
            </StudioCard>
          </div>,
          document.body
        )}
    </div>
  );
};
