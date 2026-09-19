import { db, userDb, response } from '@/lib/watches/server';
import { validateWatch } from '@/lib/watches/model';
export async function GET(request: Request) {
  try {
    const { client } = await userDb(request);
    const { data: watches, error } = await client.from('watches').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    const ids = (watches || []).map(w => w.id);
    const coverage = ids.length ? await db().from('watch_scope_status').select('watch_id,scope,last_attempt_at,last_success_at,status,error_code').in('watch_id', ids).order('scope') : { data: [], error: null };
    if (coverage.error) throw coverage.error;
    return response({ watches, coverage: coverage.data, staleAfterSeconds: 900 });
  }
  catch { return response({ error: 'Sign in or check watch service configuration' }, 401); }
}
export async function POST(request: Request) {
  try { const { client } = await userDb(request); const spec = validateWatch(await request.json()); const { data, error } = await client.rpc('create_watch', { p_spec: spec }); if (error) throw error; return response(data, 201); }
  catch (e) { return response({ error: e instanceof Error ? e.message : 'Could not create watch (limit: 10)' }, 400); }
}
export async function PATCH(request: Request) {
  try { const { client } = await userDb(request); const { id, paused } = await request.json(); if (typeof paused !== 'boolean') throw new Error(); const { data, error } = await client.rpc('set_watch_paused', { p_watch: id, p_paused: paused }); if (error || !data) throw new Error(); return response({ ok: true }); }
  catch { return response({ error: 'Watch not found or sign in required' }, 404); }
}
export async function DELETE(request: Request) {
  try { const { client } = await userDb(request); const { id } = await request.json(); const { data, error } = await client.from('watches').delete().eq('id', id).select('id'); if (error || !data?.length) throw new Error(); return response({ ok: true }); }
  catch { return response({ error: 'Watch not found or sign in required' }, 404); }
}
