// RSS headlines + Ajel full text in one feed object. The Ajel key is only an argument here, never written anywhere.
import { fetchAll } from './news-core.js';
import { updateAjel, pruneFeed } from './ajel-core.js';
export async function buildFeed(fetchFn, prev, key, now = Date.now(), rssSources) {
  const rss = await fetchAll(fetchFn, prev, rssSources);
  let stats = null; let ajel = [];
  if (key) { const r = await updateAjel(fetchFn, key, prev?.items, now); ajel = r.items; stats = r.stats; }
  const prevA = prev?.sources?.find(s => s.id === 'ajel');
  const sources = [...rss.sources, ...(key ? [{ id: 'ajel', name: 'صحيفة عاجل', ok: !!stats.listOk && !stats.halted, count: ajel.length, lastOkAt: stats.listOk ? now : (prevA?.lastOkAt ?? 0) }] : [])];
  const feed = { ...rss, generatedAt: now, sources, items: [...rss.items, ...ajel].sort((a, b) => b.at - a.at) };
  return { feed: pruneFeed(feed, now), stats };
}
