// Source-summary pipeline (local, not deployed). Per qualifying public RSS item: read the article's public page,
// ask a summarizer for an ORIGINAL short rewrite of the facts, keep only {title, summary, source name, link, time}.
// The publisher's article text and photos are never stored or served. The summarizer is injected (no key here).
export const SUM = { MAX_NEW: 6, MAX_AGE: 6 * 3600000, MAX_CHARS: 600 };
const okHost = (u, h) => { try { const x = new URL(u); return x.protocol === 'https:' && (x.hostname === h || x.hostname.endsWith('.' + h)); } catch { return false; } };
const clean = s => String(s || '').replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
// Facts input only: first paragraphs / og:description of the public page. Used in memory for one summarizer call, then dropped.
export function factsFrom(html) {
  const og = /<meta property="og:description" content="([^"]*)"/.exec(html)?.[1];
  const ps = [...html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map(m => clean(m[1])).filter(t => t.length > 60);
  const t = clean([og, ...ps.slice(0, 3)].filter(Boolean).join(' '));
  const cut = t.search(/إغلاق\s+الرئيسية|الرئيسية\s+الاخبار/); return (cut > 0 ? t.slice(0, cut) : t).trim().slice(0, 1500);
}
// A summary is accepted only if it is non-empty, short, differs from the source headline and shares no 8-word run with the facts text.
const D = { '٠': 0, '١': 1, '٢': 2, '٣': 3, '٤': 4, '٥': 5, '٦': 6, '٧': 7, '٨': 8, '٩': 9 };
const nums = t => (String(t).replace(/[٠-٩]/g, c => D[c]).match(/\d+/g) || []);
// Every number in the summary must appear in the source facts (guards invented scores/dates). A sanity check, not proof of accuracy.
export const numbersOk = (summary, title, facts) => { const f = new Set(nums(facts)); return [...nums(summary), ...nums(title)].every(n => f.has(n)); };
const norm = w => w.replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/^(وال|بال|لل|فال|ال|و|ب|ل|ف)(?=.{3,})/, '');
const toks = t => String(t).replace(/[^\u0621-\u064Aa-zA-Z0-9\s]/g, ' ').split(/\s+/).filter(Boolean).map(norm).filter(w => w.length >= 4);
// Conservative: every content word of the rewrite must share a 4-letter stem with a word of the source facts. Skips rather than allows embellishment.
export function ungrounded(text, facts) {
  const f = toks(facts).map(w => w.slice(0, 4)); const set = new Set(f);
  return toks(text).filter(w => !set.has(w.slice(0, 4)));
}
export function acceptable(out, headline, facts) {
  if (!out || typeof out.title !== 'string' || typeof out.summary !== 'string') return false;
  const s = out.summary.trim(); if (s.length < 40 || s.length > SUM.MAX_CHARS || out.title.trim() === headline.trim()) return false;
  if (!numbersOk(s, out.title, facts)) return false;
  if (out.skip) return false;
  const all = toks(s + ' ' + out.title); if (all.length && ungrounded(s + ' ' + out.title, facts).length / all.length > 0.4) return false;
  const w = s.split(/\s+/), f = ' ' + facts.split(/\s+/).join(' ') + ' ';
  for (let i = 0; i + 8 <= w.length; i++) if (f.includes(' ' + w.slice(i, i + 8).join(' ') + ' ')) return false;
  return true;
}
export async function summarizeItems(fetchFn, summarize, items, prev, now = Date.now(), cfg = SUM) {
  const kept = new Map((prev || []).filter(i => i.kind === 'summary' && i.qa === 3 && now - i.verifiedAt <= cfg.MAX_AGE).map(i => [i.id, i]));
  let budget = cfg.MAX_NEW, skipped = 0; const why = {}; const no = k => { skipped++; why[k] = (why[k] || 0) + 1; };
  for (const it of items) {
    if (kept.has('s' + it.id)) continue;
    if (budget <= 0 || now - it.at > cfg.MAX_AGE) continue;
    const host = { btolat: 'btolat.com', youm7: 'youm7.com' }[it.source]; if (!host || !okHost(it.link, host)) continue;
    budget--;
    try {
      const r = await fetchFn(it.link, { headers: { 'user-agent': 'Mozilla/5.0 (Modarraj summary fetch)' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) { no('http' + r.status); continue; }
      const facts = factsFrom(await r.text()); if (facts.length < 80) { no('nofacts'); continue; }
      const out = await summarize({ headline: it.title, facts });
      if (!acceptable(out, it.title, facts)) { no(out ? 'rejected' : 'noai'); continue; }
      kept.set('s' + it.id, { id: 's' + it.id, kind: 'summary', qa: 3, source: it.source, title: out.title.trim(), body: out.summary.trim(), link: it.link, at: it.at, attribution: 'ملخص بصياغتنا. المصدر: ' + (it.source === 'btolat' ? 'بطولات' : 'اليوم السابع'), verifiedAt: now });
    } catch (e) { no('err:' + String(e?.message || e).slice(0, 40)); }
  }
  return { items: [...kept.values()], skipped, why };
}
