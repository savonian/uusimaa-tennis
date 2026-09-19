type Bucket = { used: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 1024;

export function requestClientKey(headers: Headers) {
  const forwarded = headers.get('x-vercel-forwarded-for') || headers.get('x-forwarded-for');
  return forwarded?.split(',')[0]?.trim() || 'unknown';
}

export function takeRequestBudget(key: string, cost: number, now = Date.now(), limit = 42, windowMs = 60_000) {
  if (!Number.isInteger(cost) || cost < 1) return { allowed: false, retryAfterSeconds: 60 };
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) bucket = { used: 0, resetAt: now + windowMs };
  const allowed = bucket.used + cost <= limit;
  if (allowed) bucket.used += cost;
  buckets.set(key, bucket);
  if (buckets.size > MAX_BUCKETS) {
    for (const [candidate, value] of buckets) {
      if (value.resetAt <= now || candidate !== key) buckets.delete(candidate);
      if (buckets.size <= MAX_BUCKETS) break;
    }
  }
  return { allowed, retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
}

export function resetRequestBudgetForTests() { buckets.clear(); }
