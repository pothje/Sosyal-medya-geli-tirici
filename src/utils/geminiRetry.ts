export interface RetryPolicyOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export function extractApiErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const rec = err as Record<string, unknown>;
  if (typeof rec.status === 'number') return rec.status;
  if (typeof rec.code === 'number') return rec.code;
  if (rec.error && typeof rec.error === 'object') {
    const nested = rec.error as Record<string, unknown>;
    if (typeof nested.code === 'number') return nested.code;
    if (typeof nested.status === 'number') return nested.status;
  }
  return undefined;
}

export function isTransientGeminiError(err: unknown): boolean {
  const status = extractApiErrorStatus(err);
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    status === 503 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 504 ||
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    err instanceof SyntaxError ||
    /UNAVAILABLE|high demand|overloaded|RESOURCE_EXHAUSTED|rate limit|timeout|aborted|ECONNRESET|fetch failed/i.test(
      msg
    )
  );
}

export function computeBackoffDelayMs(
  attemptIndex: number,
  options: RetryPolicyOptions = {}
): number {
  const safeAttempt = Math.max(0, Math.floor(attemptIndex));
  const baseMs = Math.max(100, options.baseDelayMs ?? 800);
  const maxMs = Math.max(baseMs, options.maxDelayMs ?? 6000);
  return Math.min(maxMs, baseMs * Math.pow(2, safeAttempt));
}

export function computeJitteredBackoffDelayMs(
  attemptIndex: number,
  options: RetryPolicyOptions = {},
  randomFn: () => number = Math.random
): number {
  const base = computeBackoffDelayMs(attemptIndex, options);
  const maxMs = Math.max(base, options.maxDelayMs ?? 6000);
  const factor = 0.8 + Math.max(0, Math.min(1, randomFn())) * 0.4; // [0.8x .. 1.2x]
  return Math.min(maxMs, Math.round(base * factor));
}

export interface ModelHealthRecord {
  lastFailureMs: number;
  consecutiveFailures: number;
}

export interface ModelHealthTracker {
  markTransientFailure: (model: string, nowMs?: number) => void;
  markSuccess: (model: string) => void;
  isCoolingDown: (model: string, nowMs?: number) => boolean;
  orderModels: (primary: string, fallback: string, nowMs?: number) => [string, string];
  getRecord: (model: string) => ModelHealthRecord | undefined;
}

/**
 * Tracks transient 503/429 high-demand spikes per Gemini model with a soft cooldown
 * so concurrent endpoints immediately prefer whichever valid model is currently healthiest.
 */
export function createModelHealthTracker(cooldownMs = 45_000): ModelHealthTracker {
  const records = new Map<string, ModelHealthRecord>();

  const isCoolingDown = (model: string, nowMs: number = Date.now()): boolean => {
    const rec = records.get(model);
    if (!rec) return false;
    return nowMs - rec.lastFailureMs < cooldownMs;
  };

  return {
    markTransientFailure(model: string, nowMs: number = Date.now()) {
      const prev = records.get(model);
      const consecutiveFailures =
        prev && nowMs - prev.lastFailureMs < cooldownMs * 2
          ? prev.consecutiveFailures + 1
          : 1;
      records.set(model, { lastFailureMs: nowMs, consecutiveFailures });
    },
    markSuccess(model: string) {
      records.delete(model);
    },
    isCoolingDown,
    orderModels(primary: string, fallback: string, nowMs: number = Date.now()): [string, string] {
      const primaryHot = isCoolingDown(primary, nowMs);
      const fallbackHot = isCoolingDown(fallback, nowMs);
      if (primaryHot && !fallbackHot) {
        return [fallback, primary];
      }
      if (primaryHot && fallbackHot) {
        const pRec = records.get(primary)!;
        const fRec = records.get(fallback)!;
        if (fRec.consecutiveFailures < pRec.consecutiveFailures) {
          return [fallback, primary];
        }
      }
      return [primary, fallback];
    },
    getRecord(model: string) {
      return records.get(model);
    },
  };
}

export function buildResilientAttemptPlan(
  primary: string,
  fallback: string,
  maxAttempts = 4,
  nowMs: number = Date.now(),
  tracker?: ModelHealthTracker
): string[] {
  const count = Math.max(1, Math.min(6, Math.floor(maxAttempts)));
  const [first, second] = tracker
    ? tracker.orderModels(primary, fallback, nowMs)
    : ([primary, fallback] as [string, string]);
  const plan: string[] = [];
  for (let i = 0; i < count; i += 1) {
    plan.push(i % 2 === 0 ? first : second);
  }
  return plan;
}

export function shouldAutoRefreshCachedAlert(
  fetchedAtIso: string | null | undefined,
  nowMs: number,
  ttlMs: number
): boolean {
  if (!fetchedAtIso) return true;
  const parsedMs = Date.parse(fetchedAtIso);
  if (!Number.isFinite(parsedMs)) return true;
  const ageMs = nowMs - parsedMs;
  if (ageMs < 0) return false;
  return ageMs >= ttlMs;
}

export function formatShortErrorSummary(err: unknown): string {
  const status = extractApiErrorStatus(err);
  const msg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const compact = msg.replace(/\s+/g, ' ').trim().slice(0, 140);
  return status ? `HTTP ${status}: ${compact}` : compact;
}

export function areAllModelsCoolingDown(
  models: string[],
  tracker: ModelHealthTracker,
  nowMs: number = Date.now()
): boolean {
  if (models.length === 0) return false;
  return models.every((m) => tracker.isCoolingDown(m, nowMs));
}

/**
 * Formats transient retry status into concise, non-JSON operational telemetry
 * so handled fallback retries never emit raw Google API error JSON payloads.
 */
export function formatRetryTelemetry(err: unknown): string {
  const status = extractApiErrorStatus(err);
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');

  if (status === 503 || /UNAVAILABLE|high demand|overloaded/i.test(msg)) {
    return 'upstream_busy(503)';
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|rate limit/i.test(msg)) {
    return 'quota_busy(429)';
  }
  if (name === 'TimeoutError' || name === 'AbortError' || status === 504 || /timeout|aborted/i.test(msg)) {
    return 'request_timeout(504)';
  }
  if (err instanceof SyntaxError) {
    return 'malformed_json';
  }
  if (status) {
    return `upstream_status(${status})`;
  }
  return 'transient_network';
}

