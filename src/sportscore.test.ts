import { describe, it, expect } from 'vitest';
import { parseFeed, orderEvents, isPreferred, slugFromUrl, parseMatchDetail, dayKey, matchDays, leagueCounts, filterFeed, fetchSchedule } from './sportscore';

const fx = { matches: [
  { home: 'Santos FC - SP', away: 'Grêmio - RS', home_score: '0', away_score: '2', status: 'finished', status_text: 'Finished', time: '2026-11-24T00:00:00+00:00', competition: 'Brazilian Serie A', url: '/football/match/santos-vs-gremio/abc/', home_logo: 'h.png', away_logo: 'a.png' },
  { home: 'Al Hilal', away: 'Al Nassr', home_score: '1', away_score: '1', status: 'live', status_text: "67'", time: '2026-11-25T18:00:00+00:00', competition: 'Saudi Pro League', url: '/football/match/hilal-nassr/def/' },
  { home: 'Real Madrid', away: 'Barcelona', home_score: null, away_score: null, status: 'upcoming', status_text: 'Scheduled', time: '2026-11-28T20:00:00+00:00', competition: 'La Liga', url: '/football/match/madrid-barca/ghi/' },
  { home: 'Tarma', away: 'Grau', home_score: null, away_score: null, status: 'upcoming', status_text: 'Scheduled', time: '2026-11-27T20:00:00+00:00', competition: 'Peru Liga 2', url: '/football/match/tarma-grau/jkl/' },
  { home: '', away: 'Nobody' }, null] };

describe('sportscore feed', () => {
  it('parses matches with logos and detail slugs, normalizes states, skips malformed rows', () => {
    const m = parseFeed(fx, 'football');
    expect(m).toHaveLength(4);
    expect(m[0]).toMatchObject({ home: 'Santos FC - SP', hs: '0', as: '2', state: 'post', league: 'Brazilian Serie A', sport: 'football', logoH: 'h.png', logoA: 'a.png', slug: 'santos-vs-gremio' });
    expect(m[1]).toMatchObject({ state: 'in', detail: "67'" });
    expect(m[2]).toMatchObject({ state: 'pre', hs: null });
    expect(m[0].at).toBe(Date.parse('2026-11-24T00:00:00+00:00'));
  });
  it('tolerates garbage', () => {
    expect(parseFeed(null)).toEqual([]);
    expect(parseFeed({ matches: 7 })).toEqual([]);
  });
  it('extracts detail slugs from provider urls', () => {
    expect(slugFromUrl('/football/match/santos-vs-gremio/vjxm8ghe54x6r6o/')).toBe('santos-vs-gremio');
    expect(slugFromUrl('/basketball/match/a-b/x')).toBe('a-b');
    expect(slugFromUrl('nope')).toBeNull();
    expect(slugFromUrl(5)).toBeNull();
  });
  it('flags preferred competitions', () => {
    const m = parseFeed(fx);
    expect(isPreferred(m[1])).toBe(true); // Saudi Pro League
    expect(isPreferred(m[2])).toBe(true); // La Liga
    expect(isPreferred(m[3])).toBe(false);
  });
  it('orders live first, then upcoming (preferred first, by kickoff), then finished', () => {
    const m = orderEvents(parseFeed(fx));
    expect(m.map(x => x.slug)).toEqual(['hilal-nassr', 'madrid-barca', 'tarma-grau', 'santos-vs-gremio']);
  });
});

describe('match detail', () => {
  it('parses and sorts incidents, reads live minute', () => {
    const d = parseMatchDetail({ updated: '2026-11-25T00:44:00+00:00', match: { live_minute: 67, incidents: [
      { time: 21, type: 'Yellow card', side: 'away', player: 'Erick Noriega', is_card: true },
      { time: 14, type: 'Goal', side: 'away', player: 'Francis Amuzu', is_goal: true },
      { time: 45, type: 'Substitution', side: 'home', player: '', is_sub: true, player_in: 'Gonzalo Escobar', player_out: 'João Alencar', home_score: 1, away_score: 1 },
      'junk'] } });
    expect(d.liveMinute).toBe(67);
    expect(d.incidents.map(i => i.time)).toEqual([14, 21, 45]);
    expect(d.incidents[0]).toMatchObject({ type: 'Goal', side: 'away', isGoal: true });
    expect(d.incidents[2]).toMatchObject({ isSub: true, playerIn: 'Gonzalo Escobar', playerOut: 'João Alencar', hsAfter: 1, asAfter: 1 });
    expect(d.updated).toBe(Date.parse('2026-11-25T00:44:00+00:00'));
  });
  it('tolerates missing match', () => {
    const d = parseMatchDetail({ error: 'not found' });
    expect(d.incidents).toEqual([]);
    expect(d.liveMinute).toBeNull();
  });
});

describe('match hub helpers', () => {
  const m = parseFeed(fx);
  it('groups matches into local days', () => {
    expect(matchDays(m)).toEqual([...new Set(m.filter(e => e.at).map(e => dayKey(e.at)))].sort());
    expect(matchDays([])).toEqual([]);
  });
  it('counts leagues by match volume', () => {
    const counts = leagueCounts(m);
    expect(counts).toHaveLength(4);
    expect(counts.map(c => c.count)).toEqual([1, 1, 1, 1]);
    expect(counts.reduce((n, c) => n + c.count, 0)).toBe(4);
  });
  it('filters by day, sport and league, empty means all', () => {
    expect(filterFeed(m)).toHaveLength(4);
    expect(filterFeed(m, '', '', 'La Liga').map(x => x.slug)).toEqual(['madrid-barca']);
    expect(filterFeed(m, '', 'basketball')).toEqual([]);
    const day = dayKey(m[0].at);
    expect(filterFeed(m, day).every(e => dayKey(e.at) === day)).toBe(true);
    expect(filterFeed(m, '1999-01-01')).toEqual([]);
  });
  it('merges team fixtures into an upcoming schedule: future only, deduped, soonest first', async () => {
    const mk = (url: string, time: string, status = 'upcoming') => ({ home: 'A', away: 'B', home_score: null, away_score: null, status, status_text: 'Not started', time, competition: 'La Liga', url });
    const far = new Date(Date.now() + 10 * 86400000).toISOString();
    const near = new Date(Date.now() + 2 * 86400000).toISOString();
    const past = new Date(Date.now() - 10 * 86400000).toISOString();
    const f = async (u: string) => ({ ok: true, json: async () => ({ matches: u.includes('one')
      ? [mk('/football/match/a-b/x/', far), mk('/football/match/a-b/x/', near), mk('/football/match/old/y/', past, 'finished')]
      : [mk('/football/match/a-b/x/', near), mk('/football/match/c-d/z/', far)] }) }) as Response;
    const s = await fetchSchedule(f as unknown as typeof fetch, ['one', 'two']);
    expect(s.map(e => e.id)).toEqual(['/football/match/a-b/x/', '/football/match/c-d/z/']);
    expect(s.every(e => e.state !== 'post')).toBe(true);
  });
});

import { parseSportsDb, mergeEvents } from './sportscore';
describe('TheSportsDB day fixtures', () => {
  const now = Date.parse('2026-11-25T10:00:00Z');
  const d = { events: [
    { idEvent: '1', strHomeTeam: 'Lille', strAwayTeam: 'Bayern Munich', strLeague: 'UEFA Champions League', strTimestamp: '2026-11-25T20:00:00', strStatus: 'Not Started', intHomeScore: null, intAwayScore: null },
    { idEvent: '2', strHomeTeam: 'A', strAwayTeam: 'B', strLeague: 'X', strTimestamp: '2026-11-25T08:00:00', strStatus: 'Match Finished', intHomeScore: '2', intAwayScore: '1' },
    { idEvent: '3', strHomeTeam: '', strAwayTeam: 'B' }, null ] };
  it('parses UTC timestamps, states and scores, skips junk', () => {
    const e = parseSportsDb(d, now);
    expect(e).toHaveLength(2);
    expect(e[0]).toMatchObject({ state: 'pre', hs: null, at: Date.parse('2026-11-25T20:00:00Z') });
    expect(e[1]).toMatchObject({ state: 'post', hs: '2', as: '1' });
    expect(parseSportsDb(null)).toEqual([]);
  });
  it('dedupes the same pairing across sources', () => {
    const a = parseSportsDb(d, now);
    expect(mergeEvents(a, a)).toHaveLength(2);
  });
});

import { fetchMajorStep, majorLeagues } from './sportscore';
describe('major league step', () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  it('refreshes only a few leagues per step, caches them, and stops on rate limit', async () => {
    const urls: string[] = []; const store = mem();
    const f = (async (u: string) => { urls.push(u); return u.includes('eventsnextleague')
      ? { ok: true, json: async () => ({ events: [{ intRound: '5', strSeason: '2026-2027' }] }) }
      : { ok: true, json: async () => ({ events: [{ idEvent: u.slice(-12), strHomeTeam: 'A', strAwayTeam: 'B', strLeague: 'L', strTimestamp: '2026-11-25T20:00:00', strStatus: 'Not Started' }] }) }; }) as unknown as typeof fetch;
    const ev = await fetchMajorStep(f, store, 2);
    expect(urls).toHaveLength(4);
    expect(ev.length).toBeGreaterThan(0);
    await fetchMajorStep(f, store, 2); expect(urls).toHaveLength(8); // next 2 leagues, first 2 cached
    const limited = (async () => ({ ok: false, status: 429 })) as unknown as typeof fetch;
    await expect(fetchMajorStep(limited, mem(), 3)).resolves.toEqual([]);
    expect(majorLeagues.length).toBe(9);
  });
});

describe('TheSportsDB artwork', () => {
  it('never carries provider badges (licence unknown for public use)', () => {
    const e = parseSportsDb({ events: [{ idEvent: '9', strHomeTeam: 'A', strAwayTeam: 'B', strTimestamp: '2026-11-25T20:00:00', strHomeTeamBadge: 'h.png', strAwayTeamBadge: 'a.png' }] });
    expect(e[0].logoH).toBeNull(); expect(e[0].logoA).toBeNull();
  });
});

import { parseFootballData } from './sportscore';
describe('football-data parsing', () => {
  it('maps statuses and scores, carries no crests, skips junk', () => {
    const e = parseFootballData({ matches: [
      { id: 1, status: 'TIMED', utcDate: '2026-11-25T20:00:00Z', competition: { name: 'UEFA Champions League' }, homeTeam: { name: 'Lille OSC', shortName: 'Lille', crest: 'c.png' }, awayTeam: { name: 'FC Bayern München', shortName: 'Bayern' }, score: { fullTime: { home: null, away: null } } },
      { id: 2, status: 'FINISHED', utcDate: '2026-11-24T20:00:00Z', competition: { name: 'UEFA Champions League' }, homeTeam: { name: 'Arsenal FC' }, awayTeam: { name: 'Borussia Dortmund' }, score: { fullTime: { home: 1, away: 1 } } },
      { id: 'x' }, null ] });
    expect(e).toHaveLength(2);
    expect(e[0]).toMatchObject({ id: 'fd-1', state: 'pre', home: 'Lille', away: 'Bayern', league: 'UEFA Champions League', logoH: null, hs: null });
    expect(e[1]).toMatchObject({ state: 'post', hs: '1', as: '1' });
  });
});

import { parseStats, parseLineups, parseStandings } from './sportscore';
describe('match detail sections', () => {
  it('parses stats and drops malformed rows', () => {
    expect(parseStats([{ label: 'Ball Possession', home: 50, away: 50, home_pct: 50, away_pct: 50, suffix: '%' }, { label: 'x' }, null])).toEqual([{ label: 'Ball Possession', home: 50, away: 50, homePct: 50, awayPct: 50, suffix: '%' }]);
    expect(parseStats([])).toEqual([]); expect(parseStats(undefined)).toEqual([]);
  });
  it('parses lineups and returns null when empty', () => {
    const l = parseLineups({ home_formation: '4-2-3-1', away_formation: '4-4-2', home_xi: [{ name: 'A', number: 1, position: 'G', captain: true }], away_xi: [], home_subs: [{ name: 'B', number: 12, position: 'F' }], away_subs: [] });
    expect(l?.homeXI[0]).toEqual({ name: 'A', number: 1, pos: 'G', captain: true }); expect(l?.homeSubs).toHaveLength(1);
    expect(parseLineups({ home_xi: [], away_xi: [] })).toBeNull(); expect(parseLineups(null)).toBeNull();
  });
  it('parses standings rows', () => {
    const r = parseStandings({ tables: [{ rows: [{ pos: 1, team: 'Pyramids FC', team_slug: 'pyramids-fc', p: 9, w: 9, d: 0, l: 0, gd: 17, pts: 27 }, { bad: 1 }] }] });
    expect(r).toHaveLength(1); expect(r[0].pts).toBe(27); expect(parseStandings({})).toEqual([]);
  });
});
