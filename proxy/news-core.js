// Shared by the local news server, the manual script and the (undeployed) worker draft.
// Keeps ONLY headline, link, time and a stable id. No description text, no images.
// "Free to fetch" is not "free to reuse": both feeds state all rights reserved.
export const SOURCES = [
  { id: 'btolat', name: 'بطولات', host: 'btolat.com', url: 'https://www.btolat.com/rss/newsfeed' },
  { id: 'youm7', name: 'اليوم السابع', host: 'youm7.com', url: 'https://www.youm7.com/rss/SectionRss?SectionID=298' },
];
const dec = s => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
const AR = { '٠': 0, '١': 1, '٢': 2, '٣': 3, '٤': 4, '٥': 5, '٦': 6, '٧': 7, '٨': 8, '٩': 9 };
const MONTHS = { يناير: 1, فبراير: 2, مارس: 3, أبريل: 4, ابريل: 4, مايو: 5, يونيو: 6, يوليو: 7, أغسطس: 8, اغسطس: 8, سبتمبر: 9, أكتوبر: 10, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12 };
function cairoToEpoch(y, mo, d, h, mi) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = t => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(t)).map(x => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - t; };
  return guess - off(guess - off(guess));
}
// Handles RFC-822 dates and Youm7's Arabic "الأربعاء، 25 نوفمبر 2026 05:43 م" (Cairo time). Returns 0 when unparseable.
export function parseDate(s) {
  const t = Date.parse(s); if (t) return t;
  const x = s.replace(/[٠-٩]/g, c => AR[c]);
  const m = x.match(/(\d{1,2})\s+(\S+)\s+(\d{4})\s+(\d{1,2}):(\d{2})\s*([صم])?/);
  if (!m || !MONTHS[m[2]]) return 0;
  let h = +m[4]; if (m[6] === 'م' && h < 12) h += 12; if (m[6] === 'ص' && h === 12) h = 0;
  return cairoToEpoch(+m[3], MONTHS[m[2]], +m[1], h, +m[5]);
}
export function hostOk(link, host) { try { const u = new URL(link); return u.protocol === 'https:' && (u.hostname === host || u.hostname.endsWith('.' + host)); } catch { return false; } }
export function hashId(s) { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); }
export function normTitle(s) { return s.normalize('NFKC').replace(/[\u064B-\u0652\u0640]/g, '').replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase(); }
export function parseRss(xml, src) {
  const now = Date.now();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => {
    const g = t => { const x = m[1].match(new RegExp('<' + t + '>([\\s\\S]*?)</' + t + '>')); return x ? dec(x[1]) : ''; };
    const link = g('link'); const title = g('title'); const at = parseDate(g('pubDate'));
    return { id: src.id[0] + hashId(link), source: src.id, title, link, at };
  }).filter(i => i.title.length > 5 && i.at > 0 && i.at < now + 36e5 && hostOk(i.link, src.host)).slice(0, 30);
}
// Merge per-source results. A failed source keeps its previous items (marked stale via status), never invented ones.
// Dedup: same link, or same normalised title across sources (exact match after normalisation only).
export function merge(results, prev, now = Date.now(), cap = 40) {
  const status = []; let items = [];
  for (const r of results) {
    const old = prev?.sources?.find(s => s.id === r.src.id);
    if (r.items) { status.push({ id: r.src.id, name: r.src.name, ok: true, count: r.items.length, lastOkAt: now }); items.push(...r.items); }
    else { status.push({ id: r.src.id, name: r.src.name, ok: false, error: r.error, lastOkAt: old?.lastOkAt ?? 0 }); items.push(...(prev?.items ?? []).filter(i => i.source === r.src.id)); }
  }
  const seenL = new Set(), seenT = new Set();
  items = items.sort((a, b) => b.at - a.at).filter(i => { const k = normTitle(i.title); if (seenL.has(i.link) || seenT.has(k)) return false; seenL.add(i.link); seenT.add(k); return true; });
  return { version: 1, generatedAt: now, sources: status, items: items.slice(0, cap) };
}
// One GET per source, 8 s timeout, no retries.
export async function fetchAll(fetchFn, prev, sources = SOURCES) {
  const results = await Promise.all(sources.map(async src => {
    try {
      const r = await fetchFn(src.url, { headers: { 'user-agent': 'Mozilla/5.0 (Modarraj headline fetch)' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) return { src, error: 'HTTP ' + r.status };
      const items = parseRss(await r.text(), src);
      return items.length ? { src, items } : { src, error: 'no items' };
    } catch (e) { return { src, error: String(e && e.name || e) }; }
  }));
  return merge(results, prev);
}
