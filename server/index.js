#!/usr/bin/env node
/**
 * Topic Radar server entry point.
 * Node 20+ ESM, Express, default port 4317, host 127.0.0.1.
 */
import { createApp } from './app.js';
import { getDashboard } from './lib/dashboard.js';

const port = Number(process.env.PORT) || 4317;
const host = process.env.HOST || '127.0.0.1';

const app = createApp();
const server = app.listen(port, host, () => {
  console.log(`[topic-radar] listening on http://${host}:${port}`);
  // Warm the cache in the background so the first dashboard request is fast.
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
