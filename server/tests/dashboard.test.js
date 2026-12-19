/**
 * Dashboard cache / single-flight / stale fallback tests.
 *
 * Uses a fake global fetch serving the HTML fixtures and a temporary snapshot
 * directory (env overrides are read by config.js when it is first imported, so
 * all project imports below are dynamic).
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, '..', 'fixtures');

const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'topic-radar-test-'));
process.env.TOPIC_RADAR_DATA_DIR = tmpDir;
process.env.TOPIC_RADAR_SNAPSHOT_PATH = path.join(tmpDir, 'snapshot.json');

const { getDashboard, resetDashboardCache, getLastMetricPresence, primeFromSnapshot } = await import('../lib/dashboard.js');
const { REGIONS, BOARD_REGION_IDS, BRAND24_URL, SNAPSHOT_PATH } = await import('../lib/config.js');
const { readFile } = await import('node:fs/promises');

const brand24Html = await readFile(path.join(fixturesDir, 'brand24.html'), 'utf8');
const regionHtml = {};
for (const region of REGIONS) {
  const file = {
    worldwide: 't24-worldwide.html',
    'united-states': 't24-united-states.html',
    'united-kingdom': 't24-united-kingdom.html',
    japan: 't24-japan.html',
    india: 't24-india.html',
  }[region.id];
  regionHtml[region.url] = await readFile(path.join(fixturesDir, file), 'utf8');
}

const originalFetch = globalThis.fetch;
let calls = [];
let failAll = false;
const failUrls = new Set();

function htmlFor(url) {
  if (url === BRAND24_URL) return brand24Html;
  return regionHtml[url] ?? null;
}

globalThis.fetch = async (url) => {
  const href = String(url);
  calls.push(href);
  if (failAll || failUrls.has(href)) throw new Error('simulated network failure');
  const html = htmlFor(href);
  if (html == null) throw new Error(`unexpected url ${href}`);
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    text: async () => html,
  };
};

after(async () => {
  globalThis.fetch = originalFetch;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

test('concurrent refreshes single-flight into one fetch per URL, then cache hits', async () => {
  resetDashboardCache();
  calls = [];
  failAll = false;
  failUrls.clear();

  const [a, b] = await Promise.all([
    getDashboard({ refresh: true }),
    getDashboard({ refresh: true }),
  ]);

  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(calls.length, 6, '5 regions + brand24 fetched exactly once');
  assert.equal(a.cache.hit, false);
  assert.equal(a.cache.stale, false);
  assert.equal(a.cache.ttlSeconds, 300);
  assert.equal(a.sources.trends24.ok, true);
  assert.equal(a.sources.trends24.totalTrends, 250);
  assert.equal(a.sources.trends24.regions.length, 5);
  assert.ok(a.sources.trends24.regions.every((r) => r.ok && r.snapshots === 24 && r.trends === 50));
  assert.equal(a.sources.brand24.ok, true);
  assert.equal(a.sources.brand24.mode, 'metric-framework');
  assert.equal(a.sources.brand24.metrics.length, 12);
  assert.equal(a.sources.brand24.stats.length, 5);
  assert.equal(a.sources.brand24.title, 'Try the AI-powered X (Twitter) Monitoring Tool | Brand24');
  assert.equal(a.boards.global.trends.length, 202);
  assert.equal(getLastMetricPresence().mention_volume, true);

  // Second normal request is served from the 300s memory cache.
  const c = await getDashboard();
  assert.equal(c.cache.hit, true);
  assert.equal(c.cache.stale, false);
  assert.equal(calls.length, 6, 'cache hit does not fetch');
  assert.equal(c.generatedAt, a.generatedAt);

  // Snapshot was persisted.
  const persisted = JSON.parse(await fs.readFile(SNAPSHOT_PATH, 'utf8'));
  assert.equal(persisted.ok, true);
  assert.equal(persisted.boards.global.trends.length, 202);
  assert.equal(persisted.sources.brand24.mode, 'metric-framework');
});

test('refresh=1 bypasses the memory cache', async () => {
  resetDashboardCache();
  calls = [];
  failAll = false;
  failUrls.clear();

  const first = await getDashboard({ refresh: true });
  assert.equal(calls.length, 6);
  const second = await getDashboard({ refresh: true });
  assert.equal(calls.length, 12, 'refresh bypassed cache and fetched again');
  assert.equal(first.cache.hit, false);
  assert.equal(second.cache.hit, false);
  assert.equal(second.boards.global.trends.length, 202);
});

test('one failing region does not crash: global built from remaining regions', async () => {
  resetDashboardCache();
  calls = [];
  failAll = false;
  failUrls.clear();
  const uk = REGIONS.find((r) => r.id === 'united-kingdom');
  failUrls.add(uk.url);

  const d = await getDashboard({ refresh: true });
  assert.equal(d.ok, true);
  const region = d.sources.trends24.regions.find((r) => r.id === 'united-kingdom');
  assert.equal(region.ok, false);
  assert.equal(region.trends, 0);
  assert.equal(region.snapshots, 0);
  assert.equal(region.latestAt, null);
  assert.ok(region.error);
  assert.equal(d.sources.trends24.ok, true);
  assert.equal(d.sources.trends24.totalTrends, 200);
  assert.equal(d.boards['united-kingdom'].trends.length, 0);
  assert.equal(d.boards.global.subtitle, '4 个地区合并');
  assert.ok(d.boards.global.trends.length > 0);
  assert.equal(d.boards.global.trends.some((t) => t.regionCodes.includes('UK')), false);
  // Retried once: UK URL appears twice, the other URLs once.
  assert.equal(calls.filter((u) => u === uk.url).length, 2);
  assert.equal(calls.filter((u) => u !== uk.url).length, 5);

  // Snapshot guard: the partially-failed refresh must NOT overwrite the
  // stored 5-region fallback snapshot.
  const afterFailure = JSON.parse(await fs.readFile(SNAPSHOT_PATH, 'utf8'));
  assert.equal(afterFailure.sources.trends24.regions.filter((r) => r.ok).length, 5);
  assert.equal(afterFailure.boards.global.trends.length, 202);
});

test('all live fetches failing serves the persisted snapshot with stale=true', async () => {
  // The UK-failure refresh above kept the stored 5-region snapshot (persist
  // guard), so the fallback file here is already the full one.
  resetDashboardCache();
  calls = [];
  failAll = false;
  failUrls.clear();
  const fresh = await getDashboard({ refresh: true });
  assert.equal(fresh.ok, true);
  assert.equal(fresh.boards.global.trends.length, 202);

  resetDashboardCache();
  calls = [];
  failAll = true;
  failUrls.clear();

  const d = await getDashboard({ refresh: true });
  assert.equal(d.ok, true, 'served stale snapshot');
  assert.equal(d.cache.stale, true);
  assert.equal(d.cache.hit, true);
  assert.equal(d.cache.ttlSeconds, 300);
  assert.equal(d.boards.global.trends.length, 202);
  assert.equal(d.sources.brand24.mode, 'metric-framework');
  // Every URL was retried once (6 × 2 attempts).
  assert.equal(calls.length, 12);

  // Stale response is cached briefly, so an immediate normal request doesn't refetch.
  const again = await getDashboard();
  assert.equal(again.cache.stale, true);
  assert.equal(again.cache.hit, true);
  assert.equal(calls.length, 12);
});

test('all live fetches failing with no snapshot returns ok=false and empty boards', async () => {
  resetDashboardCache();
  calls = [];
  failAll = true;
  failUrls.clear();
  await fs.rm(SNAPSHOT_PATH, { force: true });

  const d = await getDashboard({ refresh: true });
  assert.equal(d.ok, false);
  assert.equal(d.dataTimestamp, null);
  assert.equal(d.boards.global.trends.length, 0);
  assert.equal(d.boards.global.subtitle, '0 个地区合并');
  assert.equal(Object.keys(d.boards).length, 1 + BOARD_REGION_IDS.length);
  for (const regionId of BOARD_REGION_IDS) {
    assert.equal(d.boards[regionId].trends.length, 0);
  }
  assert.equal(d.sources.trends24.ok, false);
  assert.equal(d.sources.trends24.totalTrends, 0);
  assert.ok(d.sources.trends24.error);
  assert.equal(d.sources.brand24.mode, 'metric-framework');
  assert.equal(d.sources.brand24.ok, false);
  assert.ok(d.sources.brand24.error);
  assert.ok(d.error);
  assert.equal(calls.length, 12);
});

test('primeFromSnapshot seeds the cache from disk without any network fetch', async () => {
  // Produce a fresh snapshot on disk first.
  resetDashboardCache();
  calls = [];
  failAll = false;
  failUrls.clear();
  const fresh = await getDashboard({ refresh: true });
  assert.equal(fresh.ok, true);
  const persisted = JSON.parse(await fs.readFile(SNAPSHOT_PATH, 'utf8'));
  assert.equal(persisted.boards.global.trends.length, 202);

  // Simulate a cold start: empty cache, then prime from disk.
  resetDashboardCache();
  calls = [];
  const primed = await primeFromSnapshot();
  assert.equal(primed, true);

  const d = await getDashboard();
  assert.equal(d.cache.hit, true);
  assert.equal(d.cache.stale, true, 'primed data is marked stale until live refresh');
  assert.equal(d.boards.global.trends.length, 202);
  assert.equal(d.sources.trends24.ok, true);
  assert.equal(calls.length, 0, 'priming must not touch the network');

  // A second prime is a no-op because the cache already has a value.
  assert.equal(await primeFromSnapshot(), false);
  assert.equal(calls.length, 0);
});
