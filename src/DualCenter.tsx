// Futuristic match center over a RECORDED capture (flag VITE_ENABLE_DUAL_REPLAY=1, preview builds only). Not live, no provider calls.
import { openMatch } from './matchnav';
import { memo, useEffect, useMemo, useRef, useState, startTransition } from 'react';
import data from './dualreplay.json';
import { frameStore, changeTicks, statusText, type Data, type Row, type Status, type Rec } from './dualreplay';
export const dualEnabled = (import.meta.env as Record<string, string | undefined>).VITE_ENABLE_DUAL_REPLAY === '1';
const D = data as unknown as Data;
const STEP = 5000;
const mmss = (ms: number) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const dot: Record<Status, string> = { agree: 'g', 'single-source': 'n', conflict: 'w', 'agree-state-differs': 'n', 'no-recent-source': 'z', unknown: 'z' };
export const abbr = (n: string) => { const m = n.match(/\bU(\d\d)\b/i); const w = n.replace(/\bU\d\d\b/i, '').replace(/\b(FC|SC|FK|CD|Club|Al|II)\b/gi, ' ').trim().split(/[\s-]+/).filter(Boolean); const a = (w[0] || n).slice(0, 3).toUpperCase(); return m ? `${a} U${m[1]}` : a; };
// Each team on its own line with its own score, so reading order (RTL or LTR) can never swap them.
const Teams = memo(function Teams({ r, big }: { r: Row; big?: boolean }) { const s = r.out.show!; const pre = s.state === 'pre'; return (
  <div className={`dc-teams${big ? ' big' : ''}`} dir="ltr">
    {[[r.u.home, s.score[0]], [r.u.away, s.score[1]]].map(([n, v], k) => <div className="dc-tl" key={k}><span className="dc-nm">{n}</span><b className="dc-sc" key={String(v) + k}>{pre ? '·' : v}</b></div>)}
  </div>); });
const Reading = ({ x, name, h, a }: { x: Rec | null; name: string; h: string; a: string }) => <div className={`dc-rd${x ? '' : ' none'}`} dir="ltr"><span>{name}</span>{x ? (x.state === 'pre' ? <b>not started</b> : <b>{abbr(h)} {x.score[0]} · {x.score[1]} {abbr(a)}</b>) : <b>no reading</b>}</div>;
export default function DualCenter({ lang }: { lang: 'ar' | 'en' }) {
  const ar = lang === 'ar';
  const store = useMemo(() => frameStore(D, STEP), []); const ticks = useMemo(() => changeTicks(D, STEP), []); const N = store.length;
  const [i, setI] = useState(() => { const q = Number(new URLSearchParams(location.search).get('t')); return Number.isFinite(q) && q > 0 ? Math.min(N - 1, Math.round((q - 1) / 5)) : 0; });
  const [play, setPlay] = useState(false); const [speed, setSpeed] = useState(10); const [filter, setFilter] = useState<'in' | 'pre' | 'post'>('in'); const [lg, setLg] = useState(''); const [pick, setPick] = useState<string | null>(null); const [diag, setDiag] = useState(false); const [dbg, setDbg] = useState(false); const [more, setMore] = useState(false);
  const acc = useRef(0); const hero = useRef<HTMLElement>(null);
  useEffect(() => { store.get(i); }, [store]); // first frame only on mount
  useEffect(() => { if (play) return; let h: number; const idle = (window as any).requestIdleCallback || ((f: () => void) => window.setTimeout(f, 40)); const go = () => { if (!store.warm(4)) h = idle(go); }; h = idle(go); return () => { (window as any).cancelIdleCallback?.(h); clearTimeout(h); }; }, [store, play]);
  useEffect(() => { if (!play) return; const h = setInterval(() => { acc.current += 250 * speed; const n = Math.floor(acc.current / STEP); if (n) { acc.current -= n * STEP; setI(x => { const y = Math.min(N - 1, x + n); if (y === N - 1) setPlay(false); return y; }); } }, 250); return () => clearInterval(h); }, [play, speed, N]);
  const f = store.get(i); const t = f.t;
  const st = (r: Row) => r.out.show!.state === 'cancelled' ? 'post' : r.out.show!.state;
  const all = useMemo(() => f.rows.filter(r => r.out.show), [f]);
  const counts = { in: all.filter(r => st(r) === 'in').length, pre: all.filter(r => st(r) === 'pre').length, post: all.filter(r => st(r) === 'post').length };
  const byTab = all.filter(r => st(r) === filter);
  const leagues = useMemo(() => { const m = new Map<string, number>(); for (const r of byTab) m.set(r.u.league || '—', (m.get(r.u.league || '—') || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6); }, [byTab]);
  const shownRows = (lg ? byTab.filter(r => (r.u.league || '—') === lg) : byTab).sort((a, b) => (filter === 'pre' ? a.u.kickoff - b.u.kickoff : (b.changedAt ?? -1) - (a.changedAt ?? -1) || a.u.kickoff - b.u.kickoff));
  const live = all.filter(r => st(r) === 'in');
  const spot = (pick && all.find(r => r.u.key === pick)) || live.find(r => r.out.status === 'conflict') || [...live].sort((a, b) => (b.changedAt ?? -1) - (a.changedAt ?? -1))[0] || all[0];
  const L = ar ? { rec: 'معاينة', live: 'جارية', pre: 'قادمة', post: 'انتهت', details: 'تفاصيل المصدر', hide: 'إخفاء', held: 'محتفظ بآخر نتيجة مؤكدة', cache: 'عمر القراءة هو عمر الكاش، مش عمر الحدث.', terms: 'مصادر اختبارية، شروط الاستخدام غير محسومة، ومفيش وعد بلحظية.', changes: 'تغييرات مسجّلة', recd: 'عن التسجيل', all: 'الكل', more: 'عرض الكل', less: 'أقل', fm: 'FotMob', es: 'ESPN', ctl: 'التحكم في التسجيل' } : { rec: 'PREVIEW', live: 'Live', pre: 'Next', post: 'Done', details: 'Source details', hide: 'Hide', held: 'holding last confirmed score', cache: 'Reading age is cache age, not event age.', terms: 'Test sources. Terms of use unresolved, no promise of instant updates.', changes: 'Recorded changes', recd: 'Recording', all: 'All', more: 'Show all', less: 'Fewer', fm: 'FotMob', es: 'ESPN', ctl: 'Replay controls' };
  const tm = (n: number) => new Date(n).toLocaleTimeString(ar ? 'ar-EG' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
  const pickRow = (r: Row) => { startTransition(() => { setPick(r.u.key); setDiag(false); }); hero.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const chip = (r: Row) => { const s = dot[r.out.status]; return s === 'w' ? <i className="dc-flag w" title={statusText(r.out.status, lang)}>≠</i> : s === 'g' ? <i className="dc-flag o" title={statusText(r.out.status, lang)}>✓✓</i> : s === 'n' ? <i className="dc-flag n" title={statusText(r.out.status, lang)}>1</i> : <i className="dc-flag z" title={statusText(r.out.status, lang)}>–</i>; };
  const myTicks = spot ? ticks.filter(k => k.name === `${spot.u.home} · ${spot.u.away}`) : [];
  const lim = filter === 'in' ? (more ? 99 : 8) : (more ? 99 : 6);
  const list = shownRows.slice(0, lim);
  return (
    <section className="dc" aria-label={L.rec}>
      <header className="dc-top">
        <span className="dc-rec" role="note">{ar ? 'بيانات اختبار مسجّلة، مش بث مباشر' : 'Recorded test data, not live'}</span>
        <small className="dc-when">{new Date(Date.parse(D.capturedFrom)).toLocaleDateString(ar ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short' })} · T+{mmss(t)}</small>
        <button type="button" className="dc-play" onClick={() => { if (i >= N - 1) setI(0); setPlay(p => !p); }} aria-label={play ? 'pause' : 'play'}>{play ? '❚❚' : '▶'}</button>
        <div className="dc-scrub"><input type="range" min={0} max={N - 1} value={i} onChange={e => { const v = +e.target.value; acc.current = 0; startTransition(() => setI(v)); }} aria-label={L.ctl} dir="ltr" />
          <div className="dc-ticks" dir="ltr">{ticks.map((k, j) => <button type="button" key={j} style={{ left: `${(k.i / (N - 1)) * 100}%` }} onClick={() => startTransition(() => setI(k.i))} aria-label={`${mmss(k.t)} ${k.name} ${k.what}`} title={`${mmss(k.t)} ${k.name} ${k.what}`} />)}</div></div>
        <button type="button" className="dc-gear" onClick={() => setDbg(d => !d)} aria-expanded={dbg} aria-label={L.ctl}>⋯</button>
        {dbg && <div className="dc-dbg" dir="ltr"><span>speed</span>{[1, 10, 30].map(s => <button key={s} type="button" className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>{s}×</button>)}<small>{L.terms}</small></div>}
      </header>
      {spot && (() => { const s = spot.out.show!; const sx = spot.out.status; return (
        <article className={`dc-hero s-${dot[sx]}`} ref={hero as any}>
          <div className="dc-hmeta"><span>{spot.u.league || '—'}</span><span className="dc-st">{st(spot) === 'in' ? L.live : st(spot) === 'post' ? L.post : tm(spot.u.kickoff)}</span><button type="button" className="dc-fb" onClick={() => setDiag(d => !d)} aria-expanded={diag} aria-label={statusText(sx, lang)} title={statusText(sx, lang)}>{chip(spot)}</button></div>
          <a className="dc-open" href={`#/match/${encodeURIComponent(spot.u.key)}`} onClick={() => openMatch({ id: spot.u.key, league: spot.u.league || '', home: spot.u.home, away: spot.u.away, hs: String(s.score[0]), as: String(s.score[1]), state: st(spot), detail: '', at: Number(spot.u.kickoff) || 0, sport: 'football', logoH: null, logoA: null, compLogo: null, slug: null })}><Teams r={spot} big /></a>
          {diag && <div className="dc-diag"><small className={`dc-sline ${dot[sx]}`}>{statusText(sx, lang)}{spot.out.held ? ` · ${L.held}` : ''}</small><Reading x={spot.fm} name={L.fm} h={spot.u.home} a={spot.u.away} /><Reading x={spot.es} name={L.es} h={spot.u.home} a={spot.u.away} />
            <small>{[spot.fm && `${L.fm} ${Math.round((t - spot.fm.observedAt) / 1000)}s`, spot.es && `${L.es} ${Math.round((t - spot.es.observedAt) / 1000)}s`].filter(Boolean).join(' · ')} · {L.cache}</small>
            {myTicks.length > 0 && <div className="dc-chg"><b>{L.changes}</b>{myTicks.map((k, j) => <button type="button" key={j} dir="ltr" onClick={() => startTransition(() => setI(k.i))}>{k.src === 'fotmob' ? L.fm : L.es} T+{mmss(k.t)} · {k.st === 'post' ? 'FT' : `${abbr(spot.u.home)} ${k.sc[0]}·${k.sc[1]} ${abbr(spot.u.away)}`}</button>)}</div>}
            {spot.out.notes.filter(n => !n.includes(' vs ')).length > 0 && <small>{spot.out.notes.filter(n => !n.includes(' vs ')).join(' · ')}</small>}</div>}
        </article>); })()}
      <nav className="dc-tabs" role="tablist">{(['in', 'pre', 'post'] as const).map(k => <button key={k} role="tab" type="button" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => { startTransition(() => { setFilter(k); setLg(''); setMore(false); }); }}><b>{counts[k]}</b><span>{L[k === 'in' ? 'live' : k]}</span></button>)}</nav>
      <div className="dc-lg" role="group"><button type="button" className={!lg ? 'on' : ''} onClick={() => setLg('')}>{L.all}</button>{leagues.map(([n, c]) => <button key={n} type="button" className={lg === n ? 'on' : ''} onClick={() => setLg(n)}>{n} <small>{c}</small></button>)}</div>
      <div className={`dc-grid ${filter}`}>
        {list.map(r => <button type="button" key={r.u.key} className={`dc-tile s-${dot[r.out.status]}${spot && r.u.key === spot.u.key ? ' sel' : ''}`} onClick={() => pickRow(r)}>
          <span className="dc-tm"><em>{r.u.league || '—'}</em>{chip(r)}</span><Teams r={r} /><small className="dc-ts">{st(r) === 'pre' ? tm(r.u.kickoff) : st(r) === 'post' ? L.post : L.live}</small></button>)}
      </div>
      {shownRows.length > lim && <button type="button" className="dc-link wide" onClick={() => setMore(true)}>{L.more} ({shownRows.length})</button>}
      {more && shownRows.length > (filter === 'in' ? 8 : 6) && <button type="button" className="dc-link wide" onClick={() => setMore(false)}>{L.less}</button>}
    </section>
  );
}
