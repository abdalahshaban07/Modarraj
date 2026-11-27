import { run } from './fm-1s-runner.mjs'; import fs from 'node:fs'; import assert from 'node:assert';
let t = 1000; const now = () => t; const sleep = async (ms) => { t += ms; };
const mk = (status, ct = 'application/json') => async () => { t += 300; return { status, headers: { get: (k) => k === 'content-type' ? ct : null }, text: async () => '{"leagues":[]}' }; };
const f = '/tmp/c1.json'; fs.rmSync(f, { force: true });
let s = await run({ out: f, fetchFn: mk(200), now, sleep, date: '20261125' });
assert.equal(s.stop, 'cap'); assert.equal(s.reads.length, 60);
for (let i = 1; i < 60; i++) assert(s.reads[i].t0 - s.reads[i - 1].t0 >= 1000);
fs.rmSync(f); s = await run({ out: f, fetchFn: mk(429), now, sleep, date: '20261125' }); assert.equal(s.reads.length, 1); assert.match(s.stop, /blocked:429/);
fs.rmSync(f); s = await run({ out: f, fetchFn: mk(200, 'text/html'), now, sleep, date: '20261125' }); assert.equal(s.reads.length, 1);
await assert.rejects(run({ out: f, fetchFn: mk(200), now, sleep }));
// slow fetch 1500ms: window limits reads, no burst
fs.rmSync(f); t = 0; s = await run({ out: f, fetchFn: async () => { t += 1500; return { status: 200, headers: { get: (k) => k === 'content-type' ? 'application/json' : null }, text: async () => '{}' }; }, now, sleep, date: '20261125' });
assert(s.reads.length <= 41); console.log('ok', s.reads.length, s.stop);
