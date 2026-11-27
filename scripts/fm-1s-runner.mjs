// One finite, single-process FotMob read test: max 60 calls in 60 s, start-to-start >= 1000 ms, sequential, no retry, no catch-up.
// Stops on the first non-200, non-JSON, network error or timeout. Writes a NEW out file and refuses to overwrite one.
import fs from 'node:fs'; import crypto from 'node:crypto';
export async function run({ out, fetchFn = fetch, now = Date.now, sleep = (ms) => new Promise(r => setTimeout(r, ms)), cap = 60, windowMs = 60000, everyMs = 1000, date }) {
  if (fs.existsSync(out)) throw new Error('out exists');
  const st = { cap, windowMs, everyMs, startedAt: now(), stop: null, reads: [], changes: [] };
  const save = () => fs.writeFileSync(out, JSON.stringify(st));
  const last = {}; let prevHash = null; let nextAt = 0;
  const d = date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now()).replaceAll('-', '');
  for (;;) {
    if (st.reads.length >= cap) { st.stop = 'cap'; break; }
    if (nextAt > now()) await sleep(nextAt - now());
    if (now() >= st.startedAt + windowMs) { st.stop = 'time'; break; }
    const t0 = now(); nextAt = t0 + everyMs;
    const r = { n: st.reads.length + 1, t0 }; st.reads.push(r);
    let res;
    try { res = await fetchFn(`https://www.fotmob.com/api/data/matches?date=${d}&timezone=Africa%2FCairo&ccode3=EGY`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) }); } catch (e) { r.err = String(e.message); st.stop = 'network:' + r.err; break; }
    r.status = res.status; const H = {}; for (const k of ['cache-control', 'age', 'cf-cache-status', 'x-cache', 'etag', 'date', 'last-modified', 'server', 'content-type', 'x-amz-cf-pop', 'via']) { const v = res.headers.get(k); if (v) H[k] = v; } r.h = H;
    if (res.status !== 200 || !(H['content-type'] || '').includes('json')) { st.stop = 'blocked:' + res.status; break; }
    const txt = await res.text(); r.t1 = now(); r.bytes = txt.length; r.hash = crypto.createHash('sha1').update(txt).digest('hex').slice(0, 10); r.bodyChanged = prevHash !== null && prevHash !== r.hash; prevHash = r.hash;
    let j; try { j = JSON.parse(txt); } catch { st.stop = 'badjson'; break; }
    let live = 0;
    for (const l of j.leagues || []) for (const m of l.matches || []) {
      const s = m.status || {}; if (!(s.started && !s.finished)) continue; live++;
      const sc = `${m.home.score ?? 0}-${m.away.score ?? 0}`;
      if (last[m.id] && last[m.id].sc !== sc) st.changes.push({ id: m.id, match: `${m.home.name} v ${m.away.name}`, from: last[m.id].sc, to: sc, read: r.n, seenAt: r.t1, prevReadN: last[m.id].n, liveTime: s.liveTime?.long, scoreStr: s.scoreStr });
      last[m.id] = { sc, n: r.n };
    }
    r.live = live; save();
  }
  save(); return st;
}
if (process.argv[1]?.endsWith('fm-1s-runner.mjs') && process.argv[2]) { const st = await run({ out: process.argv[2] }); console.log(JSON.stringify({ stop: st.stop, reads: st.reads.length })); }
