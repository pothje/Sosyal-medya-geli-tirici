import crypto from 'node:crypto';

export interface EfficiencyCacheOptions {
  maxEntries?: number;
  defaultTtlMs?: number;
  now?: () => number;
}

export interface EfficiencyCacheRunOptions {
  ttlMs?: number;
  bypassCache?: boolean;
}

export interface EfficiencyCacheRunResult<T> {
  value: T;
  cacheHit: boolean;
  coalesced: boolean;
  elapsedMs: number;
}

export interface EfficiencyCacheStats {
  entries: number;
  maxEntries: number;
  hits: number;
  misses: number;
  coalesced: number;
  evictions: number;
  inFlight: number;
}

interface CacheRecord<T> {
  value: T;
  expiresAt: number;
  createdAt: number;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function buildCacheKey(namespace: string, payload: unknown): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${namespace}::${stableStringify(payload)}`)
    .digest('hex');
  return `${namespace}:${hash}`;
}

export class EfficiencyCache {
  private readonly store = new Map<string, CacheRecord<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private readonly now: () => number;

  private hits = 0;
  private misses = 0;
  private coalescedCount = 0;
  private evictions = 0;

  constructor(options: EfficiencyCacheOptions = {}) {
    this.maxEntries = Math.max(8, Math.min(2000, Math.round(options.maxEntries ?? 160)));
    this.defaultTtlMs = Math.max(1_000, Math.round(options.defaultTtlMs ?? 15 * 60 * 1000));
    this.now = options.now ?? (() => Date.now());
  }

  get<T>(key: string): T | undefined {
    const rec = this.store.get(key);
    if (!rec) return undefined;
    if (rec.expiresAt <= this.now()) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh LRU order (Map preserves insertion order)
    this.store.delete(key);
    this.store.set(key, rec);
    return rec.value as T;
  }

  set<T>(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    const nowMs = this.now();
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, {
      value,
      createdAt: nowMs,
      expiresAt: nowMs + Math.max(500, ttlMs),
    });
    this.evictIfNeeded(nowMs);
  }

  async runCached<T>(
    namespace: string,
    keyPayload: unknown,
    producer: () => Promise<T>,
    options: EfficiencyCacheRunOptions = {}
  ): Promise<EfficiencyCacheRunResult<T>> {
    const started = this.now();
    const key = buildCacheKey(namespace, keyPayload);
    const bypass = Boolean(options.bypassCache);
    const ttlMs = options.ttlMs ?? this.defaultTtlMs;

    if (!bypass) {
      const cached = this.get<T>(key);
      if (cached !== undefined) {
        this.hits += 1;
        return {
          value: cached,
          cacheHit: true,
          coalesced: false,
          elapsedMs: Math.max(0, this.now() - started),
        };
      }

      const pending = this.inFlight.get(key) as Promise<T> | undefined;
      if (pending) {
        this.coalescedCount += 1;
        const value = await pending;
        return {
          value,
          cacheHit: true,
          coalesced: true,
          elapsedMs: Math.max(0, this.now() - started),
        };
      }
    }

    this.misses += 1;
    const task = (async () => {
      const value = await producer();
      this.set(key, value, ttlMs);
      return value;
    })();

    if (!bypass) {
      this.inFlight.set(key, task);
    }

    try {
      const value = await task;
      return {
        value,
        cacheHit: false,
        coalesced: false,
        elapsedMs: Math.max(0, this.now() - started),
      };
    } finally {
      if (!bypass && this.inFlight.get(key) === task) {
        this.inFlight.delete(key);
      }
    }
  }

  invalidateNamespace(namespace: string): number {
    const prefix = `${namespace}:`;
    let removed = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clear(): void {
    this.store.clear();
  }

  getStats(): EfficiencyCacheStats {
    this.pruneExpired(this.now());
    return {
      entries: this.store.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
      coalesced: this.coalescedCount,
      evictions: this.evictions,
      inFlight: this.inFlight.size,
    };
  }

  private pruneExpired(nowMs: number): void {
    for (const [k, rec] of this.store.entries()) {
      if (rec.expiresAt <= nowMs) {
        this.store.delete(k);
      }
    }
  }

  private evictIfNeeded(nowMs: number): void {
    this.pruneExpired(nowMs);
    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
      this.evictions += 1;
    }
  }
}

export const serverEfficiencyCache = new EfficiencyCache({
  maxEntries: 200,
  defaultTtlMs: 15 * 60 * 1000,
});
