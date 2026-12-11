import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Command, Copy, CornerDownLeft, FolderOpen, Layers, LayoutGrid, Search, Sparkles, Wrench, X,
} from 'lucide-react';
import type { StudioProject } from '../utils/studioEngine';
import {
  type CommandPaletteItem,
  buildCommandPaletteItems,
  filterCommandPaletteItems,
} from '../utils/studioProductivity';

interface CommandPaletteModalProps {
  open: boolean;
  projects: StudioProject[];
  activeProject: StudioProject | null;
  onClose: () => void;
  onExecute: (commandId: string) => void;
}

const GROUP_ICON: Record<CommandPaletteItem['group'], React.FC<{ className?: string }>> = {
  copy: Copy,
  module: LayoutGrid,
  tool: Wrench,
  platform: Sparkles,
  desk: Layers,
  project: FolderOpen,
};

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open, projects, activeProject, onClose, onExecute,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const allItems = useMemo(
    () => buildCommandPaletteItems({ projects, activeProject }),
    [projects, activeProject]
  );

  const filtered = useMemo(
    () => filterCommandPaletteItems(allItems, query),
    [allItems, query]
  );

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault();
        onExecute(filtered[selectedIndex].id);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, selectedIndex, onClose, onExecute]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-cmd-idx="${selectedIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!open) return null;

  const grouped: Array<{ groupLabel: string; group: CommandPaletteItem['group']; items: Array<{ item: CommandPaletteItem; globalIdx: number }> }> = [];
  filtered.forEach((item, globalIdx) => {
    const existing = grouped.find((g) => g.group === item.group);
    if (existing) existing.items.push({ item, globalIdx });
    else grouped.push({ group: item.group, groupLabel: item.groupLabel, items: [{ item, globalIdx }] });
  });

  return (
    <div
      data-testid="command-palette-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="fixed inset-0 z-[110] bg-black/72 backdrop-blur-sm flex items-start justify-center pt-[10vh] px-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Stüdyo Komut Merkezi"
        data-testid="command-palette-modal"
        className="w-full max-w-xl rounded-2xl border border-white/[0.12] bg-[#1C1713] shadow-[0_32px_70px_-16px_rgba(0,0,0,0.9)] overflow-hidden flex flex-col max-h-[72vh]"
      >
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center gap-3">
          <Search className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Modül, proje, platform, uzman veya kopyalama komutu ara…"
            aria-label="Komut ara"
            data-testid="command-palette-input"
            className="flex-1 bg-transparent text-sm text-[#F3F1EC] placeholder:text-[var(--color-ink-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Komut merkezini kapat"
            data-testid="command-palette-close"
            className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--color-ink-muted)] hover:text-[#F3F1EC] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div ref={listRef} className="flex-1 overflow-y-auto py-2 px-2 space-y-3">
          {grouped.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--color-ink-muted)]">
              “{query}” ile eşleşen komut veya proje bulunamadı.
            </div>
          ) : (
            grouped.map((section) => {
              const Icon = GROUP_ICON[section.group];
              return (
                <div key={section.group} className="space-y-1">
                  <p className="px-2.5 pt-1 text-[11px] font-medium text-[var(--color-ink-muted)]">
                    {section.groupLabel}
                  </p>
                  {section.items.map(({ item, globalIdx }) => {
                    const active = globalIdx === selectedIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-cmd-idx={globalIdx}
                        data-testid={`cmd-item-${item.id}`}
                        onMouseEnter={() => setSelectedIndex(globalIdx)}
                        onClick={() => { onExecute(item.id); onClose(); }}
                        className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          active
                            ? 'bg-white/[0.09] text-[#F3F1EC]'
                            : 'text-[var(--color-ink-secondary)] hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[var(--color-accent)]' : 'text-[var(--color-ink-muted)]'}`} />
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-[#F3F1EC] truncate">{item.title}</p>
                            <p className="text-[11px] text-[var(--color-ink-muted)] truncate">{item.subtitle}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {item.shortcut && (
                            <span className="font-mono text-[10.5px] text-[var(--color-ink-muted)] tabular-nums">
                              {item.shortcut}
                            </span>
                          )}
                          {active && <CornerDownLeft className="w-3.5 h-3.5 text-[var(--color-accent)]" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-white/[0.08] bg-[#120F0C] flex items-center justify-between gap-3 text-[11px] text-[var(--color-ink-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <Command className="w-3 h-3 text-[var(--color-accent)]" />
            <span>↑↓ Gezin · Enter Çalıştır · Esc Kapat</span>
          </span>
          <span className="font-mono tabular-nums">{filtered.length} komut</span>
        </div>
      </div>
    </div>
  );
};
