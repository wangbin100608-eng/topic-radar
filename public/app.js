/* ==========================================================================
   选题雷达 — client
   Data: /api/dashboard (trends24.in snapshots + Brand24 metric framework)
   纯逻辑(转义/格式化/定位匹配/选题包)在 pack-core.js,可被 node:test 覆盖。
   ========================================================================== */

import {
  esc,
  fmtMentions,
  fmtPct,
  matchPositioning,
  matchScore,
  getPositioningLine,
  getTimingNote,
  getAngles,
  buildOriginNote,
  buildOriginLinks,
  buildPack,
} from './pack-core.js?v=10';

const LS = {
  tags: 'topic-radar:tags:v1',
  accounts: 'topic-radar:accounts:v1',
  saved: 'topic-radar:saved:v1',
  done: 'topic-radar:done:v1',
};

const DEFAULT_TAGS = ['AI 工具实测', 'Agent 搭建', '出海', '开源'];
const DEFAULT_ACCOUNTS = ['@Lonely_MH', '@Khazix0918', '@MiniBuilds'];
const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'tech', label: '科技' },
  { id: 'match', label: '贴合定位' },
  { id: 'rising', label: '还在涨' },
  { id: 'video', label: '适合视频' },
  { id: 'easy', label: '简单可做' },
  { id: 'untried', label: '没做过的' },
];
const BOARD_ORDER = ['global', 'united-states', 'united-kingdom', 'japan', 'india'];
const CATEGORY_COLORS = {
  ai: '#e25526',
  gaming: '#3d7d86',
  music: '#8a6b2f',
  sports: '#2f7454',
  film: '#a45a7a',
  tech: '#2f4a7d',
  society: '#486b84',
  business: '#6a5a9a',
  life: '#b07a3a',
  other: '#948d7e',
};
const REGION_LABELS = {
  'united-states': '美国',
  'united-kingdom': '英国',
  japan: '日本',
  india: '印度',
  worldwide: '全球榜',
};

const state = {
  data: null,
  boardId: 'global',
  filter: 'match',
  selectedId: null,
  page: 1,
  pageSize: 16,
  tags: loadArray(LS.tags, DEFAULT_TAGS.slice()),
  accounts: loadArray(LS.accounts, DEFAULT_ACCOUNTS.slice()),
  saved: normalizeTopicItems(loadArray(LS.saved, [])),
  done: normalizeTopicItems(loadArray(LS.done, [])),
  pack: null,
  packTab: 'short',
  origin: { key: null, status: 'idle', wiki: null, token: 0 },
  refreshing: false,
};

const el = {
  wireTicker: document.getElementById('wireTicker'),
  wireTime: document.getElementById('wireTime'),
  dateline: document.getElementById('dateline'),
  statRegions: document.getElementById('statRegions'),
  statSnapshots: document.getElementById('statSnapshots'),
  statTrends: document.getElementById('statTrends'),
  statRising: document.getElementById('statRising'),
  positionChips: document.getElementById('positionChips'),
  accountChips: document.getElementById('accountChips'),
  generateBtn: document.getElementById('generateBtn'),
  sourceGrid: document.getElementById('sourceGrid'),
  filters: document.getElementById('filters'),
  regionSelect: document.getElementById('regionSelect'),
  boardMeta: document.getElementById('boardMeta'),
  trendList: document.getElementById('trendList'),
  boardMore: document.getElementById('boardMore'),
  detail: document.getElementById('detail'),
  refreshBtn: document.getElementById('refreshBtn'),
  livePill: document.querySelector('.live-pill'),
  libraryCount: document.getElementById('libraryCount'),
  openLibrary: document.getElementById('openLibrary'),
  openSources: document.getElementById('openSources'),
  openSources2: document.getElementById('openSources2'),
  footerSources: document.getElementById('footerSources'),
  packDialog: document.getElementById('packDialog'),
  packTitle: document.getElementById('packTitle'),
  packKicker: document.getElementById('packKicker'),
  packSub: document.getElementById('packSub'),
  packTabs: document.getElementById('packTabs'),
  packContent: document.getElementById('packContent'),
  copyPackBtn: document.getElementById('copyPackBtn'),
  markDoneBtn: document.getElementById('markDoneBtn'),
  libraryDialog: document.getElementById('libraryDialog'),
  libraryBody: document.getElementById('libraryBody'),
  sourceDialog: document.getElementById('sourceDialog'),
  sourceBody: document.getElementById('sourceBody'),
  toast: document.getElementById('toast'),
};

/* --------------------------------------------------------------------------
   Utilities
   -------------------------------------------------------------------------- */

function icon(name, cls = 'icon') {
  return `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function loadArray(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function saveArray(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode / quota: the dashboard still works for this session.
  }
}

function normalizeTopicItems(items) {
  return (items || [])
    .map((item) => {
      if (typeof item === 'string') return { id: item, name: item, category: '', heat: null };
      if (item && typeof item === 'object' && item.id) return item;
      return null;
    })
    .filter(Boolean);
}

function snapshotTopic(trend) {
  return {
    id: trend.id,
    name: trend.name,
    category: trend.category || '',
    heat: trend.heat ?? null,
    savedAt: Date.now(),
  };
}

function isSaved(id) {
  return state.saved.some((item) => item.id === id);
}

function isDone(id) {
  return state.done.some((item) => item.id === id);
}

function mentionsDisplay(trend) {
  return trend?.stats?.mentions == null ? '未计数' : fmtMentions(trend.stats.mentions);
}

function fmtTime(iso) {
  if (!iso) return '--:--';
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '--:--';
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(date);
  } catch {
    return '--:--';
  }
}

function fmtDateline(iso) {
  if (!iso) return '正在读取今日数据…';
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '正在读取今日数据…';
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        weekday: 'short',
      })
        .formatToParts(date)
        .map((part) => [part.type, part.value])
    );
    return `${parts.year} 年 ${parts.month} 月 ${parts.day} 日 · ${parts.weekday}`;
  } catch {
    return '正在读取今日数据…';
  }
}

function eventClass(event) {
  return {
    新上榜: 'new',
    加速中: 'hot',
    高位: 'high',
    回落: 'fall',
    平稳: 'flat',
  }[event] || 'flat';
}

function sentimentLabel(sentiment) {
  return { positive: '正向', negative: '负向', neutral: '中性' }[sentiment] || '中性';
}

function categoryColor(trend) {
  return CATEGORY_COLORS[trend.categoryKey] || CATEGORY_COLORS.other;
}

function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.add('is-visible');
  window.clearTimeout(showToast._timer);
  showToast._timer = window.setTimeout(() => {
    el.toast.classList.remove('is-visible');
  }, 2200);
}

async function copyText(text) {
  const value = String(text ?? '');
  if (!value) return;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
      showToast('已复制');
      return;
    }
  } catch {
    // Fall through to the textarea fallback.
  }
  const ta = document.createElement('textarea');
  ta.value = value;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-1000px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    showToast('已复制');
  } catch {
    showToast('复制失败，请手动选择文本');
  }
  ta.remove();
}

/* --------------------------------------------------------------------------
   Data access
   -------------------------------------------------------------------------- */

function getBoard() {
  const boards = state.data?.boards || {};
  return boards[state.boardId] || boards.global || { trends: [] };
}

function getGlobalBoard() {
  return state.data?.boards?.global || { trends: [] };
}

function getFiltered() {
  const list = getBoard().trends || [];
  switch (state.filter) {
    case 'match': {
      if (!state.tags.length) return list;
      return list
        .filter((t) => matchPositioning(t, state.tags).length > 0)
        .slice()
        .sort((a, b) => matchScore(b, state.tags) - matchScore(a, state.tags) || (b.heat ?? 0) - (a.heat ?? 0) || (a.rank ?? 999) - (b.rank ?? 999));
    }
    case 'tech':
      // 科技板块：AI 科技 + 科技（数码/芯片/手机/航天等非 AI 科技）。
      return list.filter((t) => t.categoryKey === 'ai' || t.categoryKey === 'tech');
    case 'rising':
      return list.filter((t) => t.rising);
    case 'video':
      return list.filter((t) => t.videoFit);
    case 'easy':
      return list.filter((t) => t.easyFit);
    case 'untried':
      return list.filter((t) => !isDone(t.id));
    default:
      return list;
  }
}

function ensureSelection() {
  const list = getFiltered();
  if (!list.some((t) => t.id === state.selectedId)) {
    state.selectedId = list[0]?.id || null;
    state.page = 1;
  }
}

function getSelected() {
  const list = getFiltered();
  return list.find((t) => t.id === state.selectedId) || list[0] || null;
}

function filterCounts() {
  const list = getBoard().trends || [];
  return {
    all: list.length,
    tech: list.filter((t) => t.categoryKey === 'ai' || t.categoryKey === 'tech').length,
    match: state.tags.length ? list.filter((t) => matchPositioning(t, state.tags).length > 0).length : list.length,
    rising: list.filter((t) => t.rising).length,
    video: list.filter((t) => t.videoFit).length,
    easy: list.filter((t) => t.easyFit).length,
    untried: list.filter((t) => !isDone(t.id)).length,
  };
}

async function fetchDashboard(force = false) {
  const res = await fetch(`/api/dashboard${force ? '?refresh=1' : ''}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`数据服务返回 ${res.status}`);
  const data = await res.json();
  if (!data || data.ok === false) throw new Error(data?.error || '数据服务返回异常');
  return data;
}

/* --------------------------------------------------------------------------
   Render: header / brief / sources
   -------------------------------------------------------------------------- */

function renderHeaderMeta() {
  const data = state.data;
  if (!data) return;
  const globalBoard = getGlobalBoard();
  const t24 = data.sources?.trends24 || {};
  const regions = Array.isArray(t24.regions) ? t24.regions.filter((r) => r.ok) : [];
  const snapshots = Math.max(0, ...regions.map((r) => Number(r.snapshots) || 0));
  const latest = data.dataTimestamp || data.generatedAt;
  const stale = Boolean(data.cache?.stale);

  el.dateline.textContent = fmtDateline(new Date().toISOString());
  el.wireTime.textContent = `更新 ${fmtTime(latest)}`;
  const focus = getFiltered().slice(0, 3);
  el.wireTicker.textContent = focus.length
    ? `当前焦点：${focus.map((t) => t.name).join(' / ')}`
    : (globalBoard.trends?.length ? '当前筛选暂无话题' : '等待趋势数据');
  el.statRegions.textContent = regions.length || '—';
  el.statSnapshots.textContent = snapshots || '—';
  el.statTrends.textContent = globalBoard.trends?.length ?? '—';
  el.statRising.textContent = globalBoard.trends?.filter((t) => t.rising).length ?? '—';

  if (el.livePill) {
    el.livePill.classList.toggle('is-stale', stale);
    el.livePill.innerHTML = `<span class="live-pill__dot" aria-hidden="true"></span>${stale ? '缓存' : '实时'}`;
  }
}

function renderBrief() {
  const tags = [...new Set([...DEFAULT_TAGS, ...state.tags])];
  el.positionChips.innerHTML = tags
    .map(
      (tag) =>
        `<button class="chip" type="button" data-tag="${esc(tag)}" aria-pressed="${state.tags.includes(tag)}"><span class="chip__dot" aria-hidden="true"></span>${esc(tag)}</button>`
    )
    .join('') + `<button class="chip chip--add" type="button" data-add-tag="1"><span class="chip__dot" aria-hidden="true"></span>添加定位</button>`;

  el.accountChips.innerHTML = state.accounts
    .map(
      (account) =>
        `<span class="chip chip--account"><span class="chip__dot" aria-hidden="true" style="background:var(--blue)"></span>${esc(account)}</span>`
    )
    .join('') + `<button class="chip chip--add" type="button" data-add-account="1"><span class="chip__dot" aria-hidden="true"></span>添加账号</button>`;

  if (el.generateBtn) {
    el.generateBtn.disabled = !state.data || !getSelected();
  }
}

function staticSourceCards() {
  return [
    { monogram: 'X', name: 'X / Twitter', status: '未接', statusClass: 'off', value: '—', unit: '未接入', detail: '等待趋势数据', foot: 'trends24.in', active: false },
    { monogram: 'B24', name: 'Brand24', status: '未接', statusClass: 'off', value: '—', unit: '未接入', detail: '等待指标口径', foot: 'brand24.com', active: false },
    { monogram: 'GDT', name: 'GetDayTrends', status: '未接', statusClass: 'off', value: '—', unit: '未接入', detail: '24h 推文量补充', foot: 'getdaytrends.com', active: false },
    { monogram: 'GTR', name: 'GlobalTrendRadar', status: '未接', statusClass: 'off', value: '—', unit: '未接入', detail: '信号源目录', foot: 'globaltrendradar.com', active: false },
    { monogram: 'YT', name: 'YouTube', status: '未接', statusClass: 'off', value: '—', unit: '未接入', detail: '待接 YouTube Data API', foot: '未配置', active: false },
    { monogram: 'TT', name: 'TikTok', status: '未接', statusClass: 'off', value: '—', unit: '未接入', detail: '待接官方数据源', foot: '未配置', active: false },
    { monogram: 'R', name: 'Reddit', status: '未接', statusClass: 'off', value: '—', unit: '未接入', detail: '待接 Reddit API', foot: '未配置', active: false },
    { monogram: '红', name: '小红书', status: '未接', statusClass: 'off', value: '—', unit: '未接入', detail: '待接官方数据源', foot: '未配置', active: false },
    { monogram: '抖', name: '抖音', status: '未接', statusClass: 'off', value: '—', unit: '未接入', detail: '待接官方数据源', foot: '未配置', active: false },
  ];
}

function sourceCardHtml(card) {
  return `
    <div class="source-card ${card.active ? 'source-card--active' : 'source-card--off'}" ${card.active ? 'data-open-sources="1" role="button" tabindex="0"' : ''}>
      <div class="source-card__top">
        <span class="source-card__monogram">${esc(card.monogram)}</span>
        <span class="source-card__name">${esc(card.name)}</span>
        <span class="source-card__status status--${card.statusClass}">${esc(card.status)}</span>
      </div>
      <div class="source-card__value">${esc(card.value)}</div>
      <div class="source-card__unit">${esc(card.unit)}</div>
      <div class="source-card__detail">${esc(card.detail)}</div>
      <div class="source-card__foot">${esc(card.foot)}</div>
    </div>`;
}

function gdtCard(g) {
  if (!g?.ok) {
    return [{ monogram: 'GDT', name: 'GetDayTrends', status: '未接', statusClass: 'off', value: '—', unit: '未接入', detail: '24h 推文量补充', foot: 'getdaytrends.com', active: false }];
  }
  const okRegions = (g.regions || []).filter((r) => r.ok).length;
  return [{
    monogram: 'GDT',
    name: 'GetDayTrends',
    status: '补充',
    statusClass: 'framework',
    value: g.filledCounts || 0,
    unit: '条讨论量补齐',
    detail: `${okRegions} 个地区 · 24h 推文量口径`,
    foot: 'getdaytrends.com',
    active: true,
  }];
}

function gtrCard(g) {
  if (!g?.ok) {
    return [{ monogram: 'GTR', name: 'GlobalTrendRadar', status: '未接', statusClass: 'off', value: '—', unit: '未接入', detail: '信号源目录', foot: 'globaltrendradar.com', active: false }];
  }
  return [{
    monogram: 'GTR',
    name: 'GlobalTrendRadar',
    status: '目录',
    statusClass: 'framework',
    value: g.toolCount || 0,
    unit: '项候选信号源',
    detail: `${g.regionCount} 个地区分组 · 仅目录导航`,
    foot: 'globaltrendradar.com',
    active: true,
  }];
}

function renderSources() {
  const data = state.data;
  if (!data) {
    el.sourceGrid.innerHTML = staticSourceCards().map(sourceCardHtml).join('');
    return;
  }
  const t24 = data.sources?.trends24 || {};
  const b = data.sources?.brand24 || {};
  const g = data.sources?.getdaytrends || null;
  const g2 = data.sources?.globaltrendradar || null;
  const regions = (t24.regions || []).filter((r) => r.ok);
  const snapshots = Math.max(0, ...regions.map((r) => Number(r.snapshots) || 0));
  const latest = data.dataTimestamp || data.generatedAt;
  const globalCount = getGlobalBoard().trends?.length ?? 0;
  const bStats = b.stats || [];
  const bStatLine = `${bStats[0]?.value || '25M+'} 信源 · ${bStats[1]?.value || '867M'} 帖/日`;
  const stale = Boolean(data.cache?.stale);

  const cards = [
    {
      monogram: 'X',
      name: 'X / Twitter',
      status: stale ? '缓存' : '实时',
      statusClass: stale ? 'framework' : 'live',
      value: globalCount || '—',
      unit: '条在榜话题',
      detail: `${regions.length} 个地区 · ${snapshots} 帧快照`,
      foot: `trends24.in · ${fmtTime(latest)}`,
      active: true,
    },
    {
      monogram: 'B24',
      name: 'Brand24',
      status: '口径',
      statusClass: 'framework',
      value: (b.metrics?.length || 12),
      unit: '项监测指标',
      detail: bStatLine,
      foot: 'brand24.com',
      active: true,
    },
    ...gdtCard(g),
    ...gtrCard(g2),
    ...staticSourceCards().slice(4),
  ];
  el.sourceGrid.innerHTML = cards.map(sourceCardHtml).join('');
}

/* --------------------------------------------------------------------------
   Render: filters / region / list
   -------------------------------------------------------------------------- */

function renderFilters() {
  const counts = filterCounts();
  el.filters.innerHTML = FILTERS.map(
    (filter) =>
      `<button class="tab" type="button" role="tab" data-filter="${filter.id}" aria-selected="${state.filter === filter.id}">${filter.label}<span class="tab__count">${counts[filter.id] ?? 0}</span></button>`
  ).join('');
}

function renderRegionSelect() {
  const boards = state.data?.boards || {};
  const ids = BOARD_ORDER.filter((id) => boards[id]);
  el.regionSelect.innerHTML = ids
    .map((id) => `<option value="${esc(id)}">${esc(boards[id].label || REGION_LABELS[id] || id)}</option>`)
    .join('');
  if (ids.includes(state.boardId)) el.regionSelect.value = state.boardId;
}

function renderList() {
  const data = state.data;
  if (!data) return;
  const board = getBoard();
  const list = getFiltered();
  const filterLabel = FILTERS.find((f) => f.id === state.filter)?.label || '全部';
  const latest = board.latestAt || data.dataTimestamp || data.generatedAt;
  const stale = Boolean(data.cache?.stale);

  el.boardMeta.innerHTML = [
    `<span>共 ${list.length} 条</span>`,
    state.filter !== 'all' ? `<span class="dot" aria-hidden="true"></span><span>筛选：${esc(filterLabel)}</span>` : '',
    `<span class="dot" aria-hidden="true"></span><span>${state.filter === 'match' ? '按定位匹配 + 热度排序' : '按热度排序'}</span>`,
    `<span class="dot" aria-hidden="true"></span><span>最近快照 ${fmtTime(latest)}</span>`,
    stale ? `<span class="dot" aria-hidden="true"></span><span class="stale">缓存数据</span>` : '',
  ].filter(Boolean).join('');

  if (!list.length) {
    el.trendList.innerHTML = `
      <div class="board__empty">
        <strong>这个筛选下暂时没有话题</strong>
        <p>换一个筛选，或者回到「全部」看看。</p>
        <button class="btn btn--ghost btn--sm" type="button" data-reset-filter="1">查看全部</button>
      </div>`;
    el.boardMore.innerHTML = '';
    return;
  }

  const shown = list.slice(0, state.page * state.pageSize);
  el.trendList.innerHTML = shown
    .map((trend, index) => {
      const selected = trend.id === state.selectedId;
      const event = trend.stats?.event || '平稳';
      const eventHtml = event !== '平稳'
        ? `<span class="tag tag--event event--${eventClass(event)}">${esc(event)}</span>`
        : '';
      const regionText = (trend.regionCodes || []).join(' · ');
      const duration = trend.stats?.durationHours;
      return `
        <div class="trend-item" role="listitem">
          <button class="trend-row ${selected ? 'is-selected' : ''}" type="button" data-id="${esc(trend.id)}" aria-pressed="${selected}" title="${esc(trend.name)}">
            <span class="trend-rank">${pad2(index + 1)}</span>
            <span class="trend-main">
              <span class="trend-title">${esc(trend.name)}</span>
              <span class="trend-meta">
                <span class="tag tag--cat" style="--cat-color:${categoryColor(trend)}">${esc(trend.category || '其他')}</span>
                ${eventHtml}
                ${regionText ? `<span class="tag tag--region">${esc(regionText)}</span>` : ''}
              </span>
            </span>
            <span class="trend-metric"><em>讨论量</em><strong>${mentionsDisplay(trend)}</strong></span>
            <span class="trend-metric trend-metric--duration"><em>在榜</em><strong>${duration ? `${duration}h` : '—'}</strong></span>
            <span class="trend-metric"><em>热度</em><strong>${trend.heat ?? '—'}</strong></span>
            ${sparkSvg(trend)}
            <span class="trend-arrow">${icon('arrow', 'icon icon--sm')}</span>
          </button>
        </div>`;
    })
    .join('');

  const remaining = list.length - shown.length;
  if (remaining > 0) {
    el.boardMore.innerHTML = `<button type="button" data-load-more="1">展开更多 · 还有 ${remaining} 条 ${icon('chevron', 'icon icon--sm')}</button>`;
  } else if (state.page > 1) {
    el.boardMore.innerHTML = `<button type="button" data-collapse="1">收起列表</button>`;
  } else {
    el.boardMore.innerHTML = '';
  }
}

/* --------------------------------------------------------------------------
   SVG charts
   -------------------------------------------------------------------------- */

function buildChartData(trend) {
  const series = Array.isArray(trend.series) ? trend.series.filter((p) => p && p.t) : [];
  const counts = series.filter((p) => Number.isFinite(p.count));
  if (counts.length >= 2) {
    return {
      label: '讨论量走势',
      points: counts.map((p) => ({ t: p.t, v: p.count })),
      fmt: fmtMentions,
      invert: false,
    };
  }
  const ranks = series.filter((p) => Number.isFinite(p.rank));
  if (ranks.length >= 2) {
    return {
      label: '排名走势 · 越小越靠前',
      // Rank is inverted: lower is better. The caption below clarifies it.
      points: ranks.map((p) => ({ t: p.t, v: p.rank })),
      fmt: (v) => `#${v}`,
      invert: true,
    };
  }
  return null;
}

function sparkSvg(trend) {
  const chart = buildChartData(trend);
  const width = 64;
  const height = 28;
  if (!chart) {
    return `<svg class="trend-spark" viewBox="0 0 ${width} ${height}" aria-hidden="true"><line x1="3" y1="14" x2="61" y2="14" stroke="#dcd4c4" stroke-width="1.2"/></svg>`;
  }
  const vals = chart.points.map((p) => p.v);
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const padX = 3;
  const padY = 4;
  const x = (i) => padX + (i / (vals.length - 1)) * (width - padX * 2);
  const y = (v) => {
    const norm = (v - min) / (max - min);
    return chart.invert
      ? padY + norm * (height - padY * 2)
      : height - padY - norm * (height - padY * 2);
  };
  const line = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(vals.length - 1).toFixed(1)} ${height - padY} L${x(0).toFixed(1)} ${height - padY} Z`;
  const color = trend.rising ? '#e25526' : '#8f8878';
  const lastX = x(vals.length - 1).toFixed(1);
  const lastY = y(vals[vals.length - 1]).toFixed(1);
  return `<svg class="trend-spark" viewBox="0 0 ${width} ${height}" aria-hidden="true">
    <path d="${area}" fill="${color}" opacity="0.1"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${lastX}" cy="${lastY}" r="2" fill="${color}"/>
  </svg>`;
}

function renderDetailChart(trend) {
  const chart = buildChartData(trend);
  if (!chart) {
    return `<div class="detail__chart"><div class="chart-caption"><span>热度轨迹</span><span>快照不足</span></div></div>`;
  }
  const W = 360;
  const H = 112;
  const padL = 7;
  const padR = 7;
  const padT = 10;
  const padB = 22;
  const vals = chart.points.map((p) => p.v);
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const x = (i) => padL + (i / (vals.length - 1)) * (W - padL - padR);
  const y = (v) => {
    const norm = (v - min) / (max - min);
    return chart.invert
      ? padT + norm * (H - padT - padB)
      : H - padB - norm * (H - padT - padB);
  };
  const line = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(vals.length - 1).toFixed(1)} ${H - padB} L${x(0).toFixed(1)} ${H - padB} Z`;
  const first = chart.fmt(vals[0]);
  const last = chart.fmt(vals[vals.length - 1]);
  const firstTime = fmtTime(chart.points[0].t);
  const lastTime = fmtTime(chart.points[chart.points.length - 1].t);
  const grid = [padT, (padT + H - padB) / 2, H - padB]
    .map((gy) => `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" stroke="#e6dfd2" stroke-width="1" stroke-dasharray="2 4"/>`)
    .join('');
  const lastX = x(vals.length - 1).toFixed(1);
  const lastY = y(vals[vals.length - 1]).toFixed(1);
  return `
    <div class="detail__chart">
      <div class="chart-caption"><span>${esc(chart.label)}</span><span>${esc(first)} → ${esc(last)}</span></div>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(chart.label)}，从 ${esc(first)} 到 ${esc(last)}">
        <defs>
          <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#e25526" stop-opacity="0.24"/>
            <stop offset="100%" stop-color="#e25526" stop-opacity="0"/>
          </linearGradient>
        </defs>
        ${grid}
        <path d="${area}" fill="url(#chartGrad)"/>
        <path d="${line}" fill="none" stroke="#e25526" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="${lastX}" cy="${lastY}" r="3" fill="#e25526" stroke="#fbfaf6" stroke-width="1.5"/>
        <text x="${padL}" y="${H - 5}" font-size="8" fill="#948d7e" font-family="Noto Sans SC, sans-serif">${esc(firstTime)}</text>
        <text x="${W - padR}" y="${H - 5}" text-anchor="end" font-size="8" fill="#948d7e" font-family="Noto Sans SC, sans-serif">${esc(lastTime)}</text>
      </svg>
    </div>`;
}

/* --------------------------------------------------------------------------
   Positioning logic
   -------------------------------------------------------------------------- */

/* --------------------------------------------------------------------------
   Detail panel
   -------------------------------------------------------------------------- */

function renderDetail() {
  const trend = getSelected();
  if (!trend) {
    el.detail.innerHTML = `<div class="detail__empty">从左侧榜单里选一个话题，这里会展开它的数据信号和选题角度。</div>`;
    return;
  }
  const data = state.data;
  const event = trend.stats?.event || '平稳';
  const saved = isSaved(trend.id);
  const done = isDone(trend.id);
  const angles = getAngles(trend, state.tags);
  const positioning = getPositioningLine(trend, state.tags);
  const why = [
    trend.why || '这条趋势正在榜单上，但还需要更多上下文来判断。',
    positioning,
    getTimingNote(trend),
  ].filter(Boolean).join(' ');
  const mentions = mentionsDisplay(trend);
  const volumeSource = trend.stats?.volumeSource || null;
  const share = trend.stats?.sharePct != null ? `${Number(trend.stats.sharePct).toFixed(1)}%` : '—';
  const bestRank = trend.stats?.bestRank != null ? `#${trend.stats.bestRank}` : '—';
  const regions = trend.stats?.regions != null ? `${trend.stats.regions} 区` : '—';
  const regionNames = (trend.regionNames || []).join('、');
  const sentiment = trend.stats?.sentiment || 'neutral';
  const growth = trend.stats?.growthPct;
  const rankDelta = trend.stats?.rankDelta ?? 0;
  const momentumValue = growth != null ? fmtPct(growth) : (rankDelta ? `${rankDelta > 0 ? '↑' : '↓'}${Math.abs(rankDelta)}` : '—');
  const momentumScore = clamp(50 + (growth ?? 0) * 1.2 + rankDelta * 4, 0, 100);
  const crossScore = clamp(((trend.stats?.regions || 0) / 5) * 100, 0, 100);
  const sentimentScore = sentiment === 'positive' ? 82 : sentiment === 'negative' ? 26 : 55;
  const sentimentClass = sentiment === 'positive' ? ' signal-fill--green' : '';
  const xUrl = trend.xUrl || `https://twitter.com/search?q=${encodeURIComponent(trend.name)}`;
  const latestTime = fmtTime(getBoard().latestAt || data?.dataTimestamp);
  const filtered = getFiltered();
  const displayRank = filtered.findIndex((t) => t.id === trend.id) + 1 || trend.rank || 0;

  el.detail.innerHTML = `
    <div class="detail__top">
      <p class="detail__kicker"><span class="idx">#${pad2(displayRank)}</span> 话题详情</p>
      <span class="detail__source">trends24.in · ${esc(latestTime)}</span>
    </div>
    <h2>${esc(trend.name)}</h2>
    <div class="detail__meta">
      <span class="detail__badge">${esc(trend.category || '其他')}</span>
      ${event !== '平稳' ? `<span class="detail__badge detail__badge--hot">${esc(event)}</span>` : ''}
      ${(trend.regionCodes || []).length ? `<span class="detail__badge">${esc(trend.regionCodes.join(' · '))}</span>` : ''}
      <span class="detail__badge">${esc(sentimentLabel(sentiment))}</span>
    </div>

    <div class="detail__section-label"><span>为什么值得做</span></div>
    <p class="detail__why">${esc(why)}</p>

    <div class="detail__section-label"><span>起源与详情</span><span>内容起源 · 背景资料自动查询</span></div>
    <div class="detail__origin" id="originBox">${originBoxHtml(trend)}</div>

    <div class="detail__stats">
      <div class="detail-stat">
        <span class="detail-stat__value">${esc(mentions)}</span>
        <span class="detail-stat__label">讨论量</span>
        <span class="detail-stat__sub">${volumeSource === 'getdaytrends' ? '来自 getdaytrends · 24h 累计' : '来自当次 X 趋势快照'}</span>
      </div>
      <div class="detail-stat">
        <span class="detail-stat__value">${esc(share)}</span>
        <span class="detail-stat__label">声量份额</span>
        <span class="detail-stat__sub">占当前榜单讨论量</span>
      </div>
      <div class="detail-stat">
        <span class="detail-stat__value">${esc(bestRank)}</span>
        <span class="detail-stat__label">峰值排名</span>
        <span class="detail-stat__sub">24 小时内最高</span>
      </div>
      <div class="detail-stat">
        <span class="detail-stat__value">${esc(regions)}</span>
        <span class="detail-stat__label">跨区覆盖</span>
        <span class="detail-stat__sub">${esc(regionNames || '当前地区')}</span>
      </div>
    </div>

    <div class="detail__section-label"><span>Brand24 监测信号</span><span>口径</span></div>
    <div class="signal-console">
      <div class="signal-console__head">
        <span class="signal-console__title">SIGNAL CONSOLE</span>
        <span class="signal-console__badge">Brand24 口径 · 规则估算</span>
      </div>
      <div class="signal-row">
        <span class="signal-row__label">讨论热度</span>
        <span class="signal-track" aria-hidden="true"><span class="signal-fill" style="width:${trend.heat ?? 0}%"></span></span>
        <span class="signal-row__value">${trend.heat ?? '—'}</span>
      </div>
      <div class="signal-row">
        <span class="signal-row__label">上升动能</span>
        <span class="signal-track" aria-hidden="true"><span class="signal-fill" style="width:${momentumScore.toFixed(0)}%"></span></span>
        <span class="signal-row__value">${esc(momentumValue)}</span>
      </div>
      <div class="signal-row">
        <span class="signal-row__label">跨区扩散</span>
        <span class="signal-track" aria-hidden="true"><span class="signal-fill signal-fill--green" style="width:${crossScore.toFixed(0)}%"></span></span>
        <span class="signal-row__value">${trend.stats?.regions ?? 0}/5</span>
      </div>
      <div class="signal-row">
        <span class="signal-row__label">情绪倾向</span>
        <span class="signal-track" aria-hidden="true"><span class="signal-fill${sentimentClass}" style="width:${sentimentScore}%"></span></span>
        <span class="signal-row__value signal-row__value--text">${esc(sentimentLabel(sentiment))}</span>
      </div>
      <p class="signal-console__note">讨论量取自 trends24.in 快照；情绪为关键词词典粗分类；未接入推文正文与账号级数据。</p>
    </div>

    <div class="detail__section-label"><span>热度轨迹</span><span>24h 快照</span></div>
    ${renderDetailChart(trend)}

    <div class="detail__section-label"><span>选题角度</span><span>点右侧复制</span></div>
    <div class="detail__angles">
      ${angles.map((angle) => `
        <div class="angle">
          <span class="angle__dot" aria-hidden="true"></span>
          <span class="angle__text">${esc(angle)}</span>
          <button class="angle__copy" type="button" data-copy="${esc(angle)}" aria-label="复制这个角度">${icon('copy', 'icon icon--xs')}</button>
        </div>`).join('')}
    </div>

    <div class="detail__actions">
      <button class="btn btn--primary" type="button" id="detailGenerate">${icon('spark', 'icon icon--sm')}<span>生成选题包</span></button>
      <a class="btn btn--ghost" href="${esc(xUrl)}" target="_blank" rel="noreferrer">在 X 查看 ${icon('external', 'icon icon--sm')}</a>
      <button class="btn btn--ghost ${saved ? 'is-saved' : ''}" type="button" id="detailSave" aria-pressed="${saved}">${icon('bookmark', 'icon icon--sm')}<span>${saved ? '已收藏' : '收藏'}</span></button>
    </div>
    <p class="detail__footnote">来源：trends24.in${volumeSource === 'getdaytrends' ? ' · 讨论量由 getdaytrends 补齐（24h 口径）' : ''} · 最近快照 ${esc(latestTime)} · 监测口径：Brand24。情绪与角度为规则化估算，发布前请核对原始语境。 <button class="inline-action ${done ? 'is-done' : ''}" type="button" id="detailDone" aria-pressed="${done}">${done ? '已标记为已做' : '标记为已做'}</button></p>`;

  loadOrigin(trend);
}

/* --------------------------------------------------------------------------
   起源与详情:话题内容起源(名称形态+分类语境,推断标注) + Wikipedia 词条
   (有出处才显示,命中时作为主体)
   -------------------------------------------------------------------------- */

const WIKI_LANG_NAMES = { zh: '中文', en: '英文', ja: '日文' };

function wikiStateHtml(origin) {
  if (origin.status === 'loading') {
    return `<p class="origin-wiki origin-wiki--pending">正在查询该话题的百科词条…</p>`;
  }
  if (origin.status === 'loaded' && origin.wiki) {
    const wiki = origin.wiki;
    const isZh = wiki.contentLang === 'zh' || wiki.host === 'zh';
    const langName = WIKI_LANG_NAMES[wiki.contentLang || wiki.host] || '外文';
    // 中文词条（直接命中或语言链接升级）：词条内容即起源主体。
    if (isZh) {
      const desc = wiki.description ? ` — ${esc(wiki.description)}` : '';
      return `<p class="origin-wiki"><span class="origin-wiki__lead">内容起源 · ${esc(wiki.title || '')}${desc}</span>${esc(wiki.extract)}<span class="origin-wiki__src">来源：<a href="${esc(wiki.url || '')}" target="_blank" rel="noreferrer">Wikipedia</a></span></p>`;
    }
    // 暂无中文版本：中文框架说明 + 原文摘要（不机翻、不编造）。
    return `<p class="origin-wiki"><span class="origin-wiki__lead">内容起源（${langName}维基暂无中文版本，以下为原文摘要）</span>${esc(wiki.extract)}<span class="origin-wiki__src">来源：<a href="${esc(wiki.url || '')}" target="_blank" rel="noreferrer">${langName} Wikipedia · ${esc(wiki.title || '')}</a></span></p>`;
  }
  if (origin.status === 'none') {
    return `<p class="origin-wiki origin-wiki--miss">Wikipedia 没有匹配的背景资料（hashtags、圈内梗常无词条）；具体起因请通过下方入口核实。</p>`;
  }
  if (origin.status === 'error') {
    return `<p class="origin-wiki origin-wiki--miss">背景资料查询失败（网络原因）；具体起因请通过下方入口核实。</p>`;
  }
  return '';
}

function originBoxHtml(trend) {
  // Wiki state is per-topic: only use it when it belongs to this exact trend,
  // otherwise show the pending state (never another topic's background).
  const origin = state.origin.key === trend.id ? state.origin : { status: 'loading' };
  const wikiLoaded = origin.status === 'loaded' && origin.wiki;
  const note = `<p class="origin-note">${esc(buildOriginNote(trend))}</p>`;
  const wiki = wikiStateHtml(origin);
  // When the encyclopedia has content for this topic, it IS the origin answer
  // and leads the section; the note paragraph follows as context.
  return `
    ${wikiLoaded ? wiki : note}
    ${wikiLoaded ? note : wiki}
    <div class="origin-links">${buildOriginLinks(trend)
      .map((link) => `<a href="${esc(link.url)}" target="_blank" rel="noreferrer">${esc(link.label)}</a>`)
      .join('')}</div>`;
}

function renderOriginBox() {
  const trend = getSelected();
  const box = document.getElementById('originBox');
  if (!box || !trend || trend.id !== state.origin.key) return;
  box.innerHTML = originBoxHtml(trend);
}

async function loadOrigin(trend) {
  if (!trend?.name) return;
  const key = trend.id;
  if (state.origin.key === key) {
    // In-flight for this topic → nothing to do; finished → just re-render.
    if (state.origin.status !== 'loading') renderOriginBox();
    return;
  }
  state.origin = { key, status: 'loading', wiki: null, token: state.origin.token + 1 };
  renderOriginBox();
  const token = state.origin.token;
  try {
    const res = await fetch(`/api/origin?name=${encodeURIComponent(trend.name)}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    const data = await res.json().catch(() => null);
    if (state.origin.token !== token || state.origin.key !== key) return;
    if (res.ok && data?.ok && data?.extract) {
      state.origin = { ...state.origin, status: 'loaded', wiki: data };
    } else {
      state.origin = { ...state.origin, status: 'none', wiki: null };
    }
  } catch {
    if (state.origin.token !== token || state.origin.key !== key) return;
    state.origin = { ...state.origin, status: 'error', wiki: null };
  }
  renderOriginBox();
}

/* --------------------------------------------------------------------------
   Topic pack
   -------------------------------------------------------------------------- */

function packCard(label, text, kind, index) {
  return `
    <div class="pack-card">
      <div class="pack-card__top">
        <span class="pack-card__label">${esc(label)}</span>
        <button class="pack-copy" type="button" data-copy-kind="${kind}" data-copy-index="${index}">${icon('copy')}复制</button>
      </div>
      <p class="pack-card__text">${esc(text)}</p>
    </div>`;
}

function renderPackDialog() {
  const pack = state.pack;
  if (!pack) return;
  const trend = pack.trend;
  el.packKicker.textContent = '选题包';
  el.packTitle.textContent = trend.name;
  el.packSub.textContent = `基于 ${trend.stats?.regions || 1} 个地区 · 在榜 ${trend.stats?.durationHours || 1} 小时 · 数字来自本次快照`;
  const tabs = [
    { id: 'short', label: '小号短帖', count: pack.shorts.length },
    { id: 'long', label: '大号长文', count: 1 },
    { id: 'video', label: '视频脚本', count: 1 },
  ];
  el.packTabs.innerHTML = tabs
    .map(
      (tab) =>
        `<button class="pack-tab" type="button" role="tab" data-pack-tab="${tab.id}" aria-selected="${state.packTab === tab.id}">${tab.label}<span class="tab__count">${tab.count}</span></button>`
    )
    .join('');

  if (state.packTab === 'short') {
    el.packContent.innerHTML = pack.shorts
      .map((text, i) => packCard(`短帖 ${pad2(i + 1)} / ${pad2(pack.shorts.length)}`, text, 'short', i))
      .join('');
  } else if (state.packTab === 'long') {
    el.packContent.innerHTML = `
      <div class="pack-card pack-card--long">
        <div class="pack-card__top">
          <span class="pack-card__label">大号长文 · 提纲</span>
          <button class="pack-copy" type="button" data-copy-kind="long" data-copy-index="0">${icon('copy')}复制</button>
        </div>
        <h3 class="pack-card__title">${esc(pack.long.title)}</h3>
        <p class="pack-card__text">${esc(pack.long.text)}</p>
      </div>`;
  } else {
    el.packContent.innerHTML = `
      <div class="pack-card">
        <div class="pack-card__top">
          <span class="pack-card__label">视频脚本 · 55 秒</span>
          <button class="pack-copy" type="button" data-copy-kind="video" data-copy-index="0">${icon('copy')}复制</button>
        </div>
        <h3 class="pack-card__title">${esc(pack.video.title)}</h3>
        <p class="pack-card__text">${esc(pack.video.text)}</p>
      </div>`;
  }
  el.markDoneBtn.innerHTML = `${icon('check', 'icon icon--sm')}<span>${isDone(trend.id) ? '已标记为已做' : '标记为已做'}</span>`;
}

function packAllText(pack) {
  if (!pack) return '';
  return [
    `选题包：${pack.trend.name}`,
    '',
    '【小号短帖】',
    ...pack.shorts.map((text, i) => `${i + 1}. ${text}`),
    '',
    '【大号长文】',
    pack.long.title,
    pack.long.text,
    '',
    '【视频脚本】',
    pack.video.title,
    pack.video.text,
  ].join('\n\n');
}

function openPack() {
  const trend = getSelected();
  if (!trend) {
    showToast('先选一个话题，再生成选题包');
    return;
  }
  state.pack = buildPack(trend, state.tags);
  state.packTab = 'short';
  renderPackDialog();
  openDialog(el.packDialog);
}

/* --------------------------------------------------------------------------
   Dialogs: sources / library
   -------------------------------------------------------------------------- */

function openDialog(dialog) {
  if (!dialog) return;
  if (dialog.open) return;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

function closeDialog(dialog) {
  if (!dialog) return;
  if (dialog.open && typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

function renderSourceDialog() {
  const data = state.data;
  if (!data) {
    el.sourceBody.innerHTML = `<div class="notice">数据还没有加载完成，稍后再打开这里。</div>`;
    return;
  }
  const t24 = data.sources?.trends24 || {};
  const b = data.sources?.brand24 || {};
  const gdt = data.sources?.getdaytrends || {};
  const gtr = data.sources?.globaltrendradar || {};
  const regions = (t24.regions || []).filter((r) => r.ok);
  const snapshots = Math.max(0, ...regions.map((r) => Number(r.snapshots) || 0));
  const metrics = b.metrics || [];
  const stats = b.stats || [];
  const usedCount = metrics.filter((m) => m.usedHere).length;
  const gdtOkRegions = (gdt.regions || []).filter((r) => r.ok);
  const gdtChips = gdtOkRegions.length
    ? gdtOkRegions.map((r) => `<span class="stat-chip">${esc(r.label)} ${r.trends} 条 / ${r.withVolume} 有量</span>`).join('')
    : '<span class="stat-chip">抓取失败 · 不补齐</span>';
  const gtrCatalog = (gtr.catalog || [])
    .map(
      (group) => `
      <div class="metric-item">
        <div class="metric-item__top">
          <span class="metric-item__name">${esc(group.name)} <span class="metric-item__en">${esc(group.code || '')}</span></span>
          <span class="metric-item__use use--no">${group.tools?.length ?? 0} 项</span>
        </div>
        ${group.tools?.length ? `<p class="metric-item__def">${group.tools.map((tool) => `${esc(tool.name)}${tool.tags?.length ? `（${esc(tool.tags.join(' / '))}）` : ''}`).join('；')}</p>` : ''}
      </div>`,
    )
    .join('');

  el.sourceBody.innerHTML = `
    <div class="notice">trends24.in 提供实时趋势样本；getdaytrends 在 trends24 计数缺失时补充 24h 推文量（口径不同，详情里会标明来源）；Brand24 页面提供监测指标口径与公开基准，不是实时提及 API；GlobalTrendRadar 只是候选信号源目录，不提供趋势数据。未接入的平台不展示数据，也不做推算。</div>
    <div class="source-modal-grid">
      <div class="source-box">
        <h3>trends24.in · 实时趋势</h3>
        <p>抓取全球榜、美国、英国、日本、印度五个页面的 24 小时时间线。每条趋势保留排名、推文计数、出现时段与原始搜索链接。</p>
        <div class="source-box__stat">
          <span class="stat-chip">${regions.length} 个地区</span>
          <span class="stat-chip">${snapshots} 帧 / 区</span>
          <span class="stat-chip">50 条 / 帧</span>
          <span class="stat-chip">最近 ${esc(fmtTime(data.dataTimestamp))}</span>
        </div>
        <p style="margin-top:10px;margin-bottom:0"><a href="https://trends24.in/" target="_blank" rel="noreferrer">https://trends24.in/</a></p>
      </div>
      <div class="source-box">
        <h3>getdaytrends.com · 讨论量补充</h3>
        <p>trends24 的推文计数大量为空。getdaytrends 提供「当前在榜趋势的 24 小时推文量」，只在 trends24 计数缺失时补齐，并标记口径来源；热度与声量份额仍按 trends24 口径计算，不混算。</p>
        <div class="source-box__stat">
          ${gdtChips}
          ${gdt.filledCounts != null ? `<span class="stat-chip">本次补齐 ${esc(String(gdt.filledCounts))} 条</span>` : ''}
        </div>
        <p style="margin-top:10px;margin-bottom:0"><a href="https://getdaytrends.com/" target="_blank" rel="noreferrer">https://getdaytrends.com/</a></p>
      </div>
      <div class="source-box">
        <h3>Brand24 · 监测口径</h3>
        <p>把 Brand24 的 X/Twitter 监测指标当作分析框架：讨论量、情绪、声量份额、话题分析、事件检测等。本页只借用口径，不抓取其付费数据。</p>
        <div class="source-box__stat">
          ${stats.map((s) => `<span class="stat-chip">${esc(s.value)} ${esc(s.label)}</span>`).join('') || '<span class="stat-chip">25,000,000+ 信源</span><span class="stat-chip">867M 帖 / 日</span>'}
        </div>
        <p style="margin-top:10px;margin-bottom:0"><a href="https://brand24.com/twitter-monitoring/" target="_blank" rel="noreferrer">https://brand24.com/twitter-monitoring/</a></p>
      </div>
      <div class="source-box">
        <h3>GlobalTrendRadar · 信号源目录</h3>
        <p>一个候选信号源导航站：按地区分组整理了 YouTube、TikTok、Reddit、微博、GitHub 等公开数据入口。本页用它做「下一步接什么」的目录参考，不抓取其中的趋势数据。</p>
        <div class="source-box__stat">
          ${gtr.ok ? `<span class="stat-chip">${esc(String(gtr.regionCount))} 个地区分组</span><span class="stat-chip">${esc(String(gtr.toolCount))} 项候选信号源</span>` : '<span class="stat-chip">抓取失败 · 目录不可用</span>'}
        </div>
        <p style="margin-top:10px;margin-bottom:0"><a href="https://www.globaltrendradar.com/" target="_blank" rel="noreferrer">https://www.globaltrendradar.com/</a></p>
      </div>
    </div>

    <div class="source-subhead">
      <h3>Brand24 的 ${metrics.length || 12} 项监测口径</h3>
      <span>${usedCount} 项在本页使用 · 绿色为使用，灰色为未接入</span>
    </div>
    <div class="metric-list">
      ${metrics.map((m) => `
        <div class="metric-item">
          <div class="metric-item__top">
            <span class="metric-item__name">${esc(m.zh || m.name)} <span class="metric-item__en">${esc(m.name || '')}</span></span>
            <span class="metric-item__use ${m.usedHere ? 'use--yes' : 'use--no'}">${m.usedHere ? '本页使用' : '未接入'}</span>
          </div>
          <p class="metric-item__def">${esc(m.definition || '')}</p>
          ${m.how ? `<p class="metric-item__how">本页做法：${esc(m.how)}</p>` : ''}
        </div>`).join('')}
    </div>

    ${gtr.ok ? `
    <div class="source-subhead">
      <h3>候选信号源目录 · 来自 GlobalTrendRadar</h3>
      <span>仅目录导航 · 未接入不代表计划接入</span>
    </div>
    <div class="metric-list">
      ${gtrCatalog}
    </div>` : ''}

    <div class="source-subhead">
      <h3>未接入</h3>
      <span>不展示，也不做推算</span>
    </div>
    <p class="source-footnote">YouTube、TikTok、Reddit、小红书、抖音；X 账号级数据；推文正文；点赞 / 转发 / 评论拆分；估算触达；Influencer 排行。Brand24 页面是产品介绍页，不是实时提及 API；本页的排名与时段来自 trends24.in 快照，讨论量来自 trends24 单帧计数（缺失时由 getdaytrends 的 24h 口径补齐并在详情标明），情绪为关键词词典粗分类，选题角度为规则化生成。发布前请核对原始语境。</p>`;
}

function renderLibraryDialog() {
  const saved = state.saved || [];
  const done = state.done || [];
  const itemHtml = (item, kind) => `
    <div class="lib-item">
      <div class="lib-item__main">
        <button class="lib-item__title" type="button" data-lib-id="${esc(item.id)}">${esc(item.name || item.id)}</button>
        <div class="lib-item__meta">${esc(item.category || '趋势话题')}${item.heat != null ? ` · 热度 ${esc(item.heat)}` : ''}</div>
      </div>
      <button class="lib-item__remove" type="button" data-remove-kind="${kind}" data-remove-id="${esc(item.id)}" aria-label="移除 ${esc(item.name || item.id)}">${icon('close', 'icon icon--xs')}</button>
    </div>`;

  el.libraryBody.innerHTML = `
    <div class="lib-section">
      <h3>收藏 · ${saved.length}</h3>
      ${saved.length ? saved.map((item) => itemHtml(item, 'saved')).join('') : '<div class="lib-empty">还没有收藏。在右侧详情里点一下书签，选题会留在这里。</div>'}
    </div>
    <div class="lib-section">
      <h3>已做 · ${done.length}</h3>
      ${done.length ? done.map((item) => itemHtml(item, 'done')).join('') : '<div class="lib-empty">还没有标记已做。做完一条，就回来打个勾。</div>'}
    </div>`;
}

function updateLibraryCount() {
  el.libraryCount.textContent = String(state.saved.length + state.done.length);
}

/* --------------------------------------------------------------------------
   Actions
   -------------------------------------------------------------------------- */

function toggleTag(tag) {
  if (state.tags.includes(tag)) state.tags = state.tags.filter((t) => t !== tag);
  else state.tags = [...state.tags, tag];
  saveArray(LS.tags, state.tags);
  refreshAfterTagsChange();
}

function refreshAfterTagsChange() {
  renderHeaderMeta();
  renderBrief();
  renderFilters();
  ensureSelection();
  renderList();
  renderDetail();
}

function startAddChip(container, type) {
  if (container.querySelector('.chip-input')) {
    container.querySelector('.chip-input').focus();
    return;
  }
  const input = document.createElement('input');
  input.className = 'chip-input';
  input.type = 'text';
  input.maxLength = 18;
  input.placeholder = type === 'tag' ? '如：独立开发' : '输入 @账号';
  input.setAttribute('aria-label', type === 'tag' ? '添加定位' : '添加对标账号');
  container.appendChild(input);
  input.focus();
  let finished = false;
  const finish = (commit) => {
    if (finished) return;
    finished = true;
    const value = input.value.trim();
    if (commit && value) {
      if (type === 'tag') {
        if (!state.tags.includes(value)) state.tags = [...state.tags, value];
        saveArray(LS.tags, state.tags);
      } else {
        const handle = value.startsWith('@') ? value : `@${value}`;
        if (!state.accounts.includes(handle)) state.accounts = [...state.accounts, handle];
        saveArray(LS.accounts, state.accounts);
      }
    }
    if (type === 'tag') {
      if (commit) refreshAfterTagsChange();
      else renderBrief();
    } else {
      renderBrief();
    }
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
}

function toggleSaved(trend) {
  if (!trend) return;
  const index = state.saved.findIndex((item) => item.id === trend.id);
  if (index >= 0) {
    state.saved.splice(index, 1);
    showToast('已取消收藏');
  } else {
    state.saved.unshift(snapshotTopic(trend));
    showToast('已收藏到选题库');
  }
  saveArray(LS.saved, state.saved);
  updateLibraryCount();
  renderDetail();
}

function toggleDone(trend, fromPack = false) {
  if (!trend) return;
  const index = state.done.findIndex((item) => item.id === trend.id);
  if (index >= 0) {
    state.done.splice(index, 1);
    showToast('已取消「已做」标记');
  } else {
    state.done.unshift(snapshotTopic(trend));
    showToast('已标记为已做');
  }
  saveArray(LS.done, state.done);
  updateLibraryCount();
  ensureSelection();
  renderHeaderMeta();
  renderList();
  renderDetail();
  renderFilters();
  if (fromPack) renderPackDialog();
}

function selectTrend(id) {
  if (!id) return;
  state.selectedId = id;
  renderList();
  renderDetail();
  if (window.matchMedia('(max-width: 1020px)').matches) {
    window.requestAnimationFrame(() => {
      document.getElementById('detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}

function selectFromLibrary(id) {
  const boards = state.data?.boards || {};
  let trend = getBoard().trends?.find((t) => t.id === id);
  if (!trend) {
    const globalTrend = boards.global?.trends?.find((t) => t.id === id);
    if (globalTrend) {
      state.boardId = 'global';
      trend = globalTrend;
    }
  }
  if (!trend) {
    showToast('当前榜单里没有这个话题，可能已经退榜');
    return;
  }
  state.filter = 'all';
  state.selectedId = id;
  const list = getFiltered();
  const idx = list.findIndex((t) => t.id === id);
  state.page = Math.max(1, Math.ceil((idx + 1) / state.pageSize));
  closeDialog(el.libraryDialog);
  renderAll();
  if (window.matchMedia('(max-width: 1020px)').matches) {
    window.requestAnimationFrame(() => {
      document.getElementById('detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}

function removeLibraryItem(kind, id) {
  const key = kind === 'saved' ? 'saved' : 'done';
  state[key] = state[key].filter((item) => item.id !== id);
  saveArray(kind === 'saved' ? LS.saved : LS.done, state[key]);
  updateLibraryCount();
  renderLibraryDialog();
  ensureSelection();
  renderHeaderMeta();
  renderList();
  renderDetail();
  renderFilters();
}

/* --------------------------------------------------------------------------
   Load / refresh / render all
   -------------------------------------------------------------------------- */

function applyData(data, preserve = false) {
  if (!data || !data.boards) throw new Error('返回数据缺少榜单');
  state.data = data;
  if (!state.boardId || !data.boards[state.boardId]) state.boardId = 'global';
  if (preserve && state.selectedId) {
    const list = getFiltered();
    const idx = list.findIndex((t) => t.id === state.selectedId);
    if (idx >= 0) state.page = Math.max(1, Math.ceil((idx + 1) / state.pageSize));
    else state.selectedId = null;
  }
  ensureSelection();
  renderAll();
}

function renderAll() {
  if (!state.data) return;
  renderHeaderMeta();
  renderBrief();
  renderSources();
  renderFilters();
  renderRegionSelect();
  ensureSelection();
  renderList();
  renderDetail();
  updateLibraryCount();
}

function setRefreshState(busy) {
  el.refreshBtn.disabled = busy;
  el.refreshBtn.innerHTML = `<svg class="icon icon--sm ${busy ? 'spin' : ''}" aria-hidden="true"><use href="#i-refresh"></use></svg><span>${busy ? '刷新中…' : '刷新数据'}</span>`;
}

async function refreshData() {
  if (state.refreshing) return;
  state.refreshing = true;
  setRefreshState(true);
  try {
    const data = await fetchDashboard(true);
    applyData(data, true);
    showToast(`数据已刷新 · ${fmtTime(data.dataTimestamp || data.generatedAt)}`);
  } catch (error) {
    if (state.data) showToast('刷新失败，继续使用上次数据');
    else renderFatal(error);
  } finally {
    state.refreshing = false;
    setRefreshState(false);
  }
}

async function loadInitial() {
  if (state.refreshing) return;
  state.refreshing = true;
  setRefreshState(true);
  try {
    const data = await fetchDashboard(false);
    applyData(data, false);
  } catch (error) {
    renderFatal(error);
  } finally {
    state.refreshing = false;
    setRefreshState(false);
  }
}

function renderFatal(error) {
  state.data = null;
  el.dateline.textContent = '数据暂时没连上';
  el.wireTicker.textContent = '数据源连接失败';
  el.wireTime.textContent = '--:--';
  el.statRegions.textContent = '—';
  el.statSnapshots.textContent = '—';
  el.statTrends.textContent = '—';
  el.statRising.textContent = '—';
  el.boardMeta.innerHTML = '<span>数据加载失败</span>';
  el.trendList.innerHTML = `
    <div class="board__empty">
      <strong>数据暂时没连上</strong>
      <p>${esc(error?.message || '请稍后重试')}</p>
      <button class="btn btn--primary btn--sm" type="button" id="retryBtn">重新加载</button>
    </div>`;
  el.boardMore.innerHTML = '';
  el.detail.innerHTML = `<div class="detail__empty">连上数据后，这里会显示话题详情。</div>`;
  el.sourceGrid.innerHTML = staticSourceCards().map(sourceCardHtml).join('');
  el.generateBtn.disabled = true;
  el.refreshBtn.disabled = false;
  el.refreshBtn.innerHTML = `${icon('refresh', 'icon icon--sm')}<span>刷新数据</span>`;
  document.getElementById('retryBtn')?.addEventListener('click', loadInitial);
}

/* --------------------------------------------------------------------------
   Events
   -------------------------------------------------------------------------- */

function bindEvents() {
  el.refreshBtn.addEventListener('click', refreshData);

  el.generateBtn.addEventListener('click', openPack);

  el.openLibrary.addEventListener('click', () => {
    renderLibraryDialog();
    openDialog(el.libraryDialog);
  });

  const openSources = () => {
    renderSourceDialog();
    openDialog(el.sourceDialog);
  };
  el.openSources.addEventListener('click', openSources);
  el.openSources2.addEventListener('click', openSources);
  el.footerSources.addEventListener('click', openSources);

  el.positionChips.addEventListener('click', (event) => {
    if (event.target.closest('[data-add-tag]')) {
      startAddChip(el.positionChips, 'tag');
      return;
    }
    const chip = event.target.closest('[data-tag]');
    if (chip) toggleTag(chip.dataset.tag);
  });

  el.accountChips.addEventListener('click', (event) => {
    if (event.target.closest('[data-add-account]')) startAddChip(el.accountChips, 'account');
  });

  el.filters.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-filter]');
    if (!tab) return;
    state.filter = tab.dataset.filter;
    state.page = 1;
    ensureSelection();
    renderAll();
  });

  el.regionSelect.addEventListener('change', (event) => {
    state.boardId = event.target.value;
    const nextBoard = state.data?.boards?.[state.boardId];
    if (
      state.filter === 'match' &&
      state.tags.length &&
      nextBoard &&
      !nextBoard.trends?.some((t) => matchPositioning(t, state.tags).length > 0)
    ) {
      state.filter = 'all';
    }
    state.page = 1;
    state.selectedId = null;
    ensureSelection();
    renderAll();
  });

  el.trendList.addEventListener('click', (event) => {
    if (event.target.closest('[data-reset-filter]')) {
      state.filter = 'all';
      state.page = 1;
      ensureSelection();
      renderAll();
      return;
    }
    const row = event.target.closest('.trend-row');
    if (row?.dataset.id) selectTrend(row.dataset.id);
  });

  el.boardMore.addEventListener('click', (event) => {
    if (event.target.closest('[data-load-more]')) {
      state.page += 1;
      renderList();
    } else if (event.target.closest('[data-collapse]')) {
      state.page = 1;
      renderList();
    }
  });

  el.detail.addEventListener('click', (event) => {
    const copy = event.target.closest('.angle__copy');
    if (copy) {
      copyText(copy.dataset.copy);
      return;
    }
    if (event.target.closest('#detailGenerate')) {
      openPack();
      return;
    }
    if (event.target.closest('#detailSave')) {
      toggleSaved(getSelected());
      return;
    }
    if (event.target.closest('#detailDone')) {
      toggleDone(getSelected());
    }
  });

  el.sourceGrid.addEventListener('click', (event) => {
    if (event.target.closest('[data-open-sources]')) {
      renderSourceDialog();
      openDialog(el.sourceDialog);
    }
  });
  el.sourceGrid.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('[data-open-sources]')) {
      event.preventDefault();
      renderSourceDialog();
      openDialog(el.sourceDialog);
    }
  });

  el.packTabs.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-pack-tab]');
    if (!tab) return;
    state.packTab = tab.dataset.packTab;
    renderPackDialog();
  });

  el.packContent.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-copy-kind]');
    if (!btn || !state.pack) return;
    const kind = btn.dataset.copyKind;
    const index = Number(btn.dataset.copyIndex || 0);
    if (kind === 'short') copyText(state.pack.shorts[index]);
    else if (kind === 'long') copyText(`${state.pack.long.title}\n\n${state.pack.long.text}`);
    else if (kind === 'video') copyText(`${state.pack.video.title}\n\n${state.pack.video.text}`);
  });

  el.copyPackBtn.addEventListener('click', () => {
    if (state.pack) copyText(packAllText(state.pack));
  });

  el.markDoneBtn.addEventListener('click', () => {
    if (state.pack?.trend) toggleDone(state.pack.trend, true);
  });

  el.libraryBody.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove-id]');
    if (remove) {
      removeLibraryItem(remove.dataset.removeKind, remove.dataset.removeId);
      return;
    }
    const title = event.target.closest('[data-lib-id]');
    if (title) selectFromLibrary(title.dataset.libId);
  });

  document.addEventListener('click', (event) => {
    const closer = event.target.closest('[data-close-dialog]');
    if (closer) {
      closeDialog(closer.closest('dialog'));
    }
  });

  document.querySelectorAll('dialog').forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeDialog(dialog);
    });
  });

  // Robust outside-click close. Safari/Firefox can retarget backdrop clicks
  // differently; pointerdown + a one-shot click suppression works everywhere.
  let suppressClickHandler = null;
  let suppressClickTimer = null;
  const cleanupClickSuppression = () => {
    if (suppressClickHandler) {
      document.removeEventListener('click', suppressClickHandler, true);
      suppressClickHandler = null;
    }
    if (suppressClickTimer) {
      window.clearTimeout(suppressClickTimer);
      suppressClickTimer = null;
    }
  };
  const suppressNextClick = () => {
    cleanupClickSuppression();
    suppressClickHandler = (event) => {
      event.preventDefault();
      event.stopPropagation();
      cleanupClickSuppression();
    };
    document.addEventListener('click', suppressClickHandler, true);
    // If no click follows (e.g. a drag), never block a later legitimate click.
    suppressClickTimer = window.setTimeout(cleanupClickSuppression, 400);
  };
  document.addEventListener('pointerdown', (event) => {
    const openDialogEl = document.querySelector('dialog[open]');
    if (!openDialogEl) return;
    const rect = openDialogEl.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) {
      suppressNextClick();
      closeDialog(openDialogEl);
    }
  }, true);
}

/* --------------------------------------------------------------------------
   Init
   -------------------------------------------------------------------------- */

function init() {
  bindEvents();
  renderBrief();
  renderSources();
  updateLibraryCount();
  loadInitial();
}

init();
