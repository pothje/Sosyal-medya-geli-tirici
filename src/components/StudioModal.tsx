import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import {
  ImpastoBorderFrame,
  ImpastoOrganicOverlay,
  useImpastoLightTracker,
  type ImpastoBorderThickness,
} from './ImpastoSurface';
import { SlideDrawer } from './SlideDrawer';
import {
  resolveStudioModalStyle,
  type StudioModalMode,
  type StudioModalSide,
  type StudioModalSize,
} from '../utils/studioSurfaceStyles';

export interface StudioModalProps {
  open: boolean;
  onClose: () => void;
  mode?: StudioModalMode;
  side?: StudioModalSide;
  size?: StudioModalSize;
  ariaLabel: string;
  ariaModal?: boolean;
  passThroughBackdrop?: boolean;
  frameless?: boolean;
  usePortal?: boolean;
  testId?: string;
  panelTestId?: string;
  zIndexClass?: string;
  panelClassName?: string;
  headerClassName?: string;
  bodyClassName?: string;
  footerClassName?: string;
  impastoThickness?: ImpastoBorderThickness;
  impastoClassName?: string;
  topBloom?: boolean;
  /** Standardized header props (omit title & headerContent to render custom layout via children + rawBody) */
  kicker?: React.ReactNode;
  icon?: React.ReactNode;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  headerContent?: React.ReactNode;
  hideCloseButton?: boolean;
  closeTestId?: string;
  closeAriaLabel?: string;
  /** Optional sticky sub-header slot (tabs, search bars, template shelf) */
  subHeader?: React.ReactNode;
  /** Optional sticky footer slot */
  footer?: React.ReactNode;
  /** When true, children are rendered directly inside the flex-col panel without an extra scroll wrapper */
  rawBody?: boolean;
  children: React.ReactNode;
}

/**
 * Centralized Nocturne Atelier dialog wrapper unifying centered modals and slide-over drawers
 * with consistent impasto border framing, directional impasto edge seams, pointer light tracking,
 * Escape-key handling, and calibrated deep gallery shadows.
 */
export const StudioModal: React.FC<StudioModalProps> = ({
  open,
  onClose,
  mode = 'modal',
  side = 'right',
  size = 'lg',
  ariaLabel,
  ariaModal = true,
  passThroughBackdrop = false,
  frameless = false,
  usePortal = true,
  testId,
  panelTestId,
  zIndexClass,
  panelClassName = '',
  headerClassName = '',
  bodyClassName = '',
  footerClassName = '',
  impastoThickness,
  impastoClassName = '',
  topBloom = false,
  kicker,
  icon,
  title,
  subtitle,
  headerActions,
  headerContent,
  hideCloseButton = false,
  closeTestId,
  closeAriaLabel = 'Kapat',
  subHeader,
  footer,
  rawBody = false,
  children,
}) => {
  const lightTracker = useImpastoLightTracker<HTMLElement>();
  const spec = resolveStudioModalStyle({ mode, side, size });
  const resolvedZIndex = zIndexClass ?? spec.zIndexClass;
  const resolvedThickness = impastoThickness ?? spec.impastoThickness;

  // Modal Escape handling (SlideDrawer manages its own Escape listener for drawer mode)
  useEffect(() => {
    if (!open || mode === 'drawer') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, mode, onClose]);

  const hasStandardHeader = Boolean(title || headerContent);

  const renderChromeContent = () => (
    <>
      <ImpastoBorderFrame
        thickness={resolvedThickness}
        variant="organic"
        className={`z-30 ${spec.impastoOpacityClass} ${impastoClassName}`.trim()}
      />

      {mode === 'drawer' && side === 'left' && (
        <ImpastoOrganicOverlay
          placement="drawer-edge-right"
          className="z-20 opacity-[0.80]"
        />
      )}
      {mode === 'drawer' && side === 'right' && (
        <ImpastoOrganicOverlay
          placement="drawer-edge"
          className="z-20 opacity-[0.80]"
        />
      )}
      {mode === 'drawer' && side === 'responsive-director' && (
        <>
          <ImpastoOrganicOverlay
            placement="drawer-edge-right"
            className="z-20 opacity-[0.78] lg:hidden"
          />
          <ImpastoOrganicOverlay
            placement="drawer-edge"
            className="z-20 opacity-[0.78] hidden lg:block"
          />
        </>
      )}

      {topBloom && (
        <ImpastoOrganicOverlay
          placement="corner-bloom"
          className="z-20 opacity-[0.38]"
        />
      )}

      {hasStandardHeader && (
        <header
          className={`relative shrink-0 px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 ${headerClassName}`.trim()}
        >
          <ImpastoOrganicOverlay placement="header-seam" className="opacity-[0.28]" />
          {headerContent ? (
            <div className="relative z-10 flex-1 min-w-0 flex items-center justify-between gap-3">
              {headerContent}
            </div>
          ) : (
            <div className="relative z-10 min-w-0 flex items-start gap-2.5">
              {icon && <div className="shrink-0 mt-0.5">{icon}</div>}
              <div className="min-w-0">
                {kicker && (
                  <div className="text-[11px] font-medium text-[var(--color-accent)] leading-tight">
                    {kicker}
                  </div>
                )}
                {title && (
                  <h2 className="font-display text-base sm:text-[17px] font-semibold text-[#F3F1EC] leading-snug truncate">
                    {title}
                  </h2>
                )}
                {subtitle && (
                  <p className="text-[11.5px] text-[var(--color-ink-muted)] mt-0.5 leading-snug">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="relative z-10 flex items-center gap-2 shrink-0">
            {headerActions}
            {!hideCloseButton && (
              <button
                type="button"
                onClick={onClose}
                data-testid={closeTestId}
                aria-label={closeAriaLabel}
                className="p-1.5 rounded-lg text-[var(--color-ink-muted)] hover:text-[#F3F1EC] hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>
      )}

      {subHeader && <div className="relative z-10 shrink-0">{subHeader}</div>}

      {rawBody ? (
        children
      ) : (
        <div
          className={`relative z-10 flex-1 overflow-y-auto ${bodyClassName}`.trim()}
        >
          {children}
        </div>
      )}

      {footer && (
        <footer
          className={`relative z-10 shrink-0 px-5 py-3.5 border-t border-[#F2E8D5]/[0.09] bg-[#120F0C]/94 ${footerClassName}`.trim()}
        >
          {footer}
        </footer>
      )}
    </>
  );

  if (mode === 'drawer') {
    return (
      <SlideDrawer
        open={open}
        side={side}
        ariaLabel={ariaLabel}
        ariaModal={ariaModal}
        passThroughBackdrop={passThroughBackdrop}
        frameless={frameless}
        testId={testId}
        onPanelPointerMove={lightTracker.onPointerMove}
        onClose={onClose}
        panelClassName={`${spec.sizeClass} ${spec.panelSurfaceClass} flex flex-col ${panelClassName}`.trim()}
      >
        {renderChromeContent()}
      </SlideDrawer>
    );
  }

  if (!open) return null;

  const modalNode = (
    <div
      role="dialog"
      aria-modal={ariaModal}
      aria-label={ariaLabel}
      data-testid={testId}
      data-studio-modal="modal"
      className={`fixed inset-0 ${resolvedZIndex} flex items-center justify-center p-3 sm:p-5`}
    >
      <div
        onClick={onClose}
        aria-hidden="true"
        className={`fixed inset-0 ${spec.backdropClass}`}
      />
      <section
        data-testid={panelTestId}
        onPointerMove={lightTracker.onPointerMove}
        className={`group relative z-10 w-full ${spec.sizeClass} max-h-[90vh] flex flex-col overflow-hidden ${spec.panelSurfaceClass} ${spec.panelShadowClass} ${panelClassName}`.trim()}
      >
        {renderChromeContent()}
      </section>
    </div>
  );

  if (usePortal && typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }

  return modalNode;
};
