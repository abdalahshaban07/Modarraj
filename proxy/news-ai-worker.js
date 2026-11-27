// News worker: Ajel full text (licensed) + own short summaries of Btolat/Youm7 stories (Workers AI, free plan only).
import { updateAjel, pruneFeed } from './ajel-core.js';
import { fetchAll, SOURCES } from './news-core.js';
import { summarizeItems } from './summary-core.js';
export const MODEL = '@cf/google/gemma-4-26b-a4b-it';
export const DAILY_CALLS = 200; // conservative call budget per Cairo day, far below the free neuron allowance
const H = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
const SYS = 'أنت محرر أخبار رياضية دقيق. ستحصل على معلومات من خبر. اكتب بصياغتك عنوانًا جديدًا قصيرًا وملخصًا من جملتين إلى ثلاث جمل. استخدم فقط الوقائع المذكورة صراحة في المعلومات: الفرق والأشخاص والتواريخ والأرقام والبطولة والمرحلة. لا تضف أي قناة ناقلة أو ملعب أو رأي أو وصف أو سبب أو تفسير غير مذكور حرفيًا في المعلومات. اكتب عن واقعة واحدة فقط. إذا كان الخبر حصرًا أو ملخصًا لعدة وقائع أو أشخاص منفصلين، أو ذكر تغيّرًا لاحقًا في وضع شخص أو نادٍ لا يظهر في ملخصك، فاكتب {"skip":true} فقط. إذا كانت المعلومات ناقصة أو متناقضة في البطولة أو الفريق أو التاريخ فاكتب {"skip":true} فقط. أجب بكائن JSON فقط: {"title":"...","summary":"..."}';
const VER = 'سترى معلومات مصدر وملخصًا مكتوبًا منها. اذكر كل معلومة في الملخص أو العنوان لا يدعمها نص المصدر صراحة (بطولة، تاريخ، رقم، قناة، ملعب، وصف، رأي، سبب). أجب بكائن JSON فقط: {"unsupported":["..."]} واجعل القائمة فارغة إذا كان كل شيء مدعومًا.';
export function parseOut(r) {
  const t = typeof r === 'string' ? r : r?.response ?? r?.choices?.[0]?.message?.content ?? r?.result?.response ?? '';
  const m = /\{[\s\S]*\}/.exec(String(t)); if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}
const cairoDay = now => new Date(now + 2 * 3600000).toISOString().slice(0, 10);
export async function build(env, prev, now = Date.now()) {
  const r = await updateAjel(fetch, env.AJEL_KEY, prev?.items, now);
  const pa = prev?.sources?.find(s => s.id === 'ajel');
  const sources = [{ id: 'ajel', name: 'صحيفة عاجل', ok: !!r.stats.listOk && !r.stats.halted, count: r.items.length, lastOkAt: r.stats.listOk ? now : (pa?.lastOkAt ?? 0) }];
  const rss = await fetchAll(fetch, null, SOURCES);
  const key = 'ai:' + cairoDay(now); let used = +(await env.NEWS.get(key)) || 0; let stop = used >= DAILY_CALLS ? 'daily budget' : '';
  const run = async (system, user) => { const raw = await env.AI.run(MODEL, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_completion_tokens: 600, temperature: 0, chat_template_kwargs: { enable_thinking: false } }); return parseOut(raw); };
  const summarize = async ({ facts }) => {
    if (stop) throw new Error(stop);
    used += 2; await env.NEWS.put(key, String(used), { expirationTtl: 172800 });
    try {
      const out = await run(SYS, 'المعلومات: ' + facts); if (!out || out.skip) return null;
      const v = await run(VER, 'المصدر: ' + facts + '\nالعنوان: ' + out.title + '\nالملخص: ' + out.summary);
      if (!v || !Array.isArray(v.unsupported) || v.unsupported.length) return null;
      return out;
    } catch (e) { stop = String(e?.message || e).slice(0, 80); throw e; }
  };
  const s = await summarizeItems(fetch, summarize, rss.items, prev?.items, now);
  for (const src of SOURCES) { const st = rss.sources.find(x => x.id === src.id); sources.push({ id: src.id, name: src.name, ok: !!st?.ok && !stop, count: s.items.filter(i => i.source === src.id).length, lastOkAt: st?.ok ? now : (prev?.sources?.find(x => x.id === src.id)?.lastOkAt ?? 0), ...(st?.ok ? {} : { error: st?.error || 'fetch failed' }), ...(stop ? { error: 'AI summary stopped: ' + stop } : {}), ...(Object.keys(s.why).length ? { note: 'summaries skipped: ' + JSON.stringify(s.why) } : {}) }); }
  return { feed: pruneFeed({ version: 1, generatedAt: now, sources, items: [...r.items, ...s.items].sort((a, b) => b.at - a.at) }, now), stats: { ...r.stats, aiCalls: used, aiStop: stop, skipped: s.skipped } };
}
export default {
  async scheduled(_e, env) { const prev = await env.NEWS.get('feed', 'json'); const { feed } = await build(env, prev); await env.NEWS.put('feed', JSON.stringify(feed)); },
  async fetch(_r, env) {
    const v = await env.NEWS.get('feed', 'json');
    return v ? new Response(JSON.stringify(pruneFeed(v)), { headers: H }) : new Response(JSON.stringify({ error: 'no data yet' }), { status: 503, headers: H });
  },
};
