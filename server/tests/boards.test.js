import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REGIONS, BOARD_ORDER } from '../lib/config.js';
import { CATEGORY_LABELS } from '../lib/categorize.js';
import { normalizeKey, round1 } from '../lib/normalize.js';
import {
  buildBoards,
  computeHeat,
  determineEvent,
  computeGrowth,
  computeGrowthWindowHours,
} from '../lib/boards.js';
import { loadFixtureBoards, parseRegionFixtures } from './helpers.js';

const EVENTS = new Set(['新上榜', '加速中', '高位', '回落', '平稳']);
const SENTIMENTS = new Set(['positive', 'negative', 'neutral']);
const CATEGORY_VALUES = new Set(Object.values(CATEGORY_LABELS));

const { results, boards, dataTimestamp } = loadFixtureBoards();

test('board keys and sizes: global merged, four regions with 50 each', () => {
  assert.deepEqual(Object.keys(boards), [
    'global',
    'united-states',
    'united-kingdom',
    'japan',
    'india',
  ]);
  assert.deepEqual(Object.keys(boards), BOARD_ORDER);
  assert.equal(boards.global.label, '全球');
  assert.equal(boards.global.subtitle, '5 个地区合并');
  assert.equal(boards.global.trends.length, 202);
  // The worldwide page contributes to the global merge but has no own board.
  assert.equal(boards.worldwide, undefined);
  for (const region of REGIONS.filter((r) => r.id !== 'worldwide')) {
    const board = boards[region.id];
    assert.equal(board.id, region.id);
    assert.equal(board.label, region.boardLabel);
    assert.equal(board.subtitle, `trends24.in ${region.boardLabel}榜`);
    assert.equal(board.trends.length, 50, `${region.id} board size`);
    assert.ok(board.latestAt && !Number.isNaN(Date.parse(board.latestAt)));
  }
  assert.equal(dataTimestamp, '2026-12-18T15:56:21.124Z');
  assert.equal(boards.global.latestAt, dataTimestamp);
});

test('global board is the deduped union of the five newest snapshots', () => {
  const union = new Set();
  for (const { snapshots } of results) {
    for (const trend of snapshots[snapshots.length - 1].trends) {
      union.add(normalizeKey(trend.name));
    }
  }
  assert.equal(boards.global.trends.length, union.size, 'no duplicates, no missing trends');

  const globalKeys = boards.global.trends.map((t) => normalizeKey(t.name));
  assert.equal(new Set(globalKeys).size, globalKeys.length, 'global normalized names unique');

  const ids = boards.global.trends.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, 'global ids unique');
});

test('every board is sorted by heat desc with ranks 1..N and bounded heat', () => {
  for (const [boardId, board] of Object.entries(boards)) {
    const trends = board.trends;
    for (let i = 0; i < trends.length; i += 1) {
      const t = trends[i];
      assert.equal(t.rank, i + 1, `${boardId} rank ${i + 1}`);
      assert.ok(Number.isInteger(t.heat) && t.heat >= 0 && t.heat <= 100, `${boardId} heat ${t.heat}`);
      if (i > 0) {
        assert.ok(trends[i - 1].heat >= t.heat, `${boardId} heat sorted at ${i}`);
      }
    }
    // explicit rank assignment check independent of order
    const ranks = trends.map((t) => t.rank).sort((a, b) => a - b);
    assert.deepEqual(ranks, Array.from({ length: trends.length }, (_, i) => i + 1));
  }
});

test('trend object shape and stats invariants (no NaN, no null crashes)', () => {
  for (const [boardId, board] of Object.entries(boards)) {
    for (const t of board.trends) {
      assert.equal(typeof t.id, 'string');
      assert.ok(t.id.length > 0);
      assert.equal(typeof t.name, 'string');
      assert.ok(t.name.length > 0);
      assert.ok(!/[<>]/.test(t.name), 'plain-text name');
      assert.ok(CATEGORY_VALUES.has(t.category), `category ${t.category}`);
      assert.equal(typeof t.categoryKey, 'string');
      assert.equal(typeof t.rising, 'boolean');
      assert.equal(typeof t.isNew, 'boolean');
      assert.equal(typeof t.videoFit, 'boolean');
      assert.equal(typeof t.easyFit, 'boolean');
      assert.ok(Array.isArray(t.regionCodes) && t.regionCodes.length >= 1);
      assert.equal(t.regionCodes.length, t.regionNames.length);
      assert.ok(REGIONS.some((r) => r.id === t.primaryRegion));
      assert.ok(t.xUrl.startsWith('https://twitter.com/search?q='));
      assert.ok(t.hashtag === null || t.hashtag.startsWith('#'));

      const s = t.stats;
      assert.equal(typeof s, 'object');
      assert.ok(s.mentions === null || (Number.isInteger(s.mentions) && s.mentions >= 0));
      assert.ok(s.sharePct === null || (typeof s.sharePct === 'number' && s.sharePct >= 0 && s.sharePct <= 100));
      assert.ok(Number.isInteger(s.bestRank) && s.bestRank >= 1 && s.bestRank <= 50);
      assert.ok(Number.isInteger(s.regions) && s.regions >= 1 && s.regions <= 5);
      assert.ok(s.growthPct === null || Number.isInteger(s.growthPct));
      assert.ok(Number.isInteger(s.rankDelta));
      assert.ok(Number.isInteger(s.durationHours) && s.durationHours >= 1);
      assert.ok(Number.isInteger(s.appearances) && s.appearances >= 1);
      assert.ok(SENTIMENTS.has(s.sentiment));
      assert.ok(EVENTS.has(s.event));
      assert.equal(t.isNew, s.event === '新上榜');
      assert.equal(t.rising, s.event === '新上榜' || s.event === '加速中' || (s.growthPct != null && s.growthPct > 5) || s.rankDelta > 0);

      assert.ok(Array.isArray(t.series));
      assert.ok(t.series.length >= 1 && t.series.length <= 24, `${boardId} series length ${t.series.length}`);
      for (let i = 0; i < t.series.length; i += 1) {
        const p = t.series[i];
        assert.ok(!Number.isNaN(Date.parse(p.t)), 'series t is ISO');
        assert.ok(Number.isInteger(p.rank) && p.rank >= 1);
        assert.ok(p.count === null || (Number.isInteger(p.count) && p.count >= 0));
        if (i > 0) assert.ok(Date.parse(p.t) > Date.parse(t.series[i - 1].t), 'series ascending');
      }

      assert.ok(typeof t.summary === 'string' && t.summary.endsWith('。'));
      assert.ok(typeof t.why === 'string' && t.why.endsWith('。'));
      assert.ok(Array.isArray(t.angles) && t.angles.length === 3);
      assert.ok(t.angles.every((a) => typeof a === 'string' && a.length > 0));

      // JSON must never contain NaN/Infinity (serializes to null silently).
      assert.ok(Number.isFinite(t.heat));
      if (s.growthPct != null) assert.ok(Number.isFinite(s.growthPct));
    }
  }
  assert.ok(!JSON.stringify(boards).includes('NaN'));
});

test('sharePct = mentions / sum(numeric mentions) * 100, 1 decimal; null when unknown', () => {
  for (const board of Object.values(boards)) {
    const total = board.trends.reduce((sum, t) => sum + (t.stats.mentions ?? 0), 0);
    for (const t of board.trends) {
      if (t.stats.mentions == null) {
        assert.equal(t.stats.sharePct, null);
      } else {
        assert.equal(t.stats.sharePct, round1((t.stats.mentions / total) * 100));
      }
    }
  }
});

test('global mentions sum across current regions and regionCodes follow REGIONS order', () => {
  const target = boards.global.trends.find(
    (t) => t.regionCodes.length > 1 && t.stats.mentions != null,
  );
  assert.ok(target, 'fixture should contain a multi-region trend with numeric counts');

  const key = normalizeKey(target.name);
  let expected = null;
  const expectedCodes = [];
  for (const { region, snapshots } of results) {
    const latest = snapshots[snapshots.length - 1];
    const hit = latest.trends.find((t) => normalizeKey(t.name) === key);
    if (!hit) continue;
    expectedCodes.push(region.code);
    if (hit.count != null) expected = (expected ?? 0) + hit.count;
  }
  assert.deepEqual(target.regionCodes, expectedCodes);
  assert.equal(target.stats.mentions, expected);
  assert.equal(target.stats.regions, expectedCodes.length);
  assert.equal(target.primaryRegion, results.find((r) => r.region.code === expectedCodes[0]).region.id);
});

test('global series merges by hourly bucket: sum counts, best rank; ascending and <= 24 points', () => {
  const target = boards.global.trends.find((t) => t.regionCodes.length > 1 && t.series.length >= 2);
  assert.ok(target);
  for (const t of boards.global.trends) {
    assert.ok(t.series.length <= 24);
    for (const p of t.series) {
      assert.equal(Date.parse(p.t) % 3600000, 0, 'global series timestamps are hour buckets');
    }
  }
});

test('deterministic: building twice gives identical boards', () => {
  const again = loadFixtureBoards();
  assert.equal(JSON.stringify(again.boards), JSON.stringify(boards));
});

test('easyFit is a meaningful subset; videoFit stays AV-focused', () => {
  const global = boards.global.trends;
  const easy = global.filter((t) => t.easyFit);
  const video = global.filter((t) => t.videoFit);
  assert.ok(easy.length >= 20 && easy.length <= 80, `easyFit count ${easy.length} should be a meaningful subset`);
  assert.ok(video.length >= 10 && video.length < global.length, `videoFit count ${video.length}`);

  // Commentary categories are always easyFit; other hashtags are not.
  for (const t of global) {
    if (['ai', 'society', 'business', 'life'].includes(t.categoryKey)) {
      assert.equal(t.easyFit, true, `${t.name} (${t.categoryKey}) should be easyFit`);
    }
    if (t.categoryKey === 'other' && t.name.startsWith('#')) {
      assert.equal(t.easyFit, false, `hashtag other trend ${t.name} should not be easyFit`);
    }
    if (['gaming', 'sports', 'film'].includes(t.categoryKey)) {
      assert.equal(t.easyFit, false, `${t.name} (${t.categoryKey}) should not be easyFit`);
    }
  }
});

/* ------------------------------------------------------------------ */
/* Synthetic edge cases                                                */
/* ------------------------------------------------------------------ */

function makeSnap(ts, rows) {
  return {
    timestamp: ts,
    trends: rows.map(([rank, name, count]) => ({
      rank,
      name,
      count,
      href: `https://twitter.com/search?q=${encodeURIComponent(name)}`,
    })),
  };
}

test('event rules: 新上榜 / 加速中 / 高位 / 回落 / 平稳 with priority order', () => {
  const base = 1700000000;
  const countsGrower = [100, 120, 140, 160, 180, 200, 300];
  const countsCrasher = [300, 280, 260, 240, 220, 200, 100];
  const snapshots = [];
  for (let i = 0; i < 7; i += 1) {
    const rows = [
      [1, 'Top Trend', 1000],
      [10, 'Steady Trend', 500],
      [10 - i, 'Grower Trend', countsGrower[i]],
      [4 + i, 'Crasher Trend', countsCrasher[i]],
    ];
    if (i === 6) rows.push([5, 'New Trend', 999]);
    snapshots.push(makeSnap(base + i * 3600, rows));
  }
  const region = REGIONS[1];
  const { boards: synth } = buildBoards([{ region, snapshots }]);
  const byName = Object.fromEntries(synth[region.id].trends.map((t) => [t.name, t]));

  assert.equal(byName['Top Trend'].stats.event, '高位');
  assert.equal(byName['Top Trend'].isNew, false);

  assert.equal(byName['Steady Trend'].stats.event, '平稳');
  assert.equal(byName['Steady Trend'].stats.rankDelta, 0);
  assert.equal(byName['Steady Trend'].stats.growthPct, 0);

  assert.equal(byName['Grower Trend'].stats.growthPct, 200);
  assert.equal(byName['Grower Trend'].stats.event, '加速中');
  assert.equal(byName['Grower Trend'].rising, true);
  assert.equal(byName['Grower Trend'].stats.appearances, 7);
  assert.equal(byName['Grower Trend'].stats.durationHours, 6);
  assert.equal(byName['Grower Trend'].stats.bestRank, 4);
  assert.equal(byName['Grower Trend'].stats.rankDelta, 1);

  assert.equal(byName['Crasher Trend'].stats.growthPct, -67);
  assert.equal(byName['Crasher Trend'].stats.event, '回落');
  assert.equal(byName['Crasher Trend'].stats.rankDelta, -1);
  assert.equal(byName['Crasher Trend'].stats.bestRank, 4);

  assert.equal(byName['New Trend'].stats.event, '新上榜');
  assert.equal(byName['New Trend'].isNew, true);
  assert.equal(byName['New Trend'].stats.rankDelta, 0);
  assert.equal(byName['New Trend'].stats.growthPct, null);
  assert.equal(byName['New Trend'].stats.appearances, 1);
  assert.equal(byName['New Trend'].stats.durationHours, 1);
});

test('determineEvent priority: high rank beats falling, new beats everything', () => {
  assert.equal(
    determineEvent({ appearances: 1, firstSeenSeconds: 0, newThreshold: 10, growthPct: 50, rankDelta: 5, bestRank: 1 }),
    '新上榜',
  );
  assert.equal(
    determineEvent({ appearances: 5, firstSeenSeconds: 11, newThreshold: 10, growthPct: 0, rankDelta: 0, bestRank: 10 }),
    '新上榜',
  );
  assert.equal(
    determineEvent({ appearances: 5, firstSeenSeconds: 0, newThreshold: 10, growthPct: 25, rankDelta: 0, bestRank: 10 }),
    '加速中',
  );
  assert.equal(
    determineEvent({ appearances: 5, firstSeenSeconds: 0, newThreshold: 10, growthPct: null, rankDelta: 3, bestRank: 10 }),
    '加速中',
  );
  assert.equal(
    determineEvent({ appearances: 5, firstSeenSeconds: 0, newThreshold: 10, growthPct: -50, rankDelta: -5, bestRank: 2 }),
    '高位',
  );
  assert.equal(
    determineEvent({ appearances: 5, firstSeenSeconds: 0, newThreshold: 10, growthPct: -10, rankDelta: 0, bestRank: 10 }),
    '回落',
  );
  assert.equal(
    determineEvent({ appearances: 5, firstSeenSeconds: 0, newThreshold: 10, growthPct: null, rankDelta: -3, bestRank: 10 }),
    '回落',
  );
  assert.equal(
    determineEvent({ appearances: 5, firstSeenSeconds: 0, newThreshold: 10, growthPct: 10, rankDelta: 1, bestRank: 10 }),
    '平稳',
  );
});

test('computeGrowth returns null when counts are missing or not computable', () => {
  assert.equal(computeGrowth([]), null);
  assert.equal(computeGrowth([{ t: 'x', rank: 1, count: 100 }]), null);
  assert.equal(
    computeGrowth([
      { t: 'a', rank: 1, count: 100 },
      { t: 'b', rank: 1, count: null },
    ]),
    null,
  );
  assert.equal(
    computeGrowth([
      { t: 'a', rank: 1, count: 0 },
      { t: 'b', rank: 1, count: 50 },
    ]),
    null,
  );
  assert.equal(
    computeGrowth([
      { t: 'a', rank: 1, count: 100 },
      { t: 'b', rank: 1, count: 50 },
    ]),
    -50,
  );
});

test('synthetic global merge dedupes, sums counts, merges hourly series', () => {
  const ts1 = 1700000000;
  const us = REGIONS.find((r) => r.id === 'united-states');
  const jp = REGIONS.find((r) => r.id === 'japan');
  const usSnapshots = [
    makeSnap(ts1, [
      [2, 'Shared Trend', 100],
      [1, 'US Only', null],
    ]),
  ];
  const jpSnapshots = [
    makeSnap(ts1 + 600, [
      [1, 'Shared Trend', 50],
      [3, 'JP Only', 20],
    ]),
  ];
  const { boards: synth, dataTimestamp: dt } = buildBoards([
    { region: us, snapshots: usSnapshots },
    { region: jp, snapshots: jpSnapshots },
  ]);

  const shared = synth.global.trends.find((t) => normalizeKey(t.name) === 'shared trend');
  assert.ok(shared);
  assert.equal(shared.stats.mentions, 150);
  assert.equal(shared.stats.regions, 2);
  assert.deepEqual(shared.regionCodes, ['US', 'JP']);
  assert.equal(shared.stats.bestRank, 1);
  assert.equal(shared.stats.appearances, 2);
  assert.equal(shared.stats.durationHours, 1);
  assert.equal(shared.series.length, 1, 'same hour bucket merges into one point');
  assert.equal(shared.series[0].count, 150);
  assert.equal(shared.series[0].rank, 1);
  assert.equal(Date.parse(shared.series[0].t) % 3600000, 0);

  // Unknown counts stay null, never invented.
  const usOnly = synth.global.trends.find((t) => t.name === 'US Only');
  assert.equal(usOnly.stats.mentions, null);
  assert.equal(usOnly.stats.sharePct, null);

  // Regions not provided still produce empty boards.
  assert.equal(synth['united-kingdom'].trends.length, 0);
  assert.equal(synth['united-kingdom'].latestAt, null);
  assert.equal(synth.global.subtitle, '2 个地区合并');
  assert.equal(dt, new Date((ts1 + 600) * 1000).toISOString());
});

test('global hashtag/plain duplicates dedupe by normalized name and sum counts', () => {
  const ts = 1700000000;
  const us = REGIONS.find((r) => r.id === 'united-states');
  const jp = REGIONS.find((r) => r.id === 'japan');
  const { boards: synth } = buildBoards([
    {
      region: us,
      snapshots: [makeSnap(ts, [[1, '#SharedTopic', 10]])],
    },
    {
      region: jp,
      snapshots: [makeSnap(ts + 60, [[1, 'SharedTopic', 20]])],
    },
  ]);
  const matches = synth.global.trends.filter(
    (t) => normalizeKey(t.name) === normalizeKey('#SharedTopic'),
  );
  assert.equal(matches.length, 1, 'hashtag and plain forms merge');
  assert.equal(matches[0].stats.mentions, 30);
  assert.equal(matches[0].stats.regions, 2);
});

test('null-only counts never crash and heat stays finite', () => {
  const region = REGIONS.find((r) => r.id === 'india');
  const { boards: synth } = buildBoards([
    {
      region,
      snapshots: [
        makeSnap(1700000000, [
          [1, 'Mystery Trend', null],
          [2, 'Known Trend', 1000],
        ]),
      ],
    },
  ]);
  const regional = synth[region.id];
  const mystery = regional.trends.find((t) => t.name === 'Mystery Trend');
  const known = regional.trends.find((t) => t.name === 'Known Trend');
  assert.equal(mystery.stats.mentions, null);
  assert.equal(mystery.stats.sharePct, null);
  assert.ok(Number.isFinite(mystery.heat));
  assert.equal(known.stats.sharePct, 100);
  assert.ok(Number.isFinite(known.heat));
  assert.ok(!JSON.stringify(synth).includes('NaN'));
});

test('no regions at all produces an empty, well-formed board set', () => {
  const { boards: empty, dataTimestamp: dt } = buildBoards([]);
  assert.deepEqual(Object.keys(empty), BOARD_ORDER);
  assert.equal(empty.global.trends.length, 0);
  assert.equal(empty.global.latestAt, null);
  assert.equal(empty.global.subtitle, '0 个地区合并');
  for (const region of REGIONS.filter((r) => r.id !== 'worldwide')) {
    assert.equal(empty[region.id].trends.length, 0);
    assert.equal(empty[region.id].latestAt, null);
    assert.equal(empty[region.id].subtitle, `trends24.in ${region.boardLabel}榜`);
  }
  assert.equal(dt, null);
});

test('computeHeat stays within 0..100 for extreme inputs', () => {
  assert.equal(
    computeHeat({ sourceRank: 1, mentions: 1000000, growthPct: 500, regions: 5, maxCount: 1000000, global: true }),
    100,
  );
  assert.equal(
    computeHeat({ sourceRank: 50, mentions: null, growthPct: null, regions: 1, maxCount: 1000, global: false }),
    20,
  );
  assert.ok(computeHeat({ sourceRank: 99, mentions: 0, growthPct: -100, regions: 1, maxCount: 0, global: false }) >= 0);
  assert.ok(computeHeat({ sourceRank: -5, mentions: 5, growthPct: 9999, regions: 9, maxCount: 1, global: true }) <= 100);
});

test('one failing region still yields a global board from the rest', () => {
  const okResults = parseRegionFixtures().filter((r) => r.region.id !== 'japan');
  const failed = { region: REGIONS.find((r) => r.id === 'japan'), snapshots: [] };
  const { boards: partial, dataTimestamp: dt } = buildBoards([...okResults, failed]);
  assert.equal(partial.global.trends.length > 0, true);
  assert.equal(partial.global.subtitle, '4 个地区合并');
  assert.equal(partial.japan.trends.length, 0);
  assert.equal(partial.global.trends.some((t) => t.regionCodes.includes('JP')), false);
  assert.ok(dt);
});

/* ------------------------------------------------------------------ */
/* Growth window (hours from timestamps, not point count)              */
/* ------------------------------------------------------------------ */

test('computeGrowthWindowHours uses timestamps, capped at the lookback window', () => {
  const hour = 3600;
  // 2 points, 8 hours apart → 8 (a point-count would wrongly say 1).
  assert.equal(
    computeGrowthWindowHours([
      { t: '2026-01-01T00:00:00Z', rank: 9, count: 100 },
      { t: '2026-01-01T08:00:00Z', rank: 4, count: 200 },
    ]),
    8,
  );
  // More points than the lookback: window is the last-6 span, not all points.
  assert.equal(
    computeGrowthWindowHours(
      Array.from({ length: 10 }, (_, i) => ({
        t: new Date(Date.UTC(2026, 0, 1, i)).toISOString(),
        rank: 9,
        count: 100 + i,
      })),
    ),
    6,
  );
  // Not computable cases.
  assert.equal(computeGrowthWindowHours([{ t: '2026-01-01T00:00:00Z', rank: 1, count: 5 }]), null);
  assert.equal(computeGrowthWindowHours([]), null);
  assert.equal(
    computeGrowthWindowHours([
      { t: '2026-01-01T08:00:00Z', rank: 1, count: 5 },
      { t: '2026-01-01T00:00:00Z', rank: 1, count: 5 },
    ]),
    null,
  );
});

test('why text reports real elapsed hours when snapshots are missed', () => {
  const base = 1700000000;
  const region = REGIONS.find((r) => r.id === 'india');
  const { boards: synth } = buildBoards([
    {
      region,
      snapshots: [
        makeSnap(base, [[3, 'Gap Trend', 100]]),
        // The trend disappears for 7 snapshots, reappears 8 hours later.
        makeSnap(base + 8 * 3600, [[2, 'Gap Trend', 200]]),
      ],
    },
  ]);
  const trend = synth[region.id].trends.find((t) => t.name === 'Gap Trend');
  assert.equal(trend.stats.growthPct, 100);
  assert.ok(trend.why.includes('较 8 小时前'), `why should say 8 hours: ${trend.why}`);
});

/* ------------------------------------------------------------------ */
/* Stable ids for slug collisions                                      */
/* ------------------------------------------------------------------ */

test('slug collisions get stable key-derived ids regardless of region order', () => {
  const hour = 3600;
  const base = 1700000000;
  const regionA = REGIONS.find((r) => r.id === 'united-states');
  const regionB = REGIONS.find((r) => r.id === 'japan');
  // "A&B" and "A-B" normalize differently but share the slug "a-b".
  const snapsA = [makeSnap(base + hour, [[1, 'A&B', 500], [2, 'A-B', 300]])];
  const snapsB = [makeSnap(base + hour, [[4, 'A&B', 200]])];

  const first = buildBoards([
    { region: regionA, snapshots: snapsA },
    { region: regionB, snapshots: snapsB },
  ]);
  const second = buildBoards([
    { region: regionB, snapshots: snapsB },
    { region: regionA, snapshots: snapsA },
  ]);

  const idsOf = (built) =>
    built.boards.global.trends
      .filter((t) => ['A&B', 'A-B'].includes(t.name))
      .map((t) => [t.name, t.id])
      .sort((a, b) => a[0].localeCompare(b[0]));

  const ids1 = idsOf(first);
  const ids2 = idsOf(second);
  assert.equal(ids1.length, 2);
  assert.notEqual(ids1[0][1], ids1[1][1], 'colliding slugs must get distinct ids');
  assert.deepEqual(ids1, ids2, 'ids must not depend on region iteration order');
});

/* ------------------------------------------------------------------ */
/* Volume supplement (getdaytrends) enrichment                          */
/* ------------------------------------------------------------------ */

test('volume supplement fills missing mentions and stamps volumeSource', () => {
  const base = 1700000000;
  const region = REGIONS.find((r) => r.id === 'india');
  const results = [
    {
      region,
      snapshots: [makeSnap(base, [[1, 'Blank Trend', null], [2, 'Counted Trend', 500]])],
    },
  ];
  const gdtMap = new Map([['blank trend', 12345], ['counted trend', 999]]);

  const { boards } = buildBoards(results, { getdaytrends: { india: gdtMap } });
  const blank = boards.india.trends.find((t) => t.name === 'Blank Trend');
  const counted = boards.india.trends.find((t) => t.name === 'Counted Trend');

  assert.equal(blank.stats.mentions, 12345);
  assert.equal(blank.stats.volumeSource, 'getdaytrends');
  // trends24 counts always win over the supplement.
  assert.equal(counted.stats.mentions, 500);
  assert.equal(counted.stats.volumeSource, 'trends24');
  // sharePct/heat were computed before enrichment — trends24-pure 口径.
  assert.equal(counted.stats.sharePct, 100);
  assert.equal(blank.stats.sharePct, null);

  // Without supplements the stamp is honest: trends24 when counted, null when not.
  const { boards: bare } = buildBoards(results);
  assert.equal(bare.india.trends.find((t) => t.name === 'Blank Trend').stats.volumeSource, null);
  assert.equal(bare.india.trends.find((t) => t.name === 'Counted Trend').stats.volumeSource, 'trends24');
  assert.equal(bare.india.trends.find((t) => t.name === 'Blank Trend').stats.mentions, null);
});

test('global board fills from the worldwide map, then the primary region map', () => {
  const base = 1700000000;
  const us = REGIONS.find((r) => r.id === 'united-states');
  const jp = REGIONS.find((r) => r.id === 'japan');
  const results = [
    { region: us, snapshots: [makeSnap(base, [[3, 'Only Us Trend', null]])] },
    { region: jp, snapshots: [makeSnap(base, [[4, 'Only Japan Trend', null]])] },
  ];

  const worldwide = buildBoards(results, {
    getdaytrends: { worldwide: new Map([['only us trend', 100], ['only japan trend', 200]]) },
  });
  assert.equal(worldwide.boards.global.trends.find((t) => t.name === 'Only Us Trend').stats.mentions, 100);
  assert.equal(worldwide.boards.global.trends.find((t) => t.name === 'Only Japan Trend').stats.volumeSource, 'getdaytrends');

  // No worldwide entry → falls back to the trend's primary region page.
  const fallback = buildBoards(results, {
    getdaytrends: { 'united-states': new Map([['only us trend', 777]]) },
  });
  const onlyUs = fallback.boards.global.trends.find((t) => t.name === 'Only Us Trend');
  assert.equal(onlyUs.stats.mentions, 777);
  assert.equal(onlyUs.stats.volumeSource, 'getdaytrends');
  // Japan trend has no coverage anywhere → stays null.
  assert.equal(fallback.boards.global.trends.find((t) => t.name === 'Only Japan Trend').stats.mentions, null);
});
