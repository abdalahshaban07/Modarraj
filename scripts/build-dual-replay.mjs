// Builds src/dualreplay.json from the retained 20-minute recorded trace. No network. Run: node scripts/build-dual-replay.mjs
import fs from 'fs';
const tr = JSON.parse(fs.readFileSync(new URL('./dual-run-trace.json', import.meta.url)));
const fx = JSON.parse(fs.readFileSync(new URL('../src/__fixtures__/fotmob-20261125-1440.json', import.meta.url)));
const league = {}; for (const l of fx.leagues) for (const m of l.matches) league[String(m.id)] = l.name;
const reads = { fotmob: [], espn: [] }; for (const r of tr.reads) if (!r.skipped && r.m1 != null) reads[r.src].push(Math.round(r.m1));
const recs = { fotmob: {}, espn: {} };
for (const o of tr.obs) { const r = (recs[o.src][o.id] ||= { id: o.id, home: o.home, away: o.away, kickoff: o.kickoff, tl: [] }); r.tl.push([Math.round(o.t), o.sig]); }
const out = { capturedFrom: new Date(tr.wall0).toISOString(), durationMs: tr.durationMs, reads, league,
  fotmob: Object.values(recs.fotmob), espn: Object.values(recs.espn), maxAgeS: { fotmob: 10, espn: 3 } };
fs.writeFileSync(new URL('../src/dualreplay.json', import.meta.url), JSON.stringify(out));
console.log('fm', out.fotmob.length, 'es', out.espn.length, 'reads', reads.fotmob.length, reads.espn.length);
