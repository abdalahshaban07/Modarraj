import type { Article, Category, Comment } from './data';

export const readMinutes = (a: Article) => Math.max(1, Math.round(a.body.split(/\s+/).filter(Boolean).length / 200));

export function filterArticles(items: Article[], q: string, cat: string): Article[] {
  const n = q.trim().toLowerCase();
  return items.filter(a => (!cat || a.category === cat) && (!n || [a.title, a.subtitle, a.body, a.author].some(s => s.toLowerCase().includes(n))))
    .sort((x, y) => y.at - x.at);
}

export function validateArticle(a: { title: string; body: string }) { return !!a.title.trim() && !!a.body.trim(); }
export function validateComment(c: { author: string; body: string }) { return !!c.author.trim() && !!c.body.trim(); }

export function addComment(a: Article, c: Comment): Article { return { ...a, comments: [...a.comments, c] }; }

export function deleteCategory(cats: Category[], articles: Article[], id: string): { cats: Category[]; error?: 'inUse' } {
  if (articles.some(a => a.category === id)) return { cats, error: 'inUse' };
  return { cats: cats.filter(c => c.id !== id) };
}

export function slug(s: string) { return s.trim().toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '-').replace(/^-|-$/g, '') || 'cat'; }

export function parseRoute(hash: string): { page: 'home' | 'article' | 'match' | 'news'; id?: string } {
  const h = hash.replace(/^#\/?/, '');
  if (h.startsWith('article/')) return { page: 'article', id: decodeURIComponent(h.slice(8)) };
  if (h.startsWith('match/')) return { page: 'match', id: decodeURIComponent(h.slice(6)) };
  if (h.startsWith('news/')) return { page: 'news', id: decodeURIComponent(h.slice(5)) };
  return { page: 'home' };
}

export function validateBackup(x: any): { articles: Article[]; categories: Category[] } | null {
  if (!x || !Array.isArray(x.articles) || !Array.isArray(x.categories)) return null;
  if (!x.articles.every((a: any) => typeof a.id === 'string' && typeof a.title === 'string' && typeof a.body === 'string')) return null;
  return { articles: x.articles.map((a: any) => ({ subtitle: '', author: '', image: 'court', category: '', at: Date.now(), comments: [], ...a })), categories: x.categories };
}

export const reactionKinds = [
  { id: 'like', icon: 'thumb' },
  { id: 'love', icon: 'heart' },
  { id: 'fire', icon: 'flame' },
] as const;
export type ReactionKind = (typeof reactionKinds)[number]['id'];
export interface ReactionDoc { articleId: string; uid: string; kind: string }
// Aggregate reaction docs (one per visitor per article) into per-article counts plus the current visitor's own picks.
export function tallyReactions(docs: ReactionDoc[], me?: string | null): { counts: Record<string, Record<string, number>>; mine: Record<string, string> } {
  const counts: Record<string, Record<string, number>> = {};
  const mine: Record<string, string> = {};
  for (const d of docs) {
    if (!reactionKinds.some(k => k.id === d.kind)) continue;
    const c = (counts[d.articleId] ??= {});
    c[d.kind] = (c[d.kind] ?? 0) + 1;
    if (me && d.uid === me) mine[d.articleId] = d.kind;
  }
  return { counts, mine };
}
