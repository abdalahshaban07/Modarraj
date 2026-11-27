// Cached read-only fixtures proxy for Modarraj using the football-data.org FREE plan (Cloudflare Worker; NOT deployed).
// Terms (https://www.football-data.org/client/register): key is confidential and for ONE application/domain, must not be
// stored in an open-source repo (keep it only as the Worker secret FOOTBALL_TOKEN), attribution "Football data provided by
// the Football-Data.org API" must be shown on the site, team logos are NOT licensed (the app shows initials instead).
// Free plan: 12 competitions, 10 calls/minute, delayed scores. One upstream call per cache window serves all visitors.
const API = 'https://api.football-data.org/v4';
const COMPETITIONS = 'PL,PD,SA,BL1,FL1,CL,DED,PPL,ELC,BSA,EC,WC';
const TTL = 300; // seconds
export const day = (ms) => new Date(ms).toISOString().slice(0, 10);
export function target(now = Date.now()) {
  // Yesterday through +3 days (UTC) covers local today/tomorrow/day+2 and recent results; free plan allows up to 10 days.
  return `${API}/matches?dateFrom=${day(now - 86400000)}&dateTo=${day(now + 3 * 86400000)}&competitions=${COMPETITIONS}`;
}
export default {
  async fetch(request, env, ctx, upstream = fetch) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const cors = { 'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : 'null', Vary: 'Origin' };
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
    if (!allowed.includes(origin)) return new Response('Forbidden', { status: 403, headers: cors });
    if (new URL(request.url).pathname !== '/fixtures') return new Response('Not found', { status: 404, headers: cors });
    if (!env.FOOTBALL_TOKEN) return new Response('Not configured', { status: 503, headers: cors });
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const key = new Request('https://modarraj-fd.internal/fixtures');
    const hit = cache && await cache.match(key);
    if (hit) return new Response(hit.body, { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
    const res = await upstream(target(), { headers: { 'X-Auth-Token': env.FOOTBALL_TOKEN, Accept: 'application/json' } });
    if (res.status === 429) return new Response('Busy', { status: 503, headers: { ...cors, 'Retry-After': res.headers.get('Retry-After') || '60' } });
    if (!res.ok) return new Response('Upstream error', { status: 502, headers: cors });
    const body = await res.text();
    if (cache) ctx?.waitUntil(cache.put(key, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${TTL}` } })));
    return new Response(body, { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
  },
};
