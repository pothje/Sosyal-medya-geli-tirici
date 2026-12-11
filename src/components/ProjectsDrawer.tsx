import React, { useMemo, useRef, useState } from 'react';
import { Copy, Image as ImageIcon, Loader2, Plus, Search, Trash2, Upload } from 'lucide-react';
import { StudioProject } from '../utils/studioEngine';
import { parseImportedProjectJson } from '../utils/studioProductivity';
import { ImpastoTabBackdrop } from './ImpastoSurface';
import { getImpastoTabPreset, getImpastoTabSurfaceClass } from '../utils/impastoTabStyles';
import { StudioModal } from './StudioModal';
import { resolveProductPhotoSrc } from './StudioHubView';

interface ProjectsDrawerProps {
  open: boolean;
  projects: StudioProject[];
  activeProjectId: string | null;
  onClose: () => void;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  onDuplicateProject?: (id: string) => Promise<void>;
  onImportProjectJson?: (payload: Record<string, unknown>) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
}

export const ProjectsDrawer: React.FC<ProjectsDrawerProps> = ({
  open, projects, activeProjectId, onClose, onSelectProject,
  onCreateProject, onDuplicateProject, onImportProjectJson, onDeleteProject,
}) => {
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.title.toLowerCase().includes(q) || p.id.toLowerCase().includes(q) || p.concept.toLowerCase().includes(q));
  }, [projects, query]);

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteProject(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleDuplicate = async (id: string) => {
    if (!onDuplicateProject) return;
    setDuplicatingId(id);
    try {
      await onDuplicateProject(id);
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleImportFile = (file: File | undefined) => {
    if (!file || !onImportProjectJson) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const parsed = parseImportedProjectJson(String(reader.result ?? ''));
      if (!parsed.ok) return setImportError(parsed.error);
      await onImportProjectJson(parsed.payload);
      onClose();
    };
    reader.readAsText(file);
  };

  return (
    <StudioModal
      open={open} onClose={onClose} mode="drawer" side="left" size="md" frameless
      impastoThickness="medium" impastoClassName="opacity-[0.82]" ariaLabel="Kayıtlı Projeler"
      testId="projects-slide-drawer" closeAriaLabel="Projeler çekmecesini kapat"
      panelClassName="max-w-md" kicker="Stüdyo Arşivi" title={`Projeler (${projects.length})`}
      subHeader={
        <div className="p-4 border-b border-[var(--color-rule)] space-y-2">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--color-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Proje ara..." aria-label="Proje ara"
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[var(--color-rule-strong)] bg-[var(--color-surface-subtle)] text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)] focus:outline-none focus:border-[var(--color-accent)]"
              />
            </div>
            {onImportProjectJson && (
              <>
                <input ref={importRef} type="file" accept="application/json,.json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; handleImportFile(f); }} className="hidden" />
                <button
                  type="button" onClick={() => importRef.current?.click()}
                  title="JSON proje yedeği içe aktar" aria-label="JSON proje yedeği içe aktar"
                  data-testid="projects-import-json-btn"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--color-rule-strong)] bg-[var(--color-surface)] hover:border-[var(--color-accent)] text-[var(--color-ink-secondary)] hover:text-[#F3F1EC] transition-colors shrink-0 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <button
              type="button" onClick={() => { onClose(); onCreateProject(); }}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#120F0C] text-xs font-semibold transition-colors shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />Yeni
            </button>
          </div>
          {importError && <p role="alert" className="text-[11px] text-[#FCA5A5]">{importError}</p>}
        </div>
      }
      bodyClassName="impasto-tab-group p-3 space-y-2"
    >
      {filtered.length === 0 ? (
        <div className="py-12 text-center text-xs text-[var(--color-ink-muted)]">Aramanızla eşleşen proje bulunamadı.</div>
      ) : (
        filtered.map((project, idx) => {
          const isActive = project.id === activeProjectId;
          const photoSrc = resolveProductPhotoSrc(project.productPhoto?.url);
          const platformCount = Object.keys(project.platformBlueprints ?? {}).length;
          const preset = getImpastoTabPreset(idx);

          return (
            <div
              key={project.id} data-testid={`project-archive-tab-${idx}`} data-active={isActive ? 'true' : 'false'}
              className={`group rounded-xl border p-3 ${getImpastoTabSurfaceClass({ isSelected: isActive, variant: 'card' })}`}
            >
              <ImpastoTabBackdrop deskId={`proj-${project.id}`} maskClass={preset.maskClass} cropClass={preset.cropClass} pigmentHex={preset.pigmentHex} isSelected={isActive} density="compact" />
              <div className="relative z-10 flex items-start gap-3">
                {photoSrc ? (
                  <img src={photoSrc} alt={project.title} referrerPolicy="no-referrer" className="impasto-tab-chroma w-12 h-12 rounded-lg object-cover border border-[var(--color-rule)] shrink-0" />
                ) : (
                  <div className="w-12 h-12 rounded-lg border border-[var(--color-rule)] bg-[var(--color-surface)] flex items-center justify-center shrink-0">
                    <ImageIcon className="w-4 h-4 text-[var(--color-ink-muted)]" />
                  </div>
                )}

                <button type="button" onClick={() => { onSelectProject(project.id); onClose(); }} className="flex-1 min-w-0 text-left cursor-pointer">
                  <div className="flex items-center gap-2 text-[11px] font-mono">
                    <span className="impasto-tab-chroma text-[var(--color-accent)] font-semibold">{project.id}</span>
                    <span className="text-[var(--color-ink-muted)] tabular-nums">{platformCount}/6 platform</span>
                    {(project.etsySeo?.tags.length ?? 0) > 0 && (
                      <span className="text-[var(--color-ready)] tabular-nums">· {project.etsySeo?.tags.length} etiket</span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-[var(--color-ink)] truncate mt-0.5">{project.title}</p>
                  <p className="text-[11px] font-mono text-[var(--color-ink-muted)] tabular-nums mt-1">
                    {project.productPhoto ? 'Fotoğraf bağlı' : 'Fotoğraf yok'}
                    {(project.trendTips?.length ?? 0) > 0 ? ` · ${project.trendTips?.length} trend` : ''}
                  </p>
                </button>

                <div className="shrink-0 flex items-center gap-0.5">
                  {onDuplicateProject && (
                    <button
                      type="button" disabled={duplicatingId === project.id}
                      onClick={() => void handleDuplicate(project.id)}
                      data-testid={`project-duplicate-btn-${idx}`}
                      title={`'${project.title}' projesini kopyala`} aria-label={`'${project.title}' projesini kopyala`}
                      className="p-1.5 rounded text-[var(--color-ink-muted)] hover:text-[var(--color-accent)] hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {duplicatingId === project.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  )}

                  {projects.length > 1 && (
                    confirmDeleteId === project.id ? (
                      <div className="flex items-center gap-1">
                        <button type="button" disabled={deletingId === project.id} onClick={() => void handleConfirmDelete(project.id)} className="px-2 py-1 rounded bg-red-600 text-white text-[11px] font-semibold cursor-pointer">Sil</button>
                        <button type="button" onClick={() => setConfirmDeleteId(null)} className="px-2 py-1 rounded border border-[var(--color-rule-strong)] text-[11px] text-[var(--color-ink)] cursor-pointer">Vazgeç</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setConfirmDeleteId(project.id)} aria-label={`'${project.title}' projesini sil`} className="p-1.5 rounded text-[var(--color-ink-muted)] hover:text-[#F26D6D] hover:bg-[#F26D6D]/15 transition-colors cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          );
        })
      )}
    </StudioModal>
  );
};
