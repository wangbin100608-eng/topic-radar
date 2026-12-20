/**
 * Curated Brand24 metric framework (12 metrics) — verified against
 * https://brand24.com/twitter-monitoring/.
 *
 * This project does NOT call Brand24's API. `usedHere` says whether Topic
 * Radar approximates the metric from trends24.in data; `how` says how, or why
 * it is not available.
 */

export const BRAND24_METRICS = [
  {
    id: 'mention_volume',
    name: 'Mention volume',
    zh: '讨论量',
    definition: '追踪关键词在一段时间内的提及次数，发现峰值。',
    usedHere: true,
    how: '取 trends24.in 快照的 tweet-count；跨区合并时求和。',
  },
  {
    id: 'sentiment',
    name: 'Sentiment',
    zh: '情绪',
    definition: '把提及按正面、负面、中性分类，判断舆论倾向。',
    usedHere: true,
    how: '对趋势名称做中英日小词典打分（正面/负面/中性），是弱信号代理，不是 Brand24 的情绪引擎。',
  },
  {
    id: 'estimated_reach',
    name: 'Estimated reach',
    zh: '预估触达',
    definition: '估算有多少用户可能看到了相关帖子。',
    usedHere: false,
    how: '未接入：trends24.in 不提供触达数据，不做估算。',
  },
  {
    id: 'engagement',
    name: 'Engagement',
    zh: '互动量',
    definition: '统计帖子的点赞、评论与分享等互动。',
    usedHere: false,
    how: '未接入：无法从 trends24.in 获取互动数据。',
  },
  {
    id: 'share_of_voice',
    name: 'Share of Voice',
    zh: '声量份额',
    definition: '比较关键词与竞品在同类讨论中的占比。',
    usedHere: true,
    how: '用单条趋势讨论量占当前榜单有计数趋势讨论量之和的比例近似。',
  },
  {
    id: 'hashtags',
    name: 'Hashtags',
    zh: '话题标签',
    definition: '追踪带话题标签的提及并分析标签表现。',
    usedHere: true,
    how: '直接使用 trends24.in 的 #hashtag 趋势文本与搜索链接。',
  },
  {
    id: 'topic_analysis',
    name: 'Topic Analysis',
    zh: '主题分析',
    definition: '识别讨论围绕哪些主题与关键词展开。',
    usedHere: true,
    how: '按中英日关键词规则把趋势归入 AI 科技/科技/游戏/音乐等 10 类主题。',
  },
  {
    id: 'hot_hours',
    name: 'Hot Hours',
    zh: '热门时段',
    definition: '找出讨论最活跃的时间段。',
    usedHere: true,
    how: '用 24 个历史快照的排名与讨论量走势近似呈现热度时段。',
  },
  {
    id: 'ai_summaries',
    name: 'AI Summaries',
    zh: 'AI 摘要',
    definition: '把大量提及浓缩成简短要点。',
    usedHere: true,
    how: '基于真实统计量用中文规则模板生成摘要与选题角度，不调用 Brand24 AI。',
  },
  {
    id: 'events_detection',
    name: 'Events Detection',
    zh: '事件检测',
    definition: '在讨论量激增时识别触发事件。',
    usedHere: true,
    how: '按上榜时长、讨论量增长与排名变化规则标记 新上榜/加速中/高位/回落/平稳。',
  },
  {
    id: 'influencer_tab',
    name: 'Influencer Tab',
    zh: '影响者榜单',
    definition: '按触达、提及与互动对比关键账号。',
    usedHere: false,
    how: '未接入：无账号维度数据，不虚构影响者。',
  },
  {
    id: 'influence_score',
    name: 'Influence Score',
    zh: '影响力评分',
    definition: '评估单个账号影响舆论的能力。',
    usedHere: false,
    how: '未接入：无影响力评分数据，不臆造。',
  },
];

/** Presence probes run against the visible text of the Brand24 page. */
export const METRIC_PRESENCE_RULES = {
  mention_volume: /mention volume/i,
  sentiment: /sentiment analysis/i,
  estimated_reach: /estimated reach/i,
  engagement: /engagement/i,
  share_of_voice: /share of voice/i,
  hashtags: /hashtag/i,
  topic_analysis: /topic analysis/i,
  hot_hours: /hot hours/i,
  ai_summaries: /ai summaries/i,
  events_detection: /events detection/i,
  influencer_tab: /influencer tab/i,
  influence_score: /influence score/i,
};
