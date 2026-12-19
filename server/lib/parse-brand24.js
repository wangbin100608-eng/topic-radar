/**
 * brand24.com/twitter-monitoring/ parser.
 *
 * This page is a *metric framework* source: we extract its title, h1, meta
 * description, marketing stats and feature/metric names. It is NOT a live
 * mention API — the dashboard labels it `mode: "metric-framework"`.
 */
import {
  decodeEntities,
  collapseWhitespace,
  stripTags,
  visibleText,
  readAttribute,
} from './html.js';
import { BRAND24_METRICS, METRIC_PRESENCE_RULES } from './brand24-metrics.js';

function readMeta(html, name) {
  const tags = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  for (const tag of tags) {
    const key = readAttribute(tag, 'name') ?? readAttribute(tag, 'property');
    if (key && key.toLowerCase() === name.toLowerCase()) {
      const content = readAttribute(tag, 'content');
      if (content != null) return collapseWhitespace(content);
    }
  }
  return null;
}

function readTitle(html) {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? collapseWhitespace(decodeEntities(m[1])) : null;
}

function readH1(html) {
  const m = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  return m ? stripTags(m[1]) : null;
}

/**
 * Stats are only emitted when the exact marketing claim exists on the page.
 * Value formatting is normalized; `raw` is the phrase as published.
 */
function extractStats(text) {
  const stats = [];
  if (/25,000,000\+\s*sources/i.test(text)) {
    stats.push({ value: '25,000,000+', label: '可监测信源', raw: '25,000,000+ sources' });
  }
  if (/867\s*million\s*posts/i.test(text)) {
    stats.push({ value: '867M', label: 'X 日发帖量', raw: '867 million posts' });
  }
  if (/4000\+\s*brands/i.test(text)) {
    stats.push({ value: '4,000+', label: '品牌使用', raw: '4000+ Brands' });
  }
  if (/12\+\s*powerful\s*filters/i.test(text)) {
    stats.push({ value: '12+', label: '过滤器', raw: '12+ powerful filters' });
  }
  if (/30-day\s*historical\s*data/i.test(text)) {
    stats.push({ value: '30', label: '历史数据天数', raw: '30-day historical data' });
  }
  return stats;
}

const FEATURE_CANDIDATES = [
  { name: 'Real-time alerts', re: /real-time alerts/i },
  { name: '12+ filters', re: /12\+ powerful filters/i },
  { name: 'Mention volume', re: /mention volume/i },
  { name: 'Sentiment analysis', re: /sentiment analysis/i },
  { name: 'Estimated reach', re: /estimated reach/i },
  { name: 'Engagement', re: /engagement/i },
  { name: 'Share of voice', re: /share of voice/i },
  { name: 'Track all mentions containing hashtags', re: /track all mentions containing hashtags/i },
  { name: 'Hashtag sentiment analysis', re: /check hashtag[’']s sentiment analysis/i },
  { name: 'Topic Analysis', re: /topic analysis/i },
  { name: 'Hot Hours', re: /hot hours/i },
  { name: 'Emoji Analysis', re: /emoji analysis/i },
  { name: 'The Influencer Tab', re: /the influencer tab/i },
  { name: 'AI Summaries', re: /ai summaries/i },
  { name: 'Events Detection', re: /events detection/i },
  { name: 'Brand Assistant', re: /brand assistant/i },
  { name: 'E-mail, Slack, and Teams notifications', re: /e-mail, slack, and teams notifications/i },
  { name: '30-day historical data', re: /30-day historical data/i },
  { name: 'Compare accounts and spot gaps', re: /compare accounts and spot gaps/i },
  { name: "Protect your brand's reputation", re: /protect your brand[’']s reputation/i },
];

function extractFeatures(text) {
  return FEATURE_CANDIDATES.filter((f) => f.re.test(text)).map((f) => f.name);
}

export function detectMetricPresence(text) {
  const presence = {};
  for (const [id, re] of Object.entries(METRIC_PRESENCE_RULES)) {
    presence[id] = re.test(text);
  }
  return presence;
}

/**
 * @param {string} html
 * @returns {{
 *   title: string|null, h1: string|null, description: string|null,
 *   stats: Array<{value:string,label:string,raw:string}>,
 *   features: string[],
 *   metricPresence: Record<string, boolean>,
 *   metrics: Array<object>,
 * }}
 */
export function parseBrand24(html) {
  const text = visibleText(html);
  return {
    title: readTitle(html),
    h1: readH1(html),
    description: readMeta(html, 'description'),
    stats: extractStats(text),
    features: extractFeatures(text),
    metricPresence: detectMetricPresence(text),
    metrics: BRAND24_METRICS.map((m) => ({ ...m })),
  };
}

/** Brand24 source object for the dashboard (mode is always metric-framework). */
export function buildBrand24Source(parsed, { latencyMs = 0, error = null } = {}) {
  const ok = Boolean(parsed);
  return {
    ok,
    label: 'Brand24',
    url: 'https://brand24.com/twitter-monitoring/',
    mode: 'metric-framework',
    title: parsed?.title ?? null,
    h1: parsed?.h1 ?? null,
    description: parsed?.description ?? null,
    stats: parsed?.stats ?? [],
    metrics: (parsed?.metrics ?? BRAND24_METRICS).map((m) => ({ ...m })),
    features: parsed?.features ?? [],
    latencyMs,
    error: ok ? null : error || 'brand24 fetch/parse failed',
  };
}
