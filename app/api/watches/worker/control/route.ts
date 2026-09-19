import { db, response, secretMatches } from '@/lib/watches/server';

function authorized(request: Request) {
  return secretMatches(request.headers.get('authorization')?.replace(/^Bearer /, '') || null, process.env.WATCH_WORKER_SECRET);
}
export async function GET(request: Request) {
  if (!authorized(request)) return response({ error: 'Unauthorized' }, 401);
  try {
    const { data, error } = await db().from('watch_control').select('paused,pilot_scope_limit,stop_at,updated_at').single();
    if (error) throw error;
    return response(data);
  } catch { return response({ error: 'Worker control unavailable' }, 503); }
}
export async function POST(request: Request) {
  if (!authorized(request)) return response({ error: 'Unauthorized' }, 401);
  try {
    const { paused, stopAt } = await request.json();
    if (paused === undefined && stopAt === undefined) return response({ error: 'Provide paused or stopAt' }, 400);
    if (paused !== undefined) {
      if (typeof paused !== 'boolean') return response({ error: 'Invalid pause state' }, 400);
      const { error } = await db().rpc('set_watch_worker_paused', { p_paused: paused });
      if (error) throw error;
    }
    if (stopAt !== undefined) {
      if (stopAt !== null && (typeof stopAt !== 'string' || !Number.isFinite(Date.parse(stopAt)))) return response({ error: 'Invalid stop time' }, 400);
      const { error } = await db().rpc('set_watch_worker_stop_at', { p_stop_at: stopAt });
      if (error) throw error;
    }
    const { data, error } = await db().from('watch_control').select('paused,pilot_scope_limit,stop_at,updated_at').single();
    if (error) throw error;
    return response(data);
  } catch { return response({ error: 'Worker control unavailable' }, 503); }
}
