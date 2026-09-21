import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'node:crypto';
export function env(name: string) { const value = process.env[name]; if (!value) throw new Error('Watch service is not configured'); return value; }
export function db(token?: string) {
  return createClient(env('NEXT_PUBLIC_SUPABASE_URL'), token ? env('NEXT_PUBLIC_SUPABASE_ANON_KEY') : env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}), fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(8000), cache: 'no-store' }) },
  });
}
export async function userDb(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new Error('Sign in required');
  const client = db(token);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user || data.user.is_anonymous) throw new Error('Sign in required');
  return { client, owner: data.user.id, user: data.user };
}
export function secretMatches(actual: string | null, expected: string | undefined) {
  if (!actual || !expected || expected.length < 32) return false;
  const a = Buffer.from(actual), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function response(data: unknown, status = 200) { return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } }); }
