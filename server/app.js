/**
 * Express app factory. Routes:
 *   GET /api/health
 *   GET /api/dashboard[?refresh=1]
 *   GET /api/source
 *   static files from public/
 */
import express from 'express';
import compression from 'compression';
import path from 'node:path';
import { getDashboard } from './lib/dashboard.js';
import { buildSourceDebug } from './lib/source-debug.js';
import { ROOT_DIR } from './lib/config.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(compression({ threshold: 1024 }));

  app.get('/api/health', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      uptime: Number(process.uptime().toFixed(3)),
      now: new Date().toISOString(),
    });
  });

  app.get('/api/dashboard', async (req, res, next) => {
    try {
      const raw = req.query.refresh;
      const flag = Array.isArray(raw) ? raw[0] : raw;
      const refresh = ['1', 'true', 'yes'].includes(String(flag ?? '').toLowerCase());
      const data = await getDashboard({ refresh });
      res.set('Cache-Control', 'no-store');
      res.json(data);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/source', async (req, res, next) => {
    try {
      const data = await getDashboard({ refresh: false });
      res.set('Cache-Control', 'no-store');
      res.json(await buildSourceDebug(data));
    } catch (error) {
      next(error);
    }
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ ok: false, error: 'Not found' });
  });

  app.use(express.static(path.join(ROOT_DIR, 'public'), {
    index: 'index.html',
    maxAge: 0,
    setHeaders(res, filePath) {
      if (/\.(?:html|js|css)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    },
  }));

  app.use((req, res) => {
    res.status(404).type('text/plain').send('Not found');
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    console.error(`[topic-radar] ${req.method} ${req.originalUrl} failed:`, error?.stack || error);
    if (res.headersSent) return next(error);
    res.status(500).json({ ok: false, error: 'Internal server error' });
  });

  return app;
}
