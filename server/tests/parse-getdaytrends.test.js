/**
 * Supplementary source parser tests: getdaytrends.com (volume supplement)
 * and globaltrendradar.com (source catalog).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(here, '..', 'fixtures');

const { parseGetDayTrends, parseDayVolume } = await import('../lib/parse-getdaytrends.js');
const { parseGlobalTrendRadar } = await import('../lib/parse-globaltrendradar.js');

const gdtHtml = await readFile(path.join(fixturesDir, 'getdaytrends.html'), 'utf8');
const gtrHtml = await readFile(path.join(fixturesDir, 'globaltrendradar.html'), 'utf8');

/* ---------------- getdaytrends ---------------- */

test('parseDayVolume handles decimal K/M, comma groups and missing values', () => {
  assert.equal(parseDayVolume('16.6K tweets'), 16600);
  assert.equal(parseDayVolume('245.3K tweets'), 245300);
  assert.equal(parseDayVolume('1.2M tweets'), 1200000);
  assert.equal(parseDayVolume('9,500 tweets'), 9500);
  assert.equal(parseDayVolume('429.0K tweets'), 429000);
  assert.equal(parseDayVolume('950 tweets'), 950);
  assert.equal(parseDayVolume(''), null);
  assert.equal(parseDayVolume('no number here'), null);
  assert.equal(parseDayVolume(null), null);
});

test('parseGetDayTrends extracts ranked trends with volumes in page order', () => {
  const { trends } = parseGetDayTrends(gdtHtml);
  assert.equal(trends.length, 14);
  assert.equal(trends[0].name, '#SixTONESANN');
  assert.equal(trends[0].volume, 16600);
  assert.equal(trends[0].rank, 1);
  // Ranks are document order, 1-based.
  assert.deepEqual(trends.map((t) => t.rank), Array.from({ length: 14 }, (_, i) => i + 1));
  const newcastle = trends.find((t) => t.name === 'Newcastle');
  assert.equal(newcastle.volume, 19100);
  // M-suffix and comma formats.
  assert.equal(trends.find((t) => t.name === 'Chase').volume, 1200000);
  assert.equal(trends.find((t) => t.name === 'Comma Count').volume, 9500);
  // Missing volume stays null — never invented.
  assert.equal(trends.find((t) => t.name === 'Caturday').volume, null);
  assert.equal(trends.find((t) => t.name === 'ゆごじゅり').volume, null);
  // Entities decoded in display names.
  assert.equal(trends.find((t) => t.name === 'México').volume, 197200);
});

test('parseGetDayTrends ignores nav anchors and dedupes View-details anchors', () => {
  const { trends } = parseGetDayTrends(gdtHtml);
  const names = trends.map((t) => t.name);
  // Navigation/UI anchors never become trends.
  assert.ok(!names.includes('Earlier trends'));
  assert.ok(!names.includes('23h'));
  assert.ok(!names.includes('Now'));
  assert.ok(!names.includes('See All 50'));
  assert.ok(!names.includes('Browse All'));
  assert.ok(!names.includes('View details'));
  assert.ok(!names.includes('Learn more about Twitter trends'));
  // Each trend appears exactly once even though the fixture duplicates the
  // #SixTONESANN and Newcastle URLs as View-details anchors.
  assert.equal(names.filter((n) => n === '#SixTONESANN').length, 1);
  assert.equal(names.filter((n) => n === 'Newcastle').length, 1);
});

test('parseGetDayTrends tolerates garbage HTML', () => {
  assert.deepEqual(parseGetDayTrends('').trends, []);
  assert.deepEqual(parseGetDayTrends('<p>not a trends page</p>').trends, []);
  assert.deepEqual(parseGetDayTrends('<a href="/trend/">no text</a>').trends, []);
});

/* ---------------- globaltrendradar ---------------- */

test('parseGlobalTrendRadar extracts regions, codes, tools, descriptions and tags', () => {
  const { regions } = parseGlobalTrendRadar(gtrHtml);
  assert.equal(regions.length, 2);
  assert.equal(regions[0].code, 'GL');
  assert.equal(regions[0].name, 'GLOBAL · 全球');
  assert.equal(regions[1].code, 'CN');
  assert.equal(regions[1].name, 'CHINA · 中国');

  const tools0 = regions[0].tools;
  assert.equal(tools0.length, 3);
  assert.equal(tools0[0].name, 'GitHub Trending');
  assert.equal(tools0[0].description, '开源项目、AI 框架和开发趋势。');
  assert.deepEqual(tools0[0].tags, ['AI', '热点']);
  assert.equal(tools0[1].name, 'X Trends');
  assert.deepEqual(tools0[1].tags, ['社交', '热点']);

  assert.equal(regions[1].tools.length, 2);
  assert.equal(regions[1].tools[0].name, '微博热搜');
  assert.equal(regions[1].tools[0].description, '中文娱乐、公共话题和消费讨论的高频热点榜。');
});

test('parseGlobalTrendRadar tolerates garbage and empty sections', () => {
  assert.deepEqual(parseGlobalTrendRadar('').regions, []);
  assert.deepEqual(parseGlobalTrendRadar('<p>no headings</p>').regions, []);
  const { regions } = parseGlobalTrendRadar('<h2>GLOBAL · 全球</h2><p>no tools here</p>');
  assert.equal(regions.length, 1);
  assert.equal(regions[0].tools.length, 0);
});
