import type {
  ImpastoBorderThickness,
  ImpastoBorderTone,
  ImpastoBorderVariant,
} from '../components/ImpastoSurface';

export type StudioCardVariant =
  | 'shell'
  | 'hero'
  | 'module'
  | 'elevated'
  | 'surface'
  | 'interactive'
  | 'inset'
  | 'rail'
  | 'dock'
  | 'alert';

export type StudioCardPadding = 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'organic';

export type StudioModalMode = 'modal' | 'drawer';
export type StudioModalSide = 'left' | 'right' | 'responsive-director';
export type StudioModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full';
export type StudioTabSize = 'xs' | 'sm' | 'md';
export type StudioTabShape = 'rounded' | 'pill';

export interface StudioCardStyleSpec {
  containerClass: string;
  impastoEnabled: boolean;
  impastoThickness: ImpastoBorderThickness;
  impastoVariant: ImpastoBorderVariant;
  impastoTone: ImpastoBorderTone;
  impastoOpacityClass: string;
  topBloomDefault: boolean;
  trackLightDefault: boolean;
}

export interface StudioModalStyleSpec {
  backdropClass: string;
  zIndexClass: string;
  panelSurfaceClass: string;
  panelShadowClass: string;
  sizeClass: string;
  impastoThickness: ImpastoBorderThickness;
  impastoOpacityClass: string;
  drawerEdgeOverlays: Array<'drawer-edge' | 'drawer-edge-right'>;
}

export const STUDIO_SHADOW_TOKENS = {
  shell: 'shadow-[0_24px_60px_-24px_rgba(0,0,0,0.86)]',
  hero: 'shadow-[0_20px_50px_-20px_rgba(0,0,0,0.82)]',
  elevated: 'shadow-[0_14px_38px_-18px_rgba(0,0,0,0.74)]',
  surface: 'shadow-[0_10px_28px_-16px_rgba(0,0,0,0.62)]',
  interactive:
    'shadow-[0_10px_28px_-16px_rgba(0,0,0,0.62)] hover:shadow-[0_18px_40px_-16px_rgba(0,0,0,0.78)]',
  inset: 'shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]',
  rail: 'shadow-[0_22px_54px_-22px_rgba(0,0,0,0.82)]',
  dock: 'shadow-[0_24px_54px_-14px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.12)]',
  alert: 'shadow-[0_12px_32px_-16px_rgba(0,0,0,0.68)]',
  modal: 'shadow-[0_28px_72px_-14px_rgba(0,0,0,0.88)]',
  drawer: 'shadow-[0_28px_72px_-14px_rgba(0,0,0,0.86)]',
} as const;

const CARD_PADDING_CLASSES: Record<StudioCardPadding, string> = {
  none: '',
  xs: 'p-3',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
  organic: 'p-4',
};

const CARD_VARIANT_CONFIG: Record<
  StudioCardVariant,
  Omit<StudioCardStyleSpec, 'containerClass'> & { baseClass: string }
> = {
  shell: {
    baseClass: `rounded-[28px] border border-white/[0.08] bg-[var(--color-canvas)] ${STUDIO_SHADOW_TOKENS.shell}`,
    impastoEnabled: true,
    impastoThickness: 'medium',
    impastoVariant: 'organic',
    impastoTone: 'canvas',
    impastoOpacityClass: 'opacity-[0.82]',
    topBloomDefault: false,
    trackLightDefault: true,
  },
  hero: {
    baseClass: `rounded-[26px] border border-white/[0.09] bg-[var(--color-surface)] ${STUDIO_SHADOW_TOKENS.hero}`,
    impastoEnabled: true,
    impastoThickness: 'medium',
    impastoVariant: 'organic',
    impastoTone: 'canvas',
    impastoOpacityClass: 'opacity-[0.78]',
    topBloomDefault: true,
    trackLightDefault: true,
  },
  module: {
    baseClass: `rounded-[26px] border border-white/[0.09] bg-[var(--color-surface)] ${STUDIO_SHADOW_TOKENS.elevated}`,
    impastoEnabled: true,
    impastoThickness: 'medium',
    impastoVariant: 'organic',
    impastoTone: 'canvas',
    impastoOpacityClass: 'opacity-[0.74]',
    topBloomDefault: true,
    trackLightDefault: true,
  },
  elevated: {
    baseClass: `rounded-[26px] border border-white/[0.09] bg-[var(--color-surface)] ${STUDIO_SHADOW_TOKENS.elevated}`,
    impastoEnabled: true,
    impastoThickness: 'thin',
    impastoVariant: 'organic',
    impastoTone: 'canvas',
    impastoOpacityClass: 'opacity-[0.68]',
    topBloomDefault: true,
    trackLightDefault: true,
  },
  surface: {
    baseClass: `rounded-[20px] border border-white/[0.08] bg-[#17120F] ${STUDIO_SHADOW_TOKENS.surface}`,
    impastoEnabled: true,
    impastoThickness: 'thin',
    impastoVariant: 'hover',
    impastoTone: 'canvas',
    impastoOpacityClass: 'opacity-[0.64]',
    topBloomDefault: false,
    trackLightDefault: false,
  },
  interactive: {
    baseClass: `btn-tactile btn-tactile-card impasto-card-item rounded-[18px] border border-white/[0.08] hover:border-white/[0.20] bg-[#1B1612] hover:bg-[#231C16] ${STUDIO_SHADOW_TOKENS.interactive}`,
    impastoEnabled: true,
    impastoThickness: 'thin',
    impastoVariant: 'hover',
    impastoTone: 'canvas',
    impastoOpacityClass: '',
    topBloomDefault: false,
    trackLightDefault: true,
  },
  inset: {
    baseClass: `rounded-[10px] border border-[#F2E8D5]/[0.08] bg-[#130F0C] ${STUDIO_SHADOW_TOKENS.inset}`,
    impastoEnabled: false,
    impastoThickness: 'thin',
    impastoVariant: 'hover',
    impastoTone: 'canvas',
    impastoOpacityClass: 'opacity-[0.45]',
    topBloomDefault: false,
    trackLightDefault: false,
  },
  rail: {
    baseClass: `rounded-[26px] border border-white/[0.08] bg-[var(--color-panel)] ${STUDIO_SHADOW_TOKENS.rail}`,
    impastoEnabled: true,
    impastoThickness: 'thin',
    impastoVariant: 'organic',
    impastoTone: 'canvas',
    impastoOpacityClass: 'opacity-[0.74]',
    topBloomDefault: false,
    trackLightDefault: true,
  },
  dock: {
    baseClass: `rounded-[18px] border border-white/[0.12] bg-[#15110E]/94 backdrop-blur-xl studio-panel-texture impasto-css-emboss-dock ${STUDIO_SHADOW_TOKENS.dock}`,
    impastoEnabled: true,
    impastoThickness: 'medium',
    impastoVariant: 'organic',
    impastoTone: 'canvas',
    impastoOpacityClass: 'opacity-[0.84]',
    topBloomDefault: true,
    trackLightDefault: true,
  },
  alert: {
    baseClass: `rounded-[14px] border border-[var(--color-accent)]/28 bg-[#1B1411] ${STUDIO_SHADOW_TOKENS.alert}`,
    impastoEnabled: true,
    impastoThickness: 'thin',
    impastoVariant: 'organic',
    impastoTone: 'canvas',
    impastoOpacityClass: 'opacity-[0.66]',
    topBloomDefault: true,
    trackLightDefault: true,
  },
};

export function resolveStudioCardStyle(options: {
  variant?: StudioCardVariant;
  padding?: StudioCardPadding;
  overflowVisible?: boolean;
  impasto?: boolean | ImpastoBorderThickness;
  impastoVariant?: ImpastoBorderVariant;
  impastoTone?: ImpastoBorderTone;
  topBloom?: boolean;
  trackLight?: boolean;
}): StudioCardStyleSpec {
  const {
    variant = 'surface',
    padding = 'none',
    overflowVisible = false,
    impasto,
    impastoVariant,
    impastoTone,
    topBloom,
    trackLight,
  } = options;

  const cfg = CARD_VARIANT_CONFIG[variant];
  const paddingClass = CARD_PADDING_CLASSES[padding];
  const overflowClass = overflowVisible ? 'overflow-visible' : 'overflow-hidden';

  const impastoEnabled =
    impasto === false
      ? false
      : impasto === true || typeof impasto === 'string'
        ? true
        : cfg.impastoEnabled;

  const impastoThickness: ImpastoBorderThickness =
    typeof impasto === 'string' ? impasto : cfg.impastoThickness;

  return {
    containerClass: `group relative ${overflowClass} ${cfg.baseClass} ${paddingClass}`.trim(),
    impastoEnabled,
    impastoThickness,
    impastoVariant: impastoVariant ?? cfg.impastoVariant,
    impastoTone: impastoTone ?? cfg.impastoTone,
    impastoOpacityClass: cfg.impastoOpacityClass,
    topBloomDefault: topBloom ?? cfg.topBloomDefault,
    trackLightDefault: trackLight ?? cfg.trackLightDefault,
  };
}

export function resolveStudioModuleCardProps() {
  return {
    variant: 'module' as const,
    padding: 'organic' as const,
    headerSeam: false as const,
  };
}

const MODAL_SIZE_CLASSES: Record<StudioModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-4xl',
  '2xl': 'max-w-5xl',
  full: 'max-w-6xl',
};

const DRAWER_SIZE_CLASSES: Record<StudioModalSize, string> = {
  sm: 'w-full max-w-[380px]',
  md: 'w-full max-w-[460px]',
  lg: 'w-full max-w-[540px]',
  xl: 'w-full max-w-[660px]',
  '2xl': 'w-full max-w-[780px]',
  full: 'w-full max-w-[920px]',
};

export function resolveStudioModalStyle(options: {
  mode?: StudioModalMode;
  side?: StudioModalSide;
  size?: StudioModalSize;
}): StudioModalStyleSpec {
  const { mode = 'modal', side = 'right', size = 'lg' } = options;

  if (mode === 'drawer') {
    const drawerEdgeOverlays: Array<'drawer-edge' | 'drawer-edge-right'> =
      side === 'left'
        ? ['drawer-edge-right']
        : side === 'right'
          ? ['drawer-edge']
          : ['drawer-edge-right', 'drawer-edge'];

    return {
      backdropClass: 'bg-black/62 backdrop-blur-[4px]',
      zIndexClass: 'z-50',
      panelSurfaceClass: 'bg-[var(--color-panel)]',
      panelShadowClass: STUDIO_SHADOW_TOKENS.drawer,
      sizeClass: DRAWER_SIZE_CLASSES[size],
      impastoThickness: 'thin',
      impastoOpacityClass: 'opacity-[0.76]',
      drawerEdgeOverlays,
    };
  }

  return {
    backdropClass: 'bg-black/74 backdrop-blur-[6px]',
    zIndexClass: 'z-[80]',
    panelSurfaceClass:
      'rounded-[26px] border border-white/[0.11] bg-[var(--color-panel)]',
    panelShadowClass: STUDIO_SHADOW_TOKENS.modal,
    sizeClass: MODAL_SIZE_CLASSES[size],
    impastoThickness: 'thin',
    impastoOpacityClass: 'opacity-[0.78]',
    drawerEdgeOverlays: [],
  };
}

export function resolveStudioTabClasses(options: {
  size?: StudioTabSize;
  shape?: StudioTabShape;
}): string {
  const { size = 'sm', shape = 'rounded' } = options;

  const sizeClass =
    size === 'xs'
      ? 'px-2.5 py-1 text-[11px]'
      : size === 'md'
        ? 'px-3.5 py-2 text-xs'
        : 'px-3 py-1.5 text-[11.5px]';

  const shapeClass = shape === 'pill' ? 'rounded-full' : 'rounded-xl';

  return `group btn-tactile btn-tactile-tab relative inline-flex items-center justify-center gap-1.5 border font-semibold whitespace-nowrap shrink-0 cursor-pointer ${sizeClass} ${shapeClass}`;
}

export interface StudioDockButtonStyleSpec {
  buttonClass: string;
  impastoThickness: ImpastoBorderThickness;
  impastoVariant: ImpastoBorderVariant;
  impastoTone: ImpastoBorderTone;
  impastoOpacityClass: string;
}

/**
 * Unifies every StudioModuleDock button with StudioHubView's interactive cards:
 * shared `studio-panel-texture`, `impasto-card-item`, `STUDIO_SHADOW_TOKENS.interactive`,
 * tactile hover elevation, and matching frosted 3D impasto perimeter relief on all buttons.
 */
export function resolveStudioDockButtonStyle(options: {
  isSelected: boolean;
  isError?: boolean;
}): StudioDockButtonStyleSpec {
  const { isSelected, isError = false } = options;

  const shadowClass = isSelected
    ? 'shadow-[0_14px_30px_-14px_rgba(0,0,0,0.84),inset_0_1px_0_rgba(255,255,255,0.16)]'
    : STUDIO_SHADOW_TOKENS.interactive;

  const stateBorderClass = isError
    ? isSelected
      ? 'border-[#F26D6D]/55'
      : 'border-[#F26D6D]/30 hover:border-[#F26D6D]/55'
    : isSelected
      ? 'border-white/[0.24]'
      : 'border-white/[0.10] hover:border-[var(--color-accent)]/50';

  return {
    buttonClass: `btn-tactile btn-tactile-tab impasto-card-item studio-panel-texture overflow-hidden ${stateBorderClass} ${shadowClass}`,
    impastoThickness: 'thin',
    impastoVariant: isSelected ? 'organic' : 'hover',
    impastoTone: 'frosted',
    impastoOpacityClass: isSelected
      ? 'z-10 opacity-[0.72] group-hover:opacity-[0.96]'
      : 'z-10 opacity-[0.26] group-hover:opacity-[0.88]',
  };
}

export interface StudioDockImpastoLayerSpec {
  frameClass: string;
  surfaceGrainClass: string;
  brushGlazeClass: string;
  sweepGlazeClass: string;
}

/**
 * Pure CSS impasto texture & `impasto-soft-frame-medium` perimeter relief layers
 * for StudioModuleDock, harmonizing with StudioHubView's Nocturne Atelier cards
 * without extra raster dependencies.
 */
export function resolveStudioDockImpastoLayers(): StudioDockImpastoLayerSpec {
  return {
    frameClass:
      'impasto-soft-frame-medium impasto-css-frame-pigment impasto-blend-screen',
    surfaceGrainClass: 'impasto-css-canvas-grain',
    brushGlazeClass: 'impasto-css-brush-glaze impasto-blend-screen',
    sweepGlazeClass:
      'impasto-css-brush-glaze impasto-organic-sweep impasto-blend-screen',
  };
}

export type DockSlideDirection = 'forward' | 'backward' | 'initial';

export interface DockSlideTransitionSpec {
  direction: DockSlideDirection;
  stageAnimationClass: string;
  dockSweepClass: string;
  activeTabSlideClass: string;
}

export const DOCK_MODULE_ORDER = [
  'research',
  'planning',
  'production',
  'colab',
  'post',
  'lab',
  'platforms',
  'seo',
  'roas',
  'trends',
  'desks',
] as const;

/**
 * Computes directional impasto slide-in animation classes whenever the user switches
 * between modules via StudioModuleDock so both the dock glaze sweep and the center
 * stage glide organically in the direction of tab movement.
 */
export function resolveDockSlideTransition(
  prevModule: string | null | undefined,
  nextModule: string
): DockSlideTransitionSpec {
  if (!prevModule || prevModule === nextModule) {
    return {
      direction: 'initial',
      stageAnimationClass: 'animate-impasto-slide-in-up',
      dockSweepClass: '',
      activeTabSlideClass: '',
    };
  }

  const prevIdx = DOCK_MODULE_ORDER.indexOf(
    prevModule as (typeof DOCK_MODULE_ORDER)[number]
  );
  const nextIdx = DOCK_MODULE_ORDER.indexOf(
    nextModule as (typeof DOCK_MODULE_ORDER)[number]
  );

  if (prevIdx === -1 || nextIdx === -1 || nextIdx >= prevIdx) {
    return {
      direction: 'forward',
      stageAnimationClass: 'animate-impasto-slide-in-right',
      dockSweepClass: 'animate-impasto-dock-sweep-forward',
      activeTabSlideClass: 'animate-impasto-tab-slide-forward',
    };
  }

  return {
    direction: 'backward',
    stageAnimationClass: 'animate-impasto-slide-in-left',
    dockSweepClass: 'animate-impasto-dock-sweep-backward',
    activeTabSlideClass: 'animate-impasto-tab-slide-backward',
  };
}


