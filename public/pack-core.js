/* ==========================================================================
   选题雷达 — 纯逻辑核心(无 DOM / localStorage 依赖)
   从 app.js 抽出的确定性函数:转义、格式化、定位匹配、选题角度、选题包生成。
   server/tests/pack-core.test.js 直接用 node:test 导入本文件做回归测试;
   app.js 通过 ESM import 复用。所有函数都是纯函数,状态由参数传入。
   ========================================================================== */

/** HTML 转义:所有来自 API 的字符串写入模板前必须经过这里。 */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

/** 63240 → "6.3万";123456789 → "1.2亿";950 → "950"。 */
export function fmtMentions(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const value = Number(n);
  if (value >= 100000000) return `${(value / 100000000).toFixed(1).replace(/\.0$/, '')}亿`;
  if (value >= 10000) return `${(value / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  return new Intl.NumberFormat('zh-CN').format(value);
}

export function fmtPct(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  const value = Number(n);
  return `${value > 0 ? '+' : ''}${value}%`;
}

/**
 * 真实流逝的小时数:computeGrowth 口径(latest vs ~6 点之前)两点的时间差。
 * 按时间戳推算而不是按点数 —— 快照可能缺失,点数 ≠ 小时数。
 * @returns {number|null} 至少 1;不可计算时为 null。
 */
export function growthWindowHours(series, lookback = 6) {
  if (!Array.isArray(series) || series.length < 2) return null;
  const earlierIndex = Math.max(0, series.length - 1 - lookback);
  if (earlierIndex === series.length - 1) return null;
  const earlier = Date.parse(series[earlierIndex]?.t ?? '');
  const latest = Date.parse(series[series.length - 1]?.t ?? '');
  if (!Number.isFinite(earlier) || !Number.isFinite(latest) || latest <= earlier) return null;
  return Math.max(1, Math.round((latest - earlier) / 3600000));
}

function topicText(trend) {
  return `${trend.name || ''} ${trend.category || ''} ${trend.hashtag || ''}`.toLowerCase();
}

/** 定位匹配:返回命中的定位标签数组(顺序与 tags 一致)。 */
export function matchPositioning(trend, tags) {
  const text = topicText(trend);
  const matches = [];
  for (const tag of tags || []) {
    if (tag === 'AI 工具实测') {
      if (trend.categoryKey === 'ai' || /\b(ai|gpt|claude|gemini|seedance|sora|model|agent|llm)\b|工具|实测|智能体/.test(text)) matches.push(tag);
    } else if (tag === 'Agent 搭建') {
      if (trend.categoryKey === 'ai' || /\bagents?\b|\bmcp\b|\bworkflow\b|自动化|搭建|智能体/.test(text)) matches.push(tag);
    } else if (tag === '出海') {
      if ((trend.stats?.regions || 0) >= 2 || (trend.regionCodes || []).length >= 2) matches.push(tag);
    } else if (tag === '开源') {
      if (/\bopen[\s-]?source\b|\bgithub\b|\brepo\b|\bllm\b|开源/.test(text)) matches.push(tag);
    } else if (text.includes(tag.toLowerCase())) {
      matches.push(tag);
    }
  }
  return matches;
}

/** 定位匹配得分:内置定位权重更高。 */
export function matchScore(trend, tags) {
  const matches = matchPositioning(trend, tags);
  let score = 0;
  for (const tag of matches) {
    if (tag === 'AI 工具实测' || tag === 'Agent 搭建' || tag === '开源') score += 2;
    else score += 1;
  }
  return score;
}

export function getPositioningLine(trend, tags) {
  const matches = matchPositioning(trend, tags);
  if (!matches.length) return '与当前定位的直接关联较弱，更适合作为跨领域热点观察。';
  const label = matches.slice(0, 3).map((m) => `「${m}」`).join('');
  if (matches.includes('出海')) {
    return `与你的定位${label}相关：它横跨 ${trend.stats?.regions || 1} 个地区，适合从出海 / 跨文化视角切入。`;
  }
  if (matches.includes('AI 工具实测') || matches.includes('Agent 搭建')) {
    return `与你的定位${label}直接相关，适合做实测、对比或工作流拆解。`;
  }
  if (matches.includes('开源')) {
    return `与你的定位${label}相关，适合从项目、生态或工具选择的角度切入。`;
  }
  return `与你的定位${label}相关，可以把这个热点翻译成你的读者熟悉的问题。`;
}

export function getTimingNote(trend) {
  const event = trend.stats?.event;
  if (event === '回落') return '节奏上处于回落段，更适合做复盘、观点或对比，不适合追首发。';
  if (event === '新上榜' || event === '加速中') return '节奏上仍在上升段，适合快速跟进。';
  if (event === '高位') return '节奏上处于高位，适合做深度拆解而不是快讯。';
  return '';
}

/** 选题角度:定位相关角度优先,不足 3 条时用服务端角度补齐(前缀去重)。 */
export function getAngles(trend, tags) {
  const text = topicText(trend);
  const matches = matchPositioning(trend, tags);
  const angles = [];
  if (matches.includes('AI 工具实测')) {
    angles.push(`实测：${trend.name} 能不能进你的工作流？用 3 个真实任务跑一遍`);
  }
  if (matches.includes('Agent 搭建')) {
    angles.push(`搭建：用 ${trend.name} 做一个最小可用的自动化流程`);
  }
  if (matches.includes('出海')) {
    angles.push(`出海视角：${trend.name} 为什么在 ${(trend.regionNames || []).slice(0, 2).join('、') || '多个市场'} 同时上榜？`);
  }
  if (matches.includes('开源')) {
    angles.push(`开源视角：${trend.name} 背后有哪些项目或工具值得先收藏？`);
  }
  if (/\bopen[\s-]?source\b|\bgithub\b|\brepo\b|开源/.test(text)) {
    angles.push(`项目拆解：${trend.name} 的生态里，最值得先看的是什么？`);
  }
  const prefixOf = (angle) => String(angle).split('：')[0];
  const seenPrefixes = new Set(angles.map(prefixOf));
  for (const angle of trend.angles || []) {
    if (angles.length >= 3) break;
    const prefix = prefixOf(angle);
    if (seenPrefixes.has(prefix)) continue;
    seenPrefixes.add(prefix);
    angles.push(angle);
  }
  if (!angles.length) {
    angles.push(`拆解：${trend.name} 为什么现在值得关注`, `对比：${trend.name} 和现有方案有什么不同`, `观点：${trend.name} 爆了，但真正值得看的是什么`);
  }
  return [...new Set(angles)].slice(0, 3);
}

export function categoryPractical(trend) {
  switch (trend.categoryKey) {
    case 'ai':
      return '把它放进 3 个真实任务里：① 能不能省时间 ② 结果能不能复用 ③ 成本能不能接受。';
    case 'society':
      return '先做 3 件事：① 核对时间线 ② 分清事实和观点 ③ 看对普通人有什么影响。';
    case 'sports':
      return '别只报比分：① 关键数据 ② 争议判罚 ③ 下一场看点。';
    case 'film':
      return '别只写“好看 / 不好看”：① 一个细节 ② 一个争议点 ③ 值不值得看。';
    case 'music':
      return '别只夸“好听”：① 哪一句最抓人 ② 为什么出圈 ③ 适合谁听。';
    case 'gaming':
      return '别只报参数：① 玩法 ② 口碑 ③ 值不值得入手。';
    case 'business':
      return '别只转新闻：① 它做了什么 ② 影响谁 ③ 对行业意味着什么。';
    case 'life':
      return '别只跟风：① 为什么有共鸣 ② 你能提供什么新角度 ③ 怎么参与。';
    default:
      return '先问 3 个问题：① 为什么现在火 ② 谁在讨论 ③ 一周后还成立吗？';
  }
}

export function categoryFocus(trend) {
  switch (trend.categoryKey) {
    case 'ai':
      return '把工具放进真实工作流';
    case 'society':
      return '把事实和时间线讲清楚';
    case 'sports':
      return '把数据和争议点讲清楚';
    case 'film':
      return '给出你自己的判断';
    case 'music':
      return '讲清楚它为什么打动人';
    case 'gaming':
      return '帮别人决定值不值得玩';
    case 'business':
      return '看懂它对行业的影响';
    case 'life':
      return '找到情绪背后的共同点';
    default:
      return '给出一个别人没有的角度';
  }
}

/* -------------------------------------------------------------------------- */
/* 起源与详情                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * 分类背景(推断,不是事实):该类话题通常由什么引发。
 * 措辞用「通常」,并提醒用户通过搜索核实具体起因。
 */
const CATEGORY_ORIGIN_HINTS = {
  ai: '新模型或工具的发布与更新、实测对比、以及行业新闻的连锁讨论',
  gaming: '版本更新、赛事与直播热议、或新作发售',
  music: '新歌或专辑上线、演出与颁奖动态、以及粉丝应援活动',
  sports: '正在进行的比赛、赛果与争议判罚、转会或伤病消息',
  film: '新作上线、预告片发布、口碑与奖项讨论',
  society: '突发新闻、司法或政策进展、以及媒体集中报道',
  business: '公司公告、财报与产品发布、价格或市场波动',
  life: '节日与周期性话题(如周末问候)、共鸣型互动或挑战',
  other: '圈内梗、突发小事或需要结合搜索确认的特定事件',
};

const EVENT_PHASE = {
  新上榜: '刚刚进入视野',
  加速中: '正处于上升段',
  高位: '维持在高位',
  回落: '热度高峰已过',
  平稳: '走势平稳',
};

function fmtClock(iso) {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(date);
  } catch {
    return null;
  }
}

/**
 * 「起源与详情」第一段:榜单轨迹 —— 全部来自真实快照数据(系列时间、
 * 在榜时长、峰值排名、跨区分布、增长),加一句明确标注为推断的分类背景。
 * 不编造事件细节;具体起因引导用户通过搜索入口核实。
 * @returns {string} 中文段落
 */
export function buildOriginNote(trend) {
  if (!trend || typeof trend !== 'object') return '';
  const stats = trend.stats || {};
  const series = Array.isArray(trend.series) ? trend.series : [];
  const name = String(trend.name || '').trim() || '该话题';

  const bits = [];
  const firstClock = series.length ? fmtClock(series[0]?.t) : null;
  // trends24 pages provide 24 hourly snapshots — the observation window.
  const windowHours = 24;
  if (firstClock) {
    bits.push(`在本次 ${windowHours} 小时观察窗口内,最早于 ${firstClock} 进入 X 趋势榜`);
  } else {
    bits.push(`出现在本次 ${windowHours} 小时观察窗口的 X 趋势榜上`);
  }
  if (stats.durationHours != null) {
    bits.push(`已持续在榜 ${stats.durationHours} 小时${stats.appearances != null ? `(共出现 ${stats.appearances} 帧)` : ''}`);
  }
  if (stats.bestRank != null) {
    const currentRank = trend.rank != null ? `、当前第 ${trend.rank} 位` : '';
    bits.push(`最高冲到第 ${stats.bestRank} 位${currentRank}`);
  }
  const regionNames = Array.isArray(trend.regionNames) ? trend.regionNames.filter(Boolean) : [];
  if (regionNames.length > 1) {
    bits.push(`并在${regionNames.join('、')}等 ${regionNames.length} 个地区同时上榜`);
  } else if (regionNames.length === 1) {
    bits.push(`目前出现在${regionNames[0]}榜`);
  }
  if (stats.growthPct != null && stats.growthPct !== 0) {
    const win = growthWindowHours(series);
    bits.push(win != null ? `讨论量较 ${win} 小时前 ${fmtPct(stats.growthPct)}` : `讨论量较此前 ${fmtPct(stats.growthPct)}`);
  }
  const phase = EVENT_PHASE[stats.event];
  if (phase) bits.push(`该话题${phase}`);

  const hint = CATEGORY_ORIGIN_HINTS[trend.categoryKey];
  const categoryLine = hint
    ? `按分类推断,「${trend.category || '该类'}」话题通常源于${hint};这是通用规律,不是该话题的核实事实。`
    : '该话题暂未命中分类规则;具体起因请通过下方搜索入口核实。';

  return `${name} ${bits.join(',')}。${categoryLine}`;
}

/**
 * 起源核实入口:真实数据的三个外部来源链接(不在本页内编造事实)。
 */
export function buildOriginLinks(trend) {
  const name = String(trend?.name || '').trim();
  if (!name) return [];
  const enc = encodeURIComponent(name);
  return [
    { label: 'X 搜索', url: `https://twitter.com/search?q=${enc}` },
    { label: 'Google News', url: `https://news.google.com/search?q=${enc}` },
    { label: 'GetDayTrends 24h', url: `https://getdaytrends.com/trend/${enc}/` },
    { label: 'Wikipedia 搜索', url: `https://en.wikipedia.org/w/index.php?search=${enc}` },
  ];
}

/**
 * 选题包:6 条短帖 + 1 篇长文提纲 + 1 条 55 秒视频脚本。
 * 所有数字来自真实快照统计(mentions/growth/bestRank/duration),
 * 缺失时用中性措辞,不编造。
 */
export function buildPack(trend, tags) {
  const stats = trend.stats || {};
  const mentions = fmtMentions(stats.mentions);
  const bestRank = stats.bestRank ?? trend.rank ?? null;
  const regions = stats.regions ?? trend.regionCodes?.length ?? 1;
  const growth = stats.growthPct;
  const growthWindow = growthWindowHours(trend.series);
  const duration = stats.durationHours;
  const share = stats.sharePct;
  const regionNames = (trend.regionNames || []).slice(0, 2).join('、') || '多个地区';
  const angles = getAngles(trend, tags);
  const angle1 = angles[0] || `拆解：${trend.name} 为什么现在值得关注`;
  const angle2 = angles[1] || `对比：${trend.name} 和现有方案有什么不同`;
  const angle3 = angles[2] || `观点：${trend.name} 爆了，但真正值得看的是什么`;
  const hashtag = trend.hashtag ? ` ${trend.hashtag}` : '';
  const growthLabel = growthWindow != null ? `较 ${growthWindow} 小时前` : '较此前';

  const dataBits = [];
  if (mentions !== '—') dataBits.push(`讨论量 ${mentions}`);
  if (bestRank) dataBits.push(`最高第 ${bestRank} 位`);
  if (regions) dataBits.push(`${regions} 个地区上榜`);
  if (growth != null) dataBits.push(`${growthLabel} ${fmtPct(growth)}`);
  if (duration) dataBits.push(`在榜 ${duration} 小时`);
  const dataLine = dataBits.length ? dataBits.join('，') : '正在 X 趋势榜上被讨论';
  const rankLine = bestRank ? `冲到 X 趋势第 ${bestRank} 位` : '出现在 X 趋势榜上';
  const pointBits = [];
  if (mentions !== '—') pointBits.push(`讨论量 ${mentions}`);
  if (bestRank) pointBits.push(`峰值第 ${bestRank} 位`);
  if (duration) pointBits.push(`在榜 ${duration} 小时`);
  if (share != null) pointBits.push(`声量份额 ${Number(share).toFixed(1)}%`);
  if (!pointBits.length) pointBits.push('正在榜单上持续被讨论');
  const growthLine = growth != null
    ? `${growthLabel} ${fmtPct(growth)}`
    : (stats.rankDelta ? `排名变化 ${stats.rankDelta > 0 ? '+' : ''}${stats.rankDelta} 位` : '排名保持稳定');

  const shorts = [
    `${trend.name} 刚刚${rankLine}。\n过去 24 小时：${dataLine}。\n\n热度不是答案，但它说明讨论正在发生。先别急着下结论，把这条趋势放进你的选题清单里。${hashtag}`,
    `${angle1}\n\n${trend.name} 现在最值得看的，不是它有多热，而是它为什么会在这个时间点被推上来。\n\n我的判断：先看信号，再看结论。${hashtag}`,
    `如果你也在关注 ${trend.name}，先别急着转发。\n${categoryPractical(trend)}\n\n能过这三关，才值得做。${hashtag}`,
    `${angle2}\n\n别只看热度。看它解决了什么问题、代价是什么、谁在受益。\n\n${trend.name} 这一波，你站哪边？${hashtag}`,
    `关于 ${trend.name}，今天可以先记下这 3 个信号：\n1. ${pointBits[0] || dataLine}\n2. ${pointBits[1] || '仍在榜内'}\n3. ${pointBits[2] || '讨论还在继续'}\n\n信号比情绪更可靠。${hashtag}`,
    `${trend.name} 在 ${regions} 个地区同时上榜，${mentions !== '—' ? `讨论量 ${mentions}，` : ''}${growthLine}。\n你觉得这是短期热闹，还是下一个长期趋势？\n\n评论区说说你的判断。${hashtag}`,
  ];

  const longTitle = `${trend.name} 为什么突然刷屏？我拆了 24 小时的趋势数据`;
  const longText = [
    `引子\n${trend.name} 正在 X 上起量。${dataLine}。`,
    `01 发生了什么\n${trend.why || `${trend.name} 进入了当前的 X 趋势榜，${dataLine}。`}${share != null ? ` 声量份额约 ${Number(share).toFixed(1)}%，在当天的榜单里属于值得留意的位置。` : ''}`,
    `02 为什么是现在\n${trend.summary || '这条趋势在短时间内获得了跨地区关注。'}${growth != null ? ` 讨论量${growthLabel} ${fmtPct(growth)}，${stats.event || '走势'}。` : ''}`,
    `03 三个值得做的角度\n1. ${angle1}\n2. ${angle2}\n3. ${angle3}`,
    `04 风险与边界\n这份拆解只基于趋势榜的公开快照：没有推文正文，也没有账号级数据。发布前请核对原始语境，避免把热度当成事实；涉及公共事件时，优先引用可核实的来源。`,
    `结尾\n热度会退，真正值得做的是你能不能给出一个别人没有的角度。${trend.name} 给了你一个入口，剩下的靠你的判断。`,
  ].join('\n\n');

  const videoTitle = `${trend.name} · 55 秒口播脚本`;
  const videoText = [
    `0–3 秒｜钩子\n${trend.name} ${bestRank ? `冲到 X 趋势第 ${bestRank} 位` : '正在 X 上刷屏'}，但先别急着跟。`,
    `3–10 秒｜数据\n${trend.why || `${dataLine}。`}`,
    `10–30 秒｜三个看点\n1. ${angle1}\n2. ${angle2}\n3. ${angle3}`,
    `30–45 秒｜观点\n热度会退，真正值得做的是${categoryFocus(trend)}。先看信号，再看结论。`,
    `45–55 秒｜收尾\n想要完整选题包，评论区留「${trend.name.length > 14 ? trend.name.slice(0, 14) + '…' : trend.name}」。`,
    `拍摄提示\n屏幕录制趋势榜 + 数据图表 + 口播特写；字幕突出 ${mentions !== '—' ? mentions : '关键数据'}、${bestRank ? `第 ${bestRank} 位` : '榜单排名'}、${regions} 个地区。`,
  ].join('\n\n');

  return {
    trend,
    shorts,
    long: { title: longTitle, text: longText },
    video: { title: videoTitle, text: videoText },
  };
}
