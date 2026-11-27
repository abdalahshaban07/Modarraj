// Local CPU / request count check on captured fixtures (NOT Cloudflare CPU). Fake fetch, no network.
import fs from 'fs'; import { updateAjel, pruneFeed, AJEL, toItem } from '../proxy/ajel-core.js';
const J = p => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const lat = J('../src/__fixtures__/ajel-latest-capture.json').data, body = J('../src/__fixtures__/ajel-body-capture.json').content_text;
const mk = n => Array.from({ length: n }, (_, k) => { const b = lat[k % 20]; return { ...b, id: k < 20 ? b.id : '00000000-0000-4000-8000-' + String(k).padStart(12, '0'), content_text: body }; });
const med = a => a.sort((x, y) => x - y)[a.length >> 1]; const p95 = a => a.sort((x, y) => x - y)[Math.floor(a.length * .95)];
for (const N of [20, 50]) {
  const arts = mk(N); const listStr = JSON.stringify({ data: arts.slice(0, 20).map(({ content_text, ...r }) => r) }); const artStr = new Map(arts.map(a => [a.id, JSON.stringify({ data: a })]));
  const f = async u => { const p = new URL(u).pathname; return p.endsWith('/latest') ? new Response(listStr) : new Response(artStr.get(decodeURIComponent(p.split('/').pop())) ?? '{}', { status: artStr.has(decodeURIComponent(p.split('/').pop())) ? 200 : 404 }); };
  let items = arts.map(a => toItem(a, 0)); const t = AJEL.RECHECK_AFTER + 1; const run = [], serve = [], reqs = [];
  for (let k = 0; k < 300; k++) { const c0 = process.cpuUsage(); let n = 0; const ff = (u, i) => (n++, f(u, i)); const r = await updateAjel(ff, 'k', items, t + k * 300000); const feed = { version: 1, generatedAt: 1, sources: [], items: r.items }; const s = JSON.stringify(feed); const c1 = process.cpuUsage(c0); run.push((c1.user + c1.system) / 1000); reqs.push(n); items = r.items;
    const d0 = process.cpuUsage(); const out = JSON.stringify(pruneFeed(JSON.parse(s), t + k * 300000)); const d1 = process.cpuUsage(d0); serve.push((d1.user + d1.system) / 1000); }
  const sz = JSON.stringify({ version: 1, generatedAt: 1, sources: [], items }).length;
  console.log(`${N} cached stories: scheduled run CPU ms median ${med(run).toFixed(2)} p95 ${p95(run).toFixed(2)} | request-serve (parse+prune+stringify) CPU ms median ${med(serve).toFixed(2)} p95 ${p95(serve).toFixed(2)} | provider requests/run max ${Math.max(...reqs)} | KV value ${(sz / 1024).toFixed(0)} KiB`);
}
