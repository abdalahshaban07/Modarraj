import { useEffect, useState } from 'react';
import type { NewsFeed } from '../proxy/news-core';
import { pruneFeed } from '../proxy/ajel-core';
export type { NewsFeed };
export const STALE_MS = 2 * 3600000;
const env = import.meta.env as Record<string, string | undefined>;
const url = env.VITE_NEWS_URL;
// The page re-reads the feed endpoint this often while it is open and visible (default 5 min, matching the worker cron). Only our own endpoint, never the publishers.
export const REFRESH_MS = +(env.VITE_NEWS_REFRESH_MS || 0) || 5 * 60000;
export interface NewsState { feed: NewsFeed | null; fromUrl: boolean; checkedAt: number }
export const validFeed = (x: unknown): x is NewsFeed => { const f = x as NewsFeed; return !!f && f.version === 1 && Array.isArray(f.items) && Array.isArray(f.sources) && typeof f.generatedAt === 'number'; };
export const feedIsStale = (f: NewsFeed, now = Date.now()) => now - f.generatedAt > STALE_MS || f.sources.some(s => !s.ok);
export const shouldRefresh = (now: number, checkedAt: number, visible: boolean, every = REFRESH_MS, hasUrl = !!url) => visible && hasUrl && now - checkedAt >= every;
let state: NewsState | undefined; let inflight: Promise<void> | null = null; const subs = new Set<(s: NewsState) => void>();
// Licensed full text is dropped as soon as its verified age passes the limit: on every publish, every tick, and before the first paint after resume. Nothing is persisted.
export const pruneState = (s: NewsState, now = Date.now()): NewsState => (s.feed ? { ...s, feed: pruneFeed(s.feed, now) } : s);
const publish = (s: NewsState) => { state = pruneState(s); subs.forEach(f => f(state!)); };
// No bundled snapshot: a build must never carry stored news. Without the live feed the page shows no stories.
async function snapshot(): Promise<NewsFeed | null> { return null; }
// First load: configured URL, else bundled snapshot. Later loads: a failed refresh keeps the feed already on screen (stale note shows its age).
export function refreshNews(): Promise<void> {
  return inflight ??= (async () => {
    const now = Date.now();
    if (url) {
      try { const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(6000) }); const j = await r.json(); if (r.ok && validFeed(j)) return publish({ feed: j, fromUrl: true, checkedAt: now }); } catch { /* fall through */ }
      if (state?.feed) return publish({ ...state, checkedAt: now });
    }
    publish({ feed: await snapshot(), fromUrl: false, checkedAt: now });
  })().finally(() => { inflight = null; });
}
export function useNews() {
  const [s, setS] = useState<NewsState | undefined>(state);
  useEffect(() => {
    subs.add(setS); if (state) { state = pruneState(state); setS(state); }
    const tick = () => { if (state?.feed) { const p = pruneState(state); if (p.feed!.items.length !== state.feed.items.length) publish(p); } if (!state || shouldRefresh(Date.now(), state.checkedAt, document.visibilityState === 'visible')) refreshNews(); };
    tick();
    const iv = setInterval(tick, Math.min(REFRESH_MS, 60000));
    document.addEventListener('visibilitychange', tick);
    return () => { subs.delete(setS); clearInterval(iv); document.removeEventListener('visibilitychange', tick); };
  }, []);
  return s;
}
