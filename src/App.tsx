import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStored, useLang, useTheme, uid, download } from './common';
import { Icon } from './icons';
import { scoresUrl, fetchMatches, type Match } from './scores';
import { fmEnabled, loadSnapshot } from './fmsnapshot';
import { loadMatch, openMatch } from './matchnav';
import { NewsBody } from './newsbody';
import { useNews, STALE_MS, type NewsFeed } from './newsdata';
import DualCenter, { dualEnabled } from './DualCenter';
import { fetchScores, fetchMajorStep, fetchSchedule, fetchFootballData, hasFootballData, tsdbEnabled, inLocalDays, mergeEvents, fetchMatchDetail, fetchStandings, tableSlugs, type TableRow, type Player, dayKey, matchDays, leagueCounts, filterFeed, orderEvents, isPreferred, type ScoreFeed, type ScoreEvent, type MatchDetail, type Incident } from './sportscore';
import { sharedEnabled, ownerEmail, articleDoc, type Member, type Snapshot, type Shared } from './sharedcfg';
import { dict, seedArticles, seedCategories, covers, type Article, type Category, type CoverKey, type Dict } from './data';
import { filterArticles, addComment, deleteCategory, parseRoute, slug, readMinutes, validateArticle, validateComment, validateBackup, reactionKinds } from './logic';

const useHash = () => {
  const [h, setH] = useState(window.location.hash);
  useEffect(() => { const f = () => { setH(window.location.hash); window.scrollTo({ top: 0 }); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return parseRoute(h);
};
const cover = (a: Article) => (a.image in covers ? covers[a.image as CoverKey] : a.image.startsWith('data:') ? a.image : covers.court);
const num = (i: number) => String(i + 1).padStart(2, '0');
const initial = (s: string) => (s.trim()[0] || '؟').toUpperCase();

// Reveal-on-scroll: elements with .rv fade/rise in when they enter the viewport.
// The hidden state only exists under html.js (set by main.tsx), so without JS
// everything is simply visible. IO gets a generous bottom margin so content is
// revealed just before it scrolls in; unsupported IO reveals everything at once.
// A 4s safety net reveals anything still hidden, so content can never get stuck
// invisible (fast programmatic scrolls can outrun smooth-scroll + IO sampling).
const useReveal = (deps: unknown[] = []) => {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll('.rv:not(.in)'));
    if (!('IntersectionObserver' in window)) { els.forEach(el => el.classList.add('in')); return; }
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.08, rootMargin: '0px 0px 140px' });
    els.forEach(el => io.observe(el));
    const safe = setTimeout(() => els.forEach(el => el.classList.add('in')), 4000);
    return () => { io.disconnect(); clearTimeout(safe); };
  }, deps);
};

// Meaningful micro-interaction: cards lean toward the pointer (fine pointers only, reduced-motion safe).
const useTilt = (deps: unknown[] = []) => {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !window.matchMedia('(pointer: fine)').matches) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>('.lead,.card'));
    const cleanups = els.map(el => {
      const move = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
        el.style.transform = `perspective(900px) rotateX(${(-y * 4).toFixed(2)}deg) rotateY(${(x * 5).toFixed(2)}deg) translateY(-5px)`;
      };
      const leave = () => { el.style.transform = ''; };
      el.addEventListener('pointermove', move); el.addEventListener('pointerleave', leave);
      return () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); };
    });
    return () => cleanups.forEach(c => c());
  }, deps);
};

const sameArticle = (x: Article, y: Article) => JSON.stringify(articleDoc('', x)) === JSON.stringify(articleDoc('', y));

export default function App() {
  const [lang, setLang] = useLang('modarraj');
  const [theme, toggleTheme] = useTheme('modarraj');
  const t = dict[lang];
  const route = useHash();
  const [localArticles, setLocalArticles, ok] = useStored<Article[]>('modarraj:articles', seedArticles());
  const [localCats, setLocalCats] = useStored<Category[]>('modarraj:cats', seedCategories);
  const [cloud, setCloud] = useState<Snapshot | null>(null);
  const [member, setMember] = useState<Member | null>(null);
  const [syncErr, setSyncErr] = useState(false);
  // Firebase is a separate chunk: it loads after first paint so the match hub and articles are not blocked by it.
  const [shared, setShared] = useState<Shared | null>(null);
  useEffect(() => { if (sharedEnabled) import('./shared').then(m => setShared(m.createShared())).catch(() => setSyncErr(true)); }, []);
  useEffect(() => {
    if (!shared) return;
    (window as unknown as Record<string, unknown>).__modarrajTestSignIn = shared.testSignIn;
    const off1 = shared.onUser(setMember);
    const off2 = shared.subscribe(s => { setCloud(s); }, () => setSyncErr(true));
    return () => { off1(); off2(); };
  }, [shared]);
  useEffect(() => { if (!syncErr) return; const h = setTimeout(() => setSyncErr(false), 8000); return () => clearTimeout(h); }, [syncErr]);
  const articles = sharedEnabled ? cloud?.articles ?? [] : localArticles;
  const cats = sharedEnabled ? cloud?.cats ?? [] : localCats;
  // In shared mode the same editing UI works through these setters: they diff the change and write it to the shared database.
  const setArticles = (v: Article[] | ((p: Article[]) => Article[])) => {
    if (!sharedEnabled) return setLocalArticles(v);
    if (!shared || !member || member.anonymous || member.email !== ownerEmail) return;
    const next = typeof v === 'function' ? v(articles) : v;
    next.filter(n => { const p = articles.find(x => x.id === n.id); return !p || !sameArticle(p, n); }).forEach(n => shared.putArticle(member.uid, n).catch(() => setSyncErr(true)));
    articles.filter(p => !next.some(n => n.id === p.id)).forEach(p => shared.removeArticle(p.id).catch(() => setSyncErr(true)));
  };
  const setCats = (v: Category[]) => {
    if (!sharedEnabled) return setLocalCats(v);
    if (!shared || !member || member.anonymous || member.email !== ownerEmail) return;
    v.filter(n => !cats.some(p => p.id === n.id)).forEach(n => shared.putCategory(member.uid, n).catch(() => setSyncErr(true)));
    cats.filter(p => !v.some(n => n.id === p.id)).forEach(p => shared.removeCategory(p.id).catch(() => setSyncErr(true)));
  };
  const [localRx, setLocalRx] = useStored<Record<string, string>>('modarraj:reactions', {});
  const rxCounts = (id: string): Record<string, number> => (sharedEnabled ? cloud?.reactions[id] ?? {} : localRx[id] ? { [localRx[id]]: 1 } : {});
  const rxMine = (id: string) => (sharedEnabled ? cloud?.myReactions[id] : localRx[id]);
  const onReact = (id: string, kind: string | null) => {
    if (sharedEnabled) { shared?.setReaction(id, kind).catch(() => setSyncErr(true)); return; }
    setLocalRx(prev => { const n = { ...prev }; if (kind) n[id] = kind; else delete n[id]; return n; });
  };
  const catName = (id: string) => { const c = cats.find(x => x.id === id); return c ? c[lang] : '—'; };
  const date = (n: number) => new Date(n).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  useReveal([route.page, route.page === 'article' ? route.id : '', articles.length]);
  // Stadium spotlight follows the pointer (fine pointers only).
  useEffect(() => {
    if (window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const on = (e: PointerEvent) => { document.body.style.setProperty('--mx', e.clientX + 'px'); document.body.style.setProperty('--my', e.clientY + 'px'); };
    window.addEventListener('pointermove', on, { passive: true });
    return () => window.removeEventListener('pointermove', on);
  }, []);
  // Brand intro once per session.
  const [splashed, setSplashed] = useState(() => { try { return sessionStorage.getItem('modarraj:splashed') === '1'; } catch { return true; } });
  useEffect(() => {
    if (splashed) return;
    const h = setTimeout(() => { setSplashed(true); try { sessionStorage.setItem('modarraj:splashed', '1'); } catch { /* private mode */ } }, 1150);
    return () => clearTimeout(h);
  }, [splashed]);

  return (
    <div className="app">
      <div className="spot" aria-hidden="true" />
      {!splashed && <div className="splash" aria-hidden="true"><span className="mark big"><i /><i /><i /></span><b>{t.brand}</b></div>}
      <header className="mast">
        <a href="#/" className="logo"><span className="mark" aria-hidden="true"><i /><i /><i /></span><span className="word">{t.brand}<small>{t.tagline}</small></span></a>
        <nav>
          <a href="#/" className={route.page === 'home' ? 'on' : ''}>{t.home}</a>
          {sharedEnabled && shared && (member && !member.anonymous ? <button className="ghostbtn" onClick={() => shared.signOut()}>{member.name.split(' ')[0]} · {lang === 'ar' ? 'خروج' : 'Sign out'}</button> : <button className="ghostbtn" onClick={() => shared.signIn().catch(() => setSyncErr(true))}>{lang === 'ar' ? 'دخول المالك' : 'Owner sign-in'}</button>)}
          <button className="ghostbtn" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'EN' : 'ع'}</button>
          <button className="ghostbtn icobtn" onClick={toggleTheme} aria-label="theme"><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>
        </nav>
      </header>
      {syncErr && <div className="warn" role="alert">{lang === 'ar' ? 'مفيش اتصال بقاعدة البيانات المشتركة أو العملية مش مسموحة.' : 'The shared database is unreachable or the action was not allowed.'}</div>}
      {!ok && <div className="warn">{lang === 'ar' ? 'التخزين ممتلئ أو غير متاح' : 'Storage is full or unavailable'}</div>}
      <div className="page" key={route.page === 'article' || route.page === 'match' || route.page === 'news' ? route.page[0] + route.id : route.page}>
        {route.page === 'home' && <Home t={t} lang={lang} articles={articles} cats={cats} catName={catName} date={date} />}
        {route.page === 'news' && <NewsPage t={t} lang={lang} id={route.id!} />}
        {route.page === 'match' && <MatchPage t={t} lang={lang} id={route.id!} />}
        {route.page === 'article' && <ArticlePage t={t} lang={lang} article={articles.find(a => a.id === route.id)} catName={catName} date={date}
          onComment={(id, c) => (sharedEnabled ? shared?.addComment(id, c).catch(() => setSyncErr(true)) : setLocalArticles(a => a.map(x => (x.id === id ? addComment(x, c) : x))))}
          rxCounts={route.id ? rxCounts(route.id) : {}} rxMine={route.id ? rxMine(route.id) : undefined} onReact={k => route.id && onReact(route.id, k)} />}
      </div>
      <footer>
        <span className="fbrand">{t.brand} · {t.tagline}</span>
        <span>{newsTrial ? (lang === 'ar' ? 'أخبار رياضية: نص من «صحيفة عاجل»، وملخصات بصياغتنا من بطولات واليوم السابع مع رابط المصدر. حقوق الأخبار لأصحابها.' : 'Sports news: full text from Ajel (صحيفة عاجل); our own short summaries of Btolat and Youm7 stories, with a link to the source.') : sharedEnabled ? (lang === 'ar' ? 'المقالات بقلم صاحب الموقع، والتعليقات والتفاعلات مشتركة بين الزوار.' : 'Posts by the owner; comments and reactions are shared across visitors.') : t.local}</span>
        {!dualEnabled && <span>{t.scoresData} {fmEnabled ? <b>{lang === 'ar' ? 'لقطة اختبار ثابتة، مش مصدر منشور' : 'static test snapshot, not a published source'}</b> : <a className="credit" href="https://sportscore.com/" rel="dofollow">Powered by SportScore</a>}{hasFootballData && <> · <a className="credit" href="https://www.football-data.org/">Football data provided by the Football-Data.org API</a></>}{tsdbEnabled && <> · <a className="credit" href="https://www.thesportsdb.com/">TheSportsDB</a></>} · {t.scoresDelay}</span>}
      </footer>
    </div>
  );
}

const newsTrial = (import.meta.env as Record<string, string | undefined>).VITE_ENABLE_NEWS_TRIAL === '1';
const srcName = (f: NewsFeed, id: string) => f.sources.find(x => x.id === id)?.name ?? id;
const hhmm = (n: number, loc: string) => new Date(n).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
const NewsNote = ({ f, lang }: { f: NewsFeed; lang: 'ar' | 'en' }) => {
  const loc = lang === 'ar' ? 'ar-EG' : 'en-GB'; const bad = f.sources.filter(x => !x.ok); const old = Date.now() - f.generatedAt > STALE_MS;
  return (
    <small className="newsasof" data-gen={f.generatedAt}>{lang === 'ar' ? 'آخر تحديث ' : 'Updated '}{hhmm(f.generatedAt, loc)}
      {old && <b>{lang === 'ar' ? ' · قديم' : ' · stale'}</b>}
      {bad.length > 0 && <b>{lang === 'ar' ? ` · تعذّر تحديث ${bad.map(x => x.name).join('، ')}` : ` · could not update ${bad.map(x => x.name).join(', ')}`}</b>}
    </small>
  );
};
// Headline + source + time only. Cards open an in-app detail page; the original article opens at its publisher.
function NewsList({ lang }: { lang: 'ar' | 'en' }) {
  const st = useNews();
  const olRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = olRef.current; if (!el) return; let raf = 0;
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const r = el.getBoundingClientRect(); const p = Math.max(0, Math.min(1, (innerHeight * 0.65 - r.top) / Math.max(1, r.height))); el.style.setProperty('--p', String(p)); }); };
    on(); addEventListener('scroll', on, { passive: true }); addEventListener('resize', on);
    return () => { cancelAnimationFrame(raf); removeEventListener('scroll', on); removeEventListener('resize', on); };
  }, [st?.feed?.items.length]);
  if (!st || !st.feed) return null;
  const d = st.feed; const loc = lang === 'ar' ? 'ar-EG' : 'en-GB';
  const nf = new Intl.NumberFormat(loc); const u = lang === 'ar' ? ['د', 'س', 'ي'] : ['m', 'h', 'd'];
  const when = (n: number) => { const m = Math.max(0, Math.round((Date.now() - n) / 60000)); return m < 1 ? (lang === 'ar' ? 'الآن' : 'now') : m < 60 ? nf.format(m) + u[0] : m < 1440 ? nf.format(Math.round(m / 60)) + u[1] : nf.format(Math.round(m / 1440)) + u[2]; };
  const items = d.items;
  const [top, ...rest] = items;
  const fresh = (n: number) => Date.now() - n < 45 * 60000;
  const row = (i: (typeof items)[number], k: number) => (
    <li key={i.id} data-src={i.source} className={fresh(i.at) ? 'fresh' : undefined} style={{ '--i': Math.min(k, 9) } as React.CSSProperties}>
      <a href={'#/news/' + encodeURIComponent(i.id)}>
        <time>{when(i.at)}</time>
        <b>{i.title}</b>
        <small>{srcName(d, i.source)}</small>
      </a>
    </li>);
  return (
    <section className="news" aria-label={lang === 'ar' ? 'آخر الأخبار' : 'Latest news'}>
      <Tape items={d.items} d={d} />
      <h2 className="sect"><span>{lang === 'ar' ? 'آخر الأخبار' : 'Latest news'}</span></h2>
      {top && (
        <a className="ntop" data-src={top.source} href={'#/news/' + encodeURIComponent(top.id)} key={top.id}>
          <small><span>{srcName(d, top.source)}</span><time>{when(top.at)}</time></small>
          <h3>{top.title}</h3>
          {top.body && <p>{top.body.split(/\n+/)[0]}</p>}
        </a>)}
      <div className="npair">{rest.slice(0, 2).map((i, k) => (
        <a key={i.id} className="ncard" data-src={i.source} href={'#/news/' + encodeURIComponent(i.id)} style={{ '--i': k } as React.CSSProperties}>
          <time>{when(i.at)}</time><b>{i.title}</b><small>{srcName(d, i.source)}</small>
        </a>))}</div>
      <ol className="nlist" ref={olRef}>{rest.slice(2).map(row)}</ol>
      <NewsNote f={d} lang={lang} />
    </section>
  );
}

function NewsPage({ lang, t, id }: { lang: 'ar' | 'en'; t: Dict; id: string }) {
  const st = useNews();
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = () => { const h = document.documentElement; const max = h.scrollHeight - h.clientHeight; if (bar.current) bar.current.style.transform = `scaleX(${max > 0 ? Math.min(1, h.scrollTop / max) : 0})`; };
    on(); window.addEventListener('scroll', on, { passive: true }); window.addEventListener('resize', on);
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); };
  }, [id, st?.feed]);
  if (!st) return <main className="matchpage"><p className="empty">…</p></main>;
  const f = st.feed; const i = f?.items.find(x => x.id === id);
  if (!f || !i) return <main className="locked"><h2>{lang === 'ar' ? 'الخبر مش متاح' : 'Story not available'}</h2><p><a href="#/">{t.back}</a></p></main>;
  const loc = lang === 'ar' ? 'ar-EG' : 'en-GB';
  return (
    <main className="matchpage newspage" data-src={i.source}>
      <div className="readbar" ref={bar} aria-hidden="true" />
      <a href="#/" className="backlink">{lang === 'ar' ? '→' : '←'} {t.back}</a>
      <article className="ndetail">
      <header className="nhead"><i className="floor" aria-hidden="true" />
        <small className="nsrc"><a href={i.link} target="_blank" rel="noopener noreferrer"><i className="sdot" />{srcName(f, i.source)}<span aria-hidden="true"> ↗</span></a></small>
        <h1>{i.title}</h1>
        <time dateTime={new Date(i.at).toISOString()}>{new Date(i.at).toLocaleString(loc, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</time>
      </header>
        {i.image && <img className="nimg" src={i.image} alt="" loading="lazy" referrerPolicy="no-referrer" />}
        {i.body && <NewsBody text={i.body} />}
        {i.attribution && <small className="nattr"><a href={i.link} target="_blank" rel="noopener noreferrer">{i.attribution}</a></small>}
      </article>
      <NewsNote f={f} lang={lang} />
    </main>
  );
}

function Home({ t, lang, articles, cats, catName, date }: { t: Dict; lang: 'ar' | 'en'; articles: Article[]; cats: Category[]; catName: (s: string) => string; date: (n: number) => string }) {
  const [q, setQ] = useState(''); const [cat, setCat] = useState('');
  const [feed, setFeed] = useState<ScoreFeed | null>(null);
  const [sched, setSched] = useState<ScoreEvent[]>([]);
  useEffect(() => {
    let stop = false;
    if (dualEnabled) return; // recorded-replay preview: no provider calls at all
    if (fmEnabled) { loadSnapshot().then(x => { if (!stop) { setFeed(x); setSched([]); } }); return () => { stop = true; }; }
    const load = () => {
      fetchScores().then(x => !stop && setFeed(x)).catch(() => !stop && setFeed(null));
    };
    load();
    // Sources: football-data.org via our Worker (Europe, by date) when configured; SportScore per-club fixtures (followed Egyptian/Saudi/European clubs);
    // TheSportsDB only in preview builds (VITE_ENABLE_TSDB=1) because its free public-site terms are unresolved.
    const step = () => Promise.allSettled([hasFootballData ? fetchFootballData() : Promise.resolve([] as ScoreEvent[]), tsdbEnabled ? fetchMajorStep() : Promise.resolve([] as ScoreEvent[]), fetchSchedule()])
      .then(r => { if (!stop) setSched(inLocalDays(mergeEvents(...r.map(x => (x.status === 'fulfilled' ? x.value : []))))); });
    step();
    const h = setInterval(load, 120_000);
    const h2 = setInterval(step, tsdbEnabled ? 12_000 : 300_000);
    return () => { stop = true; clearInterval(h); clearInterval(h2); };
  }, []);
  const list = useMemo(() => filterArticles(articles, q, cat), [articles, q, cat]);
  const browsing = !!q || !!cat;
  const lead = list.find(a => a.body.trim().length >= 120) ?? list[0];
  const rail = list.filter(a => a !== lead).slice(0, 3);
  const rest = list.filter(a => a !== lead && !rail.includes(a));
  const totalComments = articles.reduce((n, a) => n + a.comments.length, 0);
  const totalMinutes = articles.reduce((n, a) => n + readMinutes(a), 0);
  useTilt([list.length, browsing]);
  return (
    <main>
      {dualEnabled ? <DualCenter lang={lang} /> : <MatchHub lang={lang} t={t} feed={feed} sched={sched} />}
      {false && (
        <section className="stats rv">
          <div><b><Count n={articles.length} /></b><span>{t.articles}</span></div>
          <div><b><Count n={cats.length} /></b><span>{t.categories}</span></div>
          <div><b><Count n={totalComments} /></b><span>{t.comments}</span></div>
          <div><b><Count n={totalMinutes} /></b><span>{t.min}</span></div>
        </section>
      )}
      {newsTrial && <NewsList lang={lang} />}
      {!newsTrial && !browsing && lead && (
        <section className="hero">
          <a className="lead rv in" href={`#/article/${lead.id}`}>
            <div className="lead-img"><img src={cover(lead)} alt="" /><span className="flash" aria-hidden="true" /><span className="flash f2" aria-hidden="true" /><span className="tag">{catName(lead.category)}</span><span className="issue">{num(0)}</span></div>
            <div className="lead-body">
              <small className="kicker">{t.featured} — {date(lead.at)}</small>
              <h1>{lead.title}</h1>
              <p>{lead.subtitle}</p>
              <div className="meta"><span className="avatar">{initial(lead.author)}</span><span>{t.by} {lead.author}</span><i>·</i><span>{readMinutes(lead)} {t.min}</span><i>·</i><span><Icon name="comment" size={13} /> {lead.comments.length}</span></div>
              <span className="cta">{t.read}<Icon name="arrow" size={15} /></span>
            </div>
          </a>
          {rail.length > 0 && <aside className="rail">
            {rail.map((a, i) => (
              <a key={a.id} className="railitem rv" style={{ transitionDelay: i * 90 + 'ms' }} href={`#/article/${a.id}`}>
                <span className="rnum">{num(i + 1)}</span>
                <img src={cover(a)} alt="" loading="lazy" />
                <div><small>{catName(a.category)} · {readMinutes(a)} {t.min}</small><h4>{a.title}</h4></div>
              </a>))}
          </aside>}
        </section>
      )}
      {!newsTrial && <><div className="browse">
        <h2 className="sect"><span>{t.latest}</span></h2>
        <div className="sbar">
          <Icon name="search" size={16} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={t.search} aria-label={t.search} />
        </div>
        <div className="chips"><button className={!cat ? 'on' : ''} onClick={() => setCat('')}>{t.all}</button>
          {cats.map(c => <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}>{c[lang]}</button>)}</div>
      </div>
      {list.length === 0 && <p className="empty">{t.empty}</p>}
      <div className="grid">{(browsing ? list : rest).map((a, i) => (
        <a key={a.id} className="card rv" href={`#/article/${a.id}`} style={{ transitionDelay: (i % 6) * 60 + 'ms' }}>
          <div className="card-img"><img src={cover(a)} alt="" loading="lazy" /><span className="cnum">{num(i + (browsing ? 0 : 4))}</span><span className="ctag">{catName(a.category)}</span></div>
          <div className="card-body">
            <h3>{a.title}</h3><p>{a.subtitle}</p>
            <div className="meta"><span className="avatar">{initial(a.author)}</span><span>{a.author}</span><i>·</i><span>{date(a.at)}</span><i>·</i><span>{readMinutes(a)} {t.min}</span><i>·</i><span><Icon name="comment" size={13} /> {a.comments.length}</span></div>
          </div>
        </a>))}</div></>}
    </main>
  );
}

const rxLabel: Record<string, keyof Dict> = { like: 'rxLike', love: 'rxLove', fire: 'rxFire' };
function ArticlePage({ t, lang, article, catName, date, onComment, rxCounts, rxMine, onReact }: { t: Dict; lang: 'ar' | 'en'; article?: Article; catName: (s: string) => string; date: (n: number) => string; onComment: (id: string, c: import('./data').Comment) => void; rxCounts: Record<string, number>; rxMine?: string; onReact: (kind: string | null) => void }) {
  const [f, setF] = useState({ subject: '', body: '', author: '', email: '' });
  const [err, setErr] = useState('');
  const progRef = useRef<HTMLDivElement>(null);
  const clkRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = () => { const h = document.documentElement; const p = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight); if (progRef.current) progRef.current.style.transform = `scaleX(${p})`;
      const c = clkRef.current; if (c) { c.dataset.on = (h.scrollTop > 240 && p < 0.93) ? '1' : '0'; const n = c.querySelector('b'); if (n) n.textContent = String(Math.round(p * 100)); c.style.setProperty('--p', String(p)); } };
    on(); window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [article?.id]);
  if (!article) return <main><p className="empty">{t.notFound}</p><a className="back" href="#/">{lang === 'ar' ? '→' : '←'} {t.back}</a></main>;
  const paras = article.body.split(/\n\n+/);
  return (
    <main className="read">
      <div className="prog" ref={progRef} aria-hidden="true" />
      <div className="rclock" ref={clkRef} data-on="0" dir="ltr" aria-hidden="true"><b>0</b><u>%</u></div>
      <div className="ahero rv in">
        <i className="floor" aria-hidden="true" />
        <img src={cover(article)} alt="" /><span className="flash" aria-hidden="true" />
        <div className="ahero-ov">
          <a href="#/" className="back"><Icon name="arrow" size={14} /> {t.back}</a>
          <small className="kicker">{catName(article.category)} · {readMinutes(article)} {t.min}</small>
          <h1 dir="auto">{article.title}</h1>
          <p className="sub" dir="auto">{article.subtitle}</p>
          <div className="meta"><span className="avatar">{initial(article.author)}</span><span>{t.by} {article.author}</span><i>·</i><span>{date(article.at)}</span></div>
        </div>
      </div>
      <div className="text rv in">{paras.map((p, i) => <div key={i} className="pw"><p dir="auto" className={i === 0 ? 'firstp' : ''}>{p}</p></div>)}</div>
      <div className="rxrow rv in" role="group" aria-label={t.reactions}>
        {reactionKinds.map(k => (
          <button key={k.id} type="button" className={'rxbtn' + (rxMine === k.id ? ' on' : '')} aria-pressed={rxMine === k.id} aria-label={t[rxLabel[k.id]]}
            onClick={() => onReact(rxMine === k.id ? null : k.id)}>
            <Icon name={k.icon} size={16} fill={rxMine === k.id} /><b>{rxCounts[k.id] ?? 0}</b>
          </button>
        ))}
      </div>
      <section className="comments rv in">
        <h3 className="sect"><span>{t.comments} ({article.comments.length})</span></h3>
        {article.comments.length === 0 && <p className="empty">{t.noComments}</p>}
        <ul>{article.comments.map(c => <li key={c.id}><span className="avatar">{initial(c.author)}</span><div><b>{c.author}</b>{c.subject && <em> · {c.subject}</em>}<p dir="auto">{c.body}</p><small>{date(c.at)}</small></div></li>)}</ul>
        <form onSubmit={e => { e.preventDefault(); if (!validateComment(f)) { setErr(t.commentRequired); return; } onComment(article.id, { id: uid(), at: Date.now(), ...f, author: f.author.trim(), body: f.body.trim() }); setF({ subject: '', body: '', author: '', email: '' }); setErr(''); }}>
          <h4>{t.addComment}</h4>
          <div className="two"><input placeholder={t.author} value={f.author} onChange={e => setF({ ...f, author: e.target.value })} /><input type="email" placeholder={t.email} value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></div>
          <input placeholder={t.subject} value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })} />
          <textarea rows={3} placeholder={t.body} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} />
          {err && <p className="err" role="alert">{err}</p>}
          <button className="primary">{t.send}</button>
        </form>
      </section>
    </main>
  );
}


// Live scores ticker, SportScore free tier (attribution link in the footer).
// Shows the real provider data: competition names as sent, actual freshness time, LIVE only for in-play.
function Ticker({ lang, t, feed }: { lang: 'ar' | 'en'; t: Dict; feed: ScoreFeed | null }) {
  if (!feed || !feed.events.length) return null;
  const loc = lang === 'ar' ? 'ar-EG' : 'en-GB';
  const kickoff = (n: number) => n ? new Date(n).toLocaleString(loc, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const clock = new Date(feed.updated).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  const items = feed.events.slice(0, 24);
  const cell = (e: ScoreEvent, key: string) => (
    <span className="tk" key={key + e.id}><em className={e.state === 'in' ? 'live' : ''}>{e.state === 'in' ? t.live : e.league}</em>
      <span className="t">{e.home}</span> {e.state === 'pre' ? <b>×</b> : <b>{e.hs ?? '–'} : {e.as ?? '–'}</b>} <span className="t">{e.away}</span>
      <small>{e.state === 'post' ? t.ft : e.state === 'in' ? e.detail : <>{kickoff(e.at)}{e.tag ? ' · ' + e.tag.en : ''}</>}</small></span>);
  return (
    <section className="ticker" aria-label={t.scores}>
      <span className="tlabel">{t.updated} {clock}</span>
      <div className="track">{items.map(e => cell(e, 'a'))}{items.map(e => cell(e, 'b'))}</div>
    </section>
  );
}

// Counts up when it scrolls into view.
// Counts up when it scrolls into view. The final value is what renders by
// default, so without JS, without IO, or before the animation the real number
// is always on screen; the count-up is an enhancement on top of it.
function Count({ n }: { n: number }) {
  const [v, setV] = useState(n);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) { setV(n); return; }
    const io = new IntersectionObserver(es => {
      if (!es[0].isIntersecting) return;
      io.disconnect();
      setV(0);
      const t0 = performance.now();
      const step = (now: number) => {
        const p = Math.min(1, (now - t0) / 800);
        setV(Math.round(n * (1 - Math.pow(1 - p, 3))));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, [n]);
  return <span ref={ref}>{v}</span>;
}

// Match Hub: the first-screen experience. Real schedules, scores and per-match
// timelines from SportScore. The widget feed has no date or league parameters,
// so the day tabs and league filters are built strictly from the days and
// competitions actually present in the feed; nothing is promised beyond it.
function Stage({ e, t, kick }: { e: ScoreEvent; t: Dict; kick: (n: number) => string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [dock, setDock] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([x]) => setDock(!x.isIntersecting && x.boundingClientRect.bottom < 80), { rootMargin: '-56px 0px 0px 0px' });
    io.observe(el); return () => io.disconnect();
  }, [e.id]);
  const sc = (v: string | null) => e.state === 'pre' ? '–' : v ?? '–';
  const status = e.state === 'in' ? <em className="live">{e.detail || t.live}</em> : e.state === 'post' ? t.ft : kick(e.at);
  return (
    <>
      <button type="button" ref={ref} className={`mhero ${e.state}`} onClick={() => openMatch(e)} title={t.tapForDetails}>
        <i className="floor" aria-hidden="true" />
        <small className="mcomp"><span className="lg">{e.league}</span><span className="st">{status}</span></small>
        <span className="hrow" dir="ltr">
          <span className="hteam"><Team name={e.home} logo={e.logoH} /></span>
          <b className="hscore"><i>{sc(e.hs)}</i><u>:</u><i>{sc(e.as)}</i></b>
          <span className="hteam"><Team name={e.away} logo={e.logoA} /></span>
        </span>
      </button>
      {dock && createPortal(
        <button type="button" className={`dock ${e.state}`} dir="ltr" onClick={() => openMatch(e)} aria-label={`${e.home} ${sc(e.hs)} ${sc(e.as)} ${e.away}`}>
          {e.state === 'in' && <i className="dd" />}<span className="dn">{e.home}</span><b>{sc(e.hs)}<u>:</u>{sc(e.as)}</b><span className="dn">{e.away}</span>
        </button>, document.body)}
    </>
  );
}

function Tape({ items, d }: { items: NewsFeed['items']; d: NewsFeed }) {
  const list = items.slice(0, 8);
  if (!list.length) return null;
  const one = (k: string, hide: boolean) => list.map(i => (
    <a key={k + i.id} href={'#/news/' + encodeURIComponent(i.id)} data-src={i.source} tabIndex={hide ? -1 : undefined} aria-hidden={hide || undefined}><i />{i.title}</a>));
  return (
    <div className="tape" style={{ '--n': list.length } as React.CSSProperties}>
      <div className="track">{one('a', false)}{one('b', true)}</div>
    </div>
  );
}

function MatchHub({ lang, t, feed, sched }: { lang: 'ar' | 'en'; t: Dict; feed: ScoreFeed | null; sched: ScoreEvent[] }) {
  const [day, setDay] = useState('');
  const [sport, setSport] = useState('');
  const [league, setLeague] = useState('');
  const [all, setAll] = useState(false);
  const [pages, setPages] = useState(1);
  const [compact] = useState(() => window.matchMedia('(max-width:640px)').matches);
  const initial = compact ? 10 : 8;
  const loc = lang === 'ar' ? 'ar-EG' : 'en-GB';
  const kick = (n: number) => n ? new Date(n).toLocaleString(loc, { hour: '2-digit', minute: '2-digit' }) : '';
  if (!feed || !feed.events.length) {
    return <section className="mhub rv"><div className="hubhead"><h2 className="hubtitle">{t.matchCenter}</h2></div><p className="empty">{t.noScores}</p></section>;
  }
  const clock = new Date(feed.updated).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  const off = -new Date().getTimezoneOffset() / 60;
  const gmt = `GMT${off >= 0 ? '+' : '−'}${Math.abs(off)}`;
  // One pool: rolling feed (live + recent) plus real upcoming fixtures, deduped.
  const pool = mergeEvents(feed.events, sched);
  const todayKey0 = dayKey(Date.now()); const days = [0, 1, 2].map(i => dayKey(Date.now() + i * 86400000)); // always today, tomorrow, day+2, even when a day has no data from our sources // rolling day + nearest upcoming days
  const todayK = dayKey(Date.now());
  const selDay = days.includes(day) ? day
    : (days.find(d => pool.some(e => e.state === 'in' && e.at && dayKey(e.at) === d))
      ?? (days.includes(todayK) ? todayK : (days.find(d => d >= todayK) ?? days[0])));
  const dayLabel = (d: string) => {
    const todayK = dayKey(Date.now());
    if (d === todayK) return t.today;
    if (d === dayKey(Date.now() + 86400000)) return t.tomorrow;
    if (d === dayKey(Date.now() - 86400000)) return t.yesterday;
    return new Date(d + 'T12:00:00').toLocaleDateString(loc, { weekday: 'short', day: 'numeric' });
  };
  const sports = [...new Set(pool.map(e => e.sport))];
  const dayEvents = orderEvents(filterFeed(pool, selDay, sport)).sort((a, b) => Number(isPreferred(b)) - Number(isPreferred(a)));
  const leagues = leagueCounts(dayEvents).slice(0, 5);
  const selLeague = leagues.some(l => l.league === league) ? league : '';
  const list = filterFeed(dayEvents, '', '', selLeague);
  const shown = all ? list.slice(0, 60 * pages) : list.slice(0, initial);
  const sportName = (s: string) => s === 'football' ? t.football : s === 'basketball' ? t.basketball : s;
  return (
    <section className="mhub rv" data-open={all ? '1' : undefined}>
      <div className="hubhead">
        <h2 className="hubtitle">{t.matchCenter}</h2>
        <div className="hubmeta">
          {pool.some(e => e.state === 'in') && <span className="hchip"><i className="hdot" />{t.live} · {pool.filter(e => e.state === 'in').length}</span>}
          <span className="hchip">{fmEnabled ? (lang === 'ar' ? `لقطة ثابتة ${clock}` : `Static snapshot ${clock}`) : <>{t.updated} {clock}</>}</span>
          
        </div>
      </div>
      <div className="daychips" role="tablist">
        {days.map(d => {
          const n = pool.filter(e => e.at && dayKey(e.at) === d).length;
          const live = pool.some(e => e.state === 'in' && e.at && dayKey(e.at) === d);
          return <button key={d} role="tab" aria-selected={d === selDay} className={d === selDay ? 'on' : ''} onClick={() => { setDay(d); setLeague(''); }}>
            <b>{dayLabel(d)}</b><small>{n}{live ? ' ●' : ''}</small></button>;
        })}
      </div>
      <div className="chips hubfilters">
        {sports.length > 1 && <><button className={!sport ? 'on' : ''} onClick={() => { setSport(''); setLeague(''); }}>{t.allSports}</button>
          {sports.map(s => <button key={s} className={sport === s ? 'on' : ''} onClick={() => { setSport(s); setLeague(''); }}>{sportName(s)}</button>)}<i className="vsep" /></>}
        <button className={!selLeague ? 'on' : ''} onClick={() => setLeague('')}>{t.allLeagues}</button>
        {leagues.map(l => <button key={l.league} className={selLeague === l.league ? 'on' : ''} onClick={() => setLeague(l.league)}>{l.league} <small>({l.count})</small></button>)}
      </div>
      {list.length === 0 && <p className="empty">{t.noMatchesDay}</p>}
      {!all && shown[0] && <Stage e={shown[0]} t={t} kick={kick} />}
      <div className={`mgrid${all ? ' open' : ''}`} key={`${selDay}|${sport}|${selLeague}`}>
        {(all ? shown : shown.slice(1)).map((e, i) => (
          <button type="button" className={`mcard ${e.state}`} key={e.id} onClick={() => openMatch(e)} title={t.tapForDetails} style={{ '--i': Math.min(i, 8) } as React.CSSProperties}>
            <small className="mcomp"><span className="lg">{e.league}</span><span className="st">{e.state === 'in' ? <em className="live">{e.detail || t.live}</em> : e.state === 'post' ? t.ft : kick(e.at)}</span></small>
            <span className="trow"><Team name={e.home} logo={e.logoH} /><b className="tsc">{e.state === 'pre' ? '' : e.hs ?? '–'}</b></span>
            <span className="trow"><Team name={e.away} logo={e.logoA} /><b className="tsc">{e.state === 'pre' ? '' : e.as ?? '–'}</b></span>
            {e.tag && <small className="snaptag">{lang === 'ar' ? e.tag.ar : e.tag.en}</small>}
          </button>))}
      </div>
      {!all && list.length > 0 && (list.length > shown.length || compact) && <button type="button" className="ghostbtn showall" onClick={() => setAll(true)}>{lang === 'ar' ? 'كل المباريات ' : 'All matches '}<bdi>({list.length})</bdi></button>}
      {all && list.length > shown.length && <button type="button" className="ghostbtn showall" onClick={() => setPages(n => n + 1)}>{lang === 'ar' ? 'عرض المزيد ' : 'Show more '}<bdi>({list.length - shown.length})</bdi></button>}
      {all && (list.length > initial || compact) && <button type="button" className="ghostbtn showall" onClick={() => { setAll(false); setPages(1); }}>{lang === 'ar' ? 'إخفاء المباريات' : 'Show fewer'}</button>}
      
    </section>
  );
}

function Team({ name, logo }: { name: string; logo: string | null }) {
  return <span className="mteam">{logo ? <img src={logo} alt="" loading="lazy" onError={ev => { ev.currentTarget.style.display = 'none'; }} /> : <i className="mbadge">{initial(name)}</i>}<span className="mname">{name}</span></span>;
}

// Live countdown to kickoff, ticking every 30s. Hides itself once the match starts.
function Countdown({ at, lang }: { at: number; lang: 'ar' | 'en' }) {
  const [left, setLeft] = useState(() => at - Date.now());
  useEffect(() => {
    const h = setInterval(() => setLeft(at - Date.now()), 30_000);
    return () => clearInterval(h);
  }, [at]);
  if (left <= 0) return null;
  const m = Math.floor(left / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  const txt = lang === 'ar'
    ? (d > 0 ? `باقي ${d} يوم و${h} ساعة` : h > 0 ? `باقي ${h} ساعة و${mm} دقيقة` : `باقي ${mm} دقيقة`)
    : (d > 0 ? `starts in ${d}d ${h}h` : h > 0 ? `starts in ${h}h ${mm}m` : `starts in ${mm}m`);
  return <span className="cdown"><i className="hdot" />{txt}</span>;
}

function Ball() {
  return <svg className="xball" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#f4f7f2" stroke="#05070a" strokeWidth="1.2" /><path d="M12 7.2l4 2.9-1.5 4.7h-5L8 10.1z" fill="#05070a" /><path d="M12 7.2V2.3M16 10.1l4.6-1.4M14.5 14.8l2.9 4M9.5 14.8l-2.9 4M8 10.1L3.4 8.7" stroke="#05070a" strokeWidth="1.2" fill="none" /></svg>;
}
function SubIcon() {
  return <svg className="xsubi" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 20V8M8 4l-4.5 5h9z" fill="#3ddc84" stroke="#3ddc84" strokeWidth="1.6" strokeLinejoin="round" /><path d="M16 4v12M16 20l-4.5-5h9z" fill="#ff5252" stroke="#ff5252" strokeWidth="1.6" strokeLinejoin="round" /></svg>;
}
function MatchPage({ lang, t, id }: { lang: 'ar' | 'en'; t: Dict; id: string }) {
  const saved = useMemo(() => loadMatch(id), [id]); const e = saved?.e ?? null;
  const [d, setD] = useState<MatchDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [tbl, setTbl] = useState<TableRow[] | null>(null);
  const [tab, setTab] = useState('d'); const [all, setAll] = useState(false);
  useEffect(() => { const s = e && tableSlugs[e.league]; if (!s) return; let stop = false; fetchStandings(s).then(x => !stop && setTbl(x)).catch(() => {}); return () => { stop = true; }; }, [e]);
  useEffect(() => { if (!e || !e.slug) return; let stop = false; fetchMatchDetail(e).then(x => !stop && setD(x)).catch(() => !stop && setFailed(true)); return () => { stop = true; }; }, [e]);
  if (!e) return <main className="locked"><h2>{lang === 'ar' ? 'المباراة مش متاحة' : 'Match not available'}</h2><p><a href="#/">{t.back}</a></p></main>;
  const loc = lang === 'ar' ? 'ar-EG' : 'en-GB';
  const kick = (n: number) => n ? new Date(n).toLocaleString(loc, { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const label = (i: Incident) => i.isGoal ? t.goal : i.isSub ? t.sub : /red/i.test(i.type) ? t.red : i.isCard ? t.yellow : i.type;
  const noDetail = !e.slug || failed || (d && !d.incidents.length);
  const recorded = e.slug === null && e.detail === '' ;
  const status = e.state === 'post' ? t.ft : e.state === 'in' ? (recorded ? (e.at ? (lang === 'ar' ? 'بدأت ' : 'Kick-off ') + new Date(e.at).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' }) : '') : `${t.live}${e.detail ? ` · ${e.detail}` : ''}`) : kick(e.at);
  const statsList = () => <ul className="mstats">{d!.stats.map((r, k) => (
    <li key={k}><b><bdi dir="ltr">{r.home}{r.suffix}</bdi></b><span className="sl">{statLabel(r.label, lang)}</span><b><bdi dir="ltr">{r.away}{r.suffix}</bdi></b>
      <i className="sbar"><u style={{ width: r.homePct + '%' }} /><s style={{ width: r.awayPct + '%' }} /></i></li>))}</ul>;
  const tableEl = () => <table className="mtbl" dir="ltr"><thead><tr><th>#</th><th /><th>{t.pld}</th><th>{t.gdl}</th><th>{t.ptsl}</th></tr></thead>
    <tbody>{tbl!.map(r => <tr key={r.pos} className={r.team === e.home || r.team === e.away ? 'me' : ''}><td>{r.pos}</td><td className="tn">{r.logo && <img src={r.logo} alt="" loading="lazy" />}{r.team}</td><td>{r.p}</td><td>{r.gd}</td><td><b>{r.pts}</b></td></tr>)}</tbody></table>;
  const sc = (a: number | string | null | undefined, b: number | string | null | undefined) => <span className="xsc"><b>{a ?? '–'}</b><u>-</u><b>{b ?? '–'}</b></span>;
  const hasStats = !!(d && d.stats.length);
  const hasTable = !!(tbl && tbl.length);
  const tabs: [string, string][] = [['d', t.xDetails], ...(d && d.lineups ? [['l', t.mLineups] as [string, string]] : []), ...(hasStats ? [['s', t.mStats] as [string, string]] : []), ...(hasTable ? [['t', t.mTable] as [string, string]] : [])];
  const tabNow = tabs.some(x => x[0] === tab) ? tab : 'd';
  const evs = (d ? d.incidents.map((i, k) => ({ i, k })) : []).filter(x => all || x.i.isGoal || /red/i.test(x.i.type) || (!x.i.isCard && !x.i.isSub)).sort((p, q) => ((q.i.time ?? 0) - (p.i.time ?? 0)) || (q.k - p.k));
  const late = evs.filter(x => (x.i.time ?? 0) > 45), early = evs.filter(x => (x.i.time ?? 0) <= 45);
  const row = ({ i, k }: { i: Incident; k: number }) => (
    <li key={k} className={`xev ${i.side}`}>
      <div className="xw">
        <i className={`xi ${i.isGoal ? 'g' : i.isSub ? 's' : /red/i.test(i.type) ? 'r' : i.isCard ? 'y' : 'o'}`}>{i.isGoal ? <Ball /> : i.isSub ? <SubIcon /> : !i.isCard ? <span className="xvar">VAR</span> : null}</i>
        <div className="xtx">
          {i.isSub ? <>
            <b className="xp"><span className="xtag in">{t.xIn}</span>{i.playerIn}</b>
            {i.playerOut && <b className="xp o"><span className="xtag out">{t.xOut}</span>{i.playerOut}</b>}</> : <b className="xp">{i.player || label(i)}</b>}
          {!i.isGoal && !i.isSub && !i.isCard && <em>{label(i)}</em>}
          {i.isGoal && i.hsAfter != null && i.asAfter != null && sc(i.hsAfter, i.asAfter)}
        </div>
      </div>
      <b className="xm" dir="ltr">{i.time != null ? `${i.time}'` : ''}</b>
      <span />
    </li>);
  return (
    <main className="matchpage xpage">
      <header className={`xhead ${e.state}`} aria-label={`${e.home} ${e.hs ?? ''} ${e.as ?? ''} ${e.away}`}>
        <div className="xtop"><a href="#/" className="xback" aria-label={t.back}>{lang === 'ar' ? '→' : '←'}</a><span className="xlg">{e.league}</span></div>
        <div className="xteams">
          <span className="xt"><Team name={e.home} logo={e.logoH} /></span>
          <div className="xmid">
            {e.at ? <small className="xdate" dir="ltr">{new Date(e.at).toLocaleDateString('en-GB', { month: '2-digit', day: '2-digit' }).split('/').reverse().join('/')}</small> : null}
            <b className="xbig">{e.state === 'pre' ? <i>vs</i> : sc(e.hs, e.as)}</b>
          </div>
          <span className="xt"><Team name={e.away} logo={e.logoA} /></span>
        </div>
        {status && <p className="xstat">{status}</p>}
        {tabs.length > 1 && <nav className="xtabs" role="tablist">{tabs.map(([k, n]) => <button key={k} role="tab" aria-selected={tabNow === k} className={tabNow === k ? 'on' : ''} onClick={() => setTab(k)}>{n}</button>)}</nav>}
      </header>
      <section className="mdetail xbody">
        {e.slug && !d && !failed && <p className="empty">…</p>}
        {noDetail && <p className="empty">{t.noDetails}</p>}
        {tabNow === 'd' && d && d.incidents.length > 0 && (
          <section className="xcard"><h3>{t.xEvents}</h3>
            <div className="xseg" role="tablist"><button className={!all ? 'on' : ''} onClick={() => setAll(false)}>{t.xTop}</button><button className={all ? 'on' : ''} onClick={() => setAll(true)}>{t.xAll}</button></div>
            <ul className="xspine">
              {e.state === 'post' && <li className="xpill"><span>{t.xFT} {sc(e.hs, e.as)}</span></li>}
              {late.map(row)}
              {d.htHome != null && d.htAway != null && <li className="xpill"><span>{t.xHT} {sc(d.htHome, d.htAway)}</span></li>}
              {early.map(row)}
              <li className="xstart" aria-hidden="true"><i /></li>
            </ul>
          </section>)}
        {tabNow === 'd' && hasStats && <section className="xcard"><h3>{t.mStats}</h3>{statsList()}</section>}
        {tabNow === 'd' && hasTable && <section className="xcard"><h3>{t.mTable}</h3>{tableEl()}</section>}
        {tabNow === 'd' && <section className="xcard"><h3>{t.xInfo}</h3>
          <ul className="xinfo"><li><span>{t.xComp}</span><b>{e.league}</b></li>{e.at ? <li><span>{t.xKick}</span><b>{kick(e.at)}</b></li> : null}</ul></section>}
        {tabNow === 'l' && d && d.lineups && (
          <section className="xcard"><h3>{t.mLineups}</h3>
            <div className="mform"><span>{e.home}</span><span>{e.away}</span></div>
            <div className="mxi"><PlayerList list={d.lineups.homeXI} /><PlayerList list={d.lineups.awayXI} /></div>
            {(d.lineups.homeSubs.length > 0 || d.lineups.awaySubs.length > 0) && <><h4 className="msub">{t.mSubs}</h4>
              <div className="mxi"><PlayerList list={d.lineups.homeSubs} /><PlayerList list={d.lineups.awaySubs} /></div></>}</section>)}
        {tabNow === 's' && hasStats && <section className="xcard"><h3>{t.mStats}</h3>{statsList()}</section>}
        {tabNow === 't' && hasTable && <section className="xcard"><h3>{t.mTable}</h3>{tableEl()}</section>}
      </section>
    </main>
  );
}

const statAr: Record<string, string> = { 'Ball Possession': 'الاستحواذ', 'Shots on Target': 'تسديدات على المرمى', 'Shots off Target': 'تسديدات خارج المرمى', 'Attacks': 'هجمات', 'Dangerous Attacks': 'هجمات خطيرة', 'Corner Kicks': 'ركنيات', 'Yellow Cards': 'إنذارات', 'Red Cards': 'طرد', 'Fouls': 'أخطاء', 'Offsides': 'تسلل' };
const statLabel = (l: string, lang: 'ar' | 'en') => lang === 'ar' ? (statAr[l] ?? l) : l;
function PlayerList({ list }: { list: Player[] }) {
  return <ol className="plist">{list.map((p, i) => <li key={i}><b>{p.number ?? ''}</b><span>{p.name}</span></li>)}</ol>;
}

// Shown only when a scores proxy is configured. Scores are delayed on the free football-data.org plan.
export function Scores({ lang }: { lang: 'ar' | 'en' }) {
  const [m, setM] = useState<Match[] | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { fetchMatches().then(x => setM(x.filter(y => y.status !== 'upcoming').slice(0, 5))).catch(() => setErr(true)); }, []);
  if (err) return <p className="scores" role="status">{lang === 'ar' ? 'النتائج مش متاحة دلوقتي.' : 'Scores are unavailable right now.'}</p>;
  if (!m || !m.length) return null;
  return <section className="scores" aria-label={lang === 'ar' ? 'النتائج' : 'Scores'}><ul>{m.map(x => <li key={x.id}>{x.home} <b>{x.hs ?? '-'} : {x.as ?? '-'}</b> {x.away}</li>)}</ul>
    <small>{lang === 'ar' ? 'نتائج متأخرة قليلًا · football-data.org' : 'Scores may be delayed · football-data.org'}</small></section>;
}
