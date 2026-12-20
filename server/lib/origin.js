/**
 * Wikipedia origin lookup for the "起源与详情" section.
 *
 * Real, sourced encyclopedic background per topic — no invention. The lookup
 * is optional and on-demand (`GET /api/origin?name=...`); failures return
 * ok:false and never affect the dashboard. Results are cached server-side
 * (success 24h, miss 6h) so repeated selections don't refetch.
 *
 * Strategy: find the article on the script-appropriate host (kana → ja, han
 * → zh/ja/en, latin → en) via the REST summary endpoint (handles redirects)
 * with a search-API fallback. Chinese-first content: any non-zh hit is then
 * upgraded through the article's zh langlink — when a Chinese version of the
 * article exists, the zh summary is returned as the content
 * (contentLang: "zh", originalUrl kept); otherwise the original-language
 * extract is returned with contentLang set, so the UI can frame it in
 * Chinese ("暂无中文版本,以下为原文"). We never machine-translate or invent
 * content. Only *.wikipedia.org hosts are ever contacted.
 */

const ORIGIN_UA =
  'TopicRadar/1.0 (+https://github.com/wangbin100608-eng/topic-radar)';
const ORIGIN_TIMEOUT_MS = 6000;
const ORIGIN_MAX_QUERY_CHARS = 100;

const OK_TTL_MS = 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

/** @type {Map<string, { at: number, value: object }>} */
const originCache = new Map();

export function resetOriginCache() {
  originCache.clear();
}

function cacheGet(key) {
  const hit = originCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > (hit.value.found ? OK_TTL_MS : MISS_TTL_MS)) {
    originCache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  if (originCache.size >= CACHE_MAX_ENTRIES) {
    // Drop the oldest entry (Map keeps insertion order).
    const oldest = originCache.keys().next().value;
    if (oldest != null) originCache.delete(oldest);
  }
  originCache.set(key, { at: Date.now(), value });
}

/** Trim, collapse whitespace, strip leading hashtags, cap length. */
export function sanitizeOriginQuery(rawName) {
  const s = String(rawName ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^#+\s*/, '')
    .trim();
  if (!s) return '';
  return s.length > ORIGIN_MAX_QUERY_CHARS ? s.slice(0, ORIGIN_MAX_QUERY_CHARS) : s;
}

/**
 * Wiki host order by name script: kana → ja, han-only → zh→ja→en (kanji-only
 * Japanese trends still reach the ja host; real Chinese terms hit zh first),
 * otherwise en.
 */
export function wikiHostsFor(name) {
  if (/[\u3040-\u30ff\u31f0-\u31ff]/.test(name)) return ['ja', 'en'];
  if (/[\u4e00-\u9fff]/.test(name)) return ['zh', 'ja', 'en'];
  return ['en'];
}

async function getJson(url, { timeoutMs = ORIGIN_TIMEOUT_MS, fetchImpl = globalThis.fetch } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': ORIGIN_UA,
        accept: 'application/json',
      },
    });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function summaryUrl(host, title) {
  return `https://${host}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
}

function searchUrl(host, query) {
  return (
    `https://${host}.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=1` +
    `&srsearch=${encodeURIComponent(query)}`
  );
}

/** zh langlink of an article, to upgrade the content to Chinese. */
function langlinkUrl(host, title) {
  return (
    `https://${host}.wikipedia.org/w/api.php?action=query&prop=langlinks&lllang=zh` +
    `&format=json&formatversion=2&titles=${encodeURIComponent(title)}`
  );
}

function summarize(host, payload) {
  return {
    found: Boolean(payload?.extract),
    host,
    title: payload?.title ?? null,
    description: payload?.description ?? null,
    extract: payload?.extract ?? null,
    url: payload?.content_urls?.desktop?.page ?? null,
    thumbnail: payload?.thumbnail?.source ?? null,
    source: 'wikipedia',
  };
}

async function lookupHost(host, query, options) {
  // 1) Direct summary (handles redirects); 404 → fuzzy search fallback.
  try {
    const payload = await getJson(summaryUrl(host, query), options);
    const result = summarize(host, payload);
    if (result.found) return result;
  } catch (error) {
    if (error?.status !== 404) throw error;
  }
  // 2) Search API → top title → summary of that page.
  const search = await getJson(searchUrl(host, query), options);
  const topTitle = search?.query?.search?.[0]?.title;
  if (!topTitle) return { found: false, host, reason: 'no matching article' };
  const payload = await getJson(summaryUrl(host, topTitle), options);
  const result = summarize(host, payload);
  return result.found ? result : { found: false, host, reason: 'no matching article' };
}

/**
 * Upgrade a non-zh hit to Chinese content: follow the article's zh langlink
 * and fetch the zh summary. Any failure keeps the original result — the
 * upgrade is best-effort and must never break the lookup.
 */
async function upgradeToZh(result, options) {
  if (!result?.found || result.host === 'zh') return { ...result, contentLang: result.host };
  try {
    const langlink = await getJson(langlinkUrl(result.host, result.title), options);
    const page = Array.isArray(langlink?.query?.pages) ? langlink.query.pages[0] : null;
    const zhTitle = page?.langlinks?.[0]?.title;
    if (!zhTitle) return { ...result, contentLang: result.host };
    const zhSummary = await getJson(summaryUrl('zh', zhTitle), options);
    const zhResult = summarize('zh', zhSummary);
    if (zhResult.found) {
      return {
        ...zhResult,
        contentLang: 'zh',
        originalHost: result.host,
        originalTitle: result.title,
        originalUrl: result.url,
      };
    }
    return { ...result, contentLang: result.host };
  } catch {
    return { ...result, contentLang: result.host };
  }
}

/**
 * Look up encyclopedic background for a sanitized trend name.
 * @param {string} rawName
 * @param {{ timeoutMs?: number, fetchImpl?: Function }} [options]
 * @returns {Promise<{found:boolean, host?:string, contentLang?:string,
 *   title?:string, description?:string|null, extract?:string|null,
 *   url?:string|null, thumbnail?:string|null, source?:string,
 *   originalHost?:string, originalTitle?:string, originalUrl?:string,
 *   reason?:string}>}
 *   `contentLang` is "zh" when the extract is Chinese (either a zh hit or a
 *   successful zh-langlink upgrade); otherwise the original article language.
 *   `original*` fields are present only when a zh upgrade happened.
 */
export async function fetchTrendOrigin(rawName, options = {}) {
  const query = sanitizeOriginQuery(rawName);
  if (!query) {
    return { found: false, reason: 'empty query' };
  }
  const cached = cacheGet(query);
  if (cached) return cached;

  try {
    let lastResult = { found: false, reason: 'no matching article' };
    for (const host of wikiHostsFor(query)) {
      const result = await lookupHost(host, query, options);
      if (result.found) {
        // Chinese-first: upgrade non-zh content through the zh langlink.
        const upgraded = await upgradeToZh(result, options);
        cacheSet(query, upgraded);
        return upgraded;
      }
      lastResult = result;
    }
    cacheSet(query, lastResult);
    return lastResult;
  } catch (error) {
    // Lookup failures are not cached — a transient network blip should not
    // pin a negative result for 6h.
    const reason = error?.name === 'AbortError' ? 'lookup timeout' : String(error?.message || error);
    return { found: false, reason };
  }
}
