// DRAFT, NOT DEPLOYED. Cloudflare Worker: a scheduled run builds the feed (2 RSS fetches + Ajel list/articles) and stores ONE KV key.
// Requests read that key and drop any Ajel story older than its max verified age before replying, so a failed cron cannot extend full-text life.
// Optional secret AJEL_KEY (never in KV, never returned). Needs KV binding NEWS and a cron trigger.
import { buildFeed } from './feed.js';
import { pruneFeed } from './ajel-core.js';
const H = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
export default {
  async scheduled(_e, env) { const prev = await env.NEWS.get('feed', 'json'); const { feed } = await buildFeed(fetch, prev, env.AJEL_KEY); await env.NEWS.put('feed', JSON.stringify(feed)); },
  async fetch(_r, env) {
    const v = await env.NEWS.get('feed', 'json');
    return v ? new Response(JSON.stringify(pruneFeed(v)), { headers: H }) : new Response(JSON.stringify({ error: 'no data yet' }), { status: 503, headers: H });
  },
};
