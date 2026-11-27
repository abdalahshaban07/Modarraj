import { describe, it, expect } from 'vitest';
// @ts-expect-error plain JS worker
import worker, { target } from '../proxy/footballdata-worker.js';
const env = { ALLOWED_ORIGINS: 'https://modarraj.web.app', FOOTBALL_TOKEN: 'secret' };
const req = (o = 'https://modarraj.web.app', p = '/fixtures', m = 'GET') => new Request('https://w' + p, { method: m, headers: { Origin: o } });
describe('football-data worker', () => {
  it('builds one date-ranged call across free competitions', () => {
    const u = target(Date.parse('2026-11-25T10:00:00Z'));
    expect(u).toContain('dateFrom=2026-11-24'); expect(u).toContain('dateTo=2026-11-28'); expect(u).toContain('competitions=PL,PD,SA,BL1,FL1,CL');
  });
  it('sends the token only upstream, never to the browser', async () => {
    let seen: any;
    const r = await worker.fetch(req(), env, {}, async (_u: string, o: any) => { seen = o; return new Response('{"matches":[]}', { status: 200 }); });
    expect(seen.headers['X-Auth-Token']).toBe('secret');
    expect(await r.text()).not.toContain('secret');
    expect(r.status).toBe(200);
  });
  it('guards origin, method, path, config and upstream limits', async () => {
    const up = async () => new Response('{}', { status: 200 });
    expect((await worker.fetch(req('https://evil.example'), env, {}, up)).status).toBe(403);
    expect((await worker.fetch(req(undefined, '/fixtures', 'POST'), env, {}, up)).status).toBe(405);
    expect((await worker.fetch(req(undefined, '/other'), env, {}, up)).status).toBe(404);
    expect((await worker.fetch(req(), { ...env, FOOTBALL_TOKEN: '' }, {}, up)).status).toBe(503);
    const lim = await worker.fetch(req(), env, {}, async () => new Response('x', { status: 429, headers: { 'Retry-After': '30' } }));
    expect(lim.status).toBe(503); expect(lim.headers.get('Retry-After')).toBe('30');
  });
});
