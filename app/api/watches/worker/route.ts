import { response, secretMatches } from '@/lib/watches/server';
import { runWorker } from '@/lib/watches/worker';
export const runtime = 'nodejs';
export const maxDuration = 60;
export async function POST(request: Request) {
  if (!secretMatches(request.headers.get('authorization')?.replace(/^Bearer /, '') || null, process.env.WATCH_WORKER_SECRET)) return response({ error: 'Unauthorized' }, 401);
  if (process.env.WATCH_WORKER_ENABLED !== 'true') return response({ status: 'disabled' }, 503);
  try { return response(await runWorker()); } catch { return response({ error: 'Watch worker failed; inspect database health and delivery attempts' }, 503); }
}
