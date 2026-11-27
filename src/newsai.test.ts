import { describe, it, expect } from 'vitest';
// @ts-expect-error plain JS module
import { build, parseOut, DAILY_CALLS } from '../proxy/news-ai-worker.js';
const NOW = Date.parse('2026-11-26T00:10:00Z');
const xml = `<rss><channel><item><title>عنوان الناشر الأول</title><link>https://www.youm7.com/story/2026/11/26/a/1</link><description>x</description><pubDate>Thu, 26 Nov 2026 00:00:00 GMT</pubDate></item></channel></rss>`;
const page = '<meta property="og:description" content="يخضع لاعب الأهلي للتحقيق اليوم الخميس بعد واقعة الإحماء في مباراة بيراميدز التي انتهت بهدفين دون رد"><p>' + 'تفاصيل إضافية عن الواقعة والقرار المبدئي للنادي '.repeat(3) + '</p>';
const kvmk = () => { const m = new Map<string, string>(); return { m, get: async (k: string, t?: string) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)!) : m.get(k)) : null), put: async (k: string, v: string) => { m.set(k, v); } }; };
const mkFetch = (log: string[]) => (async (u: string) => { log.push(u); if (u.includes('ajel.sa')) return new Response(JSON.stringify({ data: [] }), { status: 200 }); if (u.includes('rss') || u.includes('Rss')) return new Response(u.includes('youm7') ? xml : '<rss/>', { status: 200 }); return new Response(page, { status: 200 }); }) as any;
describe('news-ai worker build', () => {
  it('stores only the AI rewrite, attributes it, and parses model output shapes', async () => {
    const log: string[] = []; (globalThis as any).fetch = mkFetch(log);
    let n = 0; const AI = { run: async () => (++n % 2 ? { response: '{"title":"تحقيق مع لاعب الأهلي","summary":"بدأ التحقيق مع لاعب الأهلي اليوم الخميس بسبب واقعة الإحماء، وكانت مباراة بيراميدز قد انتهت بهدفين دون رد."}' } : { response: '{"unsupported":[]}' }) };
    const env: any = { AJEL_KEY: 'k', NEWS: kvmk(), AI };
    const { feed, stats } = await build(env, null, NOW);
    const s = feed.items.filter((i: any) => i.kind === 'summary');
    expect(s).toHaveLength(1); expect(s[0].attribution).toMatch(/ملخص بصياغتنا/); expect(s[0].image).toBeUndefined();
    expect(JSON.stringify(feed)).not.toContain('عنوان الناشر الأول'); expect(stats.aiCalls).toBe(2);
  });
  it('stops on a free-cap error and reports it in source status, no raw headlines stored', async () => {
    (globalThis as any).fetch = mkFetch([]);
    const env: any = { AJEL_KEY: 'k', NEWS: kvmk(), AI: { run: async () => { throw new Error('3036: daily free allocation used'); } } };
    const { feed, stats } = await build(env, null, NOW);
    expect(feed.items.filter((i: any) => i.kind === 'summary')).toHaveLength(0);
    expect(stats.aiStop).toMatch(/3036/); expect(feed.sources.find((x: any) => x.id === 'youm7').ok).toBe(false);
  });
  it('honours the daily call budget', async () => {
    (globalThis as any).fetch = mkFetch([]); const kv = kvmk(); kv.m.set('ai:2026-11-26', String(DAILY_CALLS));
    let calls = 0; const env: any = { AJEL_KEY: 'k', NEWS: kv, AI: { run: async () => { calls++; return {}; } } };
    await build(env, null, NOW); expect(calls).toBe(0);
  });
  it('parseOut handles chat-style output and rejects junk', () => {
    expect(parseOut({ choices: [{ message: { content: 'x {"title":"a","summary":"b"} y' } }] })).toEqual({ title: 'a', summary: 'b' });
    expect(parseOut('no json')).toBeNull();
  });
});
