"""
test_generator.py
─────────────────
Tests for root generate_data.py:
- Funnel monotonicity (SEARCH >= VIEW >= ADD_TO_CART >= PURCHASE)
- Session ordering & size invariants (3-15 normal events, ~3% bot sessions)
- Product -> category & price consistency
- Every ADD_TO_CART / PURCHASE preceded by VIEW (and PURCHASE by ADD_TO_CART) of same product in same session
- Seed reproducibility (identical CSV & sha256)
- Diurnal hourly max/min ratio > 1.5 across 7 days
- Segment realism (Mobile share ~60%, Desktop > Mobile conversion, Zipf skew)
"""

import csv
import json
import os
import sys
from collections import Counter, defaultdict

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import generate_data


def _load_rows(csv_path):
    with open(csv_path, "r", encoding="utf-8") as f:
        return list(csv.DictReader(f))


@pytest.fixture(scope="module")
def sample_dataset(tmp_path_factory):
    out_dir = tmp_path_factory.mktemp("gen_data")
    csv_path = str(out_dir / "clickstream_test.csv")
    manifest_path = str(out_dir / "manifest_test.json")
    manifest = generate_data.generate_clickstream_dataset(
        num_rows=30000,
        output_file=csv_path,
        seed=42,
        manifest_file=manifest_path,
    )
    rows = _load_rows(csv_path)
    return csv_path, manifest_path, manifest, rows


class TestManifestAndReproducibility:
    def test_manifest_fields(self, sample_dataset):
        _, manifest_path, manifest, rows = sample_dataset
        assert os.path.exists(manifest_path)
        with open(manifest_path, "r", encoding="utf-8") as f:
            loaded = json.load(f)
        assert loaded == manifest
        assert loaded["rows"] == len(rows) == 30000
        assert loaded["seed"] == 42
        assert len(loaded["sha256"]) == 64
        assert loaded["date_range"]["days"] == 7
        assert loaded["date_range"]["start_utc"].startswith("2026-11-23T")
        assert loaded["date_range"]["end_utc"].startswith("2026-11-29T")

    def test_seed_reproducibility(self, tmp_path):
        p1 = str(tmp_path / "run1.csv")
        m1 = str(tmp_path / "m1.json")
        p2 = str(tmp_path / "run2.csv")
        m2 = str(tmp_path / "m2.json")

        res1 = generate_data.generate_clickstream_dataset(5000, p1, seed=123, manifest_file=m1)
        res2 = generate_data.generate_clickstream_dataset(5000, p2, seed=123, manifest_file=m2)
        assert res1["sha256"] == res2["sha256"]

        with open(p1, "rb") as f1, open(p2, "rb") as f2:
            assert f1.read() == f2.read()


class TestFunnelAndSessionInvariants:
    def test_global_funnel_monotonic(self, sample_dataset):
        _, _, _, rows = sample_dataset
        counts = Counter(r["action"] for r in rows)
        assert counts["SEARCH"] >= counts["VIEW"] >= counts["ADD_TO_CART"] >= counts["PURCHASE"] > 0

    def test_purchase_and_cart_preceded_by_view_same_product_same_session(self, sample_dataset):
        _, _, _, rows = sample_dataset
        viewed_in_session = defaultdict(set)
        carted_in_session = defaultdict(set)

        for r in rows:
            sid = r["session_id"]
            pid = r["product_id"]
            act = r["action"]
            if act == "VIEW":
                viewed_in_session[sid].add(pid)
            elif act == "ADD_TO_CART":
                assert pid in viewed_in_session[sid], f"{sid} carted {pid} before VIEW"
                carted_in_session[sid].add(pid)
            elif act == "PURCHASE":
                assert pid in viewed_in_session[sid], f"{sid} purchased {pid} before VIEW"
                assert pid in carted_in_session[sid], f"{sid} purchased {pid} before ADD_TO_CART"

    def test_session_ordering_and_sizes(self, sample_dataset):
        _, _, _, rows = sample_dataset
        stage_order = {"SEARCH": 0, "VIEW": 1, "ADD_TO_CART": 2, "PURCHASE": 3}
        by_session = defaultdict(list)
        for r in rows:
            by_session[r["session_id"]].append(r)

        bot_count = 0
        normal_sizes = []
        for sid, evs in list(by_session.items())[:-1]:  # exclude potential final budget-trimmed session
            ranks = [stage_order[e["action"]] for e in evs]
            assert ranks == sorted(ranks), f"Out-of-order stages in {sid}: {ranks}"

            if len(evs) >= 20:
                bot_count += 1
            else:
                normal_sizes.append(len(evs))
                assert 3 <= len(evs) <= 15, f"Normal session {sid} has {len(evs)} events"

        assert all(3 <= s <= 15 for s in normal_sizes)
        bot_pct = bot_count / len(by_session)
        assert 0.01 <= bot_pct <= 0.06


class TestProductAndTrafficRealism:
    def test_product_category_and_price_consistency(self, sample_dataset):
        _, _, _, rows = sample_dataset
        seen = {}
        for r in rows:
            pid = r["product_id"]
            meta = (r["category"], r["price"])
            if pid in seen:
                assert seen[pid] == meta, f"Inconsistent metadata for {pid}: {seen[pid]} vs {meta}"
            else:
                seen[pid] = meta
        assert len(seen) == 50

    def test_hourly_max_min_ratio_above_threshold(self, sample_dataset):
        _, _, _, rows = sample_dataset
        hourly = Counter(r["timestamp"][11:13] for r in rows)
        assert len(hourly) == 24
        ratio = max(hourly.values()) / min(hourly.values())
        assert ratio > 1.5, f"Hourly max/min ratio too flat: {ratio:.3f}"

    def test_zipf_product_popularity_skew(self, sample_dataset):
        _, _, _, rows = sample_dataset
        prod_views = Counter(r["product_id"] for r in rows if r["action"] == "VIEW")
        counts = sorted(prod_views.values(), reverse=True)
        assert counts[0] > counts[-1] * 3

    def test_device_mix_and_conversion_trend(self, sample_dataset):
        _, _, _, rows = sample_dataset
        dev_counts = Counter(r["device"] for r in rows)
        total = sum(dev_counts.values())
        mobile_share = dev_counts["Mobile"] / total
        assert 0.50 <= mobile_share <= 0.70

        mob_views = sum(1 for r in rows if r["device"] == "Mobile" and r["action"] == "VIEW")
        mob_buys = sum(1 for r in rows if r["device"] == "Mobile" and r["action"] == "PURCHASE")
        desk_views = sum(1 for r in rows if r["device"] == "Desktop" and r["action"] == "VIEW")
        desk_buys = sum(1 for r in rows if r["device"] == "Desktop" and r["action"] == "PURCHASE")
        assert (desk_buys / desk_views) > (mob_buys / mob_views)

    def test_category_conversion_and_city_preferences(self, sample_dataset):
        _, _, _, rows = sample_dataset
        elec_views = sum(1 for r in rows if r["category"] == "Electronics" and r["action"] == "VIEW")
        elec_buys = sum(1 for r in rows if r["category"] == "Electronics" and r["action"] == "PURCHASE")
        book_views = sum(1 for r in rows if r["category"] == "Books" and r["action"] == "VIEW")
        book_buys = sum(1 for r in rows if r["category"] == "Books" and r["action"] == "PURCHASE")
        assert (book_buys / book_views) > (elec_buys / elec_views)

        blr_elec = sum(1 for r in rows if r["location"] == "Bangalore" and r["category"] == "Electronics")
        blr_fash = sum(1 for r in rows if r["location"] == "Bangalore" and r["category"] == "Fashion")
        assert blr_elec > blr_fash

