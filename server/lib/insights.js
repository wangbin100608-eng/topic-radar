/**
 * Chinese summary / why / content-angle generation. Everything is derived from
 * real stats or category templates — no invented numbers or claims.
 */

const STATUS_TEXT = {
  新上榜: '刚上榜',
  加速中: '正在起量',
  高位: '处于高位',
  回落: '热度回落',
  平稳: '保持平稳',
};

const CATEGORY_COPY = {
  ai: { subject: 'AI 话题', advice: '适合做实测/对比' },
  gaming: { subject: '游戏话题', advice: '适合做攻略/版本解读' },
  music: { subject: '音乐话题', advice: '适合做歌单/现场剪辑' },
  sports: { subject: '体育话题', advice: '适合做赛况/集锦' },
  film: { subject: '影视娱乐话题', advice: '适合做解说/片单' },
  tech: { subject: '科技话题', advice: '适合做新品解读/行业观察' },
  society: { subject: '社会时事话题', advice: '适合做事实梳理/观点解读' },
  business: { subject: '商业品牌话题', advice: '适合做商业观察/案例分析' },
  life: { subject: '生活节日话题', advice: '适合做轻量互动/生活方式内容' },
  other: { subject: '该话题', advice: '适合做轻量跟进' },
};

const ANGLE_TEMPLATES = {
  ai: [
    '实测：{name} 到底能做什么，3 个真实任务跑一遍',
    '对比：{name} vs 现有方案，谁更值得用',
    '观点：{name} 爆了，但真正值得关注的不是参数',
  ],
  gaming: [
    '实况：{name} 新内容/版本实测，值不值得回坑',
    '攻略：{name} 上分/通关的 3 个关键点',
    '观点：{name} 为什么突然火了，玩家在讨论什么',
  ],
  music: [
    '试听：{name} 相关新歌/现场，3 个片段先听为敬',
    '盘点：{name} 背后的音乐人/作品脉络',
    '观点：{name} 刷屏，但真正打动人的是什么',
  ],
  sports: [
    '集锦：{name} 关键回合回看，3 个转折点',
    '前瞻：{name} 接下来怎么打，重点看谁',
    '观点：{name} 赛后争议，数据怎么说',
  ],
  film: [
    '片单：{name} 相关的 3 部作品，周末就能补',
    '解说：{name} 到底讲了什么，不剧透版',
    '观点：{name} 为什么引发讨论，口碑两极在哪',
  ],
  tech: [
    '实测：{name} 上手体验，值不值得关注/入手',
    '盘点：{name} 背后的行业格局与竞争关系',
    '观点：{name} 刷屏，真正该看的是技术还是营销',
  ],
  society: [
    '梳理：{name} 事件时间线，3 分钟看懂来龙去脉',
    '解读：{name} 背后的关键争议点',
    '观点：{name} 刷屏之外，普通人该关注什么',
  ],
  business: [
    '拆解：{name} 的生意逻辑，钱从哪来',
    '对比：{name} 与同行的 3 个差异',
    '观点：{name} 上热搜，品牌该学什么',
  ],
  life: [
    '互动：{name} 你会怎么参与？3 种打开方式',
    '盘点：{name} 相关的 3 个生活灵感',
    '观点：{name} 为什么大家都在发',
  ],
  other: [
    '速览：{name} 是什么，3 句话讲清楚',
    '盘点：{name} 相关的 3 个讨论角度',
    '观点：{name} 值得跟吗，先看这几点',
  ],
};

/** 63240 → "6.3 万"; 123456789 → "1.2 亿"; 950 → "950". */
export function formatCount(value) {
  if (value == null || !Number.isFinite(value)) return '未知';
  const trim = (s) => s.replace(/\.0$/, '');
  if (value >= 1e8) return `${trim((value / 1e8).toFixed(1))} 亿`;
  if (value >= 1e4) return `${trim((value / 1e4).toFixed(1))} 万`;
  return String(Math.round(value));
}

function formatPct(value) {
  return `${value >= 0 ? '+' : ''}${value}%`;
}

/**
 * @param {object} input
 * @param {string} input.name
 * @param {string} input.categoryKey
 * @param {object} input.stats  { mentions, bestRank, regions, growthPct, rankDelta, event, ... }
 * @param {number|null} input.windowHours  real hours between the two series
 *   points the growth number compares (timestamp-derived, not point-count)
 * @returns {{ summary:string, why:string, angles:string[] }}
 */
export function buildInsight({ name, categoryKey, stats, windowHours = null }) {
  const copy = CATEGORY_COPY[categoryKey] || CATEGORY_COPY.other;
  const status = STATUS_TEXT[stats.event] || STATUS_TEXT['平稳'];
  const summary = `${copy.subject}${status}，${copy.advice}。`;

  const head =
    stats.regions > 1
      ? `过去 24 小时在 ${stats.regions} 个地区上榜，最高第 ${stats.bestRank}`
      : `过去 24 小时在榜单上最高第 ${stats.bestRank}`;
  const tail = [];
  if (stats.mentions != null) tail.push(`当前讨论量 ${formatCount(stats.mentions)}`);
  if (stats.growthPct != null && stats.growthPct !== 0) {
    // The window must be real elapsed hours (from series timestamps), never a
    // point count — snapshots can be missed, so points ≠ hours.
    const windowLabel = windowHours != null ? `较 ${windowHours} 小时前` : '较此前';
    tail.push(`${windowLabel} ${formatPct(stats.growthPct)}`);
  }
  if (stats.rankDelta > 0) {
    tail.push(`排名上升 ${stats.rankDelta} 位`);
  } else if (stats.rankDelta < 0) {
    tail.push(`排名下降 ${Math.abs(stats.rankDelta)} 位`);
  } else if (stats.event === '新上榜') {
    tail.push('新上榜');
  } else if (stats.event === '高位') {
    tail.push('处于高位');
  } else if (stats.event === '回落') {
    tail.push('热度回落');
  } else if (stats.event === '加速中') {
    tail.push('热度加速');
  }
  const why = `${head}${tail.length ? `；${tail.join('，')}` : ''}。`;

  const templates = ANGLE_TEMPLATES[categoryKey] || ANGLE_TEMPLATES.other;
  const angles = templates.map((tpl) => tpl.replaceAll('{name}', name));

  return { summary, why, angles };
}
