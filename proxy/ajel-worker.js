// Ajel-only news worker. Cron pulls Ajel Wire into one KV key; requests serve it with expired full text dropped.
import { updateAjel, pruneFeed } from './ajel-core.js';
const H = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
export async function build(prev, key, now = Date.now()) {
  const r = await updateAjel(fetch, key, prev?.items, now);
  const pa = prev?.sources?.find(s => s.id === 'ajel');
  const sources = [{ id: 'ajel', name: 'صحيفة عاجل', ok: !!r.stats.listOk && !r.stats.halted, count: r.items.length, lastOkAt: r.stats.listOk ? now : (pa?.lastOkAt ?? 0) }];
  return { feed: pruneFeed({ version: 1, generatedAt: now, sources, items: r.items }, now), stats: r.stats };
}
export default {
  async scheduled(_e, env) { const prev = await env.NEWS.get('feed', 'json'); const { feed } = await build(prev, env.AJEL_KEY); await env.NEWS.put('feed', JSON.stringify(feed)); },
  async fetch(_r, env) {
    const v = await env.NEWS.get('feed', 'json');
    return v ? new Response(JSON.stringify(pruneFeed(v)), { headers: H }) : new Response(JSON.stringify({ error: 'no data yet' }), { status: 503, headers: H });
  },
};
