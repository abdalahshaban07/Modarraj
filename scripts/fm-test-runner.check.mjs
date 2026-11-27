import fs from 'node:fs'; import assert from 'node:assert';
import { runChunk } from './fm-test-runner.mjs';
const mkRes = (status, body, ct = 'application/json') => ({ status, ok: status < 400, headers: { get: () => ct }, json: async () => body });
const body = (hs) => ({ leagues: [{ matches: [{ id: 1, home: { name: 'A', score: hs }, away: { name: 'B', score: 0 }, status: { started: true, finished: false, liveTime: { long: '10:00' } } }] }] });
let t = 1e12; const now = () => t; const sleep = async (ms) => { t += ms; };
const f = (p) => { try { fs.unlinkSync(p); } catch {} return p; };
// cap
let n = 0; let s = await runChunk({ stateFile: f('/tmp/st1.json'), chunkSeconds: 100000, fetchFn: async () => { n++; return mkRes(200, body(n > 3 ? 1 : 0)); }, now, sleep, cfg: { cap: 5, minutes: 999 } });
assert.equal(n, 5); assert.equal(s.latched, 'cap'); assert.equal(s.changes.length, 1);
// resume across chunks does not exceed cap
s = await runChunk({ stateFile: '/tmp/st1.json', fetchFn: async () => { n++; return mkRes(200, body(1)); }, now, sleep, cfg: { cap: 5 } }); assert.equal(n, 5);
// block latches, no retry
n = 0; s = await runChunk({ stateFile: f('/tmp/st2.json'), chunkSeconds: 1000, fetchFn: async () => { n++; return n === 2 ? mkRes(429, {}) : mkRes(200, body(0)); }, now, sleep, cfg: { cap: 50, minutes: 999 } });
assert.equal(n, 2); assert.match(s.latched, /blocked:429/);
n = 0; await runChunk({ stateFile: '/tmp/st2.json', chunkSeconds: 1000, fetchFn: async () => { n++; return mkRes(200, body(0)); }, now, sleep }); assert.equal(n, 0);
// html reply
n = 0; s = await runChunk({ stateFile: f('/tmp/st3.json'), fetchFn: async () => { n++; return mkRes(200, {}, 'text/html'); }, now, sleep }); assert.equal(n, 1); assert.match(s.latched, /blocked:200/);
// time end
n = 0; s = await runChunk({ stateFile: f('/tmp/st4.json'), chunkSeconds: 100000, fetchFn: async () => { n++; return mkRes(200, body(0)); }, now, sleep, cfg: { minutes: 20 } });
assert.equal(s.latched, 'time'); assert.ok(n <= 82 && n >= 79, 'calls ' + n); const longRun = n;
// resume boundaries: chunks of 20 s with a 15 s interval, resumed with tiny and large delays; every start-to-start gap must be >= 15 s
{
  t = 1e12; n = 0; const p = f('/tmp/st5.json'); const mk2 = async () => { n++; return mkRes(200, body(0)); };
  const delays = [10, 10, 3000, 10, 40000, 10, 10, 500, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10];
  for (const dl of delays) { s = await runChunk({ stateFile: p, chunkSeconds: 20, fetchFn: mk2, now, sleep, cfg: { cap: 40, minutes: 999 } }); t += dl; }
  const st5 = JSON.parse(fs.readFileSync(p, 'utf8')); const g = st5.starts.slice(1).map((x, i) => x - st5.starts[i]);
  assert.ok(g.length > 8, 'enough calls ' + g.length); assert.ok(Math.min(...g) >= 15000, 'min gap ' + Math.min(...g));
  assert.equal(st5.starts.length, n);
  // late resume after 40 s: exactly one call at resume, next one 15 s later (no burst)
  assert.ok(g.filter(x => x < 15000).length === 0);
  // persisted state alone enforces it: a fresh runner call right after a call waits or defers
  t = 1e12; n = 0; const p2 = f('/tmp/st6.json'); await runChunk({ stateFile: p2, chunkSeconds: 1, fetchFn: mk2, now, sleep, cfg: { cap: 40 } });
  await runChunk({ stateFile: p2, chunkSeconds: 1, fetchFn: mk2, now, sleep, cfg: { cap: 40 } }); assert.equal(n, 1, 'second chunk 1 s later must not call');
  console.log('boundary tests ok');
}
console.log('runner ok, 20-minute run makes', longRun, 'calls at 15 s');
