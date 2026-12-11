/**
 * Schedules ResizeObserver notifications on the next animation frame and
 * coalesces bursts so synchronous DOM/state mutations inside resize callbacks
 * can never trigger "ResizeObserver loop completed with undelivered notifications."
 */
export function observeElementResize(
  element: Element,
  onResize: (entry: ResizeObserverEntry) => void
): () => void {
  if (typeof ResizeObserver === 'undefined') {
    return () => {};
  }

  let rafId: number | null = null;
  let latestEntry: ResizeObserverEntry | null = null;
  let disconnected = false;

  const observer = new ResizeObserver((entries) => {
    const entry = entries[entries.length - 1];
    if (!entry) return;
    latestEntry = entry;
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      if (disconnected || !latestEntry) return;
      const entryToDeliver = latestEntry;
      latestEntry = null;
      onResize(entryToDeliver);
    });
  });

  observer.observe(element);

  return () => {
    disconnected = true;
    latestEntry = null;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    observer.disconnect();
  };
}

/**
 * Pure guard used for width-driven auto-sizing textareas so self-induced height
 * mutations never re-trigger resize work.
 */
export function hasRoundedDimensionChanged(
  previousPx: number | null,
  nextPx: number
): boolean {
  const rounded = Math.round(nextPx);
  if (rounded <= 0) return false;
  return previousPx === null || Math.round(previousPx) !== rounded;
}
