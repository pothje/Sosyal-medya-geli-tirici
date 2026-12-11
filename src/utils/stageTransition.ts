/**
 * Directional Stage & Sub-App Transition Choreography Helpers.
 *
 * Computes chronological forward (+1) / backward (-1) motion direction across
 * the 4 production stages (01 Tasarım -> 02 Prodüksiyon -> 03 Post-Prodüksiyon -> 04 Yayın & Büyüme)
 * and their internal sub-app tabs, producing GPU compositor-only (`transform`, `opacity`)
 * motion variants with built-in `prefers-reduced-motion` support.
 */

import type {
  DesignSubAppId,
  PostSubAppId,
  ProductionSubAppId,
  ProjectStageId,
  PublishSubAppId,
  WorkspaceRoute,
} from './workspaceArchitecture';

export type TransitionDirection = 1 | -1 | 0;

export const PROJECT_STAGE_ORDER: readonly ProjectStageId[] = [
  'design',
  'production',
  'post',
  'publish',
] as const;

const DESIGN_SUBAPP_ORDER: readonly DesignSubAppId[] = ['overview', 'platforms', 'hooks'];
const PRODUCTION_SUBAPP_ORDER: readonly ProductionSubAppId[] = ['colab_studio', 'team'];
const POST_SUBAPP_ORDER: readonly PostSubAppId[] = ['xray', 'delivery'];
const PUBLISH_SUBAPP_ORDER: readonly PublishSubAppId[] = ['seo', 'trends', 'finance'];

/** Smooth Apple-style deceleration curve (fast response, calm weighted settle) */
export const STAGE_EASE_CURVE = [0.22, 1, 0.36, 1] as const;

/** Quick exit curve so outgoing view clears crisply before incoming settles */
export const STAGE_EXIT_EASE = [0.4, 0, 1, 1] as const;

export function getStageOrderIndex(stage: ProjectStageId): number {
  const idx = PROJECT_STAGE_ORDER.indexOf(stage);
  return idx >= 0 ? idx : 0;
}

export function getStageTransitionDirection(
  from: ProjectStageId,
  to: ProjectStageId
): TransitionDirection {
  const delta = getStageOrderIndex(to) - getStageOrderIndex(from);
  if (delta > 0) return 1;
  if (delta < 0) return -1;
  return 0;
}

export function getActiveSubAppForStage(
  route: Pick<
    WorkspaceRoute,
    'projectStage' | 'designSubApp' | 'productionSubApp' | 'postSubApp' | 'publishSubApp'
  >
): string {
  switch (route.projectStage) {
    case 'design':
      return route.designSubApp;
    case 'production':
      return route.productionSubApp;
    case 'post':
      return route.postSubApp;
    case 'publish':
      return route.publishSubApp;
  }
}

export function getSubAppOrderIndex(stage: ProjectStageId, subApp: string): number {
  switch (stage) {
    case 'design':
      return Math.max(0, DESIGN_SUBAPP_ORDER.indexOf(subApp as DesignSubAppId));
    case 'production':
      return Math.max(0, PRODUCTION_SUBAPP_ORDER.indexOf(subApp as ProductionSubAppId));
    case 'post':
      return Math.max(0, POST_SUBAPP_ORDER.indexOf(subApp as PostSubAppId));
    case 'publish':
      return Math.max(0, PUBLISH_SUBAPP_ORDER.indexOf(subApp as PublishSubAppId));
  }
}

export function getSubAppTransitionDirection(
  stage: ProjectStageId,
  fromSubApp: string,
  toSubApp: string
): TransitionDirection {
  const delta = getSubAppOrderIndex(stage, toSubApp) - getSubAppOrderIndex(stage, fromSubApp);
  if (delta > 0) return 1;
  if (delta < 0) return -1;
  return 0;
}

export interface MotionSlideSpec {
  enterX: number;
  exitX: number;
  enterDurationSec: number;
  exitDurationSec: number;
}

/**
 * Resolves compositor-only horizontal slide offsets and durations.
 * Automatically collapses motion distances to 0 when reduced motion is preferred.
 */
export function resolveSlideMotionSpec(
  level: 'stage' | 'subapp',
  direction: TransitionDirection,
  reducedMotion: boolean
): MotionSlideSpec {
  if (reducedMotion) {
    return {
      enterX: 0,
      exitX: 0,
      enterDurationSec: 0.01,
      exitDurationSec: 0.01,
    };
  }

  const dir = direction === 0 ? 1 : direction;
  if (level === 'stage') {
    return {
      enterX: dir * 28,
      exitX: dir * -18,
      enterDurationSec: 0.24,
      exitDurationSec: 0.13,
    };
  }

  return {
    enterX: dir * 16,
    exitX: dir * -12,
    enterDurationSec: 0.2,
    exitDurationSec: 0.11,
  };
}

/**
 * Resolves the compositor-only CSS animation class for stage or sub-app switches.
 * Returns empty string on initial mount (`hasNavigated === false`) for zero-latency first paint.
 */
export function resolveTransitionClassName(
  level: 'stage' | 'subapp',
  direction: TransitionDirection,
  hasNavigated: boolean
): string {
  if (!hasNavigated) return '';
  if (level === 'stage') {
    return direction < 0 ? 'animate-stage-backward' : 'animate-stage-forward';
  }
  return direction < 0 ? 'animate-subapp-backward' : 'animate-subapp-forward';
}
