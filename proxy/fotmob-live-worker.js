// EXPERIMENTAL cached read-only live-score proxy for Modarraj on an UNOFFICIAL FotMob endpoint. NOT deployed, DISABLED by default
// (needs env.FOTMOB_ENABLED === '1'). Terms: FotMob's site footer does not permit automatic or systematic use, so enabling
// this in production is the owner's decision and risk. The code never tries to get around blocks: on 403/429/HTML it stops
// calling upstream (latched off: no automatic recovery) and serves the last good copy (marked stale) or 503 until the owner
// reviews and sets a new env.FOTMOB_EPOCH value. Test limits: env.MAX_UPSTREAM_CALLS and env.TEST_ENDS_AT (ms epoch) are hard stops.
const BASE = 'https://www.fotmob.com/api/data/matches';
// live/soon are PROPOSED defaults, not a verified provider limit or an accepted product requirement. The owner can set
// env.LIVE_TTL_SECONDS (floor 10 s) to refresh faster or slower; display polling by visitors is a separate setting.
export const TTL = { live: 60, soon: 60, idle: 600, other: 3600, blocked: 604800, maxStale: 1800 }; // seconds
export const ymd = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(ms).replaceAll('-', '');
export const dates = (now) => [0, 1, 2].map(i => ymd(now + i * 86400000));
export const url = (d) => `${BASE}?date=${d}&timezone=Africa%2FCairo&ccode3=EGY`;
// Same compact shape as the static snapshot (src/fmsnapshot.json) plus the live minute.
export function normalize(raw) {
  const events = [];
  for (const l of raw.leagues || []) {
    const nm = l.name + (l.ccode && l.ccode !== 'INT' ? ` (${l.ccode})` : '');
    for (const m of l.matches || []) {
      const s = m.status || {};
      const st = s.finished ? 'post' : s.started ? 'in' : 'pre';
      const e = { id: String(m.id), l: nm, h: m.home.name, a: m.away.name, hs: m.home.score ?? null, as: m.away.score ?? null, st, utc: s.utcTime, x: !!s.cancelled };
      if (st === 'in' && s.ongoing && s.liveTime) e.min = String(s.liveTime.short || '').replace(/[\u200e\u2019']/g, '');
      events.push(e);
    }
  }
  return events;
}
// How long this date's copy may be served. Only today's list changes minute to minute.
export function ttlFor(events, isToday, now, liveTtl = TTL.live) {
  if (!isToday) return TTL.other;
  if (events.some(e => e.st === 'in' && !e.x)) return liveTtl;
  if (events.some(e => e.st === 'pre' && !e.x && Date.parse(e.utc) - now < 15 * 60000)) return liveTtl;
  return TTL.idle;
}
const inflight = new Map(); // per isolate: concurrent misses for one date share one upstream call
function memoryCache() { // default store: Cloudflare Cache API (per data centre, not global)
  const c = caches.default; const k = (n) => new Request('https://modarraj-fm.internal/' + n);
  return {
    get: async (n) => { const r = await c.match(k(n)); return r ? r.json() : null; },
    put: async (n, v, ttl) => c.put(k(n), new Response(JSON.stringify(v), { headers: { 'Cache-Control': `public, max-age=${ttl}` } })),
  };
}
async function refresh(d, isToday, deps) {
  const { upstream, store, now, liveTtl, epoch, maxCalls, endsAt } = deps;
  if (endsAt && now() >= endsAt) return { error: 'ended' };
  if (maxCalls) { const n = (await store.get('calls')) || { n: 0 }; if (n.n >= maxCalls) return { error: 'budget' }; await store.put('calls', { n: n.n + 1 }, TTL.blocked); }
  const res = await upstream(url(d), { headers: { Accept: 'application/json' } });
  const ct = res.headers?.get?.('content-type') || '';
  if (res.status === 403 || res.status === 429 || (res.ok && !ct.includes('json'))) {
    await store.put('blocked', { epoch, at: now(), status: res.status }, TTL.blocked);
    return { error: 'blocked' };
  }
  if (!res.ok) return { error: 'upstream' };
  const events = normalize(await res.json());
  const rec = { d, fetchedAt: now(), ttl: ttlFor(events, isToday, now(), liveTtl), events };
  await store.put('d' + d, rec, TTL.maxStale + rec.ttl);
  return { rec };
}
export default {
  async fetch(request, env, ctx, deps = {}) {
    const now = deps.now || Date.now, upstream = deps.upstream || fetch, store = deps.store || memoryCache();
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const cors = { 'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : 'null', Vary: 'Origin' };
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
    if (env.FOTMOB_ENABLED !== '1') return new Response('Disabled', { status: 503, headers: cors });
    if (!allowed.includes(origin)) return new Response('Forbidden', { status: 403, headers: cors });
    if (new URL(request.url).pathname !== '/live') return new Response('Not found', { status: 404, headers: cors });
    const t = now(); const ds = dates(t);
    const liveTtl = Math.max(10, Number(env.LIVE_TTL_SECONDS) || TTL.live);
    const epoch = env.FOTMOB_EPOCH || '0';
    const blocked = await store.get('blocked'); const coolingDown = !!blocked && blocked.epoch === epoch; // latched until the owner changes FOTMOB_EPOCH
    const parts = await Promise.all(ds.map(async (d, i) => {
      const cached = await store.get('d' + d);
      if (cached && cached.fetchedAt + cached.ttl * 1000 > t) return cached;
      const usable = cached && t - cached.fetchedAt < TTL.maxStale * 1000 ? cached : null;
      if (coolingDown) return usable && { ...usable, stale: true };
      if (!inflight.has(d)) inflight.set(d, refresh(d, i === 0, { upstream, store, now, liveTtl, epoch, maxCalls: Number(env.MAX_UPSTREAM_CALLS) || 0, endsAt: Number(env.TEST_ENDS_AT) || 0 }).finally(() => inflight.delete(d)));
      const r = await inflight.get(d);
      return r.rec || (usable && { ...usable, stale: true });
    }));
    if (parts.every(p => !p)) return new Response('Unavailable', { status: 503, headers: { ...cors, 'Retry-After': '60' } });
    const fetchedAt = Math.min(...parts.filter(Boolean).map(p => p.fetchedAt));
    const body = { fetchedAt, stale: parts.some(p => !p || p.stale), missingDates: ds.filter((_, i) => !parts[i]), events: parts.filter(Boolean).flatMap(p => p.events) };
    return new Response(JSON.stringify(body), { status: 200, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=30' } });
  },
};
