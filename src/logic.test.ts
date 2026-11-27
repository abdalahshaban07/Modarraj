import { describe, it, expect } from 'vitest';
import { filterArticles, addComment, deleteCategory, parseRoute, slug, readMinutes, validateBackup, validateArticle } from './logic';
import { seedArticles, seedCategories } from './data';
describe('modarraj logic', () => {
  const a = seedArticles();
  it('filters by category and text', () => {
    expect(filterArticles(a, '', 'running').map(x => x.id)).toEqual(['a3']);
    expect(filterArticles(a, 'spacing', '').length).toBeGreaterThan(0);
  });
  it('sorts newest first', () => { const r = filterArticles(a, '', ''); expect(r[0].at).toBeGreaterThanOrEqual(r[1].at); });
  it('adds comments immutably', () => { const n = addComment(a[0], { id: 'x', subject: '', body: 'hi', author: 'me', email: '', at: 1 }); expect(n.comments).toHaveLength(1); expect(a[0].comments).toHaveLength(0); });
  it('blocks deleting category in use', () => { expect(deleteCategory(seedCategories, a, 'football').error).toBe('inUse'); expect(deleteCategory(seedCategories, [], 'football').cats).toHaveLength(3); });
  it('parses routes', () => { expect(parseRoute('#/article/a1')).toEqual({ page: 'article', id: 'a1' }); expect(parseRoute('#/match/m%201')).toEqual({ page: 'match', id: 'm 1' }); expect(parseRoute('#/manage')).toEqual({ page: 'home' }); expect(parseRoute('')).toEqual({ page: 'home' }); expect(parseRoute('#/zzz')).toEqual({ page: 'home' }); });
  it('slug supports arabic', () => { expect(slug('Track & Field')).toBe('track-field'); expect(slug('جري سريع')).toBe('جري-سريع'); });
  it('read minutes min 1', () => expect(readMinutes({ ...a[0], body: 'x' })).toBe(1));
  it('backup validation', () => { expect(validateBackup({})).toBeNull(); expect(validateBackup({ articles: [{ id: 'a', title: 't', body: 'b' }], categories: [] })?.articles).toHaveLength(1); });
  it('article validation', () => { expect(validateArticle({ title: ' ', body: 'x' })).toBe(false); expect(validateArticle({ title: 't', body: 'x' })).toBe(true); });
});

import { tallyReactions } from './logic';
describe('reactions tally', () => {
  const docs = [
    { articleId: 'a1', uid: 'u1', kind: 'like' },
    { articleId: 'a1', uid: 'u2', kind: 'like' },
    { articleId: 'a1', uid: 'u3', kind: 'fire' },
    { articleId: 'a2', uid: 'u1', kind: 'love' },
    { articleId: 'a1', uid: 'u9', kind: 'bogus' },
  ];
  it('counts per article and kind, ignoring unknown kinds', () => {
    const { counts } = tallyReactions(docs);
    expect(counts.a1).toEqual({ like: 2, fire: 1 });
    expect(counts.a2).toEqual({ love: 1 });
  });
  it('tracks the current visitor own picks only', () => {
    expect(tallyReactions(docs, 'u1').mine).toEqual({ a1: 'like', a2: 'love' });
    expect(tallyReactions(docs).mine).toEqual({});
  });
});
