import { describe, it, expect } from 'vitest';
import { parseMatches } from './scores';
// @ts-ignore plain JS worker
import worker, { route } from '../proxy/worker.js';
const fx = { matches: [
  { id: 1, status: 'FINISHED', utcDate: '2026-11-20T15:00:00Z', homeTeam: { name: 'Fictional FC', shortName: 'Fic' }, awayTeam: { name: 'Sample United' }, score: { fullTime: { home: 2, away: 1 } } },
  { id: 2, status: 'TIMED', utcDate: '2026-11-28T15:00:00Z', homeTeam: { name: 'A' }, awayTeam: { name: 'B' }, score: { fullTime: { home: null, away: null } } },
  { id: 3, status: 'IN_PLAY', utcDate: '2026-11-23T15:00:00Z', homeTeam: { name: 'C' }, awayTeam: { name: 'D' }, score: { fullTime: { home: 0, away: 0 } } },
  { id: 'bad' }, null] };
describe('scores', () => {
  it('parses fixtures, skips malformed rows, newest first', () => {
    const m = parseMatches(fx);
    expect(m.map(x => x.id)).toEqual([2, 3, 1]);
    expect(m[2]).toMatchObject({ home: 'Fic', away: 'Sample United', hs: 2, as: 1, status: 'finished' });
    expect(m[0]).toMatchObject({ status: 'upcoming', hs: null });
    expect(m[1].status).toBe('live');
  });
  it('tolerates garbage', () => { expect(parseMatches(null)).toEqual([]); expect(parseMatches({ matches: 5 })).toEqual([]); });
});
describe('proxy', () => {
  const env = { ALLOWED_ORIGINS: 'https://ok.example', FOOTBALL_TOKEN: 'secret-token' };
  const req = (p: string, o = 'https://ok.example', method = 'GET') => new Request('https://p.example' + p, { method, headers: { Origin: o } });
  it('only routes known competitions', () => { expect(route(new URL('https://x/matches/PL'))).toContain('/competitions/PL/matches'); expect(route(new URL('https://x/matches/XX'))).toBeNull(); expect(route(new URL('https://x/other'))).toBeNull(); });
  it('sends the key upstream only, caches 5 min, enforces origin and method', async () => {
    let seen: any;
    const up = async (u: string, init: any) => { seen = { u, init }; return new Response(JSON.stringify(fx), { status: 200 }); };
    const r = await worker.fetch(req('/matches/PL'), env, {}, up as any);
    expect(r.status).toBe(200); expect(r.headers.get('Cache-Control')).toContain('300');
    expect(seen.init.headers['X-Auth-Token']).toBe('secret-token'); expect(await r.text()).not.toContain('secret-token');
    expect((await worker.fetch(req('/matches/PL', 'https://evil.example'), env, {}, up as any)).status).toBe(403);
    expect((await worker.fetch(req('/matches/PL', undefined, 'POST'), env, {}, up as any)).status).toBe(405);
    expect((await worker.fetch(req('/matches/ZZ'), env, {}, up as any)).status).toBe(404);
    expect((await worker.fetch(req('/matches/PL'), env, {}, (async () => new Response('', { status: 429 })) as any)).status).toBe(503);
  });
});
