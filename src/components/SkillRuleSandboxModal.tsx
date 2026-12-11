import React, { useEffect, useMemo, useState } from 'react';
import { Check, FlaskConical, Loader2, Play, Plus, RotateCcw, Save } from 'lucide-react';
import { HarnessEvaluation, SkillHarnessState, analyzeSandboxNewRuleDraft, analyzeSandboxRuleDraft } from '../utils/skillHarnessEngine';
import type { SkillRuleTemplate } from '../utils/skillRuleTemplates';
import type { StudioProject, StudioScene } from '../utils/studioEngine';
import { MasterPromptPack, STUDIO_SUBAGENT_CATALOG, StudioSubAgentId, SubAgentRunOutput, getSubAgentMeta } from '../utils/studioSubAgents';
import { SkillRuleTemplateLibrary } from './SkillRuleTemplateLibrary';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';
import { StudioModal } from './StudioModal';

interface SandboxPreviewPayload {
  model: string;
  skillId: StudioSubAgentId;
  sandboxOutput: SubAgentRunOutput;
  sandboxMasterPack?: MasterPromptPack | null;
  evaluation: HarnessEvaluation;
  baselineOutput: SubAgentRunOutput | null;
}

interface SkillRuleSandboxModalProps {
  open: boolean;
  project: StudioProject | null;
  activeScene: StudioScene | null;
  harness: SkillHarnessState | null;
  initialRuleId?: string | null;
  onClose: () => void;
  onCommitRule: (params: { ruleId: string; text: string; weight: number; sandboxScore?: number }) => Promise<boolean>;
  onCreateRule?: (params: { skillId: StudioSubAgentId; text: string; weight: number; templateTitle?: string; sandboxScore?: number }) => Promise<boolean>;
}

const formatSigned = (val: number, suffix = '') => (val === 0 ? `0${suffix}` : `${val > 0 ? '+' : ''}${val}${suffix}`);

export const SkillRuleSandboxModal: React.FC<SkillRuleSandboxModalProps> = ({
  open, project, activeScene, harness, initialRuleId = null, onClose, onCommitRule, onCreateRule,
}) => {
  const [skillFilter, setSkillFilter] = useState<StudioSubAgentId | 'all'>('all');
  const [editorMode, setEditorMode] = useState<'edit' | 'create'>('edit');
  const [templateLibraryOpen, setTemplateLibraryOpen] = useState(false);
  const [loadedTemplateTitle, setLoadedTemplateTitle] = useState<string | null>(null);
  const [newRuleSkillId, setNewRuleSkillId] = useState<StudioSubAgentId>('sanat_set');
  const [selectedRuleId, setSelectedRuleId] = useState('');
  const [draftText, setDraftText] = useState('');
  const [draftWeight, setDraftWeight] = useState(0.85);
  const [runningPreview, setRunningPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<SandboxPreviewPayload | null>(null);
  const [committing, setCommitting] = useState(false);
  const [commitSuccess, setCommitSuccess] = useState<string | null>(null);

  const filteredRules = useMemo(() => {
    const all = harness?.rules ?? [];
    return skillFilter === 'all' ? all : all.filter((r) => r.skillId === skillFilter);
  }, [harness?.rules, skillFilter]);

  const selectedRule = useMemo(() => (harness?.rules ?? []).find((r) => r.id === selectedRuleId) ?? null, [harness?.rules, selectedRuleId]);
  const clearFeedback = () => { setPreviewResult(null); setPreviewError(null); setCommitSuccess(null); };

  useEffect(() => {
    if (!open || !harness) return;
    setEditorMode('edit');
    setTemplateLibraryOpen(false);
    setLoadedTemplateTitle(null);
    clearFeedback();
    const target = (initialRuleId ? harness.rules.find((r) => r.id === initialRuleId) : null)
      ?? harness.rules.find((r) => r.status === 'active')
      ?? harness.rules[0];
    if (target) {
      setSkillFilter('all');
      setSelectedRuleId(target.id);
      setNewRuleSkillId(target.skillId);
      setDraftText(target.text);
      setDraftWeight(target.weight);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialRuleId]);

  const activeTargetSkillId: StudioSubAgentId | null = editorMode === 'create' ? newRuleSkillId : selectedRule?.skillId ?? null;
  const analysis = useMemo(() => {
    if (editorMode === 'create') return analyzeSandboxNewRuleDraft(harness, { skillId: newRuleSkillId, draftText, draftWeight });
    return selectedRuleId ? analyzeSandboxRuleDraft(harness, { ruleId: selectedRuleId, draftText, draftWeight }) : null;
  }, [editorMode, harness, newRuleSkillId, selectedRuleId, draftText, draftWeight]);

  const baselineOutput = useMemo(() => (activeScene && activeTargetSkillId ? activeScene.studioPipeline?.agents?.[activeTargetSkillId] ?? null : null), [activeScene, activeTargetSkillId]);

  const handleSelectRule = (ruleId: string) => {
    const next = harness?.rules.find((r) => r.id === ruleId);
    if (!next) return;
    setEditorMode('edit'); setSelectedRuleId(next.id); setNewRuleSkillId(next.skillId);
    setDraftText(next.text); setDraftWeight(next.weight); setLoadedTemplateTitle(null); clearFeedback();
  };

  const handleSwitchMode = (nextMode: 'edit' | 'create') => {
    if (nextMode === editorMode) return;
    setEditorMode(nextMode); setLoadedTemplateTitle(null); clearFeedback();
    if (nextMode === 'create') { setNewRuleSkillId(selectedRule?.skillId ?? 'sanat_set'); setDraftText(''); setDraftWeight(0.92); }
    else if (selectedRule) { setDraftText(selectedRule.text); setDraftWeight(selectedRule.weight); }
  };

  const applyTemplate = (tpl: SkillRuleTemplate, asNew: boolean) => {
    setEditorMode(asNew ? 'create' : 'edit');
    if (asNew) setNewRuleSkillId(tpl.skillId);
    else {
      const match = (selectedRule?.skillId === tpl.skillId ? selectedRule : null)
        ?? (harness?.rules ?? []).find((r) => r.skillId === tpl.skillId && r.status === 'active')
        ?? (harness?.rules ?? []).find((r) => r.skillId === tpl.skillId)
        ?? selectedRule;
      if (match) { setSelectedRuleId(match.id); setNewRuleSkillId(match.skillId); }
    }
    setDraftText(tpl.ruleText); setDraftWeight(tpl.recommendedWeight); setLoadedTemplateTitle(tpl.title);
    setTemplateLibraryOpen(false); clearFeedback();
  };

  const handleResetDraft = () => {
    setLoadedTemplateTitle(null); clearFeedback();
    if (editorMode === 'create') { setDraftText(''); setDraftWeight(0.92); return; }
    if (selectedRule) { setDraftText(selectedRule.text); setDraftWeight(selectedRule.weight); }
  };

  const handleRunSandboxPreview = async () => {
    if (!project || !activeScene || !analysis?.isValid || runningPreview || (editorMode === 'edit' && !selectedRule)) return;
    setRunningPreview(true); setPreviewError(null); setCommitSuccess(null);
    try {
      const payload = editorMode === 'create'
        ? { mode: 'create', skillId: newRuleSkillId, draftText: draftText.trim(), draftWeight }
        : { mode: 'edit', ruleId: selectedRule!.id, draftText: draftText.trim(), draftWeight };
      const res = await fetch(`/api/projects/${project.id}/scenes/${encodeURIComponent(activeScene.id)}/skills/sandbox-preview`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const data = (await res.json()) as Partial<SandboxPreviewPayload> & { error?: string };
      if (!res.ok || !data.sandboxOutput || !data.evaluation) { setPreviewError(data.error || 'Sandbox önizlemesi üretilemedi.'); return; }
      setPreviewResult({
        model: data.model || '', skillId: data.skillId || activeTargetSkillId || 'sanat_set',
        sandboxOutput: data.sandboxOutput, sandboxMasterPack: data.sandboxMasterPack ?? null,
        evaluation: data.evaluation, baselineOutput: data.baselineOutput ?? baselineOutput,
      });
    } catch { setPreviewError('Sandbox sunucusuna bağlanılamadı.'); }
    finally { setRunningPreview(false); }
  };

  const handleCommit = async () => {
    if (!analysis?.isValid || !analysis.isChanged || committing || (editorMode === 'edit' && !selectedRule)) return;
    setCommitting(true); setPreviewError(null); setCommitSuccess(null);
    try {
      if (editorMode === 'create') {
        if (!onCreateRule) { setPreviewError('Yeni kural kaydetme özelliği yapılandırılmamış.'); return; }
        const ok = await onCreateRule({ skillId: newRuleSkillId, text: draftText.trim(), weight: draftWeight, templateTitle: loadedTemplateTitle ?? undefined, sandboxScore: previewResult?.evaluation.overallScore });
        if (ok) setCommitSuccess(loadedTemplateTitle ? `“${loadedTemplateTitle}” şablon kuralı prodüksiyon Harness'a eklendi.` : 'Yeni Sandbox kuralı prodüksiyon Harness hafızasına eklendi.');
        else setPreviewError('Yeni kural prodüksiyon Harness içine eklenemedi.');
      } else {
        const ok = await onCommitRule({ ruleId: selectedRule!.id, text: draftText.trim(), weight: draftWeight, sandboxScore: previewResult?.evaluation.overallScore });
        if (ok) setCommitSuccess('Kural mantığı prodüksiyon Harness hafızasına kaydedildi.');
        else setPreviewError('Kural prodüksiyon Harness içine kaydedilemedi.');
      }
    } finally { setCommitting(false); }
  };

  const sceneLabel = activeScene
    ? `S${String(Math.max(1, (project?.scenes.findIndex((s) => s.id === activeScene.id) ?? 0) + 1)).padStart(2, '0')} · ${activeScene.title}`
    : 'Aktif sahne yok';

  const renderOutputBlock = (title: string, output: SubAgentRunOutput, accentClass: string, testId: string) => (
    <StudioCard variant="inset" padding="xs" testId={testId} className="bg-[#120F0C] space-y-2.5">
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
        <span className={`font-semibold ${accentClass}`}>{title}</span>
        <span className="text-[var(--color-ink-muted)] tabular-nums">{output.specs.length} parametre · {output.continuityLocks.length} kilit</span>
      </div>
      <p className="text-[12px] text-[#F3F1EC] leading-relaxed">{output.summary}</p>
      {output.specs.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {output.specs.slice(0, 4).map((sp, i) => (
            <div key={`${sp.label}-${i}`} className="rounded-lg bg-[#1C1713] border border-white/[0.05] px-2.5 py-1.5 text-[11px]">
              <span className="block text-[10px] font-mono text-[var(--color-ink-muted)]">{sp.label}</span>
              <span className="text-[#E6E3DC] leading-snug">{sp.value}</span>
            </div>
          ))}
        </div>
      )}
      {output.promptDirectives && (
        <div className="rounded-lg bg-[#1C1713] border border-white/[0.05] px-2.5 py-2 space-y-1">
          <span className="block text-[10px] font-mono text-[var(--color-ink-muted)]">Prompt Direktifi</span>
          <p className="font-mono text-[10.5px] text-[var(--color-ink-secondary)] leading-relaxed">{output.promptDirectives}</p>
        </div>
      )}
      {output.continuityLocks.length > 0 && (
        <ul className="space-y-1 pt-1 border-t border-white/[0.05]">
          {output.continuityLocks.slice(0, 3).map((lock, i) => (
            <li key={i} className="text-[11px] text-[var(--color-ink-secondary)] leading-snug"><span className="text-[var(--color-accent)] mr-1.5">•</span>{lock}</li>
          ))}
        </ul>
      )}
    </StudioCard>
  );

  return (
    <StudioModal
      open={open} onClose={onClose} mode="modal" size="2xl"
      ariaLabel="Kural Sandbox Atölyesi" testId="skill-rule-sandbox-modal" closeTestId="sandbox-close-btn" closeAriaLabel="Kural Sandbox penceresini kapat"
      kicker="İzole Test & Şablon Kütüphanesi" icon={<FlaskConical className="w-4 h-4 text-[var(--color-accent)]" />}
      title="Kural Sandbox Atölyesi" subtitle="Seçili uzman kuralını izole ortamda düzenleyin, çıktı etkisini önizleyin ve onayladığınızda canlı sisteme kaydedin."
      headerActions={
        <select aria-label="Departman filtresi" data-testid="sandbox-skill-filter" value={skillFilter} onChange={(e) => {
          const next = e.target.value as StudioSubAgentId | 'all';
          setSkillFilter(next);
          const pool = (harness?.rules ?? []).filter((r) => (next === 'all' ? true : r.skillId === next));
          if (pool.length > 0 && !pool.some((r) => r.id === selectedRuleId)) {
            const first = pool.find((r) => r.status === 'active') ?? pool[0];
            setSelectedRuleId(first.id); setDraftText(first.text); setDraftWeight(first.weight); clearFeedback();
          }
        }} className="h-8 px-3 rounded-full bg-[var(--color-surface)] border border-white/[0.10] text-xs text-[#F3F1EC] focus:outline-none focus:border-[var(--color-accent)] cursor-pointer">
          <option value="all">Tüm Departmanlar ({harness?.rules.length ?? 0})</option>
          {STUDIO_SUBAGENT_CATALOG.map((meta) => <option key={meta.id} value={meta.id}>{meta.shortName} ({(harness?.rules ?? []).filter((r) => r.skillId === meta.id).length})</option>)}
        </select>
      }
      subHeader={<SkillRuleTemplateLibrary harness={harness} skillFilter={skillFilter} open={templateLibraryOpen} onToggleOpen={setTemplateLibraryOpen} onLoadAsNewRule={(t) => applyTemplate(t, true)} onLoadIntoExistingRule={(t) => applyTemplate(t, false)} />}
      bodyClassName="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5"
    >
      <div className="lg:col-span-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StudioTabBar ariaLabel="Sandbox çalışma modu">
            <StudioTabButton idKey="sandbox-mode-edit" index={0} size="xs" selected={editorMode === 'edit'} testId="sandbox-mode-edit" onClick={() => handleSwitchMode('edit')}>Mevcut Kuralı Düzenle</StudioTabButton>
            <StudioTabButton idKey="sandbox-mode-create" index={1} size="xs" selected={editorMode === 'create'} testId="sandbox-mode-create" onClick={() => handleSwitchMode('create')}><Plus className="w-3 h-3 text-[var(--color-accent)]" /><span>Yeni Kural Oluştur</span></StudioTabButton>
          </StudioTabBar>
          {loadedTemplateTitle && <p data-testid="sandbox-loaded-template-label" className="w-full text-[11px] font-mono text-[var(--color-accent)] truncate" title={loadedTemplateTitle}>Yüklü şablon: {loadedTemplateTitle}</p>}
        </div>

        {editorMode === 'create' ? (
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[var(--color-ink-secondary)]">Hedef Sub-Agent Departmanı</span>
            <select data-testid="sandbox-new-skill-select" value={newRuleSkillId} onChange={(e) => { setNewRuleSkillId(e.target.value as StudioSubAgentId); setPreviewResult(null); setCommitSuccess(null); }} className="w-full px-3 py-2 rounded-xl bg-[#120F0C] border border-white/[0.10] text-[11.5px] text-[#F3F1EC] focus:outline-none focus:border-[var(--color-accent)] cursor-pointer">
              {STUDIO_SUBAGENT_CATALOG.map((m) => <option key={m.id} value={m.id}>{m.shortName} · {m.roleTitle}</option>)}
            </select>
          </label>
        ) : (
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[var(--color-ink-secondary)]">Düzenlenecek Sub-Agent Kuralı</span>
            <select data-testid="sandbox-rule-select" value={selectedRuleId} onChange={(e) => handleSelectRule(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-[#120F0C] border border-white/[0.10] text-[11.5px] text-[#F3F1EC] focus:outline-none focus:border-[var(--color-accent)] cursor-pointer">
              {filteredRules.map((r) => <option key={r.id} value={r.id}>{getSubAgentMeta(r.skillId).shortName} · %{Math.round(r.weight * 100)} · {r.text.length > 62 ? `${r.text.slice(0, 62)}…` : r.text}</option>)}
            </select>
          </label>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <label htmlFor="sandbox-rule-textarea" className="font-medium text-[var(--color-ink-secondary)]">Kural Mantığı (İzole Taslak)</label>
            <span className="font-mono tabular-nums text-[var(--color-ink-muted)]">{draftText.trim().length} / 220 krk</span>
          </div>
          <textarea id="sandbox-rule-textarea" data-testid="sandbox-rule-textarea" rows={4} maxLength={220} value={draftText} onChange={(e) => { setDraftText(e.target.value); setCommitSuccess(null); }} placeholder="Sub-Agent kuralının yeni mantığını yazın..." className="w-full px-3 py-2.5 rounded-xl bg-[#120F0C] border border-white/[0.10] text-[12px] text-[#F3F1EC] leading-relaxed placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)] resize-none" />
          {analysis && !analysis.isValid && analysis.validationMessage && <p className="text-[11px] text-[#FCA5A5]">{analysis.validationMessage}</p>}
        </div>

        <StudioCard variant="inset" padding="xs" className="px-3.5 py-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="sandbox-weight-slider" className="text-[var(--color-ink-secondary)]">Motor Öncelik Ağırlığı</label>
            <span className="font-mono tabular-nums font-semibold text-[var(--color-accent)]">
              %{Math.round(draftWeight * 100)}
              {editorMode === 'edit' && selectedRule && draftWeight !== selectedRule.weight && <span className="text-[var(--color-ink-muted)] font-normal ml-1.5">(mevcut %{Math.round(selectedRule.weight * 100)})</span>}
            </span>
          </div>
          <input id="sandbox-weight-slider" data-testid="sandbox-weight-slider" type="range" min={0.15} max={1} step={0.01} value={draftWeight} onChange={(e) => { setDraftWeight(Number(e.target.value)); setCommitSuccess(null); }} className="w-full accent-[var(--color-accent)] cursor-pointer" />
        </StudioCard>

        {analysis && (
          <StudioCard variant="inset" padding="xs" testId="sandbox-diagnostics" className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-[11px]">
              <div>
                <span className="block text-[10px] text-[var(--color-ink-muted)]">Verimlilik Etkisi</span>
                <span className={`font-semibold ${analysis.efficiencyDeltaPts > 0 ? 'text-[var(--color-ready)]' : analysis.efficiencyDeltaPts < 0 ? 'text-[#FCA5A5]' : 'text-[#F3F1EC]'}`}>
                  %{analysis.projectedEfficiencyScore} ({formatSigned(analysis.efficiencyDeltaPts)})
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-[var(--color-ink-muted)]">Bağlam Farkı</span>
                <span className={`font-semibold ${analysis.charDelta <= 0 ? 'text-[var(--color-ready)]' : 'text-[var(--color-accent)]'}`}>
                  {formatSigned(analysis.charDelta, ' krk')} ({formatSigned(analysis.tokenDelta, ' tok')})
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-[var(--color-ink-muted)]">Kardeş Örtüşme</span>
                <span className={`font-semibold ${analysis.highestSiblingOverlapPct >= 55 ? 'text-[var(--color-accent)]' : 'text-[#5CC8FF]'}`}>%{analysis.highestSiblingOverlapPct}</span>
              </div>
            </div>
            {analysis.overlappingRuleText && (
              <p className="text-[10.5px] text-[var(--color-accent)] leading-snug pt-1.5 border-t border-white/[0.06]">
                Uyarı: Bu taslak aynı departmandaki şu kuralla %{analysis.highestSiblingOverlapPct} örtüşüyor: “{analysis.overlappingRuleText}”
              </p>
            )}
            <div className="pt-2 border-t border-white/[0.06] space-y-1">
              <span className="block text-[10px] font-mono text-[var(--color-ink-muted)]">Motora Takılacak Güncel Sistem Talimatı ({analysis.mountedPromptChars} krk)</span>
              <pre data-testid="sandbox-mounted-prompt" className="max-h-[112px] overflow-y-auto whitespace-pre-wrap font-mono text-[10.5px] text-[var(--color-ink-secondary)] bg-[#090C11] border border-white/[0.05] rounded-lg p-2 leading-relaxed">{analysis.mountedInstructionExcerpt}</pre>
            </div>
          </StudioCard>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!project || !activeScene || !analysis?.isValid || runningPreview} onClick={() => void handleRunSandboxPreview()} data-testid="sandbox-preview-btn"
            className="flex-1 min-w-[175px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-[12px] font-semibold transition-colors disabled:opacity-45 cursor-pointer">
            {runningPreview ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>{runningPreview ? 'Sandbox Çalışıyor...' : 'Çıktıyı Önizle (Sandbox)'}</span>
          </button>
          <button type="button" disabled={!analysis?.isValid || !analysis.isChanged || committing} onClick={() => void handleCommit()} data-testid="sandbox-commit-btn"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[var(--color-ready)] hover:bg-[#38C485] text-[#120F0C] text-[12px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer">
            {committing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : editorMode === 'create' ? <Plus className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            <span>{editorMode === 'create' ? "Yeni Kuralı Harness'a Ekle" : "Prodüksiyon Harness'a Kaydet"}</span>
          </button>
          {analysis?.isChanged && (
            <button type="button" onClick={handleResetDraft} data-testid="sandbox-reset-btn" title="Değişiklikleri geri al" className="inline-flex items-center gap-1 px-3 py-2 rounded-full bg-[var(--color-surface)] hover:bg-[#332A21] border border-white/[0.08] text-[11px] font-medium text-[#E6E3DC] transition-colors cursor-pointer">
              <RotateCcw className="w-3 h-3" /><span>Sıfırla</span>
            </button>
          )}
        </div>

        {previewError && <p role="alert" data-testid="sandbox-error" className="text-[11.5px] text-[#FCA5A5] bg-[#F26D6D]/10 border border-[#F26D6D]/30 rounded-xl px-3 py-2">{previewError}</p>}
        {commitSuccess && <p data-testid="sandbox-commit-success" className="flex items-center gap-1.5 text-[11.5px] text-[var(--color-ready)] bg-[var(--color-ready-soft)] border border-[var(--color-ready)]/30 rounded-xl px-3 py-2"><Check className="w-3.5 h-3.5 shrink-0" /><span>{commitSuccess}</span></p>}
      </div>

      <div className="lg:col-span-6 space-y-3">
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--color-ink-muted)]">
          <span className="text-[#E6E3DC] font-semibold whitespace-nowrap shrink-0">Çıktı Etkisi Önizlemesi · {activeTargetSkillId ? getSubAgentMeta(activeTargetSkillId).shortName : ''}</span>
          <span className="truncate">{sceneLabel}</span>
        </div>
        {previewResult ? (
          <div data-testid="sandbox-live-preview" className="space-y-3">
            <StudioCard variant="surface" padding="xs" impasto="thin" impastoVariant="organic" className="bg-[#1E1914] border-[var(--color-ready)]/30 space-y-2">
              <div className="relative z-10 flex items-center justify-between gap-2 text-[11.5px]">
                <span className="font-semibold text-[#F3F1EC]">İzole Sandbox Harness Değerlendirmesi</span>
                <span className="font-mono tabular-nums font-semibold text-[var(--color-ready)]">%{previewResult.evaluation.overallScore}</span>
              </div>
              <div className="relative z-10 grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px] font-mono tabular-nums">
                {previewResult.evaluation.checks.map((chk) => (
                  <div key={chk.criterion} className="flex items-center justify-between gap-1.5">
                    <span className="text-[var(--color-ink-secondary)] truncate">{chk.passed ? '✓ ' : '• '}{chk.criterion}</span>
                    <span className="text-[#F3F1EC] shrink-0">%{chk.score}</span>
                  </div>
                ))}
              </div>
            </StudioCard>
            {renderOutputBlock('Yeni Sandbox Çıktısı (Kaydedilmedi)', previewResult.sandboxOutput, 'text-[var(--color-ready)]', 'sandbox-output-new')}
            {previewResult.baselineOutput && renderOutputBlock('Mevcut Prodüksiyon Çıktısı', previewResult.baselineOutput, 'text-[var(--color-ink-secondary)]', 'sandbox-output-baseline')}
          </div>
        ) : (
          <div className="space-y-3">
            <StudioCard variant="inset" padding="sm" className="space-y-1.5">
              <p className="text-[12px] font-medium text-[#F3F1EC]">İzole Test Modu Hazır</p>
              <p className="text-[11.5px] text-[var(--color-ink-secondary)] leading-relaxed">
                Soldaki kural mantığını veya öncelik ağırlığını değiştirip <span className="text-[#F3F1EC] font-medium">Çıktıyı Önizle (Sandbox)</span> butonuna basın. Tek Stüdyo Motoru aktif sahne için yeni kuralı prodüksiyon verilerini bozmadan test eder.
              </p>
            </StudioCard>
            {baselineOutput ? renderOutputBlock('Mevcut Prodüksiyon Çıktısı (Referans)', baselineOutput, 'text-[#5CC8FF]', 'sandbox-output-baseline') : (
              <StudioCard variant="inset" padding="sm" className="bg-[#120F0C] text-[11.5px] text-[var(--color-ink-muted)]">
                Bu departman için aktif sahnede henüz prodüksiyon çıktısı yok; Sandbox önizlemesi ilk çıktıyı izole olarak üretecektir.
              </StudioCard>
            )}
          </div>
        )}
      </div>
    </StudioModal>
  );
};
