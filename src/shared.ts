import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInAnonymously, signInWithCredential, signOut as fbSignOut, onAuthStateChanged, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, collection, collectionGroup, doc, setDoc, deleteDoc, onSnapshot, connectFirestoreEmulator } from 'firebase/firestore';
import { type Article, type Category, type Comment } from './data';
import { tallyReactions, type ReactionDoc } from './logic';

import { sharedEnabled, articleDoc, type Member, type Snapshot, type Shared } from './sharedcfg';
export * from './sharedcfg';

const env = import.meta.env as Record<string, string | undefined>;

export function createShared(): Shared | null {
  if (!sharedEnabled) return null;
  const app = initializeApp(env.VITE_FIREBASE_CONFIG ? JSON.parse(env.VITE_FIREBASE_CONFIG) : {});
  const auth = getAuth(app); const db = getFirestore(app);
  const emulate = env.VITE_FIREBASE_EMULATE === '1';
  if (emulate) { connectAuthEmulator(auth, 'http://127.0.0.1:9299', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8280); }
  const provider = new GoogleAuthProvider(); provider.setCustomParameters({ prompt: 'select_account' });
  return {
    onUser: cb => onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, name: u.displayName || u.email || 'Member', email: u.email, anonymous: u.isAnonymous } : null)),
    signIn: async () => { await signInWithPopup(auth, provider); },
    signOut: () => fbSignOut(auth),
    subscribe: (cb, onError) => {
      let arts: Record<string, any> = {}; let cats: Category[] = []; let coms: Record<string, Comment[]> = {}; let rxDocs: ReactionDoc[] = [];
      const emit = () => {
        const { counts, mine } = tallyReactions(rxDocs, auth.currentUser?.uid);
        cb({
          cats, reactions: counts, myReactions: mine,
          articles: Object.entries(arts).map(([id, d]) => ({ id, title: d.title, subtitle: d.subtitle, category: d.category, body: d.body, author: d.author, at: d.at, image: d.image, comments: (coms[id] ?? []).sort((x, y) => x.at - y.at) })),
        });
      };
      const u1 = onSnapshot(collection(db, 'articles'), s => { arts = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); emit(); }, onError);
      const u2 = onSnapshot(collection(db, 'categories'), s => { cats = s.docs.map(d => ({ id: d.id, ar: d.data().ar, en: d.data().en })); emit(); }, onError);
      const u3 = onSnapshot(collectionGroup(db, 'comments'), s => {
        coms = {}; s.docs.forEach(d => { const aid = d.ref.parent.parent!.id; (coms[aid] ??= []).push({ id: d.id, subject: d.data().subject, body: d.data().body, author: d.data().author, email: '', at: d.data().at }); }); emit();
      }, onError);
      const u4 = onSnapshot(collectionGroup(db, 'reactions'), s => {
        rxDocs = s.docs.map(d => ({ articleId: d.ref.parent.parent!.id, uid: d.id, kind: d.data().kind })); emit();
      }, onError);
      const u5 = onAuthStateChanged(auth, () => emit()); // own reactions follow the signed-in session
      return () => { u1(); u2(); u3(); u4(); u5(); };
    },
    putArticle: (uid, a) => setDoc(doc(db, 'articles', a.id), articleDoc(uid, a)),
    removeArticle: id => deleteDoc(doc(db, 'articles', id)),
    putCategory: (uid, c) => setDoc(doc(db, 'categories', c.id), { ar: c.ar, en: c.en, createdBy: uid }),
    removeCategory: id => deleteDoc(doc(db, 'categories', id)),
    setReaction: async (aid, kind) => {
      if (!auth.currentUser) await signInAnonymously(auth);
      const ref = doc(db, 'articles', aid, 'reactions', auth.currentUser!.uid);
      if (kind) await setDoc(ref, { kind, at: Date.now() }); else await deleteDoc(ref);
    },
    addComment: async (aid, c) => {
      if (!auth.currentUser) await signInAnonymously(auth);
      await setDoc(doc(db, 'articles', aid, 'comments', c.id), { subject: c.subject, body: c.body, author: c.author, uid: auth.currentUser!.uid, at: c.at });
    },
    testSignIn: emulate ? async name => { await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: 'test-' + name, email: name + '@example.test', email_verified: true, display_name: name }))); } : undefined,
  };
}
