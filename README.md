# 选题雷达 · Topic Radar

把 X 上正在起势的讨论，变成今天就能发的选题。

一个面向中文内容操盘手的趋势选题看板：读取 **trends24.in** 的实时 X/Twitter 趋势快照，用 **Brand24** 的 X 监测指标口径拆解信号，再一键生成 6 条短帖、1 篇长文和 1 条视频脚本。

![桌面端总览](screenshots/desktop-full.png)

## 在线地址

**https://topic-radar.czyz.eu.cc/**

这是本机部署的独立 Cloudflare Named Tunnel（`topic-radar`）绑定的固定域名，不再使用 10 分钟过期的免费隧道。隧道配置与凭据属于部署环境，已在 `.gitignore` 中排除，不入库；本地开发只需要 `npm start`。

本机进程停止时，在部署目录重新拉起（`.cloudflared/` 仅存在于部署机）：

```bash
cd topic-radar
PORT=4317 node server/index.js &
cloudflared tunnel --config .cloudflared/config.yml run
```

## 快速启动

```bash
git clone https://github.com/wangbin100608-eng/topic-radar.git
cd topic-radar
npm install
npm start
# http://127.0.0.1:4317
```

环境要求：Node.js 20+。生产依赖：`express` + `compression`。

```bash
npm test          # 后端 + 前端纯逻辑测试（解析、分类、榜单、缓存/回退、HTTP 路由、选题包）
npm run verify    # 自动启停服务并打印 live 摘要
```

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `4317` | 监听端口 |
| `HOST` | `127.0.0.1` | 监听地址（部署时可用 `0.0.0.0`） |
| `TOPIC_RADAR_DATA_DIR` | `./data` | 快照目录（测试用） |
| `TOPIC_RADAR_SNAPSHOT_PATH` | `$DATA_DIR/snapshot.json` | 快照文件路径（测试用） |
| `TOPIC_RADAR_REFRESH_COOLDOWN_SECONDS` | `15` | 强制刷新（`?refresh=1`）按客户端的最小间隔，`0` 关闭 |

CI 在每次 push / PR 上自动跑 `npm test`（Node 20 与 22，见 `.github/workflows/ci.yml`）。

## 它做了什么

- **实时抓取**：`trends24.in` 全球榜、美国、英国、日本、印度五个页面，每页 24 帧小时快照 × 50 条趋势；保留排名、推文计数、出现时段与原始 X 搜索链接。
- **信号拆解**：按 Brand24 X 监测页的 12 项指标口径，落地其中 8 项可由公开趋势快照近似的能力：讨论量、声量份额、情绪、话题标签、主题分析、热门时段、AI 摘要、事件检测。预估触达、互动量、影响者榜单、影响力评分明确标记「未接入」，不做推算。
- **定位优先**：默认「贴合定位」视图按 AI 工具实测 / Agent 搭建 / 出海 / 开源四个定位，把匹配的话题排在前面；可随时切回「全部」看原始热度榜。
- **选题包**：基于真实快照数字生成短帖、长文提纲、55 秒口播脚本；支持复制、收藏、标记已做，并保存在本机 `localStorage`。
- **数据口径**：页面内「数据口径」弹窗逐项说明每个指标怎么算、哪些没接、哪些是规则估算。

## 数据来源与边界

| 来源 | 用途 | 说明 |
| --- | --- | --- |
| `https://trends24.in/` | 实时趋势样本（主源） | 抓取 5 个地区页面，解析 24 帧 × 50 条；不抓推文正文。 |
| `https://getdaytrends.com/` | 讨论量补充 | trends24 的推文计数大量为空；getdaytrends 提供「当前在榜趋势的 24 小时推文量」（同样覆盖 5 个地区）。只在 trends24 计数缺失时补齐 `stats.mentions`，并在 `stats.volumeSource` 标明口径（`trends24` 单帧 / `getdaytrends` 24h 累计）；热度与声量份额仍按 trends24 口径计算，不混算。补充源失败不影响看板。 |
| `https://www.globaltrendradar.com/` | 信号源目录 | 一个按地区分组整理 82 项公开数据入口（YouTube、TikTok、Reddit、微博、GitHub Trending 等）的导航站。用它驱动「数据口径」弹窗里的候选信号源目录；**不是**趋势数据源，不参与任何数字计算。 |
| `https://brand24.com/twitter-monitoring/` | 监测指标框架 | 抓取页面公开的指标名称、营销基准（25,000,000+ 信源、867M 帖/日、4,000+ 品牌、12+ 过滤器、30 天历史）与功能描述；**不是** Brand24 实时提及 API。 |
| `wikipedia.org`（REST + 搜索 + 语言链接 API） | 内容起源（可选，中文优先） | 详情面板「起源与详情」按需查询选中话题的百科词条（按名称脚本选择 en/ja/zh 站点），并通过词条的语言链接自动升级到中文维基版本——命中中文词条时以其内容作为起源主体显示（附来源链接）；暂无中文版本时用中文框架标注并显示原文摘要，不做机翻。服务端缓存 24h（未命中 6h），查询失败不影响看板。**不编造**：查不到就明确说明，引导用户通过搜索入口核实。 |

明确未接入：YouTube、TikTok、Reddit、小红书、抖音、X 账号级数据、推文正文、点赞/转发/评论拆分、估算触达、Influencer 排行。

数据诚实性约定：

- trends24 的 `data-count` 大量为空；空值优先保持 `null`（界面显示「未计数」），只有 getdaytrends 提供该趋势的 24h 推文量时才补齐，并在详情里标注口径来源；不补零、不估算。
- 情绪是趋势名称的中英日关键词词典粗分类，属于弱信号；不是 Brand24 的情绪引擎。
- 选题角度与「为什么值得做」由真实统计量 + 规则模板生成，不调用外部大模型，不编造推文或事件细节。
- 「起源与详情」同样不做编造：它讲的是话题**内容**的起源——Wikipedia 词条命中时直接展示词条内容（附来源链接）；未命中时只描述可从名称本身验证的形态（是否 hashtag、对阵标签格式、文字种类）+ 按分类标注为「推断」的内容语境；不推断具体事件，具体起因一律引导到 X / Google News / GetDayTrends / Wikipedia 搜索入口自行核实。
- 分类是关键词规则（AI 科技、科技、游戏、音乐、体育、影视娱乐、社会时事、商业品牌、生活节日、其他 10 类），长尾趋势可能落在「其他」；「科技」覆盖非 AI 的数码/芯片/手机/航天等话题，热度榜的「科技」板块 = AI 科技 + 科技两类。

## 功能

### 今日看板

- 顶部实时信号条：当前焦点话题、数据更新时间。
- 我的定位：四个默认定位 + 可添加自定义定位；切换后「贴合定位」视图即时重排。
- 对标账号：仅作语气参考，不抓取账号内容。
- 这次要出：6 小号帖 / 1 大号长文 / 1 视频。
- 信号源卡片：X 与 Brand24 已接入，GetDayTrends（讨论量补充）与 GlobalTrendRadar（候选信号源目录）为补充源；YouTube、TikTok、Reddit、小红书、抖音显示「未接」。
- 话题热度榜：全部 / **科技**（AI 科技 + 数码科技板块）/ 贴合定位 / 还在涨 / 适合视频 / 简单可做 / 没做过的；可按全球、美国、英国、日本、印度切换。
- 话题详情：为什么值得做、**起源与详情**（话题内容起源：Wikipedia 词条摘要在命中时作为主体 + 名称形态观察与分类内容语境（推断，明确标注）+ 按需查询的百科背景与 X / Google News / GetDayTrends / Wikipedia 核实入口）、讨论量/声量份额/峰值排名/跨区覆盖、Brand24 信号台（讨论热度/上升动能/跨区扩散/情绪倾向）、24h 轨迹图、3 个选题角度、收藏/标记已做/生成选题包。
- 选题包抽屉：6 条短帖、1 篇长文提纲、1 条 55 秒视频脚本；单条复制、复制全部。
- 选题库抽屉：收藏与已做列表；支持移除，点击标题跳回当前榜单对应话题。

### 响应式

- 桌面（≥1021px）：榜单 + 详情双栏。
- 平板（≤1020px）：单栏，点击榜单行自动滚动到详情。
- 手机（≤600px）：两列信号源卡片、精简榜单列、全宽抽屉。

## 架构

```
topic-radar/
├── public/                 # 零构建前端（HTML/CSS/ESM）
│   ├── index.html
│   ├── styles.css
│   ├── app.js              # 视图与交互（DOM 层）
│   ├── pack-core.js        # 纯逻辑：转义/格式化/定位匹配/选题包（node:test 覆盖）
│   └── fonts/              # Devanagari / Arabic / Thai 本地字体
├── server/
│   ├── index.js            # 入口：4317，快照预热 + 后台刷新
│   ├── app.js              # /api/health /api/dashboard /api/source + 静态资源
│   ├── lib/                # 抓取、解析、分类、榜单合并、缓存/回退
│   └── tests/              # node:test（含 HTTP 层与 pack-core 测试）
├── scripts/verify-api.mjs  # live 验证
├── data/snapshot.json      # 最近一次成功快照（离线回退）
├── screenshots/            # 桌面/移动/抽屉/口径弹窗截图
├── API_CONTRACT.md         # API 契约
└── README-data.md          # 数据层详细说明
```

服务端：

- `GET /api/dashboard`：300 秒内存缓存；`?refresh=1` 绕过缓存并做单飞合并，带按客户端的刷新冷却（默认 15 秒，见环境变量）。
- `GET /api/origin?name=<趋势名>`：按需查询单条话题的 Wikipedia 背景资料（`/api/origin` 为可选补充，失败返回 `ok:false`，不影响看板）。
- 抓取超时 12s + 一次重试；主源（brand24 + 5 个 trends24 地区）与补充源（5 个 getdaytrends 地区 + GlobalTrendRadar 目录）同一轮并行，共 12 个 URL；单个失败不影响其余，补充源失败不影响看板。
- 启动时先用 `data/snapshot.json` 立即填充缓存（标记 `stale=true`），后台再抓取最新数据，冷启动首个请求无需等待抓取。
- 快照只在地区覆盖不降级时更新：某地区抓取失败时不会用残缺结果覆盖完整的回退快照。
- 全部 live 失败时回退到 `data/snapshot.json`，响应标记 `cache.stale=true`。
- 响应带基础安全头（`X-Content-Type-Options` / `Referrer-Policy` / CSP）；字体静态资源长缓存（`immutable`）。
- 只监听 `127.0.0.1`（可用 `HOST` 覆盖），静态资源同源提供。

前端：

- 原生 ESM，无构建步骤；SVG 图表自绘，不依赖图表库。
- 所有 API 字符串经 `esc()` 转义后写入模板。
- `localStorage` 保存定位、对标账号、收藏、已做。

## 视觉方向

**编辑部信号台 / 暖纸印刷**：米色纸张、墨黑衬线大标题、信号橙强调、深色「信号台」嵌在纸面详情里。榜单用细线分隔而非卡片堆叠；未接入的平台用虚线卡片明确区分。设计参考了用户提供的截图布局（定位/对标/产出 → 信号源 → 热度榜 → 详情），但把数据真实性和「Brand24 口径」做成了产品的一部分。

## 已知限制

- trends24.in 页面结构改版会导致解析失败并回退快照。
- 推文计数并非每条趋势都有；无计数时热度主要依赖排名、增长和跨区覆盖。
- 标签页筛选后的序号是当前筛选视图内的顺序；详情里的「峰值排名」才是原始榜单最高名次。
- 规则化情绪与角度适合做选题起点，不替代人工核实。
- 数据每 5 分钟缓存；需要最新数据点「刷新数据」。
