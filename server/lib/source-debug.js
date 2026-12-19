/**
 * `/api/source` — provenance/debug summary (no raw HTML).
 */
import fs from 'node:fs/promises';
import { SNAPSHOT_PATH } from './config.js';
import { getLastMetricPresence } from './dashboard.js';

async function snapshotInfo() {
  const info = {
    path: 'data/snapshot.json',
    exists: false,
    bytes: null,
    savedAt: null,
    generatedAt: null,
  };
  try {
    const stat = await fs.stat(SNAPSHOT_PATH);
    const raw = await fs.readFile(SNAPSHOT_PATH, 'utf8');
    let generatedAt = null;
    try {
      generatedAt = JSON.parse(raw)?.generatedAt ?? null;
    } catch {
      /* snapshot is unreadable — still report file stats */
    }
    info.exists = true;
    info.bytes = stat.size;
    info.savedAt = stat.mtime.toISOString();
    info.generatedAt = generatedAt;
  } catch {
    /* no snapshot yet */
  }
  return info;
}

export async function buildSourceDebug(dashboard) {
  const trends = dashboard?.sources?.trends24;
  const brand = dashboard?.sources?.brand24;

  const boards = {};
  for (const [id, board] of Object.entries(dashboard?.boards || {})) {
    boards[id] = {
      label: board.label,
      subtitle: board.subtitle,
      latestAt: board.latestAt,
      count: board.trends?.length ?? 0,
      top: (board.trends || []).slice(0, 3).map((t) => ({
        rank: t.rank,
        name: t.name,
        heat: t.heat,
        mentions: t.stats?.mentions ?? null,
      })),
    };
  }

  return {
    ok: Boolean(dashboard?.ok),
    generatedAt: dashboard?.generatedAt ?? null,
    dataTimestamp: dashboard?.dataTimestamp ?? null,
    cache: dashboard?.cache ?? null,
    boards,
    trends24: {
      ok: trends?.ok ?? false,
      label: trends?.label ?? 'trends24.in',
      url: trends?.url ?? 'https://trends24.in/',
      mode: trends?.mode ?? 'live',
      totalTrends: trends?.totalTrends ?? 0,
      latencyMs: trends?.latencyMs ?? null,
      error: trends?.error ?? null,
      regions: trends?.regions ?? [],
    },
    brand24: {
      ok: brand?.ok ?? false,
      label: brand?.label ?? 'Brand24',
      url: brand?.url ?? 'https://brand24.com/twitter-monitoring/',
      mode: brand?.mode ?? 'metric-framework',
      title: brand?.title ?? null,
      h1: brand?.h1 ?? null,
      description: brand?.description ?? null,
      stats: brand?.stats ?? [],
      features: brand?.features ?? [],
      metrics: (brand?.metrics || []).map((m) => ({
        id: m.id,
        name: m.name,
        zh: m.zh,
        usedHere: m.usedHere,
        how: m.how,
      })),
      metricPresence: getLastMetricPresence(),
      latencyMs: brand?.latencyMs ?? null,
      error: brand?.error ?? null,
    },
    getdaytrends: {
      ok: dashboard?.sources?.getdaytrends?.ok ?? false,
      label: dashboard?.sources?.getdaytrends?.label ?? 'GetDayTrends',
      url: dashboard?.sources?.getdaytrends?.url ?? 'https://getdaytrends.com/',
      mode: dashboard?.sources?.getdaytrends?.mode ?? 'volume-supplement',
      totalTrends: dashboard?.sources?.getdaytrends?.totalTrends ?? 0,
      withVolume: dashboard?.sources?.getdaytrends?.withVolume ?? 0,
      filledCounts: dashboard?.sources?.getdaytrends?.filledCounts ?? null,
      regions: dashboard?.sources?.getdaytrends?.regions ?? [],
      latencyMs: dashboard?.sources?.getdaytrends?.latencyMs ?? null,
      error: dashboard?.sources?.getdaytrends?.error ?? null,
    },
    globaltrendradar: {
      ok: dashboard?.sources?.globaltrendradar?.ok ?? false,
      label: dashboard?.sources?.globaltrendradar?.label ?? 'GlobalTrendRadar',
      url: dashboard?.sources?.globaltrendradar?.url ?? 'https://www.globaltrendradar.com/',
      mode: dashboard?.sources?.globaltrendradar?.mode ?? 'source-catalog',
      regionCount: dashboard?.sources?.globaltrendradar?.regionCount ?? 0,
      toolCount: dashboard?.sources?.globaltrendradar?.toolCount ?? 0,
      catalog: dashboard?.sources?.globaltrendradar?.catalog ?? [],
      latencyMs: dashboard?.sources?.globaltrendradar?.latencyMs ?? null,
      error: dashboard?.sources?.globaltrendradar?.error ?? null,
    },
    snapshot: await snapshotInfo(),
    note:
      'Provenance/debug summary only — no raw HTML. Brand24 is a metric framework, not a live mention API. getdaytrends is a volume supplement; globaltrendradar is a source catalog, not live data.',
  };
}
