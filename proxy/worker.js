// Stateless read-only proxy for Modarraj scores. The football-data.org key lives only in env.FOOTBALL_TOKEN
// (never in the browser or repository). For a Cloudflare Worker; not deployed.
// Free plan: 12 competitions, delayed scores, 10 calls per minute, so responses are cached for 5 minutes.
const API = 'https://api.football-data.org/v4';
const COMP = /^(PL|PD|SA|BL1|FL1|CL|WC|EC|DED|PPL|ELC|BSA)$/;
export function route(url) {
  const m = url.pathname.match(/^\/matches\/([A-Z0-9]{2,3})$/);
  return m && COMP.test(m[1]) ? `/competitions/${m[1]}/matches?status=FINISHED,SCHEDULED,TIMED,IN_PLAY,PAUSED&limit=20` : null;
}
export default {
  async fetch(request, env, ctx, upstream = fetch) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const cors = { 'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : 'null', Vary: 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET' } });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
    if (!allowed.includes(origin)) return new Response('Forbidden', { status: 403, headers: cors });
    const target = route(new URL(request.url));
    if (!target) return new Response('Not found', { status: 404, headers: cors });
    const res = await upstream(API + target, { headers: { 'X-Auth-Token': env.FOOTBALL_TOKEN, Accept: 'application/json' } });
    if (res.status === 429) return new Response('Busy', { status: 503, headers: { ...cors, 'Retry-After': res.headers.get('Retry-After') || '30' } });
    if (!res.ok) return new Response('Upstream error', { status: 502, headers: cors });
    return new Response(res.body, { status: 200, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' } });
  },
};
