// Recorded dual-source replay. Pure functions over a retained 20-minute capture. Never calls a provider, never "live".
// Staleness here is retrieval/cache age only. It says nothing about how old the underlying match event is.
export type St = 'pre' | 'in' | 'post' | 'cancelled';
export interface Rec { src: 'fotmob' | 'espn'; id: string; home: string; away: string; kickoff: number; state: St; score: [number, number]; observedAt: number; maxAgeS: number }
export interface Raw { id: string; home: string; away: string; kickoff: number; tl: [number, string][] }
export interface Data { capturedFrom: string; durationMs: number; reads: { fotmob: number[]; espn: number[] }; league: Record<string, string>; fotmob: Raw[]; espn: Raw[]; maxAgeS: { fotmob: number; espn: number } }

const ALIAS: Record<string, string> = { khaldiya: 'khalidiyah', khalidiya: 'khalidiyah', khaldiyah: 'khalidiyah' };
export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(fc|sc|fk|cd|c\.d\.|club|al|u\d\d)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => ALIAS[w] || w).join(' ');
const tokMemo = new Map<string, Set<string>>();
const toks = (s: string) => { let r = tokMemo.get(s); if (!r) { r = new Set(norm(s).split(' ').filter(Boolean)); tokMemo.set(s, r); } return r; };
const ageGroup = (s: string) => (s.match(/\bU(\d\d)\b/i) || [])[1] || null;
export function nameSim(a: string, b: string) { if (ageGroup(a) !== ageGroup(b)) return 0; const A = toks(a), B = toks(b); if (!A.size || !B.size) return 0; let i = 0; for (const t of A) if (B.has(t)) i++; return i / Math.min(A.size, B.size); }
// Identity: kickoff within 10 min and same orientation. Swapped home/away is a mismatch, never a match.
export function sameMatch(x: { home: string; away: string; kickoff: number }, y: { home: string; away: string; kickoff: number }) {
  if (Math.abs(x.kickoff - y.kickoff) > 10 * 60000) return { ok: false, why: 'kickoff' };
  if (Math.min(nameSim(x.home, y.home), nameSim(x.away, y.away)) >= 0.5) return { ok: true, why: 'same' };
  if (Math.min(nameSim(x.home, y.away), nameSim(x.away, y.home)) >= 0.5) return { ok: false, why: 'swapped-orientation' };
  return { ok: false, why: 'names' };
}

export type Status = 'agree' | 'single-source' | 'conflict' | 'agree-state-differs' | 'no-recent-source' | 'unknown';
export interface Out { show: Rec | null; status: Status; notes: string[]; held: boolean }
const stale = (r: Rec, now: number) => now - r.observedAt > (r.maxAgeS + 5) * 1000;
export function reconcile(a: Rec | null, b: Rec | null, now: number, prev: { score: [number, number] } | null = null): Out {
  const out: Out = { show: null, status: 'unknown', notes: [], held: false };
  const live = [a, b].filter((r): r is Rec => !!r && !stale(r, now));
  for (const r of [a, b]) if (r && stale(r, now)) out.notes.push(`${r.src} stale`);
  if (!live.length) { out.status = 'no-recent-source'; out.show = prev && (a || b) ? { ...((a || b) as Rec), score: prev.score } : null; out.held = !!out.show; return out; }
  const drop = (s: [number, number]) => !!prev && (s[0] < prev.score[0] || s[1] < prev.score[1]);
  if (live.length === 1) {
    const x = live[0]; out.status = 'single-source';
    if (drop(x.score)) { out.show = { ...x, score: prev!.score }; out.held = true; out.notes.push('reversal-held-until-both-agree'); } else out.show = x; return out;
  }
  const [x, y] = live; const same = x.score[0] === y.score[0] && x.score[1] === y.score[1];
  if (same) { out.show = x; out.status = x.state === y.state ? 'agree' : 'agree-state-differs'; if (out.status !== 'agree') out.notes.push(`${x.src}:${x.state} vs ${y.src}:${y.state}`); if (drop(x.score)) out.notes.push('correction-confirmed-by-both'); }
  else { out.status = 'conflict'; out.notes.push(`${x.src} ${x.score.join('-')} vs ${y.src} ${y.score.join('-')}`); out.show = prev ? { ...x, score: prev.score } : null; out.held = !!prev; }
  return out;
}

const parseSig = (s: string): { state: St; score: [number, number] } => { const [st, sc] = s.split('|'); const [h, a] = sc.split('-').map(Number); return { state: st as St, score: [h, a] }; };
export interface Unified { key: string; home: string; away: string; kickoff: number; league: string; fm?: Raw; es?: Raw }
export function unify(d: Data): Unified[] {
  const used = new Set<string>(); const list: Unified[] = [];
  for (const f of d.fotmob) {
    const e = d.espn.find(x => !used.has(x.id) && sameMatch(f, x).ok); if (e) used.add(e.id);
    list.push({ key: 'f' + f.id, home: f.home, away: f.away, kickoff: f.kickoff, league: d.league[f.id] || '', fm: f, es: e });
  }
  for (const e of d.espn) if (!used.has(e.id)) list.push({ key: 'e' + e.id, home: e.home, away: e.away, kickoff: e.kickoff, league: '', es: e });
  return list;
}
const lastLE = (a: number[], t: number) => { let lo = 0, hi = a.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m] <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r < 0 ? null : a[r]; };
export function viewAt(src: 'fotmob' | 'espn', raw: Raw | undefined, d: Data, t: number): Rec | null {
  if (!raw) return null; const obsAt = lastLE(d.reads[src], t); if (obsAt == null) return null;
  let sig: string | null = null; for (const [tt, s] of raw.tl) if (tt <= obsAt) sig = s; else break;
  if (!sig) return null; const p = parseSig(sig);
  return { src, id: raw.id, home: raw.home, away: raw.away, kickoff: raw.kickoff, state: p.state, score: p.score, observedAt: obsAt, maxAgeS: d.maxAgeS[src] };
}
export interface Row { u: Unified; out: Out; fm: Rec | null; es: Rec | null; changedAt: number | null }
export interface Frame { t: number; rows: Row[] }
// Frames are computed lazily and cached (running "last accepted score" per match carries across frames). stepMs = replay resolution.
// Frame k samples the recording at k*step + 1 s, so frame 0 already includes the first readings.
export const OFF = 1000;
export function frameStore(d: Data, stepMs = 5000) {
  const U = unify(d); const prev = new Map<string, { score: [number, number] }>(); const lastKey = new Map<string, string>(); const changed = new Map<string, number>(); const frames: Frame[] = [];
  const length = Math.floor((d.durationMs - OFF) / stepMs) + 1;
  const compute = () => {
    const t = frames.length * stepMs + OFF;
    const rows: Row[] = U.map(u => {
      const fm = viewAt('fotmob', u.fm, d, t), es = viewAt('espn', u.es, d, t);
      const out = reconcile(fm, es, t, prev.get(u.key) || null);
      if (out.show && out.status !== 'no-recent-source') {
        if (!out.held) prev.set(u.key, { score: out.show.score });
        const k = out.show.state + '|' + out.show.score.join('-'); const lk = lastKey.get(u.key); if (lk && lk !== k) changed.set(u.key, t); lastKey.set(u.key, k);
      }
      return { u, out, fm, es, changedAt: changed.get(u.key) ?? null };
    });
    frames.push({ t, rows });
  };
  return { length, computed: () => frames.length, get(i: number): Frame { while (frames.length <= i && frames.length < length) compute(); return frames[Math.min(i, length - 1)]; },
    // advance a few frames in idle time so scrubbing is instant; returns true when finished
    warm(n: number) { for (let k = 0; k < n && frames.length < length; k++) compute(); return frames.length >= length; } };
}
export function buildFrames(d: Data, stepMs = 5000): Frame[] { const s = frameStore(d, stepMs); s.get(s.length - 1); return Array.from({ length: s.length }, (_, i) => s.get(i)); }
// Recorded reading changes (first reading showing a new state/score, either source) for the pulse strip.
export function changeTicks(d: Data, stepMs = 5000): { i: number; t: number; name: string; what: string; src: 'fotmob' | 'espn'; sc: [number, number]; st: St }[] {
  const out: { i: number; t: number; name: string; what: string; src: 'fotmob' | 'espn'; sc: [number, number]; st: St }[] = [];
  for (const u of unify(d)) for (const [raw, src] of [[u.fm, 'fotmob'], [u.es, 'espn']] as const) { if (!raw) continue; for (let k = 1; k < raw.tl.length; k++) { const [t, sig] = raw.tl[k]; if (sig === raw.tl[k - 1][1]) continue; const p = parseSig(sig); out.push({ i: Math.max(0, Math.min(Math.floor((d.durationMs - OFF) / stepMs), Math.ceil((t - OFF) / stepMs))), t, name: `${u.home} · ${u.away}`, src, sc: p.score, st: p.state, what: p.state === 'post' ? 'FT' : p.state === 'in' && sig.endsWith('0-0') ? '▶' : p.score.join(' : ') }); } }
  return out.sort((x, y) => x.t - y.t);
}
export const statusText = (s: Status, lang: 'ar' | 'en') => ({
  agree: { ar: 'المصدران متفقان', en: 'Both sources agree' },
  'single-source': { ar: 'مصدر واحد فقط', en: 'One source only' },
  conflict: { ar: 'مصدران مختلفان · نعرض آخر نتيجة مؤكدة', en: 'Sources differ · showing last confirmed' },
  'agree-state-differs': { ar: 'نفس النتيجة، الحالة مختلفة', en: 'Same score, status differs' },
  'no-recent-source': { ar: 'لا قراءة حديثة', en: 'No recent reading' },
  unknown: { ar: 'غير معروف', en: 'Unknown' },
}[s][lang]);
