import { describe, it, expect } from 'vitest';
import data from './dualreplay.json';
import { abbr } from './DualCenter';
import { changeTicks } from './dualreplay';
import { reconcile, sameMatch, unify, buildFrames, type Rec, type Data } from './dualreplay';
const D = data as unknown as Data;
const R = (src: 'fotmob' | 'espn', score: [number, number], at: number, state: Rec['state'] = 'in'): Rec => ({ src, id: '1', home: 'A', away: 'B', kickoff: 0, state, score, observedAt: at, maxAgeS: src === 'fotmob' ? 10 : 3 });
describe('identity', () => {
  it('swapped orientation is not a match', () => expect(sameMatch({ home: 'Arsenal', away: 'Chelsea', kickoff: 0 }, { home: 'Chelsea', away: 'Arsenal', kickoff: 0 })).toEqual({ ok: false, why: 'swapped-orientation' }));
  it('different age group is not a match', () => expect(sameMatch({ home: 'Egypt U17', away: 'Panama U17', kickoff: 0 }, { home: 'Egypt U20', away: 'Panama U20', kickoff: 0 }).ok).toBe(false));
  it('far kickoff is not a match', () => expect(sameMatch({ home: 'A', away: 'B', kickoff: 0 }, { home: 'A', away: 'B', kickoff: 3600000 }).ok).toBe(false));
  it('alias pairs Nasaf', () => expect(sameMatch({ home: 'Nasaf Qarshi', away: 'Al Khalidiyah', kickoff: 0 }, { home: 'FC Nasaf', away: 'Al-Khaldiya SC', kickoff: 0 }).ok).toBe(true));
});
describe('reconcile', () => {
  it('agree', () => expect(reconcile(R('fotmob', [1, 0], 1000), R('espn', [1, 0], 1000), 2000).status).toBe('agree'));
  it('conflict holds last accepted, never picks one', () => { const o = reconcile(R('fotmob', [0, 1], 1000), R('espn', [0, 0], 1000), 2000, { score: [0, 0] }); expect(o.status).toBe('conflict'); expect(o.show!.score).toEqual([0, 0]); expect(o.held).toBe(true); });
  it('conflict without prior shows nothing', () => expect(reconcile(R('fotmob', [0, 1], 1000), R('espn', [0, 0], 1000), 2000).show).toBeNull());
  it('stale source is ignored', () => { const o = reconcile(R('fotmob', [1, 0], 1000), R('espn', [1, 1], 1000), 20000); expect(o.status).toBe('no-recent-source'); });
  it('single fresh source', () => expect(reconcile(R('fotmob', [1, 0], 18000), R('espn', [1, 0], 1000), 20000).status).toBe('single-source'));
  it('lone-source reversal is held', () => { const o = reconcile(R('fotmob', [0, 0], 1000), null, 2000, { score: [1, 0] }); expect(o.held).toBe(true); expect(o.show!.score).toEqual([1, 0]); });
  it('reversal confirmed by both is applied and noted', () => { const o = reconcile(R('fotmob', [0, 0], 1000), R('espn', [0, 0], 1000), 2000, { score: [1, 0] }); expect(o.show!.score).toEqual([0, 0]); expect(o.notes).toContain('correction-confirmed-by-both'); });
});
describe('team-associated scores', () => {
  it('asymmetric: Panama (home) 0, Egypt (away) 1 after both sources agree', () => {
    const F2 = buildFrames(D); const r = F2.map(f => f.rows.find(x => x.u.home.includes('Panama'))!).find(x => x.out.status === 'agree' && x.out.show!.score[1] === 1)!;
    expect(r.u.home).toBe('Panama U17'); expect(r.u.away).toBe('Egypt U17'); expect(r.out.show!.score).toEqual([0, 1]);
  });
  it('ticks carry source, team-ordered score and state', () => { const k = changeTicks(D).filter(x => x.name.includes('Panama')); expect(k.map(x => x.src)).toEqual(['fotmob', 'espn']); expect(k.every(x => x.sc[0] === 0 && x.sc[1] === 1)).toBe(true); });
  it('abbreviations keep age group', () => { expect(abbr('Panama U17')).toBe('PAN U17'); expect(abbr('FC Nasaf')).toBe('NAS'); });
});
describe('recorded data', () => {
  const U = unify(D); const F = buildFrames(D);
  it('pairs the 5 recorded live matches plus Nasaf', () => { const n = U.filter(u => u.fm && u.es).length; expect(n).toBeGreaterThanOrEqual(6); });
  it('frame 0 already has readings', () => expect(F[0].rows.filter(r => r.out.show).length).toBeGreaterThan(100));
  it('covers the whole recording at 5 s', () => { expect(F.length).toBe(Math.floor((D.durationMs - 1000) / 5000) + 1); });
  const find = (f: typeof F[number], name: string) => f.rows.find(r => r.u.home.includes(name))!;
  it('Panama v Egypt: FotMob-first change is held, then both agree on 0-1', () => {
    const rows = F.map(f => find(f, 'Panama').out);
    const iConf = rows.findIndex(o => o.status === 'conflict'); expect(iConf).toBeGreaterThan(0);
    expect(rows[iConf].show!.score).toEqual([0, 0]);
    const after = rows.slice(iConf).find(o => o.status === 'agree' && o.show!.score[1] === 1); expect(after).toBeTruthy();
  });
  it('startup gap: FotMob goes stale before ESPN has any reading', () => { const o = find(F[Math.floor(30000 / 5000)], 'Haiti').out; expect(['no-recent-source', 'single-source']).toContain(o.status); });
});
