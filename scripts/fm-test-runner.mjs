// One-off, single-runner, finite FotMob freshness test. Run in chunks: node fm-test-runner.mjs <stateFile> [chunkSeconds]
// Enforcement is a local state file (one runner, no visitors). Hard stops: call cap, end time, first block/non-JSON (latched, no retry).
import fs from 'node:fs';
export async function runChunk({ stateFile, chunkSeconds = 100, fetchFn = fetch, now = Date.now, sleep = (ms) => new Promise(r => setTimeout(r, ms)), cfg = {} }) {
  const c = { cap: 82, minutes: 20, everyMs: 15000, date: null, ...cfg };
  const st = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : { nextAt: 0, calls: 0, startedAt: now(), latched: null, last: {}, changes: [], log: [] };
  const save = () => fs.writeFileSync(stateFile, JSON.stringify(st));
  const stop = (why) => { st.latched = st.latched || why; save(); return st; };
  const chunkEnd = now() + chunkSeconds * 1000;
  while (now() < chunkEnd) {
    if (st.latched) return st;
    if (st.calls >= c.cap) return stop('cap');
    if (now() >= st.startedAt + c.minutes * 60000) return stop('time');
    // Minimum START-to-START spacing, persisted across chunks. A late resume makes one call, never a catch-up burst.
    if (now() < st.nextAt) { const w = st.nextAt - now(); if (now() + w >= chunkEnd) break; await sleep(w); if (now() >= chunkEnd) break; }
    const d = c.date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now()).replaceAll('-', '');
    const t0 = now(); st.calls++; st.nextAt = t0 + c.everyMs; st.starts = [...(st.starts || []), t0]; save();
    let res; try { res = await fetchFn(`https://www.fotmob.com/api/data/matches?date=${d}&timezone=Africa%2FCairo&ccode3=EGY`, { headers: { Accept: 'application/json' } }); } catch (e) { return stop('network:' + e.message); }
    const ct = res.headers.get('content-type') || '';
    if (res.status === 403 || res.status === 429 || !res.ok || !ct.includes('json')) return stop('blocked:' + res.status);
    const j = await res.json(); const t = now(); let live = 0;
    for (const l of j.leagues || []) for (const m of l.matches || []) {
      const s = m.status || {}; if (!(s.started && !s.finished)) continue; live++;
      const sc = `${m.home.score ?? 0}-${m.away.score ?? 0}`;
      if (st.last[m.id] !== undefined && st.last[m.id].sc !== sc) st.changes.push({ id: m.id, match: `${m.home.name} v ${m.away.name}`, from: st.last[m.id].sc, to: sc, seenAt: t, prevReadAt: st.last[m.id].at, minute: s.liveTime?.long });
      st.last[m.id] = { sc, at: t };
    }
    st.log.push({ n: st.calls, at: t, live, ms: t - t0 }); save();
    if (st.nextAt - now() >= chunkEnd - now()) break;
  }
  save(); return st;
}
if (process.argv[1] && process.argv[1].endsWith('fm-test-runner.mjs') && process.argv[2]) {
  const st = await runChunk({ stateFile: process.argv[2], chunkSeconds: Number(process.argv[3]) || 100 });
  console.log(JSON.stringify({ calls: st.calls, latched: st.latched, changes: st.changes.length, lastLog: st.log.at(-1) }));
}
