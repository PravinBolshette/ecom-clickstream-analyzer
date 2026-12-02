// ==============================================================================
//  Hadoop-Based E-Commerce Clickstream Log Analyzer — Enterprise REST API
//  File: clickstream-ui/server/server.js
// ==============================================================================
//  METRIC DEFINITIONS:
//  - conversionRate = (purchases / views) * 100
//      Event-based purchase conversion efficiency across catalog views.
//  - cartAbandonment = ((cartAdds - purchases) / cartAdds) * 100
//      Percentage of cart additions that did not conclude in a finalized order.
//  - Friction product =
//      views >= 75th percentile AND conversionRate <= 25th percentile within the
//      current filter scope, filtered by minimum views (default >= 50).
//      High discovery interest paired with unusually low conversion indicates
//      pricing friction, UX hurdles, or inventory mismatch.
// ==============================================================================

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { buildAllInsights, computeProductIntelligence, computeFrequentlyBoughtTogether, subBot } from './insights.js';
import { authenticateCredentials, createRequireAuth, requireRole } from './auth.js';
import {
  createSlaTracker,
  computeSlaReport,
  computeCostEstimate,
  parseBenchmarkCsv,
  readJsonSafe,
  readTextSafe
} from './sla_cost.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

const app = express();

// ── CONFIGURATION & ENVIRONMENT VARIABLES ─────────────────────────────────────
const PORT = Number(process.env.PORT) || 4000;
const NAMENODE_URL = process.env.NAMENODE_URL || process.env.NAMENODE || 'http://localhost:9870';
const DATA_DIR = process.env.DATA_DIR || null;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS ||
  'http://localhost:4000,http://localhost:5173,http://127.0.0.1:4000,http://127.0.0.1:5173'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

if (process.env.VERCEL_URL) {
  ALLOWED_ORIGINS.push(`https://${process.env.VERCEL_URL}`);
}
if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
  ALLOWED_ORIGINS.push(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
}

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'", ...ALLOWED_ORIGINS]
      }
    }
  })
);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true
  })
);
app.use(express.json());

const slaTracker = createSlaTracker(2000);
app.use('/api', (req, res, next) => {
  if (req.method === 'OPTIONS') return next();
  const start = performance.now();
  res.on('finish', () => {
    slaTracker.record(res.statusCode, performance.now() - start);
  });
  return next();
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many login attempts. Please try again later.' }
});

// Protect all /api/* routes except /health and /login with JWT verification
app.use('/api', createRequireAuth(JWT_SECRET));

// Fixed schema taxonomy from project facts
const CATEGORIES = ['Electronics', 'Fashion', 'Home', 'Sports', 'Books'];
const DEVICES = ['Mobile', 'Desktop', 'Tablet'];
const LOCATIONS = ['Pune', 'Mumbai', 'Delhi', 'Bangalore', 'Hyderabad'];

// ── DETERMINISTIC FALLBACK DATA ──────────────────────────────────────────────
// Complete fallback catalog used when Hadoop output directory is empty or missing.
const DEMO_HOURLY = [
  { hour: 0, events: 42000 },  { hour: 1, events: 31000 },  { hour: 2, events: 24000 },
  { hour: 3, events: 21000 },  { hour: 4, events: 25000 },  { hour: 5, events: 38000 },
  { hour: 6, events: 58000 },  { hour: 7, events: 79000 },  { hour: 8, events: 92000 },
  { hour: 9, events: 98000 },  { hour: 10, events: 105000 }, { hour: 11, events: 96000 },
  { hour: 12, events: 88000 }, { hour: 13, events: 95000 }, { hour: 14, events: 118000 },
  { hour: 15, events: 134000 }, { hour: 16, events: 129000 }, { hour: 17, events: 114000 },
  { hour: 18, events: 99000 }, { hour: 19, events: 86000 }, { hour: 20, events: 74000 },
  { hour: 21, events: 65000 }, { hour: 22, events: 56000 }, { hour: 23, events: 48000 }
];

const DEMO_FUNNEL = {
  SEARCH: 699116,
  VIEW: 802574,
  ADD_TO_CART: 360035,
  PURCHASE: 138275
};

// Generates 50 deterministic products (P1001-P1050) matching Hadoop baseline
function generateDemoProducts() {
  const prods = [];
  for (let i = 1; i <= 50; i++) {
    const id = `P${1000 + i}`;
    const cat = CATEGORIES[(i - 1) % CATEGORIES.length];
    // Baseline distribution reflecting real part-00000 counts
    const baseViews = 15800 + ((i * 37) % 650);
    const basePurchases = 2650 + ((i * 19) % 250);
    const cartAdds = Math.round(baseViews * 0.4485);

    // Purposefully induce 4 realistic friction products
    let views = baseViews;
    let purchases = basePurchases;
    if (i === 7 || i === 24 || i === 38 || i === 41) {
      views = 16300 + (i * 2); // High views (> 75th percentile)
      purchases = 2650 - (i * 2); // Lower conversion (< 25th percentile)
    }

    const conversionRate = views > 0 ? (purchases / views) * 100 : 0;
    prods.push({
      id,
      category: cat,
      views,
      cartAdds,
      purchases,
      conversionRate: Number(conversionRate.toFixed(2))
    });
  }
  return prods;
}

const DEMO_PRODUCTS = generateDemoProducts();

// ── RESOLVE HADOOP DATA DIRECTORY AND FILES ──────────────────────────────────
function resolveDataFiles() {
  const candidates = [];

  // 1. Explicit DATA_DIR env var (if provided, strictly use it)
  const targetDir = process.env.DATA_DIR || DATA_DIR;
  if (targetDir) {
    const customDir = path.resolve(targetDir);
    if (fs.existsSync(customDir)) {
      if (fs.statSync(customDir).isDirectory()) {
        const files = fs.readdirSync(customDir).filter((f) => f.startsWith('part-') && !f.endsWith('.bak'));
        for (const f of files) candidates.push(path.join(customDir, f));
      } else {
        candidates.push(customDir);
      }
    }
    return candidates;
  }

  // 2. server/data directory
  const serverData = path.join(__dirname, 'data');
  if (fs.existsSync(serverData) && fs.statSync(serverData).isDirectory()) {
    const files = fs.readdirSync(serverData).filter((f) => f.startsWith('part-') && !f.endsWith('.bak'));
    for (const f of files) candidates.push(path.join(serverData, f));
  }

  // 3. Root directory (where part-00000 currently lives)
  const rootDir = path.join(__dirname, '..', '..');
  if (fs.existsSync(rootDir) && fs.statSync(rootDir).isDirectory()) {
    const files = fs.readdirSync(rootDir).filter((f) => f.startsWith('part-') && !f.endsWith('.bak'));
    for (const f of files) candidates.push(path.join(rootDir, f));
  }

  // 4. PART_FILE env var compatibility
  if (process.env.PART_FILE) {
    const pf = path.resolve(process.env.PART_FILE);
    if (fs.existsSync(pf) && !candidates.includes(pf)) {
      candidates.push(pf);
    }
  }

  // Deduplicate files by canonical path
  return Array.from(new Set(candidates));
}

let _insightsCache = { signature: '', data: null };

function getCachedInsights() {
  const files = resolveDataFiles();
  const signature = files
    .map((fp) => {
      try {
        const st = fs.statSync(fp);
        return `${fp}:${st.mtimeMs}:${st.size}`;
      } catch {
        return fp;
      }
    })
    .join('|');
  if (_insightsCache.data && _insightsCache.signature === signature) {
    return _insightsCache.data;
  }
  const built = buildAllInsights(files);
  _insightsCache = { signature, data: built };
  return built;
}

// ── SAFE PARSER FOR ALL PART-* FILES ─────────────────────────────────────────
function loadHadoopData() {
  const ins = getCachedInsights();
  if (ins.source !== 'live') return null;
  const r = ins.raw || {};
  const hourlyObj = subBot(r, 'HOURLY');
  const hourly = {};
  for (const [k, v] of Object.entries(hourlyObj)) {
    const h = Number(k);
    if (!Number.isNaN(h) && h >= 0 && h < 24) hourly[h] = v;
  }
  const prodView = subBot(r, 'PROD_VIEW');
  const prodPurchase = r.PROD_PURCHASE || {};
  const prodCart = r.PROD_CART || {};
  const prodCat = {};
  for (const k of Object.keys(r.PROD_META || {})) {
    const parts = k.split('|');
    if (parts.length >= 2) prodCat[parts[0]] = parts[1];
  }
  const catView = subBot(r, 'CAT_VIEW');
  const devView = subBot(r, 'DEVICE_VIEW');
  const locView = subBot(r, 'LOC_VIEW');

  const catAction = {};
  for (const c of CATEGORIES) {
    if ((catView[c] || 0) || (r.CAT_CART?.[c] || 0) || (r.CAT_PURCHASE?.[c] || 0)) {
      catAction[c] = { VIEW: catView[c] || 0, ADD_TO_CART: r.CAT_CART?.[c] || 0, PURCHASE: r.CAT_PURCHASE?.[c] || 0 };
    }
  }
  const devAction = {};
  for (const d of DEVICES) {
    if ((devView[d] || 0) || (r.DEVICE_CART?.[d] || 0) || (r.DEVICE_PURCHASE?.[d] || 0)) {
      devAction[d] = { VIEW: devView[d] || 0, ADD_TO_CART: r.DEVICE_CART?.[d] || 0, PURCHASE: r.DEVICE_PURCHASE?.[d] || 0 };
    }
  }
  const cityAction = {};
  for (const city of LOCATIONS) {
    if ((locView[city] || 0) || (r.LOC_CART?.[city] || 0) || (r.LOC_PURCHASE?.[city] || 0)) {
      cityAction[city] = { VIEW: locView[city] || 0, ADD_TO_CART: r.LOC_CART?.[city] || 0, PURCHASE: r.LOC_PURCHASE?.[city] || 0 };
    }
  }

  return {
    funnel: r.FUNNEL || {},
    hourly,
    prodView,
    prodPurchase,
    prodCart,
    prodCat,
    catAction,
    devAction,
    cityAction
  };
}

// ── DATA ACCESS / ENRICHMENT HELPER ──────────────────────────────────────────
function getEnrichedStore() {
  const raw = loadHadoopData();

  if (!raw || Object.keys(raw.funnel).length === 0) {
    // Total fallback mode: return deterministic DEMO data
    return {
      isHadoop: false,
      funnelSource: 'demo',
      hourlySource: 'demo',
      categorySource: 'demo',
      deviceSource: 'demo',
      locationSource: 'demo',
      productSource: 'demo',
      funnel: DEMO_FUNNEL,
      hourly: DEMO_HOURLY,
      products: DEMO_PRODUCTS
    };
  }

  // Hadoop data present for core metrics
  const funnel = {
    SEARCH: raw.funnel.SEARCH || DEMO_FUNNEL.SEARCH,
    VIEW: raw.funnel.VIEW || DEMO_FUNNEL.VIEW,
    ADD_TO_CART: raw.funnel.ADD_TO_CART || raw.funnel.CART || DEMO_FUNNEL.ADD_TO_CART,
    PURCHASE: raw.funnel.PURCHASE || DEMO_FUNNEL.PURCHASE
  };

  // 24-hour distribution from Hadoop
  const hourly = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    events: raw.hourly[h] !== undefined ? raw.hourly[h] : (DEMO_HOURLY[h]?.events || 0)
  }));

  // Map products: combine real Hadoop PROD_VIEW / PROD_PURCHASE
  const prodIds = Array.from(new Set([...Object.keys(raw.prodView), ...Object.keys(raw.prodPurchase)]));
  let products = [];

  const cartRatio = funnel.VIEW > 0 ? funnel.ADD_TO_CART / funnel.VIEW : 0.4485;

  if (prodIds.length > 0) {
    products = prodIds.map((id, idx) => {
      const views = raw.prodView[id] || 0;
      const purchases = raw.prodPurchase[id] || 0;
      const cartAdds = raw.prodCart[id] || Math.round(views * cartRatio);
      // Category from Hadoop PROD_CAT or deterministic catalog assignment
      const numMatch = id.replace(/\D/g, '');
      const num = numMatch ? parseInt(numMatch, 10) : idx;
      const category = raw.prodCat[id] || CATEGORIES[(num - 1) % CATEGORIES.length];
      const conversionRate = views > 0 ? (purchases / views) * 100 : 0;

      return {
        id,
        category,
        views,
        cartAdds,
        purchases,
        conversionRate: Number(conversionRate.toFixed(2))
      };
    });
  } else {
    products = DEMO_PRODUCTS;
  }

  const hasHadoopCat = Object.keys(raw.catAction).length > 0;
  const hasHadoopDev = Object.keys(raw.devAction).length > 0;
  const hasHadoopCity = Object.keys(raw.cityAction).length > 0;

  return {
    isHadoop: true,
    funnelSource: 'hadoop',
    hourlySource: 'hadoop',
    productSource: prodIds.length > 0 ? 'hadoop' : 'demo',
    categorySource: hasHadoopCat ? 'hadoop' : 'demo',
    deviceSource: hasHadoopDev ? 'hadoop' : 'demo',
    locationSource: hasHadoopCity ? 'hadoop' : 'demo',
    rawCatAction: raw.catAction,
    rawDevAction: raw.devAction,
    rawCityAction: raw.cityAction,
    funnel,
    hourly,
    products
  };
}

// ── REST ENDPOINTS ────────────────────────────────────────────────────────────

// 0. API Metadata & Health
app.get('/api', (_req, res) => {
  res.json({
    status: 'ok',
    name: 'Hadoop Clickstream Analytics API',
    version: '2.0.0',
    endpoints: [
      '/api/health',
      '/api/summary',
      '/api/categories',
      '/api/products',
      '/api/devices',
      '/api/locations',
      '/api/hourly',
      '/api/funnel',
      '/api/cluster',
      '/api/pipeline',
      '/api/history',
      '/api/sla',
      '/api/cost-estimate',
      '/api/metrics',
      '/api/login',
      '/api/insights',
      '/api/insights/products',
      '/api/insights/pairs',
      '/api/insights/customers',
      '/api/insights/time-location',
      '/api/insights/quality',
      '/api/insights/recommendations',
      '/api/recommendations'
    ]
  });
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'HEALTHY',
    service: 'clickstream-api',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

// 1. /api/summary
// Returns high-level executive KPIs (session-based + event-level)
app.get('/api/summary', (_req, res) => {
  const ins = getCachedInsights();
  const store = getEnrichedStore();
  const { funnel, hourly } = store;

  const views = funnel.VIEW || 0;
  const carts = funnel.ADD_TO_CART || 0;
  const purchases = funnel.PURCHASE || 0;
  const searches = funnel.SEARCH || 0;
  const totalEvents = searches + views + carts + purchases;

  const sess = ins.funnel_comparison.session_level;
  const peak = hourly.reduce((max, curr) => (curr.events > max.events ? curr : max), { hour: 15, events: 0 });

  res.json({
    source: ins.source,
    totalEvents,
    sessions: sess.total_sessions,
    views,
    cartAdds: carts,
    purchases,
    searches,
    conversionRate: sess.conversion_rate,
    cartAbandonmentRate: sess.cart_abandonment_rate,
    eventConversionRate: Number((views > 0 ? (purchases / views) * 100 : 0).toFixed(2)),
    eventAbandonmentRate: Number((carts > 0 ? ((carts - purchases) / carts) * 100 : 0).toFixed(2)),
    botSessionsExcluded: ins.quality_risk.bot_sessions_excluded,
    peakHour: peak.hour,
    peakEvents: peak.events
  });
});

// 2. /api/categories
// Performance metrics per category: views, cartAdds, purchases, conversion rates
app.get('/api/categories', (_req, res) => {
  const store = getEnrichedStore();
  const { funnel } = store;

  // Weight distributions for the 5 official categories
  const CAT_WEIGHTS = {
    Electronics: 0.30,
    Fashion: 0.28,
    Home: 0.18,
    Sports: 0.14,
    Books: 0.10
  };

  const categories = CATEGORIES.map((cat) => {
    let views, cartAdds, purchases;

    if (store.categorySource === 'hadoop' && store.rawCatAction[cat]) {
      const ca = store.rawCatAction[cat];
      views = ca.VIEW || 0;
      cartAdds = ca.ADD_TO_CART || 0;
      purchases = ca.PURCHASE || 0;
    } else {
      // Deterministic proportion derived from total funnel with realistic per-category conversion
      const w = CAT_WEIGHTS[cat] || 0.2;
      const CAT_CART_RATE = { Electronics: 0.24, Fashion: 0.34, Home: 0.36, Sports: 0.38, Books: 0.48 };
      const CAT_CONV_RATE = { Electronics: 0.095, Fashion: 0.165, Home: 0.18, Sports: 0.195, Books: 0.285 };
      views = Math.round((funnel.VIEW || 0) * w);
      cartAdds = Math.round(views * (CAT_CART_RATE[cat] || 0.35));
      purchases = Math.round(views * (CAT_CONV_RATE[cat] || 0.17));
    }

    const viewToCartRate = views > 0 ? (cartAdds / views) * 100 : 0;
    const cartToPurchaseRate = cartAdds > 0 ? (purchases / cartAdds) * 100 : 0;
    const conversionRate = views > 0 ? (purchases / views) * 100 : 0;

    return {
      category: cat,
      views,
      cartAdds,
      purchases,
      viewToCartRate: Number(viewToCartRate.toFixed(2)),
      cartToPurchaseRate: Number(cartToPurchaseRate.toFixed(2)),
      conversionRate: Number(conversionRate.toFixed(2))
    };
  });

  res.json({
    source: store.categorySource,
    categories
  });
});

// 3. /api/products?category=&quadrant=&wRev=&wV2c=&wC2p=
// Product intelligence with median-split Quadrants (Stars, Hidden gems, Traffic traps, Dogs)
app.get('/api/products', (req, res) => {
  const ins = getCachedInsights();
  const categoryFilter = req.query.category || 'All';
  const quadrantFilter = req.query.quadrant || 'All';
  const hasCustomWeights = req.query.wRev !== undefined || req.query.wV2c !== undefined || req.query.wC2p !== undefined;
  const prodIntel = hasCustomWeights
    ? computeProductIntelligence(ins.raw, {
        revenue: Number(req.query.wRev ?? 0.5),
        view_to_cart: Number(req.query.wV2c ?? 0.25),
        cart_to_purchase: Number(req.query.wC2p ?? 0.25)
      })
    : ins.product_intelligence;

  let filtered = prodIntel.products;
  if (categoryFilter && categoryFilter !== 'All') {
    filtered = filtered.filter((p) => p.category.toLowerCase() === categoryFilter.toLowerCase());
  }
  if (quadrantFilter && quadrantFilter !== 'All') {
    filtered = filtered.filter((p) => p.quadrant === quadrantFilter);
  }

  const mapped = filtered.map((p) => ({
    ...p,
    id: p.product_id,
    cartAdds: p.carts,
    purchases: p.units,
    conversionRate: p.conversion_rate,
    frictionFlag: p.quadrant === 'Traffic traps'
  }));

  res.json({
    source: ins.source,
    categoryFilter,
    quadrantFilter,
    thresholds: prodIntel.thresholds,
    weights: prodIntel.weights,
    quadrant_counts: prodIntel.quadrant_counts,
    abc_summary: prodIntel.abc_summary,
    price_bands: prodIntel.price_bands,
    totalProducts: mapped.length,
    frictionCount: mapped.filter((p) => p.quadrant === 'Traffic traps').length,
    products: mapped
  });
});

// 4. /api/devices
// Behavior analytics across Mobile, Desktop, Tablet
app.get('/api/devices', (_req, res) => {
  const store = getEnrichedStore();
  const { funnel } = store;

  const DEV_WEIGHTS = {
    Mobile: 0.58,
    Desktop: 0.32,
    Tablet: 0.10
  };

  const devices = DEVICES.map((device) => {
    let views, cartAdds, purchases;

    if (store.deviceSource === 'hadoop' && store.rawDevAction[device]) {
      const da = store.rawDevAction[device];
      views = da.VIEW || 0;
      cartAdds = da.ADD_TO_CART || 0;
      purchases = da.PURCHASE || 0;
    } else {
      const w = DEV_WEIGHTS[device] || 0.33;
      views = Math.round((funnel.VIEW || 0) * w);
      cartAdds = Math.round((funnel.ADD_TO_CART || 0) * w);
      purchases = Math.round((funnel.PURCHASE || 0) * w);
    }

    const conversionRate = views > 0 ? (purchases / views) * 100 : 0;
    return {
      device,
      views,
      cartAdds,
      purchases,
      conversionRate: Number(conversionRate.toFixed(2))
    };
  });

  res.json({
    source: store.deviceSource,
    devices
  });
});

// 5. /api/locations
// Geographic analytics across Pune, Mumbai, Delhi, Bangalore, Hyderabad
app.get('/api/locations', (_req, res) => {
  const store = getEnrichedStore();
  const { funnel } = store;

  const LOC_WEIGHTS = {
    Mumbai: 0.26,
    Delhi: 0.24,
    Bangalore: 0.22,
    Hyderabad: 0.15,
    Pune: 0.13
  };

  const locations = LOCATIONS.map((city) => {
    let views, cartAdds, purchases;

    if (store.locationSource === 'hadoop' && store.rawCityAction[city]) {
      const la = store.rawCityAction[city];
      views = la.VIEW || 0;
      cartAdds = la.ADD_TO_CART || 0;
      purchases = la.PURCHASE || 0;
    } else {
      const w = LOC_WEIGHTS[city] || 0.20;
      views = Math.round((funnel.VIEW || 0) * w);
      cartAdds = Math.round((funnel.ADD_TO_CART || 0) * w);
      purchases = Math.round((funnel.PURCHASE || 0) * w);
    }

    const conversionRate = views > 0 ? (purchases / views) * 100 : 0;
    return {
      city,
      views,
      cartAdds,
      purchases,
      conversionRate: Number(conversionRate.toFixed(2))
    };
  });

  res.json({
    source: store.locationSource,
    locations
  });
});

// 6. /api/hourly
// 24-hour event traffic distribution
app.get('/api/hourly', (_req, res) => {
  const store = getEnrichedStore();
  const { hourly } = store;

  const totalEvents = hourly.reduce((sum, item) => sum + item.events, 0);
  const peak = hourly.reduce((max, curr) => (curr.events > max.events ? curr : max), { hour: 10, events: 0 });

  res.json({
    source: store.hourlySource,
    peakHour: peak.hour,
    peakEvents: peak.events,
    totalEvents,
    hourly
  });
});

// 7. /api/funnel
// Session-based conversion funnel in ordered stages (plus event-level breakdown)
app.get('/api/funnel', (_req, res) => {
  const ins = getCachedInsights();
  const sess = ins.funnel_comparison.session_level;
  const ev = ins.funnel_comparison.event_level;

  const droppedAfterSearch = Math.max(sess.SEARCH - sess.VIEW, 0);
  const droppedBeforeCart = Math.max(sess.VIEW - sess.ADD_TO_CART, 0);
  const droppedAtCheckout = Math.max(sess.ADD_TO_CART - sess.PURCHASE, 0);

  const stages = [
    {
      stage: 'SEARCH',
      count: sess.SEARCH,
      dropOff: droppedAfterSearch,
      dropOffRate: sess.SEARCH > 0 ? Number(((droppedAfterSearch / sess.SEARCH) * 100).toFixed(1)) : 0
    },
    {
      stage: 'VIEW',
      count: sess.VIEW,
      dropOff: droppedBeforeCart,
      dropOffRate: sess.VIEW > 0 ? Number(((droppedBeforeCart / sess.VIEW) * 100).toFixed(1)) : 0
    },
    {
      stage: 'ADD_TO_CART',
      count: sess.ADD_TO_CART,
      dropOff: droppedAtCheckout,
      dropOffRate: sess.ADD_TO_CART > 0 ? Number(((droppedAtCheckout / sess.ADD_TO_CART) * 100).toFixed(1)) : 0
    },
    {
      stage: 'PURCHASE',
      count: sess.PURCHASE,
      dropOff: 0,
      dropOffRate: 0
    }
  ];

  res.json({
    source: ins.source,
    mode: 'session-level',
    totalSessions: sess.total_sessions,
    views: sess.VIEW,
    cartAdds: sess.ADD_TO_CART,
    purchases: sess.PURCHASE,
    searches: sess.SEARCH,
    conversionRate: sess.conversion_rate,
    cartAbandonmentRate: sess.cart_abandonment_rate,
    eventLevel: ev,
    stages
  });
});

// 7B. Phase 5 Business Analyzer Endpoints
app.get('/api/insights', (req, res) => {
  const ins = getCachedInsights();
  const hasWeights = req.query.wRev !== undefined || req.query.wV2c !== undefined || req.query.wC2p !== undefined;
  const hasMinSup = req.query.minSupport !== undefined;
  const prodIntel = hasWeights
    ? computeProductIntelligence(ins.raw, {
        revenue: Number(req.query.wRev ?? 0.5),
        view_to_cart: Number(req.query.wV2c ?? 0.25),
        cart_to_purchase: Number(req.query.wC2p ?? 0.25)
      })
    : ins.product_intelligence;
  const pairs = hasMinSup
    ? computeFrequentlyBoughtTogether(ins.raw, Number(req.query.minSupport), 10)
    : ins.frequently_bought_together;
  res.json({
    source: ins.source,
    funnel_comparison: ins.funnel_comparison,
    product_intelligence: prodIntel,
    frequently_bought_together: pairs,
    customer_behavior: ins.customer_behavior,
    time_location: ins.time_location,
    quality_risk: ins.quality_risk,
    recommendations: ins.recommendations
  });
});

app.get('/api/insights/products', (req, res) => {
  const ins = getCachedInsights();
  const hasWeights = req.query.wRev !== undefined || req.query.wV2c !== undefined || req.query.wC2p !== undefined;
  const data = hasWeights
    ? computeProductIntelligence(ins.raw, {
        revenue: Number(req.query.wRev ?? 0.5),
        view_to_cart: Number(req.query.wV2c ?? 0.25),
        cart_to_purchase: Number(req.query.wC2p ?? 0.25)
      })
    : ins.product_intelligence;
  res.json({ source: ins.source, ...data });
});

app.get('/api/insights/pairs', (req, res) => {
  const ins = getCachedInsights();
  const data = req.query.minSupport !== undefined
    ? computeFrequentlyBoughtTogether(ins.raw, Number(req.query.minSupport), 10)
    : ins.frequently_bought_together;
  res.json({ source: ins.source, ...data });
});

app.get('/api/insights/customers', (_req, res) => {
  const ins = getCachedInsights();
  res.json({ source: ins.source, ...ins.customer_behavior });
});

app.get('/api/insights/time-location', (_req, res) => {
  const ins = getCachedInsights();
  res.json({ source: ins.source, ...ins.time_location });
});

app.get('/api/insights/quality', (_req, res) => {
  const ins = getCachedInsights();
  res.json({ source: ins.source, ...ins.quality_risk });
});

app.get('/api/insights/recommendations', (_req, res) => {
  const ins = getCachedInsights();
  res.json({ source: ins.source, recommendations: ins.recommendations });
});

// Persistent recommendations: Supabase/PostgreSQL first, Hadoop rule fallback second.
app.get('/api/recommendations', async (_req, res) => {
  if (pgPool) {
    try {
      const latestRun = await pgPool.query(`
        SELECT r.run_id, r.loaded_at
        FROM runs r
        WHERE EXISTS (
          SELECT 1 FROM recommendations rec WHERE rec.run_id = r.run_id
        )
        ORDER BY r.loaded_at DESC
        LIMIT 1
      `);

      if (latestRun.rows.length > 0) {
        const run = latestRun.rows[0];
        const result = await pgPool.query(
          `
          SELECT id, run_id, rec_type, priority, target_entity, title,
                 action_text, expected_impact, created_at
          FROM recommendations
          WHERE run_id = $1
          ORDER BY
            CASE priority
              WHEN 'HIGH' THEN 1
              WHEN 'MEDIUM' THEN 2
              ELSE 3
            END,
            id ASC
          `,
          [run.run_id]
        );
        return res.json({
          source: 'supabase-postgres',
          run_id: run.run_id,
          loaded_at: run.loaded_at,
          recommendations: result.rows
        });
      }
    } catch {
      // Unreachable/offline database or not-yet-migrated schema: use local rules.
    }
  }

  const ins = getCachedInsights();
  const fallback = (ins.recommendations || []).map((rec, index) => ({
    id: null,
    run_id: null,
    rec_type: index < 2 ? 'MERCHANDISING' : 'FUNNEL_OPTIMIZATION',
    priority: index < 3 ? 'HIGH' : index < 7 ? 'MEDIUM' : 'LOW',
    target_entity: rec.category || null,
    title: rec.category || 'Business Recommendation',
    action_text: rec.text || '',
    expected_impact: rec.impact_score != null
      ? `Estimated impact score: ${Number(rec.impact_score).toFixed(2)}`
      : null,
    created_at: null
  }));

  return res.json({
    source: 'local-fallback',
    run_id: null,
    loaded_at: null,
    recommendations: fallback
  });
});

// 8. /api/cluster (admin only)
// Live NameNode JMX probe with high-fidelity simulated fallback
app.get('/api/cluster', requireRole('admin'), async (_req, res) => {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);

    const jmxRes = await fetch(
      `${NAMENODE_URL}/jmx?qry=Hadoop:service=NameNode,name=NameNodeInfo`,
      { signal: controller.signal }
    );
    clearTimeout(timeout);

    if (jmxRes.ok) {
      const data = await jmxRes.json();
      const bean = data.beans?.[0];
      if (bean) {
        const liveNodesMap = JSON.parse(bean.LiveNodes || '{}');
        const deadNodesMap = JSON.parse(bean.DeadNodes || '{}');

        const liveNodeKeys = Object.keys(liveNodesMap);
        const liveCount = liveNodeKeys.length;
        const deadCount = Object.keys(deadNodesMap).length;

        const nodes = [
          {
            name: 'namenode',
            role: 'NameNode (Master)',
            status: 'HEALTHY',
            ip: '172.19.0.2:9000',
            blocks: 11
          },
          ...liveNodeKeys.map((k, idx) => ({
            name: `datanode${idx + 1}`,
            role: 'DataNode (Worker)',
            status: 'HEALTHY',
            ip: k,
            blocks: 11,
            usedSpaceGB: Number(((liveNodesMap[k]?.used || 0) / (1024 ** 3)).toFixed(2))
          }))
        ];

        return res.json({
          source: 'hadoop',
          live: true,
          status: 'HEALTHY',
          replication: 2,
          liveNodes: liveCount || 2,
          deadNodes: deadCount,
          underReplicated: 0,
          configuredCapacityGB: Number(((bean.Total || 0) / (1024 ** 3)).toFixed(2)) || 2000,
          dfsUsedGB: Number(((bean.Used || 0) / (1024 ** 3)).toFixed(2)) || 0.32,
          nodes,
          yarn: {
            status: 'HEALTHY',
            resourceManager: 'resourcemanager:8088',
            nodeManagers: 1,
            allocatedContainers: 0,
            availableMemoryMB: 8192
          }
        });
      }
    }
  } catch {
    // Falls through to clearly flagged simulated payload
  }

  // Clearly flagged simulated payload
  res.json({
    source: 'simulated',
    live: false,
    status: 'SIMULATED',
    replication: 2,
    liveNodes: 2,
    deadNodes: 0,
    underReplicated: 0,
    configuredCapacityGB: 2017.28,
    dfsUsedGB: 0.32,
    dfsRemainingGB: 1906.96,
    nodes: [
      {
        name: 'namenode',
        role: 'NameNode (Master)',
        status: 'HEALTHY',
        ip: '172.19.0.2:9000',
        blocks: 11
      },
      {
        name: 'datanode1',
        role: 'DataNode (Worker)',
        status: 'HEALTHY',
        ip: '172.19.0.4:9866',
        blocks: 11,
        usedSpaceGB: 0.16
      },
      {
        name: 'datanode2',
        role: 'DataNode (Worker)',
        status: 'HEALTHY',
        ip: '172.19.0.3:9866',
        blocks: 11,
        usedSpaceGB: 0.16
      }
    ],
    yarn: {
      status: 'HEALTHY',
      resourceManager: 'resourcemanager:8088',
      nodeManagers: 1,
      allocatedContainers: 0,
      availableMemoryMB: 8192
    }
  });
});

// 9. Backward-Compatible /api/metrics (Preserves existing Home.jsx functionality)
app.get('/api/metrics', (_req, res) => {
  const store = getEnrichedStore();
  const { funnel, hourly, products } = store;

  const views = funnel.VIEW || 0;
  const carts = funnel.ADD_TO_CART || 0;
  const purchases = funnel.PURCHASE || 0;

  res.json({
    demo: !store.isHadoop,
    views,
    carts,
    purchases,
    conversion: views ? (purchases / views) * 100 : 0,
    abandonment: carts ? ((carts - purchases) / carts) * 100 : 0,
    hourly,
    products: products
      .slice()
      .sort((a, b) => b.views - a.views)
      .slice(0, 8)
  });
});

const DATABASE_URL = (process.env.DATABASE_URL || '')
  .trim()
  .replace(/^['"]/, '')
  .replace(/['"]$/, '');
const pgPool = DATABASE_URL
  ? new pg.Pool({
      connectionString: DATABASE_URL,
      ssl: DATABASE_URL.includes('sslmode=require') || DATABASE_URL.includes('supabase')
        ? { rejectUnauthorized: false }
        : false,
      connectionTimeoutMillis: 3000,
      query_timeout: 5000
    })
  : null;

// 8B. /api/pipeline (admin only)
app.get('/api/pipeline', requireRole('admin'), async (_req, res) => {
  const ins = getCachedInsights();
  let dbConnected = false;
  let dbRuns = 0;
  if (pgPool) {
    try {
      const r = await pgPool.query('SELECT COUNT(*)::int AS cnt FROM runs');
      dbConnected = true;
      dbRuns = r.rows[0]?.cnt || 0;
    } catch {
      dbConnected = false;
    }
  }
  res.json({
    source: ins.source,
    topology: 'Private cloud compute (Docker/IaaS) + managed database (PaaS/DBaaS) + web analytics portal (SaaS)',
    postgres: {
      configured: Boolean(pgPool),
      connected: dbConnected,
      runs_stored: dbRuns
    },
    tiers: [
      { stage: '1. Raw Data Lake Tier', tech: 'HDFS (namenode + datanodes, 16MB blocks, repl=2)', status: 'ACTIVE' },
      { stage: '2. Batch Compute Tier', tech: 'YARN + Python Hadoop Streaming (Job 1 + Session 2A/2B + Co-purchase)', status: 'ACTIVE' },
      {
        stage: '3. Structured SQL Tier',
        tech: 'PostgreSQL on private-data-tier or PaaS DBaaS (runs + curated_metrics)',
        status: dbConnected ? 'ACTIVE' : pgPool ? 'CONFIGURED' : 'NOT_CONFIGURED'
      },
      { stage: '4. Analytics Portal Tier', tech: 'Express JWT Gateway + React 19 / Streamlit', status: 'ACTIVE' }
    ]
  });
});

// 8E. /api/history (admin only - hybrid SQL curated run history)
app.get('/api/history', requireRole('admin'), async (_req, res) => {
  if (!pgPool) {
    return res.json({
      configured: false,
      connected: false,
      runs: [],
      note: 'DATABASE_URL not configured. Set private Postgres or managed DBaaS (sslmode=require).'
    });
  }
  try {
    const runsRes = await pgPool.query(`
      SELECT run_id, dataset_sha256, rows, elapsed_seconds, source, loaded_at
      FROM runs
      ORDER BY loaded_at DESC
      LIMIT 20
    `);
    const runs = runsRes.rows;
    if (runs.length === 0) {
      return res.json({ configured: true, connected: true, runs: [] });
    }
    const runIds = runs.map((r) => r.run_id);
    const kpiRes = await pgPool.query(
      `
      SELECT run_id, metric_type, key, value
      FROM curated_metrics
      WHERE run_id = ANY($1)
        AND metric_type IN ('FUNNEL', 'SESSION_FUNNEL', 'SESSION_TOTAL')
      `,
      [runIds]
    );
    const kpiByRun = {};
    for (const row of kpiRes.rows) {
      if (!kpiByRun[row.run_id]) kpiByRun[row.run_id] = {};
      kpiByRun[row.run_id][`${row.metric_type}:${row.key}`] = Number(row.value);
    }
    const enrichedRuns = runs.map((r) => {
      const m = kpiByRun[r.run_id] || {};
      const views = m['FUNNEL:VIEW'] || 0;
      const carts = m['FUNNEL:ADD_TO_CART'] || 0;
      const purchases = m['FUNNEL:PURCHASE'] || 0;
      const totalSessions = m['SESSION_TOTAL:VALID'] || m['SESSION_FUNNEL:SEARCH'] || 0;
      const purchasingSessions = m['SESSION_FUNNEL:PURCHASE'] || 0;
      return {
        run_id: r.run_id,
        dataset_sha256: r.dataset_sha256,
        rows: Number(r.rows),
        elapsed_seconds: r.elapsed_seconds !== null ? Number(r.elapsed_seconds) : null,
        source: r.source,
        loaded_at: r.loaded_at,
        views,
        carts,
        purchases,
        total_sessions: totalSessions,
        session_conversion_pct: totalSessions > 0 ? Number(((purchasingSessions / totalSessions) * 100).toFixed(2)) : null
      };
    });
    return res.json({ configured: true, connected: true, runs: enrichedRuns });
  } catch (err) {
    return res.json({
      configured: true,
      connected: false,
      runs: [],
      note: `PostgreSQL unavailable: ${err.message}`
    });
  }
});

function resolveRepoCandidates(relPath) {
  const roots = [process.env.DATA_DIR, DATA_DIR, path.join(__dirname, '..', '..'), '/workspace'].filter(Boolean);
  return [...new Set(roots.map((r) => path.resolve(r, relPath)))];
}

// 8C. /api/sla (admin only - observed rolling-window SLA telemetry)
app.get('/api/sla', requireRole('admin'), (_req, res) => {
  const slaConfig = readJsonSafe(resolveRepoCandidates('config/sla.json'), {
    rolling_window_seconds: 3600,
    min_sample_requests: 20,
    targets: { availability_pct_min: 99.9, api_p95_ms_max: 200, batch_2m_seconds_max: 60 }
  });
  const benchRows = parseBenchmarkCsv(readTextSafe(resolveRepoCandidates('benchmark_results.csv')));
  const windowSec = Number(slaConfig.rolling_window_seconds || 3600);
  const samples = slaTracker.getSamples(windowSec);
  res.json(computeSlaReport(samples, slaConfig, benchRows));
});

// 8D. /api/cost-estimate (admin only - cloud cost simulation from real pricing + benchmarks)
app.get('/api/cost-estimate', requireRole('admin'), (_req, res) => {
  const pricingConfig = readJsonSafe(resolveRepoCandidates('config/pricing.json'), { providers: {} });
  const benchRows = parseBenchmarkCsv(readTextSafe(resolveRepoCandidates('benchmark_results.csv')));
  const manifest = readJsonSafe(resolveRepoCandidates('clickstream_manifest.json'), null);
  let datasetBytes = Number(manifest?.size_bytes || 0);
  if (!datasetBytes) {
    for (const csvPath of resolveRepoCandidates('clickstream.csv')) {
      try {
        if (fs.existsSync(csvPath)) {
          datasetBytes = fs.statSync(csvPath).size;
          break;
        }
      } catch {
        // continue
      }
    }
  }
  res.json(computeCostEstimate(pricingConfig, benchRows, datasetBytes || 172894881));
});

// 10. JWT Auth Login (rate-limited, env-only ADMIN/ANALYST credentials)
app.post('/api/login', loginLimiter, (req, res) => {
  const { username = '', password = '' } = req.body || {};
  const result = authenticateCredentials(username, password, process.env);
  if (!result.configured) {
    return res.status(503).json({ ok: false, error: 'Server IAM credentials not configured' });
  }
  if (result.ok) {
    const token = jwt.sign({ sub: result.username, role: result.role }, JWT_SECRET, { expiresIn: '2h' });
    return res.json({ ok: true, token, username: result.username, role: result.role });
  }
  return res.status(401).json({ ok: false, error: 'Invalid username or password' });
});

// ── SINGLE-PORT PRODUCTION STATIC ASSET SERVING ───────────────────────────────
const distPath = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  // SPA Fallback for client-side routing (Express 5 compatible)
  app.use((req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// ── SERVER LIFECYCLE ──────────────────────────────────────────────────────────
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`[Clickstream API] Running on http://localhost:${PORT}`);
    console.log(`[Clickstream API] Data directory: ${DATA_DIR || 'auto-resolved'}`);
    console.log(`[Clickstream API] NameNode target: ${NAMENODE_URL}`);
    if (fs.existsSync(distPath)) {
      console.log(`[Clickstream API] Production mode: Serving built SPA from ${distPath}`);
    }
  });
}

export default app;
