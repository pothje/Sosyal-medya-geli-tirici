export interface ImpastoTabPreset {
  maskClass: string;
  cropClass: string;
  pigmentHex: string;
}

const TAB_MASK_CLASSES = [
  'impasto-tab-bg-mask-0',
  'impasto-tab-bg-mask-1',
  'impasto-tab-bg-mask-2',
  'impasto-tab-bg-mask-3',
] as const;

const TAB_CROP_CLASSES = [
  'object-[18%_22%]',
  'object-[78%_30%]',
  'object-[34%_72%]',
  'object-[68%_18%]',
  'object-[14%_80%]',
  'object-[84%_68%]',
  'object-[50%_26%]',
  'object-[42%_84%]',
] as const;

const TAB_PIGMENT_HEXES = [
  '#D98A46', // Warm Honey Cedar
  '#73B87E', // Botanical Forest Moss
  '#C97450', // Terracotta Kiln Clay
  '#8FA977', // Eucalyptus Sage Leaf
  '#DFB56E', // Sunlit Baltic Birch
  '#A67C52', // Oiled Dark Walnut
  '#5C9B79', // Deep Pine Canopy
  '#C89B5B', // Raw Golden Ochre
] as const;

/**
 * Deterministic impasto brush mask, texture crop, and luminous atelier pigment
 * for any tab or selectable item across all views and sub-pages.
 */
export function getImpastoTabPreset(index: number): ImpastoTabPreset {
  const safeIndex = Number.isFinite(index) ? Math.abs(Math.trunc(index)) : 0;
  return {
    maskClass: TAB_MASK_CLASSES[safeIndex % TAB_MASK_CLASSES.length],
    cropClass: TAB_CROP_CLASSES[safeIndex % TAB_CROP_CLASSES.length],
    pigmentHex: TAB_PIGMENT_HEXES[safeIndex % TAB_PIGMENT_HEXES.length],
  };
}

/**
 * Returns unified surface, border, text, and relief classes for hover-bloom impasto tabs.
 * Resting & selected tabs stay low-saturation; ONLY hovered/focused tabs bloom with vivid impasto color.
 */
export function getImpastoTabSurfaceClass(options: {
  isSelected: boolean;
  isError?: boolean;
  variant?: 'pill' | 'card' | 'nav';
}): string {
  const { isSelected, isError = false, variant = 'pill' } = options;

  if (variant === 'nav') {
    return isSelected
      ? 'impasto-tab-item impasto-tab-emboss-active bg-[#29221A] border-[#DFB56E]/[0.30] text-[#F5F1E8]'
      : 'impasto-tab-item impasto-tab-emboss-idle bg-[#181410]/82 hover:bg-[#241E17] border-[#F2E8D5]/[0.08] hover:border-[#DFB56E]/[0.24] text-[var(--color-ink-secondary)] hover:text-[#F5F1E8]';
  }

  if (isError) {
    return isSelected
      ? 'impasto-tab-item impasto-tab-emboss-active bg-[#2E1A18] border-[#F26D6D]/50 text-[#F5F1E8]'
      : 'impasto-tab-item impasto-tab-emboss-idle bg-[#251514]/92 hover:bg-[#311B19] border-[#F26D6D]/30 hover:border-[#F26D6D]/55 text-[#F5F1E8]';
  }

  if (variant === 'card') {
    return isSelected
      ? 'impasto-tab-item impasto-tab-emboss-active bg-[#2B241B] border-[#DFB56E]/[0.32] text-[#F5F1E8]'
      : 'impasto-tab-item impasto-tab-emboss-idle bg-[#191511]/95 hover:bg-[#241E17] border-[#F2E8D5]/[0.09] hover:border-[#DFB56E]/[0.26] text-[var(--color-ink-secondary)] hover:text-[#F5F1E8]';
  }

  // Default compact horizontal tab / pill
  return isSelected
    ? 'impasto-tab-item impasto-tab-emboss-active bg-[#2B241C] border-[#DFB56E]/[0.34] text-[#F5F1E8] font-semibold'
    : 'impasto-tab-item impasto-tab-emboss-idle bg-[#1B1712]/92 hover:bg-[#251F18] border-[#F2E8D5]/[0.09] hover:border-[#DFB56E]/[0.26] text-[var(--color-ink-secondary)] hover:text-[#F5F1E8]';
}

export const IMPASTO_SIDE_PANEL_CLASS = 'impasto-side-panel';

/**
 * Standard marker attributes for open side panels and slide-over drawers
 * whose impasto borders/seams stay faded & desaturated unless hovered.
 */
export function getImpastoSidePanelAttrs(isOpen: boolean): {
  className: string;
  'data-open': 'true' | 'false';
} {
  return {
    className: IMPASTO_SIDE_PANEL_CLASS,
    'data-open': isOpen ? 'true' : 'false',
  };
}
