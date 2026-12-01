"""
tests/test_insights.py
──────────────────────
Unit tests for Phase 5 analytics/insights.py (consuming MapReduce TSV outputs only).
"""

import os
import sys

import pytest

ROOT_DIR = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, ROOT_DIR)

from analytics import insights


@pytest.fixture
def synthetic_tsv_dir(tmp_path):
    """Create minimal TSV part-* files covering all Phase 5 analytics paths."""
    part_main = tmp_path / "part-00000"
    part_sess = tmp_path / "part-sessions"
    part_pair = tmp_path / "part-copurchase"

    main_lines = [
        "FUNNEL\tSEARCH\t2000",
        "FUNNEL\tVIEW\t1400",
        "FUNNEL\tADD_TO_CART\t500",
        "FUNNEL\tPURCHASE\t200",
        "CAT_VIEW\tElectronics\t500",
        "CAT_CART\tElectronics\t150",
        "CAT_PURCHASE\tElectronics\t40",
        "CAT_REVENUE\tElectronics\t20000.00",
        "CAT_VIEW\tBooks\t400",
        "CAT_CART\tBooks\t200",
        "CAT_PURCHASE\tBooks\t100",
        "CAT_REVENUE\tBooks\t2000.00",
        "CAT_VIEW\tFashion\t300",
        "CAT_CART\tFashion\t90",
        "CAT_PURCHASE\tFashion\t35",
        "CAT_REVENUE\tFashion\t3500.00",
        "CAT_VIEW\tHome\t120",
        "CAT_CART\tHome\t40",
        "CAT_PURCHASE\tHome\t15",
        "CAT_REVENUE\tHome\t3000.00",
        "CAT_VIEW\tSports\t80",
        "CAT_CART\tSports\t20",
        "CAT_PURCHASE\tSports\t10",
        "CAT_REVENUE\tSports\t1000.00",
        "DEVICE_VIEW\tMobile\t840",
        "DEVICE_CART\tMobile\t240",
        "DEVICE_PURCHASE\tMobile\t80",
        "DEVICE_VIEW\tDesktop\t420",
        "DEVICE_CART\tDesktop\t200",
        "DEVICE_PURCHASE\tDesktop\t100",
        "DEVICE_VIEW\tTablet\t140",
        "DEVICE_CART\tTablet\t60",
        "DEVICE_PURCHASE\tTablet\t20",
        "LOC_VIEW\tMumbai\t400",
        "LOC_CART\tMumbai\t150",
        "LOC_PURCHASE\tMumbai\t60",
        "LOC_VIEW\tDelhi\t350",
        "LOC_CART\tDelhi\t120",
        "LOC_PURCHASE\tDelhi\t50",
        "LOC_VIEW\tBangalore\t300",
        "LOC_CART\tBangalore\t110",
        "LOC_PURCHASE\tBangalore\t45",
        "LOC_VIEW\tHyderabad\t200",
        "LOC_CART\tHyderabad\t70",
        "LOC_PURCHASE\tHyderabad\t25",
        "LOC_VIEW\tPune\t150",
        "LOC_CART\tPune\t50",
        "LOC_PURCHASE\tPune\t20",
    ]
    # 24 hours with a strong spike at hour 15 (> 2 stdev)
    for h in range(24):
        val = 1000 if h == 15 else 100
        main_lines.append(f"HOURLY\t{h:02d}\t{val}")
        main_lines.append(f"HOURLY_PURCHASE\t{h:02d}\t{10 if h == 15 else 2}")

    # 12 products across categories & prices for ranking, Pareto, quadrants, price bands
    prods = [
        ("P1001", "Electronics", 900.00, 300, 100, 35),  # Star / High rev
        ("P1002", "Electronics", 500.00, 400, 60, 5),    # Traffic trap
        ("P1003", "Electronics", 200.00, 85, 30, 6),     # Dog
        ("P1004", "Books",       10.00,  80,  50, 30),   # Hidden gem (high conv, low views)
        ("P1005", "Books",       20.00,  260, 140, 60),  # Star
        ("P1006", "Books",       35.00,  60,  20, 10),   # Hidden gem
        ("P1007", "Fashion",     30.00,  220, 70, 20),
        ("P1008", "Fashion",     80.00,  180, 40, 10),
        ("P1009", "Fashion",     150.00, 90,  20, 5),
        ("P1010", "Home",        60.00,  70,  25, 10),
        ("P1011", "Home",        250.00, 50,  15, 5),
        ("P1012", "Sports",      45.00,  80,  20, 10),
    ]
    days = [f"2026-11-{d}" for d in range(23, 30)]
    for pid, cat, price, v, c, u in prods:
        main_lines.extend([
            f"PROD_META\t{pid}|{cat}|{price:.2f}\t1",
            f"PROD_VIEW\t{pid}\t{v}",
            f"PROD_CART\t{pid}\t{c}",
            f"PROD_PURCHASE\t{pid}\t{u}",
            f"PROD_REVENUE\t{pid}\t{u * price:.2f}",
        ])
        for d in days:
            main_lines.append(f"PROD_DAY_PURCHASE\t{pid}|{d}\t{max(1, u // 7)}")

    for cat in insights.CATEGORIES:
        for h in range(24):
            main_lines.append(f"CAT_IST_HOUR\t{cat}|{h:02d}\t{50 if h == 20 else 5}")
    for loc in insights.LOCATIONS:
        for h in range(24):
            main_lines.append(f"LOC_IST_HOUR\t{loc}|{h:02d}\t{60 if h == 20 else 6}")
        for cat in insights.CATEGORIES:
            main_lines.append(f"LOC_CAT_VIEW\t{loc}|{cat}\t50")
            main_lines.append(f"LOC_CAT_PURCHASE\t{loc}|{cat}\t{15 if cat == 'Books' else 5}")
            main_lines.append(f"LOC_CAT_REVENUE\t{loc}|{cat}\t{5000.0 if cat == 'Electronics' else 500.0}")

    part_main.write_text("\n".join(main_lines) + "\n", encoding="utf-8")

    sess_lines = [
        "BOT_FILTER\tSESSIONS_EXCLUDED\t15",
        "BOT_FILTER\tEVENTS_EXCLUDED\t450",
        "SESSION_TOTAL\tVALID\t500",
        "SESSION_FUNNEL\tSEARCH\t500",
        "SESSION_FUNNEL\tVIEW\t500",
        "SESSION_FUNNEL\tADD_TO_CART\t300",
        "SESSION_FUNNEL\tPURCHASE\t160",
        "SESSION_QUALITY\tBUYER_SESSIONS\t160",
        "SESSION_QUALITY\tBUYER_DURATION_SUM\t96000",
        "SESSION_QUALITY\tBUYER_EVENTS_SUM\t1440",
        "SESSION_QUALITY\tNONBUYER_SESSIONS\t340",
        "SESSION_QUALITY\tNONBUYER_DURATION_SUM\t102000",
        "SESSION_QUALITY\tNONBUYER_EVENTS_SUM\t1700",
        "SESSION_CAT_CARTED\tElectronics\t100",
        "SESSION_CAT_ABANDONED\tElectronics\t70",
        "SESSION_CAT_CARTED\tBooks\t100",
        "SESSION_CAT_ABANDONED\tBooks\t30",
        "SESSION_DEVICE_CARTED\tMobile\t180",
        "SESSION_DEVICE_ABANDONED\tMobile\t110",
        "SESSION_DEVICE_CARTED\tDesktop\t90",
        "SESSION_DEVICE_ABANDONED\tDesktop\t25",
        "SESSION_LOC_CARTED\tMumbai\t100",
        "SESSION_LOC_ABANDONED\tMumbai\t55",
        "USER_SESSIONS\tU1\t4",
        "USER_ORDERS\tU1\t3",
        "USER_REVENUE\tU1\t900.00",
        "USER_LAST_DAY\tU1\t20261129",
        "USER_SESSIONS\tU2\t3",
        "USER_ORDERS\tU2\t2",
        "USER_REVENUE\tU2\t300.00",
        "USER_LAST_DAY\tU2\t20261126",
        "USER_SESSIONS\tU3\t2",
        "USER_ORDERS\tU3\t1",
        "USER_REVENUE\tU3\t100.00",
        "USER_LAST_DAY\tU3\t20261124",
        "USER_SESSIONS\tU4\t1",
        "USER_ORDERS\tU4\t1",
        "USER_REVENUE\tU4\t50.00",
        "USER_LAST_DAY\tU4\t20261129",
    ]
    part_sess.write_text("\n".join(sess_lines) + "\n", encoding="utf-8")

    pair_lines = [
        "PAIR_BASKETS\tTOTAL\t300",
        "PAIR_ITEM\tP1001\t60",
        "PAIR_ITEM\tP1005\t80",
        "PAIR_ITEM\tP1002\t50",
        "PAIR\tP1001|P1005\t30",  # sup=0.10, lift=0.10/(0.20*0.2667)=1.875 > 1
        "PAIR\tP1001|P1002\t5",   # sup=0.0167, lift=0.5 < 1 (should be excluded)
    ]
    part_pair.write_text("\n".join(pair_lines) + "\n", encoding="utf-8")
    return str(tmp_path)


class TestProductIntelligence:
    def test_rankings_scores_quadrants_pareto_and_bands(self, synthetic_tsv_dir):
        res = insights.build_all_insights(
            synthetic_tsv_dir,
            score_weights={"revenue": 0.6, "view_to_cart": 0.2, "cart_to_purchase": 0.2},
        )
        assert res["source"] == "live"
        pi = res["product_intelligence"]
        prods = {p["product_id"]: p for p in pi["products"]}

        # Revenue vs unit rank side-by-side
        assert prods["P1001"]["revenue_rank"] == 1
        assert prods["P1005"]["unit_rank"] == 1
        assert prods["P1001"]["rank_delta"] == prods["P1001"]["unit_rank"] - prods["P1001"]["revenue_rank"]

        # Score 0..100 and top 10 Highly saleable
        assert all(0.0 <= p["product_score"] <= 100.0 for p in pi["products"])
        assert sum(1 for p in pi["products"] if p["highly_saleable"]) == 10

        # Median-split Quadrants
        assert prods["P1001"]["quadrant"] == "Stars"
        assert prods["P1002"]["quadrant"] == "Traffic traps"
        assert prods["P1004"]["quadrant"] == "Hidden gems"
        assert prods["P1003"]["quadrant"] == "Dogs"

        # Pareto ABC classes
        assert prods["P1001"]["abc_class"] == "A"
        assert sum(pi["abc_summary"][c]["count"] for c in ["A", "B", "C"]) == len(prods)
        assert abs(sum(pi["abc_summary"][c]["revenue_share_pct"] for c in ["A", "B", "C"]) - 100.0) <= 0.1

        # Price bands per category
        elec_bands = {b["band"] for b in pi["price_bands"] if b["category"] == "Electronics"}
        assert elec_bands == {"Budget", "Mid", "Premium"}


class TestPairsCustomersTimeQualityRecommendations:
    def test_pairs_support_confidence_lift(self, synthetic_tsv_dir):
        res = insights.build_all_insights(synthetic_tsv_dir, min_support=0.01)
        fbt = res["frequently_bought_together"]
        assert len(fbt["pairs"]) == 1
        p = fbt["pairs"][0]
        assert p["pair"] == "P1001|P1005"
        assert p["lift"] > 1.0
        assert p["support"] == pytest.approx(0.10, abs=1e-4)
        assert p["confidence_a_to_b"] == pytest.approx(50.0, abs=0.1)

    def test_rfm_abandonment_device_gap_and_session_quality(self, synthetic_tsv_dir):
        res = insights.build_all_insights(synthetic_tsv_dir)
        cb = res["customer_behavior"]
        segs = {s["segment"]: s for s in cb["rfm"]["segments"]}
        assert segs["Champions"]["users"] == 1
        assert segs["Loyal"]["users"] == 1
        assert segs["At-risk"]["users"] == 1
        assert segs["One-time buyers"]["users"] == 1
        assert abs(sum(s["revenue_share_pct"] for s in segs.values()) - 100.0) <= 0.1

        assert cb["abandonment_hotspots"]["by_category"][0]["name"] == "Electronics"
        assert cb["device_gap"][0]["device"] == "Mobile"
        assert cb["session_quality"]["buyers"]["avg_duration_sec"] == 600.0
        assert cb["session_quality"]["non_buyers"]["avg_events_per_session"] == 5.0

    def test_time_location_quality_and_recommendations(self, synthetic_tsv_dir):
        res = insights.build_all_insights(synthetic_tsv_dir)
        tl = res["time_location"]
        assert tl["category_ist_peaks"][0]["peak_hour_ist"] == 20
        assert tl["best_category_per_city"][0]["top_revenue_category"] == "Electronics"
        assert len(tl["demand_forecast"]["top5_products"]) == 5
        assert "7-day" in tl["demand_forecast"]["method"]
        assert tl["demand_forecast"]["limitations"]

        qr = res["quality_risk"]
        assert qr["bot_sessions_excluded"] == 15
        assert any(h["hour_utc"] == 15 and h["anomaly_type"] == "spike" for h in qr["anomalous_hours"])

        recs = res["recommendations"]
        assert len(recs) >= 8
        assert [r["rank"] for r in recs] == list(range(1, len(recs) + 1))

    def test_fallback_demo_mode(self, tmp_path):
        res = insights.build_all_insights(str(tmp_path))
        assert res["source"] == "demo"
        assert len(res["recommendations"]) >= 8

    def test_runs_on_real_cluster_part_files(self):
        if not os.path.exists(os.path.join(ROOT_DIR, "part-00000")):
            pytest.skip("Cluster part-00000 not present")
        res = insights.build_all_insights(ROOT_DIR)
        assert res["source"] == "live"
        assert res["quality_risk"]["bot_sessions_excluded"] == 8436
        assert len(res["product_intelligence"]["products"]) == 50
        assert len(res["recommendations"]) >= 8
