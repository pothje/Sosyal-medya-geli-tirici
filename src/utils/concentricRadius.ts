/**
 * Concentric Border-Radius Geometry (Eş Merkezli Köşe Yarıçapı Matematiği)
 *
 * For a nested rounded rectangle inside a parent rounded container to share the
 * exact same quarter-circle (π/2) arc center point and maintain a constant radial
 * gap along the entire corner curve:
 *
 *   r_outer = r_inner + padding + borderWidth
 *   r_inner = max(0, r_outer - padding - borderWidth)
 *
 * The quarter-circle arc length delta between outer and inner edges is:
 *   Δs = (π / 2) * (r_outer - r_inner)
 */

export interface ConcentricPairSpec {
  id: string;
  outerRadiusPx: number;
  paddingPx: number;
  borderPx?: number;
  innerRadiusPx: number;
}

export function computeConcentricInnerRadius(
  outerRadiusPx: number,
  paddingPx: number,
  borderPx = 0
): number {
  return Math.max(0, Math.round(outerRadiusPx - paddingPx - borderPx));
}

export function computeConcentricOuterRadius(
  innerRadiusPx: number,
  paddingPx: number,
  borderPx = 0
): number {
  return Math.max(0, Math.round(innerRadiusPx + paddingPx + borderPx));
}

/**
 * Quarter-circle (π/2) arc-length difference between outer and inner corners.
 * When corners are strictly concentric, Δs equals (π/2) * (padding + borderWidth).
 */
export function computeCornerArcLengthDelta(
  outerRadiusPx: number,
  innerRadiusPx: number
): number {
  return (Math.PI / 2) * Math.max(0, outerRadiusPx - innerRadiusPx);
}

/**
 * Checks whether an outer/inner radius pair satisfies concentricity within a
 * sub-pixel tolerance (default 1px to account for 1px hairline borders).
 */
export function isConcentricPair(
  spec: ConcentricPairSpec,
  tolerancePx = 1
): boolean {
  const expectedInner = computeConcentricInnerRadius(
    spec.outerRadiusPx,
    spec.paddingPx,
    spec.borderPx ?? 0
  );
  return Math.abs(expectedInner - spec.innerRadiusPx) <= tolerancePx;
}

/**
 * Single source of truth for ParçaStrateji's concentric corner scale.
 * Every nested container & button inherits exact geometric harmony.
 */
export const STUDIO_CONCENTRIC_RADII = {
  shell: 28,
  hero: 26,
  heroEmptyPadding: 16,
  heroEmptyInner: 10, // 26 - 16 = 10
  heroPhotoPadding: 12,
  heroEditorialGlass: 14, // 26 - 12 = 14
  heroActionBarOuter: 14, // 26 - 12 = 14
  heroActionBarPadding: 4,
  heroActionBarButton: 10, // 14 - 4 = 10
  moduleOuter: 26, // p-4 (16px) -> inner 10px across all viewports
  modulePadding: 16,
  inset: 10, // exact concentric child of hero & module (26 - 16 = 10)
  platformCard: 26,
  workflowDockOuter: 18,
  workflowDockPadding: 6,
  workflowDockTab: 12, // 18 - 6 = 12
  tabBarOuter: 14,
  tabBarPadding: 4,
  tabBarButton: 10, // 14 - 4 = 10
  segmentedCompactOuter: 10,
  segmentedCompactPadding: 3,
  segmentedCompactButton: 7, // 10 - 3 = 7
  buttonPrimary: 10,
  buttonSecondary: 10,
  buttonCompact: 8,
  input: 10,
} as const;

export const STUDIO_CONCENTRIC_PAIRS: ConcentricPairSpec[] = [
  {
    id: 'hero-empty-dropzone',
    outerRadiusPx: STUDIO_CONCENTRIC_RADII.hero,
    paddingPx: STUDIO_CONCENTRIC_RADII.heroEmptyPadding,
    innerRadiusPx: STUDIO_CONCENTRIC_RADII.heroEmptyInner,
  },
  {
    id: 'hero-editorial-glass',
    outerRadiusPx: STUDIO_CONCENTRIC_RADII.hero,
    paddingPx: STUDIO_CONCENTRIC_RADII.heroPhotoPadding,
    innerRadiusPx: STUDIO_CONCENTRIC_RADII.heroEditorialGlass,
  },
  {
    id: 'hero-photo-actions-bar',
    outerRadiusPx: STUDIO_CONCENTRIC_RADII.heroActionBarOuter,
    paddingPx: STUDIO_CONCENTRIC_RADII.heroActionBarPadding,
    innerRadiusPx: STUDIO_CONCENTRIC_RADII.heroActionBarButton,
  },
  {
    id: 'module-inset',
    outerRadiusPx: STUDIO_CONCENTRIC_RADII.moduleOuter,
    paddingPx: STUDIO_CONCENTRIC_RADII.modulePadding,
    innerRadiusPx: STUDIO_CONCENTRIC_RADII.inset,
  },
  {
    id: 'workflow-dock',
    outerRadiusPx: STUDIO_CONCENTRIC_RADII.workflowDockOuter,
    paddingPx: STUDIO_CONCENTRIC_RADII.workflowDockPadding,
    innerRadiusPx: STUDIO_CONCENTRIC_RADII.workflowDockTab,
  },
  {
    id: 'studio-tab-bar',
    outerRadiusPx: STUDIO_CONCENTRIC_RADII.tabBarOuter,
    paddingPx: STUDIO_CONCENTRIC_RADII.tabBarPadding,
    innerRadiusPx: STUDIO_CONCENTRIC_RADII.tabBarButton,
  },
  {
    id: 'compact-segmented-switch',
    outerRadiusPx: STUDIO_CONCENTRIC_RADII.segmentedCompactOuter,
    paddingPx: STUDIO_CONCENTRIC_RADII.segmentedCompactPadding,
    innerRadiusPx: STUDIO_CONCENTRIC_RADII.segmentedCompactButton,
  },
];
