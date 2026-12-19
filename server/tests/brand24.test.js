import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBrand24, buildBrand24Source } from '../lib/parse-brand24.js';
import { BRAND24_METRICS } from '../lib/brand24-metrics.js';
import { readFixture } from './helpers.js';

const parsed = parseBrand24(readFixture('brand24.html'));

test('brand24 page metadata is extracted', () => {
  assert.equal(parsed.title, 'Try the AI-powered X (Twitter) Monitoring Tool | Brand24');
  assert.equal(parsed.h1, 'Try a Powerful X (Twitter) Monitoring Tool!');
  assert.match(parsed.description, /Analyze your brand with an AI-powered X \(Twitter\) monitoring tool/);
});

test('brand24 stats: 25M+ sources, 867M posts, 4000+ brands, 12+ filters, 30-day history', () => {
  assert.deepEqual(
    parsed.stats.map((s) => s.value),
    ['25,000,000+', '867M', '4,000+', '12+', '30'],
  );
  assert.deepEqual(
    parsed.stats.map((s) => s.raw),
    [
      '25,000,000+ sources',
      '867 million posts',
      '4000+ Brands',
      '12+ powerful filters',
      '30-day historical data',
    ],
  );
  assert.ok(parsed.stats.every((s) => s.label && s.value && s.raw));
});

test('brand24 features include the page headings confirmed on the page', () => {
  for (const feature of [
    'Real-time alerts',
    '12+ filters',
    'Topic Analysis',
    'Hot Hours',
    'The Influencer Tab',
    'AI Summaries',
    'Events Detection',
    'Hashtag sentiment analysis',
  ]) {
    assert.ok(parsed.features.includes(feature), `feature ${feature}`);
  }
  assert.ok(parsed.features.length >= 10);
});

test('12 curated metrics with exact usedHere flags and Chinese definitions', () => {
  assert.equal(parsed.metrics.length, 12);
  assert.deepEqual(
    parsed.metrics.map((m) => m.id),
    [
      'mention_volume',
      'sentiment',
      'estimated_reach',
      'engagement',
      'share_of_voice',
      'hashtags',
      'topic_analysis',
      'hot_hours',
      'ai_summaries',
      'events_detection',
      'influencer_tab',
      'influence_score',
    ],
  );
  const expectedUsed = {
    mention_volume: true,
    sentiment: true,
    estimated_reach: false,
    engagement: false,
    share_of_voice: true,
    hashtags: true,
    topic_analysis: true,
    hot_hours: true,
    ai_summaries: true,
    events_detection: true,
    influencer_tab: false,
    influence_score: false,
  };
  for (const metric of parsed.metrics) {
    assert.equal(metric.usedHere, expectedUsed[metric.id], `${metric.id} usedHere`);
    assert.ok(metric.name, `${metric.id} name`);
    assert.ok(metric.zh, `${metric.id} zh`);
    assert.ok(metric.definition && metric.definition.length > 5, `${metric.id} definition`);
    assert.ok(metric.how && metric.how.length > 5, `${metric.id} how`);
  }
  assert.equal(BRAND24_METRICS.length, 12);
  assert.equal(parsed.metrics.find((m) => m.id === 'mention_volume').how, '取 trends24.in 快照的 tweet-count；跨区合并时求和。');
});

test('all 12 metric names are confirmed present in the fetched page', () => {
  assert.equal(Object.keys(parsed.metricPresence).length, 12);
  for (const [id, found] of Object.entries(parsed.metricPresence)) {
    assert.equal(found, true, `${id} should be found on the page`);
  }
});

test('brand24 source is explicitly metric-framework (not a live mention API)', () => {
  const source = buildBrand24Source(parsed, { latencyMs: 42 });
  assert.equal(source.ok, true);
  assert.equal(source.mode, 'metric-framework');
  assert.equal(source.label, 'Brand24');
  assert.equal(source.url, 'https://brand24.com/twitter-monitoring/');
  assert.equal(source.error, null);
  assert.equal(source.latencyMs, 42);
  assert.equal(source.metrics.length, 12);
  assert.equal(source.stats.length, 5);
  assert.ok(source.features.length > 0);

  const failed = buildBrand24Source(null, { latencyMs: 12000, error: 'timeout' });
  assert.equal(failed.ok, false);
  assert.equal(failed.mode, 'metric-framework');
  assert.equal(failed.error, 'timeout');
  assert.deepEqual(failed.stats, []);
  assert.equal(failed.metrics.length, 12);
});

test('brand24 parser tolerates garbage HTML', () => {
  const empty = parseBrand24('<html><body>nothing</body></html>');
  assert.equal(empty.title, null);
  assert.equal(empty.h1, null);
  assert.equal(empty.description, null);
  assert.deepEqual(empty.stats, []);
  assert.deepEqual(empty.features, []);
  assert.ok(Object.values(empty.metricPresence).every((v) => v === false));
});
