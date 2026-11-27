import type { NewsItem, NewsFeed } from './news-core';
export const AJEL: { BASE: string; MAX_AGE: number; RECHECK_AFTER: number; BUDGET: number; LIST: number; KEEP: number };
export function toItem(a: unknown, now: number): NewsItem | null;
export function ajelExpired(i: NewsItem, now: number): boolean;
export function pruneFeed(feed: NewsFeed, now?: number): NewsFeed;
export interface AjelStats { requests: number; listOk: boolean; halted: string; deleted: number; expired: number }
export function updateAjel(f: typeof fetch, key: string, prev: NewsItem[] | undefined, now?: number, cfg?: typeof AJEL): Promise<{ items: NewsItem[]; stats: AjelStats }>;
