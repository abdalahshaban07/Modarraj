// Football scores from football-data.org through our own proxy (the key never reaches the browser).
export interface Match { id: number; home: string; away: string; hs: number | null; as: number | null; status: 'finished' | 'live' | 'upcoming'; at: number }
const env = import.meta.env as Record<string, string | undefined>;
export const scoresUrl = env.VITE_SCORES_URL || '';

export function parseMatches(data: unknown): Match[] {
  const list = (data as { matches?: unknown[] } | null)?.matches;
  if (!Array.isArray(list)) return [];
  return list.flatMap((m: any) => {
    if (!m || typeof m.id !== 'number' || !m.homeTeam?.name || !m.awayTeam?.name || !m.utcDate) return [];
    const s = String(m.status);
    const status: Match['status'] = s === 'FINISHED' ? 'finished' : s === 'IN_PLAY' || s === 'PAUSED' ? 'live' : 'upcoming';
    const ft = m.score?.fullTime;
    return [{ id: m.id, home: String(m.homeTeam.shortName || m.homeTeam.name), away: String(m.awayTeam.shortName || m.awayTeam.name),
      hs: typeof ft?.home === 'number' ? ft.home : null, as: typeof ft?.away === 'number' ? ft.away : null, status, at: Date.parse(m.utcDate) }];
  }).sort((a, b) => b.at - a.at);
}

export async function fetchMatches(comp = 'PL', f: typeof fetch = fetch): Promise<Match[]> {
  if (!scoresUrl) throw new Error('scores not configured');
  const r = await f(`${scoresUrl}/matches/${comp}`);
  if (!r.ok) throw new Error('scores unavailable');
  return parseMatches(await r.json());
}
