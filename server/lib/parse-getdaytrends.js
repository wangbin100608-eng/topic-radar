/**
 * getdaytrends.com parser — regex based (no cheerio).
 *
 * Each region page ("Now" view) is a ranked table of 50 trends. A row looks
 * like:
 *
 *   <tr><td>1</td><td>
 *     <a href="https://getdaytrends.com/united-states/trend/Good%20Saturday/">Good Saturday</a>
 *     <br>29.7K tweets
 *   </td>...</tr>
 *
 * The 24h tweet volume is a formatted string ("16.6K", "245.3K", "1.2M");
 * rows without a measured volume have no "tweets" text at all — volume stays
 * null, never invented. This source is a volume SUPPLEMENT for trends24.in:
 * trends24's per-snapshot data-count is often blank.
 */
import { stripTags, decodeEntities, readAttribute } from './html.js';
import { normalizeKey } from './normalize.js';
import { parseTweetCount } from './parse-trends24.js';

/**
 * Parse a getdaytrends volume text like "16.6K tweets" into a number.
 * Accepts decimal + K/M/B suffix and comma-grouped plain numbers.
 */
export function parseDayVolume(text) {
  const m = /(\d[\d,]*(?:\.\d+)?)\s*([kmb])?\s*tweets/i.exec(String(text ?? ''));
  if (!m) return null;
  return parseTweetCount(m[1] + (m[2] || ''));
}

/** Extract the display name from a trend anchor's inner HTML (text before <br>). */
function anchorName(innerHtml) {
  const beforeBreak = String(innerHtml ?? '').split(/<br\b/i)[0];
  return stripTags(beforeBreak);
}

/**
 * @param {string} html
 * @returns {{ trends: Array<{rank:number, name:string, key:string, volume:number|null}> }}
 *   Trends in page order (rank = document order, 1-based). Duplicate names
 *   (e.g. a row anchor plus a "View details" link to the same trend) are
 *   deduped — first occurrence wins, keeping the volume found near it.
 */
export function parseGetDayTrends(html) {
  const trends = [];
  const seen = new Set();
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let lastTrendHref = null;
  let m;
  while ((m = anchorRe.exec(html))) {
    const attrs = m[1];
    const href = readAttribute(attrs, 'href') || '';
    // A trend link always has a slug after /trend/ (e.g. /trend/Newcastle/);
    // bare /trend/ links are navigation, not trends.
    if (!/\/trend\/([^/\s]+)/i.test(href)) {
      lastTrendHref = null;
      continue;
    }
    const name = anchorName(m[2]);
    if (!name) continue;
    // Some rows render "View details" as a second anchor to the same trend
    // URL. Skip it so UI labels never become trends.
    if (/^view details$/i.test(name) || href === lastTrendHref) continue;
    lastTrendHref = href;
    const key = normalizeKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    // The volume text follows the anchor within the same row, before the
    // next <a> (or the next trend row). Search a bounded slice so a missing
    // count can't swallow a neighbouring row's number.
    const from = m.index + m[0].length;
    const nextAnchor = html.indexOf('<a', from);
    const slice = html.slice(from, nextAnchor === -1 ? from + 500 : Math.min(nextAnchor, from + 500));
    const volume = parseDayVolume(slice);

    trends.push({ rank: trends.length + 1, name, key, volume });
  }
  return { trends };
}
