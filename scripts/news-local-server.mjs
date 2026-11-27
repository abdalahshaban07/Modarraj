// Local only. Serves /news.json on 127.0.0.1. Refreshes ON REQUEST when the cache is older than the TTL
// (default 30 min). No timers, no background polling. Cache file survives restarts; a failed source keeps its last items.
import http from 'http'; import fs from 'fs';
import { buildFeed } from '../proxy/feed.js'; import { pruneFeed } from '../proxy/ajel-core.js';
const key = process.env.AJEL_KEY_FILE ? fs.readFileSync(process.env.AJEL_KEY_FILE, 'utf8').trim() : undefined; // optional, never written to the cache
const TTL = (+process.env.NEWS_TTL_MIN || 30) * 60000, PORT = +process.env.PORT || 8787;
const file = new URL('../.news-cache.json', import.meta.url);
let cache = null; try { cache = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
let inflight = null; let upstream = 0;
const refresh = () => inflight ??= buildFeed(fetch, cache, key).then(({ feed: f, stats }) => { upstream++; console.log('upstream refresh #' + upstream, new Date().toISOString(), stats ? 'ajel requests ' + stats.requests : ''); cache = f; fs.writeFileSync(file, JSON.stringify(f)); return f; }).finally(() => { inflight = null; });
http.createServer(async (req, res) => {
  const h = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' };
  if (!req.url.startsWith('/news.json')) { res.writeHead(404, h); return res.end('{}'); }
  if (!cache || Date.now() - cache.generatedAt > TTL) await refresh().catch(() => {});
  if (!cache) { res.writeHead(503, h); return res.end('{"error":"no data"}'); }
  res.writeHead(200, { ...h, 'cache-control': 'no-store' }); res.end(JSON.stringify(pruneFeed(cache)));
}).listen(PORT, '127.0.0.1', () => console.log('news on http://127.0.0.1:' + PORT + '/news.json ttl(min)=' + TTL / 60000));
