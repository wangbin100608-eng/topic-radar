/**
 * Source summaries for the dashboard response.
 */
import { REGIONS, BRAND24_URL } from './config.js';
import { buildBrand24Source } from './parse-brand24.js';
import { isoFromSeconds } from './normalize.js';

/**
 * @param {object} p
 * @param {Array<{region:object, snapshots:Array, ok:boolean, latencyMs:number, error:string|null}>} p.regionResults
 * @param {{ parsed:object|null, latencyMs:number, error:string|null }} p.brand
 * @param {number} p.trendsLatency
 */
export function buildSources({ regionResults, brand, trendsLatency }) {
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
  };
}

export { BRAND24_URL };
