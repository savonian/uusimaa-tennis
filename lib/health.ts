type HealthRecord = { provider: string; venue: string; status: string; code?: string; slots: number; ms: number; cache: string; checkedAt: string };
const shared = globalThis as typeof globalThis & { tennisHealth?: Map<string, HealthRecord> };
const records = shared.tennisHealth ??= new Map();
export function recordHealth(event: Omit<HealthRecord, "checkedAt">) { records.set(event.venue, { ...event, checkedAt: new Date().toISOString() }); }
export function healthSnapshot() { return [...records.values()]; }
