// EXPERIMENTAL, off by default (VITE_ENABLE_FM_SNAPSHOT=1, preview builds only).
// Reads a static capture of an unofficial endpoint taken once on 2026-11-25. It never calls the provider,
// is not live, and no right to republish this data has been established.
import type { ScoreEvent, ScoreFeed } from './sportscore';
interface Snap { capturedAt: string; events: { id: string; l: string; h: string; a: string; hs: number | null; as: number | null; st: 'pre' | 'in' | 'post'; utc: string; x: boolean }[] }
export const fmEnabled = (import.meta.env as Record<string, string | undefined>).VITE_ENABLE_FM_SNAPSHOT === '1';
export function snapToEvents(s: Snap): ScoreFeed {
  const events: ScoreEvent[] = s.events.map(e => ({
    id: 'fm' + e.id, league: e.l, home: e.h, away: e.a,
    hs: e.st !== 'post' ? null : String(e.hs ?? 0), as: e.st !== 'post' ? null : String(e.as ?? 0),
    state: e.st === 'post' ? 'post' : 'pre', detail: e.x ? 'Postponed' : e.st === 'post' ? 'Finished at capture' : e.st === 'in' ? 'Started at capture' : 'Scheduled',
    tag: e.x ? { ar: 'مؤجلة', en: 'Postponed' } : e.st === 'in' ? { ar: 'بدأت وقت اللقطة، النتيجة غير متاحة', en: 'Started at capture, result unavailable' } : undefined,
    at: Date.parse(e.utc), sport: 'football', logoH: null, logoA: null, compLogo: null, slug: null,
  }));
  return { events, updated: Date.parse(s.capturedAt) };
}
export async function loadSnapshot(): Promise<ScoreFeed> {
  const m = await import('./fmsnapshot.json');
  return snapToEvents(m.default as unknown as Snap);
}
