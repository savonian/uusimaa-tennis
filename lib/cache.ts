type Entry<T> = { value: T; expires: number };
export class CapacityError extends Error {}
// Bounded, process-local TTL cache. Concurrent callers share the same promise.
export class RequestCache {
  private entries = new Map<string, Entry<unknown>>();
  private inflight = new Map<string, Promise<unknown>>();
  constructor(private limit = 256, private clock = Date.now) {}
  async get<T>(key: string, ttl: number, loader: () => Promise<T>): Promise<{ value: T; hit: boolean }> {
    const entry = this.entries.get(key);
    if (entry && entry.expires > this.clock()) return { value: entry.value as T, hit: true };
    const pending = this.inflight.get(key);
    if (pending) return { value: await pending as T, hit: true };
    const promise = Promise.resolve().then(loader).then(value => {
      this.entries.delete(key);
      if (this.entries.size >= this.limit) this.entries.delete(this.entries.keys().next().value!);
      this.entries.set(key, { value, expires: this.clock() + ttl });
      return value;
    }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, promise);
    return { value: await promise, hit: false };
  }
}
export const providerCache = new RequestCache();
export function concurrencyLimit(max: number, maxQueued = 16, waitMs = 15000) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= max) {
      if (queue.length >= maxQueued) throw new CapacityError("Availability queue is full");
      await new Promise<void>((resolve, reject) => {
        const grant = () => { clearTimeout(timer); resolve(); };
        const timer = setTimeout(() => {
          const index = queue.indexOf(grant);
          if (index >= 0) queue.splice(index, 1);
          reject(new CapacityError("Availability queue timed out"));
        }, waitMs);
        queue.push(grant);
      });
    }
    else active++;
    try { return await fn(); }
    finally { const next = queue.shift(); if (next) next(); else active--; }
  };
}
