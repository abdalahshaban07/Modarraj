import { describe, it, expect, vi } from 'vitest';
import data from './test-fixtures/newsfeed.fixture.json';
import { parseDate, parseRss, merge, normTitle, hostOk, fetchAll, SOURCES } from '../proxy/news-core.js';
import worker from '../proxy/news-worker.js';
import { parseRoute } from './logic';
import { validFeed, feedIsStale } from './newsdata';
const B = SOURCES[0], Y = SOURCES[1];
const item = (src: typeof B, t: string, l: string, at: number) => ({ id: src.id[0] + l, source: src.id, title: t, link: l, at });
describe('bundled snapshot', () => {
  it('is a valid headline-only feed (no full text ships in the bundle)', () => {
    expect(validFeed(data)).toBe(true);
    for (const i of data.items) { expect(Object.keys(i).sort()).toEqual(['at', 'id', 'link', 'source', 'title']); expect(hostOk(i.link, i.source === 'btolat' ? 'btolat.com' : 'youm7.com')).toBe(true); }
    expect(new Set(data.items.map(i => i.id)).size).toBe(data.items.length);
  });
});
describe('news core', () => {
  it('parses RFC and Arabic Cairo dates', () => {
    expect(parseDate('Wed, 25 Nov 2026 15:43:00 GMT')).toBe(Date.UTC(2026, 10, 25, 15, 43));
    expect(parseDate('الأربعاء، 25 نوفمبر 2026 05:43 م')).toBe(Date.UTC(2026, 10, 25, 15, 43)); // Cairo UTC+2 in November
    expect(parseDate('الأربعاء، 25 نوفمبر 2026 12:05 ص')).toBe(Date.UTC(2026, 10, 24, 22, 5));
    expect(parseDate('garbage')).toBe(0);
  });
  it('parseRss drops items with bad time, foreign host, http, or short title and keeps no description', () => {
    const x = (t: string, l: string, d: string) => `<item><title><![CDATA[${t}]]></title><link>${l}</link><description>SECRET BODY</description><pubDate>${d}</pubDate></item>`;
    const xml = x('عنوان صالح للاختبار', 'https://www.btolat.com/news/1', 'Wed, 25 Nov 2026 15:43:00 GMT') + x('عنوان من موقع آخر', 'https://evil.example/news/2', 'Wed, 25 Nov 2026 15:43:00 GMT') + x('عنوان بدون وقت صالح', 'https://www.btolat.com/news/3', 'x') + x('عنوان http فقط', 'http://www.btolat.com/news/4', 'Wed, 25 Nov 2026 15:43:00 GMT') + x('قصير', 'https://www.btolat.com/news/5', 'Wed, 25 Nov 2026 15:43:00 GMT');
    const r = parseRss(xml, B); expect(r.map(i => i.link)).toEqual(['https://www.btolat.com/news/1']); expect(JSON.stringify(r)).not.toContain('SECRET');
  });
  it('dedups by link and by normalised title across sources, newest first', () => {
    const a = item(B, 'مصر تفوز على بنما', 'https://www.btolat.com/news/1', 2000), b = item(Y, 'مصر تفوز على بنما!', 'https://www.youm7.com/story/1', 1000), c = item(Y, 'خبر آخر مختلف', 'https://www.youm7.com/story/2', 3000);
    const f = merge([{ src: B, items: [a, a] }, { src: Y, items: [b, c] }], null, 5000);
    expect(f.items.map(i => i.at)).toEqual([3000, 2000]); expect(normTitle('أهلاً')).toBe(normTitle('اهلا'));
  });
  it('a failed source keeps its previous items, is marked not ok, and nothing is invented', () => {
    const prev = merge([{ src: B, items: [item(B, 'خبر قديم من بطولات', 'https://www.btolat.com/news/9', 100)] }, { src: Y, items: [item(Y, 'خبر يوم سابع', 'https://www.youm7.com/story/9', 200)] }], null, 1000);
    const f = merge([{ src: B, error: 'HTTP 403' }, { src: Y, items: [item(Y, 'خبر يوم سابع جديد', 'https://www.youm7.com/story/10', 300)] }], prev, 9000);
    const sb = f.sources.find(s => s.id === 'btolat')!; expect(sb.ok).toBe(false); expect(sb.lastOkAt).toBe(1000); expect(sb.error).toBe('HTTP 403');
    expect(f.items.some(i => i.link.endsWith('news/9'))).toBe(true); expect(f.items.length).toBe(2);
    expect(feedIsStale(f, 9001)).toBe(true);
  });
  it('fetchAll does one GET per source and reports errors without throwing', async () => {
    const calls: string[] = [];
    const fake = vi.fn(async (u: string) => { calls.push(u); if (u.includes('youm7')) return { ok: false, status: 500, text: async () => '' }; return { ok: true, status: 200, text: async () => `<item><title>عنوان اختبار طويل</title><link>https://www.btolat.com/news/7</link><pubDate>${new Date().toUTCString()}</pubDate></item>` }; });
    const f = await fetchAll(fake as unknown as typeof fetch, null);
    expect(calls.length).toBe(2); expect(f.items.length).toBe(1); expect(f.sources.find(s => s.id === 'youm7')!.ok).toBe(false);
  });
  it('worker draft: scheduled stores merged feed, fetch serves it, 503 when empty', async () => {
    const store = new Map<string, string>(); const env = { NEWS: { get: async (k: string, t?: string) => { const v = store.get(k); return v && t === 'json' ? JSON.parse(v) : v ?? null; }, put: async (k: string, v: string) => { store.set(k, v); } } };
    expect((await worker.fetch(new Request('https://x/'), env)).status).toBe(503);
    const orig = globalThis.fetch; globalThis.fetch = (async () => ({ ok: true, status: 200, text: async () => `<item><title>عنوان اختبار طويل</title><link>https://www.btolat.com/news/8</link><pubDate>${new Date().toUTCString()}</pubDate></item>` })) as unknown as typeof fetch;
    try { await worker.scheduled(null, env); } finally { globalThis.fetch = orig; }
    const r = await worker.fetch(new Request('https://x/'), env); expect(r.status).toBe(200); expect(validFeed(await r.json())).toBe(true);
  });
  it('routes news detail', () => { expect(parseRoute('#/news/b1x')).toEqual({ page: 'news', id: 'b1x' }); });
});
import { shouldRefresh, REFRESH_MS } from './newsdata';
describe('client refresh rule', () => {
  it('without a feed URL never refreshes (bundled snapshot only)', () => { expect(shouldRefresh(1e12, 0, true)).toBe(false); });
  it('with a URL: refreshes only when visible and 5 min have passed', () => {
    const m = 60000;
    expect(REFRESH_MS).toBe(5 * m);
    expect(shouldRefresh(4 * m, 0, true, REFRESH_MS, true)).toBe(false);
    expect(shouldRefresh(5 * m, 0, true, REFRESH_MS, true)).toBe(true);
    expect(shouldRefresh(99 * m, 0, false, REFRESH_MS, true)).toBe(false);
  });
});
