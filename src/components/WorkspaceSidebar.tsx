import React, { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  ChevronDown,
  Clapperboard,
  Compass,
  FolderKanban,
  Plus,
  Radar,
  Rocket,
  Scissors,
  Search,
  Settings,
  X,
} from 'lucide-react';
import type { StudioProject } from '../utils/studioEngine';
import {
  PROJECT_STAGES,
  STORE_SECTIONS,
  type ProjectStageId,
  type StoreSectionId,
  type WorkspaceRoute,
} from '../utils/workspaceArchitecture';
import { resolveProductPhotoSrc } from './StudioHubView';

import type { NextBestAction, StageProgressStatus } from '../utils/pipelineContinuity';

interface WorkspaceSidebarProps {
  route: WorkspaceRoute;
  projects: StudioProject[];
  activeProject: StudioProject | null;
  overallPercent: number;
  nextAction: NextBestAction | null;
  stageStatusById: Record<ProjectStageId, StageProgressStatus>;
  designMetric: string;
  productionMetric: string;
  postMetric: string;
  publishMetric: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectStoreSection: (section: StoreSectionId) => void;
  onSelectProjectStage: (stage: ProjectStageId) => void;
  onSelectProject: (projectId: string) => void;
  onExecuteNextAction: (action: NextBestAction) => void;
  onCreateProject: () => void;
  onOpenCommandPalette: () => void;
  onOpenSettings: () => void;
}

const STORE_ICONS: Record<StoreSectionId, React.ComponentType<{ className?: string }>> = {
  projects: FolderKanban,
  radar: Radar,
  system: BarChart3,
};

const STAGE_ICONS: Record<ProjectStageId, React.ComponentType<{ className?: string }>> = {
  design: Compass,
  production: Clapperboard,
  post: Scissors,
  publish: Rocket,
};

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  route,
  projects,
  activeProject,
  overallPercent,
  nextAction,
  stageStatusById,
  designMetric,
  productionMetric,
  postMetric,
  publishMetric,
  mobileOpen,
  onCloseMobile,
  onSelectStoreSection,
  onSelectProjectStage,
  onSelectProject,
  onExecuteNextAction,
  onCreateProject,
  onOpenCommandPalette,
  onOpenSettings,
}) => {
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const stageMetricById: Record<ProjectStageId, string> = {
    design: designMetric,
    production: productionMetric,
    post: postMetric,
    publish: publishMetric,
  };

  const activePhoto = resolveProductPhotoSrc(activeProject?.productPhoto?.url);

  const handleStoreClick = (id: StoreSectionId) => {
    setSwitcherOpen(false);
    onSelectStoreSection(id);
    onCloseMobile();
  };

  const handleStageClick = (id: ProjectStageId) => {
    setSwitcherOpen(false);
    onSelectProjectStage(id);
    onCloseMobile();
  };

  const handlePickProject = (projectId: string) => {
    setSwitcherOpen(false);
    onSelectProject(projectId);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0C0C0F] border-r border-white/[0.06] text-[var(--color-ink)] select-none">
      {/* Brand Header */}
      <div className="h-13 shrink-0 px-4 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => handleStageClick('design')}
          className="font-display text-[15px] font-semibold tracking-tight text-[#F4F4F5] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
        >
          ParçaStrateji
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Menüyü kapat"
          className="lg:hidden w-8 h-8 rounded-lg inline-flex items-center justify-center text-[var(--color-ink-muted)] hover:text-[#F4F4F5] hover:bg-white/[0.06] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Main Scrollable Navigation */}
      <nav aria-label="Ana stüdyo navigasyonu" className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-6">
        {/* LEVEL 1: ACTIVE PROJECT PIPELINE */}
        <div className="space-y-2.5">
          <div className="px-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--color-ink-muted)]">
              Aktif Proje
            </span>
            <button
              type="button"
              onClick={() => {
                setSwitcherOpen(false);
                onCloseMobile();
                onCreateProject();
              }}
              aria-label="Yeni proje ekle"
              title="Yeni proje ekle"
              className="text-[11px] font-medium text-[var(--color-ink-muted)] hover:text-[#F4F4F5] inline-flex items-center gap-0.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Yeni</span>
            </button>
          </div>

          {/* Inline Active Project Switcher */}
          <div className="relative">
            <button
              type="button"
              data-testid="sidebar-project-switcher"
              aria-expanded={switcherOpen}
              onClick={() => setSwitcherOpen((v) => !v)}
              className="w-full rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.06] px-2.5 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
            >
              {activePhoto ? (
                <img
                  src={activePhoto}
                  alt={activeProject?.title ?? 'Proje'}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-lg object-cover shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded-lg bg-white/[0.06] flex items-center justify-center text-xs font-semibold text-[var(--color-accent)] shrink-0">
                  {(activeProject?.title ?? 'P').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-medium text-[#F4F4F5] truncate leading-tight">
                  {activeProject?.title || 'Proje Seçilmedi'}
                </div>
                <div className="mt-1 flex items-center gap-2">
                  {activeProject ? (
                    <>
                      <div className="flex-1 h-1 rounded-full bg-white/[0.08] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--color-accent)] transition-all duration-300"
                          style={{ width: `${overallPercent}%` }}
                        />
                      </div>
                      <span className="font-mono text-[10.5px] text-[var(--color-ink-muted)] tabular-nums shrink-0">
                        %{overallPercent}
                      </span>
                    </>
                  ) : (
                    <span className="font-mono text-[10.5px] text-[var(--color-ink-muted)] tabular-nums">
                      {projects.length} proje
                    </span>
                  )}
                </div>
              </div>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--color-ink-muted)] shrink-0 transition-transform ${
                  switcherOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {/* Single Calm Next-Step Action (Replaces redundant top banners across every page) */}
            {activeProject && nextAction && !switcherOpen && (
              <button
                type="button"
                data-testid="sidebar-next-action-btn"
                onClick={() => {
                  onCloseMobile();
                  onExecuteNextAction(nextAction);
                }}
                title={nextAction.reason}
                className="mt-1.5 w-full rounded-lg px-2.5 py-1.5 bg-[var(--color-accent)]/[0.10] hover:bg-[var(--color-accent)]/[0.18] border border-[var(--color-accent)]/25 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
              >
                <span className="text-[11px] font-medium text-[var(--color-accent-strong)] truncate">
                  Sıradaki: {nextAction.label}
                </span>
                <ArrowRight className="w-3 h-3 text-[var(--color-accent)] shrink-0" />
              </button>
            )}

            {switcherOpen && (
              <div
                data-testid="sidebar-project-dropdown"
                className="mt-1.5 rounded-xl border border-white/[0.08] bg-[#141418] p-1.5 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.85)] space-y-0.5"
              >
                <div className="max-h-48 overflow-y-auto space-y-0.5">
                  {projects.map((p) => {
                    const isCurrent = p.id === activeProject?.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handlePickProject(p.id)}
                        className={`w-full rounded-lg px-2.5 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-white/[0.08] text-[#F4F4F5] font-medium'
                            : 'text-[var(--color-ink-secondary)] hover:bg-white/[0.05] hover:text-[#F4F4F5]'
                        }`}
                      >
                        <span className="truncate">{p.title}</span>
                        {isCurrent && <Check className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                <div className="pt-1 mt-1 border-t border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => handleStoreClick('projects')}
                    className="w-full rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium text-[var(--color-accent)] hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    Tüm Projeler →
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 4 Ordered Production Pipeline Stages */}
          {activeProject && (
            <div role="group" aria-label="Proje üretim aşamaları" className="pt-1 space-y-0.5">
              {PROJECT_STAGES.map((stage) => {
                const stageId = stage.id as ProjectStageId;
                const Icon = STAGE_ICONS[stageId];
                const isActive = route.scope === 'project' && route.projectStage === stageId;
                const stageStatus = stageStatusById[stageId];
                const isDone = stageStatus === 'completed';
                const metric = stageMetricById[stageId];

                return (
                  <button
                    key={stageId}
                    type="button"
                    data-testid={`nav-stage-${stageId}`}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => handleStageClick(stageId)}
                    className={`w-full h-9 px-2.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-white/[0.08] text-[#F4F4F5] font-medium'
                        : 'text-[var(--color-ink-secondary)] hover:text-[#F4F4F5] hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive
                            ? 'text-[var(--color-accent)]'
                            : isDone
                              ? 'text-[var(--color-ready)]/85'
                              : 'text-[var(--color-ink-muted)]'
                        }`}
                      />
                      <span className="text-[13px] truncate">{stage.label}</span>
                    </span>
                    <span
                      className={`font-mono text-[11px] tabular-nums shrink-0 ${
                        isDone ? 'text-[var(--color-ready)]' : 'text-[var(--color-ink-muted)]'
                      }`}
                    >
                      {metric}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* LEVEL 2: GLOBAL STUDIO & SYSTEM */}
        <div className="space-y-1.5 pt-4 border-t border-white/[0.05]">
          <div className="px-2 text-[11px] font-medium text-[var(--color-ink-muted)]">
            Stüdyo
          </div>
          <div role="group" aria-label="Stüdyo geneli" className="space-y-0.5">
            {STORE_SECTIONS.map((sec) => {
              const secId = sec.id as StoreSectionId;
              const Icon = STORE_ICONS[secId];
              const isActive = route.scope === 'store' && route.storeSection === secId;

              return (
                <button
                  key={secId}
                  type="button"
                  data-testid={`nav-store-${secId}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleStoreClick(secId)}
                  className={`w-full h-9 px-2.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-white/[0.08] text-[#F4F4F5] font-medium'
                      : 'text-[var(--color-ink-secondary)] hover:text-[#F4F4F5] hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-[var(--color-accent)]' : 'text-[var(--color-ink-muted)]'
                      }`}
                    />
                    <span className="text-[13px] truncate">{sec.label}</span>
                  </span>
                  {secId === 'projects' && (
                    <span className="font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums shrink-0">
                      {projects.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Quiet Bottom Utilities */}
      <div className="shrink-0 p-3 border-t border-white/[0.05] space-y-0.5">
        <button
          type="button"
          data-testid="sidebar-command-btn"
          onClick={() => {
            onCloseMobile();
            onOpenCommandPalette();
          }}
          className="w-full h-8 px-2.5 rounded-lg flex items-center justify-between gap-2 text-xs text-[var(--color-ink-secondary)] hover:text-[#F4F4F5] hover:bg-white/[0.04] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
            <span>Hızlı Ara</span>
          </span>
          <span className="font-mono text-[10.5px] text-[var(--color-ink-muted)]">⌘K</span>
        </button>

        <button
          type="button"
          data-testid="topbar-settings-btn"
          onClick={() => {
            onCloseMobile();
            onOpenSettings();
          }}
          className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2 text-xs text-[var(--color-ink-secondary)] hover:text-[#F4F4F5] hover:bg-white/[0.04] transition-colors cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
          <span>Ayarlar</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside
        data-testid="workspace-sidebar"
        aria-label="Stüdyo kenar menüsü"
        className="hidden lg:block w-[236px] shrink-0 h-full"
      >
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Stüdyo menüsü"
          data-testid="workspace-mobile-sidebar"
          className="fixed inset-0 z-[90] lg:hidden flex"
        >
          <div
            onClick={onCloseMobile}
            aria-hidden="true"
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
          />
          <div className="relative z-10 w-[264px] max-w-[84vw] h-full shadow-[20px_0_48px_-12px_rgba(0,0,0,0.9)]">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};
