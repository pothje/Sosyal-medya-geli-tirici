import React, { useMemo, useRef, useState } from 'react';
import { ArrowRight, Copy, Image as ImageIcon, Loader2, Plus, Search, Trash2, Upload } from 'lucide-react';
import type { StudioProject } from '../utils/studioEngine';
import { loadColabAssets } from '../utils/colabStudio';
import { buildProjectPortfolioSummary } from '../utils/operationsBoard';
import { parseImportedProjectJson } from '../utils/studioProductivity';
import { partitionProjectsByImportance, sortStudioCardsByWeight } from '../utils/cardHierarchy';
import { useCardSortPreferences } from '../hooks/useCardSortPreferences';
import { CardPriorityControl } from './CardPriorityControl';
import { HierarchySection } from './HierarchySection';
import { StudioCard } from './StudioCard';
import { resolveProductPhotoSrc } from './StudioHubView';

interface ProjectsOverviewPageProps {
  projects: StudioProject[];
  activeProjectId: string | null;
  onOpenProject: (projectId: string) => void;
  onCreateProject: () => void;
  onDuplicateProject: (projectId: string) => Promise<void>;
  onImportProjectJson: (payload: Record<string, unknown>) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
}

export const ProjectsOverviewPage: React.FC<ProjectsOverviewPageProps> = ({
  projects,
  activeProjectId,
  onOpenProject,
  onCreateProject,
  onDuplicateProject,
  onImportProjectJson,
  onDeleteProject,
}) => {
  const { prefs } = useCardSortPreferences();
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.concept.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
    );
  }, [projects, query]);

  const { primaryProject, secondaryProjects } = useMemo(
    () => partitionProjectsByImportance(filtered, activeProjectId, prefs),
    [filtered, activeProjectId, prefs]
  );

  const orderedPageBands = useMemo(
    () =>
      sortStudioCardsByWeight(
        [
          { id: 'projects-band-primary', tier: 'primary' as const, category: 'strategy' as const, baseImportance: 75, orderIndex: 0 },
          { id: 'projects-band-secondary', tier: 'secondary' as const, category: 'strategy' as const, baseImportance: 60, orderIndex: 1 },
          { id: 'projects-band-utility', tier: 'utility' as const, category: 'utility' as const, baseImportance: 45, orderIndex: 2 },
        ],
        prefs
      ),
    [prefs]
  );

  const handleImportFile = (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const parsed = parseImportedProjectJson(String(reader.result ?? ''));
      if (!parsed.ok) return setImportError(parsed.error);
      await onImportProjectJson(parsed.payload);
    };
    reader.readAsText(file);
  };

  const handleDuplicate = async (id: string) => {
    setDuplicatingId(id);
    try {
      await onDuplicateProject(id);
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteProject(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const renderProjectMeta = (project: StudioProject) => {
    const summary = buildProjectPortfolioSummary(project, loadColabAssets(project.id));
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2.5">
          <div className="w-20 h-1.5 rounded-full bg-[#F2E8D5]/[0.08] overflow-hidden shrink-0">
            <div
              className={`h-full rounded-full transition-all ${
                summary.overallPercent >= 90 ? 'bg-[var(--color-ready)]' : 'bg-[var(--color-accent)]'
              }`}
              style={{ width: `${summary.overallPercent}%` }}
            />
          </div>
          <span className="font-mono text-[11px] font-medium text-[#F5F1E8] tabular-nums">
            %{summary.overallPercent}
          </span>
          <span aria-hidden="true" className="text-[#F2E8D5]/25">·</span>
          <span className="text-[11.5px] text-[var(--color-accent)] truncate">
            {summary.nextStepLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums">
          <span>{summary.sceneCount} sahne</span>
          <span aria-hidden="true">·</span>
          <span>{summary.imageCount} kare / {summary.videoCount} video</span>
          <span aria-hidden="true">·</span>
          <span>{summary.platformCount}/6 platform</span>
          <span aria-hidden="true">·</span>
          <span className={summary.tagCount >= 13 ? 'text-[var(--color-ready)]' : ''}>
            {summary.tagCount}/13 etiket
          </span>
        </div>
      </div>
    );
  };

  const renderProjectUtilityIcons = (project: StudioProject) => (
    <div className="flex items-center gap-1">
      <CardPriorityControl
        cardId={`project:${project.id}`}
        label={project.title}
        compact
      />
      <button
        type="button"
        disabled={duplicatingId === project.id}
        onClick={() => void handleDuplicate(project.id)}
        aria-label={`'${project.title}' projesini kopyala`}
        title="Projeyi kopyala"
        className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[var(--color-ink-muted)] hover:text-[#F5F1E8] hover:bg-[#F2E8D5]/[0.08] transition-colors cursor-pointer disabled:opacity-50"
      >
        {duplicatingId === project.id ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
      </button>

      {projects.length > 1 &&
        (confirmDeleteId === project.id ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={deletingId === project.id}
              onClick={() => void handleDelete(project.id)}
              className="h-7 px-2 rounded-lg bg-[#D94F4F] text-white text-[11px] font-semibold cursor-pointer"
            >
              Sil
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteId(null)}
              className="h-7 px-2 rounded-lg border border-[#F2E8D5]/[0.14] text-[11px] text-[var(--color-ink-secondary)] cursor-pointer"
            >
              İptal
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDeleteId(project.id)}
            aria-label={`'${project.title}' projesini sil`}
            title="Projeyi sil"
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[var(--color-ink-muted)] hover:text-[#FCA5A5] hover:bg-[#F26D6D]/15 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        ))}
    </div>
  );

  return (
    <section data-testid="projects-overview-page" className="mx-auto w-full max-w-[1440px] 2xl:max-w-[1520px] space-y-6 lg:space-y-8">
      {/* Page Header — Single Primary CTA */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F5F1E8]">
            Projeler
          </h1>
          <p className="text-[13px] text-[var(--color-ink-muted)]">
            Devam etmek istediğin ürünü veya kampanyayı seç.
          </p>
        </div>

        <button
          type="button"
          data-testid="projects-page-new-btn"
          onClick={onCreateProject}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#F5F1E8] hover:bg-white text-[#14100C] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Yeni Proje</span>
        </button>
      </div>

      {importError && (
        <div role="alert" className="rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {importError}
        </div>
      )}

      {(() => {
        const primaryBand = !primaryProject ? (
          <HierarchySection key="projects-band-primary" tier="primary" singular title="Proje Portföyü" testId="projects-section-primary">
            <StudioCard tier="primary" padding="lg" impasto="medium" className="text-center space-y-3 py-12">
              <p className="text-sm font-medium text-[#F5F1E8]">Eşleşen proje bulunamadı.</p>
              <p className="text-xs text-[var(--color-ink-muted)]">
                Aramayı temizleyebilir veya yeni bir proje başlatabilirsin.
              </p>
            </StudioCard>
          </HierarchySection>
        ) : (
          <HierarchySection
            key="projects-band-primary"
            tier="primary"
            singular
            title={primaryProject.id === activeProjectId ? 'Aktif Proje' : 'Öne Çıkarılan Proje'}
            testId="projects-section-primary"
          >
            {(() => {
              const photoSrc = resolveProductPhotoSrc(primaryProject.productPhoto?.url);
              return (
                <StudioCard
                  tier="primary"
                  padding="md"
                  impasto="gallery"
                  topBloom
                  testId="project-portfolio-card-0"
                  className="grid grid-cols-1 md:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)] gap-5 sm:gap-6 border-[#F2E8D5]/[0.12]"
                >
                  <div className="relative z-10 min-h-[212px] md:min-h-[240px] rounded-xl bg-[#120E0B] border border-[#F2E8D5]/[0.10] overflow-hidden">
                    {photoSrc ? (
                      <img
                        src={photoSrc}
                        alt={primaryProject.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[var(--color-ink-muted)]">
                        <ImageIcon className="w-5 h-5" />
                        <span className="text-xs">Görsel eklenmedi</span>
                      </div>
                    )}
                  </div>

                  <div className="relative z-10 py-1 flex flex-col justify-between gap-5">
                    <div className="space-y-2.5">
                      <h2 className="font-display text-xl sm:text-[22px] font-semibold tracking-tight text-[#F5F1E8] leading-snug">
                        {primaryProject.title}
                      </h2>
                      {primaryProject.concept && (
                        <p className="text-[13px] text-[var(--color-ink-secondary)] leading-relaxed line-clamp-2">
                          {primaryProject.concept}
                        </p>
                      )}
                      {renderProjectMeta(primaryProject)}
                    </div>

                    <div className="pt-4 border-t border-[#F2E8D5]/[0.08] flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        data-testid="open-project-btn-0"
                        onClick={() => onOpenProject(primaryProject.id)}
                        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#F5F1E8] hover:bg-white text-[#14100C] text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <span>Çalışmaya Devam Et</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>

                      {renderProjectUtilityIcons(primaryProject)}
                    </div>
                  </div>
                </StudioCard>
              );
            })()}
          </HierarchySection>
        );

        const secondaryBand = secondaryProjects.length > 0 ? (
          <HierarchySection
            key="projects-band-secondary"
            tier="secondary"
            title="Diğer Projeler"
            meta={`${secondaryProjects.length} proje`}
            testId="projects-section-secondary"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-5">
              {secondaryProjects.map((project, idx) => {
                const photoSrc = resolveProductPhotoSrc(project.productPhoto?.url);
                const testIndex = idx + 1;

                return (
                  <StudioCard
                    key={project.id}
                    tier="secondary"
                    padding="md"
                    impasto="medium"
                    testId={`project-portfolio-card-${testIndex}`}
                    className="min-h-[256px] flex flex-col justify-between gap-4 hover:border-[#F2E8D5]/[0.16] transition-colors"
                  >
                    <div className="relative z-10 space-y-3">
                      <div className="relative aspect-[16/10] rounded-xl overflow-hidden border border-[#F2E8D5]/[0.08] bg-[#120E0B]">
                        {photoSrc ? (
                          <img
                            src={photoSrc}
                            alt={project.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[var(--color-ink-muted)]">
                            <ImageIcon className="w-4 h-4" />
                            <span className="text-[11px]">Görsel eklenmedi</span>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1">
                        <h2 className="font-display text-[15px] font-semibold text-[#F5F1E8] leading-snug line-clamp-2">
                          {project.title}
                        </h2>
                        {renderProjectMeta(project)}
                      </div>
                    </div>

                    <div className="relative z-10 pt-3 border-t border-[#F2E8D5]/[0.08] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        data-testid={`open-project-btn-${testIndex}`}
                        onClick={() => onOpenProject(project.id)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#F2E8D5]/[0.07] hover:bg-[#F2E8D5]/[0.14] text-[#F5F1E8] text-xs font-medium transition-colors cursor-pointer"
                      >
                        <span>Projeyi Aç</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>

                      {renderProjectUtilityIcons(project)}
                    </div>
                  </StudioCard>
                );
              })}
            </div>
          </HierarchySection>
        ) : null;

        const utilityBand = (
          <HierarchySection
            key="projects-band-utility"
            tier="utility"
            title="Filtrele & İçe Aktar"
            meta={`${filtered.length}/${projects.length}`}
            testId="projects-section-utility"
          >
            <StudioCard tier="utility" padding="sm">
              <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="w-4 h-4 text-[var(--color-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Proje veya konsept ara..."
                    aria-label="Proje ara"
                    className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#F2E8D5]/[0.09] bg-[#120E0B] text-xs text-[#F5F1E8] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]/60"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={importRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      handleImportFile(f);
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    data-testid="projects-import-json-btn"
                    onClick={() => importRef.current?.click()}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#F2E8D5]/[0.10] bg-[#F2E8D5]/[0.04] hover:bg-[#F2E8D5]/[0.09] text-xs font-medium text-[var(--color-ink-secondary)] hover:text-[#F5F1E8] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>JSON İçe Aktar</span>
                  </button>
                </div>
              </div>
            </StudioCard>
          </HierarchySection>
        );

        const map: Record<string, React.ReactNode> = {
          'projects-band-primary': primaryBand,
          'projects-band-secondary': secondaryBand,
          'projects-band-utility': utilityBand,
        };
        return orderedPageBands.map((band) => map[band.id]);
      })()}
    </section>
  );
};
