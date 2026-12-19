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
import { fetchTrendOrigin, sanitizeOriginQuery } from './lib/origin.js';
import { ROOT_DIR } from './lib/config.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(compression({ threshold: 1024 }));

  // Basic security headers. There are no inline scripts (the only script tag
  // is the module /app.js), so script-src 'self' holds; inline style
  // attributes are used by generated markup, hence 'unsafe-inline' for style.
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data:; font-src 'self' https://fonts.gstatic.com; connect-src 'self'; base-uri 'self'; form-action 'self'",
    );
    next();
  });

  // Forced refreshes (`?refresh=1`) trigger live crawls of 6 URLs. Rate-limit
  // them per client IP so any visitor can't hammer trends24.in/brand24 through
  // this server. Behind the Cloudflare tunnel every request shares one
  // socket address, so in that deployment this is effectively a global
  // cooldown — acceptable for a single-user dashboard. 0 disables.
  const refreshCooldowns = new Map(); // ip -> last forced-refresh timestamp ms
  function refreshAllowed(req) {
    const cooldownSeconds = Number(process.env.TOPIC_RADAR_REFRESH_COOLDOWN_SECONDS ?? 15);
    if (!Number.isFinite(cooldownSeconds) || cooldownSeconds <= 0) return true;
    const now = Date.now();
    const key = req.ip || 'unknown';
    const last = refreshCooldowns.get(key) || 0;
    if (now - last < cooldownSeconds * 1000) return false;
    refreshCooldowns.set(key, now);
    if (refreshCooldowns.size > 1000) {
      for (const [ip, ts] of refreshCooldowns) {
        if (now - ts > 60 * 60 * 1000) refreshCooldowns.delete(ip);
      }
    }
    return true;
  }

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
      const wantsRefresh = ['1', 'true', 'yes'].includes(String(flag ?? '').toLowerCase());
      // A request inside the cooldown degrades to a cache read instead of
      // starting another live crawl.
      const refresh = wantsRefresh && refreshAllowed(req);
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

  // Optional, on-demand encyclopedic background for one trend (Wikipedia).
  // Failure never affects the dashboard; lookups are cached server-side.
  app.get('/api/origin', async (req, res, next) => {
    try {
      const raw = req.query.name;
      const name = sanitizeOriginQuery(Array.isArray(raw) ? raw[0] : raw);
      if (!name) {
        res.status(400).json({ ok: false, error: 'name query required (1..100 chars)' });
        return;
      }
      const origin = await fetchTrendOrigin(name);
      res.set('Cache-Control', 'no-store');
      res.json({
        ok: origin.found === true,
        name,
        ...origin,
        generatedAt: new Date().toISOString(),
      });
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
      // Font files never change: let browsers cache them hard (they were being
      // re-fetched on every visit because etag is disabled globally).
      if (/\.ttf$/i.test(filePath) || /[\\/]fonts[\\/]/i.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (/\.(?:html|js|css)$/i.test(filePath)) {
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
