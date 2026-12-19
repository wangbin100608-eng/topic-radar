#!/usr/bin/env node
/**
 * Verify the Topic Radar API end-to-end.
 *
 * If nothing is listening on 127.0.0.1:4317 (or API_BASE), this script starts
 * `server/index.js` as a child process, waits for /api/health, requests
 * /api/dashboard?refresh=1, prints a compact summary, then stops the child it
 * started. An already-running server is used as-is and left running.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT) || 4317;
const host = process.env.HOST || '127.0.0.1';
const base = (process.env.API_BASE || `http://${host}:${port}`).replace(/\/+$/, '');
const serverEntry = path.join(root, 'server', 'index.js');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function checkHealth(timeoutMs = 1500) {
  try {
    const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.ok ? json : null;
  } catch {
    return null;
  }
}

async function waitForHealth(totalMs) {
  const started = Date.now();
  while (Date.now() - started < totalMs) {
    const h = await checkHealth(1000);
    if (h) return h;
    await sleep(300);
  }
  return null;
}

async function getJson(pathname, timeoutMs) {
  const res = await fetch(`${base}${pathname}`, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`GET ${pathname} → HTTP ${res.status}`);
  return res.json();
}

const problems = [];
let child = null;
let spawned = false;
let childLog = '';

const existing = await checkHealth();
if (!existing) {
  child = spawn(process.execPath, [serverEntry], {
    cwd: root,
    env: { ...process.env, PORT: String(port), HOST: host },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  spawned = true;
  child.stdout.on('data', (chunk) => {
    childLog += chunk;
  });
  child.stderr.on('data', (chunk) => {
    childLog += chunk;
  });
  const health = await waitForHealth(25000);
  if (!health) {
    console.error('verify-api: server did not become healthy in time');
    console.error(childLog.trim());
    child.kill('SIGTERM');
    process.exit(1);
  }
}

let exitCode = 0;
try {
  const health = await checkHealth();
  console.log(`Topic Radar API — ${base}`);
  console.log(`health: ok=${health?.ok} uptime=${health?.uptime}s now=${health?.now}`);

  const data = await getJson('/api/dashboard?refresh=1', 90000);

  // --- shape / invariant checks -------------------------------------
  if (data.ok !== true) problems.push('dashboard.ok is not true');
  const boardKeys = Object.keys(data.boards || {});
  for (const key of ['global', 'united-states', 'united-kingdom', 'japan', 'india']) {
    if (!boardKeys.includes(key)) problems.push(`missing board ${key}`);
  }
  for (const [id, board] of Object.entries(data.boards || {})) {
    const trends = board.trends || [];
    if (!Array.isArray(trends)) {
      problems.push(`${id}: trends is not an array`);
      continue;
    }
    for (let i = 0; i < trends.length; i += 1) {
      const t = trends[i];
      if (t.rank !== i + 1) problems.push(`${id}: rank mismatch at index ${i}`);
      if (i > 0 && trends[i - 1].heat < t.heat) problems.push(`${id}: heat not sorted at ${i}`);
      if (!Number.isInteger(t.heat) || t.heat < 0 || t.heat > 100) problems.push(`${id}: heat out of range at ${i}`);
    }
  }
  if ((data.boards?.global?.trends?.length ?? 0) === 0) problems.push('global board is empty');
  if (data.sources?.trends24?.ok !== true) problems.push('sources.trends24.ok is not true');
  if (data.sources?.brand24?.mode !== 'metric-framework') problems.push('brand24.mode is not metric-framework');
  if ((data.sources?.brand24?.metrics?.length ?? 0) !== 12) problems.push('brand24 metrics length is not 12');
  if ((data.sources?.brand24?.stats?.length ?? 0) === 0) problems.push('brand24 stats empty');
  // Supplements are optional (they may be down) but their shape/mode is contractual.
  if (data.sources?.getdaytrends?.mode !== 'volume-supplement') problems.push('getdaytrends.mode is not volume-supplement');
  if (data.sources?.globaltrendradar?.mode !== 'source-catalog') problems.push('globaltrendradar.mode is not source-catalog');
  for (const [boardId, board] of Object.entries(data.boards || {})) {
    for (const t of board.trends || []) {
      const vs = t.stats?.volumeSource;
      if (vs != null && vs !== 'trends24' && vs !== 'getdaytrends') {
        problems.push(`${boardId}: invalid stats.volumeSource "${vs}" on ${t.name}`);
      }
      if (t.stats?.volumeSource === 'getdaytrends' && t.stats?.mentions == null) {
        problems.push(`${boardId}: getdaytrends fill without mentions on ${t.name}`);
      }
    }
  }

  // --- compact summary ----------------------------------------------
  console.log(
    `cache: hit=${data.cache?.hit} stale=${data.cache?.stale} ttlSeconds=${data.cache?.ttlSeconds}`,
  );
  console.log(`generatedAt=${data.generatedAt} dataTimestamp=${data.dataTimestamp}`);
  console.log(
    `boards: ${Object.entries(data.boards || {})
      .map(([id, b]) => `${id}=${b.trends.length}`)
      .join('  ')}`,
  );
  const globalTrends = data.boards?.global?.trends || [];
  console.log(
    `filters: easyFit=${globalTrends.filter((t) => t.easyFit).length}  videoFit=${globalTrends.filter((t) => t.videoFit).length}  rising=${globalTrends.filter((t) => t.rising).length}`,
  );

  console.log('\nTop 5 global:');
  for (const t of (data.boards?.global?.trends || []).slice(0, 5)) {
    const mentions = t.stats.mentions == null ? 'n/a' : t.stats.mentions;
    console.log(
      `  #${t.rank} ${t.name} — heat ${t.heat}, mentions ${mentions}, ${t.category}, ${t.stats.event}, regions ${t.regionCodes.join('/')}`,
    );
  }

  const t24 = data.sources?.trends24;
  console.log('\ntrends24.in:');
  console.log(
    `  ok=${t24?.ok} mode=${t24?.mode} totalTrends=${t24?.totalTrends} latencyMs=${t24?.latencyMs} error=${t24?.error}`,
  );
  for (const r of t24?.regions || []) {
    console.log(
      `  - ${r.id.padEnd(15)} ok=${r.ok} trends=${r.trends} snapshots=${r.snapshots} latestAt=${r.latestAt} latencyMs=${r.latencyMs}${r.ok ? '' : ` error=${r.error}`}`,
    );
  }

  const b24 = data.sources?.brand24;
  console.log('\nbrand24.com:');
  console.log(`  ok=${b24?.ok} mode=${b24?.mode} latencyMs=${b24?.latencyMs}`);
  console.log(`  title: ${b24?.title}`);
  console.log(`  h1: ${b24?.h1}`);
  console.log(
    `  stats: ${(b24?.stats || []).map((s) => `${s.value} ${s.label} (${s.raw})`).join(' | ')}`,
  );
  console.log(
    `  metrics: ${(b24?.metrics || []).length} (${(b24?.metrics || []).filter((m) => m.usedHere).length} used here), features: ${(b24?.features || []).length}`,
  );

  const gdt = data.sources?.getdaytrends;
  console.log('\ngetdaytrends.com (volume supplement, optional):');
  console.log(
    `  ok=${gdt?.ok} mode=${gdt?.mode} totalTrends=${gdt?.totalTrends} withVolume=${gdt?.withVolume} filledCounts=${gdt?.filledCounts} error=${gdt?.error}`,
  );
  for (const r of gdt?.regions || []) {
    console.log(
      `  - ${r.id.padEnd(15)} ok=${r.ok} trends=${r.trends} withVolume=${r.withVolume}${r.ok ? '' : ` error=${r.error}`}`,
    );
  }

  const gtr = data.sources?.globaltrendradar;
  console.log('\nglobaltrendradar.com (source catalog, optional):');
  console.log(
    `  ok=${gtr?.ok} mode=${gtr?.mode} regions=${gtr?.regionCount} tools=${gtr?.toolCount} error=${gtr?.error}`,
  );
  for (const group of gtr?.catalog || []) {
    console.log(`  - ${group.code} ${group.name}: ${group.tools.map((t) => t.name).join(' | ')}`);
  }

  const source = await getJson('/api/source', 30000);
  console.log('\n/api/source:');
  console.log(
    `  boards: ${Object.entries(source.boards || {})
      .map(([id, b]) => `${id}=${b.count}`)
      .join('  ')}`,
  );
  console.log(
    `  brand24 metricPresence: ${Object.values(source.brand24?.metricPresence || {}).filter(Boolean).length}/12 found on page`,
  );
  console.log(
    `  snapshot: exists=${source.snapshot?.exists} bytes=${source.snapshot?.bytes} savedAt=${source.snapshot?.savedAt}`,
  );

  if (problems.length) {
    exitCode = 1;
    console.error('\nINVARIANT FAILURES:');
    for (const p of problems) console.error(`  - ${p}`);
  } else {
    console.log('\nOK — dashboard shape, ranks, heat ordering and sources verified.');
  }
} catch (error) {
  exitCode = 1;
  console.error(`verify-api failed: ${error?.stack || error}`);
} finally {
  if (spawned && child) {
    child.kill('SIGTERM');
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      sleep(2500),
    ]);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
}

process.exit(exitCode);
