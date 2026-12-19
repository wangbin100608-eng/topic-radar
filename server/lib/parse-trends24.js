/**
 * trends24.in parser — regex based (no cheerio).
 *
 * Each page embeds 24 `<div class=list-container>` blocks; each block has one
 * `<h3 class=title data-timestamp=...>` and an `<ol class=trend-card__list>`
 * with up to 50 `<li>` items. A trend item looks like:
 *
 *   <li><span class=trend-name>
 *     <a href="https://twitter.com/search?q=%23LOST10" class=trend-link>#LOST10</a>
 *     <span class=tweet-count data-count=33999>34K</span>
 *   </span></li>
 *
 * Blank `data-count=""` means the count is unknown → null.
 */
import { stripTags, decodeEntities, readAttribute } from './html.js';
import { normalizeKey, sumCounts } from './normalize.js';

/** Parse a raw tweet-count attribute into a number or null. Never invents a value. */
export function parseTweetCount(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().replace(/,/g, '');
  if (!s) return null;
  const m = /^([0-9]+(?:\.[0-9]+)?)\s*([kmb])?$/i.exec(s);
  if (!m) return null;
  const mult = m[2] ? { k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()] : 1;
  const n = Number(m[1]) * mult;
  return Number.isFinite(n) ? Math.round(n) : null;
}

function parseTrendItems(listHtml) {
  const items = [...listHtml.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)];
  const trends = [];
  const seen = new Map();

  items.forEach((item, index) => {
    const li = item[1];
    const aMatch = /<a\b([^>]*)>([\s\S]*?)<\/a>/i.exec(li);
    if (!aMatch) return;
    const attrs = aMatch[1];
    const href = readAttribute(attrs, 'href');
    const name = stripTags(aMatch[2]);
    if (!name) return;

    const countSpan = /<span\b([^>]*\btweet-count\b[^>]*)>/i.exec(li);
    let count = null;
    if (countSpan) {
      const raw = readAttribute(countSpan[1], 'data-count');
      count = parseTweetCount(raw);
    }

    const rank = index + 1;
    const key = normalizeKey(name);
    const existing = seen.get(key);
    if (existing) {
      // Same normalized name twice in one snapshot: merge counts, keep the
      // better rank and its display text.
      existing.count = sumCounts(existing.count, count);
      if (rank < existing.rank) {
        existing.rank = rank;
        existing.name = name;
        existing.href = href || existing.href;
      }
      return;
    }

    const trend = {
      rank,
      name,
      count,
      href: href || `https://twitter.com/search?q=${encodeURIComponent(name)}`,
    };
    seen.set(key, trend);
    trends.push(trend);
  });

  return trends;
}

function parseSnapshotBlock(block) {
  const tsMatch = /data-timestamp\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(block);
  if (!tsMatch) return null;
  const timestamp = Number(tsMatch[1] ?? tsMatch[2] ?? tsMatch[3]);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null;

  const olMatch = /<ol\b([^>]*)>([\s\S]*?)<\/ol>/i.exec(block);
  let listHtml = block;
  if (olMatch) {
    const cls = readAttribute(olMatch[1], 'class') || '';
    if (cls.includes('trend-card__list')) listHtml = olMatch[2];
  }

  const trends = parseTrendItems(listHtml);
  if (!trends.length) return null;
  return { timestamp, trends };
}

/**
 * @param {string} html
 * @returns {{ snapshots: Array<{ timestamp:number, trends:Array<{rank:number,name:string,count:number|null,href:string}> }> }}
 *   Snapshots sorted ascending by timestamp.
 */
export function parseTrends24(html) {
  const snapshots = [];
  const seenTimestamps = new Set();
  const openRe = /<div\b[^>]*\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi;
  let m;
  while ((m = openRe.exec(html))) {
    const cls = m[1] ?? m[2] ?? m[3] ?? '';
    if (!/(?:^|\s)list-container(?:\s|$)/.test(cls)) continue;
    const start = m.index + m[0].length;
    const end = html.indexOf('</div>', start);
    if (end === -1) continue;
    const snap = parseSnapshotBlock(html.slice(start, end));
    if (!snap) continue;
    if (seenTimestamps.has(snap.timestamp)) continue;
    seenTimestamps.add(snap.timestamp);
    snapshots.push(snap);
  }
  snapshots.sort((a, b) => a.timestamp - b.timestamp);
  return { snapshots };
}

/** Latest snapshot (max timestamp) or null. */
export function latestSnapshot(snapshots) {
  if (!snapshots || !snapshots.length) return null;
  return snapshots[snapshots.length - 1];
}

export { decodeEntities };
