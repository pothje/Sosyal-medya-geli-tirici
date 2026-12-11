import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getActiveSubAppForStage,
  getStageTransitionDirection,
  getSubAppTransitionDirection,
  resolveSlideMotionSpec,
  resolveTransitionClassName,
} from './stageTransition';

test('getStageTransitionDirection computes chronological forward, backward, and neutral directions', () => {
  assert.equal(getStageTransitionDirection('design', 'production'), 1);
  assert.equal(getStageTransitionDirection('design', 'publish'), 1);
  assert.equal(getStageTransitionDirection('production', 'post'), 1);
  assert.equal(getStageTransitionDirection('post', 'publish'), 1);

  assert.equal(getStageTransitionDirection('publish', 'post'), -1);
  assert.equal(getStageTransitionDirection('publish', 'design'), -1);
  assert.equal(getStageTransitionDirection('post', 'design'), -1);

  assert.equal(getStageTransitionDirection('production', 'production'), 0);
});

test('getSubAppTransitionDirection tracks tab order within every production stage', () => {
  assert.equal(getSubAppTransitionDirection('design', 'overview', 'platforms'), 1);
  assert.equal(getSubAppTransitionDirection('design', 'platforms', 'hooks'), 1);
  assert.equal(getSubAppTransitionDirection('design', 'hooks', 'overview'), -1);

  assert.equal(getSubAppTransitionDirection('production', 'colab_studio', 'team'), 1);
  assert.equal(getSubAppTransitionDirection('production', 'team', 'colab_studio'), -1);

  assert.equal(getSubAppTransitionDirection('post', 'xray', 'delivery'), 1);
  assert.equal(getSubAppTransitionDirection('post', 'delivery', 'xray'), -1);

  assert.equal(getSubAppTransitionDirection('publish', 'seo', 'finance'), 1);
  assert.equal(getSubAppTransitionDirection('publish', 'finance', 'trends'), -1);
});

test('getActiveSubAppForStage extracts the matching sub-app key for the active stage', () => {
  assert.equal(
    getActiveSubAppForStage({
      projectStage: 'design',
      designSubApp: 'hooks',
      productionSubApp: 'colab_studio',
      postSubApp: 'xray',
      publishSubApp: 'seo',
    }),
    'hooks'
  );
  assert.equal(
    getActiveSubAppForStage({
      projectStage: 'publish',
      designSubApp: 'overview',
      productionSubApp: 'colab_studio',
      postSubApp: 'delivery',
      publishSubApp: 'finance',
    }),
    'finance'
  );
});

test('resolveSlideMotionSpec returns directional compositor offsets and collapses under reduced motion', () => {
  const forwardStage = resolveSlideMotionSpec('stage', 1, false);
  assert.ok(forwardStage.enterX > 0);
  assert.ok(forwardStage.exitX < 0);
  assert.ok(forwardStage.enterDurationSec > 0 && forwardStage.enterDurationSec <= 0.3);

  const backwardStage = resolveSlideMotionSpec('stage', -1, false);
  assert.equal(backwardStage.enterX, -forwardStage.enterX);
  assert.equal(backwardStage.exitX, -forwardStage.exitX);

  const subApp = resolveSlideMotionSpec('subapp', 1, false);
  assert.ok(Math.abs(subApp.enterX) < Math.abs(forwardStage.enterX));

  const reduced = resolveSlideMotionSpec('stage', 1, true);
  assert.equal(reduced.enterX, 0);
  assert.equal(reduced.exitX, 0);
  assert.ok(reduced.enterDurationSec <= 0.02);
});

test('resolveTransitionClassName omits animation on first paint and maps directional classes thereafter', () => {
  assert.equal(resolveTransitionClassName('stage', 1, false), '');
  assert.equal(resolveTransitionClassName('subapp', -1, false), '');
  assert.equal(resolveTransitionClassName('stage', 1, true), 'animate-stage-forward');
  assert.equal(resolveTransitionClassName('stage', -1, true), 'animate-stage-backward');
  assert.equal(resolveTransitionClassName('subapp', 1, true), 'animate-subapp-forward');
  assert.equal(resolveTransitionClassName('subapp', -1, true), 'animate-subapp-backward');
});
