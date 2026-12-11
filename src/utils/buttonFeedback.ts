export type ButtonFeedbackTier =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'tab'
  | 'card';

export interface ButtonFeedbackOptions {
  active?: boolean;
  className?: string;
}

export interface TactilePhysicsSpec {
  hoverTranslateYPx: number;
  activeTranslateYPx: number;
  hoverScale: number;
  activeScale: number;
  hoverDurationMs: number;
  pressDurationMs: number;
  releaseDurationMs: number;
}

/**
 * Asymmetric tactile timing tokens calibrated for mechanical-switch crispness:
 * - Press-in snaps in 28ms (~1.7 frames @ 60Hz) so even rapid taps register a sharp detent.
 * - Hover lift responds in 85ms for immediate spatial feedback.
 * - Release springs back in 110ms with a taut deceleration curve.
 */
export const BUTTON_TACTILE_TIMINGS = {
  pressDurationMs: 28,
  hoverDurationMs: 85,
  releaseDurationMs: 110,
  cardHoverDurationMs: 110,
  cardPressDurationMs: 36,
  pressEasing: 'cubic-bezier(0.2, 0, 0, 1)',
  releaseEasing: 'cubic-bezier(0.18, 0.9, 0.24, 1)',
} as const;

export const BUTTON_TACTILE_PHYSICS: Record<ButtonFeedbackTier, TactilePhysicsSpec> = {
  primary: {
    hoverTranslateYPx: -1.5,
    activeTranslateYPx: 1.5,
    hoverScale: 1.022,
    activeScale: 0.952,
    hoverDurationMs: BUTTON_TACTILE_TIMINGS.hoverDurationMs,
    pressDurationMs: BUTTON_TACTILE_TIMINGS.pressDurationMs,
    releaseDurationMs: BUTTON_TACTILE_TIMINGS.releaseDurationMs,
  },
  secondary: {
    hoverTranslateYPx: -1.5,
    activeTranslateYPx: 1.5,
    hoverScale: 1.02,
    activeScale: 0.952,
    hoverDurationMs: BUTTON_TACTILE_TIMINGS.hoverDurationMs,
    pressDurationMs: BUTTON_TACTILE_TIMINGS.pressDurationMs,
    releaseDurationMs: BUTTON_TACTILE_TIMINGS.releaseDurationMs,
  },
  ghost: {
    hoverTranslateYPx: -1,
    activeTranslateYPx: 1,
    hoverScale: 1.024,
    activeScale: 0.942,
    hoverDurationMs: 80,
    pressDurationMs: BUTTON_TACTILE_TIMINGS.pressDurationMs,
    releaseDurationMs: 100,
  },
  tab: {
    hoverTranslateYPx: -1.5,
    activeTranslateYPx: 1.5,
    hoverScale: 1.018,
    activeScale: 0.952,
    hoverDurationMs: BUTTON_TACTILE_TIMINGS.hoverDurationMs,
    pressDurationMs: BUTTON_TACTILE_TIMINGS.pressDurationMs,
    releaseDurationMs: BUTTON_TACTILE_TIMINGS.releaseDurationMs,
  },
  card: {
    hoverTranslateYPx: -3.5,
    activeTranslateYPx: 1,
    hoverScale: 1.014,
    activeScale: 0.974,
    hoverDurationMs: BUTTON_TACTILE_TIMINGS.cardHoverDurationMs,
    pressDurationMs: BUTTON_TACTILE_TIMINGS.cardPressDurationMs,
    releaseDurationMs: 125,
  },
};

/**
 * Shared tactile interaction classes paired with src/index.css rules so every
 * button across the studio delivers consistent, razor-sharp hover lift,
 * grounded elevation shadow, and instant active-press detent.
 */
export const STUDIO_BUTTON_FEEDBACK: Record<ButtonFeedbackTier, string> = {
  primary: 'btn-tactile btn-tactile-primary',
  secondary: 'btn-tactile btn-tactile-secondary',
  ghost: 'btn-tactile btn-tactile-ghost',
  tab: 'btn-tactile btn-tactile-tab',
  card: 'btn-tactile btn-tactile-card',
};

export function resolveButtonFeedbackClass(
  tier: ButtonFeedbackTier,
  options: ButtonFeedbackOptions = {}
): string {
  const parts = [STUDIO_BUTTON_FEEDBACK[tier]];
  if (options.active) {
    parts.push('btn-tactile-selected');
  }
  if (options.className) {
    parts.push(options.className.trim());
  }
  return parts.filter(Boolean).join(' ');
}
