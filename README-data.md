# Topic Radar — data layer notes

Backend for Topic Radar. Node 20+ ESM + Express, port `process.env.PORT || 4317`,
host `127.0.0.1`. Implements `API_CONTRACT.md` v1. Frontend lives in `public/`
(owned by another agent) and is served statically.

## Quick start

```bash
npm install          # runtime dependencies: express + compression
npm start            # http://127.0.0.1:4317
npm test             # node:test suites against server/fixtures/
npm run verify       # scripts/verify-api.mjs — starts server if needed, prints summary
```

Endpoints:

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | `{ ok, uptime, now }` |
| `GET /api/dashboard` | dashboard JSON, 300s memory cache |
| `GET /api/dashboard?refresh=1` | bypass cache; concurrent refreshes share one in-flight promise |
| `GET /api/source` | provenance/debug summary (no raw HTML) |

## Files

```
server/
  index.js                 entry point (listen + background prewarm)
  app.js                   Express app factory
  lib/
    config.js              ports, TTLs, region metadata, paths
    fetch.js               fetch with 12s timeout, browser UA, one retry
    html.js                entity decode / tag strip / attribute read
    normalize.js           dedupe key, id slug, rounding, ISO helpers
    parse-trends24.js      regex parser for 24 snapshots × ≤50 trends
    parse-brand24.js       title/h1/meta/stats/features/metric presence
    brand24-metrics.js     curated 12-metric framework
    categorize.js          categories, videoFit, easyFit, sentiment lexicon
    insights.js            Chinese summary / why / 3 angles
    boards.js              regional + global board builder, heat, events
    sources.js             `sources` summary for the response
    dashboard.js           cache, single-flight, snapshot persistence, fallback
    source-debug.js        `/api/source` builder
  fixtures/                copies of the real pages used by tests
  tests/                   node:test suites
scripts/verify-api.mjs     live end-to-end verification + summary
data/snapshot.json         last successful live response (generated)
```

## Sources

### trends24.in (live)

Pages: `/` (worldwide), `/united-states/`, `/united-kingdom/`, `/japan/`,
`/india/`. Each page contains 24 `<div class=list-container>` blocks with a
`data-timestamp` and an `<ol class=trend-card__list>` of up to 50 items.

- Parsed with regex only (no cheerio). Tags are stripped and entities decoded.
- `data-count` is parsed as a number; blank/missing/invalid → `null` (never
  invented). The displayed `34K` text is ignored — only `data-count` is used.
- Snapshots are sorted ascending by timestamp. The newest snapshot is the
  "current" one for a region.
- The UK/India pages sometimes have historical snapshots with fewer than 50
  items; the newest snapshot in the fixtures has 50 for all five regions.
- A region failure is isolated: its board is empty (`latestAt: null`), the
  global board is built from the remaining regions, and
  `sources.trends24.regions[i].ok = false` with an `error` string.

### brand24.com/twitter-monitoring/ (metric framework)

This is **not** a live mention API. The response always carries
`sources.brand24.mode = "metric-framework"`.

Extracted from the page: `title`, `h1`, meta `description`, stats (only if the
claim exists on the page), feature names (curated presence probes), and a
presence map for the 12 metric names. Stats in the current page:

| value | label | raw |
| --- | --- | --- |
| 25,000,000+ | 可监测信源 | 25,000,000+ sources |
| 867M | X 日发帖量 | 867 million posts |
| 4,000+ | 品牌使用 | 4000+ Brands |
| 12+ | 过滤器 | 12+ powerful filters |
| 30 | 历史数据天数 | 30-day historical data |

The 12 metrics (`mention_volume`, `sentiment`, `estimated_reach`,
`engagement`, `share_of_voice`, `hashtags`, `topic_analysis`, `hot_hours`,
`ai_summaries`, `events_detection`, `influencer_tab`, `influence_score`) carry
Chinese definitions, `usedHere` and `how`. `usedHere: true` means Topic Radar
approximates that metric from trends24.in data; `false` means we do not have
the data and do not invent it. `metricPresence` (all 12 names found on the
page) is exposed via `/api/source`.

### getdaytrends.com (volume supplement, optional)

Pages: `/` (worldwide), `/united-states/`, `/united-kingdom/`, `/japan/`,
`/india/` — same region ids as trends24. Each "Now" page is a ranked table of
50 trends; a row is an anchor to `/trend/<slug>/` optionally followed by a
24h volume text like `16.6K tweets` / `245.3K tweets`.

- Parsed with regex only. Ranks are document order; "View details" anchors
  (same trend URL) are deduped; navigation anchors never match (a trend link
  must have a slug after `/trend/`).
- Volume parsing accepts decimal + K/M/B suffix and comma groups
  (`parseDayVolume`). Rows without a volume stay `null` — never invented.
- Mode is `volume-supplement`: it is NOT the primary source. Its volumes only
  fill `stats.mentions` where trends24's count is blank, stamped
  `stats.volumeSource = "getdaytrends"`; trends24 counts always win.
  Heat/sharePct are computed before the fill, so they stay trends24-only.
- All 5 pages + the catalog below are fetched in the same parallel round as
  the primary sources; any supplement failure only means fewer fills.

### globaltrendradar.com (source catalog, optional)

`mode: "source-catalog"` — a navigation site curating ~82 candidate signal
sources in 10 region sections, NOT trend data. The parser extracts region
headings (`h2`, e.g. `GLOBAL · 全球` → code `GL`), tool names (`h3`),
descriptions (first `<p>`) and tag spans. The catalog drives the
"候选信号源目录" section of the 数据口径 dialog; it never contributes numbers
to boards.

### wikipedia.org (origin lookup, optional, on-demand)

The 详情 panel's 「起源与详情」 explains the topic's CONTENT origin, per
selected topic:

1. **内容起源段** (`buildOriginNote`) — what the topic IS, from verifiable
   inputs only: name-form observations (hashtag, sports-matchup format,
   kana/han/Arabic/Devanagari script, flag emoji — all provable from the name
   string itself) + a category content context sentence explicitly labeled
   推断 + the current event phase. No trajectory dump (the stat grid and
   chart already show that) and no invented event details.
2. **Wikipedia 词条（中文优先）** — optional `GET /api/origin?name=...`
   lookup (`server/lib/origin.js`): Wikipedia REST summary with search
   fallback, host chosen by name script (kana→ja, han→zh/ja/en, latin→en).
   Any non-zh hit is then upgraded through the article's zh langlink: when a
   Chinese version exists, the zh summary is the returned content
   (`contentLang: "zh"`, `original*` provenance kept); when not, the
   original-language extract comes back with `contentLang` set and the UI
   frames it in Chinese (「暂无中文版本,以下为原文摘要」). No machine
   translation, no invention. The extract LEADS the section as the content
   origin. Server-side cache: 24h hits / 6h misses / LRU 500; transient
   failures are not negatively cached. The endpoint never affects dashboard
   responses.

No invention rule applies here too: when Wikipedia has no match the UI says
so and points at search entry points (X / Google News / GetDayTrends /
Wikipedia search) instead of fabricating a story.

## Board and trend computation

All numbers come from the scraped snapshots. No fake trends.

- **Normalization / dedupe**: lowercase, trim, collapse whitespace, strip
  leading `#`. Display name comes from the latest occurrence (ties → region
  priority `WW, US, UK, JP, IN`). `id` is a Unicode-aware slug
  (`Seedance 2.6` → `seedance-2-6`); collisions get `-2`, `-3`, …
- **Boards**: `global` plus four regional boards (`united-states`,
  `united-kingdom`, `japan`, `india`). The worldwide page (`/`) feeds the
  global merge and appears in `regionCodes` as `WW`, but has no board of its
  own (per contract).
- **Regional board**: newest snapshot of that region. `label` = 美国/英国/日本/
  印度, `subtitle` = `trends24.in 美国榜` etc.
- **Global board**: union of the newest snapshots across all available
  regions. Counts summed across regions (numeric only; if none numeric →
  `null`). `regions` = number of regions where the trend is current;
  `regionCodes`/`regionNames` in region-priority order; `primaryRegion` is the
  first current region. `subtitle` = `N 个地区合并`.
- **Series**:
  - Regional: one point per snapshot where the trend appeared, `t` = snapshot
    time.
  - Global: merged by **hourly bucket** (`t` = bucket start, ISO): counts
    summed (null-aware), best (min) rank kept. Ascending, capped at the last
    24 points.
- **mentions**: latest numeric count (sum across current regions for global).
- **sharePct**: `mentions / sum(numeric mentions on the board) * 100`, 1
  decimal; `null` when mentions is unknown.
- **growthPct**: latest count vs the point 6 positions earlier in the trend's
  own series (or earliest available); `null` when not computable (missing
  counts, zero baseline, single point).
- **rankDelta**: previous series point rank − latest series point rank
  (positive = up); 0 when the trend is new. For global, ranks are the merged
  hourly best ranks.
- **bestRank**: minimum rank seen across the series / regions.
- **appearances**: number of raw snapshot occurrences (for global this sums
  occurrences across regions). **durationHours**:
  `max(1, round((lastSeen − firstSeen) / 3600000))` from raw timestamps.
- **event** (priority order):
  1. `新上榜` — appearances ≤ 1 or first seen within the latest 2 snapshots
     (regional: last 2 snapshots; global: last 2 hourly buckets);
  2. `加速中` — growthPct ≥ 25 or rankDelta ≥ 3;
  3. `高位` — bestRank ≤ 3;
  4. `回落` — growthPct ≤ −10 or rankDelta ≤ −3;
  5. `平稳` otherwise.
- **rising**: event is 新上榜/加速中, or growthPct > 5, or rankDelta > 0.
- **isNew**: `event === "新上榜"`.
- **heat** (0–100, deterministic):
  - rank score `(50 − sourceRank) / 49` clamped 0..1 (`sourceRank` = latest
    regional rank, or best current rank across regions for global);
  - count score `log10(1 + mentions) / log10(1 + boardMax)`; unknown count
    gets 0.4;
  - growth score `clamp(0.5 + growthPct / 200, 0, 1)`; unknown growth gets 0.5;
  - regional: `100 × (0.55·rank + 0.30·count + 0.15·growth)`;
  - global: `100 × (0.45·rank + 0.25·count + 0.15·growth + 0.15·regionScore)`
    with `regionScore = (regions − 1) / 4`.
  - sorted by heat desc, then mentions desc (null last), then bestRank, then
    id; `rank` = 1..N after sorting.
- **Categories** (priority `ai → gaming → music → sports → film → society →
  business → life → other`): keyword regex rules in EN/JA/ZH, including all
  contract known hits (Seedance/Gemini/Claude/AIの判定, Miyamoto, Jeezy/BoAさん,
  SAvENG, LetterboxdFriday, Epstein/Trump/House of Lords/Commons/Senate/Labour/
  Burnham/noncetax/地震/震度/北海道/Hokkaido/Luigi Mangione/Richard Allen, Aldi,
  Good Friday/Happy Birthday/FridayVibes/FursuitFriday/RED Friday).
- **videoFit**: ai/film/sports/gaming/music categories, or
  trailer/live/vs/mv/video/新曲/映画/試合.
- **easyFit** (commentary-friendly, deliberately selective):
  - `ai` / `society` / `business` / `life` → always true;
  - `music` → only when the name is ≤16 chars, clean text, and not a hashtag;
  - `other` → only when the name is a single short Latin token (≤16 chars,
    letters/digits only, no hashtag/space/emoji);
  - `gaming` / `sports` / `film` → false (video-first).
  On the fixture global board this yields 79/202 (live counts vary with the
  scraped data).
- **sentiment**: weak EN/JA/ZH lexicon; positive vs negative term counts, tie
  → neutral. This is a proxy, not real sentiment analysis.
- **summary / why / angles**: Chinese, built only from real stats (mentions,
  growth, rank delta, regions, bestRank, event) and category templates.

## Caching, persistence and fallback

- In-memory TTL: **300s** (`cache.hit=true` on TTL hits).
- `?refresh=1` bypasses the TTL and single-flights: concurrent callers share
  one fetch round. Forced refreshes are rate-limited per client IP (default
  **15s** cooldown, env `TOPIC_RADAR_REFRESH_COOLDOWN_SECONDS`, `0` disables);
  a request inside the cooldown degrades to a cache read.
- On cold start the server primes the cache from `data/snapshot.json`
  (`cache.stale=true`, 60s TTL) and then refreshes live in the background, so
  the first request never waits for a crawl.
- Every successful live refresh (at least one region parsed) is persisted to
  `data/snapshot.json` (atomic write) — but only when its region coverage is
  not lower than the stored snapshot's, so one flaky region can't degrade the
  fallback file.
- If all live trends24 fetches fail and a snapshot exists, the snapshot is
  served with `cache.stale=true`, `cache.hit=true`; it is cached for 60s so a
  dead network isn't hammered. `?refresh=1` still retries live.
- If all fetches fail and there is no snapshot: `ok=false`, empty boards,
  `sources.*.ok=false`, `error` set; cached briefly (30s).
- Each URL: 12s timeout, browser-like UA, one retry (400ms backoff).
- If only brand24 fails while trends24 works, the dashboard is still `ok=true`
  and `sources.brand24.ok=false` with the curated metric definitions retained.
- `data/snapshot.json` is the full response of the last full-coverage
  successful refresh; deleting it forces the cold-failure path.

## Tests

`npm test` runs `node --test` (Node 20+ default discovery: every `**/*.test.js`
outside `node_modules`; cross-platform, no shell glob):

- parser: 24 snapshots per fixture, 50 items in the newest snapshot, ranks,
  ISO links, blank count → null, entity decoding, garbage HTML tolerance;
- categories: all contract known hits, tech category (consumer tech/chips/
  space/JA gadgets with ai+entertainment priority), videoFit/easyFit,
  sentiment;
- brand24: title/h1/description, 5 stats, 12 metrics + exact `usedHere` flags,
  feature names, metric presence (12/12);
- boards: global dedupe (202 fixture union), four regional boards, sorted
  heat/ranks, stats invariants, sharePct math, region sums/order, series bucket
  merging, deterministic rebuild, event priority, null counts, empty/missing
  regions, one-region failure, easyFit/videoFit subset bounds, growth-window
  hours from timestamps, stable ids for slug collisions;
- dashboard: single-flight refresh (6 fetches for two concurrent refreshes),
  cache hit, refresh bypass, partial region failure + retry, snapshot persist
  guard (partial refresh never overwrites a fuller snapshot), cold-start
  priming from disk, stale snapshot fallback, all-fail/no-snapshot shape. Uses
  a fake `fetch` and a temp snapshot directory (env `TOPIC_RADAR_DATA_DIR` /
  `TOPIC_RADAR_SNAPSHOT_PATH`), getdaytrends volume fills + volumeSource
  stamps, supplement failure isolation;
- supplements: `parse-getdaytrends.test.js` covers the getdaytrends parser
  (volume formats, order, dedupe, UI-anchor filtering, garbage tolerance) and
  the globaltrendradar catalog parser (regions/codes/tools/tags);
- HTTP layer (`app.test.js`): health/dashboard routes, refresh flag parsing,
  refresh cooldown, JSON vs text 404s, security headers, static cache rules
  (fonts immutable), stale fallback through the server;
- frontend pure logic (`pack-core.test.js`): imports `public/pack-core.js`
  directly — escaping, mention/percent formatting, positioning match/score,
  angles and topic-pack generation (6 shorts / long outline / video script),
  growth-window hours, origin note (trajectory facts + labeled inference +
  null robustness) and origin links, honesty when numbers are unknown;
- origin endpoint (`origin.test.js`): `/api/origin` with a Wikipedia mock —
  direct summary hit + caching, hashtag strip + search fallback, host order
  by script, negative caching, outage degradation (retry not poisoned),
  400 validation.

Fixtures in `server/fixtures/` are copies of real pages downloaded on
2026-12-18 (worldwide, US, UK, JP, IN + brand24) plus representative
getdaytrends/globaltrendradar pages. They are test data only; the
running server always fetches live.

## verify-api

`node scripts/verify-api.mjs` (or `npm run verify`):

- if nothing answers on `http://127.0.0.1:4317/api/health`, spawns
  `server/index.js`, waits for health, and kills it afterwards;
- fetches `/api/dashboard?refresh=1` and `/api/source`;
- prints health, cache flags, board counts, top 5 global (heat/mentions/
  category/event/regions), per-region stats, brand24 title/stats/metrics,
  snapshot info;
- exits non-zero if shape/rank/heat-order invariants fail.

## Caveats

- trends24.in is parsed with regex against the current HTML structure; a site
  redesign can break parsing (the parser fails closed: no snapshots → region
  failure → snapshot fallback).
- Counts are often blank on trends24.in (especially India/US); `mentions` and
  `sharePct` are `null` there and heat relies more on rank/growth. Nothing is
  estimated to fill gaps.
- Regional snapshots are roughly hourly but not exactly; the "6 小时前" phrase
  in `why` means 6 points in the trend's own series (hourly buckets for the
  global board).
- Global `appearances` counts raw snapshot occurrences across regions, while
  the global series is bucket-merged, so `appearances` can exceed
  `series.length`.
- Category and sentiment rules are heuristics with limited dictionaries; many
  long-tail trends fall into `其他` / `neutral`.
- Brand24 numbers are marketing claims from the page, not measured by us;
  Brand24 metrics with `usedHere: false` are intentionally not approximated.
- The API returns no raw HTML; `/api/source` only exposes provenance summaries.
