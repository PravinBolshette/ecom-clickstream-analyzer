"""
analytics/insights.py
─────────────────────
Business Analyzer built strictly on top of Hadoop MapReduce TSV outputs
(part-00000, part-sessions, part-copurchase) — never reads raw clickstream.csv.
"""

import json
import math
import os
import statistics
from datetime import datetime


CATEGORIES = ["Electronics", "Fashion", "Home", "Sports", "Books"]
DEVICES = ["Mobile", "Desktop", "Tablet"]
LOCATIONS = ["Mumbai", "Delhi", "Bangalore", "Hyderabad", "Pune"]


def discover_part_files(data_dir="."):
    """Locate all non-backup part-* MapReduce output files in data_dir (or data/output)."""
    search_dirs = [data_dir, os.path.join(data_dir, "data", "output")]
    found = []
    seen = set()
    for d in search_dirs:
        if not d or not os.path.isdir(d):
            continue
        for name in sorted(os.listdir(d)):
            if name.startswith("part-") and not name.endswith(".bak"):
                full = os.path.abspath(os.path.join(d, name))
                if os.path.isfile(full) and full not in seen:
                    seen.add(full)
                    found.append(full)
        if found:
            break
    return found


def load_tsv_metrics(data_dir="."):
    """Parse all part-* TSV files into nested dict[metric][key] -> int/float."""
    files = discover_part_files(data_dir)
    if not files:
        return None, []

    raw = {}
    parsed_lines = 0
    for fp in files:
        with open(fp, "r", encoding="utf-8") as f:
            for line in f:
                s = line.strip()
                if not s:
                    continue
                parts = s.split("\t")
                if len(parts) != 3:
                    continue
                metric, key, val_s = parts
                try:
                    val = float(val_s) if ("." in val_s or metric.endswith("REVENUE")) else int(val_s)
                except ValueError:
                    continue
                bucket = raw.setdefault(metric, {})
                if metric == "USER_LAST_DAY":
                    bucket[key] = max(bucket.get(key, 0), val)
                else:
                    bucket[key] = bucket.get(key, 0) + val
                parsed_lines += 1

    if parsed_lines == 0:
        return None, files
    return raw, files


def _fallback_raw_metrics():
    """Deterministic fallback TSV dictionary when cluster part-* outputs are unavailable."""
    raw = {
        "FUNNEL": {"SEARCH": 12000, "VIEW": 8500, "ADD_TO_CART": 2800, "PURCHASE": 1100},
        "SESSION_FUNNEL": {"SEARCH": 3200, "VIEW": 3200, "ADD_TO_CART": 1900, "PURCHASE": 920},
        "SESSION_TOTAL": {"VALID": 3200},
        "BOT_FILTER": {"SESSIONS_EXCLUDED": 96, "EVENTS_EXCLUDED": 2880},
        "HOURLY": {f"{h:02d}": 600 + (h % 12) * 80 for h in range(24)},
        "HOURLY_PURCHASE": {f"{h:02d}": 30 + (h % 12) * 5 for h in range(24)},
        "PROD_META": {},
        "PROD_VIEW": {},
        "PROD_CART": {},
        "PROD_PURCHASE": {},
        "PROD_REVENUE": {},
        "PROD_DAY_PURCHASE": {},
        "CAT_VIEW": {"Electronics": 2500, "Fashion": 2000, "Home": 1600, "Sports": 1300, "Books": 1100},
        "CAT_CART": {"Electronics": 650, "Fashion": 720, "Home": 520, "Sports": 460, "Books": 450},
        "CAT_PURCHASE": {"Electronics": 160, "Fashion": 260, "Home": 180, "Sports": 190, "Books": 310},
        "CAT_REVENUE": {"Electronics": 88000.0, "Fashion": 23400.0, "Home": 36000.0, "Sports": 22800.0, "Books": 7750.0},
        "DEVICE_VIEW": {"Mobile": 5100, "Desktop": 2550, "Tablet": 850},
        "DEVICE_CART": {"Mobile": 1500, "Desktop": 1000, "Tablet": 300},
        "DEVICE_PURCHASE": {"Mobile": 510, "Desktop": 480, "Tablet": 110},
        "LOC_VIEW": {"Mumbai": 2200, "Delhi": 2000, "Bangalore": 1900, "Hyderabad": 1300, "Pune": 1100},
        "LOC_CART": {"Mumbai": 720, "Delhi": 660, "Bangalore": 630, "Hyderabad": 420, "Pune": 370},
        "LOC_PURCHASE": {"Mumbai": 280, "Delhi": 255, "Bangalore": 260, "Hyderabad": 165, "Pune": 140},
        "CAT_IST_HOUR": {},
        "LOC_IST_HOUR": {},
        "LOC_CAT_VIEW": {},
        "LOC_CAT_PURCHASE": {},
        "LOC_CAT_REVENUE": {},
        "SESSION_CAT_CARTED": {"Electronics": 500, "Fashion": 450, "Home": 360, "Sports": 300, "Books": 290},
        "SESSION_CAT_ABANDONED": {"Electronics": 360, "Fashion": 230, "Home": 200, "Sports": 140, "Books": 90},
        "SESSION_DEVICE_CARTED": {"Mobile": 1050, "Desktop": 650, "Tablet": 200},
        "SESSION_DEVICE_ABANDONED": {"Mobile": 620, "Desktop": 260, "Tablet": 100},
        "SESSION_LOC_CARTED": {"Mumbai": 500, "Delhi": 450, "Bangalore": 420, "Hyderabad": 280, "Pune": 250},
        "SESSION_LOC_ABANDONED": {"Mumbai": 270, "Delhi": 240, "Bangalore": 200, "Hyderabad": 145, "Pune": 125},
        "SESSION_QUALITY": {
            "BUYER_SESSIONS": 920,
            "BUYER_DURATION_SUM": 552000,
            "BUYER_EVENTS_SUM": 7820,
            "NONBUYER_SESSIONS": 2280,
            "NONBUYER_DURATION_SUM": 843600,
            "NONBUYER_EVENTS_SUM": 12768,
        },
        "USER_SESSIONS": {},
        "USER_ORDERS": {},
        "USER_REVENUE": {},
        "USER_LAST_DAY": {},
        "PAIR_BASKETS": {"TOTAL": 1900},
        "PAIR_ITEM": {"P1001": 180, "P1002": 160, "P1003": 140, "P1004": 120},
        "PAIR": {"P1001|P1002": 42, "P1001|P1003": 30, "P1002|P1004": 25},
    }
    raw["HOURLY"]["20"] = 2800
    days = [f"2026-11-{d}" for d in range(23, 30)]
    for i in range(1, 21):
        pid = f"P{1000 + i}"
        cat = CATEGORIES[(i - 1) % 5]
        price = round(25.0 * ((i % 5) + 1) + (200.0 if cat == "Electronics" else 15.0), 2)
        views = 750 - i * 25 + (300 if i in (2, 7) else 0)
        carts = int(views * (0.48 if i % 2 == 0 else 0.25))
        buys = int(carts * (0.55 if i % 3 == 0 else 0.22))
        raw["PROD_META"][f"{pid}|{cat}|{price:.2f}"] = 1
        raw["PROD_VIEW"][pid] = views
        raw["PROD_CART"][pid] = carts
        raw["PROD_PURCHASE"][pid] = buys
        raw["PROD_REVENUE"][pid] = round(buys * price, 2)
        for d in days:
            raw["PROD_DAY_PURCHASE"][f"{pid}|{d}"] = max(1, buys // 7)
    for cat in CATEGORIES:
        for h in range(24):
            raw["CAT_IST_HOUR"][f"{cat}|{h:02d}"] = 30 + (80 if h == 20 else h * 2)
    for loc in LOCATIONS:
        for h in range(24):
            raw["LOC_IST_HOUR"][f"{loc}|{h:02d}"] = 40 + (90 if h == 20 else h * 2)
        for cat in CATEGORIES:
            raw["LOC_CAT_VIEW"][f"{loc}|{cat}"] = 300
            raw["LOC_CAT_PURCHASE"][f"{loc}|{cat}"] = 45 + (20 if cat == "Books" else 5)
            raw["LOC_CAT_REVENUE"][f"{loc}|{cat}"] = 5000.0 + (4000.0 if cat == "Electronics" else 1000.0)
    for u in range(1, 41):
        uid = f"U{10000 + u}"
        orders = 3 if u <= 8 else (2 if u <= 18 else 1)
        raw["USER_SESSIONS"][uid] = orders + 1
        raw["USER_ORDERS"][uid] = orders
        raw["USER_REVENUE"][uid] = round(orders * 120.0, 2)
        raw["USER_LAST_DAY"][uid] = 20261129 if u <= 22 else 20261125
    return raw


def _sub_bot(raw, metric):
    """Return dict[key] -> bot-filtered value by subtracting BOT_ADJ_<metric>."""
    base = dict(raw.get(metric, {}))
    adj = raw.get("BOT_ADJ_" + metric, {})
    for k, v in adj.items():
        if k in base:
            base[k] = max(0, base[k] - v)
    return base


def _min_max_norm(values):
    if not values:
        return []
    lo = min(values)
    hi = max(values)
    if hi <= lo:
        return [0.5 for _ in values]
    return [(v - lo) / (hi - lo) for v in values]


def compute_product_intelligence(raw, score_weights=None):
    """
    1. Product intelligence:
    - Revenue ranking (units x price) & unit ranking side by side
    - Product Score 0-100 = w_rev*norm(rev) + w_v2c*norm(v2c) + w_c2p*norm(c2p), top 10 "Highly saleable"
    - Median-split Quadrants: Stars, Hidden gems, Traffic traps, Dogs
    - Pareto / ABC analysis (A: first 80%, B: next 15%, C: last 5%)
    - Price-band performance inside each category
    """
    weights = dict(score_weights or {"revenue": 0.50, "view_to_cart": 0.25, "cart_to_purchase": 0.25})
    w_sum = sum(weights.values()) or 1.0
    w_rev = weights.get("revenue", 0.50) / w_sum
    w_v2c = weights.get("view_to_cart", 0.25) / w_sum
    w_c2p = weights.get("cart_to_purchase", 0.25) / w_sum

    prod_view = _sub_bot(raw, "PROD_VIEW")
    prod_cart = raw.get("PROD_CART", {})
    prod_buy = raw.get("PROD_PURCHASE", {})
    prod_rev = raw.get("PROD_REVENUE", {})

    meta_map = {}
    for k in raw.get("PROD_META", {}).keys():
        parts = k.split("|")
        if len(parts) >= 3:
            pid, cat, price_s = parts[0], parts[1], parts[2]
            try:
                meta_map[pid] = (cat, float(price_s))
            except ValueError:
                pass

    all_pids = sorted(set(list(prod_view.keys()) + list(prod_buy.keys()) + list(meta_map.keys())))
    items = []
    for pid in all_pids:
        views = int(prod_view.get(pid, 0))
        carts = int(prod_cart.get(pid, 0))
        units = int(prod_buy.get(pid, 0))
        rev = float(prod_rev.get(pid, 0.0))
        cat, price = meta_map.get(pid, ("Unknown", round(rev / units, 2) if units > 0 else 0.0))
        if rev == 0.0 and units > 0 and price > 0:
            rev = round(units * price, 2)
        v2c = (carts / views * 100.0) if views > 0 else 0.0
        c2p = (units / carts * 100.0) if carts > 0 else 0.0
        conv = (units / views * 100.0) if views > 0 else 0.0
        items.append({
            "product_id": pid,
            "category": cat,
            "unit_price": round(price, 2),
            "views": views,
            "carts": carts,
            "units": units,
            "revenue": round(rev, 2),
            "view_to_cart_rate": round(v2c, 2),
            "cart_to_purchase_rate": round(c2p, 2),
            "conversion_rate": round(conv, 2),
        })

    if not items:
        return {"products": [], "thresholds": {}, "weights": weights, "abc_summary": {}, "price_bands": []}

    # Revenue and Unit rankings side by side
    by_rev = sorted(items, key=lambda x: (-x["revenue"], -x["units"], x["product_id"]))
    for idx, p in enumerate(by_rev, 1):
        p["revenue_rank"] = idx
    by_units = sorted(items, key=lambda x: (-x["units"], -x["revenue"], x["product_id"]))
    for idx, p in enumerate(by_units, 1):
        p["unit_rank"] = idx
    for p in items:
        p["rank_delta"] = p["unit_rank"] - p["revenue_rank"]

    # Product Score 0-100
    n_rev = _min_max_norm([p["revenue"] for p in items])
    n_v2c = _min_max_norm([p["view_to_cart_rate"] for p in items])
    n_c2p = _min_max_norm([p["cart_to_purchase_rate"] for p in items])
    for i, p in enumerate(items):
        p["product_score"] = round(100.0 * (w_rev * n_rev[i] + w_v2c * n_v2c[i] + w_c2p * n_c2p[i]), 2)

    by_score = sorted(items, key=lambda x: (-x["product_score"], -x["revenue"]))
    top10_ids = {p["product_id"] for p in by_score[:10]}
    for p in items:
        p["highly_saleable"] = p["product_id"] in top10_ids

    # Median-split Quadrants
    median_views = statistics.median([p["views"] for p in items])
    median_conv = statistics.median([p["conversion_rate"] for p in items])
    quad_counts = {"Stars": 0, "Hidden gems": 0, "Traffic traps": 0, "Dogs": 0}
    for p in items:
        high_v = p["views"] >= median_views
        high_c = p["conversion_rate"] >= median_conv
        if high_v and high_c:
            q = "Stars"
        elif (not high_v) and high_c:
            q = "Hidden gems"
        elif high_v and (not high_c):
            q = "Traffic traps"
        else:
            q = "Dogs"
        p["quadrant"] = q
        quad_counts[q] += 1

    # Pareto / ABC analysis
    total_rev = sum(p["revenue"] for p in by_rev) or 1.0
    cum_rev = 0.0
    abc_summary = {"A": {"count": 0, "revenue": 0.0}, "B": {"count": 0, "revenue": 0.0}, "C": {"count": 0, "revenue": 0.0}}
    for idx, p in enumerate(by_rev):
        prev_pct = (cum_rev / total_rev) * 100.0
        cum_rev += p["revenue"]
        cum_pct = (cum_rev / total_rev) * 100.0
        if idx == 0 or prev_pct < 80.0:
            cls = "A"
        elif prev_pct < 95.0:
            cls = "B"
        else:
            cls = "C"
        p["abc_class"] = cls
        p["cumulative_revenue_pct"] = round(cum_pct, 2)
        abc_summary[cls]["count"] += 1
        abc_summary[cls]["revenue"] = round(abc_summary[cls]["revenue"] + p["revenue"], 2)

    for cls in ["A", "B", "C"]:
        abc_summary[cls]["revenue_share_pct"] = round((abc_summary[cls]["revenue"] / total_rev) * 100.0, 2)

    # Price-band performance inside each category (tertile split: Budget, Mid, Premium)
    price_bands = []
    by_cat = {}
    for p in items:
        by_cat.setdefault(p["category"], []).append(p)
    for cat in sorted(by_cat.keys()):
        cat_prods = sorted(by_cat[cat], key=lambda x: x["unit_price"])
        n_c = len(cat_prods)
        for idx, p in enumerate(cat_prods):
            if n_c < 3:
                band = "Mid"
            elif idx < n_c / 3:
                band = "Budget"
            elif idx < (2 * n_c) / 3:
                band = "Mid"
            else:
                band = "Premium"
            p["price_band"] = band

        for band in ["Budget", "Mid", "Premium"]:
            sub = [p for p in cat_prods if p["price_band"] == band]
            if not sub:
                continue
            b_views = sum(x["views"] for x in sub)
            b_carts = sum(x["carts"] for x in sub)
            b_units = sum(x["units"] for x in sub)
            b_rev = round(sum(x["revenue"] for x in sub), 2)
            price_bands.append({
                "category": cat,
                "band": band,
                "product_count": len(sub),
                "min_price": min(x["unit_price"] for x in sub),
                "max_price": max(x["unit_price"] for x in sub),
                "views": b_views,
                "carts": b_carts,
                "units": b_units,
                "revenue": b_rev,
                "conversion_rate": round((b_units / b_views * 100.0) if b_views > 0 else 0.0, 2),
            })

    return {
        "products": by_score,
        "thresholds": {
            "median_views": round(median_views, 1),
            "median_conversion_rate": round(median_conv, 2),
        },
        "weights": {"revenue": round(w_rev, 3), "view_to_cart": round(w_v2c, 3), "cart_to_purchase": round(w_c2p, 3)},
        "quadrant_counts": quad_counts,
        "abc_summary": abc_summary,
        "price_bands": price_bands,
        "total_revenue": round(total_rev, 2),
    }


def compute_frequently_bought_together(raw, min_support=0.00005, top_n=10):
    """2. Frequently bought together from PAIR metrics: support, confidence, lift > 1."""
    baskets = int(raw.get("PAIR_BASKETS", {}).get("TOTAL", 0))
    item_counts = raw.get("PAIR_ITEM", {})
    pair_counts = raw.get("PAIR", {})
    if baskets <= 0 or not pair_counts:
        return {"total_baskets": baskets, "min_support": min_support, "pairs": []}

    results = []
    for pair_key, cnt in pair_counts.items():
        if "|" not in pair_key:
            continue
        a, b = pair_key.split("|", 1)
        ca = int(item_counts.get(a, 0))
        cb = int(item_counts.get(b, 0))
        if ca <= 0 or cb <= 0:
            continue
        support = cnt / baskets
        sup_a = ca / baskets
        sup_b = cb / baskets
        lift = support / (sup_a * sup_b) if (sup_a * sup_b) > 0 else 0.0
        if lift <= 1.0 or support < min_support:
            continue
        conf_ab = cnt / ca
        conf_ba = cnt / cb
        results.append({
            "pair": pair_key,
            "product_a": a,
            "product_b": b,
            "co_occurrences": int(cnt),
            "support": round(support, 6),
            "confidence_a_to_b": round(conf_ab * 100.0, 2),
            "confidence_b_to_a": round(conf_ba * 100.0, 2),
            "max_confidence": round(max(conf_ab, conf_ba) * 100.0, 2),
            "lift": round(lift, 3),
        })

    results.sort(key=lambda x: (-x["lift"], -x["co_occurrences"], x["pair"]))
    return {
        "total_baskets": baskets,
        "min_support": min_support,
        "qualifying_count": len(results),
        "pairs": results[:top_n],
    }


def compute_customer_and_behavior(raw):
    """
    3. Customer & behavior:
    - RFM segmentation (Champions, Loyal, At-risk, One-time buyers)
    - Cart abandonment hot spots by category, device, city (session-based)
    - Device gap: traffic share vs conversion share
    - Session quality: avg duration & events/session for buyers vs non-buyers
    """
    user_sess = raw.get("USER_SESSIONS", {})
    user_orders = raw.get("USER_ORDERS", {})
    user_rev = raw.get("USER_REVENUE", {})
    user_last = raw.get("USER_LAST_DAY", {})

    ref_int = max(user_last.values()) if user_last else 20261129
    ref_dt = datetime.strptime(str(int(ref_int)), "%Y%m%d")

    seg_stats = {
        "Champions": {"count": 0, "revenue": 0.0, "orders": 0},
        "Loyal": {"count": 0, "revenue": 0.0, "orders": 0},
        "At-risk": {"count": 0, "revenue": 0.0, "orders": 0},
        "One-time buyers": {"count": 0, "revenue": 0.0, "orders": 0},
    }
    non_buyers = 0

    for uid in user_sess.keys():
        orders = int(user_orders.get(uid, 0))
        if orders <= 0:
            non_buyers += 1
            continue
        rev = float(user_rev.get(uid, 0.0))
        last_int = int(user_last.get(uid, ref_int))
        last_dt = datetime.strptime(str(last_int), "%Y%m%d")
        recency_days = max(0, (ref_dt - last_dt).days)

        if orders >= 3 and recency_days <= 2:
            seg = "Champions"
        elif orders >= 2:
            seg = "Loyal"
        elif recency_days >= 2:
            seg = "At-risk"
        else:
            seg = "One-time buyers"

        seg_stats[seg]["count"] += 1
        seg_stats[seg]["revenue"] += rev
        seg_stats[seg]["orders"] += orders

    total_buyers = sum(s["count"] for s in seg_stats.values()) or 1
    total_rfm_rev = sum(s["revenue"] for s in seg_stats.values()) or 1.0
    rfm_segments = []
    for name in ["Champions", "Loyal", "At-risk", "One-time buyers"]:
        s = seg_stats[name]
        rfm_segments.append({
            "segment": name,
            "users": s["count"],
            "user_share_pct": round((s["count"] / total_buyers) * 100.0, 2),
            "revenue": round(s["revenue"], 2),
            "revenue_share_pct": round((s["revenue"] / total_rfm_rev) * 100.0, 2),
            "avg_orders": round(s["orders"] / s["count"], 2) if s["count"] > 0 else 0.0,
        })

    # Session-based cart abandonment hot spots
    def _hotspots(cart_metric, ab_metric, keys):
        c_map = raw.get(cart_metric, {})
        a_map = raw.get(ab_metric, {})
        rows = []
        for k in keys:
            carted = int(c_map.get(k, 0))
            abandoned = int(a_map.get(k, 0))
            rate = (abandoned / carted * 100.0) if carted > 0 else 0.0
            rows.append({
                "name": k,
                "carted_sessions": carted,
                "abandoned_sessions": abandoned,
                "abandonment_rate": round(rate, 2),
            })
        rows.sort(key=lambda x: (-x["abandonment_rate"], -x["abandoned_sessions"]))
        return rows

    abandonment_hotspots = {
        "by_category": _hotspots("SESSION_CAT_CARTED", "SESSION_CAT_ABANDONED", CATEGORIES),
        "by_device": _hotspots("SESSION_DEVICE_CARTED", "SESSION_DEVICE_ABANDONED", DEVICES),
        "by_city": _hotspots("SESSION_LOC_CARTED", "SESSION_LOC_ABANDONED", LOCATIONS),
    }

    # Device gap: traffic share vs conversion share (bot-filtered)
    dev_views = _sub_bot(raw, "DEVICE_VIEW")
    dev_carts = raw.get("DEVICE_CART", {})
    dev_buys = raw.get("DEVICE_PURCHASE", {})
    tot_dv = sum(dev_views.get(d, 0) for d in DEVICES) or 1
    tot_db = sum(dev_buys.get(d, 0) for d in DEVICES) or 1
    device_gap = []
    for d in DEVICES:
        v = int(dev_views.get(d, 0))
        c = int(dev_carts.get(d, 0))
        b = int(dev_buys.get(d, 0))
        t_share = v / tot_dv * 100.0
        c_share = b / tot_db * 100.0
        device_gap.append({
            "device": d,
            "views": v,
            "carts": c,
            "purchases": b,
            "traffic_share_pct": round(t_share, 2),
            "conversion_share_pct": round(c_share, 2),
            "conversion_rate": round((b / v * 100.0) if v > 0 else 0.0, 2),
            "share_gap_pp": round(c_share - t_share, 2),
        })

    # Session quality: avg duration & events/session for buyers vs non-buyers
    sq = raw.get("SESSION_QUALITY", {})
    b_sess = int(sq.get("BUYER_SESSIONS", 0))
    b_dur = int(sq.get("BUYER_DURATION_SUM", 0))
    b_ev = int(sq.get("BUYER_EVENTS_SUM", 0))
    nb_sess = int(sq.get("NONBUYER_SESSIONS", 0))
    nb_dur = int(sq.get("NONBUYER_DURATION_SUM", 0))
    nb_ev = int(sq.get("NONBUYER_EVENTS_SUM", 0))
    session_quality = {
        "buyers": {
            "sessions": b_sess,
            "avg_duration_sec": round(b_dur / b_sess, 1) if b_sess > 0 else 0.0,
            "avg_events_per_session": round(b_ev / b_sess, 2) if b_sess > 0 else 0.0,
        },
        "non_buyers": {
            "sessions": nb_sess,
            "avg_duration_sec": round(nb_dur / nb_sess, 1) if nb_sess > 0 else 0.0,
            "avg_events_per_session": round(nb_ev / nb_sess, 2) if nb_sess > 0 else 0.0,
        },
    }

    return {
        "rfm": {
            "total_users": len(user_sess),
            "total_buyers": sum(s["count"] for s in seg_stats.values()),
            "non_buying_users": non_buyers,
            "total_revenue": round(sum(s["revenue"] for s in seg_stats.values()), 2),
            "segments": rfm_segments,
        },
        "abandonment_hotspots": abandonment_hotspots,
        "device_gap": device_gap,
        "session_quality": session_quality,
    }


def compute_time_and_location(raw, product_list):
    """
    4. Time & location:
    - Peak hour in IST per category and per city
    - Best category per city
    - Next-day demand forecast for top 5 products (7-day moving average + limits)
    """
    cat_ist = _sub_bot(raw, "CAT_IST_HOUR")
    loc_ist = _sub_bot(raw, "LOC_IST_HOUR")

    cat_peaks = []
    for cat in CATEGORIES:
        best_h, best_cnt = 0, -1
        for h in range(24):
            cnt = int(cat_ist.get(f"{cat}|{h:02d}", 0))
            if cnt > best_cnt:
                best_cnt = cnt
                best_h = h
        cat_peaks.append({"category": cat, "peak_hour_ist": best_h, "peak_hour_ist_label": f"{best_h:02d}:00 IST", "events": max(0, best_cnt)})

    city_peaks = []
    for loc in LOCATIONS:
        best_h, best_cnt = 0, -1
        for h in range(24):
            cnt = int(loc_ist.get(f"{loc}|{h:02d}", 0))
            if cnt > best_cnt:
                best_cnt = cnt
                best_h = h
        city_peaks.append({"city": loc, "peak_hour_ist": best_h, "peak_hour_ist_label": f"{best_h:02d}:00 IST", "events": max(0, best_cnt)})

    loc_cat_v = _sub_bot(raw, "LOC_CAT_VIEW")
    loc_cat_p = raw.get("LOC_CAT_PURCHASE", {})
    loc_cat_r = raw.get("LOC_CAT_REVENUE", {})

    best_cat_per_city = []
    for loc in LOCATIONS:
        best_rev_cat = None
        best_rev = -1.0
        best_conv_cat = None
        best_conv = -1.0
        cat_breakdown = []
        for cat in CATEGORIES:
            k = f"{loc}|{cat}"
            v = int(loc_cat_v.get(k, 0))
            p = int(loc_cat_p.get(k, 0))
            r = float(loc_cat_r.get(k, 0.0))
            conv = (p / v * 100.0) if v > 0 else 0.0
            cat_breakdown.append({"category": cat, "views": v, "purchases": p, "revenue": round(r, 2), "conversion_rate": round(conv, 2)})
            if r > best_rev:
                best_rev = r
                best_rev_cat = cat
            if conv > best_conv:
                best_conv = conv
                best_conv_cat = cat
        best_cat_per_city.append({
            "city": loc,
            "top_revenue_category": best_rev_cat,
            "top_revenue": round(max(0.0, best_rev), 2),
            "top_conversion_category": best_conv_cat,
            "top_conversion_rate": round(max(0.0, best_conv), 2),
            "categories": cat_breakdown,
        })

    # 7-day moving average next-day demand forecast for top 5 products by units
    prod_day = raw.get("PROD_DAY_PURCHASE", {})
    dates = sorted({k.split("|", 1)[1] for k in prod_day.keys() if "|" in k})
    top5_by_units = sorted(product_list, key=lambda x: (-x["units"], -x["revenue"]))[:5]
    forecasts = []
    for p in top5_by_units:
        pid = p["product_id"]
        daily_vals = [int(prod_day.get(f"{pid}|{d}", 0)) for d in dates]
        n_days = len(daily_vals) or 1
        avg_next = sum(daily_vals) / n_days
        forecasts.append({
            "product_id": pid,
            "category": p["category"],
            "total_7d_units": p["units"],
            "days_observed": len(daily_vals),
            "daily_series": [{"date": d, "units": v} for d, v in zip(dates, daily_vals)],
            "forecast_next_day_units": round(avg_next, 1),
            "min_daily_units": min(daily_vals) if daily_vals else 0,
            "max_daily_units": max(daily_vals) if daily_vals else 0,
        })

    return {
        "category_ist_peaks": cat_peaks,
        "city_ist_peaks": city_peaks,
        "best_category_per_city": best_cat_per_city,
        "demand_forecast": {
            "method": "7-day Simple Moving Average (mean of daily MapReduce unit purchases per product across the 7-day window)",
            "limitations": "Assumes stationary demand; does not adjust for weekday-vs-weekend uplift, active promotions, price elasticity, or inventory stockouts.",
            "top5_products": forecasts,
        },
    }


def compute_quality_and_risk(raw):
    """5. Quality & risk: flag hours beyond 2 standard deviations + report bot sessions excluded."""
    hourly = _sub_bot(raw, "HOURLY")
    series = []
    for h in range(24):
        events = int(hourly.get(f"{h:02d}", 0))
        ist_h = (h + 5) % 24
        ist_label = f"{ist_h:02d}:30 IST"
        series.append({"hour_utc": h, "label_utc": f"{h:02d}:00 UTC", "label_ist": ist_label, "events": events})

    vals = [x["events"] for x in series]
    mean_v = statistics.mean(vals) if vals else 0.0
    stdev_v = statistics.stdev(vals) if len(vals) > 1 else 0.0
    flagged = []
    for row in series:
        z = (row["events"] - mean_v) / stdev_v if stdev_v > 0 else 0.0
        is_anom = abs(z) > 2.0
        row["z_score"] = round(z, 2)
        row["is_anomaly"] = is_anom
        row["anomaly_type"] = ("spike" if z > 2.0 else "drop") if is_anom else None
        if is_anom:
            flagged.append(row)

    bot_sess = int(raw.get("BOT_FILTER", {}).get("SESSIONS_EXCLUDED", 0))
    bot_events = int(raw.get("BOT_FILTER", {}).get("EVENTS_EXCLUDED", 0))
    valid_sess = int(raw.get("SESSION_TOTAL", {}).get("VALID", 0))
    tot_sess = valid_sess + bot_sess

    return {
        "hourly_mean": round(mean_v, 1),
        "hourly_stdev": round(stdev_v, 1),
        "threshold_upper": round(mean_v + 2 * stdev_v, 1),
        "threshold_lower": round(max(0.0, mean_v - 2 * stdev_v), 1),
        "hourly_series": series,
        "anomalous_hours": flagged,
        "bot_sessions_excluded": bot_sess,
        "bot_events_excluded": bot_events,
        "valid_sessions": valid_sess,
        "bot_session_pct": round((bot_sess / tot_sess * 100.0) if tot_sess > 0 else 0.0, 2),
    }


def generate_recommendations(prod_intel, pairs_info, cust_info, time_loc, quality_info):
    """6. Generate >= 8 plain-English recommendations strictly from computed numbers, ranked by impact."""
    recs = []
    products = prod_intel.get("products", [])
    avg_conv = statistics.mean([p["conversion_rate"] for p in products]) if products else 0.0

    stars = [p for p in products if p["quadrant"] == "Stars"]
    stars.sort(key=lambda x: -x["revenue"])
    for p in stars[:2]:
        rel = ((p["conversion_rate"] - avg_conv) / avg_conv * 100.0) if avg_conv > 0 else 0.0
        recs.append({
            "category": "Product Star",
            "impact_score": round(p["revenue"], 2),
            "text": f"{p['product_id']} ({p['category']}) is a Star: {p['conversion_rate']:.2f}% conversion ({rel:+.1f}% vs {avg_conv:.2f}% catalog avg) generating ${p['revenue']:,.2f}; keep stock high.",
        })

    traps = [p for p in products if p["quadrant"] == "Traffic traps"]
    traps.sort(key=lambda x: -x["views"])
    for p in traps[:2]:
        recs.append({
            "category": "Traffic Trap",
            "impact_score": round(p["views"] * 1.5, 2),
            "text": f"{p['product_id']} ({p['category']}) is a Traffic trap: {p['views']:,} views but only {p['conversion_rate']:.2f}% conversion; review price (${p['unit_price']:.2f}) and product listing.",
        })

    gems = [p for p in products if p["quadrant"] == "Hidden gems"]
    gems.sort(key=lambda x: -x["conversion_rate"])
    if gems:
        g = gems[0]
        recs.append({
            "category": "Hidden Gem",
            "impact_score": round(g["revenue"] * 0.8 + g["conversion_rate"] * 100, 2),
            "text": f"{g['product_id']} ({g['category']}) is a Hidden gem: {g['conversion_rate']:.2f}% conversion on only {g['views']:,} views; promote placement and search ranking.",
        })

    # Pareto A-class concentration
    a_cls = prod_intel.get("abc_summary", {}).get("A", {})
    if a_cls:
        recs.append({
            "category": "Pareto Revenue",
            "impact_score": round(a_cls.get("revenue", 0.0) * 0.4, 2),
            "text": f"Pareto Class A comprises {a_cls.get('count', 0)} products driving {a_cls.get('revenue_share_pct', 0):.1f}% of total revenue (${a_cls.get('revenue', 0):,.2f}); prioritize inventory SLA for Class A.",
        })

    # Cart abandonment hot spot
    cat_hot = cust_info.get("abandonment_hotspots", {}).get("by_category", [])
    if cat_hot:
        top_h = cat_hot[0]
        recs.append({
            "category": "Abandonment Hot Spot",
            "impact_score": round(top_h["abandoned_sessions"] * 2.0, 2),
            "text": f"{top_h['name']} shows the highest session cart abandonment at {top_h['abandonment_rate']:.1f}% ({top_h['abandoned_sessions']:,} of {top_h['carted_sessions']:,} carted sessions dropped); test checkout incentives.",
        })

    # Device conversion gap
    dev_gap = cust_info.get("device_gap", [])
    mob = next((d for d in dev_gap if d["device"] == "Mobile"), None)
    desk = next((d for d in dev_gap if d["device"] == "Desktop"), None)
    if mob and desk:
        recs.append({
            "category": "Device Gap",
            "impact_score": round(mob["views"] * 0.5, 2),
            "text": f"Mobile captures {mob['traffic_share_pct']:.1f}% of views but {mob['conversion_share_pct']:.1f}% of orders ({mob['conversion_rate']:.2f}% conv vs Desktop {desk['conversion_rate']:.2f}%); streamline mobile checkout.",
        })

    # Co-purchase cross-sell
    pairs = pairs_info.get("pairs", [])
    if pairs:
        bp = pairs[0]
        recs.append({
            "category": "Cross-Sell Bundle",
            "impact_score": round(bp["co_occurrences"] * bp["lift"] * 50.0, 2),
            "text": f"{bp['product_a']} and {bp['product_b']} co-occur {bp['co_occurrences']:,} times with {bp['lift']:.2f}x lift ({bp['max_confidence']:.1f}% max confidence); bundle them on product pages.",
        })

    # RFM retention
    segs = {s["segment"]: s for s in cust_info.get("rfm", {}).get("segments", [])}
    at_risk = segs.get("At-risk")
    if at_risk and at_risk["users"] > 0:
        recs.append({
            "category": "Customer Retention",
            "impact_score": round(at_risk["revenue"] * 0.3, 2),
            "text": f"{at_risk['users']:,} At-risk buyers represent {at_risk['revenue_share_pct']:.1f}% of revenue (${at_risk['revenue']:,.2f}); trigger win-back offers.",
        })

    # Peak IST / anomaly / bot risk
    if time_loc.get("city_ist_peaks"):
        top_city = max(time_loc["city_ist_peaks"], key=lambda x: x["events"])
        recs.append({
            "category": "Peak Capacity",
            "impact_score": round(top_city["events"] * 0.25, 2),
            "text": f"{top_city['city']} peaks at {top_city['peak_hour_ist_label']} ({top_city['events']:,} events); schedule YARN/app capacity warm-up 1 hour ahead.",
        })

    anomalies = quality_info.get("anomalous_hours", [])
    if anomalies:
        top_a = max(anomalies, key=lambda x: abs(x["z_score"]))
        recs.append({
            "category": "Traffic Anomaly",
            "impact_score": round(abs(top_a["z_score"]) * 5000.0, 2),
            "text": f"Hour {top_a['label_utc']} ({top_a['label_ist']}) recorded a {top_a['anomaly_type']} of {top_a['events']:,} events (z={top_a['z_score']:+.2f}, >2 stdev); verify alert thresholds.",
        })

    if quality_info.get("bot_sessions_excluded", 0) > 0:
        recs.append({
            "category": "Data Quality",
            "impact_score": round(quality_info["bot_sessions_excluded"] * 1.0, 2),
            "text": f"Excluded {quality_info['bot_sessions_excluded']:,} bot-like sessions ({quality_info['bot_session_pct']:.2f}% of sessions, {quality_info['bot_events_excluded']:,} events) so conversion KPIs reflect real shoppers.",
        })

    recs.sort(key=lambda x: -x["impact_score"])
    for idx, r in enumerate(recs, 1):
        r["rank"] = idx
    return recs


def build_all_insights(data_dir=".", score_weights=None, min_support=0.00005):
    """Build the complete Phase 5 business intelligence payload from TSV outputs only."""
    raw, files = load_tsv_metrics(data_dir)
    source = "live" if raw is not None else "demo"
    if raw is None:
        raw = _fallback_raw_metrics()

    prod_intel = compute_product_intelligence(raw, score_weights=score_weights)
    pairs_info = compute_frequently_bought_together(raw, min_support=min_support)
    cust_info = compute_customer_and_behavior(raw)
    time_loc = compute_time_and_location(raw, prod_intel["products"])
    quality_info = compute_quality_and_risk(raw)
    recommendations = generate_recommendations(prod_intel, pairs_info, cust_info, time_loc, quality_info)

    ev_funnel = raw.get("FUNNEL", {})
    sess_funnel = raw.get("SESSION_FUNNEL", {})
    s_tot = int(raw.get("SESSION_TOTAL", {}).get("VALID", sess_funnel.get("SEARCH", 0))) or 1
    s_cart = int(sess_funnel.get("ADD_TO_CART", 0))
    s_buy = int(sess_funnel.get("PURCHASE", 0))

    return {
        "source": source,
        "files_loaded": [os.path.basename(f) for f in files],
        "funnel_comparison": {
            "event_level": {
                "label": "event-level",
                "SEARCH": int(ev_funnel.get("SEARCH", 0)),
                "VIEW": int(ev_funnel.get("VIEW", 0)),
                "ADD_TO_CART": int(ev_funnel.get("ADD_TO_CART", 0)),
                "PURCHASE": int(ev_funnel.get("PURCHASE", 0)),
            },
            "session_level": {
                "label": "session-level",
                "total_sessions": s_tot,
                "SEARCH": int(sess_funnel.get("SEARCH", 0)),
                "VIEW": int(sess_funnel.get("VIEW", 0)),
                "ADD_TO_CART": s_cart,
                "PURCHASE": s_buy,
                "conversion_rate": round((s_buy / s_tot) * 100.0, 2),
                "cart_abandonment_rate": round(((s_cart - s_buy) / s_cart) * 100.0 if s_cart > 0 else 0.0, 2),
            },
        },
        "product_intelligence": prod_intel,
        "frequently_bought_together": pairs_info,
        "customer_behavior": cust_info,
        "time_location": time_loc,
        "quality_risk": quality_info,
        "recommendations": recommendations,
    }


if __name__ == "__main__":
    print(json.dumps(build_all_insights("."), indent=2))
