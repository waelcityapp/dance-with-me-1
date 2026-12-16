import pushHandlers from './api/_lib/handlers/push.js';
import ogEvent from './api/_lib/handlers/og-event.js';
import sitemapHandler from './api/_lib/handlers/sitemap.js';
import apiHandler from './api/index.js';
import deleteMedia from './api/_lib/handlers/delete-media.js';
import adReport from './api/_lib/handlers/ad-report.js';
import marketingRedirect from './api/_lib/handlers/marketing-redirect.js';
import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import { initializeApp, getApps } from "firebase/app";
import { getFirestore, collection, getDocs } from "firebase/firestore";

// Initialize Firebase SDK on server for reliable event metadata & SEO without 429 quota limits
let db: any = null;
try {
  const cfgRaw = fs.readFileSync(path.join(process.cwd(), "firebase-applet-config.json"), "utf-8");
  const cfg = JSON.parse(cfgRaw);
  const fbApp = !getApps().length ? initializeApp(cfg) : getApps()[0];
  db = getFirestore(fbApp);
} catch (e) {
  console.warn("Server Firebase initialization note:", e);
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // JSON Body Parser for API routes
  app.use(express.json({ limit: "10mb" }));

  app.all('/api/ad-report', adReport);
  app.all('/r/:code', marketingRedirect);

  // Health check endpoint
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // Use the same ownership and shared-asset checks as the deployed API.
  app.post('/api/delete-media', deleteMedia);

  for (const [route, handler] of Object.entries(pushHandlers)) app.all('/api' + route, handler);
  app.all(['/api/event-social', '/api/ad-change-requests', '/api/translate'], apiHandler);

  // Dynamic Open Graph / SEO Preview for Shared Events
  // Allows WhatsApp, Facebook, Twitter, and Telegram to render the event banner & details
  app.get("/api/og-image", (req, res) => {
    const defaultLogo = "https://res.cloudinary.com/dynasmcaj/image/upload/fbyjfjq8equle5pl7kwz.png";
    const imgUrl = (req.query.url as string) || defaultLogo;
    res.redirect(302, imgUrl);
  });

  app.get(['/', '/api/og-event', '/e/:eventId', '/event/:eventId', '/events/:eventId', '/categories/:category.html'], (req, res, next) => {
    const event = req.query.event || req.params.eventId;
    if (!event && req.path === '/' && process.env.NODE_ENV !== 'production') return next();
    req.query = { ...req.query, event, page: req.params.category || req.query.page || 'home' };
    return ogEvent(req, res);
  });

  app.get("/api/events", async (req, res) => {
    try {
      if (db) {
        const snap = await getDocs(collection(db, "events"));
        const events = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        return res.json({ events });
      }
      return res.status(500).json({ error: "Database not initialized" });
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
    }
  });

  // Dynamic Sitemap.xml generator with all active events for Google indexing
  app.get("/sitemap.xml", sitemapHandler);

  // Robots.txt
  app.get("/robots.txt", (req, res) => {
    const host = (req.headers['x-forwarded-host'] || req.headers.host || 'cityeve.online') as string;
    const proto = (req.headers['x-forwarded-proto'] || 'https') as string;
    const content = `User-agent: *
Allow: /
Sitemap: ${proto}://${host}/sitemap.xml
`;
    res.setHeader("Content-Type", "text/plain");
    return res.send(content);
  });

  // Vite development middleware vs Static production serving
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`CityEve Web Server running on port ${PORT}`);
  });
}

startServer();
