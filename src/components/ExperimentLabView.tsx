import React, { useMemo, useState } from 'react';
import {
  ArchiveRestore,
  ArrowLeft,
  BookOpen,
  Check,
  FlaskConical,
  GitCompare,
  Loader2,
  Plus,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { StudioProject } from '../utils/studioEngine';
import type { ColabStudioAsset } from '../utils/colabStudio';
import {
  WORKFLOW_STAGES,
  type WorkflowStageId,
} from '../utils/studioWorkflowEngine';
import {
  FINDING_KIND_META,
  PLAYBOOK_SOURCE_LABELS,
  STAGE_LABELS_TR,
  computeLabSummaryStats,
  filterPlaybooksBySource,
  type AbExperimentRecord,
  type AbVariantSpec,
  type ExperimentLabState,
  type PlaybookSourceKind,
  type StudioFindingKind,
} from '../utils/experimentLabEngine';
import { StudioCard, StudioTabBar, StudioTabButton } from './StudioCard';

export type ExperimentLabSubTab = 'ab' | 'findings' | 'playbooks';

interface ExperimentLabViewProps {
  project: StudioProject;
  colabAssets: ColabStudioAsset[];
  blendedRoas: number | null;
  labState: ExperimentLabState;
  initialTab?: ExperimentLabSubTab;
  runningAb: boolean;
  abError: string | null;
  notice: string | null;
  onRunAbExperiment: (params: {
    project: StudioProject;
    stage: WorkflowStageId;
    focusLabel: string;
    variantA: AbVariantSpec;
    variantB: AbVariantSpec;
  }) => Promise<AbExperimentRecord | null>;
  onPromoteWinner: (params: {
    experimentId: string;
    winner: 'A' | 'B';
    kind: StudioFindingKind;
    customTitle?: string;
    customContent?: string;
  }) => void;
  onCreateFinding: (input: {
    kind: StudioFindingKind;
    stage: WorkflowStageId;
    title: string;
    content: string;
    themeContext?: string;
  }) => void;
  onTogglePruneFinding: (findingId: string, reason?: string) => void;
  onApplyPlaybook: (projectId: string, playbookId: string) => void;
  onSaveProjectAsPlaybook: (customName?: string) => void;
  onApplyHookToProject: (hookText: string) => void;
  onOpenLegacySandbox: () => void;
  onOpenCompareRules: () => void;
  onOpenInsightsDrawer: () => void;
  onBackToStudio: () => void;
}

const FINDING_KINDS: StudioFindingKind[] = [
  'technique',
  'hook',
  'rule',
  'experiment',
  'setting',
];

const AB_PRESETS: Array<{
  id: string;
  label: string;
  stage: WorkflowStageId;
  focusLabel: string;
  variantA: AbVariantSpec;
  variantB: AbVariantSpec;
}> = [
  {
    id: 'preset-hook-asmr',
    label: 'Açılış Kancası: Sakin Atölye vs. ASMR Tıkırtı',
    stage: 'planning',
    focusLabel: 'İlk 3 Saniye Açılış Kancası',
    variantA: {
      label: 'Sakin Hikaye Açılışı',
      theme: 'Sıcak el yapımı atölye hikayesi',
      promptOrAngle: 'Ürünün yapım sürecini sakin bir dış ses ve yumuşak geçişle anlat.',
      settingsNote: 'Yumuşak müzik · 3200K sıcak ton',
    },
    variantB: {
      label: 'ASMR Temas + Merak Sorusu',
      theme: 'Doğal malzeme sesi & yakın plan',
      promptOrAngle: 'İlk 1.5 saniyede müziksiz ahşap tıkırtısı ver, ardından "Bu detayı fark ettin mi?" sorusuyla bağla.',
      settingsNote: 'Yakın mikrofon foley · 85mm makro',
    },
  },
  {
    id: 'preset-colab-camera',
    label: 'Colab Çekim: Makro Push vs. Orbit Arc',
    stage: 'colab',
    focusLabel: 'Sahne 1 Video Hareket Ayarı',
    variantA: {
      label: 'Makro Push-In (22 Adım)',
      theme: 'Minimalist keten zemin, tek yan ışık',
      promptOrAngle: 'Slow macro push-in across natural laser-cut wood grain, rigid geometry locked.',
      settingsNote: 'FLUX 22 steps → MiniMax H3 macro_push 24fps',
    },
    variantB: {
      label: 'Yumuşak Orbit Arc (18 Adım)',
      theme: 'Altın saat gölgeleri ve hediye kutusu kenarı',
      promptOrAngle: 'Gentle 20-degree orbital arc revealing depth and hand-sanded edges of the hero product.',
      settingsNote: 'FLUX 18 steps → MiniMax H3 orbit_arc 24fps',
    },
  },
  {
    id: 'preset-seo-gift',
    label: 'Etsy Başlık: Malzeme Odaklı vs. Hediye Alıcısı',
    stage: 'research',
    focusLabel: 'Etsy İlk 40 Karakter Başlık Stratejisi',
    variantA: {
      label: 'Malzeme & Teknik Öncelikli',
      theme: 'Zanaat kalitesi arayan koleksiyoner',
      promptOrAngle: 'İlk 40 karakterde ahşap kalınlığı, lazer kesim ve botanik illüstrasyon vurgusu yap.',
      settingsNote: 'Etsy organik arama',
    },
    variantB: {
      label: 'Hediye Vesilesi Öncelikli',
      theme: 'Özel gün hediyesi arayan alıcı',
      promptOrAngle: 'İlk 40 karakterde "Mindful Gift for Nature Lovers" + ürün tipini öne çıkar.',
      settingsNote: 'Sezonluk hediye dönüşümü',
    },
  },
];

export const ExperimentLabView: React.FC<ExperimentLabViewProps> = ({
  project,
  colabAssets,
  blendedRoas,
  labState,
  initialTab = 'ab',
  runningAb,
  abError,
  notice,
  onRunAbExperiment,
  onPromoteWinner,
  onCreateFinding,
  onTogglePruneFinding,
  onApplyPlaybook,
  onSaveProjectAsPlaybook,
  onApplyHookToProject,
  onOpenLegacySandbox,
  onOpenCompareRules,
  onOpenInsightsDrawer,
  onBackToStudio,
}) => {
  const [subTab, setSubTab] = useState<ExperimentLabSubTab>(initialTab);

  // A/B Runner form state
  const [stage, setStage] = useState<WorkflowStageId>('planning');
  const [focusLabel, setFocusLabel] = useState(
    project.scenes[0]?.title ? `Sahne 1 · ${project.scenes[0].title}` : 'İlk 3 Saniye Açılış'
  );
  const [variantA, setVariantA] = useState<AbVariantSpec>(AB_PRESETS[0].variantA);
  const [variantB, setVariantB] = useState<AbVariantSpec>(AB_PRESETS[0].variantB);
  const [selectedExpId, setSelectedExpId] = useState<string | null>(
    labState.experiments[0]?.id ?? null
  );
  const [promoteKind, setPromoteKind] = useState<StudioFindingKind>('technique');
  const [alsoApplyHook, setAlsoApplyHook] = useState(false);

  // Findings & Prune filters + quick add
  const [findingStageFilter, setFindingStageFilter] = useState<'all' | WorkflowStageId>('all');
  const [findingKindFilter, setFindingKindFilter] = useState<'all' | StudioFindingKind>('all');
  const [showPruned, setShowPruned] = useState(false);
  const [newKind, setNewKind] = useState<StudioFindingKind>('technique');
  const [newStage, setNewStage] = useState<WorkflowStageId>('production');
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newTheme, setNewTheme] = useState('');

  // Playbook library filter
  const [playbookSource, setPlaybookSource] = useState<'all' | PlaybookSourceKind>('all');
  const [customPlaybookName, setCustomPlaybookName] = useState('');

  const summary = useMemo(() => computeLabSummaryStats(labState), [labState]);
  const activePlaybookId = labState.activePlaybookByProject[project.id] ?? null;

  const activeExperiment =
    labState.experiments.find((e) => e.id === selectedExpId) ??
    labState.experiments[0] ??
    null;

  const filteredFindings = useMemo(() => {
    return labState.findings.filter((f) => {
      if (!showPruned && f.status === 'pruned') return false;
      if (showPruned && f.status !== 'pruned') return false;
      if (findingStageFilter !== 'all' && f.stage !== findingStageFilter) return false;
      if (findingKindFilter !== 'all' && f.kind !== findingKindFilter) return false;
      return true;
    });
  }, [labState.findings, showPruned, findingStageFilter, findingKindFilter]);

  const filteredPlaybooks = useMemo(
    () => filterPlaybooksBySource(labState.playbooks, playbookSource),
    [labState.playbooks, playbookSource]
  );

  const handleLoadPreset = (preset: (typeof AB_PRESETS)[number]) => {
    setStage(preset.stage);
    setFocusLabel(preset.focusLabel);
    setVariantA(preset.variantA);
    setVariantB(preset.variantB);
  };

  const handleRunAb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!variantA.promptOrAngle.trim() || !variantB.promptOrAngle.trim()) return;
    const created = await onRunAbExperiment({
      project,
      stage,
      focusLabel: focusLabel.trim() || STAGE_LABELS_TR[stage],
      variantA,
      variantB,
    });
    if (created) {
      setSelectedExpId(created.id);
    }
  };

  const handleQuickAddFinding = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    onCreateFinding({
      kind: newKind,
      stage: newStage,
      title: newTitle.trim(),
      content: newContent.trim(),
      themeContext: newTheme.trim() || project.title,
    });
    setNewTitle('');
    setNewContent('');
    setNewTheme('');
  };

  const handlePromote = (exp: AbExperimentRecord, winner: 'A' | 'B') => {
    onPromoteWinner({
      experimentId: exp.id,
      winner,
      kind: promoteKind,
    });
    if (promoteKind === 'hook' && alsoApplyHook) {
      const winnerEval = winner === 'A' ? exp.resultA : exp.resultB;
      if (winnerEval.openingHook.trim()) {
        onApplyHookToProject(winnerEval.openingHook.trim());
      }
    }
  };

  return (
    <section
      aria-label="Kendini Geliştirme ve A/B Deney Laboratuvarı"
      data-testid="experiment-lab-view"
      className="space-y-6 pb-10"
    >
      {/* Clean Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div className="space-y-1.5 min-w-0">
          <button
            type="button"
            onClick={onBackToStudio}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Stüdyo Akışına Dön</span>
          </button>
          <h1 className="font-display text-xl sm:text-2xl font-semibold text-[var(--color-ink)] tracking-tight">
            Deney Lab
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-[var(--color-ink-muted)]">
          <span className="text-[var(--color-ink)]">{summary.activeFindings} aktif bulgu</span>
          <span aria-hidden="true">·</span>
          <span>{summary.totalExperiments} A/B deney</span>
          <span aria-hidden="true">·</span>
          <span>{summary.playbookCount} reçete</span>
          <span aria-hidden="true">·</span>
          <span>{summary.prunedFindings} budanan</span>
        </div>
      </div>

      {notice && (
        <div
          data-testid="lab-notice-banner"
          className="rounded-xl border border-[var(--color-ready)]/35 bg-[var(--color-ready-soft)] px-4 py-2.5 text-xs font-medium text-[var(--color-ink)] flex items-center gap-2"
        >
          <Check className="w-4 h-4 text-[var(--color-ready)] shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Focused 3-Tab Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StudioTabBar ariaLabel="Deney Lab bölümleri" testId="lab-subtabs">
          <StudioTabButton
            idKey="lab-tab-ab"
            index={0}
            selected={subTab === 'ab'}
            testId="lab-tab-ab"
            onClick={() => setSubTab('ab')}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>A/B Varyasyon Deneyi</span>
          </StudioTabButton>
          <StudioTabButton
            idKey="lab-tab-findings"
            index={1}
            selected={subTab === 'findings'}
            testId="lab-tab-findings"
            onClick={() => setSubTab('findings')}
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Bulgular, Skiller & Prune ({summary.activeFindings})</span>
          </StudioTabButton>
          <StudioTabButton
            idKey="lab-tab-playbooks"
            index={2}
            selected={subTab === 'playbooks'}
            testId="lab-tab-playbooks"
            onClick={() => setSubTab('playbooks')}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Kanıtlanmış Reçeteler ({summary.playbookCount})</span>
          </StudioTabButton>
        </StudioTabBar>

        {/* Secondary links to deep rule tools (preserved without cluttering main studio) */}
        <div className="flex items-center gap-3 text-[11.5px] text-[var(--color-ink-muted)]">
          <button
            type="button"
            onClick={onOpenLegacySandbox}
            className="inline-flex items-center gap-1 hover:text-[var(--color-ink)] transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Kural Sandbox</span>
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onOpenCompareRules}
            className="inline-flex items-center gap-1 hover:text-[var(--color-ink)] transition-colors cursor-pointer"
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Kural Kıyasla</span>
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onOpenInsightsDrawer}
            className="inline-flex items-center gap-1 hover:text-[var(--color-ink)] transition-colors cursor-pointer"
          >
            <span>ROAS & Budama Raporu</span>
          </button>
        </div>
      </div>

      {/* TAB 1: A/B VARIATION EXPERIMENT RUNNER */}
      {subTab === 'ab' && (
        <div className="space-y-6">
          {/* Quick Presets */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[var(--color-ink-muted)]">Hazır deney kalıpları:</span>
            {AB_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleLoadPreset(preset)}
                className="btn-tactile btn-tactile-secondary px-2.5 py-1 rounded-lg border border-white/[0.12] bg-[var(--color-surface)] hover:bg-[#251E18] hover:border-[var(--color-accent)]/55 text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <StudioCard variant="elevated" padding="md">
            <form onSubmit={(e) => void handleRunAb(e)} className="relative z-10 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="ab-stage-select"
                    className="block text-xs font-medium text-[var(--color-ink-secondary)]"
                  >
                    Hedef İş Akışı Aşaması
                  </label>
                  <select
                    id="ab-stage-select"
                    value={stage}
                    onChange={(e) => setStage(e.target.value as WorkflowStageId)}
                    className="w-full h-10 px-3 rounded-xl bg-[var(--color-canvas)] border border-white/[0.12] text-xs text-[var(--color-ink)] focus:outline-none focus:border-[var(--color-accent)]"
                  >
                    {WORKFLOW_STAGES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.stepLabel}. {st.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="ab-focus-input"
                    className="block text-xs font-medium text-[var(--color-ink-secondary)]"
                  >
                    Deney Odağı (Sahne, Kanca, Başlık veya Ayar)
                  </label>
                  <input
                    id="ab-focus-input"
                    type="text"
                    value={focusLabel}
                    onChange={(e) => setFocusLabel(e.target.value)}
                    placeholder="Örn: İlk 3 sn açılış cümlesi veya Sahne 1 ışık ayarı"
                    className="w-full h-10 px-3 rounded-xl bg-[var(--color-canvas)] border border-white/[0.12] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Variant A */}
                <div className="rounded-xl border border-white/[0.08] bg-[var(--color-canvas)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-[var(--color-ink)]">
                      Varyasyon A
                    </span>
                    <input
                      type="text"
                      aria-label="Varyasyon A etiketi"
                      value={variantA.label}
                      onChange={(e) => setVariantA({ ...variantA, label: e.target.value })}
                      className="text-right text-xs text-[var(--color-ink-secondary)] bg-transparent border-b border-white/[0.08] focus:border-[var(--color-accent)] focus:outline-none px-1 py-0.5 w-44"
                    />
                  </div>
                  <input
                    type="text"
                    aria-label="Varyasyon A teması"
                    value={variantA.theme}
                    onChange={(e) => setVariantA({ ...variantA, theme: e.target.value })}
                    placeholder="Tema / atmosfer..."
                    className="w-full h-9 px-3 rounded-lg bg-[var(--color-surface)] border border-white/[0.08] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]"
                  />
                  <textarea
                    rows={3}
                    aria-label="Varyasyon A prompt veya yöntem"
                    value={variantA.promptOrAngle}
                    onChange={(e) =>
                      setVariantA({ ...variantA, promptOrAngle: e.target.value })
                    }
                    placeholder="Denenecek açılış cümlesi, yöntem, teknik veya prompt..."
                    className="w-full px-3 py-2 rounded-lg bg-[var(--color-surface)] border border-white/[0.08] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] resize-none"
                  />
                  <input
                    type="text"
                    aria-label="Varyasyon A ayar notu"
                    value={variantA.settingsNote}
                    onChange={(e) =>
                      setVariantA({ ...variantA, settingsNote: e.target.value })
                    }
                    placeholder="Teknik ayar / lens / tempo notu..."
                    className="w-full h-9 px-3 rounded-lg bg-[var(--color-surface)] border border-white/[0.08] text-xs text-[var(--color-ink-secondary)] placeholder:text-[var(--color-ink-muted)]"
                  />
                </div>

                {/* Variant B */}
                <div className="rounded-xl border border-white/[0.08] bg-[var(--color-canvas)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-[var(--color-accent)]">
                      Varyasyon B
                    </span>
                    <input
                      type="text"
                      aria-label="Varyasyon B etiketi"
                      value={variantB.label}
                      onChange={(e) => setVariantB({ ...variantB, label: e.target.value })}
                      className="text-right text-xs text-[var(--color-ink-secondary)] bg-transparent border-b border-white/[0.08] focus:border-[var(--color-accent)] focus:outline-none px-1 py-0.5 w-44"
                    />
                  </div>
                  <input
                    type="text"
                    aria-label="Varyasyon B teması"
                    value={variantB.theme}
                    onChange={(e) => setVariantB({ ...variantB, theme: e.target.value })}
                    placeholder="Alternatif tema / atmosfer..."
                    className="w-full h-9 px-3 rounded-lg bg-[var(--color-surface)] border border-white/[0.08] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]"
                  />
                  <textarea
                    rows={3}
                    aria-label="Varyasyon B prompt veya yöntem"
                    value={variantB.promptOrAngle}
                    onChange={(e) =>
                      setVariantB({ ...variantB, promptOrAngle: e.target.value })
                    }
                    placeholder="Alternatif açılış cümlesi, yeni teknik veya prompt..."
                    className="w-full px-3 py-2 rounded-lg bg-[var(--color-surface)] border border-white/[0.08] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] resize-none"
                  />
                  <input
                    type="text"
                    aria-label="Varyasyon B ayar notu"
                    value={variantB.settingsNote}
                    onChange={(e) =>
                      setVariantB({ ...variantB, settingsNote: e.target.value })
                    }
                    placeholder="Alternatif ayar / kamera / tempo notu..."
                    className="w-full h-9 px-3 rounded-lg bg-[var(--color-surface)] border border-white/[0.08] text-xs text-[var(--color-ink-secondary)] placeholder:text-[var(--color-ink-muted)]"
                  />
                </div>
              </div>

              {abError && (
                <p className="text-xs text-[#FCA5A5]">{abError}</p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[11.5px] text-[var(--color-ink-muted)]">
                  Aktif ürün bağlamı:{' '}
                  <span className="text-[var(--color-ink-secondary)]">{project.title}</span>
                </p>
                <button
                  type="submit"
                  data-testid="lab-run-ab-btn"
                  disabled={runningAb}
                  className="btn-tactile btn-tactile-primary inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#0E0B09] text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {runningAb ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Varyasyonlar Kıyaslanıyor...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>A/B Deneyini Çalıştır</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </StudioCard>

          {/* Latest / Selected A/B Comparison & Flexible Winner Promotion */}
          {activeExperiment ? (
            <StudioCard variant="elevated" padding="md" testId="lab-active-experiment-result">
              <div className="relative z-10 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/[0.08]">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-ink-muted)]">
                      <span className="text-[var(--color-accent)] font-medium">
                        {STAGE_LABELS_TR[activeExperiment.stage]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeExperiment.focusLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Önerilen: Varyasyon {activeExperiment.recommendedWinner}
                      </span>
                    </div>
                    <p className="text-sm text-[var(--color-ink)] leading-relaxed">
                      {activeExperiment.comparisonSummary}
                    </p>
                  </div>

                  {labState.experiments.length > 1 && (
                    <select
                      aria-label="Geçmiş deney seç"
                      value={activeExperiment.id}
                      onChange={(e) => setSelectedExpId(e.target.value)}
                      className="h-8 px-2.5 rounded-lg bg-[var(--color-canvas)] border border-white/[0.10] text-[11px] text-[var(--color-ink-secondary)]"
                    >
                      {labState.experiments.map((exp, idx) => (
                        <option key={exp.id} value={exp.id}>
                          #{labState.experiments.length - idx} · {exp.focusLabel}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Flexible Save-As Kind Selector (Honoring user comment: NOT just a skill rule!) */}
                <div className="rounded-xl border border-white/[0.08] bg-[var(--color-canvas)] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--color-ink)]">
                      Kazananı ne olarak kaydetmek istersiniz?
                    </span>
                    {promoteKind === 'hook' && (
                      <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--color-ink-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={alsoApplyHook}
                          onChange={(e) => setAlsoApplyHook(e.target.checked)}
                          className="accent-[var(--color-accent)]"
                        />
                        <span>Aktif projenin Ana Kancasına da yaz</span>
                      </label>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Bulgu türü seçimi">
                    {FINDING_KINDS.map((kind) => {
                      const active = promoteKind === kind;
                      return (
                        <button
                          key={kind}
                          type="button"
                          data-testid={`promote-kind-${kind}`}
                          data-active={active ? 'true' : 'false'}
                          onClick={() => setPromoteKind(kind)}
                          className={`btn-tactile btn-tactile-tab px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                            active
                              ? 'btn-tactile-selected bg-[var(--color-accent-soft)] border-[var(--color-accent)]/60 text-[var(--color-ink)]'
                              : 'bg-[var(--color-surface)] border-white/[0.10] text-[var(--color-ink-secondary)] hover:bg-[#251E18] hover:text-[var(--color-ink)]'
                          }`}
                        >
                          {FINDING_KIND_META[kind].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Side-by-Side Result Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {(
                    [
                      { key: 'A' as const, spec: activeExperiment.variantA, res: activeExperiment.resultA },
                      { key: 'B' as const, spec: activeExperiment.variantB, res: activeExperiment.resultB },
                    ] as const
                  ).map(({ key, spec, res }) => {
                    const isRecommended = activeExperiment.recommendedWinner === key;
                    const isSelected = activeExperiment.selectedWinner === key;
                    return (
                      <div
                        key={key}
                        className={`rounded-2xl border p-4 space-y-3 flex flex-col justify-between ${
                          isSelected
                            ? 'border-[var(--color-ready)]/55 bg-[var(--color-ready-soft)]/30'
                            : isRecommended
                            ? 'border-[var(--color-accent)]/40 bg-[var(--color-surface)]'
                            : 'border-white/[0.08] bg-[var(--color-surface)]'
                        }`}
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-display text-sm font-semibold text-[var(--color-ink)]">
                              Varyasyon {key} · {spec.label}
                            </h3>
                            <span className="font-mono text-sm font-semibold tabular-nums text-[var(--color-accent)]">
                              {res.overallScore}/100
                            </span>
                          </div>

                          <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-[var(--color-ink-muted)]">
                            <span>Kanca {res.hookScore}</span>
                            <span>·</span>
                            <span>Sadakat {res.fidelityScore}</span>
                            <span>·</span>
                            <span>Netlik {res.clarityScore}</span>
                          </div>

                          <div className="space-y-1">
                            <p className="text-[11px] text-[var(--color-ink-muted)]">Açılış Cümlesi / Kanca</p>
                            <p className="text-xs font-medium text-[var(--color-ink)] leading-snug">
                              “{res.openingHook}”
                            </p>
                          </div>

                          <div className="space-y-1">
                            <p className="text-[11px] text-[var(--color-ink-muted)]">Örnek Çıktı & Yön</p>
                            <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">
                              {res.generatedSample}
                            </p>
                            <p className="text-[11px] text-[var(--color-ink-muted)]">
                              Teknik: {res.visualDirection}
                            </p>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-white/[0.07]">
                          <button
                            type="button"
                            data-testid={`promote-winner-${key}`}
                            onClick={() => handlePromote(activeExperiment, key)}
                            className={`btn-tactile btn-tactile-primary w-full inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                              isSelected
                                ? 'bg-[var(--color-ready)] text-[#0E0B09]'
                                : 'bg-[#F5F1E8] hover:bg-[var(--color-accent)] text-[#0E0B09]'
                            }`}
                          >
                            <Trophy className="w-3.5 h-3.5" />
                            <span>
                              {isSelected
                                ? `Kaydedildi (${FINDING_KIND_META[activeExperiment.promotedKind ?? promoteKind].shortLabel})`
                                : `${key} Kazandı — ${FINDING_KIND_META[promoteKind].shortLabel} Olarak Kaydet`}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </StudioCard>
          ) : (
            <div className="rounded-2xl border border-dashed border-white/[0.12] p-6 text-center">
              <p className="text-xs text-[var(--color-ink-muted)]">
                Henüz A/B deneyi yok.
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MULTI-TYPE FINDINGS, STAGE SKILLS & PRUNE */}
      {subTab === 'findings' && (
        <div className="space-y-5">
          {/* Quick Manual Entry (Any Kind: Technique, Hook, Rule, Experiment, Setting) */}
          <StudioCard variant="elevated" padding="md">
            <form onSubmit={handleQuickAddFinding} className="relative z-10 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-[var(--color-ink)]">
                  Yeni Yöntem, Açılış Cümlesi, Deneme veya Kural Ekle
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  aria-label="Yeni bulgu türü"
                  value={newKind}
                  onChange={(e) => setNewKind(e.target.value as StudioFindingKind)}
                  className="h-9 px-3 rounded-xl bg-[var(--color-canvas)] border border-white/[0.10] text-xs text-[var(--color-ink)]"
                >
                  {FINDING_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {FINDING_KIND_META[k].label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Yeni bulgu aşaması"
                  value={newStage}
                  onChange={(e) => setNewStage(e.target.value as WorkflowStageId)}
                  className="h-9 px-3 rounded-xl bg-[var(--color-canvas)] border border-white/[0.10] text-xs text-[var(--color-ink)]"
                >
                  {WORKFLOW_STAGES.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.stepLabel}. {st.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newTheme}
                  onChange={(e) => setNewTheme(e.target.value)}
                  placeholder="Tema / ürün bağlamı (isteğe bağlı)"
                  className="h-9 px-3 rounded-xl bg-[var(--color-canvas)] border border-white/[0.10] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-[1fr_2fr_auto] gap-3">
                <input
                  type="text"
                  data-testid="lab-new-finding-title"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Kısa başlık..."
                  className="h-9 px-3 rounded-xl bg-[var(--color-canvas)] border border-white/[0.10] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]"
                />
                <input
                  type="text"
                  data-testid="lab-new-finding-content"
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder={FINDING_KIND_META[newKind].placeholder}
                  className="h-9 px-3 rounded-xl bg-[var(--color-canvas)] border border-white/[0.10] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]"
                />
                <button
                  type="submit"
                  data-testid="lab-add-finding-btn"
                  disabled={!newTitle.trim() || !newContent.trim()}
                  className="btn-tactile btn-tactile-primary inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-strong)] text-[#0E0B09] text-xs font-semibold cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Kaydet</span>
                </button>
              </div>
            </form>
          </StudioCard>

          {/* Filter Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Aşamaya göre filtrele"
                value={findingStageFilter}
                onChange={(e) =>
                  setFindingStageFilter(e.target.value as 'all' | WorkflowStageId)
                }
                className="h-8 px-2.5 rounded-lg bg-[var(--color-surface)] border border-white/[0.10] text-xs text-[var(--color-ink-secondary)]"
              >
                <option value="all">Tüm Aşamalar</option>
                {WORKFLOW_STAGES.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Türe göre filtrele"
                value={findingKindFilter}
                onChange={(e) =>
                  setFindingKindFilter(e.target.value as 'all' | StudioFindingKind)
                }
                className="h-8 px-2.5 rounded-lg bg-[var(--color-surface)] border border-white/[0.10] text-xs text-[var(--color-ink-secondary)]"
              >
                <option value="all">Tüm Türler</option>
                {FINDING_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {FINDING_KIND_META[k].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--color-surface)] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setShowPruned(false)}
                className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  !showPruned
                    ? 'bg-[var(--color-surface-raised)] text-[var(--color-ink)]'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                Aktif ({summary.activeFindings})
              </button>
              <button
                type="button"
                onClick={() => setShowPruned(true)}
                className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  showPruned
                    ? 'bg-[var(--color-surface-raised)] text-[var(--color-ink)]'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                Budananlar ({summary.prunedFindings})
              </button>
            </div>
          </div>

          {/* Findings List */}
          {filteredFindings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.10] p-8 text-center text-xs text-[var(--color-ink-muted)]">
              Bu filtrede kayıt bulunmuyor.
            </div>
          ) : (
            <div className="space-y-2.5" data-testid="lab-findings-list">
              {filteredFindings.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-white/[0.08] bg-[var(--color-surface)] px-4 py-3.5 flex flex-wrap items-start justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--color-ink-muted)]">
                      <span className="font-medium text-[var(--color-accent)]">
                        {FINDING_KIND_META[item.kind].label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{STAGE_LABELS_TR[item.stage]}</span>
                      {item.themeContext && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[260px]">{item.themeContext}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">Skor %{item.score}</span>
                    </div>
                    <h3 className="font-display text-sm font-semibold text-[var(--color-ink)]">
                      {item.title}
                    </h3>
                    <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">
                      {item.content}
                    </p>
                    {item.prunedReason && (
                      <p className="text-[11px] text-[var(--color-ink-muted)]">
                        Budama notu: {item.prunedReason}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.kind === 'hook' && item.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => onApplyHookToProject(item.content)}
                        className="btn-tactile btn-tactile-secondary h-8 px-3 rounded-lg border border-white/[0.14] hover:border-[var(--color-accent)] text-[11.5px] font-medium text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] cursor-pointer whitespace-nowrap"
                      >
                        Projeye Kanca Yap
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onTogglePruneFinding(item.id)}
                      className="btn-tactile btn-tactile-secondary inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-white/[0.12] hover:border-white/[0.26] text-[11.5px] font-medium text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)] cursor-pointer whitespace-nowrap"
                    >
                      {item.status === 'active' ? (
                        <>
                          <Scissors className="w-3.5 h-3.5" />
                          <span>Buda (Prune)</span>
                        </>
                      ) : (
                        <>
                          <ArchiveRestore className="w-3.5 h-3.5 text-[var(--color-ready)]" />
                          <span>Geri Al</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: UNIFIED 3-SOURCE PROVEN PLAYBOOKS */}
      {subTab === 'playbooks' && (
        <div className="space-y-5">
          {/* Save Current Project as Proven Playbook */}
          <StudioCard variant="elevated" padding="md">
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
              <h2 className="font-display text-sm font-semibold text-[var(--color-ink)]">
                Mevcut Projeyi Reçeteye Dönüştür
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={customPlaybookName}
                  onChange={(e) => setCustomPlaybookName(e.target.value)}
                  placeholder={`${project.title} Reçetesi`}
                  className="h-9 px-3 rounded-xl bg-[var(--color-canvas)] border border-white/[0.10] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] w-56"
                />
                <button
                  type="button"
                  data-testid="lab-extract-playbook-btn"
                  onClick={() => {
                    onSaveProjectAsPlaybook(customPlaybookName.trim() || undefined);
                    setCustomPlaybookName('');
                    setPlaybookSource('all');
                  }}
                  className="btn-tactile btn-tactile-primary inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#F5F1E8] hover:bg-[var(--color-accent)] text-[#0E0B09] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Bu Projeden Reçete Çıkar</span>
                </button>
              </div>
            </div>
          </StudioCard>

          {/* 3-Source Unified Filter Bar */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Reçete kaynağı filtresi">
            {(
              [
                { id: 'all' as const, label: `Tümü (${labState.playbooks.length})` },
                { id: 'curated_recipe' as const, label: PLAYBOOK_SOURCE_LABELS.curated_recipe },
                { id: 'user_project' as const, label: PLAYBOOK_SOURCE_LABELS.user_project },
                { id: 'platform_preset' as const, label: PLAYBOOK_SOURCE_LABELS.platform_preset },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`playbook-source-${opt.id}`}
                onClick={() => setPlaybookSource(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  playbookSource === opt.id
                    ? 'bg-[var(--color-accent-soft)] border-[var(--color-accent)]/50 text-[var(--color-ink)]'
                    : 'bg-[var(--color-surface)] border-white/[0.08] text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Playbook Cards */}
          {filteredPlaybooks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.10] p-8 text-center text-xs text-[var(--color-ink-muted)]">
              Bu kaynakta henüz kayıtlı reçete yok. Yukarıdan mevcut projenizi ilk kişisel reçeteniz olarak kaydedebilirsiniz.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid="lab-playbooks-grid">
              {filteredPlaybooks.map((pb) => {
                const isActive = activePlaybookId === pb.id;
                return (
                  <div
                    key={pb.id}
                    className={`rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                      isActive
                        ? 'border-[var(--color-ready)]/55 bg-[var(--color-surface)]'
                        : 'border-white/[0.08] bg-[var(--color-surface)]'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--color-ink-muted)]">
                        <span className="text-[var(--color-accent)] font-medium">
                          {PLAYBOOK_SOURCE_LABELS[pb.source]}
                        </span>
                        <span className="font-mono tabular-nums">{pb.provenMetricLabel}</span>
                      </div>

                      <h3 className="font-display text-base font-semibold text-[var(--color-ink)]">
                        {pb.name}
                      </h3>
                      <p className="text-xs text-[var(--color-ink-secondary)] leading-relaxed">
                        {pb.tagline}
                      </p>

                      <div className="pt-2 border-t border-white/[0.06] space-y-1.5 text-[11.5px]">
                        <p className="text-[var(--color-ink-muted)]">
                          Aşama paketleri ({pb.stagePacks.length}):{' '}
                          <span className="text-[var(--color-ink-secondary)]">
                            {pb.stagePacks.map((s) => STAGE_LABELS_TR[s.stage]).join(' · ')}
                          </span>
                        </p>
                        <p className="text-[var(--color-ink-muted)]">
                          Örnek kanca:{' '}
                          <span className="text-[var(--color-ink-secondary)]">
                            “{pb.hookTemplate}”
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/[0.07]">
                      <span className="text-[11px] font-mono text-[var(--color-ink-muted)] tabular-nums">
                        {pb.colabDefaults.aspectRatio} · {pb.colabDefaults.steps} adım
                      </span>
                      <button
                        type="button"
                        data-testid={`apply-playbook-${pb.id}`}
                        onClick={() => onApplyPlaybook(project.id, pb.id)}
                        className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[var(--color-ready)] text-[#0E0B09]'
                            : 'bg-[#F5F1E8] hover:bg-[var(--color-accent)] text-[#0E0B09]'
                        }`}
                      >
                        {isActive ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Aktif Reçete</span>
                          </>
                        ) : (
                          <span>Aktif Projeye Uygula</span>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
