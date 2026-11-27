import { covers, type Article, type Category, type Comment } from './data';
const env = import.meta.env as Record<string, string | undefined>;
export interface Member { uid: string; name: string; email: string | null; anonymous: boolean }
export interface Snapshot { articles: Article[]; cats: Category[]; reactions: Record<string, Record<string, number>>; myReactions: Record<string, string> }
export interface Shared {
  onUser(cb: (u: Member | null) => void): () => void;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  subscribe(cb: (s: Snapshot) => void, onError: () => void): () => void;
  putArticle(uid: string, a: Article): Promise<void>;
  removeArticle(id: string): Promise<void>;
  putCategory(uid: string, c: Category): Promise<void>;
  removeCategory(id: string): Promise<void>;
  addComment(articleId: string, c: Comment): Promise<void>;
  setReaction(articleId: string, kind: string | null): Promise<void>;
  testSignIn?(name: string): Promise<void>;
}

export const sharedEnabled = !!env.VITE_FIREBASE_PROJECT_ID && !!env.VITE_FIREBASE_API_KEY;
// The only account allowed to publish in shared mode, recognized by verified Google
// email (same rule as firestore.rules). When unset, shared mode is read/comment/react-only.
export const ownerEmail = env.VITE_OWNER_EMAIL || null;

export const articleDoc = (uid: string, a: Article) => ({
  title: a.title, subtitle: a.subtitle ?? '', category: a.category ?? '', body: a.body, author: a.author ?? '', authorUid: uid, at: a.at,
  image: a.image in covers ? a.image : 'court', // uploaded data: images are not stored in the shared database
});

