// Maps the proxy payload (proxy/fotmob-live-worker.js) to ScoreFeed. Off unless VITE_FM_LIVE_URL is set. Not deployed.
import type { ScoreEvent, ScoreFeed } from './sportscore';
export interface LiveEv { id: string; l: string; h: string; a: string; hs: number | null; as: number | null; st: 'pre' | 'in' | 'post'; utc: string; x: boolean; min?: string }
export interface LivePayload { fetchedAt: number; stale: boolean; missingDates: string[]; events: LiveEv[] }
export const fmLiveUrl = (import.meta.env as Record<string, string | undefined>).VITE_FM_LIVE_URL || '';
export function liveToFeed(p: LivePayload): ScoreFeed {
  const events: ScoreEvent[] = p.events.map(e => ({
    id: 'fm' + e.id, league: e.l, home: e.h, away: e.a,
    hs: e.st === 'pre' ? null : String(e.hs ?? 0), as: e.st === 'pre' ? null : String(e.as ?? 0),
    state: e.x ? 'pre' : e.st, detail: e.x ? 'Postponed' : e.st === 'in' ? (e.min ? e.min + "'" : '') : e.st === 'post' ? 'FT' : 'Scheduled',
    tag: e.x ? { ar: 'مؤجلة', en: 'Postponed' } : undefined,
    at: Date.parse(e.utc), sport: 'football', logoH: null, logoA: null, compLogo: null, slug: null,
  }));
  return { events, updated: p.fetchedAt };
}
export async function fetchLive(signal?: AbortSignal): Promise<ScoreFeed | null> {
  if (!fmLiveUrl) return null;
  const r = await fetch(fmLiveUrl, { signal }); if (!r.ok) return null;
  return liveToFeed(await r.json() as LivePayload);
}
