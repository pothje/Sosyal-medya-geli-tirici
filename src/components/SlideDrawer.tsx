import React, { useEffect, useState } from 'react';
import { STUDIO_SHADOW_TOKENS } from '../utils/studioSurfaceStyles';

interface SlideDrawerProps {
  open: boolean;
  side: 'left' | 'right' | 'responsive-director';
  ariaLabel: string;
  ariaModal?: boolean;
  passThroughBackdrop?: boolean;
  frameless?: boolean;
  panelClassName: string;
  testId?: string;
  onPanelPointerMove?: React.PointerEventHandler<HTMLElement>;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Reusable native-app animated side sheet with smooth GPU-composited slide & backdrop transitions.
 */
export const SlideDrawer: React.FC<SlideDrawerProps> = ({
  open,
  side,
  ariaLabel,
  ariaModal = true,
  passThroughBackdrop = false,
  frameless = false,
  panelClassName,
  testId,
  onPanelPointerMove,
  onClose,
  children,
}) => {
  const [rendered, setRendered] = useState(open);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => setEntered(true));
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }

    setEntered(false);
    const timer = window.setTimeout(() => setRendered(false), 300);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!rendered) return null;

  const justifyClass =
    side === 'left'
      ? 'justify-start'
      : side === 'right'
        ? 'justify-end'
        : 'justify-start lg:justify-end';

  const hiddenTranslateClass =
    side === 'left'
      ? '-translate-x-full'
      : side === 'right'
        ? 'translate-x-full'
        : '-translate-x-full lg:translate-x-full';

  const cornerClass =
    side === 'left'
      ? `rounded-r-[26px] ${frameless ? '' : 'border-r'}`
      : side === 'right'
        ? `rounded-l-[26px] ${frameless ? '' : 'border-l'}`
        : `rounded-r-[26px] lg:rounded-r-none lg:rounded-l-[26px] ${
            frameless ? '' : 'border-r lg:border-r-0 lg:border-l'
          }`;

  return (
    <div
      className={`fixed inset-0 z-50 flex ${justifyClass} ${
        passThroughBackdrop ? 'pointer-events-none' : ''
      }`}
      role="dialog"
      aria-modal={ariaModal}
      aria-label={ariaLabel}
      data-testid={testId}
      data-state={entered ? 'open' : 'closing'}
    >
      <div
        onClick={onClose}
        className={`fixed inset-0 transition-opacity duration-300 ease-out ${
          passThroughBackdrop
            ? 'pointer-events-none bg-transparent opacity-0'
            : `pointer-events-auto bg-black/62 backdrop-blur-[4px] ${
                entered ? 'opacity-100' : 'opacity-0'
              }`
        }`}
      />

      <aside
        onPointerMove={onPanelPointerMove}
        data-open={entered ? 'true' : 'false'}
        className={`impasto-side-panel group relative z-10 pointer-events-auto h-full overflow-hidden ${
          frameless ? '' : 'border-[var(--color-rule-strong)]'
        } ${STUDIO_SHADOW_TOKENS.drawer} transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${cornerClass} ${
          entered ? 'translate-x-0' : hiddenTranslateClass
        } ${panelClassName}`}
      >
        {children}
      </aside>
    </div>
  );
};
