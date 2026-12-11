import React, { useCallback, useRef } from 'react';
import impastoChromaFrame from '../assets/images/impasto_wood_nature_frame_1796774461242.jpg';
import impastoChromaEdge from '../assets/images/impasto_wood_nature_edge_1796774461330.jpg';
import impastoChromaGlaze from '../assets/images/impasto_wood_nature_glaze_1796774462784.jpg';

export type ImpastoBorderThickness = 'thin' | 'medium' | 'gallery';
export type ImpastoBorderVariant = 'full' | 'organic' | 'hover';
export type ImpastoBorderTone = 'canvas' | 'photo' | 'frosted';

const SOFT_FRAME_CLASS: Record<ImpastoBorderThickness, string> = {
  thin: 'impasto-soft-frame-thin',
  medium: 'impasto-soft-frame-medium',
  gallery: 'impasto-soft-frame-gallery',
};

const FEATHER_FRAME_CLASS: Record<ImpastoBorderThickness, string> = {
  thin: 'impasto-soft-frame-feather-thin',
  medium: 'impasto-soft-frame-feather-medium',
  gallery: 'impasto-soft-frame-feather-gallery',
};

const VARIANT_CLASSES: Record<ImpastoBorderVariant, string> = {
  full: 'opacity-[0.94]',
  organic: 'opacity-[0.90] impasto-organic-sweep',
  hover: 'opacity-[0.34] group-hover:opacity-[0.94] group-focus-within:opacity-[0.94]',
};

const TONE_IMG_CLASSES: Record<ImpastoBorderTone, string> = {
  canvas: 'opacity-[0.88] brightness-[1.06] contrast-[1.18] saturate-[1.22] group-hover:opacity-[0.98] group-hover:brightness-[1.14] group-hover:saturate-[1.32]',
  photo: 'opacity-[0.92] brightness-[1.12] contrast-[1.22] saturate-[1.28] group-hover:opacity-[1] group-hover:brightness-[1.22] group-hover:saturate-[1.38]',
  frosted: 'opacity-[0.76] brightness-[1.08] contrast-[1.16] saturate-[1.20] group-hover:opacity-[0.92] group-hover:saturate-[1.30]',
};

const TONE_BEVEL_CLASSES: Record<ImpastoBorderTone, string> = {
  canvas: 'shadow-[inset_0_1px_0_rgba(255,241,216,0.16),inset_1px_0_0_rgba(223,181,110,0.10),inset_0_-1px_0_rgba(12,9,6,0.58),inset_-1px_0_0_rgba(12,9,6,0.38)]',
  photo: 'shadow-[inset_0_1px_0_rgba(255,241,216,0.22),inset_1px_0_0_rgba(223,181,110,0.14),inset_0_-1px_0_rgba(12,9,6,0.66),inset_-1px_0_0_rgba(12,9,6,0.44)]',
  frosted: 'shadow-[inset_0_1px_0_rgba(255,241,216,0.18),inset_1px_0_0_rgba(115,184,126,0.12),inset_0_-1px_0_rgba(12,9,6,0.50),inset_-1px_0_0_rgba(12,9,6,0.32)]',
};

export function useImpastoLightTracker<T extends HTMLElement>() {
  const rafRef = useRef<number | null>(null);
  const onPointerMove = useCallback((e: React.PointerEvent<T>) => {
    const target = e.currentTarget;
    const rect = target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || rafRef.current !== null) return;
    const xPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      target.style.setProperty('--impasto-light-x', `${xPct.toFixed(1)}%`);
      target.style.setProperty('--impasto-light-y', `${yPct.toFixed(1)}%`);
    });
  }, []);
  return { onPointerMove };
}

export const ImpastoBorderFrame: React.FC<{
  thickness?: ImpastoBorderThickness;
  variant?: ImpastoBorderVariant;
  tone?: ImpastoBorderTone;
  className?: string;
  testId?: string;
}> = React.memo(({ thickness = 'medium', variant = 'organic', tone = 'canvas', className = '', testId }) => (
  <div
    aria-hidden="true"
    data-testid={testId}
    className={`impasto-panel-effect pointer-events-none select-none !border-0 !m-0 absolute inset-0 rounded-[inherit] transition-opacity duration-300 ease-out impasto-blend-screen ${VARIANT_CLASSES[variant]} ${className}`}
  >
    {/* Soft inner concentric feather glaze so impasto paint melts smoothly into the wood interior */}
    <div className={`${FEATHER_FRAME_CLASS[thickness]} absolute inset-0 rounded-[inherit] overflow-hidden opacity-[0.42]`}>
      <img
        src={impastoChromaFrame}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className={`absolute inset-0 w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.02] ${TONE_IMG_CLASSES[tone]}`}
      />
    </div>
    {/* Core concentric impasto rim following every corner arc with exact uniform thickness */}
    <div className={`${SOFT_FRAME_CLASS[thickness]} absolute inset-0 rounded-[inherit] overflow-hidden`}>
      <img
        src={impastoChromaFrame}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className={`absolute inset-0 w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.02] ${TONE_IMG_CLASSES[tone]}`}
      />
      <div className="impasto-light-sheen absolute inset-0" />
    </div>
    <div className={`absolute inset-0 rounded-[inherit] ${TONE_BEVEL_CLASSES[tone]}`} />
  </div>
));

export type ImpastoOverlayPlacement =
  | 'hero-right' | 'hero-canvas-lip' | 'stage-edge' | 'stage-edge-left'
  | 'drawer-edge' | 'drawer-edge-right' | 'drawer-seam-h' | 'header-seam' | 'corner-bloom';

const OVERLAY_CONFIG: Record<ImpastoOverlayPlacement, { src: string; wrapperClass: string; imgClass: string }> = {
  'hero-right': { src: impastoChromaEdge, wrapperClass: 'absolute inset-y-8 right-0 w-[3px] overflow-hidden impasto-mask-hero-edge impasto-blend-screen', imgClass: 'w-full h-full object-cover object-center opacity-[0.76] brightness-[1.12] contrast-[1.20] saturate-[1.28] transition-all duration-500 ease-out group-hover:brightness-[1.22]' },
  'hero-canvas-lip': { src: impastoChromaFrame, wrapperClass: 'absolute inset-0 rounded-[inherit] overflow-hidden impasto-mask-hero-canvas impasto-blend-screen', imgClass: 'w-full h-full object-cover object-left opacity-[0.84] brightness-[1.12] contrast-[1.22] saturate-[1.34] transition-all duration-500 ease-out group-hover:brightness-[1.22] group-hover:saturate-[1.44]' },
  'stage-edge': { src: impastoChromaEdge, wrapperClass: 'hidden xl:block absolute inset-y-9 right-0 w-[3px] overflow-hidden impasto-mask-stage-edge impasto-blend-screen', imgClass: 'w-full h-full object-cover object-center opacity-[0.72] brightness-[1.06] contrast-[1.18] saturate-[1.24]' },
  'stage-edge-left': { src: impastoChromaEdge, wrapperClass: 'hidden lg:block absolute inset-y-9 left-0 w-[3px] overflow-hidden impasto-mask-stage-edge-left impasto-blend-screen', imgClass: 'w-full h-full object-cover object-center opacity-[0.70] brightness-[1.06] contrast-[1.18] saturate-[1.22]' },
  'drawer-edge': { src: impastoChromaEdge, wrapperClass: 'absolute inset-y-8 left-0 w-[4px] overflow-hidden impasto-mask-drawer-edge-left impasto-blend-screen', imgClass: 'w-full h-full object-cover object-center opacity-[0.82] brightness-[1.06] contrast-[1.18] saturate-[1.26]' },
  'drawer-edge-right': { src: impastoChromaEdge, wrapperClass: 'absolute inset-y-8 right-0 w-[4px] overflow-hidden impasto-mask-drawer-edge-right impasto-blend-screen', imgClass: 'w-full h-full object-cover object-center opacity-[0.82] brightness-[1.06] contrast-[1.18] saturate-[1.26]' },
  'drawer-seam-h': { src: impastoChromaGlaze, wrapperClass: 'absolute inset-x-4 h-[4px] overflow-hidden impasto-mask-drawer-seam-h impasto-blend-screen', imgClass: 'w-full h-full object-cover object-center scale-[1.24] opacity-[0.82] brightness-[1.06] contrast-[1.18] saturate-[1.22]' },
  'header-seam': { src: impastoChromaGlaze, wrapperClass: 'absolute inset-0 overflow-hidden impasto-mask-top-seam impasto-blend-screen', imgClass: 'w-full h-full object-cover object-center scale-[1.24] opacity-[0.26] brightness-[1.04] contrast-[1.10] saturate-[1.16]' },
  'corner-bloom': { src: impastoChromaGlaze, wrapperClass: 'absolute inset-x-8 top-0 h-[3px] overflow-hidden impasto-mask-corner-bloom impasto-blend-screen', imgClass: 'w-full h-full object-cover object-center scale-[1.24] opacity-[0.72] brightness-[1.08] contrast-[1.16] saturate-[1.24]' },
};

export const ImpastoOrganicOverlay: React.FC<{
  placement: ImpastoOverlayPlacement;
  className?: string;
  testId?: string;
}> = React.memo(({ placement, className = '', testId }) => {
  const cfg = OVERLAY_CONFIG[placement];
  return (
    <div aria-hidden="true" data-testid={testId} className={`impasto-panel-effect pointer-events-none select-none !border-0 !m-0 ${cfg.wrapperClass} ${className}`}>
      <img src={cfg.src} alt="" aria-hidden="true" loading="lazy" decoding="async" referrerPolicy="no-referrer" className={cfg.imgClass} />
    </div>
  );
});

export const ImpastoBrushDivider: React.FC<{
  orientation: 'vertical' | 'horizontal';
  variant?: 0 | 1 | 2;
  className?: string;
  testId?: string;
}> = React.memo(({ orientation, variant = 0, className = '', testId }) => {
  const isV = orientation === 'vertical';
  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      className={`pointer-events-none select-none relative shrink-0 ${isV ? 'w-[12px] self-stretch' : 'h-[8px] w-full'} ${className}`}
      style={{ filter: isV ? 'drop-shadow(1px 0 0 rgba(0,0,0,0.62))' : 'drop-shadow(0 1px 0 rgba(0,0,0,0.62))' }}
    >
      <div className={`impasto-panel-effect relative w-full h-full overflow-hidden impasto-blend-screen ${isV ? 'impasto-brush-divider-v' : `impasto-brush-divider-h-${variant}`}`}>
        <img
          src={isV ? impastoChromaEdge : impastoChromaGlaze}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className={`w-full h-full object-cover ${isV ? 'brightness-[1.06] contrast-[1.20] saturate-[1.30]' : 'brightness-[1.04] contrast-[1.18] saturate-[1.24]'}`}
        />
      </div>
    </div>
  );
});

export const ImpastoTabBackdrop: React.FC<{
  deskId: string;
  maskClass: string;
  cropClass: string;
  pigmentHex: string;
  isSelected: boolean;
  density?: 'vertical' | 'compact';
}> = React.memo(({ deskId, maskClass, cropClass, pigmentHex, isSelected, density = 'vertical' }) => {
  const isCompact = density === 'compact';
  const veil = isCompact
    ? isSelected
      ? 'linear-gradient(96deg, rgba(28,22,17,0.36) 0%, rgba(36,29,22,0.72) 26%, rgba(36,29,22,0.72) 74%, rgba(28,22,17,0.36) 100%)'
      : 'linear-gradient(96deg, rgba(19,15,12,0.44) 0%, rgba(25,20,16,0.74) 26%, rgba(25,20,16,0.74) 74%, rgba(19,15,12,0.44) 100%)'
    : isSelected
      ? 'linear-gradient(96deg, rgba(32,26,20,0.38) 0%, rgba(34,27,21,0.76) 26%, rgba(34,27,21,0.78) 74%, rgba(32,26,20,0.40) 100%)'
      : 'linear-gradient(96deg, rgba(19,15,12,0.48) 0%, rgba(25,20,16,0.76) 28%, rgba(25,20,16,0.76) 72%, rgba(19,15,12,0.48) 100%)';

  return (
    <div aria-hidden="true" className="pointer-events-none select-none absolute inset-0 rounded-[inherit] overflow-hidden">
      <div data-testid={`impasto-tab-bg-${deskId}`} className={`impasto-tab-paint-layer absolute inset-[1px] rounded-[inherit] overflow-hidden impasto-blend-screen ${maskClass}`}>
        <img src={isSelected ? impastoChromaFrame : impastoChromaGlaze} alt="" aria-hidden="true" loading="lazy" decoding="async" referrerPolicy="no-referrer" className={`impasto-tab-paint-img w-full h-full object-cover scale-[1.22] ${cropClass}`} />
        <div
          className="impasto-tab-pigment-wash absolute inset-0"
          style={{ background: isCompact ? `linear-gradient(108deg, ${pigmentHex}66 0%, ${pigmentHex}30 54%, transparent 94%)` : `linear-gradient(108deg, ${pigmentHex}58 0%, ${pigmentHex}26 52%, transparent 92%)` }}
        />
      </div>
      <div className="absolute inset-0 transition-opacity duration-200 group-hover:opacity-65" style={{ background: veil }} />
      <div className={`impasto-tab-ridge-highlight absolute inset-0 transition-opacity duration-200 ${isSelected ? 'opacity-90' : 'opacity-60 group-hover:opacity-95'}`} />
    </div>
  );
});

export interface ImpastoTabStatusRingProps {
  deskId: string;
  title: string;
  state: 'idle' | 'queued' | 'running' | 'ready' | 'error';
  stateLabel?: string;
  progressPercent: number;
  workloadDetail?: string;
  ringHex?: string;
  isSelected?: boolean;
  size?: number;
  testIdPrefix?: string;
}

export const ImpastoTabStatusRing: React.FC<ImpastoTabStatusRingProps> = React.memo(
  ({
    deskId,
    title,
    state,
    stateLabel = '',
    progressPercent,
    ringHex = '#D98A46',
    size = 32,
    testIdPrefix = 'status-ring',
  }) => {
    const strokeWidth = 2.75;
    const radius = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;
    const clamped = Math.max(0, Math.min(100, progressPercent));
    const dashOffset =
      state === 'running'
        ? circumference * 0.35
        : circumference - (clamped / 100) * circumference;

    const strokeColor =
      state === 'error'
        ? '#F26D6D'
        : state === 'ready'
        ? '#73B87E'
        : state === 'running'
        ? '#D98A46'
        : ringHex;

    return (
      <span
        data-testid={`${testIdPrefix}-${deskId}`}
        title={`${title} · ${stateLabel} (%${clamped})`}
        className="relative inline-flex items-center justify-center shrink-0"
        style={{ width: size, height: size }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          aria-hidden="true"
          className={`-rotate-90 ${state === 'running' ? 'animate-spin' : ''}`}
          style={state === 'running' ? { animationDuration: '1.6s' } : undefined}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset,stroke] duration-300 ease-out"
          />
        </svg>
        <span className="absolute text-[9px] font-mono font-semibold tabular-nums text-[#F3F1EC]">
          {clamped}
        </span>
      </span>
    );
  }
);

