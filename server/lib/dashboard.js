/**
 * Dashboard assembly, in-memory cache (300s), single-flight refresh,
 * snapshot persistence and stale fallback.
 */
import fs from 'node:fs/promises';
import { fetchText } from './fetch.js';
import { parseTrends24 } from './parse-trends24.js';
import { parseBrand24 } from './parse-brand24.js';
import { parseGetDayTrends } from './parse-getdaytrends.js';
import { parseGlobalTrendRadar } from './parse-globaltrendradar.js';
import { buildBoards } from './boards.js';
import { buildSources } from './sources.js';
import {
  REGIONS,
  BRAND24_URL,
  GLOBALTRENDRADAR_URL,
  getDayTrendsUrl,
  CACHE_TTL_SECONDS,
  STALE_CACHE_TTL_SECONDS,
  FAILURE_CACHE_TTL_SECONDS,
  FETCH_TIMEOUT_MS,
  FETCH_RETRIES,
  DATA_DIR,
  SNAPSHOT_PATH,
} from './config.js';

/** @type {{ value: object|null, expiresAt: number }} */
let cache = { value: null, expiresAt: 0 };
/** @type {Promise<object>|null} */
let inflight = null;
/** @type {Record<string, boolean>|null} */
let lastMetricPresence = null;

export function getLastMetricPresence() {
  return lastMetricPresence;
}

/** Test helper: forget memory cache and in-flight promise. */
export function resetDashboardCache() {
  cache = { value: null, expiresAt: 0 };
  inflight = null;
  lastMetricPresence = null;
}

async function fetchRegion(region) {
  const started = Date.now();
  try {
    const html = await fetchText(region.url, {
      timeoutMs: FETCH_TIMEOUT_MS,
      retries: FETCH_RETRIES,
    });
    const { snapshots } = parseTrends24(html);
    if (!snapshots.length) throw new Error('no trend snapshots found in HTML');
    return {
      region,
      snapshots,
      ok: true,
      latencyMs: Date.now() - started,
      error: null,
    };
  } catch (error) {
    return {
      region,
      snapshots: [],
      ok: false,
      latencyMs: Date.now() - started,
      error: String(error?.message || error),
    };
  }
}

async function fetchBrand() {
  const started = Date.now();
  try {
    const html = await fetchText(BRAND24_URL, {
      timeoutMs: FETCH_TIMEOUT_MS,
      retries: FETCH_RETRIES,
    });
    const parsed = parseBrand24(html);
    if (!parsed.title && !parsed.h1 && !parsed.stats.length) {
      throw new Error('brand24 page contained no recognizable content');
    }
    lastMetricPresence = parsed.metricPresence;
    return { parsed, latencyMs: Date.now() - started, error: null };
  } catch (error) {
    return {
      parsed: null,
      latencyMs: Date.now() - started,
      error: String(error?.message || error),
    };
  }
}

/**
 * Supplementary sources — optional, never affect dashboard.ok.
 */

async function fetchGetDayTrends(region) {
  const started = Date.now();
  const url = getDayTrendsUrl(region.id);
  try {
    const html = await fetchText(url, {
      timeoutMs: FETCH_TIMEOUT_MS,
      retries: FETCH_RETRIES,
    });
    const { trends } = parseGetDayTrends(html);
    if (!trends.length) throw new Error('no getdaytrends trends found in HTML');
    return { region, url, trends, ok: true, latencyMs: Date.now() - started, error: null };
  } catch (error) {
    return { region, url, trends: [], ok: false, latencyMs: Date.now() - started, error: String(error?.message || error) };
  }
}

async function fetchGlobalTrendRadar() {
  const started = Date.now();
  try {
    const html = await fetchText(GLOBALTRENDRADAR_URL, {
      timeoutMs: FETCH_TIMEOUT_MS,
      retries: FETCH_RETRIES,
    });
    const parsed = parseGlobalTrendRadar(html);
    if (!parsed.regions.length) throw new Error('globaltrendradar catalog contained no regions');
    return { parsed, latencyMs: Date.now() - started, error: null };
  } catch (error) {
    return {
      parsed: null,
      latencyMs: Date.now() - started,
      error: String(error?.message || error),
    };
  }
}

function buildGetDayTrendsMaps(results) {
  const maps = {};
  for (const r of results || []) {
    if (!r.ok) continue;
    maps[r.region.id] = new Map(
      r.trends.filter((t) => t.volume != null).map((t) => [t.key, t.volume]),
    );
  }
  return maps;
}

function countFilledVolumes(boards) {
  let filled = 0;
  for (const board of Object.values(boards || {})) {
    for (const trend of board.trends || []) {
      if (trend.stats?.volumeSource === 'getdaytrends') filled += 1;
    }
  }
  return filled;
}

async function loadSnapshot() {
  try {
    const raw = await fs.readFile(SNAPSHOT_PATH, 'utf8');
    const data = JSON.parse(raw);
    if (!data || data.ok !== true || !data.boards || !data.boards.global) return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * Coverage quality of a dashboard response: how many trends24 regions
 * succeeded. Used so a partially-failed refresh never overwrites a fuller
 * snapshot — the fallback file must keep the best-known coverage.
 */
function snapshotRegionCount(data) {
  const regions = data?.sources?.trends24?.regions;
  if (!Array.isArray(regions)) return 0;
  return regions.filter((r) => r && r.ok).length;
}

/**
 * Seed the in-memory cache from the persisted snapshot (without touching the
 * network) so the first request after a cold start is instant. The background
 * prewarm then replaces it with fresh live data. Returns true if seeded.
 */
export async function primeFromSnapshot() {
  if (cache.value) return false;
  const snapshot = await loadSnapshot();
  if (!snapshot) return false;
  cache = {
    value: { ...snapshot, cache: { hit: true, ttlSeconds: CACHE_TTL_SECONDS, stale: true } },
    expiresAt: Date.now() + STALE_CACHE_TTL_SECONDS * 1000,
  };
  return true;
}

async function persistSnapshot(response) {
  try {
    // Data-honesty guard: only overwrite the fallback snapshot when this
    // refresh has at least the same region coverage as the stored one.
    // Otherwise one flaky region would silently degrade the fallback.
    const existing = await loadSnapshot();
    if (existing && snapshotRegionCount(response) < snapshotRegionCount(existing)) {
      console.warn(
        `[topic-radar] kept existing snapshot (${snapshotRegionCount(existing)} regions ok); ` +
        `refresh only had ${snapshotRegionCount(response)} — not overwriting fallback`,
      );
      return;
    }
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${SNAPSHOT_PATH}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(response, null, 2), 'utf8');
    await fs.rename(tmp, SNAPSHOT_PATH);
  } catch (error) {
    console.warn(`[topic-radar] could not persist snapshot: ${error?.message || error}`);
  }
}

function failureResponse(regionResults, brand, trendsLatency, gdtResults, gtr) {
  const emptyResults = REGIONS.map(
    (region) => regionResults.find((r) => r.region.id === region.id) || {
      region,
      snapshots: [],
      ok: false,
      latencyMs: 0,
      error: 'all live sources failed',
    },
  );
  const { boards } = buildBoards(emptyResults);
  return {
    ok: false,
    generatedAt: new Date().toISOString(),
    dataTimestamp: null,
    cache: { hit: false, ttlSeconds: CACHE_TTL_SECONDS, stale: false },
    sources: buildSources({
      regionResults: emptyResults,
      brand,
      trendsLatency,
      getdaytrends: { results: gdtResults || [], latencyMs: (gdtResults || []).reduce((s, r) => Math.max(s, r.latencyMs || 0), 0) },
      globaltrendradar: gtr,
    }),
    boards,
    error: 'All live sources failed and no snapshot is available',
  };
}

async function refreshLive() {
  const startedAt = Date.now();

  // Primary sources: brand24 + 5 trends24 regions. Supplements: getdaytrends
  // (5 region pages, 24h volumes) + globaltrendradar (source catalog). All in
  // one parallel round; supplement failures never affect dashboard.ok.
  const settled = await Promise.allSettled([
    fetchBrand(),
    ...REGIONS.map(fetchRegion),
    ...REGIONS.map(fetchGetDayTrends),
    fetchGlobalTrendRadar(),
  ]);

  const brand =
    settled[0].status === 'fulfilled'
      ? settled[0].value
      : { parsed: null, latencyMs: 0, error: String(settled[0].reason?.message || settled[0].reason) };

  const regionResults = REGIONS.map((region, index) => {
    const s = settled[index + 1];
    if (s.status === 'fulfilled') return s.value;
    return {
      region,
      snapshots: [],
      ok: false,
      latencyMs: 0,
      error: String(s.reason?.message || s.reason),
    };
  });

  const gdtOffset = 1 + REGIONS.length;
  const gdtResults = REGIONS.map((region, index) => {
    const s = settled[gdtOffset + index];
    if (s.status === 'fulfilled') return s.value;
    return { region, url: getDayTrendsUrl(region.id), trends: [], ok: false, latencyMs: 0, error: String(s.reason?.message || s.reason) };
  });

  const gtrIndex = gdtOffset + REGIONS.length;
  const gtr =
    settled[gtrIndex].status === 'fulfilled'
      ? settled[gtrIndex].value
      : { parsed: null, latencyMs: 0, error: String(settled[gtrIndex].reason?.message || settled[gtrIndex].reason) };

  const trendsLatency = Date.now() - startedAt;
  const anyRegionOk = regionResults.some((r) => r.ok && r.snapshots.length);

  if (!anyRegionOk) {
    const snapshot = await loadSnapshot();
    if (snapshot) {
      const stale = {
        ...snapshot,
        cache: { hit: true, ttlSeconds: CACHE_TTL_SECONDS, stale: true },
      };
      cache = { value: stale, expiresAt: Date.now() + STALE_CACHE_TTL_SECONDS * 1000 };
      return stale;
    }
    const failure = failureResponse(regionResults, brand, trendsLatency, gdtResults, gtr);
    cache = { value: failure, expiresAt: Date.now() + FAILURE_CACHE_TTL_SECONDS * 1000 };
    return failure;
  }

  const gdtMaps = buildGetDayTrendsMaps(gdtResults);
  const { boards, dataTimestamp } = buildBoards(regionResults, { getdaytrends: gdtMaps });
  const filledCounts = countFilledVolumes(boards);
  const gdtLatency = Math.max(0, ...gdtResults.map((r) => r.latencyMs || 0));

  const response = {
    ok: true,
    generatedAt: new Date().toISOString(),
    dataTimestamp,
    cache: { hit: false, ttlSeconds: CACHE_TTL_SECONDS, stale: false },
    sources: buildSources({
      regionResults,
      brand,
      trendsLatency,
      getdaytrends: { results: gdtResults, latencyMs: gdtLatency, filledCounts },
      globaltrendradar: gtr,
    }),
    boards,
  };

  await persistSnapshot(response);
  cache = { value: response, expiresAt: Date.now() + CACHE_TTL_SECONDS * 1000 };
  return response;
}

/**
 * Get the dashboard. `refresh: true` bypasses the TTL cache; concurrent
 * callers (including concurrent refreshes) share one in-flight promise.
 */
export async function getDashboard({ refresh = false } = {}) {
  if (!refresh && cache.value && Date.now() < cache.expiresAt) {
    return {
      ...cache.value,
      cache: {
        hit: true,
        ttlSeconds: CACHE_TTL_SECONDS,
        stale: Boolean(cache.value.cache?.stale),
      },
    };
  }
  if (inflight) return inflight;
  inflight = refreshLive().finally(() => {
    inflight = null;
  });
  return inflight;
}
