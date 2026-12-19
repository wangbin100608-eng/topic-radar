import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTrends24,
  parseTweetCount,
  latestSnapshot,
} from '../lib/parse-trends24.js';
import { REGIONS } from '../lib/config.js';
import { readFixture, REGION_FILES } from './helpers.js';

test('parseTweetCount handles numeric, blank, suffixed and invalid values', () => {
  assert.equal(parseTweetCount('33999'), 33999);
  assert.equal(parseTweetCount('1,234'), 1234);
  assert.equal(parseTweetCount('12K'), 12000);
  assert.equal(parseTweetCount('1.5M'), 1500000);
  assert.equal(parseTweetCount(''), null);
  assert.equal(parseTweetCount('   '), null);
  assert.equal(parseTweetCount(null), null);
  assert.equal(parseTweetCount(undefined), null);
  assert.equal(parseTweetCount('n/a'), null);
});

for (const region of REGIONS) {
  test(`${region.id}: 24 snapshots, 50 trends in newest snapshot, ascending time`, () => {
    const html = readFixture(REGION_FILES[region.id]);
    const { snapshots } = parseTrends24(html);
    assert.equal(snapshots.length, 24, 'snapshot count');
    assert.ok(
      snapshots.every((s, i) => i === 0 || s.timestamp > snapshots[i - 1].timestamp),
      'snapshots ascending by timestamp',
    );

    const latest = latestSnapshot(snapshots);
    assert.equal(latest.trends.length, 50, 'newest snapshot has 50 trends');

    for (const snap of snapshots) {
      assert.ok(snap.trends.length > 0 && snap.trends.length <= 50, '1..50 trends per snapshot');
      assert.ok(Number.isFinite(snap.timestamp) && snap.timestamp > 0);
      const ranks = snap.trends.map((t) => t.rank);
      assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), 'ranks ascending in snapshot');
      for (const trend of snap.trends) {
        assert.equal(typeof trend.name, 'string');
        assert.ok(trend.name.length > 0, 'name not empty');
        assert.ok(!/[<>]/.test(trend.name), `no HTML in name: ${trend.name}`);
        assert.ok(trend.count === null || Number.isInteger(trend.count), 'count integer or null');
        assert.ok(trend.count === null || trend.count >= 0, 'count non-negative');
        assert.ok(
          trend.href.startsWith('https://twitter.com/search?q='),
          `x link: ${trend.href}`,
        );
        assert.ok(Number.isInteger(trend.rank) && trend.rank >= 1);
      }
    }
  });

  test(`${region.id}: blank data-count becomes null (never invented)`, () => {
    const { snapshots } = parseTrends24(readFixture(REGION_FILES[region.id]));
    const all = snapshots.flatMap((s) => s.trends);
    const nulls = all.filter((t) => t.count === null);
    const numerics = all.filter((t) => t.count !== null);
    assert.ok(nulls.length > 0, 'fixture contains blank counts');
    assert.ok(numerics.length > 0, 'fixture contains numeric counts');
    // Every count in the parsed output is either null or a real number.
    assert.ok(all.every((t) => t.count === null || (Number.isFinite(t.count) && t.count > 0)));
  });
}

test('regex parser decodes entities, strips tags, reads quoted and unquoted data-count', () => {
  const html = `
    <div class=list-container>
      <h3 class=title data-timestamp=1700000000.5>Fri</h3>
      <ol class=trend-card__list>
        <li><span class=trend-name><a href="https://twitter.com/search?q=A%20%26%20B" class=trend-link>A &amp; B</a><span class=tweet-count data-count="">x</span></span></li>
        <li><span class=trend-name><a href=https://twitter.com/search?q=C class=trend-link><b>C</b> &lt;3</a><span class=tweet-count data-count="1,234">1.2K</span></span></li>
        <li><span class=trend-name><a href="https://twitter.com/search?q=%23D" class=trend-link>#D</a><span class=tweet-count data-count=77>77</span></span></li>
      </ol>
    </div>`;
  const { snapshots } = parseTrends24(html);
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].timestamp, 1700000000.5);
  const [a, b, c] = snapshots[0].trends;
  assert.equal(a.name, 'A & B');
  assert.equal(a.count, null);
  assert.equal(b.name, 'C <3');
  assert.equal(b.count, 1234);
  assert.equal(b.href, 'https://twitter.com/search?q=C');
  assert.equal(c.name, '#D');
  assert.equal(c.count, 77);
  assert.deepEqual(
    snapshots[0].trends.map((t) => t.rank),
    [1, 2, 3],
  );
});

test('known trend names from the fixtures parse correctly', () => {
  const us = parseTrends24(readFixture(REGION_FILES['united-states'])).snapshots;
  const latestUS = latestSnapshot(us).trends.map((t) => t.name);
  for (const name of ['Good Friday', 'Richard Allen', 'RED Friday', 'Miyamoto', '#FridayVibes', 'Happy Birthday Mike']) {
    assert.ok(latestUS.includes(name), `US fixture should contain ${name}`);
  }

  const jp = parseTrends24(readFixture(REGION_FILES.japan)).snapshots;
  const namesJP = jp.flatMap((s) => s.trends.map((t) => t.name));
  assert.ok(namesJP.some((n) => n.includes('地震')), 'JP fixture contains 地震 trends');

  const uk = parseTrends24(readFixture(REGION_FILES['united-kingdom'])).snapshots;
  const namesUK = uk.flatMap((s) => s.trends.map((t) => t.name));
  for (const name of ['House of Lords', 'Burnham', 'Epstein', 'Aldi', 'Senate', 'Commons', 'Labour', '#noncetax']) {
    assert.ok(namesUK.includes(name), `UK fixture should contain ${name}`);
  }
});

test('parsing garbage HTML returns no snapshots instead of throwing', () => {
  assert.deepEqual(parseTrends24('').snapshots, []);
  assert.deepEqual(parseTrends24('<html><body>no trends here</body></html>').snapshots, []);
  assert.deepEqual(parseTrends24('<div class=list-container></div>').snapshots, []);
  assert.equal(latestSnapshot([]), null);
});
