import type { NewsFeed } from './news-core';
import type { AjelStats } from './ajel-core';
export function buildFeed(f: typeof fetch, prev: NewsFeed | null | undefined, key: string | undefined, now?: number): Promise<{ feed: NewsFeed; stats: AjelStats | null }>;
