/**
 * Board builder: regional boards + merged global board.
 *
 * Everything here is deterministic and derived from parsed trends24.in
 * snapshots. Counts that are unknown stay null — nothing is invented.
 */
import { REGIONS, BOARD_REGION_IDS } from './config.js';
import {
  categorize,
  isVideoFit,
  isEasyFit,
  detectSentiment,
} from './categorize.js';
import {
  normalizeKey,
  makeTrendId,
  sumCounts,
  clamp,
  round1,
  isoFromSeconds,
  isoFromBucket,
} from './normalize.js';
import { buildInsight } from './insights.js';

const HOUR_SECONDS = 3600;
const HOUR_MS = HOUR_SECONDS * 1000;
const RANK_SCALE = 49; // rank 1 → 1.0, rank 50 → 0.0
const GROWTH_LOOKBACK = 6;
const MAX_SERIES_POINTS = 24;

/* ------------------------------------------------------------------ */
/* Shared stats helpers                                                */
/* ------------------------------------------------------------------ */

/** latest count vs ~6 points earlier (or earliest available). */
export function computeGrowth(series) {
  if (!series || series.length < 2) return null;
  const latest = series[series.length - 1];
  const earlierIndex = Math.max(0, series.length - 1 - GROWTH_LOOKBACK);
  if (earlierIndex === series.length - 1) return null;
  const earlier = series[earlierIndex];
  if (latest.count == null || earlier.count == null || earlier.count <= 0) return null;
  return Math.round(((latest.count - earlier.count) / earlier.count) * 100);
}

/**
 * Real elapsed hours between the two series points computeGrowth compares.
 * Derived from timestamps (not the point count) so the "较 N 小时前" copy
 * stays honest when snapshots are missed. Null when not computable.
 */
export function computeGrowthWindowHours(series) {
  if (!series || series.length < 2) return null;
  const earlierIndex = Math.max(0, series.length - 1 - GROWTH_LOOKBACK);
  if (earlierIndex === series.length - 1) return null;
  const earlier = Date.parse(series[earlierIndex].t);
  const latest = Date.parse(series[series.length - 1].t);
  if (!Number.isFinite(earlier) || !Number.isFinite(latest) || latest <= earlier) return null;
  return Math.max(1, Math.round((latest - earlier) / HOUR_MS));
}

/** previous rank - current rank from the trend's own series; 0 when new. */
export function computeRankDelta(series) {
  if (!series || series.length < 2) return 0;
  const current = series[series.length - 1];
  const previous = series[series.length - 2];
  return previous.rank - current.rank;
}

/**
 * @param {object} p
 * @param {number} p.appearances
 * @param {number} p.firstSeenSeconds  firstSeen (snapshot ts) or firstSeen bucket
 * @param {number} p.newThreshold      first-seen threshold: last-2 snapshot ts/bucket
 * @param {number|null} p.growthPct
 * @param {number} p.rankDelta
 * @param {number} p.bestRank
 */
export function determineEvent({ appearances, firstSeenSeconds, newThreshold, growthPct, rankDelta, bestRank }) {
  if (appearances <= 1 || firstSeenSeconds >= newThreshold) return '新上榜';
  if ((growthPct != null && growthPct >= 25) || rankDelta >= 3) return '加速中';
  if (bestRank <= 3) return '高位';
  if ((growthPct != null && growthPct <= -10) || rankDelta <= -3) return '回落';
  return '平稳';
}

export function isRising(event, growthPct, rankDelta) {
  return (
    event === '新上榜' ||
    event === '加速中' ||
    (growthPct != null && growthPct > 5) ||
    rankDelta > 0
  );
}

/**
 * 0–100 heat. Weighted rank + log count + growth, plus cross-region weight for
 * the global board. Deterministic and bounded.
 */
export function computeHeat({ sourceRank, mentions, growthPct, regions, maxCount, global }) {
  const rankScore = clamp((50 - sourceRank) / RANK_SCALE, 0, 1);
  const countScore =
    mentions == null ? 0.4 : maxCount > 0 ? Math.log10(1 + mentions) / Math.log10(1 + maxCount) : 0;
  const growthScore = growthPct == null ? 0.5 : clamp(0.5 + growthPct / 200, 0, 1);
  const regionScore = clamp((Math.max(1, regions) - 1) / (REGIONS.length - 1), 0, 1);
  const raw = global
    ? 0.45 * rankScore + 0.25 * countScore + 0.15 * growthScore + 0.15 * regionScore
    : 0.55 * rankScore + 0.3 * countScore + 0.15 * growthScore;
  return clamp(Math.round(raw * 100), 0, 100);
}

/* ------------------------------------------------------------------ */
/* Entry → contract trend object                                       */
/* ------------------------------------------------------------------ */

/** FNV-1a 32-bit hash, base36 — short deterministic suffix for id collisions. */
function fnv1aHash(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36).padStart(7, '0');
}

function assignIds(entries) {
  // Group by base slug. When distinct keys share a slug (e.g. "A&B" vs
  // "A-B"), give every member a key-derived suffix so ids stay stable no
  // matter which regions succeeded or how trends were ordered on input.
  const groups = new Map();
  for (const entry of entries) {
    const base = makeTrendId(entry.key);
    if (!groups.has(base)) groups.set(base, []);
    groups.get(base).push(entry);
  }
  for (const [base, group] of groups) {
    if (group.length === 1) {
      group[0].id = base;
      continue;
    }
    for (const entry of group) {
      entry.id = `${base}-${fnv1aHash(entry.key)}`;
    }
  }
}

function compareEntries(a, b) {
  if (b.heat !== a.heat) return b.heat - a.heat;
  const am = a.stats.mentions;
  const bm = b.stats.mentions;
  if (am != null && bm != null && bm !== am) return bm - am;
  if ((am == null) !== (bm == null)) return am == null ? 1 : -1;
  if (a.stats.bestRank !== b.stats.bestRank) return a.stats.bestRank - b.stats.bestRank;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function finalizeEntries(entries, { global }) {
  if (!entries.length) return [];
  const maxCount = entries.reduce((max, e) => {
    const c = e.stats.mentions;
    return c != null && c > max ? c : max;
  }, 0);
  for (const entry of entries) {
    entry.heat = computeHeat({
      sourceRank: entry.sourceRank,
      mentions: entry.stats.mentions,
      growthPct: entry.stats.growthPct,
      regions: entry.stats.regions,
      maxCount,
      global,
    });
  }
  assignIds(entries);
  entries.sort(compareEntries);
  const totalNumeric = entries.reduce((sum, e) => sum + (e.stats.mentions ?? 0), 0);

  return entries.map((entry, index) => {
    const rank = index + 1;
    const sharePct =
      entry.stats.mentions != null && totalNumeric > 0
        ? round1((entry.stats.mentions / totalNumeric) * 100)
        : null;
    const stats = {
      mentions: entry.stats.mentions,
      sharePct,
      bestRank: entry.stats.bestRank,
      regions: entry.stats.regions,
      growthPct: entry.stats.growthPct,
      rankDelta: entry.stats.rankDelta,
      durationHours: entry.stats.durationHours,
      appearances: entry.stats.appearances,
      sentiment: entry.stats.sentiment,
      event: entry.stats.event,
    };
    const insight = buildInsight({
      name: entry.name,
      categoryKey: entry.categoryKey,
      stats,
      windowHours: computeGrowthWindowHours(entry.series),
    });
    return {
      id: entry.id,
      name: entry.name,
      category: entry.category,
      categoryKey: entry.categoryKey,
      heat: entry.heat,
      rank,
      rising: entry.rising,
      isNew: entry.isNew,
      videoFit: entry.videoFit,
      easyFit: entry.easyFit,
      regionCodes: entry.regionCodes,
      regionNames: entry.regionNames,
      primaryRegion: entry.primaryRegion,
      xUrl: entry.xUrl,
      hashtag: entry.hashtag,
      stats,
      series: entry.series,
      summary: insight.summary,
      why: insight.why,
      angles: insight.angles,
    };
  });
}

function makeEntryBase({ key, name, href, hashtag, categoryInfo, series, statsBase }) {
  return {
    key,
    name,
    category: categoryInfo.category,
    categoryKey: categoryInfo.categoryKey,
    videoFit: isVideoFit(name, categoryInfo.categoryKey),
    easyFit: isEasyFit(name, categoryInfo.categoryKey, hashtag),
    xUrl: href || `https://twitter.com/search?q=${encodeURIComponent(name)}`,
    hashtag: hashtag ?? (/^#/.test(name) ? name : null),
    series,
    stats: {
      ...statsBase,
      sentiment: detectSentiment(name),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Regional board                                                      */
/* ------------------------------------------------------------------ */

export function buildRegionalBoard(region, snapshots) {
  const ordered = [...(snapshots || [])].sort((a, b) => a.timestamp - b.timestamp);
  const latest = ordered[ordered.length - 1] || null;
  const board = {
    id: region.id,
    label: region.boardLabel || region.label,
    subtitle: `trends24.in ${region.boardLabel || region.label}榜`,
    latestAt: latest ? isoFromSeconds(latest.timestamp) : null,
    trends: [],
  };
  if (!latest) return board;

  const indexed = ordered.map((snap) => ({
    ts: snap.timestamp,
    map: new Map((snap.trends || []).map((t) => [normalizeKey(t.name), t])),
  }));
  const timeline = ordered.map((s) => s.timestamp);
  const newThreshold = timeline[Math.max(0, timeline.length - 2)];

  const entries = [];
  const seen = new Set();
  for (const currentTrend of latest.trends || []) {
    const key = normalizeKey(currentTrend.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const occurrences = [];
    for (const snap of indexed) {
      const hit = snap.map.get(key);
      if (hit) occurrences.push({ ts: snap.ts, ...hit });
    }
    if (!occurrences.length) continue;

    const series = occurrences.map((o) => ({
      t: isoFromSeconds(o.ts),
      rank: o.rank,
      count: o.count,
    }));
    const latestOcc = occurrences[occurrences.length - 1];
    const firstSeen = occurrences[0].ts;
    const lastSeen = occurrences[occurrences.length - 1].ts;
    const bestRank = occurrences.reduce((min, o) => Math.min(min, o.rank), Infinity);
    const growthPct = computeGrowth(series);
    const rankDelta = computeRankDelta(series);
    const event = determineEvent({
      appearances: occurrences.length,
      firstSeenSeconds: firstSeen,
      newThreshold,
      growthPct,
      rankDelta,
      bestRank,
    });
    const categoryInfo = categorize(currentTrend.name);
    const entry = makeEntryBase({
      key,
      name: currentTrend.name,
      href: latestOcc.href,
      hashtag: /^#/.test(currentTrend.name) ? currentTrend.name : null,
      categoryInfo,
      series,
      statsBase: {
        mentions: latestOcc.count,
        bestRank,
        regions: 1,
        growthPct,
        rankDelta,
        durationHours: Math.max(1, Math.round((lastSeen - firstSeen) / HOUR_SECONDS)),
        appearances: occurrences.length,
        event,
      },
    });
    entry.rising = isRising(event, growthPct, rankDelta);
    entry.isNew = event === '新上榜';
    entry.sourceRank = latestOcc.rank;
    entry.regionCodes = [region.code];
    entry.regionNames = [region.label];
    entry.primaryRegion = region.id;
    entries.push(entry);
  }

  board.trends = finalizeEntries(entries, { global: false });
  return board;
}

/* ------------------------------------------------------------------ */
/* Global board                                                        */
/* ------------------------------------------------------------------ */

/**
 * @param {Array<{region: object, snapshots: Array}>} regionResults
 */
export function buildGlobalBoard(regionResults) {
  const active = (regionResults || [])
    .filter((r) => r && r.snapshots && r.snapshots.length)
    .slice()
    .sort(
      (a, b) =>
        REGIONS.findIndex((r) => r.id === a.region.id) -
        REGIONS.findIndex((r) => r.id === b.region.id),
    );

  const board = {
    id: 'global',
    label: '全球',
    subtitle: `${active.length} 个地区合并`,
    latestAt: null,
    trends: [],
  };
  if (!active.length) return board;

  const indexedRegions = active.map((r, order) => ({
    region: r.region,
    order,
    snapshots: [...r.snapshots]
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((snap) => ({
        ts: snap.timestamp,
        map: new Map((snap.trends || []).map((t) => [normalizeKey(t.name), t])),
      })),
  }));

  const latestTs = Math.max(
    ...indexedRegions.map((ir) => ir.snapshots[ir.snapshots.length - 1].ts),
  );
  board.latestAt = isoFromSeconds(latestTs);

  // Distinct hourly buckets across all regions — the global "snapshot timeline".
  const bucketSet = new Set();
  for (const ir of indexedRegions) {
    for (const snap of ir.snapshots) {
      bucketSet.add(Math.floor(snap.ts / HOUR_SECONDS) * HOUR_SECONDS);
    }
  }
  const globalBuckets = [...bucketSet].sort((a, b) => a - b);
  const newBucketThreshold = globalBuckets[Math.max(0, globalBuckets.length - 2)];

  // Current (newest snapshot) occurrences, grouped by normalized key.
  const currentByKey = new Map();
  for (const ir of indexedRegions) {
    const latestSnap = ir.snapshots[ir.snapshots.length - 1];
    for (const trend of latestSnap.map.values()) {
      const key = normalizeKey(trend.name);
      if (!key) continue;
      let bucket = currentByKey.get(key);
      if (!bucket) {
        bucket = [];
        currentByKey.set(key, bucket);
      }
      bucket.push({
        region: ir.region,
        order: ir.order,
        ts: latestSnap.ts,
        trend,
      });
    }
  }

  const entries = [];
  for (const [key, current] of currentByKey) {
    // Display occurrence: latest snapshot, then region priority order.
    let display = current[0];
    for (const c of current) {
      if (
        c.ts > display.ts ||
        (c.ts === display.ts && c.order < display.order)
      ) {
        display = c;
      }
    }

    // Every occurrence of this trend across all regions/snapshots.
    const occurrences = [];
    for (const ir of indexedRegions) {
      for (const snap of ir.snapshots) {
        const hit = snap.map.get(key);
        if (hit) occurrences.push({ ts: snap.ts, ...hit });
      }
    }
    if (!occurrences.length) continue;

    // Merge series by hourly bucket: sum counts, best (min) rank.
    const buckets = new Map();
    for (const o of occurrences) {
      const bucketStart = Math.floor(o.ts / HOUR_SECONDS) * HOUR_SECONDS;
      let bucket = buckets.get(bucketStart);
      if (!bucket) {
        bucket = { count: null, rank: Infinity };
        buckets.set(bucketStart, bucket);
      }
      bucket.count = sumCounts(bucket.count, o.count);
      bucket.rank = Math.min(bucket.rank, o.rank);
    }
    const fullSeries = [...buckets.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([bucketStart, v]) => ({
        t: isoFromBucket(bucketStart),
        rank: v.rank,
        count: v.count,
      }));
    const series = fullSeries.slice(-MAX_SERIES_POINTS);

    // Current-region set (in region priority order) for regionCodes/names.
    const currentRegions = [];
    const seenRegionIds = new Set();
    for (const c of current) {
      if (seenRegionIds.has(c.region.id)) continue;
      seenRegionIds.add(c.region.id);
      currentRegions.push(c.region);
    }

    // mentions: sum of numeric current counts; null if none are numeric.
    let mentions = null;
    for (const c of current) mentions = sumCounts(mentions, c.trend.count);

    const bestRank = occurrences.reduce((min, o) => Math.min(min, o.rank), Infinity);
    const firstSeen = occurrences.reduce((min, o) => Math.min(min, o.ts), Infinity);
    const lastSeen = occurrences.reduce((max, o) => Math.max(max, o.ts), -Infinity);
    const growthPct = computeGrowth(series);
    const rankDelta = computeRankDelta(series);
    const appearances = occurrences.length;
    const firstSeenBucket = Math.floor(firstSeen / HOUR_SECONDS) * HOUR_SECONDS;
    const event = determineEvent({
      appearances,
      firstSeenSeconds: firstSeenBucket,
      newThreshold: newBucketThreshold,
      growthPct,
      rankDelta,
      bestRank,
    });

    const categoryInfo = categorize(display.trend.name);
    const sourceRank = current.reduce((min, c) => Math.min(min, c.trend.rank), Infinity);
    const entry = makeEntryBase({
      key,
      name: display.trend.name,
      href: display.trend.href,
      hashtag: /^#/.test(display.trend.name) ? display.trend.name : null,
      categoryInfo,
      series,
      statsBase: {
        mentions,
        bestRank,
        regions: currentRegions.length,
        growthPct,
        rankDelta,
        durationHours: Math.max(1, Math.round((lastSeen - firstSeen) / HOUR_SECONDS)),
        appearances,
        event,
      },
    });
    entry.rising = isRising(event, growthPct, rankDelta);
    entry.isNew = event === '新上榜';
    entry.sourceRank = sourceRank;
    entry.regionCodes = currentRegions.map((r) => r.code);
    entry.regionNames = currentRegions.map((r) => r.label);
    entry.primaryRegion = currentRegions[0].id;
    entries.push(entry);
  }

  board.trends = finalizeEntries(entries, { global: true });
  return board;
}

/* ------------------------------------------------------------------ */
/* All boards                                                          */
/* ------------------------------------------------------------------ */

/**
 * @param {Array<{region: object, snapshots: Array}>} regionResults — one per
 *   source region (failed regions have an empty snapshots array).
 * @param {object} [supplements] — optional supplementary sources.
 * @param {Record<string, Map<string, number>>} [supplements.getdaytrends] —
 *   per region id, a Map of normalized trend name → 24h tweet volume.
 * @returns {{ boards: Record<string, object>, dataTimestamp: string|null }}
 */
export function buildBoards(regionResults, supplements = {}) {
  const byId = new Map((regionResults || []).map((r) => [r.region.id, r]));
  const active = REGIONS.map((region) => byId.get(region.id)).filter(
    (r) => r && r.snapshots && r.snapshots.length,
  );

  const boards = {};
  boards.global = buildGlobalBoard(active);
  for (const region of REGIONS) {
    // The worldwide page feeds the global merge; it does not get its own board.
    if (!BOARD_REGION_IDS.includes(region.id)) continue;
    const r = byId.get(region.id);
    boards[region.id] = buildRegionalBoard(region, r?.snapshots || []);
  }

  const gdtMaps = supplements?.getdaytrends || {};
  const worldwideMap = gdtMaps.worldwide || null;
  for (const [boardId, board] of Object.entries(boards)) {
    // Volume enrichment happens after heat/sharePct are computed, so those
    // stay pure trends24.in 口径; only a null 讨论量 gets filled from
    // getdaytrends (24h tweet volume), always labeled via volumeSource.
    const volumeMap =
      boardId === 'global' ? worldwideMap : gdtMaps[boardId] || worldwideMap;
    enrichWithVolumes(board, volumeMap, boardId === 'global' ? gdtMaps : null);
  }

  let dataTimestamp = null;
  for (const r of active) {
    const latest = r.snapshots[r.snapshots.length - 1];
    const iso = isoFromSeconds(latest.timestamp);
    if (!dataTimestamp || iso > dataTimestamp) dataTimestamp = iso;
  }
  return { boards, dataTimestamp };
}

/**
 * Fill missing 讨论量 from a getdaytrends volume map and stamp the口径.
 * `fallbackMapsByRegion` (global board only) lets a trend fall back to its
 * primary region's getdaytrends page when it is not on the worldwide page.
 */
function enrichWithVolumes(board, volumeMap, fallbackMapsByRegion) {
  for (const trend of board.trends || []) {
    if (trend.stats.mentions != null) {
      trend.stats.volumeSource = 'trends24';
      continue;
    }
    const key = normalizeKey(trend.name);
    let volume = volumeMap?.get(key) ?? null;
    if (volume == null && fallbackMapsByRegion && trend.primaryRegion) {
      volume = fallbackMapsByRegion[trend.primaryRegion]?.get(key) ?? null;
    }
    if (volume != null) {
      trend.stats.mentions = volume;
      trend.stats.volumeSource = 'getdaytrends';
    } else {
      trend.stats.volumeSource = null;
    }
  }
}
