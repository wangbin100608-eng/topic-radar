#!/usr/bin/env node
/**
 * Topic Radar server entry point.
 * Node 20+ ESM, Express, default port 4317, host 127.0.0.1.
 */
import { createApp } from './app.js';
import { getDashboard, primeFromSnapshot } from './lib/dashboard.js';

const port = Number(process.env.PORT) || 4317;
const host = process.env.HOST || '127.0.0.1';

const app = createApp();
const server = app.listen(port, host, () => {
  console.log(`[topic-radar] listening on http://${host}:${port}`);
  // Serve the last persisted snapshot immediately so the first request after a
  // cold start is instant, then refresh live data in the background.
  primeFromSnapshot()
    .then((primed) => {
      if (primed) console.log('[topic-radar] cache primed from data/snapshot.json (stale=true until refresh)');
    })
    .catch((error) => {
      console.warn(`[topic-radar] snapshot prime failed: ${error?.message || error}`);
    });
  // Warm the cache with live data in the background so the first dashboard
  // request after the seed expires gets fresh numbers without a crawl stall.
  getDashboard({ refresh: true })
    .then((data) => {
      const count = data?.boards?.global?.trends?.length ?? 0;
      console.log(
        `[topic-radar] prewarm ok=${Boolean(data?.ok)} stale=${Boolean(data?.cache?.stale)} globalTrends=${count}`,
      );
    })
    .catch((error) => {
      console.warn(`[topic-radar] prewarm failed: ${error?.message || error}`);
    });
});

server.on('error', (error) => {
  console.error(`[topic-radar] server error: ${error?.message || error}`);
  process.exitCode = 1;
});

function shutdown(signal) {
  console.log(`[topic-radar] ${signal} received, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
