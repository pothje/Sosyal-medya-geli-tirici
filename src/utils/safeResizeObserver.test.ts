import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasRoundedDimensionChanged,
  observeElementResize,
} from './safeResizeObserver';

test('hasRoundedDimensionChanged ignores zero/unchanged dimensions and detects real width deltas', () => {
  assert.equal(hasRoundedDimensionChanged(null, 0), false);
  assert.equal(hasRoundedDimensionChanged(null, 320.2), true);
  assert.equal(hasRoundedDimensionChanged(320, 320.4), false);
  assert.equal(hasRoundedDimensionChanged(320, 321.1), true);
});

test('observeElementResize coalesces burst notifications into a single animation frame and cancels on cleanup', () => {
  const originalRO = globalThis.ResizeObserver;
  const originalWindow = (globalThis as { window?: unknown }).window;

  let observerCb: ((entries: ResizeObserverEntry[]) => void) | undefined;
  let disconnected = false;
  let nextFrameId = 1;
  const frames = new Map<number, FrameRequestCallback>();

  class MockResizeObserver {
    constructor(cb: (entries: ResizeObserverEntry[]) => void) {
      observerCb = cb;
    }
    observe() {}
    unobserve() {}
    disconnect() {
      disconnected = true;
    }
  }

  const emitWidth = (width: number) => {
    assert.ok(observerCb, 'ResizeObserver callback should be registered');
    observerCb([{ contentRect: { width } } as ResizeObserverEntry]);
  };

  (globalThis as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver =
    MockResizeObserver as unknown as typeof ResizeObserver;
  (globalThis as unknown as { window: unknown }).window = {
    requestAnimationFrame(cb: FrameRequestCallback) {
      const id = nextFrameId++;
      frames.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id: number) {
      frames.delete(id);
    },
  };

  try {
    const deliveredWidths: number[] = [];
    const cleanup = observeElementResize({} as Element, (entry) => {
      deliveredWidths.push(entry.contentRect.width);
    });

    emitWidth(400);
    emitWidth(420);
    emitWidth(450);

    // Nothing fires synchronously inside the ResizeObserver callback
    assert.deepEqual(deliveredWidths, []);
    assert.equal(frames.size, 1);

    // Flush scheduled rAF: only latest coalesced entry is delivered once
    const [cb] = [...frames.values()];
    frames.clear();
    cb(16);
    assert.deepEqual(deliveredWidths, [450]);

    // Queue another resize and disconnect before rAF executes -> must cancel cleanly
    emitWidth(500);
    assert.equal(frames.size, 1);
    cleanup();
    assert.equal(disconnected, true);
    assert.equal(frames.size, 0);
  } finally {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver =
      originalRO;
    (globalThis as unknown as { window: unknown }).window = originalWindow;
  }
});
