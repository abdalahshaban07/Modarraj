// npm run test:rules (local Firestore emulator, needs Java)
// Scope under test (user decision 2026-11-25): only the owner publishes;
// visitors comment and react only. OWNER_UID here is the deploy placeholder.
import { describe, it, beforeAll, afterAll } from 'vitest';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, deleteDoc, updateDoc } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
const OWNER = 'owner-uid';
const OWNER_EMAIL = 'abdalahshaban129@gmail.com';
const art = () => ({ title: 'T', subtitle: '', category: 'football', body: 'text', author: 'A', authorUid: OWNER, at: 1, image: 'court' });
const com = (uid: string) => ({ subject: '', body: 'hi', author: 'Visitor', uid, at: 2 });
const rx = () => ({ kind: 'fire', at: 3 });
let env: RulesTestEnvironment;
const google = (uid: string) => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'google.com' } }).firestore();
const anon = (uid: string) => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const ownerDb = () => env.authenticatedContext(OWNER, { email: OWNER_EMAIL, email_verified: true, firebase: { sign_in_provider: 'google.com' } }).firestore();
const unverifiedOwner = () => env.authenticatedContext(OWNER, { email: OWNER_EMAIL, email_verified: false, firebase: { sign_in_provider: 'google.com' } }).firestore();
beforeAll(async () => { env = await initializeTestEnvironment({ projectId: 'modarraj-rules', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8280 } }); });
afterAll(async () => { await env?.cleanup(); });
describe('owner-only publishing', () => {
  it('anyone reads, only the owner creates articles', async () => {
    await assertSucceeds(setDoc(doc(ownerDb(), 'articles/a1'), art()));
    await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), 'articles/a1')));
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'articles/a2'), art()));
    await assertFails(setDoc(doc(anon('g1'), 'articles/a2'), art()));
    // another signed-in Google user is NOT allowed to publish
    await assertFails(setDoc(doc(google('u2'), 'articles/a3'), { ...art(), authorUid: 'u2' }));
    await assertFails(setDoc(doc(google('u2'), 'articles/a3'), art()));
  });
  it('only the owner edits or deletes, and cannot reassign ownership', async () => {
    await assertSucceeds(updateDoc(doc(ownerDb(), 'articles/a1'), { title: 'New' }));
    await assertFails(updateDoc(doc(google('u2'), 'articles/a1'), { title: 'Hijack' }));
    await assertFails(updateDoc(doc(ownerDb(), 'articles/a1'), { authorUid: 'u2' }));
    await assertFails(deleteDoc(doc(google('u2'), 'articles/a1')));
    await assertFails(deleteDoc(doc(anon('g1'), 'articles/a1')));
  });
  it('rejects invalid articles even from the owner', async () => {
    const d = ownerDb();
    await assertFails(setDoc(doc(d, 'articles/b1'), { ...art(), title: '' }));
    await assertFails(setDoc(doc(d, 'articles/b1'), { ...art(), image: 'data:image/png;base64,AAAA' }));
    await assertFails(setDoc(doc(d, 'articles/b1'), { ...art(), extra: 1 }));
    await assertFails(setDoc(doc(d, 'articles/b1'), { ...art(), body: 'x'.repeat(20001) }));
  });
  it('the owner email must be verified; lookalikes are not the owner', async () => {
    await assertFails(setDoc(doc(unverifiedOwner(), 'articles/b2'), art()));
    const lookalike = env.authenticatedContext('u9', { email: 'abdalahshaban129+modarraj@gmail.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } }).firestore();
    await assertFails(setDoc(doc(lookalike, 'articles/b3'), art()));
  });
  it('categories: only the owner creates/deletes, everyone reads', async () => {
    await assertSucceeds(setDoc(doc(ownerDb(), 'categories/tennis'), { ar: 'تنس', en: 'Tennis', createdBy: OWNER }));
    await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), 'categories/tennis')));
    await assertFails(setDoc(doc(google('u2'), 'categories/x'), { ar: 'a', en: 'b', createdBy: 'u2' }));
    await assertFails(setDoc(doc(google('u2'), 'categories/x'), { ar: 'a', en: 'b', createdBy: OWNER }));
    await assertFails(deleteDoc(doc(google('u2'), 'categories/tennis')));
    await assertSucceeds(deleteDoc(doc(ownerDb(), 'categories/tennis')));
  });
});
describe('visitor comments', () => {
  it('visitors (even anonymous) comment as themselves, never with an email', async () => {
    await assertSucceeds(setDoc(doc(anon('g1'), 'articles/a1/comments/c1'), com('g1')));
    await assertFails(setDoc(doc(anon('g1'), 'articles/a1/comments/c2'), { ...com('g1'), email: 'x@y.z' }));
    await assertFails(setDoc(doc(anon('g1'), 'articles/a1/comments/c3'), com('someone-else')));
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'articles/a1/comments/c4'), com('x')));
    await assertFails(setDoc(doc(anon('g1'), 'articles/a1/comments/c5'), { ...com('g1'), body: '' }));
  });
  it('only the owner moderates comments; visitors cannot delete, not even their own', async () => {
    await assertFails(deleteDoc(doc(google('u2'), 'articles/a1/comments/c1')));
    await assertFails(deleteDoc(doc(anon('g1'), 'articles/a1/comments/c1')));
    await assertSucceeds(deleteDoc(doc(ownerDb(), 'articles/a1/comments/c1')));
    await setDoc(doc(anon('g1'), 'articles/a1/comments/c1'), com('g1'));
  });
});
describe('visitor reactions', () => {
  it('a visitor sets, changes and removes only their own reaction', async () => {
    await assertSucceeds(setDoc(doc(anon('g1'), 'articles/a1/reactions/g1'), rx()));
    await assertSucceeds(setDoc(doc(anon('g1'), 'articles/a1/reactions/g1'), { kind: 'love', at: 4 }));
    await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), 'articles/a1/reactions/g1')));
    await assertSucceeds(deleteDoc(doc(anon('g1'), 'articles/a1/reactions/g1')));
  });
  it('nobody reacts as someone else, unauthenticated cannot react', async () => {
    await assertFails(setDoc(doc(anon('g2'), 'articles/a1/reactions/g1'), rx()));
    await assertFails(setDoc(doc(google('u2'), 'articles/a1/reactions/g1'), rx()));
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'articles/a1/reactions/g9'), rx()));
  });
  it('reaction kinds and shape are validated', async () => {
    await assertFails(setDoc(doc(anon('g1'), 'articles/a1/reactions/g1'), { kind: 'spam', at: 1 }));
    await assertFails(setDoc(doc(anon('g1'), 'articles/a1/reactions/g1'), { kind: 'like', at: 1, extra: 1 }));
    await assertFails(setDoc(doc(anon('g1'), 'articles/a1/reactions/g1'), { kind: 'like' }));
  });
});
describe('everything else', () => {
  it('denies unknown paths', async () => { await assertFails(setDoc(doc(ownerDb(), 'other/x'), { a: 1 })); });
});
