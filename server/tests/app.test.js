/**
 * HTTP layer tests (server/app.js): routes, refresh-flag parsing, refresh
 * cooldown, security headers, static caching.
 *
 * Uses the same fake-global-fetch fixture trick as dashboard.test.js, so no
 * network access happens. The app listens on an ephemeral 127.0.0.1 port and
 * is exercised with the global fetch client.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, '..', 'fixtures');

const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'topic-radar-app-test-'));
process.env.TOPIC_RADAR_DATA_DIR = tmpDir;
process.env.TOPIC_RADAR_SNAPSHOT_PATH = path.join(tmpDir, 'snapshot.json');
// Tests manage cooldown expectations explicitly via this env var (read per request).
process.env.TOPIC_RADAR_REFRESH_COOLDOWN_SECONDS = '0';

const { createApp } = await import('../app.js');
const { resetDashboardCache } = await import('../lib/dashboard.js');
const { REGIONS, BRAND24_URL, SNAPSHOT_PATH, GLOBALTRENDRADAR_URL, getDayTrendsUrl } = await import('../lib/config.js');
const { readFile } = await import('node:fs/promises');

const brand24Html = await readFile(path.join(fixturesDir, 'brand24.html'), 'utf8');
const supplementHtml = {};
for (const region of REGIONS) {
  const file = {
    worldwide: 't24-worldwide.html',
    'united-states': 't24-united-states.html',
    'united-kingdom': 't24-united-kingdom.html',
    japan: 't24-japan.html',
    india: 't24-india.html',
  }[region.id];
  supplementHtml[region.url] = await readFile(path.join(fixturesDir, file), 'utf8');
  supplementHtml[getDayTrendsUrl(region.id)] = await readFile(path.join(fixturesDir, 'getdaytrends.html'), 'utf8');
}
supplementHtml[GLOBALTRENDRADAR_URL] = await readFile(path.join(fixturesDir, 'globaltrendradar.html'), 'utf8');

const originalFetch = globalThis.fetch;
let calls = [];
let failAll = false;

globalThis.fetch = async (url, init) => {
  const href = String(url);
  // Pass through everything that is not a source URL (e.g. the test client
  // itself calling the local server).
  if (href !== BRAND24_URL && !(href in supplementHtml)) return originalFetch(href, init);
  calls.push(href);
  if (failAll) throw new Error('simulated network failure');
  const html = href === BRAND24_URL ? brand24Html : supplementHtml[href];
  if (html == null) throw new Error(`unexpected url ${href}`);
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    text: async () => html,
  };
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
  calls = [];
  failAll = false;
  process.env.TOPIC_RADAR_REFRESH_COOLDOWN_SECONDS = '0';
}

test('GET /api/health returns ok payload and no-store cache', async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.ok(typeof body.uptime === 'number');
  assert.ok(!Number.isNaN(Date.parse(body.now)));
});

test('GET /api/dashboard builds the dashboard from fixtures', async () => {
  reset();
  const res = await fetch(`${base}/api/dashboard`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.cache.hit, false);
  assert.equal(data.boards.global.trends.length, 202);
  assert.equal(data.sources.trends24.totalTrends, 250);
  assert.equal(data.sources.getdaytrends.ok, true);
  assert.equal(data.sources.globaltrendradar.ok, true);
  assert.equal(calls.length, 12, '6 primary + 5 getdaytrends + 1 catalog');
});

test('refresh flag parsing: 1/true/yes refresh, 0/absent use cache', async () => {
  reset();
  await fetch(`${base}/api/dashboard`);
  assert.equal(calls.length, 12);

  // refresh=0 must NOT bypass the cache.
  const cached = await fetch(`${base}/api/dashboard?refresh=0`);
  assert.equal((await cached.json()).cache.hit, true);
  assert.equal(calls.length, 12, 'refresh=0 does not refetch');

  // refresh=TRUE (case-insensitive) bypasses the cache.
  const refreshed = await fetch(`${base}/api/dashboard?refresh=TRUE`);
  assert.equal((await refreshed.json()).cache.hit, false);
  assert.equal(calls.length, 24, 'refresh=TRUE refetched all 12 URLs');
});

test('refresh cooldown degrades extra ?refresh=1 requests to cache reads', async () => {
  reset();
  process.env.TOPIC_RADAR_REFRESH_COOLDOWN_SECONDS = '60';
  try {
    // First forced refresh goes through and starts the cooldown window.
    await fetch(`${base}/api/dashboard?refresh=1`);
    assert.equal(calls.length, 12);

    const withinCooldown = await fetch(`${base}/api/dashboard?refresh=1`);
    const body = await withinCooldown.json();
    assert.equal(body.cache.hit, true, 'cooldown request served from cache');
    assert.equal(body.cache.stale, false);
    assert.equal(calls.length, 12, 'cooldown prevents a second live crawl');
  } finally {
    process.env.TOPIC_RADAR_REFRESH_COOLDOWN_SECONDS = '0';
  }

  // Cooldown disabled again → refresh crawls.
  await fetch(`${base}/api/dashboard?refresh=1`);
  assert.equal(calls.length, 24);
});

test('unknown /api path returns JSON 404, unknown static path returns text 404', async () => {
  const apiRes = await fetch(`${base}/api/nope`);
  assert.equal(apiRes.status, 404);
  assert.match(apiRes.headers.get('content-type') || '', /json/);
  assert.deepEqual(await apiRes.json(), { ok: false, error: 'Not found' });

  const staticRes = await fetch(`${base}/nope.txt`);
  assert.equal(staticRes.status, 404);
  assert.equal(await staticRes.text(), 'Not found');
});

test('static site is served with security headers and html/js/css no-store', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/html/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(res.headers.get('content-security-policy')?.includes("script-src 'self'"));
  assert.equal(res.headers.get('cache-control'), 'no-cache, no-store, must-revalidate');
  const html = await res.text();
  assert.ok(html.includes('type="module"'), 'index.html served');

  const jsRes = await fetch(`${base}/app.js?v=2`);
  assert.equal(jsRes.status, 200);
  assert.equal(jsRes.headers.get('cache-control'), 'no-cache, no-store, must-revalidate');
});

test('font files are served with long-lived immutable caching', async () => {
  const res = await fetch(`${base}/fonts/NotoSansThai-400.ttf`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const body = await res.arrayBuffer();
  assert.ok(body.byteLength > 1000, 'font bytes served');
});

test('persisted snapshot + stale fallback work through the HTTP layer', async () => {
  reset();
  const first = await fetch(`${base}/api/dashboard?refresh=1`);
  assert.equal((await first.json()).cache.stale, false);
  const persisted = JSON.parse(await fs.readFile(SNAPSHOT_PATH, 'utf8'));
  assert.equal(persisted.ok, true);

  failAll = true;
  const staleRes = await fetch(`${base}/api/dashboard?refresh=1`);
  const stale = await staleRes.json();
  assert.equal(stale.cache.stale, true, 'all-live-failure serves the snapshot as stale');
  assert.equal(stale.boards.global.trends.length, 202);
});
