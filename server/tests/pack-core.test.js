/**
 * Frontend pure-logic tests (public/pack-core.js).
 *
 * pack-core.js holds the escaping, formatting, positioning-match and topic
 * pack generation logic extracted from app.js — no DOM/localStorage usage, so
 * node:test can import it directly. A regression here means wrong rankings or
 * broken copy in the UI, so it is covered like server code.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
  esc,
  fmtMentions,
  fmtPct,
  growthWindowHours,
  matchPositioning,
  matchScore,
  getPositioningLine,
  getAngles,
  buildPack,
} = await import('../../public/pack-core.js');

const DEFAULT_TAGS = ['AI 工具实测', 'Agent 搭建', '出海', '开源'];

function makeTrend(overrides = {}) {
  return {
    id: 'seedance-2-6',
    name: 'Seedance 2.6',
    category: 'AI 科技',
    categoryKey: 'ai',
    heat: 92,
    rank: 3,
    regionCodes: ['US', 'IN'],
    regionNames: ['美国', '印度'],
    hashtag: null,
    stats: {
      mentions: 63240,
      sharePct: 4.2,
      bestRank: 2,
      regions: 2,
      growthPct: 18,
      rankDelta: 3,
      durationHours: 6,
      appearances: 6,
      sentiment: 'neutral',
      event: '加速中',
    },
    series: [
      { t: '2026-12-18T08:00:00Z', rank: 9, count: 12000 },
      { t: '2026-12-18T14:00:00Z', rank: 2, count: 63240 },
    ],
    summary: 'AI 话题正在起量，适合做实测/对比。',
    why: '过去 24 小时在 2 个地区上榜，最高第 2。',
    angles: ['实测：Seedance 2.6 到底能做什么', '对比：Seedance 2.6 vs 现有方案', '观点：Seedance 2.6 爆了'],
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/* esc / formatting                                                     */
/* ------------------------------------------------------------------ */

test('esc escapes every HTML-significant character (XSS guard)', () => {
  assert.equal(esc('<script>"x"&\'y\'</script>'), '&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
});

test('fmtMentions formats 亿/万/plain and never invents for null', () => {
  assert.equal(fmtMentions(63240), '6.3万');
  assert.equal(fmtMentions(123456789), '1.2亿');
  assert.equal(fmtMentions(950), '950');
  assert.equal(fmtMentions(10000), '1万');
  assert.equal(fmtMentions(null), '—');
  assert.equal(fmtMentions(undefined), '—');
});

test('fmtPct signs positive values and leaves negatives/neutral plain', () => {
  assert.equal(fmtPct(18), '+18%');
  assert.equal(fmtPct(-10), '-10%');
  assert.equal(fmtPct(0), '0%');
  assert.equal(fmtPct(null), '—');
});

/* ------------------------------------------------------------------ */
/* Growth window: hours, not point counts                               */
/* ------------------------------------------------------------------ */

test('growthWindowHours derives real elapsed hours (missed snapshots safe)', () => {
  // Two points, 23 hours apart → 23, although the point count is 1.
  assert.equal(
    growthWindowHours([
      { t: '2026-12-18T00:00:00Z', rank: 9, count: 100 },
      { t: '2026-12-18T23:00:00Z', rank: 4, count: 150 },
    ]),
    23,
  );
  // Window is capped at the 6-point lookback like the server rule.
  assert.equal(
    growthWindowHours(
      Array.from({ length: 10 }, (_, i) => ({
        t: new Date(Date.UTC(2026, 11, 18, i)).toISOString(),
        rank: 9,
        count: 100 + i,
      })),
    ),
    6,
  );
  assert.equal(growthWindowHours([]), null);
  assert.equal(growthWindowHours([{ t: '2026-12-18T00:00:00Z', count: 1 }]), null);
});

test('buildPack copy uses real hours, never a point count', () => {
  const trend = makeTrend({
    series: [
      { t: '2026-12-18T00:00:00Z', rank: 9, count: 12000 },
      { t: '2026-12-18T23:00:00Z', rank: 2, count: 63240 },
    ],
  });
  const pack = buildPack(trend, DEFAULT_TAGS);
  const everything = pack.shorts.join('\n') + pack.long.text + pack.video.text;
  assert.ok(everything.includes('较 23 小时前'), 'pack must say 23 hours');
  assert.ok(!everything.includes('较 1 小时前'), 'pack must not treat points as hours');
});

/* ------------------------------------------------------------------ */
/* Positioning matching                                                 */
/* ------------------------------------------------------------------ */

test('matchPositioning matches AI trends for AI/Agent tags and cross-region for 出海', () => {
  const trend = makeTrend();
  assert.deepEqual(matchPositioning(trend, DEFAULT_TAGS), ['AI 工具实测', 'Agent 搭建', '出海']);

  const singleRegion = makeTrend({ regionCodes: ['US'], regionNames: ['美国'], stats: { ...makeTrend().stats, regions: 1 } });
  assert.deepEqual(matchPositioning(singleRegion, DEFAULT_TAGS), ['AI 工具实测', 'Agent 搭建']);
});

test('matchPositioning supports custom tags via substring and returns [] otherwise', () => {
  const trend = makeTrend({ name: '独立开发周报', category: '其他', categoryKey: 'other', regionCodes: ['US'], regionNames: ['美国'], stats: { ...makeTrend().stats, regions: 1 } });
  assert.deepEqual(matchPositioning(trend, ['独立开发']), ['独立开发']);
  assert.deepEqual(matchPositioning(trend, DEFAULT_TAGS), []);
  assert.deepEqual(matchPositioning(trend, []), []);
});

test('matchScore weights built-in tags higher than custom ones', () => {
  const trend = makeTrend();
  assert.equal(matchScore(trend, DEFAULT_TAGS), 2 + 2 + 1); // AI + Agent + 出海
  const plain = makeTrend({ name: 'random thing', category: '其他', categoryKey: 'other', regionCodes: ['US'], regionNames: ['美国'], stats: { ...makeTrend().stats, regions: 1 } });
  assert.equal(matchScore(plain, ['random']), 1);
  assert.equal(matchScore(plain, []), 0);
});

test('getPositioningLine explains cross-region and weak matches differently', () => {
  const cross = getPositioningLine(makeTrend(), DEFAULT_TAGS);
  assert.ok(cross.includes('「出海」'));
  assert.ok(cross.includes('2 个地区'));

  const weak = getPositioningLine(makeTrend({ name: 'random thing', category: '其他', categoryKey: 'other', regionCodes: ['US'], regionNames: ['美国'], stats: { ...makeTrend().stats, regions: 1 } }), DEFAULT_TAGS);
  assert.ok(weak.includes('直接关联较弱'));
});

/* ------------------------------------------------------------------ */
/* Angles and pack generation                                           */
/* ------------------------------------------------------------------ */

test('getAngles puts positioning-specific angles first, dedupes, caps at 3', () => {
  const angles = getAngles(makeTrend(), DEFAULT_TAGS);
  assert.equal(angles.length, 3);
  assert.ok(angles[0].startsWith('实测：'));
  assert.ok(angles.every((a) => a.includes('Seedance 2.6')));

  // No tags and no server angles → fallback trio, still 3 items.
  const fallback = getAngles(makeTrend({ angles: [] }), []);
  assert.equal(fallback.length, 3);
  assert.ok(fallback[0].startsWith('拆解：'));
});

test('buildPack produces 6 shorts + long outline + 55s video script', () => {
  const pack = buildPack(makeTrend(), DEFAULT_TAGS);
  assert.equal(pack.shorts.length, 6);
  assert.ok(pack.shorts.every((s) => s.length > 20));
  // Real numbers from the snapshot only — no invented counts.
  assert.ok(pack.shorts.some((s) => s.includes('6.3万')));
  assert.ok(pack.shorts.some((s) => s.includes('第 2 位')));
  // Long-form sections.
  for (const section of ['引子', '01 发生了什么', '02 为什么是现在', '03 三个值得做的角度', '04 风险与边界', '结尾']) {
    assert.ok(pack.long.text.includes(section), `long text missing "${section}"`);
  }
  assert.ok(pack.long.title.includes('Seedance 2.6'));
  // Video script time codes.
  for (const section of ['0–3 秒', '3–10 秒', '10–30 秒', '30–45 秒', '45–55 秒']) {
    assert.ok(pack.video.text.includes(section), `video script missing "${section}"`);
  }
});

test('buildPack stays honest when numbers are unknown', () => {
  const trend = makeTrend({
    rank: null,
    regionCodes: [],
    regionNames: [],
    hashtag: null,
    stats: {
      ...makeTrend().stats,
      mentions: null,
      sharePct: null,
      bestRank: null,
      regions: null,
      growthPct: null,
      rankDelta: 0,
      durationHours: null,
    },
    series: [{ t: '2026-12-18T08:00:00Z', rank: 9, count: null }],
  });
  const pack = buildPack(trend, []);
  const everything = pack.shorts.join('\n') + pack.long.text + pack.video.text;
  assert.ok(!everything.includes('未计数'), 'no raw placeholders leak into copy');
  assert.ok(!/\bNaN\b/.test(everything), 'no NaN in copy');
  assert.ok(everything.includes('正在 X 趋势榜上被讨论'), 'falls back to neutral wording');
});
