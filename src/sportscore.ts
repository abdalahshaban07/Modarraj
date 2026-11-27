// Live scores, schedules and match details from SportScore's public widget API
// (sportscore.com/developers). Explicit free tier: no key, CORS-open,
// ~10k requests/day per IP, in return for one visible "Powered by SportScore"
// link on pages using the data (app footer).
export interface ScoreEvent {
  id: string;
  tag?: { ar: string; en: string }; // neutral status note from a static snapshot (never a live state)
  league: string;      // competition name as the provider sends it
  home: string;
  away: string;
  hs: string | null;
  as: string | null;
  state: 'pre' | 'in' | 'post';
  detail: string;      // provider label: "Finished", "67'", "Scheduled"...
  at: number;          // kickoff timestamp (ms), 0 when unknown
  sport: 'football' | 'basketball';
  logoH: string | null;
  logoA: string | null;
  compLogo: string | null; // competition crest from the provider
  slug: string | null; // team-vs-team slug for the match-detail endpoint
}

export interface ScoreFeed { events: ScoreEvent[]; updated: number }

export interface Incident {
  time: number | null;
  type: string;
  side: 'home' | 'away' | '';
  player: string;
  playerIn: string;
  playerOut: string;
  isGoal: boolean;
  isCard: boolean;
  isSub: boolean;
  hsAfter: number | null; // running score after the incident, as the provider sends it
  asAfter: number | null;
}

export interface StatRow { label: string; home: number; away: number; homePct: number; awayPct: number; suffix: string }
export interface Player { name: string; number: number | null; pos: string; captain: boolean }
export interface Lineups { homeFormation: string; awayFormation: string; homeXI: Player[]; awayXI: Player[]; homeSubs: Player[]; awaySubs: Player[] }
export interface MatchDetail { incidents: Incident[]; liveMinute: number | null; updated: number; stats: StatRow[]; lineups: Lineups | null; htHome: number | null; htAway: number | null }

const players = (a: unknown): Player[] => Array.isArray(a) ? a.flatMap((p: any): Player[] => p && typeof p.name === 'string' && p.name ? [{ name: p.name, number: typeof p.number === 'number' ? p.number : null, pos: String(p.position ?? ''), captain: !!p.captain }] : []) : [];
export function parseStats(a: unknown): StatRow[] {
  return Array.isArray(a) ? a.flatMap((r: any): StatRow[] => r && typeof r.label === 'string' && typeof r.home === 'number' && typeof r.away === 'number'
    ? [{ label: r.label, home: r.home, away: r.away, homePct: typeof r.home_pct === 'number' ? r.home_pct : 50, awayPct: typeof r.away_pct === 'number' ? r.away_pct : 50, suffix: String(r.suffix ?? '') }] : []) : [];
}
export function parseLineups(l: any): Lineups | null {
  if (!l || typeof l !== 'object') return null;
  const homeXI = players(l.home_xi), awayXI = players(l.away_xi);
  if (!homeXI.length && !awayXI.length) return null;
  return { homeFormation: String(l.home_formation ?? ''), awayFormation: String(l.away_formation ?? ''), homeXI, awayXI, homeSubs: players(l.home_subs), awaySubs: players(l.away_subs) };
}
export interface TableRow { pos: number; team: string; slug: string; logo: string | null; p: number; w: number; d: number; l: number; gd: number; pts: number }
export function parseStandings(data: unknown): TableRow[] {
  const t = (data as any)?.tables?.[0]?.rows;
  return Array.isArray(t) ? t.flatMap((r: any): TableRow[] => r && typeof r.team === 'string' && typeof r.pos === 'number'
    ? [{ pos: r.pos, team: r.team, slug: String(r.team_slug ?? ''), logo: typeof r.team_logo === 'string' ? r.team_logo : null, p: +r.p || 0, w: +r.w || 0, d: +r.d || 0, l: +r.l || 0, gd: +r.gd || 0, pts: +r.pts || 0 }] : []) : [];
}
// Competition slugs verified against the provider's standings endpoint; anything else gets no table rather than a guessed one.
export const tableSlugs: Record<string, string> = { 'Egyptian Premier League': 'egyptian-premier-league', 'English Premier League': 'english-premier-league' };
export async function fetchStandings(slug: string, f: typeof fetch = fetch): Promise<TableRow[]> {
  const r = await f(`${base}/standings/?sport=football&slug=${encodeURIComponent(slug)}`);
  if (!r.ok) throw new Error(String(r.status));
  return parseStandings(await r.json());
}

const base = 'https://sportscore.com/api/widget';
const endpoint = (sport: string, limit: number) => `${base}/matches/?sport=${sport}&limit=${limit}`;

// Competitions he actually follows get shown first; anything else fills the strip.
const preferred = ['premier league', 'la liga', 'serie a', 'bundesliga', 'champions league', 'europa league',
  'saudi', 'egypt', 'ligue 1', 'world cup', 'nba', 'euroleague', 'caf ', 'afc '];
export const isPreferred = (e: ScoreEvent) => preferred.some(p => e.league.toLowerCase().includes(p));

// "/football/match/santos-vs-gremio/vjxm8ghe54x6r6o/" -> "santos-vs-gremio"
export function slugFromUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const m = url.match(/\/match\/([^/]+)\//);
  return m ? m[1] : null;
}

export function parseFeed(data: unknown, sport: ScoreEvent['sport'] = 'football'): ScoreEvent[] {
  const list = (data as { matches?: unknown[] } | null)?.matches;
  if (!Array.isArray(list)) return [];
  return list.flatMap((m: any): ScoreEvent[] => {
    if (!m || typeof m.home !== 'string' || typeof m.away !== 'string' || !m.home || !m.away) return [];
    const s = String(m.status ?? '');
    const state = s === 'finished' ? 'post' : s === 'upcoming' ? 'pre' : 'in';
    return [{
      id: String(m.url ?? `${m.home}-${m.away}-${m.time ?? ''}`),
      league: String(m.competition ?? ''), home: m.home, away: m.away,
      hs: m.home_score != null ? String(m.home_score) : null,
      as: m.away_score != null ? String(m.away_score) : null,
      state, detail: String(m.status_text ?? ''), at: Date.parse(m.time ?? '') || 0,
      sport,
      logoH: typeof m.home_logo === 'string' ? m.home_logo : null,
      logoA: typeof m.away_logo === 'string' ? m.away_logo : null,
      compLogo: typeof m.competition_logo === 'string' ? m.competition_logo : null,
      slug: slugFromUrl(m.url),
    }];
  });
}

// Live first, then upcoming by kickoff, then finished newest first; preferred competitions lead each group.
export function orderEvents(list: ScoreEvent[]): ScoreEvent[] {
  const rank = (e: ScoreEvent) => (e.state === 'in' ? 0 : e.state === 'pre' ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || Number(isPreferred(b)) - Number(isPreferred(a)) || (a.state === 'post' ? b.at - a.at : a.at - b.at));
}

// ---- Match Hub helpers: the widget feed has no date/league parameters, so day
// tabs and league filters are built only from what the feed actually contains.

// Local calendar day of a kickoff, in the visitor's own timezone.
export function dayKey(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Distinct days present in the feed, earliest first.
export function matchDays(list: ScoreEvent[]): string[] {
  return [...new Set(list.filter(e => e.at).map(e => dayKey(e.at)))].sort();
}

// Competitions present in the given matches, most matches first, preferred names first on ties.
export function leagueCounts(list: ScoreEvent[]): { league: string; count: number }[] {
  const m = new Map<string, number>();
  list.forEach(e => m.set(e.league, (m.get(e.league) ?? 0) + 1));
  const pref = (l: string) => preferred.some(p => l.toLowerCase().includes(p));
  return [...m.entries()].map(([league, count]) => ({ league, count }))
    .sort((a, b) => b.count - a.count || Number(pref(b.league)) - Number(pref(a.league)) || a.league.localeCompare(b.league));
}

// Day + sport + league filtering over the feed; empty values mean "all".
export function filterFeed(list: ScoreEvent[], day = '', sport = '', league = ''): ScoreEvent[] {
  return list.filter(e => (!day || (e.at && dayKey(e.at) === day)) && (!sport || e.sport === sport) && (!league || e.league === league));
}

export async function fetchScores(f: typeof fetch = fetch): Promise<ScoreFeed> {
  const settled = await Promise.allSettled((['football', 'basketball'] as const).map(async sport => {
    const r = await f(endpoint(sport, sport === 'football' ? 50 : 10));
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    return { events: parseFeed(j, sport), updated: Date.parse(j?.updated ?? '') || Date.now() };
  }));
  const ok = settled.filter((s): s is PromiseFulfilledResult<ScoreFeed> => s.status === 'fulfilled');
  const events = orderEvents(ok.flatMap(s => s.value.events));
  if (!events.length) throw new Error('scores unavailable');
  return { events, updated: Math.max(...ok.map(s => s.value.updated)) };
}

// Teams the audience actually follows; their fixture lists are the only way the
// provider exposes real upcoming schedules (the rolling feed covers ~today only).
// Note: the provider's "al-ahly" slug maps to Al-Ahly Amman (Jordan), not Al Ahly
// Cairo, so it is deliberately excluded — wrong-club data is worse than a gap.
export const followedTeams = ['zamalek', 'pyramids-fc', 'al-hilal', 'al-nassr', 'real-madrid', 'barcelona', 'manchester-city', 'liverpool', 'inter-miami'];

// Real upcoming fixtures across followed teams: merged, deduped, soonest first.
// The team endpoint returns the whole season (often far future first), so we
// fetch deep and keep only what is still ahead of us.
export async function fetchSchedule(f: typeof fetch = fetch, teams: string[] = followedTeams): Promise<ScoreEvent[]> {
  const settled = await Promise.allSettled(teams.map(async slug => {
    const r = await f(`${base}/team/?sport=football&slug=${slug}&limit=30`);
    if (!r.ok) throw new Error(String(r.status));
    return parseFeed(await r.json(), 'football');
  }));
  const now = Date.now() - 2 * 3600_000; // keep matches that started very recently
  const seen = new Set<string>();
  return settled.flatMap(s => s.status === 'fulfilled' ? s.value : [])
    .filter(e => e.state !== 'post' && e.at >= now && !seen.has(e.id) && !!seen.add(e.id))
    .sort((a, b) => a.at - b.at)
    .slice(0, 40);
}

export function parseMatchDetail(data: unknown): MatchDetail {
  const m = (data as { match?: any } | null)?.match;
  const raw = Array.isArray(m?.incidents) ? m.incidents : [];
  const incidents: Incident[] = raw.flatMap((i: any): Incident[] => {
    if (!i || typeof i !== 'object') return [];
    return [{
      time: typeof i.time === 'number' ? i.time : null,
      type: String(i.type ?? ''),
      side: i.side === 'home' || i.side === 'away' ? i.side : '',
      player: String(i.player ?? ''), playerIn: String(i.player_in ?? ''), playerOut: String(i.player_out ?? ''),
      isGoal: !!i.is_goal, isCard: !!i.is_card, isSub: !!i.is_sub,
      hsAfter: typeof i.home_score === 'number' ? i.home_score : null,
      asAfter: typeof i.away_score === 'number' ? i.away_score : null,
    }];
  }).sort((a: Incident, b: Incident) => (a.time ?? 0) - (b.time ?? 0));
  return { incidents, stats: parseStats(m?.stats), lineups: parseLineups(m?.lineups), htHome: typeof m?.home_ht_score === 'number' ? m.home_ht_score : null, htAway: typeof m?.away_ht_score === 'number' ? m.away_ht_score : null, liveMinute: typeof m?.live_minute === 'number' ? m.live_minute : null, updated: Date.parse((data as any)?.updated ?? '') || Date.now() };
}

export async function fetchMatchDetail(e: Pick<ScoreEvent, 'sport' | 'slug'>, f: typeof fetch = fetch): Promise<MatchDetail> {
  if (!e.slug) throw new Error('no slug');
  const r = await f(`${base}/match/?sport=${e.sport}&slug=${encodeURIComponent(e.slug)}`);
  if (!r.ok) throw new Error(String(r.status));
  return parseMatchDetail(await r.json());
}

// ---- TheSportsDB free tier (shared public key, 30 requests/min, no sign-up): day-based fixtures.
// Fills today/tomorrow/day+2 which the rolling SportScore feed cannot provide. Coverage is partial.
const tsdb = 'https://www.thesportsdb.com/api/v1/json/123';
export function parseSportsDb(data: unknown, now = Date.now()): ScoreEvent[] {
  const list = (data as { events?: unknown[] } | null)?.events;
  if (!Array.isArray(list)) return [];
  return list.flatMap((m: any): ScoreEvent[] => {
    if (!m || !m.strHomeTeam || !m.strAwayTeam || !m.strTimestamp) return [];
    const at = Date.parse(String(m.strTimestamp).replace(' ', 'T') + 'Z');
    if (!at) return [];
    const st = String(m.strStatus ?? '').toLowerCase();
    const fin = /finish|^ft$|aet|pen|after/.test(st);
    const notStarted = !st || /not started|^ns$|scheduled|tbd/.test(st);
    const state: ScoreEvent['state'] = fin ? 'post' : notStarted || at > now ? 'pre' : now - at < 3 * 3600_000 ? 'in' : 'post';
    const sc = (v: unknown) => (v == null || v === '' ? null : String(v));
    return [{
      id: 'tsdb-' + m.idEvent, league: String(m.strLeague ?? ''), home: String(m.strHomeTeam), away: String(m.strAwayTeam),
      hs: sc(m.intHomeScore), as: sc(m.intAwayScore), state, detail: String(m.strStatus ?? ''), at, sport: 'football',
      // TheSportsDB terms: artwork with unknown licence must not be used publicly, so no badges from it (initials are shown instead).
      logoH: null, logoA: null,
      compLogo: null, slug: null,
    }];
  });
}
const norm = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
// Merge sources, dropping same-pairing duplicates on the same day (first source wins).
export function mergeEvents(...lists: ScoreEvent[][]): ScoreEvent[] {
  const seen = new Set<string>(); const out: ScoreEvent[] = [];
  for (const e of lists.flat()) {
    const k = `${norm(e.home)}|${norm(e.away)}|${e.at ? dayKey(e.at) : ''}`;
    if (seen.has(e.id) || seen.has(k)) continue;
    seen.add(e.id); seen.add(k); out.push(e);
  }
  return out;
}
// Major competitions (TheSportsDB league ids). For each one we ask for the next fixture, read its round
// number, then fetch that whole round: the free day endpoint returns only ~3 events per day, a round returns all.
export const majorLeagues: { id: string; name: string }[] = [
  { id: '4480', name: 'Champions League' }, { id: '4481', name: 'Europa League' }, { id: '4829', name: 'Egyptian Premier League' },
  { id: '4668', name: 'Saudi Pro League' }, { id: '4328', name: 'Premier League' }, { id: '4335', name: 'La Liga' },
  { id: '4332', name: 'Serie A' }, { id: '4331', name: 'Bundesliga' }, { id: '4334', name: 'Ligue 1' },
];
// Free-tier reality: ~10 requests in a burst already gets HTTP 429 (no CORS header, so the browser sees a failure).
// So leagues are refreshed a few at a time, each cached for 15 minutes, and the page fills in progressively.
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const defaultStore = (): Store | null => (typeof localStorage === 'undefined' ? null : localStorage);
const readLeague = (store: Store | null, id: string): { t: number; e: ScoreEvent[] } | null => {
  try { const c = store && JSON.parse(store.getItem('modarraj:lg:' + id) || 'null'); return c && Array.isArray(c.e) ? c : null; } catch { return null; }
};
// One refresh step: re-fetch up to `maxLeagues` stale leagues (2 requests each), then return everything cached.
export async function fetchMajorStep(f: typeof fetch = fetch, store: Store | null = defaultStore(), maxLeagues = 1, ttl = 15 * 60_000): Promise<ScoreEvent[]> {
  const get = async (path: string) => { const r = await f(`${tsdb}/${path}`); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
  const stale = majorLeagues.filter(l => { const c = readLeague(store, l.id); return !c || Date.now() - c.t > ttl; }).slice(0, maxLeagues);
  for (const l of stale) {
    try {
      const next = ((await get(`eventsnextleague.php?id=${l.id}`))?.events ?? [])[0];
      const e = next?.intRound && next.strSeason ? parseSportsDb(await get(`eventsround.php?id=${l.id}&r=${next.intRound}&s=${encodeURIComponent(next.strSeason)}`)) : [];
      try { store?.setItem('modarraj:lg:' + l.id, JSON.stringify({ t: Date.now(), e })); } catch { /* quota */ }
    } catch { break; } // rate limited or offline: stop this step, try again next tick
  }
  return mergeEvents(majorLeagues.flatMap(l => readLeague(store, l.id)?.e ?? []));
}
export const inLocalDays = (list: ScoreEvent[], days = 3) => { const keys = Array.from({ length: days }, (_, i) => dayKey(Date.now() + i * 86400000)); return list.filter(e => e.at && keys.includes(dayKey(e.at))); };

// ---- football-data.org via our cached Worker (VITE_FD_URL). Crests are not licensed, so no logos.
const fdUrl = (import.meta.env as Record<string, string | undefined>).VITE_FD_URL || '';
export const hasFootballData = !!fdUrl;
export const tsdbEnabled = (import.meta.env as Record<string, string | undefined>).VITE_ENABLE_TSDB === '1'; // preview only: terms for free public use unresolved
export function parseFootballData(data: unknown): ScoreEvent[] {
  const list = (data as { matches?: unknown[] } | null)?.matches;
  if (!Array.isArray(list)) return [];
  return list.flatMap((m: any): ScoreEvent[] => {
    if (!m || typeof m.id !== 'number' || !m.homeTeam?.name || !m.awayTeam?.name || !m.utcDate) return [];
    const st = String(m.status);
    const state: ScoreEvent['state'] = st === 'FINISHED' || st === 'AWARDED' ? 'post' : st === 'IN_PLAY' || st === 'PAUSED' ? 'in' : 'pre';
    const ft = m.score?.fullTime; const sc = (v: unknown) => (typeof v === 'number' ? String(v) : null);
    return [{ id: 'fd-' + m.id, league: String(m.competition?.name ?? ''), home: String(m.homeTeam.shortName || m.homeTeam.name), away: String(m.awayTeam.shortName || m.awayTeam.name),
      hs: sc(ft?.home), as: sc(ft?.away), state, detail: st, at: Date.parse(m.utcDate), sport: 'football', logoH: null, logoA: null, compLogo: null, slug: null }];
  });
}
export async function fetchFootballData(f: typeof fetch = fetch): Promise<ScoreEvent[]> {
  const r = await f(`${fdUrl}/fixtures`);
  if (!r.ok) throw new Error(String(r.status));
  return parseFootballData(await r.json());
}
