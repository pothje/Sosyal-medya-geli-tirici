import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Copy, Download, FileCode2, FileImage, FileJson, FileText, Loader2 } from 'lucide-react';
import { PlatformProductionBible, buildPlatformBibleMarkdown } from '../utils/productionBible';
import { StudioProject, buildProjectMarkdownPack } from '../utils/studioEngine';
import type { ProjectExportFormat } from '../utils/projectSheetExport';
import { buildEtsyQuickCopyPack, copyTextReliably, type QuickCopyKind } from '../utils/studioProductivity';
import { StudioCard } from './StudioCard';

interface ProjectExportMenuProps {
  project: StudioProject | null;
  activeBible?: PlatformProductionBible | null;
}

const MENU_WIDTH = 286;
const MENU_ESTIMATED_HEIGHT = 360;

export const ProjectExportMenu: React.FC<ProjectExportMenuProps> = ({ project, activeBible }) => {
  const [open, setOpen] = useState(false);
  const [busyFormat, setBusyFormat] = useState<ProjectExportFormat | 'md' | 'json' | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updateMenuPosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const pad = 12;
    const left = Math.max(pad, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - pad));
    const openUp = window.innerHeight - rect.bottom - pad < MENU_ESTIMATED_HEIGHT && rect.top > MENU_ESTIMATED_HEIGHT;
    setCoords({ top: openUp ? Math.max(pad, rect.top - MENU_ESTIMATED_HEIGHT - 8) : rect.bottom + 8, left });
  }, []);

  useLayoutEffect(() => { if (open) updateMenuPosition(); }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [open, updateMenuPosition]);

  const showNotice = (kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
    if (kind === 'ok') window.setTimeout(() => setFeedback(null), 2600);
  };

  const handleQuickCopy = async (kind: QuickCopyKind, label: string) => {
    if (!project) return;
    const copied = await copyTextReliably(buildEtsyQuickCopyPack(project, kind));
    setOpen(false);
    showNotice(copied ? 'ok' : 'err', copied ? label : 'Pano kopyalama izni alınamadı.');
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExport = async (format: ProjectExportFormat | 'md' | 'json') => {
    if (!project || busyFormat) return;
    setBusyFormat(format);
    setFeedback(null);
    try {
      const exporter = await import('../utils/projectSheetExport');
      if (format === 'json') {
        const json = JSON.stringify({ exportedAt: new Date().toISOString(), project }, null, 2);
        triggerDownload(
          new Blob([json], { type: 'application/json;charset=utf-8' }),
          exporter.buildProjectExportFilename(project, 'pdf').replace(/\.pdf$/, '-yedek.json')
        );
        showNotice('ok', 'JSON yedek indirildi');
      } else if (format === 'md') {
        const md = activeBible ? buildPlatformBibleMarkdown(activeBible) : buildProjectMarkdownPack(project);
        triggerDownload(
          new Blob([md], { type: 'text/markdown;charset=utf-8' }),
          exporter.buildProjectExportFilename(project, 'pdf').replace(/\.pdf$/, activeBible ? `-${activeBible.platformId}-incil.md` : '-paket.md')
        );
        showNotice('ok', 'Markdown indirildi');
      } else if (format === 'pdf') {
        await exporter.exportProjectAsPdf(project);
        showNotice('ok', 'PDF indirildi');
      } else {
        await exporter.exportProjectAsPng(project);
        showNotice('ok', 'PNG indirildi');
      }
      setOpen(false);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Dışa aktarım başarısız.');
    } finally {
      setBusyFormat(null);
    }
  };

  return (
    <div className="relative flex items-center gap-2">
      {feedback && (
        <span role="status" className={`hidden sm:inline-flex items-center gap-1 text-xs font-medium ${feedback.kind === 'ok' ? 'text-[var(--color-ready)]' : 'text-[#F26D6D]'}`}>
          {feedback.kind === 'ok' && <Check className="w-3.5 h-3.5" />}
          {feedback.text}
        </span>
      )}

      <button
        ref={triggerRef} type="button" disabled={!project || busyFormat !== null}
        onClick={() => setOpen((p) => !p)} aria-expanded={open} aria-haspopup="menu"
        data-testid="export-menu-trigger" aria-label="Projeyi kopyala veya PDF, PNG, Markdown, JSON olarak dışa aktar"
        className={`btn-tactile btn-tactile-secondary inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border text-[#F4F4F5] text-[12px] font-medium disabled:opacity-50 whitespace-nowrap cursor-pointer ${
          open
            ? 'border-[var(--color-accent)]/60 bg-[#2A221B]'
            : 'border-[#F2E8D5]/[0.12] bg-[#211B16]/80 hover:bg-[#2B231C] hover:border-[#F2E8D5]/[0.24]'
        }`}
      >
        {busyFormat ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--color-accent)]" /> : <Download className="w-3.5 h-3.5 opacity-75" />}
        <span className="hidden sm:inline">Dışa Aktar</span>
        <span className="sm:hidden">İndir</span>
        <ChevronDown className={`w-3.5 h-3.5 opacity-60 transition-transform duration-100 ease-out ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && project && coords && typeof document !== 'undefined' && createPortal(
        <div ref={menuRef} style={{ position: 'fixed', top: `${coords.top}px`, left: `${coords.left}px`, width: `${MENU_WIDTH}px` }} className="z-[70]">
          <StudioCard variant="elevated" impasto={false} role="menu" testId="export-menu-popover" className="!rounded-[16px] backdrop-blur-md p-1.5 space-y-0.5">
            <div className="px-2.5 py-1.5 border-b border-white/[0.07]">
              <p className="text-[11px] font-medium text-[var(--color-ink-muted)]">Hızlı Pano Kopyala</p>
            </div>
            <button type="button" role="menuitem" data-testid="export-copy-etsy-btn" onClick={() => void handleQuickCopy('etsy_listing', 'Etsy paketi kopyalandı')} className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-white/[0.06] flex items-start gap-2.5 transition-colors cursor-pointer">
              <Copy className="w-4 h-4 text-[var(--color-accent)] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-medium text-[var(--color-ink)]">Etsy Başlık + 13 Etiket Kopyala</p>
                <p className="text-[11px] text-[var(--color-ink-muted)]">Etsy Seller Manager’a doğrudan yapıştır</p>
              </div>
            </button>
            <button type="button" role="menuitem" data-testid="export-copy-prompts-btn" onClick={() => void handleQuickCopy('video_prompts', 'Video promptları kopyalandı')} className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-white/[0.06] flex items-start gap-2.5 transition-colors cursor-pointer">
              <Copy className="w-4 h-4 text-[var(--color-ready)] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-medium text-[var(--color-ink)]">Tüm Video Promptlarını Kopyala</p>
                <p className="text-[11px] text-[var(--color-ink-muted)]">Sahne T2I + I2V + ASMR ses bloğu</p>
              </div>
            </button>

            <div className="px-2.5 py-1.5 mt-1 border-y border-white/[0.07]">
              <p className="text-[11px] font-medium text-[var(--color-ink-muted)]">
                {activeBible ? 'Prodüksiyon İncili İndir' : 'Dosya Olarak İndir'}
              </p>
            </div>
            <button type="button" role="menuitem" onClick={() => void handleExport('md')} className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-white/[0.06] flex items-start gap-2.5 transition-colors cursor-pointer">
              <FileCode2 className="w-4 h-4 text-[var(--color-accent)] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-medium text-[var(--color-ink)]">Markdown (.md) indir</p>
                <p className="text-[11px] text-[var(--color-ink-muted)]">Tüm departman, replik ve promptlar</p>
              </div>
            </button>
            <button type="button" role="menuitem" onClick={() => void handleExport('pdf')} className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-white/[0.06] flex items-start gap-2.5 transition-colors cursor-pointer">
              <FileText className="w-4 h-4 text-[var(--color-ink-secondary)] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-medium text-[var(--color-ink)]">PDF olarak indir</p>
                <p className="text-[11px] text-[var(--color-ink-muted)]">A4 çok sayfalı çekim planı</p>
              </div>
            </button>
            <button type="button" role="menuitem" onClick={() => void handleExport('png')} className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-white/[0.06] flex items-start gap-2.5 transition-colors cursor-pointer">
              <FileImage className="w-4 h-4 text-[var(--color-ready)] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-medium text-[var(--color-ink)]">PNG olarak indir</p>
                <p className="text-[11px] text-[var(--color-ink-muted)]">Tek görsel editoryal pano</p>
              </div>
            </button>
            <button type="button" role="menuitem" data-testid="export-json-btn" onClick={() => void handleExport('json')} className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-white/[0.06] flex items-start gap-2.5 transition-colors cursor-pointer">
              <FileJson className="w-4 h-4 text-[var(--color-ink-secondary)] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-medium text-[var(--color-ink)]">Proje Yedeği (.json) indir</p>
                <p className="text-[11px] text-[var(--color-ink-muted)]">Başka bilgisayara taşı veya arşivle</p>
              </div>
            </button>
          </StudioCard>
        </div>,
        document.body
      )}
    </div>
  );
};
