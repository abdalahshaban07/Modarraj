import { describe, it, expect } from 'vitest';
import worker, { normalize, ttlFor, dates, TTL } from '../proxy/fotmob-live-worker.js';
import { liveToFeed } from './fmlive';
import f1 from './__fixtures__/fotmob-20261125-1437.json';
import f2 from './__fixtures__/fotmob-20261125-1438.json';
import f4 from './__fixtures__/fotmob-20261125-1440.json';

const NOW = Date.parse('2026-11-25T12:40:40Z'); // 2:40 PM Cairo, same day as the fixtures
const env = { FOTMOB_ENABLED: '1', ALLOWED_ORIGINS: 'https://modarraj.test' };
const req = (o = 'https://modarraj.test', m = 'GET', p = '/live') => new Request('https://w.test' + p, { method: m, headers: { Origin: o } });
const mem = () => { const m = new Map<string, unknown>(); return { m, get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: unknown) => { m.set(k, v); } }; };
const json = (b: unknown, status = 200, ct = 'application/json') => new Response(JSON.stringify(b), { status, headers: { 'content-type': ct } });
const empty = { leagues: [] };
function mk(map: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const upstream = async (u: string) => { calls.push(u); const d = new URL(u).searchParams.get('date')!; return json(map[d] ?? empty); };
  return { calls, upstream };
}
const run = (r: Request, deps: object, e: Record<string, string | undefined> = env) => worker.fetch(r, e, undefined, deps);

describe('fotmob live worker (local only, not deployed)', () => {
  it('is disabled unless FOTMOB_ENABLED=1 and checks origin/method', async () => {
    const u = mk(); const d = { upstream: u.upstream, store: mem(), now: () => NOW };
    expect((await run(req(), d, { ...env, FOTMOB_ENABLED: '' })).status).toBe(503);
    expect((await run(req('https://evil.test'), d)).status).toBe(403);
    expect((await run(req(undefined, 'POST'), d)).status).toBe(405);
    expect((await run(req(undefined, 'GET', '/x'), d)).status).toBe(404);
    expect(u.calls).toHaveLength(0);
  });
  it('normalizes the retained 2:40 PM response: 19 in play with minute and score, postponed kept', () => {
    const ev = normalize(f4); const live = ev.filter(e => e.st === 'in');
    expect(ev).toHaveLength(132); expect(live).toHaveLength(19);
    expect(live.every(e => e.min && /^\d+$/.test(e.min) && e.hs !== null)).toBe(true);
    expect(ev.filter(e => e.x)).toHaveLength(1);
    const k = ev.find(e => e.h === 'Kasetsart')!; expect(k).toMatchObject({ hs: 1, as: 1, st: 'in' });
    expect(normalize(f1).find(e => e.h === 'Kasetsart')).toMatchObject({ hs: 1, as: 0 }); // earlier read
  });
  it('picks refresh times: 60s while live, 10 min idle, 1 h for other days', () => {
    expect(ttlFor(normalize(f4), true, NOW)).toBe(60);
    expect(ttlFor(normalize(f4).filter(e => e.st !== 'in'), true, NOW)).toBe(TTL.idle); // nothing live, nothing about to start
    expect(ttlFor(normalize(f4), false, NOW)).toBe(3600);
    const soon = [{ st: 'pre', x: false, utc: new Date(NOW + 5 * 60000).toISOString() }];
    expect(ttlFor(soon, true, NOW)).toBe(60);
  });
  it('serves cached copy inside the window and refreshes once after it; score change shows up', async () => {
    const a = dates(NOW)[0]; let t = NOW; const store = mem();
    let src = { [a]: f1 } as Record<string, unknown>; const calls: string[] = [];
    const upstream = async (u: string) => { calls.push(u); const d = new URL(u).searchParams.get('date')!; return json(src[d] ?? empty); };
    const deps = { upstream, store, now: () => t };
    const b1 = await (await run(req(), deps)).json();
    expect(calls).toHaveLength(3); expect(b1.events.find((e: { h: string }) => e.h === 'Kasetsart').hs).toBe(1);
    expect(b1.events.find((e: { h: string; as: number }) => e.h === 'Kasetsart').as).toBe(0);
    t += 30000; await run(req(), deps); expect(calls).toHaveLength(3); // still fresh
    src = { [a]: f2 }; t += 31000; // 61s later: today's date expired (live), the other two (1h) did not
    const b2 = await (await run(req(), deps)).json();
    expect(calls).toHaveLength(4);
    expect(b2.events.find((e: { h: string }) => e.h === 'Kasetsart').as).toBe(1);
    expect(b2.fetchedAt).toBe(NOW); // freshness is the oldest part, so the UI never overstates
  });
  it('50 concurrent cold requests in one isolate make one upstream call per date', async () => {
    const u = mk({ [dates(NOW)[0]]: f1 }); const d = { upstream: u.upstream, store: mem(), now: () => NOW };
    const rs = await Promise.all(Array.from({ length: 50 }, () => run(req(), d)));
    expect(rs.every(r => r.status === 200)).toBe(true); expect(u.calls).toHaveLength(3);
  });
  it('latches off on 403/429/HTML: stale copy only, no retries, no auto recovery until FOTMOB_EPOCH changes', async () => {
    let t = NOW; const store = mem(); let mode: 'ok' | 'block' | 'html' | 'challenge' = 'ok'; const calls: number[] = [];
    const upstream = async () => { calls.push(t); return mode === 'block' ? new Response('no', { status: 403 }) : mode === 'html' ? json('<html>', 200, 'text/html') : mode === 'challenge' ? new Response('captcha', { status: 429 }) : json(f4); };
    const deps = { upstream, store, now: () => t };
    expect((await run(req(), deps)).status).toBe(200); const n = calls.length;
    mode = 'block'; t += 61000; const r = await run(req(), deps); const b = await r.json();
    expect(r.status).toBe(200); expect(b.stale).toBe(true); const n2 = calls.length; expect(n2).toBeGreaterThan(n);
    mode = 'ok'; t += 24 * 3600000; await run(req(), deps); expect(calls.length).toBe(n2); // a full day later: still latched
    const cold = mem(); mode = 'html'; const c = { upstream, store: cold, now: () => t };
    expect((await run(req(), c)).status).toBe(503); const n3 = calls.length;
    await run(req(), c); await run(req(), c); expect(calls.length).toBe(n3); // 503, and no retry storm
    mode = 'ok'; await run(req(), c, { ...env, FOTMOB_EPOCH: '2' }); expect(calls.length).toBeGreaterThan(n3); // owner review unlatches
    const ch = mem(); mode = 'challenge'; await run(req(), { upstream, store: ch, now: () => t }); const n4 = calls.length;
    await run(req(), { upstream, store: ch, now: () => t + 61000 }); expect(calls.length).toBe(n4);
  });
  it('test limits: stops at the call cap and at the end time, never exceeding either', async () => {
    let t = NOW; const store = mem(); const u = mk({ [dates(NOW)[0]]: f4 });
    const e = { ...env, LIVE_TTL_SECONDS: '15', MAX_UPSTREAM_CALLS: '82', TEST_ENDS_AT: String(NOW + 20 * 60000) } as Record<string, string | undefined>;
    let last = 200;
    for (; t < NOW + 40 * 60000; t += 5000) last = (await run(req(), { upstream: u.upstream, store, now: () => t }, e)).status;
    expect(u.calls.length).toBeLessThanOrEqual(82);
    expect(u.calls.length).toBeGreaterThan(70); // about 20 min / 15 s + the 2 other dates
    const b = await (await run(req(), { upstream: u.upstream, store, now: () => t }, e)).json(); expect(b.stale).toBe(true);
    expect(last).toBe(200);
  });
  it('upstream budget over 24 h with a request every 10 s: bounded by the refresh windows, not by visitors', async () => {
    const day = Date.parse('2026-11-25T00:00:00+02:00'); const store = mem(); let t = day; let calls = 0;
    const allLive = normalize(f4);
    const upstream = async () => { calls++; return json({ leagues: [{ name: 'X', ccode: 'EGY', matches: allLive.map(e => ({ id: e.id, home: { name: e.h, score: 1 }, away: { name: e.a, score: 0 }, status: { utcTime: e.utc, started: true, finished: false, ongoing: true, liveTime: { short: "10'" } } })) }] }); };
    for (; t < day + 86400000; t += 10000) await run(req(), { upstream, store, now: () => t });
    // worst case: something is live all day. Today refreshes every 60 s; each of the 2 other dates hourly.
    expect(calls).toBeLessThanOrEqual(1440 + 2 * 24 + 6);
    expect(calls).toBeGreaterThan(1400);
    expect(8640).toBeGreaterThan(calls); // 8640 visitor requests (one every 10 s) all served from cache
  });
  it('refresh interval is configurable, with a 10 s floor; upstream budget scales with it (visitors do not)', async () => {
    const day = Date.parse('2026-11-25T00:00:00+02:00'); const allLive = normalize(f4);
    const body = { leagues: [{ name: 'X', ccode: 'EGY', matches: allLive.map(e => ({ id: e.id, home: { name: e.h, score: 1 }, away: { name: e.a, score: 0 }, status: { utcTime: e.utc, started: true, finished: false, ongoing: true, liveTime: { short: "10'" } } })) }] };
    const sim = async (ttl: string | undefined, visitorEvery: number, hours: number) => {
      const store = mem(); let calls = 0; const upstream = async () => { calls++; return json(body); };
      for (let t = day; t < day + hours * 3600000; t += visitorEvery) await run(req(), { upstream, store, now: () => t }, { ...env, LIVE_TTL_SECONDS: ttl } as Record<string, string | undefined>);
      return calls;
    };
    // Everything live for 3 hours. Today refreshes at each setting, the 2 other dates once (1 h window).
    const near = (n: number, want: number) => expect(Math.abs(n - want)).toBeLessThanOrEqual(6);
    near(await sim('15', 5000, 3), 3 * 240 + 2); // every 15 s: about 720 calls for today
    near(await sim('60', 5000, 3), 3 * 60 + 2);  // every 60 s: about 180
    near(await sim('1', 5000, 3), 3 * 360 + 2);  // 1 s asked, clamped to the 10 s floor: about 1080
    // 5x more visitors at the same setting: same upstream calls. With very few visitors the calls are even fewer, since a refresh only happens when someone asks.
    const few = await sim('15', 5000, 1), many = await sim('15', 1000, 1); near(many, few);
  });
  it('client mapper shows minute only for in-play matches and never invents scheduled for postponed', () => {
    const p = { fetchedAt: NOW, stale: false, missingDates: [], events: normalize(f4) };
    const feed = liveToFeed(p as never); const live = feed.events.filter(e => e.state === 'in');
    expect(live).toHaveLength(19); expect(live.every(e => /^\d+'$/.test(e.detail))).toBe(true);
    const pp = feed.events.find(e => e.tag?.en === 'Postponed')!; expect(pp.state).toBe('pre'); expect(pp.hs).toBeNull();
    expect(feed.updated).toBe(NOW);
  });
});
