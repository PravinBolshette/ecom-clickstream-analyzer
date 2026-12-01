"""
generate_data.py
────────────────
Reproducible synthetic e-commerce clickstream generator.

Generates realistic 7-day clickstream logs (UTC timestamps driven by an IST
diurnal curve with lunch bump, evening peak, and weekend uplift), Zipf product
popularity, segment-specific conversion rates, strict per-session ordered funnel
invariants, ~3% bot-like scraping sessions, and a JSON manifest with SHA-256.
"""

import argparse
import bisect
import csv
import hashlib
import json
import os
import random
from datetime import datetime, timedelta
from operator import itemgetter

# Configuration & Defaults
NUM_EVENTS = 2000000
DEFAULT_SEED = 42
OUTPUT_FILE = "clickstream.csv"
MANIFEST_FILE = "clickstream_manifest.json"

# Fixed 7-day UTC window (Mon 2026-11-23 to Sun 2026-11-29) for deterministic seeds
BASE_START_UTC = datetime(2026, 11, 23, 0, 0, 0)
NUM_DAYS = 7
WINDOW_SECONDS = NUM_DAYS * 86400

CATEGORIES = ["Electronics", "Fashion", "Home", "Sports", "Books"]
DEVICES = ["Mobile", "Desktop", "Tablet"]
DEVICE_WEIGHTS = [0.60, 0.30, 0.10]

LOCATIONS = ["Mumbai", "Delhi", "Bangalore", "Hyderabad", "Pune"]
LOCATION_WEIGHTS = [0.26, 0.24, 0.22, 0.15, 0.13]

# City-level category affinities (normalized probabilities per city)
CITY_CATEGORY_WEIGHTS = {
    "Mumbai":    [0.20, 0.34, 0.24, 0.12, 0.10],
    "Delhi":     [0.30, 0.28, 0.14, 0.18, 0.10],
    "Bangalore": [0.36, 0.10, 0.15, 0.13, 0.26],
    "Hyderabad": [0.34, 0.18, 0.14, 0.24, 0.10],
    "Pune":      [0.20, 0.16, 0.24, 0.10, 0.30],
}

# Category price ranges and base conversion propensities
# Electronics: high price, lower conversion; Books: low price, higher conversion
CATEGORY_CONFIG = {
    "Electronics": {"price_bands": [(149.99, 349.99), (350.00, 749.99), (750.00, 1499.99)], "v2c": 0.30, "c2p": 0.24},
    "Fashion":     {"price_bands": [(19.99, 49.99),   (50.00, 109.99),  (110.00, 199.99)],  "v2c": 0.46, "c2p": 0.38},
    "Home":        {"price_bands": [(39.99, 119.99),  (120.00, 269.99), (270.00, 499.99)],  "v2c": 0.40, "c2p": 0.34},
    "Sports":      {"price_bands": [(24.99, 79.99),   (80.00, 169.99),  (170.00, 299.99)],  "v2c": 0.44, "c2p": 0.40},
    "Books":       {"price_bands": [(7.99, 14.99),    (15.00, 27.99),   (28.00, 49.99)],    "v2c": 0.58, "c2p": 0.56},
}

# Mobile has ~60% traffic but lower conversion than Desktop
DEVICE_CONV_MULT = {
    "Mobile":  {"v2c": 0.85, "c2p": 0.78},
    "Desktop": {"v2c": 1.18, "c2p": 1.32},
    "Tablet":  {"v2c": 1.00, "c2p": 1.00},
}

# Diurnal traffic weights indexed by IST hour (00..23):
# Night trough -> morning ramp -> lunch bump (12-14 IST) -> afternoon -> evening peak (19-21 IST)
IST_HOURLY_WEIGHTS = [
    0.24, 0.19, 0.16, 0.16, 0.20, 0.30,  # 00-05 IST
    0.48, 0.70, 0.90, 1.04, 1.12, 1.20,  # 06-11 IST
    1.42, 1.54, 1.32, 1.10, 1.08, 1.24,  # 12-17 IST (lunch bump 12-14)
    1.56, 1.88, 2.15, 1.98, 1.46, 0.76,  # 18-23 IST (evening peak 19-21)
]

PRODUCT_IDS = ["P{0}".format(i) for i in range(1001, 1051)]


def build_product_catalog(seed=DEFAULT_SEED):
    """Build deterministic 50-product catalog with fixed category, price, and Zipf weight."""
    rng = random.Random(seed)
    catalog = {}
    cat_products = {c: [] for c in CATEGORIES}

    # Assign 10 products per category deterministically
    for idx, pid in enumerate(PRODUCT_IDS):
        cat = CATEGORIES[idx % len(CATEGORIES)]
        cat_products[cat].append(pid)

    for cat in CATEGORIES:
        pids = list(cat_products[cat])
        rng.shuffle(pids)
        bands = CATEGORY_CONFIG[cat]["price_bands"]
        for rank_idx, pid in enumerate(pids):
            band = bands[rank_idx % len(bands)]
            price = round(rng.uniform(band[0], band[1]), 2)
            # Zipf/power-law weight: rank 1 is much hotter than rank 10
            zipf_weight = 1.0 / ((rank_idx + 1) ** 1.25)
            # Subtle product-level conversion quality factor (for Stars vs Traffic Traps)
            conv_factor = rng.uniform(0.68, 1.28)
            catalog[pid] = {
                "product_id": pid,
                "category": cat,
                "price": price,
                "zipf_weight": zipf_weight,
                "conv_factor": conv_factor,
            }
    return catalog, cat_products


def _build_hourly_cdf(start_utc=BASE_START_UTC, num_days=NUM_DAYS):
    """Build cumulative weights over (num_days * 24) UTC hour slots driven by IST curve + weekend uplift."""
    ist_offset = timedelta(hours=5, minutes=30)
    slots = []
    weights = []
    total_hours = num_days * 24
    for h_offset in range(total_hours):
        utc_dt = start_utc + timedelta(hours=h_offset)
        ist_dt = utc_dt + ist_offset
        w = IST_HOURLY_WEIGHTS[ist_dt.hour]
        # Weekend uplift on Saturday (5) and Sunday (6)
        if ist_dt.weekday() >= 5:
            w *= 1.35
        slots.append(h_offset)
        weights.append(w)

    cdf = []
    running = 0.0
    for w in weights:
        running += w
        cdf.append(running)
    return slots, cdf, running


def _pick_weighted(rng, items, cdf, total_weight):
    r = rng.random() * total_weight
    idx = bisect.bisect_left(cdf, r)
    if idx >= len(items):
        idx = len(items) - 1
    return items[idx]


def _make_cdf(weights):
    cdf = []
    running = 0.0
    for w in weights:
        running += w
        cdf.append(running)
    return cdf, running


def _compute_sha256(filepath):
    h = hashlib.sha256()
    with open(filepath, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def generate_clickstream_dataset(
    num_rows=NUM_EVENTS,
    output_file=OUTPUT_FILE,
    seed=DEFAULT_SEED,
    manifest_file=None,
):
    """Generate deterministic clickstream CSV and return manifest dictionary."""
    rng = random.Random(seed)
    catalog, cat_products = build_product_catalog(seed)

    # Precompute CDFs for fast O(log N) weighted sampling across 2M rows
    dev_cdf, dev_total = _make_cdf(DEVICE_WEIGHTS)
    loc_cdf, loc_total = _make_cdf(LOCATION_WEIGHTS)
    city_cat_cdfs = {
        city: _make_cdf(CITY_CATEGORY_WEIGHTS[city]) for city in LOCATIONS
    }
    cat_prod_cdfs = {}
    for cat, pids in cat_products.items():
        cat_prod_cdfs[cat] = (pids, *_make_cdf([catalog[p]["zipf_weight"] for p in pids]))

    hour_slots, hour_cdf, hour_total = _build_hourly_cdf(BASE_START_UTC, NUM_DAYS)

    # User pool sized to allow repeat visits across the 7-day window (for RFM segmentation)
    num_users = max(50, min(50000, max(num_rows // 35, 100)))
    user_ids = ["U{0}".format(10001 + i) for i in range(num_users)]
    # Power-law user activity so some users are repeat shoppers (Champions/Loyal) and others one-time
    user_weights = [1.0 / ((i + 1) ** 0.45) for i in range(num_users)]
    user_cdf, user_total = _make_cdf(user_weights)

    view_count_choices = [1, 2, 3, 4]
    view_count_cdf, view_count_total = _make_cdf([0.28, 0.38, 0.24, 0.10])

    max_session_start_sec = WINDOW_SECONDS - 2400  # Keep full session within 7-day UTC window
    events = []
    session_counter = 1001
    normal_sessions = 0
    bot_sessions = 0

    while len(events) < num_rows:
        sess_id = "S{0}".format(session_counter)
        session_counter += 1

        user_id = _pick_weighted(rng, user_ids, user_cdf, user_total)
        device = _pick_weighted(rng, DEVICES, dev_cdf, dev_total)
        location = _pick_weighted(rng, LOCATIONS, loc_cdf, loc_total)
        cat_cdf, cat_total = city_cat_cdfs[location]

        # Pick start time from IST diurnal + weekend CDF
        slot_h = _pick_weighted(rng, hour_slots, hour_cdf, hour_total)
        start_sec = slot_h * 3600 + rng.randint(0, 3599)
        if start_sec > max_session_start_sec:
            start_sec = max_session_start_sec - rng.randint(0, 1800)

        remaining = num_rows - len(events)
        is_bot = (rng.random() < 0.03) and (remaining >= 22)

        if is_bot:
            bot_sessions += 1
            bot_len = min(remaining, rng.randint(22, 40))
            n_views = max(8, bot_len // 2)
            n_searches = bot_len - n_views  # n_searches >= n_views
            curr_sec = start_sec

            for _ in range(n_searches):
                cat = _pick_weighted(rng, CATEGORIES, cat_cdf, cat_total)
                pids, pcdf, ptot = cat_prod_cdfs[cat]
                pid = _pick_weighted(rng, pids, pcdf, ptot)
                pinfo = catalog[pid]
                events.append((curr_sec, user_id, sess_id, "SEARCH", pid, pinfo["category"], pinfo["price"], device, location))
                curr_sec += rng.randint(1, 2)

            for _ in range(n_views):
                cat = _pick_weighted(rng, CATEGORIES, cat_cdf, cat_total)
                pids, pcdf, ptot = cat_prod_cdfs[cat]
                pid = _pick_weighted(rng, pids, pcdf, ptot)
                pinfo = catalog[pid]
                events.append((curr_sec, user_id, sess_id, "VIEW", pid, pinfo["category"], pinfo["price"], device, location))
                curr_sec += rng.randint(1, 2)
            continue

        # Normal session: 3 to 15 events, strictly ordered SEARCH -> VIEW -> ADD_TO_CART -> PURCHASE
        normal_sessions += 1
        n_views = _pick_weighted(rng, view_count_choices, view_count_cdf, view_count_total)
        n_searches = rng.randint(n_views, min(5, n_views + 2))

        # Pick 1..n_views products
        viewed_pids = []
        for _ in range(n_views):
            cat = _pick_weighted(rng, CATEGORIES, cat_cdf, cat_total)
            pids, pcdf, ptot = cat_prod_cdfs[cat]
            viewed_pids.append(_pick_weighted(rng, pids, pcdf, ptot))

        # Unique viewed products preserving first-seen order
        unique_viewed = list(dict.fromkeys(viewed_pids))

        # Decide cart additions (strictly subset of viewed products)
        carted_pids = []
        dev_mult = DEVICE_CONV_MULT[device]
        for pid in unique_viewed:
            pinfo = catalog[pid]
            cfg = CATEGORY_CONFIG[pinfo["category"]]
            prob_cart = min(0.88, max(0.05, cfg["v2c"] * dev_mult["v2c"] * pinfo["conv_factor"]))
            if rng.random() < prob_cart:
                carted_pids.append(pid)

        # Decide purchases (strictly subset of carted products)
        purchased_pids = []
        for pid in carted_pids:
            pinfo = catalog[pid]
            cfg = CATEGORY_CONFIG[pinfo["category"]]
            prob_buy = min(0.88, max(0.05, cfg["c2p"] * dev_mult["c2p"] * pinfo["conv_factor"]))
            if rng.random() < prob_buy:
                purchased_pids.append(pid)

        # Enforce 3..15 event bounds and remaining row budget
        while (n_searches + n_views + len(carted_pids) + len(purchased_pids)) > 15:
            if n_searches > n_views:
                n_searches -= 1
            elif purchased_pids:
                purchased_pids.pop()
            elif carted_pids:
                carted_pids.pop()
            else:
                break

        if remaining < 15:
            # Trim tail session cleanly to hit exact num_rows
            while (n_searches + n_views + len(carted_pids) + len(purchased_pids)) > remaining:
                if purchased_pids:
                    purchased_pids.pop()
                elif carted_pids:
                    carted_pids.pop()
                elif n_searches > max(1, n_views):
                    n_searches -= 1
                elif n_views > 1:
                    n_views -= 1
                    viewed_pids.pop()
                    if n_searches > n_views:
                        n_searches = n_views
                else:
                    break

        if (n_searches + n_views + len(carted_pids) + len(purchased_pids)) < 3 and remaining >= 3:
            n_searches = max(n_searches, 3 - n_views)

        # Emit strictly ordered session events with realistic 20-140s human pauses
        curr_sec = start_sec
        session_actions = (
            [("SEARCH", viewed_pids[i % len(viewed_pids)]) for i in range(n_searches)]
            + [("VIEW", pid) for pid in viewed_pids]
            + [("ADD_TO_CART", pid) for pid in carted_pids]
            + [("PURCHASE", pid) for pid in purchased_pids]
        )
        for action, pid in session_actions:
            if len(events) >= num_rows:
                break
            pinfo = catalog[pid]
            events.append((curr_sec, user_id, sess_id, action, pid, pinfo["category"], pinfo["price"], device, location))
            curr_sec = min(WINDOW_SECONDS - 1, curr_sec + rng.randint(20, 140))

    # Sort chronologically by UTC timestamp
    events.sort(key=itemgetter(0))

    out_dir = os.path.dirname(os.path.abspath(output_file))
    if out_dir and not os.path.exists(out_dir):
        os.makedirs(out_dir, exist_ok=True)

    with open(output_file, mode="w", newline="\n", encoding="utf-8") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow([
            "event_id", "user_id", "session_id", "timestamp",
            "action", "product_id", "category", "price", "device", "location"
        ])
        for idx, ev in enumerate(events):
            ts_sec, user_id, sess_id, action, pid, cat, price, device, location = ev
            ts_str = (BASE_START_UTC + timedelta(seconds=ts_sec)).strftime("%Y-%m-%dT%H:%M:%SZ")
            writer.writerow([
                "E{0}".format(100001 + idx),
                user_id,
                sess_id,
                ts_str,
                action,
                pid,
                cat,
                "{0:.2f}".format(price),
                device,
                location,
            ])

    sha256 = _compute_sha256(output_file)
    min_ts = (BASE_START_UTC + timedelta(seconds=events[0][0])).strftime("%Y-%m-%dT%H:%M:%SZ") if events else ""
    max_ts = (BASE_START_UTC + timedelta(seconds=events[-1][0])).strftime("%Y-%m-%dT%H:%M:%SZ") if events else ""

    manifest = {
        "output_file": os.path.basename(output_file),
        "rows": len(events),
        "seed": seed,
        "sha256": sha256,
        "date_range": {
            "start_utc": min_ts,
            "end_utc": max_ts,
            "days": NUM_DAYS,
        },
        "sessions": {
            "normal": normal_sessions,
            "bot": bot_sessions,
            "total": normal_sessions + bot_sessions,
        },
    }

    if manifest_file is None:
        manifest_file = os.path.join(os.path.dirname(os.path.abspath(output_file)), MANIFEST_FILE) if os.path.dirname(output_file) else MANIFEST_FILE
    with open(manifest_file, mode="w", newline="\n", encoding="utf-8") as mf:
        json.dump(manifest, mf, indent=2)
        mf.write("\n")

    print("Successfully generated {0:,} rows -> '{1}' (sha256={2}).".format(len(events), output_file, sha256[:12]))
    return manifest


def parse_args():
    parser = argparse.ArgumentParser(description="Generate reproducible e-commerce clickstream CSV.")
    parser.add_argument("--rows", type=int, default=NUM_EVENTS, help="Number of event rows to generate.")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED, help="Random seed for reproducibility.")
    parser.add_argument("--output", type=str, default=OUTPUT_FILE, help="Output CSV path.")
    parser.add_argument("--manifest", type=str, default=None, help="Output manifest JSON path.")
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    generate_clickstream_dataset(
        num_rows=args.rows,
        output_file=args.output,
        seed=args.seed,
        manifest_file=args.manifest,
    )
