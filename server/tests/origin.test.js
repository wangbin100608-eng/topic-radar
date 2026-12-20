/**
 * /api/origin endpoint + Wikipedia lookup tests.
 *
 * The mock fetch intercepts only wikipedia.org URLs; the test client's calls
 * to the local server pass through to the real fetch. Covers: direct summary
 * hit, hashtag strip + search fallback, zh langlink upgrade (Chinese-first
 * content), host ordering by script, negative caching, transient failure,
 * and request validation.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'topic-radar-origin-test-'));
process.env.TOPIC_RADAR_DATA_DIR = tmpDir;
process.env.TOPIC_RADAR_SNAPSHOT_PATH = path.join(tmpDir, 'snapshot.json');

const { createApp } = await import('../app.js');
const { resetDashboardCache } = await import('../lib/dashboard.js');
const { resetOriginCache, wikiHostsFor, sanitizeOriginQuery } = await import('../lib/origin.js');

const originalFetch = globalThis.fetch;
let wikiCalls = [];
let summaryResponses = new Map(); // key: `${host}|${title}` → payload|status
let searchResponses = new Map(); // key: `${host}|${query}` → { title } | null
let langlinkResponses = new Map(); // key: `${host}|${title}` → zh title | null
let failWiki = false;

function mockResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 404 ? 'Not Found' : 'OK',
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

globalThis.fetch = async (url) => {
  const href = String(url);
  if (!/\.wikipedia\.org\//.test(href)) return originalFetch(href);
  wikiCalls.push(href);
  if (failWiki) throw new Error('simulated wiki outage');

  const summaryMatch = /https:\/\/([a-z]+)\.wikipedia\.org\/api\/rest_v1\/page\/summary\/(.+)$/.exec(href);
  if (summaryMatch) {
    const key = `${summaryMatch[1]}|${decodeURIComponent(summaryMatch[2])}`;
    const entry = summaryResponses.get(key);
    if (entry == null) return mockResponse(404, {});
    return mockResponse(200, entry);
  }
  const searchMatch = /https:\/\/([a-z]+)\.wikipedia\.org\/w\/api\.php.*&srsearch=(.+)$/.exec(href);
  if (searchMatch) {
    const key = `${searchMatch[1]}|${decodeURIComponent(searchMatch[2])}`;
    const topTitle = searchResponses.get(key);
    if (!topTitle) return mockResponse(200, { query: { search: [] } });
    return mockResponse(200, { query: { search: [{ title: topTitle }] } });
  }
  const langlinkMatch = /https:\/\/([a-z]+)\.wikipedia\.org\/w\/api\.php.*&titles=(.+)$/.exec(href);
  if (langlinkMatch) {
    const key = `${langlinkMatch[1]}|${decodeURIComponent(langlinkMatch[2])}`;
    const zhTitle = langlinkResponses.get(key);
    if (!zhTitle) return mockResponse(200, { query: { pages: [{ title: key.split('|')[1] }] } });
    return mockResponse(200, { query: { pages: [{ title: key.split('|')[1], langlinks: [{ lang: 'zh', title: zhTitle }] }] } });
  }
  return mockResponse(404, {});
};

const server = createApp().listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

after(async () => {
  globalThis.fetch = originalFetch;
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function reset() {
  resetDashboardCache();
  resetOriginCache();
  wikiCalls = [];
  summaryResponses = new Map();
  searchResponses = new Map();
  langlinkResponses = new Map();
  failWiki = false;
}

test('sanitizeOriginQuery trims, collapses whitespace, strips leading # and caps length', () => {
  assert.equal(sanitizeOriginQuery('  #  NUFC  '), 'NUFC');
  assert.equal(sanitizeOriginQuery('A&B   C'), 'A&B C');
  assert.equal(sanitizeOriginQuery(''), '');
  assert.equal(sanitizeOriginQuery(null), '');
  assert.equal(sanitizeOriginQuery('###'), '');
  assert.equal(sanitizeOriginQuery('x'.repeat(120)).length, 100);
});

test('wikiHostsFor orders hosts by script', () => {
  assert.deepEqual(wikiHostsFor('Richard Allen'), ['en']);
  assert.deepEqual(wikiHostsFor('キテレツANNX'), ['ja', 'en']);
  // Pure-han names: zh first, ja next (kanji-only Japanese trends), en last.
  assert.deepEqual(wikiHostsFor('地震大丈夫'), ['zh', 'ja', 'en']);
  assert.deepEqual(wikiHostsFor('微博热搜'), ['zh', 'ja', 'en']);
});

test('direct summary hit returns sourced background and caches it', async () => {
  reset();
  summaryResponses.set('en|Richard Allen', {
    title: 'Richard Allen',
    description: 'American suspect',
    extract: 'Richard Allen is a suspect in a widely reported case.',
    content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Richard_Allen' } },
    thumbnail: { source: 'https://upload.wikimedia.org/example.jpg' },
  });

  const res = await fetch(`${base}/api/origin?name=${encodeURIComponent('Richard Allen')}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.found, true);
  assert.equal(body.source, 'wikipedia');
  assert.equal(body.host, 'en');
  assert.equal(body.title, 'Richard Allen');
  assert.equal(body.extract, 'Richard Allen is a suspect in a widely reported case.');
  assert.equal(body.url, 'https://en.wikipedia.org/wiki/Richard_Allen');
  // No zh langlink configured in the mock → original language content.
  assert.equal(body.contentLang, 'en');
  assert.equal(body.originalUrl, undefined);
  assert.ok(body.generatedAt);

  // Cached: the second request performs zero wiki fetches.
  const callsAfterFirst = wikiCalls.length;
  const res2 = await fetch(`${base}/api/origin?name=${encodeURIComponent('Richard Allen')}`);
  assert.equal((await res2.json()).ok, true);
  assert.equal(wikiCalls.length, callsAfterFirst, 'second lookup served from cache');
});

test('hashtags are stripped; 404 falls back to search then summary', async () => {
  reset();
  // Direct summary for "NUFC" misses; search finds the real article title.
  searchResponses.set('en|NUFC', 'Newcastle United F.C.');
  summaryResponses.set('en|Newcastle United F.C.', {
    title: 'Newcastle United F.C.',
    extract: 'Newcastle United Football Club is an English professional football club.',
    content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Newcastle_United_F.C.' } },
  });

  const res = await fetch(`${base}/api/origin?name=${encodeURIComponent('#NUFC')}`);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.title, 'Newcastle United F.C.');
  assert.ok(body.extract.includes('Newcastle United'));
  // Flow: direct summary 404 → search → summary → best-effort zh langlink.
  assert.equal(wikiCalls.filter((u) => u.includes('list=search')).length, 1);
});

test('kanji-only names reach the ja host after zh misses', async () => {
  reset();
  summaryResponses.set('ja|地震大丈夫', {
    title: '地震大丈夫',
    extract: '日本のトレンド関連の話題です。',
    content_urls: { desktop: { page: 'https://ja.wikipedia.org/wiki/地震大丈夫' } },
  });

  const res = await fetch(`${base}/api/origin?name=${encodeURIComponent('地震大丈夫')}`);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.host, 'ja');
  // Host order for pure-han names is zh → ja: first call is the zh summary.
  assert.ok(wikiCalls[0].startsWith('https://zh.wikipedia.org/api/rest_v1/page/summary/'), wikiCalls[0]);
  assert.ok(wikiCalls.some((u) => u.startsWith('https://ja.wikipedia.org/api/rest_v1/page/summary/')));
});

test('no article anywhere → ok:false with reason; misses are cached too', async () => {
  reset();
  const res = await fetch(`${base}/api/origin?name=${encodeURIComponent('#SomeRandomHashtag')}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.reason, 'no matching article');

  const callsAfterFirst = wikiCalls.length;
  const res2 = await fetch(`${base}/api/origin?name=${encodeURIComponent('#SomeRandomHashtag')}`);
  assert.equal((await res2.json()).ok, false);
  assert.equal(wikiCalls.length, callsAfterFirst, 'negative result cached');
});

test('wikipedia outage degrades to ok:false without breaking the endpoint', async () => {
  reset();
  failWiki = true;
  const res = await fetch(`${base}/api/origin?name=${encodeURIComponent('Whatever Topic')}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.ok(body.reason);
  // A transient outage is NOT negatively cached — a retry may succeed.
  failWiki = false;
  summaryResponses.set('en|Whatever Topic', {
    title: 'Whatever Topic',
    extract: 'Recovered on retry.',
    content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Whatever_Topic' } },
  });
  const res2 = await fetch(`${base}/api/origin?name=${encodeURIComponent('Whatever Topic')}`);
  assert.equal((await res2.json()).ok, true);
});

test('missing or oversized name returns 400 JSON', async () => {
  const res = await fetch(`${base}/api/origin`);
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { ok: false, error: 'name query required (1..100 chars)' });

  const res2 = await fetch(`${base}/api/origin?name=${encodeURIComponent('#')}`);
  assert.equal(res2.status, 400);
});

test('non-zh hit upgrades to Chinese content via the zh langlink', async () => {
  reset();
  summaryResponses.set('en|Newcastle', {
    title: 'Newcastle',
    extract: 'Newcastle is a city in north east England.',
    content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Newcastle' } },
  });
  langlinkResponses.set('en|Newcastle', '纽卡斯尔');
  summaryResponses.set('zh|纽卡斯尔', {
    title: '纽卡斯尔',
    description: '英格兰城市',
    extract: '纽卡斯尔是英格兰东北部的一座城市。',
    content_urls: { desktop: { page: 'https://zh.wikipedia.org/wiki/纽卡斯尔' } },
  });

  const res = await fetch(`${base}/api/origin?name=${encodeURIComponent('Newcastle')}`);
  const body = await res.json();
  assert.equal(body.ok, true);
  // Chinese content wins: the zh summary IS the origin content.
  assert.equal(body.contentLang, 'zh');
  assert.equal(body.host, 'zh');
  assert.equal(body.title, '纽卡斯尔');
  assert.equal(body.extract, '纽卡斯尔是英格兰东北部的一座城市。');
  assert.equal(body.description, '英格兰城市');
  assert.equal(body.url, 'https://zh.wikipedia.org/wiki/纽卡斯尔');
  // Provenance of the original article is kept.
  assert.equal(body.originalHost, 'en');
  assert.equal(body.originalTitle, 'Newcastle');
  assert.equal(body.originalUrl, 'https://en.wikipedia.org/wiki/Newcastle');
  // Calls: en summary + langlink + zh summary.
  assert.equal(wikiCalls.filter((u) => u.includes('prop=langlinks')).length, 1);
  assert.ok(wikiCalls.some((u) => u.startsWith('https://zh.wikipedia.org/api/rest_v1/')));
});

test('langlink present but zh summary missing keeps original content', async () => {
  reset();
  summaryResponses.set('en|Solo Topic', {
    title: 'Solo Topic',
    extract: 'Original English extract.',
    content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Solo_Topic' } },
  });
  langlinkResponses.set('en|Solo Topic', '独有词条'); // zh summary NOT configured → 404

  const res = await fetch(`${base}/api/origin?name=${encodeURIComponent('Solo Topic')}`);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.contentLang, 'en');
  assert.equal(body.extract, 'Original English extract.');
  assert.equal(body.originalUrl, undefined);
});

test('japanese hit with zh langlink returns Chinese content', async () => {
  reset();
  summaryResponses.set('ja|日本話題', {
    title: '日本話題',
    extract: '日本語の説明文です。',
    content_urls: { desktop: { page: 'https://ja.wikipedia.org/wiki/日本話題' } },
  });
  langlinkResponses.set('ja|日本話題', '日本话题');
  summaryResponses.set('zh|日本话题', {
    title: '日本话题',
    extract: '这是中文维基的说明文字。',
    content_urls: { desktop: { page: 'https://zh.wikipedia.org/wiki/日本话题' } },
  });

  const res = await fetch(`${base}/api/origin?name=${encodeURIComponent('日本話題')}`);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.contentLang, 'zh');
  assert.equal(body.extract, '这是中文维基的说明文字。');
  assert.equal(body.originalHost, 'ja');
});
