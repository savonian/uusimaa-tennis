import 'server-only';
import { db, env } from './server';
import { fresh, matches, slotKey, type Watch } from './model';
import { queryVenue } from '../availability';
import { venues } from '../venues';
import { TelegramAdapter } from './notifications';
import { providerBackoffSeconds } from './capacity';

export async function runWorker() {
  const client = db();
  const check = <T>(r: { data: T; error: unknown }): T => { if (r.error) throw new Error('Watch database operation failed'); return r.data; };
  const work = check(await client.rpc('claim_watch_work'));
  if (work?.status === 'paused') return { status: 'paused' };
  if (!work) return { status: 'busy' };
  const deadline = Date.now() + 42000;
  try {
    const scope = work.scope;
    if (scope?.key) {
      const venue = venues.find(v => v.id === scope.venue)!;
      const health = check(await client.from('watch_health').select('*').eq('provider', venue.provider).maybeSingle());
      if (!health || Date.parse(health.retry_at) <= Date.now()) {
        const watches = check(await client.from('watches').select('*').eq('paused', false).limit(200)) as Watch[];
        const matchingWatches = watches.filter(w => w.spec.venueIds.includes(scope.venue) && scope.day >= w.spec.firstDate && scope.day <= w.spec.lastDate);
        const result = await queryVenue(venue, scope.day);
        const healthy = fresh(result, Date.now());
        const failures = healthy ? 0 : Math.min(10, (health?.failures || 0) + 1);
        check(await client.from('watch_health').upsert({ provider: venue.provider, failures, retry_at: new Date(Date.now() + (healthy ? 30000 : providerBackoffSeconds(failures) * 1000)).toISOString(), checked_at: new Date().toISOString(), status: healthy ? 'ok' : 'unknown' }));
        check(await client.from('watch_snapshots').upsert({ scope: scope.key, result, checked_at: new Date().toISOString() }));
        const status = healthy ? 'ok' : result.status === 'ok' ? 'stale' : result.status;
        if (Date.now() < deadline) check(await client.rpc('record_watch_batch', { p_token: work.token, p_scope: scope.key, p_matches: matchingWatches.map(w => ({ watch: w.id, slots: healthy ? matches(w, result, scope.day).map(slot => ({key:slotKey(slot),slot})) : [] })), p_status: status, p_error: result.error?.code || null, p_observed_at: result.fetchedAt }));
      }
    }
    const freshnessSeconds = Math.max(60, Math.min(300, Number(process.env.WATCH_DELIVERY_FRESHNESS_SECONDS) || 180));
    const freshAfter = new Date(Date.now() - freshnessSeconds * 1000).toISOString();
    check(await client.from('notification_events').update({ state: 'cancelled' }).eq('state', 'pending').lt('slot->>fetchedAt', freshAfter));
    const events = check(await client.from('notification_events').select('id').eq('state', 'pending').lt('attempts',5).gte('slot->>fetchedAt',freshAfter).lte('retry_at', new Date().toISOString()).order('created_at').limit(20));
    const adapter = new TelegramAdapter(env('TELEGRAM_BOT_TOKEN'));
    let sent = 0;
    for (let offset = 0; offset < (events || []).length && Date.now() <= deadline; offset += 4) {
      const outcomes = await Promise.all((events || []).slice(offset, offset + 4).map(async event => {
        const delivery = check(await client.rpc('claim_delivery', { p_token: work.token, p_event: event.id, p_fresh_after: freshAfter }));
        if (!delivery) return 0;
        const outcome = await adapter.send(delivery.chat, delivery.slot);
        check(await client.from('delivery_attempts').update({ outcome: outcome.outcome, message_id: outcome.messageId }).eq('id', delivery.attempt));
        check(await client.from('notification_events').update({ state: outcome.outcome === 'retry' ? 'pending' : outcome.outcome, retry_at: new Date(Date.now() + (outcome.retrySeconds || 60) * 1000).toISOString() }).eq('id', event.id).eq('state', 'sending'));
        return outcome.outcome === 'sent' ? 1 : 0;
      }));
      sent += outcomes.reduce<number>((sum, value) => sum + value, 0);
    }
    return { status: 'checked', sent };
  } finally {
    // Token fencing prevents an expired invocation releasing a newer claim.
    await client.from('watch_lease').update({ until_at: new Date().toISOString() }).eq('token', work.token);
  }
}
