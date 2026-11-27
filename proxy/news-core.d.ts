export interface NewsItem { id: string; source: string; title: string; link: string; at: number; body?: string; image?: string; attribution?: string; aid?: string; upd?: string; verifiedAt?: number }
export interface NewsSourceStatus { id: string; name: string; ok: boolean; count?: number; error?: string; lastOkAt: number }
export interface NewsFeed { version: 1; generatedAt: number; sources: NewsSourceStatus[]; items: NewsItem[] }
export const SOURCES: { id: string; name: string; host: string; url: string }[];
export function parseDate(s: string): number;
export function hostOk(link: string, host: string): boolean;
export function normTitle(s: string): string;
export function parseRss(xml: string, src: { id: string; host: string }): NewsItem[];
export function merge(results: { src: { id: string; name: string }; items?: NewsItem[]; error?: string }[], prev: NewsFeed | null | undefined, now?: number, cap?: number): NewsFeed;
export function fetchAll(f: typeof fetch, prev?: NewsFeed | null): Promise<NewsFeed>;
