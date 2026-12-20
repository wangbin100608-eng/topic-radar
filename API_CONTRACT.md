# Topic Radar — API contract (v1)

Server: Node 20+ ESM, Express, port `process.env.PORT || 4317`, host `127.0.0.1`.
Static files: `public/`.
Endpoints:
- `GET /api/health` → `{ ok: true, uptime, now }`
- `GET /api/dashboard` → dashboard JSON below, cached 300s.
- `GET /api/dashboard?refresh=1` → bypass cache (single-flight; concurrent refreshes share one promise).
- `GET /api/source` → optional raw provenance/debug summary (no full HTML).
- `GET /api/origin?name=<trend name>` → optional per-trend encyclopedic background (Wikipedia), see below.

## Data sources

1. `https://trends24.in/` plus region pages:
   - `https://trends24.in/` (id `worldwide`, label `全球榜`, code `WW`)
   - `https://trends24.in/united-states/` (`united-states`, `美国`, `US`)
   - `https://trends24.in/united-kingdom/` (`united-kingdom`, `英国`, `UK`)
   - `https://trends24.in/japan/` (`japan`, `日本`, `JP`)
   - `https://trends24.in/india/` (`india`, `印度`, `IN`)
   Each page has 24 hourly timeline snapshots × 50 trends. Parse with regex; do not depend on cheerio.
   Trend links point to `https://twitter.com/search?q=...`.
2. `https://brand24.com/twitter-monitoring/` — extract title, h1, meta description, stats, and confirm presence of monitoring metric names. This is a metric-framework source, not a live mention API. Be explicit in the UI/API: `mode: "metric-framework"`.
3. `https://getdaytrends.com/` — volume supplement, `mode: "volume-supplement"`. One "Now" page per region (`/`, `/united-states/`, `/united-kingdom/`, `/japan/`, `/india/` — same region ids as trends24), each a ranked table of 50 trends with a 24h tweet-volume string (`16.6K tweets`, `245.3K tweets`); rows without a measured volume have none. Parse with regex; rows without volume stay `null`, never invented. Optional source: failure never affects `ok`.
4. `https://www.globaltrendradar.com/` — source catalog, `mode: "source-catalog"`. The homepage curates ~82 candidate signal sources (YouTube, TikTok, Reddit, 微博热搜, GitHub Trending, …) grouped into 10 region sections (`h2` = region name, `h3` = tool name, description + tags). Used ONLY to drive the candidate-source directory in the UI; it is not trend data and never contributes numbers.

## Origin lookup (GET /api/origin)

Optional, on-demand, cached server-side (hit 24h, miss 6h, LRU ≤500). Query:
`name` (required, trimmed, leading `#` stripped, ≤100 chars → else 400).

- Hit: `{ ok: true, found: true, name, source: "wikipedia", host: "en"|"ja"|"zh",
  contentLang: "zh"|<original>, title, description|null, extract, url,
  thumbnail|null, originalHost?|originalTitle?|originalUrl?, generatedAt }`.
  Chinese-first content: a non-zh hit is upgraded through the article's zh
  langlink — when a Chinese version of the article exists, the zh summary is
  returned (`contentLang: "zh"`, `original*` fields keep the source-article
  provenance); otherwise the original-language extract is returned with
  `contentLang` set so the UI frames it in Chinese. No machine translation.
- Miss: 200 with `{ ok: false, found: false, name, reason: "no matching article", generatedAt }`
- Lookup failure (timeout/outage): 200 with `{ ok: false, reason }` — NOT negatively
  cached, so a retry can succeed.
- Host order by name script: kana → `ja`,`en`; han-only → `zh`,`ja`,`en`; else `en`.
  Per host: REST summary directly (handles redirects), 404 → search API top hit →
  its summary. Only `*.wikipedia.org` is contacted.
- Never presented as trend data; the UI attributes every extract to Wikipedia.

## Response shape

```json
{
  "ok": true,
  "generatedAt": "ISO",
  "dataTimestamp": "ISO of latest snapshot across all regions",
  "cache": { "hit": false, "ttlSeconds": 300, "stale": false },
  "sources": {
    "trends24": {
      "ok": true,
      "label": "trends24.in",
      "url": "https://trends24.in/",
      "mode": "live",
      "regions": [
        { "id": "worldwide", "label": "全球榜", "code": "WW", "url": "...", "trends": 50, "snapshots": 24, "latestAt": "ISO", "ok": true, "latencyMs": 812 }
      ],
      "totalTrends": 250,
      "latencyMs": 1200,
      "error": null
    },
    "brand24": {
      "ok": true,
      "label": "Brand24",
      "url": "https://brand24.com/twitter-monitoring/",
      "mode": "metric-framework",
      "title": "Try the AI-powered X (Twitter) Monitoring Tool | Brand24",
      "h1": "Try a Powerful X (Twitter) Monitoring Tool!",
      "description": "...",
      "stats": [
        { "value": "25,000,000+", "label": "可监测信源", "raw": "25,000,000+ sources" },
        { "value": "867M", "label": "X 日发帖量", "raw": "867 million posts" },
        { "value": "4,000+", "label": "品牌使用", "raw": "4000+ Brands" }
      ],
      "metrics": [
        {
          "id": "mention_volume",
          "name": "Mention volume",
          "zh": "讨论量",
          "definition": "追踪关键词在一段时间内的提及次数，发现峰值。",
          "usedHere": true,
          "how": "取 trends24.in 快照的 tweet-count；跨区合并时求和。"
        }
      ],
      "features": ["Real-time alerts", "12+ filters", "..."],
      "latencyMs": 500,
      "error": null
    },
    "getdaytrends": {
      "ok": true,
      "label": "GetDayTrends",
      "url": "https://getdaytrends.com/",
      "mode": "volume-supplement",
      "regions": [
        { "id": "united-states", "label": "美国", "url": "https://getdaytrends.com/united-states/", "trends": 50, "withVolume": 28, "ok": true, "latencyMs": 430, "error": null }
      ],
      "totalTrends": 250,
      "withVolume": 121,
      "filledCounts": 37,
      "latencyMs": 800,
      "error": null
    },
    "globaltrendradar": {
      "ok": true,
      "label": "GlobalTrendRadar",
      "url": "https://www.globaltrendradar.com/",
      "mode": "source-catalog",
      "regionCount": 10,
      "toolCount": 82,
      "catalog": [
        { "code": "GL", "name": "GLOBAL · 全球", "tools": [ { "name": "GitHub Trending", "description": "开源项目、AI 框架和开发趋势。", "tags": ["AI", "热点"] } ] }
      ],
      "latencyMs": 400,
      "error": null
    }
  },
  "boards": {
    "global": {
      "id": "global",
      "label": "全球",
      "subtitle": "5 个地区合并",
      "latestAt": "ISO",
      "trends": ["<Trend>", "..."]
    },
    "united-states": { "id": "united-states", "label": "美国", "subtitle": "trends24.in 美国榜", "latestAt": "ISO", "trends": ["<Trend>"] }
  }
}
```

`boards` keys: `global`, `united-states`, `united-kingdom`, `japan`, `india`.
Global = union of current (newest snapshot) trends across all five source pages, deduped by normalized name; counts summed; series merged by hourly bucket (sum counts, best rank). Regional boards = that region's newest snapshot, with that region's count/series. Each board sorted by `heat` desc and assigned `rank` 1..N. Board sizes: global up to ~200, regional 50.

### Trend object

```json
{
  "id": "seedance-2-6",
  "name": "Seedance 2.6",
  "category": "AI 科技",
  "categoryKey": "ai",
  "heat": 92,
  "rank": 3,
  "rising": true,
  "isNew": false,
  "videoFit": true,
  "easyFit": true,
  "regionCodes": ["US", "IN"],
  "regionNames": ["美国", "印度"],
  "primaryRegion": "united-states",
  "xUrl": "https://twitter.com/search?q=Seedance%202.6",
  "hashtag": null,
  "stats": {
    "mentions": 63240,
    "sharePct": 4.2,
    "bestRank": 2,
    "regions": 2,
    "growthPct": 18,
    "rankDelta": 3,
    "durationHours": 6,
    "appearances": 6,
    "sentiment": "neutral",
    "event": "加速中",
    "volumeSource": "trends24"
  },
  "series": [
    { "t": "ISO", "rank": 9, "count": 12000 }
  ],
  "summary": "AI 话题正在起量，适合做实测/对比。",
  "why": "过去 24 小时在 2 个地区上榜，最高第 2；当前讨论量 6.3 万，较 6 小时前 +18%，排名上升 3 位。",
  "angles": [
    "实测：Seedance 2.6 到底能做什么，3 个真实任务跑一遍",
    "对比：Seedance 2.6 vs 现有方案，谁更值得用",
    "观点：Seedance 2.6 爆了，但真正值得关注的不是参数"
  ]
}
```

Rules:
- Normalization for dedupe: lowercase, trim, collapse whitespace, strip leading `#` for id; display name from first/latest occurrence. Keep original text safe (plain text, no HTML).
- `mentions` = latest numeric count (sum across regions for global). If unknown, `null`; never invent. When trends24's count is blank and getdaytrends has a 24h volume for that trend, `mentions` is filled from getdaytrends and `stats.volumeSource = "getdaytrends"`; otherwise `volumeSource` is `"trends24"` when a count exists, else `null`. The fill happens AFTER heat/sharePct computation, so those stay pure trends24.in 口径 (never mixed).
- `volumeSource`: `"trends24"` (per-snapshot data-count) | `"getdaytrends"` (24h cumulative volume, different 口径 — UI must label it) | `null` (unknown).
- `sharePct` = trend count / sum of numeric counts on that board * 100 (1 decimal), computed from trends24 counts only. If unknown, null.
- `growthPct`: latest count vs ~6 snapshots earlier (or earliest available); null when not computable. `rankDelta` = previous rank - current rank (positive = up) from trend's own series; 0 if new.
- `bestRank`: best rank seen across series/regions. `appearances`: number of snapshots present; `durationHours` = round((lastSeen-firstSeen)/3600000), at least 1.
- `event`: `新上榜` (appearances <= 1 or first seen within latest 2 snapshots), `加速中` (growthPct >= 25 or rankDelta >= 3), `高位` (bestRank <= 3), `回落` (growthPct <= -10 or rankDelta <= -3), else `平稳`.
- `rising`: event is 新上榜/加速中, or growthPct > 5, or rankDelta > 0.
- Categories (priority order): `ai` AI 科技, `gaming` 游戏, `music` 音乐, `sports` 体育, `film` 影视娱乐, `tech` 科技, `society` 社会时事, `business` 商业品牌, `life` 生活节日, else `other` 其他. Include EN/JA/zh keyword rules.
- `tech` 科技: non-AI technology — consumer electronics (iphone/ipad/android/samsung/galaxy/huawei/xiaomi/…), chips & semis (chip/semiconductor/tsmc/intel/amd/qualcomm/nvidia), space (spacex/rocket/nasa/satellite), gadgets/software/internet/5G, plus zh 科技/芯片/手机/发布会/华为/小米 and ja スマホ/アプリ/半導体/テクノロジー. Entertainment (gaming/music/sports/film) and ai keep priority over tech. Current known hits: `Seedance 2.6`, `Gemini Helium`, `Claude Conjectures`, `AIの判定` → ai; `Miyamoto` → gaming; `Jeezy`, `BoAさん` → music; `SAvENG` → sports; `LetterboxdFriday` → film; `Epstein`, `Trump`, `House of Lords`, `Commons`, `Senate`, `Labour`, `Burnham`, `noncetax`, `地震`, `震度`, `北海道`, `Hokkaido`, `Luigi Mangione`, `Richard Allen` → society; `Aldi` → business; `Good Friday`, `Happy Birthday`, `FridayVibes`, `FursuitFriday`, `RED Friday` → life.
- `videoFit`: ai/film/sports/gaming/music, or keywords trailer/live/vs/mv/video/新曲/映画/試合.
- `easyFit`: ai/tech/society/business/life/music, or hashtag/text-friendly. (Commentary-friendly categories.)
- `sentiment`: `positive` / `negative` / `neutral` via small lexicon (地震/death/war/crisis/attack/killed/crash/scandal/tax/... → negative; happy/birthday/win/love/launch/record/celebrate/hope/thanks/good/... → positive); default neutral. Label in UI is `情绪` and it is a weak lexicon signal.
- `heat`: 0–100, weighted rank, log count, growth, cross-region (global only). Deterministic. Sort desc.
- `why`, `summary`, `angles`: Chinese, built from real stats/category. No invented claims. `angles` 3 items, category-specific templates.
- `series`: up to 24 points ascending by time, only points where the trend appeared; include count null if unknown.

## Brand24 metrics list (curated, verified against fetched page)

Include these 12 with `usedHere` flags and `how`:
- mention_volume (used), sentiment (used, lexicon proxy), estimated_reach (unused), engagement (unused), share_of_voice (used), hashtags (used), topic_analysis (used), hot_hours (used, approximated), ai_summaries (used, rule-based not Brand24 AI), events_detection (used), influencer_tab (unused), influence_score (unused).
Definitions in Chinese; `name` is the English Brand24 term. `features` from page headings/features.

## Reliability

- Fetch with timeout (12s) and a browser-like UA; retry once per URL.
- `Promise.allSettled`; if a region fails, board can be built from remaining regions; `sources.trends24.ok` true if at least one region works. Never crash.
- On a successful refresh, persist the whole response to `data/snapshot.json` — but only when its region coverage (count of ok regions in `sources.trends24.regions`) is not lower than the stored snapshot's. A partially-failed refresh must never degrade the fallback file.
- On cold start the server seeds the in-memory cache from `data/snapshot.json` (`cache.stale = true`, 60s TTL) before the live prewarm finishes, so the first request is instant.
- If all live fetches fail, serve the last snapshot with `cache.stale = true`.
- Cache TTL 300s in memory. `?refresh=1` bypasses and single-flights. Forced refreshes are rate-limited per client IP (default 15s cooldown, `TOPIC_RADAR_REFRESH_COOLDOWN_SECONDS`, 0 disables); a request inside the cooldown degrades to a cache read.
- Security headers on every response: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'`.
- Static caching: `fonts/` files get `Cache-Control: public, max-age=31536000, immutable`; html/js/css get `no-cache, no-store, must-revalidate`.
- All numbers must be derived from actual scraped data. No hardcoded fake trends.
- Supplements (getdaytrends ×5, globaltrendradar ×1) are fetched in the same parallel round as the primary sources but are optional: their failure must not affect `dashboard.ok`, board contents (except count fills), or the persist guard (which counts trends24 regions only).
- The `why` growth line uses real elapsed hours between the two series points the growth number compares (timestamp-derived), never a point count — snapshots can be missed, so points ≠ hours.
- Trend `id`: slug of the normalized name; when distinct names share a slug, every member gets a stable key-derived hash suffix (`slug-<fnv1a7>`), so ids do not depend on region iteration order.
- Tests: `npm test` should run parser tests against fixtures (copy the 5 HTML pages into `server/fixtures/` or parse minimal fixture strings) and assert 24 snapshots, 50 items, brand24 stats, board sorting, no null crashes. Add `scripts/verify-api.mjs` that fetches live and prints summary.
