import { describe, it, expect } from 'vitest';
// @ts-expect-error plain JS module
import { summarizeItems, acceptable, factsFrom } from '../proxy/summary-core.js';
const NOW = Date.parse('2026-11-26T00:00:00Z');
const page = '<meta property="og:description" content="لاعب الفريق الأول فاز فريقه اليوم في مباراة قوية ضمن دوري الأبطال بنتيجة كبيرة أمام منافسه"><p>' + 'نص طويل للخبر يتضمن تفاصيل المباراة والأهداف والتشكيل '.repeat(3) + '</p>';
const items = [{ id: 'a1', source: 'btolat', title: 'عنوان الناشر', link: 'https://www.btolat.com/news/1', at: NOW - 3600000 }, { id: 'a2', source: 'youm7', title: 'قديم', link: 'https://www.youm7.com/story/x', at: NOW - 9 * 3600000 }, { id: 'a3', source: 'btolat', title: 'خارجي', link: 'https://evil.example/news/1', at: NOW - 1000 }];
const f: any = async () => ({ ok: true, text: async () => page });
const good = async () => ({ title: 'عنوان جديد بصياغتنا', summary: 'فاز فريق اللاعب اليوم أمام منافسه بنتيجة كبيرة، في مباراة قوية ضمن دوري الأبطال.' });
describe('source summaries', () => {
  it('keeps only our own rewrite, with attribution and link, no photo, no publisher body', async () => {
    const r = await summarizeItems(f, good, items, [], NOW);
    expect(r.items).toHaveLength(1); const i = r.items[0];
    expect(i.title).toBe('عنوان جديد بصياغتنا'); expect(i.link).toBe(items[0].link); expect(i.at).toBe(items[0].at);
    expect(i.attribution).toMatch(/المصدر: بطولات/); expect(i.image).toBeUndefined(); expect(JSON.stringify(i)).not.toContain('نص طويل');
  });
  it('rejects copies, same headline, empty and over-long output', () => {
    const facts = factsFrom(page);
    expect(acceptable({ title: 't', summary: facts.slice(0, 120) }, 'h', facts)).toBe(false);
    expect(acceptable({ title: 'عنوان الناشر', summary: 'ملخص مختلف تماما وطويل بما يكفي ليعتبر مقبولا هنا' }, 'عنوان الناشر', facts)).toBe(false);
    expect(acceptable({ title: 'a', summary: '' }, 'h', facts)).toBe(false);
    expect(acceptable({ title: 'a', summary: 'x'.repeat(700) }, 'h', facts)).toBe(false);
  });
  it('drops summaries older than 6 h and skips when the summarizer fails', async () => {
    const old = [{ id: 'sa1', kind: 'summary', verifiedAt: NOW - 7 * 3600000 }];
    expect((await summarizeItems(f, async () => { throw new Error('x'); }, items, old, NOW)).items).toHaveLength(0);
  });
});
