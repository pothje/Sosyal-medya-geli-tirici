import React from 'react';
import {
  ImpastoBorderFrame,
  ImpastoOrganicOverlay,
  ImpastoTabBackdrop,
  useImpastoLightTracker,
  type ImpastoBorderThickness,
  type ImpastoBorderTone,
  type ImpastoBorderVariant,
} from './ImpastoSurface';
import {
  resolveStudioCardStyle,
  type StudioCardPadding,
  type StudioCardVariant,
  type StudioTabShape,
  type StudioTabSize,
} from '../utils/studioSurfaceStyles';
import { resolveCardTierSpec, type CardHierarchyTier } from '../utils/cardHierarchy';

export type StudioCardElement = 'div' | 'section' | 'article' | 'aside' | 'main';

export interface StudioCardProps extends React.HTMLAttributes<HTMLElement> {
  as?: StudioCardElement;
  tier?: CardHierarchyTier;
  variant?: StudioCardVariant;
  padding?: StudioCardPadding;
  overflowVisible?: boolean;
  impasto?: boolean | ImpastoBorderThickness;
  impastoVariant?: ImpastoBorderVariant;
  impastoTone?: ImpastoBorderTone;
  impastoClassName?: string;
  impastoTestId?: string;
  topBloom?: boolean;
  headerSeam?: boolean;
  trackLight?: boolean;
  testId?: string;
}

const TAB_MASKS = [
  'impasto-tab-bg-mask-0',
  'impasto-tab-bg-mask-1',
  'impasto-tab-bg-mask-2',
  'impasto-tab-bg-mask-3',
] as const;

const TAB_CROPS = [
  'object-left-top',
  'object-center',
  'object-right-bottom',
  'object-left-bottom',
] as const;

const TAB_PIGMENTS = ['#D98A46', '#73B87E', '#DFB56E', '#C97450'] as const;

/**
 * Centralized Nocturne Wood & Botanical Atelier card wrapper providing unified 3D impasto
 * oil-paint border relief, pointer-reactive studio lighting, and 3-tier visual hierarchy.
 */
export const StudioCard: React.FC<StudioCardProps> = ({
  as = 'div',
  tier,
  variant,
  padding,
  overflowVisible = false,
  impasto,
  impastoVariant,
  impastoTone,
  impastoClassName = '',
  impastoTestId,
  topBloom,
  headerSeam = false,
  trackLight,
  testId,
  className = '',
  onPointerMove,
  children,
  ...rest
}) => {
  const lightTracker = useImpastoLightTracker<HTMLElement>();
  const tierSpec = tier ? resolveCardTierSpec(tier) : null;
  const resolvedVariant = variant ?? tierSpec?.cardVariant ?? 'surface';
  const resolvedPadding = padding ?? (tierSpec ? tierSpec.cardPadding : 'none');
  const resolvedImpasto = impasto !== undefined ? impasto : tierSpec ? tierSpec.impastoEnabled : undefined;

  const spec = resolveStudioCardStyle({
    variant: resolvedVariant,
    padding: resolvedPadding,
    overflowVisible,
    impasto: resolvedImpasto,
    impastoVariant,
    impastoTone,
    topBloom,
    trackLight,
  });

  const handlePointerMove: React.PointerEventHandler<HTMLElement> | undefined =
    spec.trackLightDefault || onPointerMove
      ? (e) => {
          if (spec.trackLightDefault) {
            lightTracker.onPointerMove(e);
          }
          onPointerMove?.(e);
        }
      : undefined;

  const Component = as;

  return (
    <Component
      data-testid={testId}
      data-studio-card={resolvedVariant}
      data-card-tier={tier}
      data-studio-padding={resolvedPadding}
      onPointerMove={handlePointerMove}
      className={`${spec.containerClass} ${tierSpec ? tierSpec.surfaceClass : ''} ${className}`.trim()}
      {...rest}
    >
      {spec.impastoEnabled && (
        <ImpastoBorderFrame
          thickness={spec.impastoThickness}
          variant={spec.impastoVariant}
          tone={spec.impastoTone}
          testId={impastoTestId}
          className={`z-10 ${spec.impastoOpacityClass} ${impastoClassName}`.trim()}
        />
      )}
      {spec.impastoEnabled && spec.topBloomDefault && (
        <ImpastoOrganicOverlay
          placement="corner-bloom"
          className="z-10 opacity-[0.42]"
        />
      )}
      {headerSeam && (
        <ImpastoOrganicOverlay
          placement="header-seam"
          className="z-0 opacity-[0.22]"
        />
      )}
      {children}
    </Component>
  );
};

export interface StudioTabBarProps extends React.HTMLAttributes<HTMLDivElement> {
  ariaLabel?: string;
  scrollable?: boolean;
  testId?: string;
}

/**
 * Tactile Nocturne Atelier segmented tab bar with canvas grain & hover pigment isolation.
 */
export const StudioTabBar: React.FC<StudioTabBarProps> = ({
  ariaLabel,
  scrollable = false,
  testId,
  className = '',
  role = 'tablist',
  children,
  ...rest
}) => (
  <div
    role={role}
    aria-label={ariaLabel}
    data-testid={testId}
    className={`impasto-tab-group impasto-css-canvas-grain inline-flex items-center gap-1 rounded-[14px] bg-[#15110E]/92 p-1 border border-[#F2E8D5]/[0.11] shadow-[inset_0_1px_0_rgba(255,241,216,0.06)] ${
      scrollable ? 'overflow-x-auto no-scrollbar' : 'flex-wrap'
    } ${className}`.trim()}
    {...rest}
  >
    {children}
  </div>
);

export interface StudioTabButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  idKey: string;
  index: number;
  selected: boolean;
  isError?: boolean;
  surfaceVariant?: 'pill' | 'card' | 'nav';
  size?: StudioTabSize;
  shape?: StudioTabShape;
  testId?: string;
  role?: 'tab' | 'button';
  children: React.ReactNode;
}

/**
 * Painterly impasto tab button with organic oil-paint brush backdrop on active & hover states.
 */
export const StudioTabButton: React.FC<StudioTabButtonProps> = ({
  idKey,
  index,
  selected,
  isError = false,
  surfaceVariant: _surfaceVariant = 'pill',
  size = 'sm',
  shape = 'rounded',
  testId,
  role = 'tab',
  className = '',
  children,
  ...rest
}) => {
  const sizeClass =
    size === 'xs'
      ? 'h-7 px-2.5 text-[11px]'
      : size === 'md'
        ? 'h-9 px-3.5 text-xs'
        : 'h-8 px-3 text-xs';
  const radiusClass = shape === 'pill' ? 'rounded-full' : 'rounded-[10px]';

  const maskClass = TAB_MASKS[Math.abs(index) % TAB_MASKS.length];
  const cropClass = TAB_CROPS[Math.abs(index) % TAB_CROPS.length];
  const pigmentHex = isError ? '#F26D6D' : TAB_PIGMENTS[Math.abs(index) % TAB_PIGMENTS.length];

  const stateClass = isError
    ? selected
      ? 'border border-[#F26D6D]/45 text-red-200 font-semibold impasto-tab-emboss-active'
      : 'border border-transparent text-red-300/80 hover:text-red-200 impasto-tab-emboss-idle'
    : selected
      ? 'border border-[#F2E8D5]/[0.20] text-[#F5F1E8] font-semibold impasto-tab-emboss-active'
      : 'border border-transparent text-[var(--color-ink-secondary)] hover:text-[#F5F1E8] impasto-tab-emboss-idle';

  return (
    <button
      type="button"
      role={role}
      aria-selected={role === 'tab' ? selected : undefined}
      data-testid={testId}
      data-active={selected ? 'true' : 'false'}
      className={`group btn-tactile btn-tactile-tab impasto-tab-item inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${sizeClass} ${radiusClass} ${stateClass} ${selected ? 'btn-tactile-selected' : ''} ${className}`.trim()}
      {...rest}
    >
      <ImpastoTabBackdrop
        deskId={idKey}
        maskClass={maskClass}
        cropClass={cropClass}
        pigmentHex={pigmentHex}
        isSelected={selected}
        density="compact"
      />
      <span className="relative z-10 inline-flex items-center gap-1.5">{children}</span>
    </button>
  );
};
