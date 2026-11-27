// One manual fetch of both feeds into src/newsfeed.json (the bundled fallback snapshot).
import fs from 'fs'; import { fetchAll } from '../proxy/news-core.js';
const f = new URL('../src/newsfeed.json', import.meta.url);
let prev = null; try { const p = JSON.parse(fs.readFileSync(f, 'utf8')); if (p.version === 1) prev = p; } catch {}
const feed = await fetchAll(fetch, prev); fs.writeFileSync(f, JSON.stringify(feed, null, 1));
console.log(feed.sources, 'items', feed.items.length);
