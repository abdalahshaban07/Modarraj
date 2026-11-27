// Ajel Wire (licensed full text) cache logic. Pure functions, no I/O except the fetch function passed in. NOT DEPLOYED.
// Rules: only content_text is kept (content_html is never stored or rendered). Text is kept exactly as delivered.
// Missing from the latest list is NOT withdrawal. Only a per-story refetch is used: HTTP 404 ("Not found or unpublished" in the OpenAPI) means STOP SERVING, not proof of withdrawal.
// Full text is never served past MAX_AGE since last successful verification, even when upstream fails.
export const AJEL = { BASE: 'https://ajel.sa/api/wire/v1', MAX_AGE: 6 * 3600e3, RECHECK_AFTER: 30 * 60e3, BUDGET: 8, LIST: 20, KEEP: 50 };
const okHost = (u, h) => { try { const x = new URL(u); return x.protocol === 'https:' && (x.hostname === h || x.hostname.endsWith('.' + h)); } catch { return false; } };
const str = x => typeof x === 'string' && x.length > 0;
// Validate one /v1/articles/{id} body. Returns an item or null (null means do not serve).
export function toItem(a, now) {
  if (!a || !str(a.id) || !str(a.title) || !str(a.content_text) || !str(a.canonical_url) || !okHost(a.canonical_url, 'ajel.sa')) return null;
  if (a.status !== 'published' && a.status !== 'updated') return null;
  if (a.usage?.republication_allowed !== true || a.section?.slug !== 'sports' || !str(a.attribution?.text)) return null;
  const at = Date.parse(a.published_at); if (!(at > 0)) return null;
  const img = (Array.isArray(a.media) ? a.media : []).find(m => m && m.type === 'image' && m.reuse_allowed === true && str(m.url) && okHost(m.url, 'cdn.ajel.sa'));
  return { id: 'aj' + a.id.slice(0, 8), aid: a.id, source: 'ajel', title: a.title, link: a.canonical_url, at, body: a.content_text, ...(img ? { image: img.url } : {}), attribution: a.attribution.text, upd: str(a.updated_at) ? a.updated_at : '', verifiedAt: now };
}
export const ajelExpired = (i, now) => (i.source === 'ajel' || i.kind === 'summary') && !(now - i.verifiedAt <= AJEL.MAX_AGE);
export function pruneFeed(feed, now = Date.now()) { return { ...feed, items: feed.items.filter(i => !ajelExpired(i, now)) }; }
// One run. Provider requests per run <= 1 (list) + BUDGET (article fetches: new/changed first, then oldest due rechecks).
export async function updateAjel(fetchFn, key, prevItems, now = Date.now(), cfg = AJEL) {
  const items = new Map((prevItems || []).filter(i => i.source === 'ajel' && i.aid && !ajelExpired(i, now)).map(i => [i.aid, i]));
  const st = { requests: 0, listOk: false, halted: '', deleted: 0, expired: (prevItems || []).filter(i => i.source === 'ajel').length - items.size };
  const get = async p => {
    st.requests++;
    try { const r = await fetchFn(cfg.BASE + p, { headers: { 'x-api-key': key }, signal: AbortSignal.timeout(8000) }); let json = null; if (r.ok) { try { json = await r.json(); } catch { /* bad body */ } } return { status: r.status, json }; }
    catch { return { status: 0, json: null }; }
  };
  const handle = (aid, r, fetched) => {
    if (r.status === 401 || r.status === 429) { st.halted = 'HTTP ' + r.status; return; }
    if (r.status === 404) { if (items.delete(aid)) st.deleted++; return; }
    if (r.status !== 200) return; // network or 5xx: leave as is, it will expire by age
    const it = toItem(r.json?.data, now);
    if (it && it.aid === aid) { items.set(aid, it); fetched.add(aid); } else if (items.delete(aid)) st.deleted++; // 200 but unusable or no longer qualifying: stop serving
  };
  const fetched = new Set(); let budget = cfg.BUDGET;
  // New stories can never starve withdrawal rechecks: half the budget (rounded down) is reserved for due rechecks.
  const dueNow = [...items.values()].filter(i => now - i.verifiedAt >= cfg.RECHECK_AFTER).length;
  let newBudget = cfg.BUDGET - Math.min(dueNow, Math.floor(cfg.BUDGET / 2));
  const list = await get(`/latest?language=ar&section=sports&limit=${cfg.LIST}`);
  if (list.status === 401 || list.status === 429) st.halted = 'HTTP ' + list.status;
  else if (list.status === 200 && Array.isArray(list.json?.data)) {
    st.listOk = true;
    for (const s of list.json.data) {
      if (st.halted || newBudget <= 0) break;
      if (!str(s?.id)) continue; const c = items.get(s.id);
      if (!c || c.upd !== s.updated_at) { budget--; newBudget--; handle(s.id, await get('/articles/' + encodeURIComponent(s.id)), fetched); }
    }
  }
  const due = [...items.values()].filter(i => !fetched.has(i.aid) && now - i.verifiedAt >= cfg.RECHECK_AFTER).sort((a, b) => a.verifiedAt - b.verifiedAt);
  for (const i of due) { if (st.halted || budget <= 0) break; budget--; handle(i.aid, await get('/articles/' + encodeURIComponent(i.aid)), fetched); }
  const out = [...items.values()].sort((a, b) => b.at - a.at).slice(0, cfg.KEEP);
  return { items: out, stats: st };
}
