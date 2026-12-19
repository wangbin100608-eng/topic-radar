/**
 * Source summaries for the dashboard response.
 */
import { REGIONS, BRAND24_URL, GLOBALTRENDRADAR_URL } from './config.js';
import { buildBrand24Source } from './parse-brand24.js';
import { isoFromSeconds } from './normalize.js';

/**
 * @param {object} p
 * @param {Array<{region:object, snapshots:Array, ok:boolean, latencyMs:number, error:string|null}>} p.regionResults
 * @param {{ parsed:object|null, latencyMs:number, error:string|null }} p.brand
 * @param {number} p.trendsLatency
 * @param {{ results:Array, latencyMs:number, filledCounts?:number }} [p.getdaytrends]
 * @param {{ parsed:object|null, latencyMs:number, error:string|null }} [p.globaltrendradar]
 */
export function buildSources({ regionResults, brand, trendsLatency, getdaytrends, globaltrendradar }) {
  const byId = new Map((regionResults || []).map((r) => [r.region.id, r]));

  const regions = REGIONS.map((region) => {
    const r = byId.get(region.id) || {
      ok: false,
      snapshots: [],
      latencyMs: 0,
      error: 'not fetched',
    };
    const latest = r.snapshots && r.snapshots.length ? r.snapshots[r.snapshots.length - 1] : null;
    return {
      id: region.id,
      label: region.label,
      code: region.code,
      url: region.url,
      trends: latest ? latest.trends.length : 0,
      snapshots: r.snapshots ? r.snapshots.length : 0,
      latestAt: latest ? isoFromSeconds(latest.timestamp) : null,
      ok: Boolean(r.ok && latest),
      latencyMs: r.latencyMs ?? 0,
      error: r.ok && latest ? null : r.error || 'fetch failed',
    };
  });

  const okCount = regions.filter((r) => r.ok).length;
  const totalTrends = regions.reduce((sum, r) => sum + r.trends, 0);

  // getdaytrends: optional volume supplement. Failure never affects
  // dashboard.ok — it only means fewer 讨论量 get filled.
  const gdtResults = getdaytrends?.results || [];
  const gdtRegions = REGIONS.map((region) => {
    const r = gdtResults.find((x) => x.region.id === region.id) || {
      ok: false,
      trends: [],
      latencyMs: 0,
      error: 'not fetched',
    };
    return {
      id: region.id,
      label: region.label,
      url: r.url || null,
      trends: r.trends?.length ?? 0,
      withVolume: (r.trends || []).filter((t) => t.volume != null).length,
      ok: Boolean(r.ok),
      latencyMs: r.latencyMs ?? 0,
      error: r.ok ? null : r.error || 'fetch failed',
    };
  });
  const gdtOkCount = gdtRegions.filter((r) => r.ok).length;

  const gtrParsed = globaltrendradar?.parsed ?? null;

  return {
    trends24: {
      ok: okCount > 0,
      label: 'trends24.in',
      url: 'https://trends24.in/',
      mode: 'live',
      regions,
      totalTrends,
      latencyMs: trendsLatency,
      error: okCount > 0 ? null : 'all regions failed',
    },
    brand24: buildBrand24Source(brand?.parsed ?? null, {
      latencyMs: brand?.latencyMs ?? 0,
      error: brand?.error ?? null,
    }),
    getdaytrends: {
      ok: gdtOkCount > 0,
      label: 'GetDayTrends',
      url: 'https://getdaytrends.com/',
      mode: 'volume-supplement',
      regions: gdtRegions,
      totalTrends: gdtRegions.reduce((sum, r) => sum + r.trends, 0),
      withVolume: gdtRegions.reduce((sum, r) => sum + r.withVolume, 0),
      filledCounts: getdaytrends?.filledCounts ?? null,
      latencyMs: getdaytrends?.latencyMs ?? 0,
      error: gdtOkCount > 0 ? null : 'all getdaytrends pages failed',
    },
    globaltrendradar: {
      ok: Boolean(gtrParsed),
      label: 'GlobalTrendRadar',
      url: GLOBALTRENDRADAR_URL,
      mode: 'source-catalog',
      regionCount: gtrParsed?.regions?.length ?? 0,
      toolCount: (gtrParsed?.regions || []).reduce((sum, r) => sum + r.tools.length, 0),
      catalog: gtrParsed?.regions ?? [],
      latencyMs: globaltrendradar?.latencyMs ?? 0,
      error: gtrParsed ? null : globaltrendradar?.error || 'fetch/parse failed',
    },
  };
}

export { BRAND24_URL };
