import type { ScoreEvent } from './sportscore';
// Saves the match the visitor tapped, so its page survives a reload or a reopened tab on this device.
// It is a snapshot taken at tap time (capturedAt), never a fresh reading.
export const matchKey = (id: string) => 'modarraj:match:' + id;
const INDEX = 'modarraj:matches';
export interface SavedMatch { e: ScoreEvent; capturedAt: number }
export function saveMatch(e: ScoreEvent) {
  try {
    localStorage.setItem(matchKey(e.id), JSON.stringify({ e, capturedAt: Date.now() } satisfies SavedMatch));
    const ids: string[] = JSON.parse(localStorage.getItem(INDEX) || '[]').filter((x: string) => x !== e.id);
    ids.push(e.id);
    while (ids.length > 30) { const old = ids.shift()!; localStorage.removeItem(matchKey(old)); }
    localStorage.setItem(INDEX, JSON.stringify(ids));
  } catch { /* storage unavailable: the page shows the not-available state */ }
}
export function loadMatch(id: string): SavedMatch | null {
  try { const s = localStorage.getItem(matchKey(id)); const v = s ? JSON.parse(s) : null; return v && v.e && v.e.id === id ? v : null; } catch { return null; }
}
export function openMatch(e: ScoreEvent) { saveMatch(e); location.hash = '#/match/' + encodeURIComponent(e.id); }
