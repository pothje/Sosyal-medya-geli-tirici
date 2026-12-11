import React from 'react';
import { Plus } from 'lucide-react';

interface TopBarProps {
  projectCount: number;
  creatingProject: boolean;
  hasActivePlatform: boolean;
  labActive?: boolean;
  activeFindingsCount?: number;
  onGoHub: () => void;
  onOpenProjects: () => void;
  onOpenDirector: () => void;
  onOpenLab: () => void;
  onCreateProject: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectCount,
  creatingProject,
  hasActivePlatform,
  labActive = false,
  activeFindingsCount = 0,
  onGoHub,
  onOpenProjects,
  onOpenDirector,
  onOpenLab,
  onCreateProject,
}) => {
  const navItems: Array<{
    id: string;
    active: boolean;
    onClick: () => void;
    extraClass: string;
    testId: string;
    content: React.ReactNode;
  }> = [
    {
      id: 'studio',
      active: !hasActivePlatform && !labActive,
      onClick: onGoHub,
      extraClass: 'hidden sm:inline-flex',
      testId: 'topbar-tab-studio',
      content: <span>Stüdyo</span>,
    },
    {
      id: 'projects',
      active: false,
      onClick: onOpenProjects,
      extraClass: 'inline-flex tabular-nums',
      testId: 'topbar-tab-projects',
      content: (
        <span>
          Projeler{' '}
          <span className="hidden sm:inline text-[var(--color-ink-muted)]">
            ({projectCount})
          </span>
        </span>
      ),
    },
    {
      id: 'director',
      active: false,
      onClick: onOpenDirector,
      extraClass: 'inline-flex',
      testId: 'topbar-tab-director',
      content: <span>Yönetmen</span>,
    },
    {
      id: 'lab',
      active: labActive,
      onClick: onOpenLab,
      extraClass: 'inline-flex tabular-nums',
      testId: 'topbar-tab-lab',
      content: (
        <span>
          <span className="hidden sm:inline">Deney Lab</span>
          <span className="sm:hidden">Lab</span>
          {activeFindingsCount > 0 && (
            <span className="hidden sm:inline text-[var(--color-ink-muted)]">
              {' '}
              ({activeFindingsCount})
            </span>
          )}
        </span>
      ),
    },
  ];

  return (
    <header className="relative h-14 shrink-0 bg-[var(--color-shell)] border-b border-white/[0.06] px-3.5 sm:px-6 lg:px-7 flex items-center justify-between gap-3 sm:gap-6 z-50">
      {/* Zone 1: Minimalist Brand Wordmark */}
      <button
        type="button"
        onClick={onGoHub}
        className="btn-tactile btn-tactile-ghost font-display text-base sm:text-[19px] font-semibold tracking-tight text-[#F3F1EC] hover:text-[var(--color-accent)] whitespace-nowrap shrink-0 cursor-pointer"
      >
        ParçaStrateji
      </button>

      {/* Zone 2: Serene Single-Line Navigation (4 Clean Studio Links) */}
      <nav
        aria-label="Stüdyo gezinme"
        data-testid="topbar-nav-tabs"
        className="flex items-center gap-4 sm:gap-7 lg:gap-9 overflow-x-auto no-scrollbar"
      >
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={item.testId}
            data-active={item.active ? 'true' : 'false'}
            onClick={item.onClick}
            className={`${item.extraClass} group btn-tactile btn-tactile-ghost relative items-center h-14 text-[12.5px] sm:text-[13px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              item.active
                ? 'text-[#F3F1EC]'
                : 'text-[var(--color-ink-secondary)] hover:text-[#F3F1EC]'
            }`}
          >
            {item.content}
            <span
              aria-hidden="true"
              className={`absolute inset-x-0 bottom-0 h-[2px] rounded-full origin-center transition-[transform,opacity,background-color] duration-100 ease-out ${
                item.active
                  ? 'bg-[var(--color-accent)] opacity-100 scale-x-100'
                  : 'bg-[#F2E8D5]/45 opacity-0 scale-x-50 group-hover:opacity-100 group-hover:scale-x-100'
              }`}
            />
          </button>
        ))}
      </nav>

      {/* Zone 3: Single Primary Action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          disabled={creatingProject}
          onClick={onCreateProject}
          data-testid="topbar-new-project-btn"
          className="btn-tactile btn-tactile-primary inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-1.5 rounded-[10px] bg-[#F3F1EC] hover:bg-[var(--color-accent)] text-[#0E0B09] text-xs font-semibold disabled:opacity-55 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Yeni Proje</span>
          <span className="sm:hidden">Yeni</span>
        </button>
      </div>
    </header>
  );
};
