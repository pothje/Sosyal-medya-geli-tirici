import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import {
  PruneCandidate,
  SkillHarnessState,
  detectPruneCandidates,
} from '../utils/skillHarnessEngine';
import { StudioSubAgentId, getSubAgentMeta } from '../utils/studioSubAgents';
import { StudioCard } from './StudioCard';

interface PruneAssistantBoxProps {
  harness: SkillHarnessState | null;
  pruning?: boolean;
  onApprovePruneRules: (ruleIds: string[]) => Promise<void>;
  onSelectSkillDesk?: (skillId: StudioSubAgentId) => void;
  variant?: 'docked' | 'expanded';
}

const REASON_SHORT_LABEL: Record<PruneCandidate['reasonType'], string> = {
  both: 'Az Kullanılan · Düşük Skor',
  low_score: 'Düşük Başarı Skoru',
  low_usage: 'Az Kullanılan',
};

export const PruneAssistantBox: React.FC<PruneAssistantBoxProps> = ({
  harness,
  pruning = false,
  onApprovePruneRules,
  onSelectSkillDesk,
  variant = 'docked',
}) => {
  const allCandidates = useMemo(() => detectPruneCandidates(harness), [harness]);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const visibleCandidates = useMemo(() => {
    const dismissedSet = new Set(dismissedIds);
    return allCandidates.filter((c) => !dismissedSet.has(c.ruleId));
  }, [allCandidates, dismissedIds]);

  // Keep selectedIds synchronized with currently detected visible candidates
  useEffect(() => {
    const validIds = visibleCandidates.map((c) => c.ruleId);
    const validSet = new Set(validIds);
    setSelectedIds((prev) => {
      const kept = prev.filter((id) => validSet.has(id));
      if (kept.length > 0) return kept;
      // Pre-select the top 2 highest-priority candidates by default for fast one-step confirmation
      return validIds.slice(0, 2);
    });
    setAwaitingConfirm(false);
  }, [visibleCandidates]);

  const selectedCandidates = useMemo(() => {
    const selSet = new Set(selectedIds);
    return visibleCandidates.filter((c) => selSet.has(c.ruleId));
  }, [visibleCandidates, selectedIds]);

  const totalCandidateSavedChars = useMemo(
    () => visibleCandidates.reduce((acc, c) => acc + c.savedChars, 0),
    [visibleCandidates]
  );

  const selectedSavedChars = useMemo(
    () => selectedCandidates.reduce((acc, c) => acc + c.savedChars, 0),
    [selectedCandidates]
  );

  const toggleSelect = (ruleId: string) => {
    setAwaitingConfirm(false);
    setSelectedIds((prev) =>
      prev.includes(ruleId) ? prev.filter((id) => id !== ruleId) : [...prev, ruleId]
    );
  };

  const handleDismiss = (ruleId: string) => {
    setAwaitingConfirm(false);
    setDismissedIds((prev) => (prev.includes(ruleId) ? prev : [...prev, ruleId]));
  };

  const handleConfirmDelete = async () => {
    if (selectedCandidates.length === 0 || pruning) return;
    await onApprovePruneRules(selectedCandidates.map((c) => c.ruleId));
    setAwaitingConfirm(false);
  };

  if (!harness) return null;

  if (visibleCandidates.length === 0) {
    return (
      <StudioCard
        variant="inset"
        testId="prune-assistant-box"
        data-state="healthy"
        className="px-3 py-2 flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Check className="w-3.5 h-3.5 text-[var(--color-ready)] shrink-0" />
          <p
            data-testid="prune-assistant-healthy"
            className="text-[11px] text-[var(--color-ink-secondary)] truncate"
          >
            Prune Asistanı · Tüm aktif kurallar verimli, silme önerisi yok.
          </p>
        </div>
        {dismissedIds.length > 0 && (
          <button
            type="button"
            onClick={() => setDismissedIds([])}
            className="text-[10.5px] font-medium text-[var(--color-accent)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Önerileri Göster ({dismissedIds.length})
          </button>
        )}
      </StudioCard>
    );
  }

  return (
    <StudioCard
      variant="alert"
      testId="prune-assistant-box"
      data-state={awaitingConfirm ? 'confirming' : 'suggesting'}
      className="p-2.5 space-y-2"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <AlertTriangle className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />
          <span className="font-display text-[12px] font-semibold text-[#F3F1EC] whitespace-nowrap">
            Prune Asistanı
          </span>
          <span
            data-testid="prune-assistant-count"
            className="text-[10.5px] font-mono tabular-nums text-[var(--color-ink-muted)] truncate"
          >
            · {visibleCandidates.length} aday · -{totalCandidateSavedChars} krk
          </span>
        </div>

        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Prune Asistanı önerilerini aç' : 'Prune Asistanı önerilerini gizle'}
          data-testid="prune-assistant-toggle-btn"
          onClick={() => setCollapsed((v) => !v)}
          className="w-6 h-6 rounded-md bg-[#29221B] hover:bg-[#352C22] text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
        >
          {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
      </div>

      {!collapsed && (
        <>
          <p className="text-[11px] text-[var(--color-ink-secondary)] leading-snug">
            Az kullanılan veya düşük skorlu kurallar tespit edildi. Silmek istediklerinizi seçip onaylayın:
          </p>

          {/* Detected Candidate Checklist */}
          <ul
            data-testid="prune-assistant-candidates"
            className={`space-y-1.5 overflow-y-auto pr-0.5 ${
              variant === 'docked' ? 'max-h-[104px]' : 'max-h-[180px]'
            }`}
          >
            {visibleCandidates.map((cand) => {
              const checked = selectedIds.includes(cand.ruleId);
              const meta = getSubAgentMeta(cand.skillId);
              const isLowScore = cand.reasonType === 'low_score' || cand.reasonType === 'both';

              return (
                <li
                  key={cand.ruleId}
                  data-testid="prune-assistant-candidate"
                  data-reason={cand.reasonType}
                  className={`flex items-start gap-2 rounded-lg border px-2 py-1.5 transition-colors ${
                    checked
                      ? 'bg-[#251F19] border-[var(--color-accent)]/35'
                      : 'bg-[#15110D] border-white/[0.05]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelect(cand.ruleId)}
                    aria-label={`${meta.shortName} kuralını silmek için seç: ${cand.text}`}
                    className="mt-0.5 h-3.5 w-3.5 rounded accent-[var(--color-accent)] shrink-0 cursor-pointer"
                  />

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] font-mono tabular-nums text-[var(--color-ink-muted)]">
                      {onSelectSkillDesk ? (
                        <button
                          type="button"
                          onClick={() => onSelectSkillDesk(cand.skillId)}
                          className="text-[#E6E3DC] hover:text-[var(--color-accent)] font-semibold cursor-pointer"
                        >
                          {meta.shortName}
                        </button>
                      ) : (
                        <span className="text-[#E6E3DC] font-semibold">{meta.shortName}</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className={isLowScore ? 'text-[#FCA5A5]' : 'text-[var(--color-accent)]'}>
                        {REASON_SHORT_LABEL[cand.reasonType]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {cand.uses} kul. · %{cand.avgScore} · -{cand.savedChars} krk
                      </span>
                    </div>
                    <p className="text-[11px] text-[#E6E3DC] leading-snug line-clamp-2">
                      {cand.text}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDismiss(cand.ruleId)}
                    title="Bu kuralı sakla"
                    aria-label={`${meta.shortName} kuralını sakla`}
                    className="p-1 rounded text-[var(--color-ink-muted)] hover:text-[#F3F1EC] hover:bg-white/[0.06] transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Explicit Deletion Confirmation Flow */}
          {awaitingConfirm ? (
            <div
              data-testid="prune-assistant-confirm-bar"
              role="region"
              aria-label="Silme onayı"
              className="rounded-lg bg-[#1D1519] border border-[#F26D6D]/35 px-2.5 py-2 space-y-2"
            >
              <p className="text-[11px] text-[#F3F1EC] leading-snug font-medium">
                Seçili{' '}
                <span className="font-mono tabular-nums text-[var(--color-accent)]">
                  {selectedCandidates.length}
                </span>{' '}
                kuralı budayarak silmeyi onaylıyor musunuz?{' '}
                <span className="font-mono tabular-nums text-[var(--color-ready)]">
                  (-{selectedSavedChars} krk)
                </span>
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={pruning || selectedCandidates.length === 0}
                  onClick={() => void handleConfirmDelete()}
                  data-testid="prune-assistant-confirm-btn"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F26D6D] hover:bg-[#E05252] text-[#120F0C] text-[11px] font-semibold transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {pruning ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Trash2 className="w-3 h-3" />
                  )}
                  <span>Silmeyi Onayla</span>
                </button>
                <button
                  type="button"
                  disabled={pruning}
                  onClick={() => setAwaitingConfirm(false)}
                  data-testid="prune-assistant-cancel-btn"
                  className="px-2.5 py-1.5 rounded-lg bg-[#29221B] hover:bg-[#3A3025] text-[11px] font-medium text-[#E6E3DC] transition-colors whitespace-nowrap cursor-pointer"
                >
                  İptal
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                disabled={pruning || selectedCandidates.length === 0}
                onClick={() => setAwaitingConfirm(true)}
                data-testid="prune-assistant-request-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-[11px] font-semibold transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>
                  Seçilenleri Sil ({selectedCandidates.length})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setDismissedIds(allCandidates.map((c) => c.ruleId))}
                data-testid="prune-assistant-dismiss-all-btn"
                className="text-[10.5px] text-[var(--color-ink-muted)] hover:text-[#F3F1EC] transition-colors whitespace-nowrap cursor-pointer"
              >
                Şimdi Değil
              </button>
            </div>
          )}
        </>
      )}
    </StudioCard>
  );
};
