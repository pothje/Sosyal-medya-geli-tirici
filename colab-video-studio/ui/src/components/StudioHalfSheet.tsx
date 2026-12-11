import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type HalfSheetTab = {
  id: string;
  label: string;
  badge?: string | number;
  icon?: ReactNode;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  tabs?: HalfSheetTab[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  headerRight?: ReactNode;
  footer?: ReactNode;
  widthClass?: string;
  /** Default docks cleanly beside the 356px right inspector on wide screens so BOTH center stage AND inspector context feel natural, or right-3 when standalone */
  dockBesideInspector?: boolean;
  children: ReactNode;
};

/**
 * StudioHalfSheet ("Yarım Sekme")
 * Merkez sahnedeki fotoğraf / videoyu karartmadan sağ taraftan ipeksi bir yaylanmayla açılan,
 * kayan sekme göstergeli (sliding pill) modern stüdyo çekmecesi.
 */
export function StudioHalfSheet({
  open,
  onOpenChange,
  title,
  subtitle,
  icon,
  tabs,
  activeTab,
  onTabChange,
  headerRight,
  footer,
  widthClass = "w-[min(480px,calc(100vw-24px))]",
  dockBesideInspector = true,
  children,
}: Props) {
  const navRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useLayoutEffect(() => {
    if (!open || !tabs?.length || !activeTab) {
      setPill(null);
      return;
    }
    const update = () => {
      const btn = tabRefs.current[activeTab];
      const nav = navRef.current;
      if (!btn || !nav) return;
      setPill({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
      });
    };
    update();
    const t = window.setTimeout(update, 40);
    window.addEventListener("resize", update);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", update);
    };
  }, [open, tabs, activeTab]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-40 pointer-events-none">
      {/* Hafif tıklama yakalayıcı katman: merkez görseli ASLA karartmaz, dışarı tıklayınca yarım sekmeyi kapatır */}
      <div
        aria-hidden="true"
        onClick={() => onOpenChange(false)}
        className="pointer-events-auto absolute inset-0 bg-black/15 transition-opacity"
      />

      <section
        role="dialog"
        aria-modal="false"
        aria-label={title}
        className={cn(
          "studio-halfsheet-enter pointer-events-auto absolute top-14 bottom-9 flex flex-col overflow-hidden rounded-2xl border border-white/[0.13] bg-popover/96 text-popover-foreground shadow-[0_28px_72px_rgba(0,0,0,0.88),0_0_0_1px_rgba(255,255,255,0.04),inset_0_1px_0_rgba(255,255,255,0.1)] backdrop-blur-2xl",
          dockBesideInspector ? "right-3 xl:right-[358px]" : "right-3",
          widthClass,
        )}
      >
        {/* Başlık */}
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border/80 bg-sidebar/75 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && (
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-card text-foreground shadow-sm">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold tracking-tight text-foreground">{title}</h3>
              {subtitle && <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {headerRight}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Yarım sekmeyi kapat"
              title="Kapat (Esc)"
              onClick={() => onOpenChange(false)}
            >
              <X className="size-3.5" />
            </Button>
          </div>
        </header>

        {/* Kayan Hap (Sliding Pill) Sekme Çubuğu */}
        {tabs && tabs.length > 0 && onTabChange && (
          <div className="shrink-0 border-b border-white/[0.08] bg-sidebar/55 px-3 py-2">
            <div
              ref={navRef}
              role="tablist"
              className="relative flex items-center gap-0.5 overflow-x-auto rounded-xl border border-white/[0.08] bg-black/45 p-1 shadow-[inset_0_1px_3px_rgba(0,0,0,0.55)] [scrollbar-width:none]"
            >
              {pill && (
                <span
                  aria-hidden="true"
                  style={{
                    transform: `translate3d(${pill.left}px, 0, 0)`,
                    width: `${pill.width}px`,
                  }}
                  className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg border border-white/[0.15] bg-gradient-to-b from-white/[0.15] to-white/[0.07] shadow-[0_2px_8px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.18)] transition-[transform,width] duration-240 ease-[cubic-bezier(0.22,1,0.36,1)]"
                />
              )}
              {tabs.map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    ref={(el) => {
                      tabRefs.current[t.id] = el;
                    }}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => onTabChange(t.id)}
                    className={cn(
                      "relative z-10 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-colors",
                      active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t.icon}
                    <span>{t.label}</span>
                    {t.badge !== undefined && (
                      <span
                        className={cn(
                          "rounded-md px-1.5 py-0 font-mono text-[10px] tabular-nums",
                          active
                            ? "bg-white/[0.14] text-foreground"
                            : "bg-white/[0.06] text-muted-foreground",
                        )}
                      >
                        {t.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* İçerik */}
        <div key={activeTab || "body"} className="studio-view-enter min-h-0 flex-1 overflow-y-auto p-3.5">
          {children}
        </div>

        {/* Sabit Alt Çubuk */}
        {footer && (
          <footer className="shrink-0 border-t border-border/80 bg-sidebar/80 px-4 py-2.5">
            {footer}
          </footer>
        )}
      </section>
    </div>,
    document.body,
  );
}
