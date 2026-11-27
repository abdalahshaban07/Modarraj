import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import latest from './__fixtures__/ajel-latest-capture.json';
import sample from './__fixtures__/ajel-body-capture.json';
import bundled from './test-fixtures/newsfeed.fixture.json';
import { AJEL, toItem, updateAjel, pruneFeed, ajelExpired } from '../proxy/ajel-core.js';
import { buildFeed } from '../proxy/feed.js';
import worker from '../proxy/news-worker.js';
import { NewsBody } from './newsbody';
import { pruneState } from './newsdata';
const KEY = 'ajw_testkey_0123456789abcdef0123456789ab';
const NOW = 1795626000000;
type A = Record<string, any>;
// Article fixtures built from the captured list entries (real fields) plus the one captured body, repeated. Synthetic ids beyond the 20 captured.
const make = (n: number): A[] => Array.from({ length: n }, (_, k) => { const b = (latest.data as A[])[k % 20]; return { ...b, id: k < 20 ? b.id : `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`, title: b.title + (k < 20 ? '' : ' ' + k), content_text: sample.content_text, canonical_url: b.canonical_url }; });
function fakeApi(arts: A[], opt: { list?: number; art?: Record<string, number>; all?: number } = {}) {
  const calls: string[] = []; const f = (async (url: string, init: A) => {
    calls.push(url); expect(init.headers['x-api-key']).toBe(KEY);
    if (opt.all) return new Response('x', { status: opt.all });
    const p = new URL(url).pathname.replace('/api/wire/v1', '');
    if (p === '/latest') return opt.list ? new Response('x', { status: opt.list }) : new Response(JSON.stringify({ data: arts.slice(0, 20).map(({ content_text, ...r }) => r) }));
    const id = decodeURIComponent(p.split('/')[2]); const st = opt.art?.[id]; if (st) return new Response('x', { status: st });
    const a = arts.find(x => x.id === id); return a ? new Response(JSON.stringify({ data: a })) : new Response('{}', { status: 404 });
  }) as unknown as typeof fetch; return { f, calls };
}
describe('toItem validation', () => {
  const a = make(1)[0];
  it('accepts the captured shape and keeps text exactly', () => { const i = toItem(a, NOW)!; expect(i.body).toBe(sample.content_text); expect(i.aid).toBe(a.id); expect(i.verifiedAt).toBe(NOW); expect((i as A).content_html).toBeUndefined(); });
  it.each([
    ['withdrawn status', { status: 'withdrawn' }], ['no republication', { usage: { ...a.usage, republication_allowed: false } }], ['foreign host', { canonical_url: 'https://evil.example/x' }],
    ['no text', { content_text: '' }], ['not sports', { section: { slug: 'economy' } }], ['no attribution', { attribution: {} }],
  ])('rejects %s', (_n, patch) => { expect(toItem({ ...a, ...patch }, NOW)).toBeNull(); });
  it('drops images that are not cdn.ajel.sa or not reuse_allowed', () => {
    expect(toItem({ ...a, media: [{ type: 'image', url: 'https://x.example/a.jpg', reuse_allowed: true }] }, NOW)!.image).toBeUndefined();
    expect(toItem({ ...a, media: [{ type: 'image', url: 'https://cdn.ajel.sa/a.jpg', reuse_allowed: false }] }, NOW)!.image).toBeUndefined();
    expect(toItem(a, NOW)!.image).toMatch(/^https:\/\/cdn\.ajel\.sa\//);
  });
});
describe('updateAjel', () => {
  it('caps provider requests per run: 1 list + BUDGET articles', async () => {
    const { f, calls } = fakeApi(make(20)); const r = await updateAjel(f, KEY, [], NOW);
    expect(calls.length).toBe(1 + AJEL.BUDGET); expect(r.items.length).toBe(AJEL.BUDGET); expect(r.stats.requests).toBe(calls.length);
  });
  it('absence from the latest list does NOT delete a cached story', async () => {
    const arts = make(20); const { f } = fakeApi(arts); let items = (await updateAjel(f, KEY, [], NOW)).items;
    const { f: f2 } = fakeApi(arts.slice(10)); // cached ids 0..7 no longer listed
    items = (await updateAjel(f2, KEY, items, NOW + 60e3)).items; expect(items.filter(i => arts.slice(0, 8).some(a => a.id === i.aid)).length).toBe(8);
  });
  it('404 on refetch stops serving, 429 halts the run, 5xx/network keep until max age', async () => {
    const arts = make(20); const { f } = fakeApi(arts); const first = (await updateAjel(f, KEY, [], NOW)).items; const t = NOW + AJEL.RECHECK_AFTER + 1;
    const gone = arts[0].id;
    let r = await updateAjel(fakeApi(arts, { art: { [gone]: 404 } }).f, KEY, first, t); expect(r.items.some(i => i.aid === gone)).toBe(false); expect(r.stats.deleted).toBe(1);
    const h = fakeApi(arts, { list: 429 }); r = await updateAjel(h.f, KEY, first, t); expect(r.stats.halted).toBe('HTTP 429'); expect(h.calls.length).toBe(1); expect(r.items.length).toBe(first.length);
    r = await updateAjel(fakeApi(arts, { all: 503 }).f, KEY, first, t); expect(r.items.length).toBe(first.length); expect(r.items.every(i => i.verifiedAt === NOW)).toBe(true);
    r = await updateAjel(fakeApi(arts, { all: 401 }).f, KEY, first, t); expect(r.stats.halted).toBe('HTTP 401');
  });
  it('a 200 whose story is now unpublished/withdrawn is removed', async () => {
    const arts = make(20); const first = (await updateAjel(fakeApi(arts).f, KEY, [], NOW)).items; const b = arts.map((x, k) => (k === 0 ? { ...x, status: 'withdrawn' } : x));
    const r = await updateAjel(fakeApi(b).f, KEY, first, NOW + AJEL.RECHECK_AFTER + 1); expect(r.items.some(i => i.aid === arts[0].id)).toBe(false);
  });
  it('never serves full text past MAX_AGE even when upstream keeps failing', async () => {
    const arts = make(20); const first = (await updateAjel(fakeApi(arts).f, KEY, [], NOW)).items; const down = fakeApi(arts, { all: 503 }).f;
    const ok = await updateAjel(down, KEY, first, NOW + AJEL.MAX_AGE - 1); expect(ok.items.length).toBe(first.length);
    const late = await updateAjel(down, KEY, first, NOW + AJEL.MAX_AGE + 1); expect(late.items.length).toBe(0); expect(late.stats.expired).toBe(first.length);
    const feed = { version: 1 as const, generatedAt: NOW, sources: [], items: first }; expect(pruneFeed(feed, NOW + AJEL.MAX_AGE + 1).items.length).toBe(0); expect(pruneFeed(feed, NOW + AJEL.MAX_AGE - 1).items.length).toBe(first.length);
    expect(AJEL.MAX_AGE).toBeLessThanOrEqual(6 * 3600e3);
  });
  it('50-story steady state: every cached story rechecked within ceil(50/BUDGET) runs, each run within budget, no recheck before RECHECK_AFTER', async () => {
    const arts = make(50); const api = fakeApi(arts); let items: any[] = []; let t = NOW;
    for (let k = 0; k < 8; k++) { items = (await updateAjel(api.f, KEY, items, t)).items; t += 5 * 60e3; } // fills 50 (list returns first 20, so fill via prev)
    items = arts.slice(0, 50).map(a => toItem(a, NOW)!); const before = items.map(i => i.verifiedAt);
    const quiet = fakeApi(arts); await updateAjel(quiet.f, KEY, items, NOW + 60e3); expect(quiet.calls.length).toBe(1); // only the list call: nothing due
    t = NOW + AJEL.RECHECK_AFTER + 1; const per: number[] = []; const seen = new Set<string>();
    for (let k = 0; k < 7; k++) { const c = fakeApi(arts); const r = await updateAjel(c.f, KEY, items, t); per.push(c.calls.length); items = r.items; items.filter(i => i.verifiedAt === t).forEach(i => seen.add(i.aid)); t += 5 * 60e3; }
    expect(Math.max(...per)).toBeLessThanOrEqual(1 + AJEL.BUDGET); expect(seen.size).toBe(50); expect(before.every(v => v === NOW)).toBe(true);
  });
});
describe('feed and worker', () => {
  const rss = (fetchFn: any) => (async (u: string, i: A) => (u.startsWith('https://ajel.sa/') ? fetchFn(u, i) : new Response('<rss/>', { status: 500 }))) as unknown as typeof fetch;
  it('builds a feed without the key, with Ajel source status', async () => {
    const api = fakeApi(make(20)); const { feed, stats } = await buildFeed(rss(api.f), null, KEY, NOW);
    expect(JSON.stringify(feed)).not.toContain(KEY); expect(feed.sources.find(s => s.id === 'ajel')).toMatchObject({ ok: true, count: AJEL.BUDGET }); expect(stats!.requests).toBe(1 + AJEL.BUDGET);
    expect(feed.items.every(i => i.source !== 'ajel' || i.verifiedAt === NOW)).toBe(true);
  });
  it('without a key there is no Ajel source and previously stored Ajel text is purged', async () => {
    const prev = (await buildFeed(rss(fakeApi(make(20)).f), null, KEY, NOW)).feed; const { feed } = await buildFeed(rss(fakeApi([]).f), prev, undefined, NOW + 1);
    expect(feed.items.some(i => i.source === 'ajel')).toBe(false); expect(feed.sources.some(s => s.id === 'ajel')).toBe(false);
  });
  it('worker: one KV write per scheduled run, key never stored, expired Ajel text dropped on read', async () => {
    const kv = new Map<string, string>(); const puts: string[] = []; const env = { AJEL_KEY: KEY, NEWS: { get: async (k: string, t?: string) => (kv.has(k) ? (t === 'json' ? JSON.parse(kv.get(k)!) : kv.get(k)) : null), put: async (k: string, v: string) => { puts.push(k); kv.set(k, v); } } };
    const api = fakeApi(make(20)); const real = globalThis.fetch; (globalThis as A).fetch = rss(api.f);
    try { await worker.scheduled({}, env); } finally { (globalThis as A).fetch = real; }
    expect(puts).toEqual(['feed']); expect(kv.get('feed')).not.toContain(KEY); expect(kv.get('feed')).not.toContain('content_html');
    const stored = JSON.parse(kv.get('feed')!); stored.items.forEach((i: A) => { if (i.source === 'ajel') i.verifiedAt = Date.now() - AJEL.MAX_AGE - 1000; }); kv.set('feed', JSON.stringify(stored));
    const res = await worker.fetch(new Request('https://x/'), env); const j = await res.json(); expect(j.items.some((i: A) => i.source === 'ajel')).toBe(false); expect(res.headers.get('cache-control')).toBe('no-store');
  });
});
describe('client', () => {
  it('renders untrusted text escaped', () => { const h = renderToStaticMarkup(NewsBody({ text: 'a <script>alert(1)</script>\n<img src=x onerror=alert(1)>' })); expect(h).not.toContain('<script'); expect(h).not.toContain('<img'); expect(h).toContain('&lt;script&gt;'); });
  it('bundled snapshot ships no Ajel text', () => { expect(JSON.stringify(bundled)).not.toContain('"body"'); expect((bundled as A).items.some((i: A) => i.source === 'ajel')).toBe(false); });
  it('pruneState drops Ajel items without a fresh verifiedAt, keeps RSS headlines', () => {
    const items = [{ id: 'b1', source: 'btolat', title: 'x', link: 'l', at: 1 }, { id: 'aj1', source: 'ajel', title: 'y', link: 'l', at: 2, body: 'z' }, { id: 'aj2', source: 'ajel', title: 'y', link: 'l', at: 2, body: 'z', verifiedAt: NOW }];
    const s = { feed: { version: 1 as const, generatedAt: NOW, sources: [], items }, fromUrl: true, checkedAt: NOW };
    expect(pruneState(s, NOW + 1000).feed!.items.map(i => i.id)).toEqual(['b1', 'aj2']); expect(pruneState(s, NOW + AJEL.MAX_AGE + 1).feed!.items.map(i => i.id)).toEqual(['b1']); expect(ajelExpired(items[1] as any, NOW)).toBe(true);
  });
});
