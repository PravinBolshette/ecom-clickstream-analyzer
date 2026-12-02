// ==============================================================================
//  clickstream-ui/server/insights.js
//  Business Analyzer consuming Hadoop MapReduce TSV outputs (part-*) only.
//  Mirrors analytics/insights.py for zero-latency Express REST serving.
// ==============================================================================

import fs from 'fs';

const CATEGORIES = ['Electronics', 'Fashion', 'Home', 'Sports', 'Books'];
const DEVICES = ['Mobile', 'Desktop', 'Tablet'];
const LOCATIONS = ['Mumbai', 'Delhi', 'Bangalore', 'Hyderabad', 'Pune'];

export function loadRawTsvMetrics(filePaths) {
  if (!filePaths || filePaths.length === 0) return null;
  const raw = {};
  let parsedLines = 0;

  for (const fp of filePaths) {
    try {
      if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) continue;
      const lines = fs.readFileSync(fp, 'utf8').split(/\r?\n/);
      for (const ln of lines) {
        const s = ln.trim();
        if (!s) continue;
        const parts = s.split('\t');
        if (parts.length !== 3) continue;
        const [metric, key, valStr] = parts;
        const val = Number(valStr);
        if (Number.isNaN(val)) continue;
        if (!raw[metric]) raw[metric] = {};
        if (metric === 'USER_LAST_DAY') {
          raw[metric][key] = Math.max(raw[metric][key] || 0, val);
        } else {
          raw[metric][key] = (raw[metric][key] || 0) + val;
        }
        parsedLines++;
      }
    } catch {
      // skip unreadable file
    }
  }
  return parsedLines > 0 ? raw : null;
}

export function buildFallbackRawMetrics() {
  const raw = {
    FUNNEL: { SEARCH: 12000, VIEW: 8500, ADD_TO_CART: 2800, PURCHASE: 1100 },
    SESSION_FUNNEL: { SEARCH: 3200, VIEW: 3200, ADD_TO_CART: 1900, PURCHASE: 920 },
    SESSION_TOTAL: { VALID: 3200 },
    BOT_FILTER: { SESSIONS_EXCLUDED: 96, EVENTS_EXCLUDED: 2880 },
    HOURLY: {},
    HOURLY_PURCHASE: {},
    PROD_META: {},
    PROD_VIEW: {},
    PROD_CART: {},
    PROD_PURCHASE: {},
    PROD_REVENUE: {},
    PROD_DAY_PURCHASE: {},
    CAT_VIEW: { Electronics: 2500, Fashion: 2000, Home: 1600, Sports: 1300, Books: 1100 },
    CAT_CART: { Electronics: 650, Fashion: 720, Home: 520, Sports: 460, Books: 450 },
    CAT_PURCHASE: { Electronics: 160, Fashion: 260, Home: 180, Sports: 190, Books: 310 },
    CAT_REVENUE: { Electronics: 88000, Fashion: 23400, Home: 36000, Sports: 22800, Books: 7750 },
    DEVICE_VIEW: { Mobile: 5100, Desktop: 2550, Tablet: 850 },
    DEVICE_CART: { Mobile: 1500, Desktop: 1000, Tablet: 300 },
    DEVICE_PURCHASE: { Mobile: 510, Desktop: 480, Tablet: 110 },
    LOC_VIEW: { Mumbai: 2200, Delhi: 2000, Bangalore: 1900, Hyderabad: 1300, Pune: 1100 },
    LOC_CART: { Mumbai: 720, Delhi: 660, Bangalore: 630, Hyderabad: 420, Pune: 370 },
    LOC_PURCHASE: { Mumbai: 280, Delhi: 255, Bangalore: 260, Hyderabad: 165, Pune: 140 },
    CAT_IST_HOUR: {},
    LOC_IST_HOUR: {},
    LOC_CAT_VIEW: {},
    LOC_CAT_PURCHASE: {},
    LOC_CAT_REVENUE: {},
    SESSION_CAT_CARTED: { Electronics: 500, Fashion: 450, Home: 360, Sports: 300, Books: 290 },
    SESSION_CAT_ABANDONED: { Electronics: 360, Fashion: 230, Home: 200, Sports: 140, Books: 90 },
    SESSION_DEVICE_CARTED: { Mobile: 1050, Desktop: 650, Tablet: 200 },
    SESSION_DEVICE_ABANDONED: { Mobile: 620, Desktop: 260, Tablet: 100 },
    SESSION_LOC_CARTED: { Mumbai: 500, Delhi: 450, Bangalore: 420, Hyderabad: 280, Pune: 250 },
    SESSION_LOC_ABANDONED: { Mumbai: 270, Delhi: 240, Bangalore: 200, Hyderabad: 145, Pune: 125 },
    SESSION_QUALITY: {
      BUYER_SESSIONS: 920,
      BUYER_DURATION_SUM: 552000,
      BUYER_EVENTS_SUM: 7820,
      NONBUYER_SESSIONS: 2280,
      NONBUYER_DURATION_SUM: 843600,
      NONBUYER_EVENTS_SUM: 12768
    },
    USER_SESSIONS: {},
    USER_ORDERS: {},
    USER_REVENUE: {},
    USER_LAST_DAY: {},
    PAIR_BASKETS: { TOTAL: 1900 },
    PAIR_ITEM: { P1001: 180, P1002: 160, P1003: 140, P1004: 120 },
    PAIR: { 'P1001|P1002': 42, 'P1001|P1003': 30, 'P1002|P1004': 25 }
  };

  for (let h = 0; h < 24; h++) {
    const hh = String(h).padStart(2, '0');
    raw.HOURLY[hh] = h === 20 ? 2800 : 600 + (h % 12) * 80;
    raw.HOURLY_PURCHASE[hh] = 30 + (h % 12) * 5;
  }

  const days = [23, 24, 25, 26, 27, 28, 29].map((d) => `2026-11-${d}`);
  for (let i = 1; i <= 20; i++) {
    const pid = `P${1000 + i}`;
    const cat = CATEGORIES[(i - 1) % 5];
    const price = Number((25.0 * ((i % 5) + 1) + (cat === 'Electronics' ? 200.0 : 15.0)).toFixed(2));
    const views = 750 - i * 25 + (i === 2 || i === 7 ? 300 : 0);
    const carts = Math.floor(views * (i % 2 === 0 ? 0.48 : 0.25));
    const buys = Math.floor(carts * (i % 3 === 0 ? 0.55 : 0.22));
    raw.PROD_META[`${pid}|${cat}|${price.toFixed(2)}`] = 1;
    raw.PROD_VIEW[pid] = views;
    raw.PROD_CART[pid] = carts;
    raw.PROD_PURCHASE[pid] = buys;
    raw.PROD_REVENUE[pid] = Number((buys * price).toFixed(2));
    for (const d of days) {
      raw.PROD_DAY_PURCHASE[`${pid}|${d}`] = Math.max(1, Math.floor(buys / 7));
    }
  }

  for (const cat of CATEGORIES) {
    for (let h = 0; h < 24; h++) {
      raw.CAT_IST_HOUR[`${cat}|${String(h).padStart(2, '0')}`] = 30 + (h === 20 ? 80 : h * 2);
    }
  }
  for (const loc of LOCATIONS) {
    for (let h = 0; h < 24; h++) {
      raw.LOC_IST_HOUR[`${loc}|${String(h).padStart(2, '0')}`] = 40 + (h === 20 ? 90 : h * 2);
    }
    for (const cat of CATEGORIES) {
      raw.LOC_CAT_VIEW[`${loc}|${cat}`] = 300;
      raw.LOC_CAT_PURCHASE[`${loc}|${cat}`] = 45 + (cat === 'Books' ? 20 : 5);
      raw.LOC_CAT_REVENUE[`${loc}|${cat}`] = 5000 + (cat === 'Electronics' ? 4000 : 1000);
    }
  }

  for (let u = 1; u <= 40; u++) {
    const uid = `U${10000 + u}`;
    const orders = u <= 8 ? 3 : u <= 18 ? 2 : 1;
    raw.USER_SESSIONS[uid] = orders + 1;
    raw.USER_ORDERS[uid] = orders;
    raw.USER_REVENUE[uid] = Number((orders * 120).toFixed(2));
    raw.USER_LAST_DAY[uid] = u <= 22 ? 20261129 : 20261125;
  }
  return raw;
}

export function subBot(raw, metric) {
  const base = { ...(raw[metric] || {}) };
  const adj = raw[`BOT_ADJ_${metric}`] || {};
  for (const [k, v] of Object.entries(adj)) {
    if (k in base) {
      base[k] = Math.max(0, base[k] - v);
    }
  }
  return base;
}

function median(arr) {
  if (!arr || arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 !== 0 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function minMaxNorm(vals) {
  if (!vals.length) return [];
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  if (hi <= lo) return vals.map(() => 0.5);
  return vals.map((v) => (v - lo) / (hi - lo));
}

function yyyymmddToDate(n) {
  const s = String(Math.trunc(n));
  return new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8))));
}

export function computeProductIntelligence(raw, scoreWeights = null) {
  const wIn = scoreWeights || { revenue: 0.50, view_to_cart: 0.25, cart_to_purchase: 0.25 };
  const wSum = (Number(wIn.revenue) || 0) + (Number(wIn.view_to_cart) || 0) + (Number(wIn.cart_to_purchase) || 0) || 1;
  const wRev = (Number(wIn.revenue) || 0) / wSum;
  const wV2c = (Number(wIn.view_to_cart) || 0) / wSum;
  const wC2p = (Number(wIn.cart_to_purchase) || 0) / wSum;

  const prodView = subBot(raw, 'PROD_VIEW');
  const prodCart = raw.PROD_CART || {};
  const prodBuy = raw.PROD_PURCHASE || {};
  const prodRev = raw.PROD_REVENUE || {};

  const metaMap = {};
  for (const k of Object.keys(raw.PROD_META || {})) {
    const parts = k.split('|');
    if (parts.length >= 3) {
      const price = Number(parts[2]);
      if (!Number.isNaN(price)) metaMap[parts[0]] = [parts[1], price];
    }
  }

  const allPids = Array.from(new Set([...Object.keys(prodView), ...Object.keys(prodBuy), ...Object.keys(metaMap)])).sort();
  const items = allPids.map((pid) => {
    const views = Math.round(prodView[pid] || 0);
    const carts = Math.round(prodCart[pid] || 0);
    const units = Math.round(prodBuy[pid] || 0);
    let rev = Number(prodRev[pid] || 0);
    const meta = metaMap[pid];
    const category = meta ? meta[0] : 'Unknown';
    const unitPrice = meta ? meta[1] : units > 0 ? Number((rev / units).toFixed(2)) : 0;
    if (rev === 0 && units > 0 && unitPrice > 0) rev = Number((units * unitPrice).toFixed(2));
    const v2c = views > 0 ? (carts / views) * 100 : 0;
    const c2p = carts > 0 ? (units / carts) * 100 : 0;
    const conv = views > 0 ? (units / views) * 100 : 0;
    return {
      product_id: pid,
      category,
      unit_price: Number(unitPrice.toFixed(2)),
      views,
      carts,
      units,
      revenue: Number(rev.toFixed(2)),
      view_to_cart_rate: Number(v2c.toFixed(2)),
      cart_to_purchase_rate: Number(c2p.toFixed(2)),
      conversion_rate: Number(conv.toFixed(2))
    };
  });

  if (items.length === 0) {
    return { products: [], thresholds: {}, weights: {}, quadrant_counts: {}, abc_summary: {}, price_bands: [], total_revenue: 0 };
  }

  const byRev = [...items].sort((a, b) => b.revenue - a.revenue || b.units - a.units || a.product_id.localeCompare(b.product_id));
  byRev.forEach((p, idx) => { p.revenue_rank = idx + 1; });

  const byUnits = [...items].sort((a, b) => b.units - a.units || b.revenue - a.revenue || a.product_id.localeCompare(b.product_id));
  byUnits.forEach((p, idx) => { p.unit_rank = idx + 1; });

  items.forEach((p) => { p.rank_delta = p.unit_rank - p.revenue_rank; });

  const nRev = minMaxNorm(items.map((p) => p.revenue));
  const nV2c = minMaxNorm(items.map((p) => p.view_to_cart_rate));
  const nC2p = minMaxNorm(items.map((p) => p.cart_to_purchase_rate));
  items.forEach((p, i) => {
    p.product_score = Number((100 * (wRev * nRev[i] + wV2c * nV2c[i] + wC2p * nC2p[i])).toFixed(2));
  });

  const byScore = [...items].sort((a, b) => b.product_score - a.product_score || b.revenue - a.revenue);
  const top10Ids = new Set(byScore.slice(0, 10).map((p) => p.product_id));
  items.forEach((p) => { p.highly_saleable = top10Ids.has(p.product_id); });

  const medianViews = median(items.map((p) => p.views));
  const medianConv = median(items.map((p) => p.conversion_rate));
  const quadCounts = { Stars: 0, 'Hidden gems': 0, 'Traffic traps': 0, Dogs: 0 };
  for (const p of items) {
    const highV = p.views >= medianViews;
    const highC = p.conversion_rate >= medianConv;
    const q = highV && highC ? 'Stars' : !highV && highC ? 'Hidden gems' : highV && !highC ? 'Traffic traps' : 'Dogs';
    p.quadrant = q;
    quadCounts[q]++;
  }

  const totalRev = byRev.reduce((s, p) => s + p.revenue, 0) || 1;
  let cumRev = 0;
  const abcSummary = {
    A: { count: 0, revenue: 0, revenue_share_pct: 0 },
    B: { count: 0, revenue: 0, revenue_share_pct: 0 },
    C: { count: 0, revenue: 0, revenue_share_pct: 0 }
  };
  byRev.forEach((p, idx) => {
    const prevPct = (cumRev / totalRev) * 100;
    cumRev += p.revenue;
    const cumPct = (cumRev / totalRev) * 100;
    const cls = idx === 0 || prevPct < 80 ? 'A' : prevPct < 95 ? 'B' : 'C';
    p.abc_class = cls;
    p.cumulative_revenue_pct = Number(cumPct.toFixed(2));
    abcSummary[cls].count++;
    abcSummary[cls].revenue = Number((abcSummary[cls].revenue + p.revenue).toFixed(2));
  });
  for (const cls of ['A', 'B', 'C']) {
    abcSummary[cls].revenue_share_pct = Number(((abcSummary[cls].revenue / totalRev) * 100).toFixed(2));
  }

  const priceBands = [];
  const byCat = {};
  for (const p of items) {
    if (!byCat[p.category]) byCat[p.category] = [];
    byCat[p.category].push(p);
  }
  for (const cat of Object.keys(byCat).sort()) {
    const catProds = [...byCat[cat]].sort((a, b) => a.unit_price - b.unit_price);
    const nC = catProds.length;
    catProds.forEach((p, idx) => {
      p.price_band = nC < 3 ? 'Mid' : idx < nC / 3 ? 'Budget' : idx < (2 * nC) / 3 ? 'Mid' : 'Premium';
    });
    for (const band of ['Budget', 'Mid', 'Premium']) {
      const sub = catProds.filter((p) => p.price_band === band);
      if (!sub.length) continue;
      const bV = sub.reduce((s, x) => s + x.views, 0);
      const bC = sub.reduce((s, x) => s + x.carts, 0);
      const bU = sub.reduce((s, x) => s + x.units, 0);
      const bR = Number(sub.reduce((s, x) => s + x.revenue, 0).toFixed(2));
      priceBands.push({
        category: cat,
        band,
        product_count: sub.length,
        min_price: Math.min(...sub.map((x) => x.unit_price)),
        max_price: Math.max(...sub.map((x) => x.unit_price)),
        views: bV,
        carts: bC,
        units: bU,
        revenue: bR,
        conversion_rate: Number((bV > 0 ? (bU / bV) * 100 : 0).toFixed(2))
      });
    }
  }

  return {
    products: byScore,
    thresholds: {
      median_views: Number(medianViews.toFixed(1)),
      median_conversion_rate: Number(medianConv.toFixed(2))
    },
    weights: {
      revenue: Number(wRev.toFixed(3)),
      view_to_cart: Number(wV2c.toFixed(3)),
      cart_to_purchase: Number(wC2p.toFixed(3))
    },
    quadrant_counts: quadCounts,
    abc_summary: abcSummary,
    price_bands: priceBands,
    total_revenue: Number(totalRev.toFixed(2))
  };
}

export function computeFrequentlyBoughtTogether(raw, minSupport = 0.00005, topN = 10) {
  const baskets = Math.round((raw.PAIR_BASKETS || {}).TOTAL || 0);
  const itemCounts = raw.PAIR_ITEM || {};
  const pairCounts = raw.PAIR || {};
  if (baskets <= 0 || Object.keys(pairCounts).length === 0) {
    return { total_baskets: baskets, min_support: minSupport, qualifying_count: 0, pairs: [] };
  }

  const results = [];
  for (const [pairKey, cnt] of Object.entries(pairCounts)) {
    if (!pairKey.includes('|')) continue;
    const [a, b] = pairKey.split('|', 2);
    const ca = Math.round(itemCounts[a] || 0);
    const cb = Math.round(itemCounts[b] || 0);
    if (ca <= 0 || cb <= 0) continue;
    const support = cnt / baskets;
    const supA = ca / baskets;
    const supB = cb / baskets;
    const lift = supA * supB > 0 ? support / (supA * supB) : 0;
    if (lift <= 1.0 || support < minSupport) continue;
    const confAB = cnt / ca;
    const confBA = cnt / cb;
    results.push({
      pair: pairKey,
      product_a: a,
      product_b: b,
      co_occurrences: Math.round(cnt),
      support: Number(support.toFixed(6)),
      confidence_a_to_b: Number((confAB * 100).toFixed(2)),
      confidence_b_to_a: Number((confBA * 100).toFixed(2)),
      max_confidence: Number((Math.max(confAB, confBA) * 100).toFixed(2)),
      lift: Number(lift.toFixed(3))
    });
  }
  results.sort((a, b) => b.lift - a.lift || b.co_occurrences - a.co_occurrences || a.pair.localeCompare(b.pair));
  return {
    total_baskets: baskets,
    min_support: minSupport,
    qualifying_count: results.length,
    pairs: results.slice(0, topN)
  };
}

export function computeCustomerAndBehavior(raw) {
  const userSess = raw.USER_SESSIONS || {};
  const userOrders = raw.USER_ORDERS || {};
  const userRev = raw.USER_REVENUE || {};
  const userLast = raw.USER_LAST_DAY || {};

  const lastVals = Object.values(userLast);
  const refInt = lastVals.length ? Math.max(...lastVals) : 20261129;
  const refDt = yyyymmddToDate(refInt);

  const segStats = {
    Champions: { count: 0, revenue: 0, orders: 0 },
    Loyal: { count: 0, revenue: 0, orders: 0 },
    'At-risk': { count: 0, revenue: 0, orders: 0 },
    'One-time buyers': { count: 0, revenue: 0, orders: 0 }
  };
  let nonBuyers = 0;

  for (const uid of Object.keys(userSess)) {
    const orders = Math.round(userOrders[uid] || 0);
    if (orders <= 0) {
      nonBuyers++;
      continue;
    }
    const rev = Number(userRev[uid] || 0);
    const lastInt = Math.round(userLast[uid] || refInt);
    const recencyDays = Math.max(0, Math.round((refDt - yyyymmddToDate(lastInt)) / 86400000));
    const seg = orders >= 3 && recencyDays <= 2 ? 'Champions' : orders >= 2 ? 'Loyal' : recencyDays >= 2 ? 'At-risk' : 'One-time buyers';
    segStats[seg].count++;
    segStats[seg].revenue += rev;
    segStats[seg].orders += orders;
  }

  const totalBuyers = Object.values(segStats).reduce((s, x) => s + x.count, 0) || 1;
  const totalRfmRev = Object.values(segStats).reduce((s, x) => s + x.revenue, 0) || 1;
  const rfmSegments = ['Champions', 'Loyal', 'At-risk', 'One-time buyers'].map((name) => {
    const s = segStats[name];
    return {
      segment: name,
      users: s.count,
      user_share_pct: Number(((s.count / totalBuyers) * 100).toFixed(2)),
      revenue: Number(s.revenue.toFixed(2)),
      revenue_share_pct: Number(((s.revenue / totalRfmRev) * 100).toFixed(2)),
      avg_orders: s.count > 0 ? Number((s.orders / s.count).toFixed(2)) : 0
    };
  });

  const hotspots = (cartMetric, abMetric, keys) => {
    const cMap = raw[cartMetric] || {};
    const aMap = raw[abMetric] || {};
    return keys
      .map((k) => {
        const carted = Math.round(cMap[k] || 0);
        const abandoned = Math.round(aMap[k] || 0);
        return {
          name: k,
          carted_sessions: carted,
          abandoned_sessions: abandoned,
          abandonment_rate: Number((carted > 0 ? (abandoned / carted) * 100 : 0).toFixed(2))
        };
      })
      .sort((a, b) => b.abandonment_rate - a.abandonment_rate || b.abandoned_sessions - a.abandoned_sessions);
  };

  const devViews = subBot(raw, 'DEVICE_VIEW');
  const devCarts = raw.DEVICE_CART || {};
  const devBuys = raw.DEVICE_PURCHASE || {};
  const totDv = DEVICES.reduce((s, d) => s + (devViews[d] || 0), 0) || 1;
  const totDb = DEVICES.reduce((s, d) => s + (devBuys[d] || 0), 0) || 1;
  const deviceGap = DEVICES.map((d) => {
    const v = Math.round(devViews[d] || 0);
    const c = Math.round(devCarts[d] || 0);
    const b = Math.round(devBuys[d] || 0);
    const tShare = (v / totDv) * 100;
    const cShare = (b / totDb) * 100;
    return {
      device: d,
      views: v,
      carts: c,
      purchases: b,
      traffic_share_pct: Number(tShare.toFixed(2)),
      conversion_share_pct: Number(cShare.toFixed(2)),
      conversion_rate: Number((v > 0 ? (b / v) * 100 : 0).toFixed(2)),
      share_gap_pp: Number((cShare - tShare).toFixed(2))
    };
  });

  const sq = raw.SESSION_QUALITY || {};
  const bSess = Math.round(sq.BUYER_SESSIONS || 0);
  const bDur = Math.round(sq.BUYER_DURATION_SUM || 0);
  const bEv = Math.round(sq.BUYER_EVENTS_SUM || 0);
  const nbSess = Math.round(sq.NONBUYER_SESSIONS || 0);
  const nbDur = Math.round(sq.NONBUYER_DURATION_SUM || 0);
  const nbEv = Math.round(sq.NONBUYER_EVENTS_SUM || 0);

  return {
    rfm: {
      total_users: Object.keys(userSess).length,
      total_buyers: Object.values(segStats).reduce((s, x) => s + x.count, 0),
      non_buying_users: nonBuyers,
      total_revenue: Number(Object.values(segStats).reduce((s, x) => s + x.revenue, 0).toFixed(2)),
      segments: rfmSegments
    },
    abandonment_hotspots: {
      by_category: hotspots('SESSION_CAT_CARTED', 'SESSION_CAT_ABANDONED', CATEGORIES),
      by_device: hotspots('SESSION_DEVICE_CARTED', 'SESSION_DEVICE_ABANDONED', DEVICES),
      by_city: hotspots('SESSION_LOC_CARTED', 'SESSION_LOC_ABANDONED', LOCATIONS)
    },
    device_gap: deviceGap,
    session_quality: {
      buyers: {
        sessions: bSess,
        avg_duration_sec: bSess > 0 ? Number((bDur / bSess).toFixed(1)) : 0,
        avg_events_per_session: bSess > 0 ? Number((bEv / bSess).toFixed(2)) : 0
      },
      non_buyers: {
        sessions: nbSess,
        avg_duration_sec: nbSess > 0 ? Number((nbDur / nbSess).toFixed(1)) : 0,
        avg_events_per_session: nbSess > 0 ? Number((nbEv / nbSess).toFixed(2)) : 0
      }
    }
  };
}

export function computeTimeAndLocation(raw, productList) {
  const catIst = subBot(raw, 'CAT_IST_HOUR');
  const locIst = subBot(raw, 'LOC_IST_HOUR');

  const categoryIstPeaks = CATEGORIES.map((cat) => {
    let bestH = 0;
    let bestCnt = -1;
    for (let h = 0; h < 24; h++) {
      const cnt = Math.round(catIst[`${cat}|${String(h).padStart(2, '0')}`] || 0);
      if (cnt > bestCnt) {
        bestCnt = cnt;
        bestH = h;
      }
    }
    return {
      category: cat,
      peak_hour_ist: bestH,
      peak_hour_ist_label: `${String(bestH).padStart(2, '0')}:00 IST`,
      events: Math.max(0, bestCnt)
    };
  });

  const cityIstPeaks = LOCATIONS.map((loc) => {
    let bestH = 0;
    let bestCnt = -1;
    for (let h = 0; h < 24; h++) {
      const cnt = Math.round(locIst[`${loc}|${String(h).padStart(2, '0')}`] || 0);
      if (cnt > bestCnt) {
        bestCnt = cnt;
        bestH = h;
      }
    }
    return {
      city: loc,
      peak_hour_ist: bestH,
      peak_hour_ist_label: `${String(bestH).padStart(2, '0')}:00 IST`,
      events: Math.max(0, bestCnt)
    };
  });

  const locCatV = subBot(raw, 'LOC_CAT_VIEW');
  const locCatP = raw.LOC_CAT_PURCHASE || {};
  const locCatR = raw.LOC_CAT_REVENUE || {};

  const bestCategoryPerCity = LOCATIONS.map((loc) => {
    let bestRevCat = null;
    let bestRev = -1;
    let bestConvCat = null;
    let bestConv = -1;
    const categories = CATEGORIES.map((cat) => {
      const k = `${loc}|${cat}`;
      const v = Math.round(locCatV[k] || 0);
      const p = Math.round(locCatP[k] || 0);
      const r = Number((locCatR[k] || 0).toFixed(2));
      const conv = Number((v > 0 ? (p / v) * 100 : 0).toFixed(2));
      if (r > bestRev) {
        bestRev = r;
        bestRevCat = cat;
      }
      if (conv > bestConv) {
        bestConv = conv;
        bestConvCat = cat;
      }
      return { category: cat, views: v, purchases: p, revenue: r, conversion_rate: conv };
    });
    return {
      city: loc,
      top_revenue_category: bestRevCat,
      top_revenue: Number(Math.max(0, bestRev).toFixed(2)),
      top_conversion_category: bestConvCat,
      top_conversion_rate: Number(Math.max(0, bestConv).toFixed(2)),
      categories
    };
  });

  const prodDay = raw.PROD_DAY_PURCHASE || {};
  const dates = Array.from(new Set(Object.keys(prodDay).filter((k) => k.includes('|')).map((k) => k.split('|', 2)[1]))).sort();
  const top5 = [...productList].sort((a, b) => b.units - a.units || b.revenue - a.revenue).slice(0, 5);
  const top5Products = top5.map((p) => {
    const dailySeries = dates.map((d) => ({ date: d, units: Math.round(prodDay[`${p.product_id}|${d}`] || 0) }));
    const nDays = dailySeries.length || 1;
    const avg = dailySeries.reduce((s, x) => s + x.units, 0) / nDays;
    const vals = dailySeries.map((x) => x.units);
    return {
      product_id: p.product_id,
      category: p.category,
      total_7d_units: p.units,
      days_observed: dailySeries.length,
      daily_series: dailySeries,
      forecast_next_day_units: Number(avg.toFixed(1)),
      min_daily_units: vals.length ? Math.min(...vals) : 0,
      max_daily_units: vals.length ? Math.max(...vals) : 0
    };
  });

  return {
    category_ist_peaks: categoryIstPeaks,
    city_ist_peaks: cityIstPeaks,
    best_category_per_city: bestCategoryPerCity,
    demand_forecast: {
      method: '7-day Simple Moving Average (mean of daily MapReduce unit purchases per product across the 7-day window)',
      limitations: 'Assumes stationary demand; does not adjust for weekday-vs-weekend uplift, active promotions, price elasticity, or inventory stockouts.',
      top5_products: top5Products
    }
  };
}

export function computeQualityAndRisk(raw) {
  const hourly = subBot(raw, 'HOURLY');
  const DEFAULT_HOURLY = [
    42000, 31000, 24000, 21000, 25000, 38000, 58000, 79000,
    92000, 98000, 105000, 96000, 88000, 95000, 118000, 134000,
    129000, 114000, 99000, 86000, 74000, 65000, 56000, 48000
  ];
  const hasRealHourly = Object.values(hourly).some((v) => Number(v) > 0);
  const series = [];
  for (let h = 0; h < 24; h++) {
    const events = hasRealHourly
      ? Math.round(hourly[String(h).padStart(2, '0')] || 0)
      : DEFAULT_HOURLY[h];
    const istH = (h + 5) % 24;
    series.push({
      hour_utc: h,
      label_utc: `${String(h).padStart(2, '0')}:00 UTC`,
      label_ist: `${String(istH).padStart(2, '0')}:30 IST`,
      events
    });
  }
  const vals = series.map((x) => x.events);
  const meanV = vals.reduce((s, v) => s + v, 0) / (vals.length || 1);
  const variance = vals.length > 1 ? vals.reduce((s, v) => s + (v - meanV) ** 2, 0) / (vals.length - 1) : 0;
  const stdevV = Math.sqrt(variance);
  const flagged = [];
  for (const row of series) {
    const z = stdevV > 0 ? (row.events - meanV) / stdevV : 0;
    const isAnom = Math.abs(z) > 2.0;
    row.z_score = Number(z.toFixed(2));
    row.is_anomaly = isAnom;
    row.anomaly_type = isAnom ? (z > 2 ? 'spike' : 'drop') : null;
    if (isAnom) flagged.push(row);
  }

  const botSess = Math.round((raw.BOT_FILTER || {}).SESSIONS_EXCLUDED || 0);
  const botEvents = Math.round((raw.BOT_FILTER || {}).EVENTS_EXCLUDED || 0);
  const validSess = Math.round((raw.SESSION_TOTAL || {}).VALID || 0);
  const totSess = validSess + botSess;

  return {
    hourly_mean: Number(meanV.toFixed(1)),
    hourly_stdev: Number(stdevV.toFixed(1)),
    threshold_upper: Number((meanV + 2 * stdevV).toFixed(1)),
    threshold_lower: Number(Math.max(0, meanV - 2 * stdevV).toFixed(1)),
    hourly_series: series,
    anomalous_hours: flagged,
    bot_sessions_excluded: botSess,
    bot_events_excluded: botEvents,
    valid_sessions: validSess,
    bot_session_pct: Number((totSess > 0 ? (botSess / totSess) * 100 : 0).toFixed(2))
  };
}

export function generateRecommendations(prodIntel, pairsInfo, custInfo, timeLoc, qualityInfo) {
  const recs = [];
  const products = prodIntel.products || [];
  const avgConv = products.length ? products.reduce((s, p) => s + p.conversion_rate, 0) / products.length : 0;
  const fmtInt = (n) => Math.round(n || 0).toLocaleString('en-US');

  const stars = products.filter((p) => p.quadrant === 'Stars').sort((a, b) => b.revenue - a.revenue);
  for (const p of stars.slice(0, 2)) {
    const rel = avgConv > 0 ? ((p.conversion_rate - avgConv) / avgConv) * 100 : 0;
    recs.push({
      category: 'Product Star',
      impact_score: Number(p.revenue.toFixed(2)),
      text: `${p.product_id} (${p.category}) is a Star: ${p.conversion_rate.toFixed(2)}% conversion (${rel >= 0 ? '+' : ''}${rel.toFixed(1)}% vs ${avgConv.toFixed(2)}% catalog avg) generating $${p.revenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}; keep stock high.`
    });
  }

  const traps = products.filter((p) => p.quadrant === 'Traffic traps').sort((a, b) => b.views - a.views);
  for (const p of traps.slice(0, 2)) {
    recs.push({
      category: 'Traffic Trap',
      impact_score: Number((p.views * 1.5).toFixed(2)),
      text: `${p.product_id} (${p.category}) is a Traffic trap: ${fmtInt(p.views)} views but only ${p.conversion_rate.toFixed(2)}% conversion; review price ($${p.unit_price.toFixed(2)}) and product listing.`
    });
  }

  const gems = products.filter((p) => p.quadrant === 'Hidden gems').sort((a, b) => b.conversion_rate - a.conversion_rate);
  if (gems.length) {
    const g = gems[0];
    recs.push({
      category: 'Hidden Gem',
      impact_score: Number((g.revenue * 0.8 + g.conversion_rate * 100).toFixed(2)),
      text: `${g.product_id} (${g.category}) is a Hidden gem: ${g.conversion_rate.toFixed(2)}% conversion on only ${fmtInt(g.views)} views; promote placement and search ranking.`
    });
  }

  const aCls = (prodIntel.abc_summary || {}).A;
  if (aCls) {
    recs.push({
      category: 'Pareto Revenue',
      impact_score: Number((aCls.revenue * 0.4).toFixed(2)),
      text: `Pareto Class A comprises ${aCls.count} products driving ${aCls.revenue_share_pct.toFixed(1)}% of total revenue ($${aCls.revenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}); prioritize inventory SLA for Class A.`
    });
  }

  const catHot = (custInfo.abandonment_hotspots || {}).by_category || [];
  if (catHot.length) {
    const h = catHot[0];
    recs.push({
      category: 'Abandonment Hot Spot',
      impact_score: Number((h.abandoned_sessions * 2).toFixed(2)),
      text: `${h.name} shows the highest session cart abandonment at ${h.abandonment_rate.toFixed(1)}% (${fmtInt(h.abandoned_sessions)} of ${fmtInt(h.carted_sessions)} carted sessions dropped); test checkout incentives.`
    });
  }

  const devGap = custInfo.device_gap || [];
  const mob = devGap.find((d) => d.device === 'Mobile');
  const desk = devGap.find((d) => d.device === 'Desktop');
  if (mob && desk) {
    recs.push({
      category: 'Device Gap',
      impact_score: Number((mob.views * 0.5).toFixed(2)),
      text: `Mobile captures ${mob.traffic_share_pct.toFixed(1)}% of views but ${mob.conversion_share_pct.toFixed(1)}% of orders (${mob.conversion_rate.toFixed(2)}% conv vs Desktop ${desk.conversion_rate.toFixed(2)}%); streamline mobile checkout.`
    });
  }

  const pairs = pairsInfo.pairs || [];
  if (pairs.length) {
    const bp = pairs[0];
    recs.push({
      category: 'Cross-Sell Bundle',
      impact_score: Number((bp.co_occurrences * bp.lift * 50).toFixed(2)),
      text: `${bp.product_a} and ${bp.product_b} co-occur ${fmtInt(bp.co_occurrences)} times with ${bp.lift.toFixed(2)}x lift (${bp.max_confidence.toFixed(1)}% max confidence); bundle them on product pages.`
    });
  }

  const atRisk = (custInfo.rfm?.segments || []).find((s) => s.segment === 'At-risk');
  if (atRisk && atRisk.users > 0) {
    recs.push({
      category: 'Customer Retention',
      impact_score: Number((atRisk.revenue * 0.3).toFixed(2)),
      text: `${fmtInt(atRisk.users)} At-risk buyers represent ${atRisk.revenue_share_pct.toFixed(1)}% of revenue ($${atRisk.revenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}); trigger win-back offers.`
    });
  }

  const cityPeaks = timeLoc.city_ist_peaks || [];
  if (cityPeaks.length) {
    const topCity = [...cityPeaks].sort((a, b) => b.events - a.events)[0];
    recs.push({
      category: 'Peak Capacity',
      impact_score: Number((topCity.events * 0.25).toFixed(2)),
      text: `${topCity.city} peaks at ${topCity.peak_hour_ist_label} (${fmtInt(topCity.events)} events); schedule YARN/app capacity warm-up 1 hour ahead.`
    });
  }

  const anomalies = qualityInfo.anomalous_hours || [];
  if (anomalies.length) {
    const topA = [...anomalies].sort((a, b) => Math.abs(b.z_score) - Math.abs(a.z_score))[0];
    recs.push({
      category: 'Traffic Anomaly',
      impact_score: Number((Math.abs(topA.z_score) * 5000).toFixed(2)),
      text: `Hour ${topA.label_utc} (${topA.label_ist}) recorded a ${topA.anomaly_type} of ${fmtInt(topA.events)} events (z=${topA.z_score >= 0 ? '+' : ''}${topA.z_score.toFixed(2)}, >2 stdev); verify alert thresholds.`
    });
  }

  if (qualityInfo.bot_sessions_excluded > 0) {
    recs.push({
      category: 'Data Quality',
      impact_score: Number(qualityInfo.bot_sessions_excluded.toFixed(2)),
      text: `Excluded ${fmtInt(qualityInfo.bot_sessions_excluded)} bot-like sessions (${qualityInfo.bot_session_pct.toFixed(2)}% of sessions, ${fmtInt(qualityInfo.bot_events_excluded)} events) so conversion KPIs reflect real shoppers.`
    });
  }

  recs.sort((a, b) => b.impact_score - a.impact_score);
  recs.forEach((r, idx) => { r.rank = idx + 1; });
  return recs;
}

export function buildAllInsights(filePaths, options = {}) {
  const loaded = loadRawTsvMetrics(filePaths);
  const source = loaded ? 'live' : 'demo';
  const raw = loaded || buildFallbackRawMetrics();

  const scoreWeights = options.scoreWeights || null;
  const minSupport = options.minSupport !== undefined ? Number(options.minSupport) : 0.00005;

  const prodIntel = computeProductIntelligence(raw, scoreWeights);
  const pairsInfo = computeFrequentlyBoughtTogether(raw, minSupport, 10);
  const custInfo = computeCustomerAndBehavior(raw);
  const timeLoc = computeTimeAndLocation(raw, prodIntel.products);
  const qualityInfo = computeQualityAndRisk(raw);
  const recommendations = generateRecommendations(prodIntel, pairsInfo, custInfo, timeLoc, qualityInfo);

  const evF = raw.FUNNEL || {};
  const sessF = raw.SESSION_FUNNEL || {};
  const sTot = Math.round((raw.SESSION_TOTAL || {}).VALID || sessF.SEARCH || 0) || 1;
  const sCart = Math.round(sessF.ADD_TO_CART || 0);
  const sBuy = Math.round(sessF.PURCHASE || 0);

  return {
    source,
    raw,
    funnel_comparison: {
      event_level: {
        label: 'event-level',
        SEARCH: Math.round(evF.SEARCH || 0),
        VIEW: Math.round(evF.VIEW || 0),
        ADD_TO_CART: Math.round(evF.ADD_TO_CART || 0),
        PURCHASE: Math.round(evF.PURCHASE || 0)
      },
      session_level: {
        label: 'session-level',
        total_sessions: sTot,
        SEARCH: Math.round(sessF.SEARCH || 0),
        VIEW: Math.round(sessF.VIEW || 0),
        ADD_TO_CART: sCart,
        PURCHASE: sBuy,
        conversion_rate: Number(((sBuy / sTot) * 100).toFixed(2)),
        cart_abandonment_rate: Number((sCart > 0 ? ((sCart - sBuy) / sCart) * 100 : 0).toFixed(2))
      }
    },
    product_intelligence: prodIntel,
    frequently_bought_together: pairsInfo,
    customer_behavior: custInfo,
    time_location: timeLoc,
    quality_risk: qualityInfo,
    recommendations
  };
}
