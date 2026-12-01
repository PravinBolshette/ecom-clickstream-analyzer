"""
parity_check.py
───────────────
Compares root MapReduce Streaming output (with combiner) and 2-job session/co-purchase
outputs against an independent pandas groupby computation on the exact same CSV.
All metrics must match identically.
"""

import argparse
import os
import subprocess
import sys
from itertools import combinations

import pandas as pd


ROOT_DIR = os.path.dirname(os.path.abspath(__file__))


def _run_py(script_name, stdin_text):
    script_path = os.path.join(ROOT_DIR, script_name)
    res = subprocess.run(
        [sys.executable, script_path],
        input=stdin_text,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if res.returncode != 0:
        raise RuntimeError("{0} failed:\n{1}".format(script_name, res.stderr))
    return res.stdout, res.stderr


def _hadoop_sort_2fields(tsv_text):
    lines = [ln for ln in tsv_text.splitlines() if ln.strip()]
    lines.sort(key=lambda ln: tuple(ln.split("\t")[:2]))
    return "\n".join(lines) + ("\n" if lines else "")


def _hadoop_sort_1field(tsv_text):
    lines = [ln for ln in tsv_text.splitlines() if ln.strip()]
    lines.sort(key=lambda ln: ln.split("\t", 1)[0])
    return "\n".join(lines) + ("\n" if lines else "")


def run_mapreduce_pipeline(csv_path, use_combiner=True):
    with open(csv_path, "r", encoding="utf-8") as f:
        csv_text = f.read()

    # Job 1: Event-level metrics (mapper.py -> [combiner reducer.py] -> sort -> reducer.py)
    m_out, m_err = _run_py("mapper.py", csv_text)
    if use_combiner:
        c_sorted = _hadoop_sort_2fields(m_out)
        c_out, _ = _run_py("reducer.py", c_sorted)
        r_in = _hadoop_sort_2fields(c_out)
    else:
        r_in = _hadoop_sort_2fields(m_out)
    job1_out, _ = _run_py("reducer.py", r_in)

    # Job 2A: Sessionizer
    sm_out, sm_err = _run_py("session_mapper.py", csv_text)
    sr_out, _ = _run_py("session_reducer.py", _hadoop_sort_1field(sm_out))

    # Job 2B: Session aggregator + bot filter + RFM
    sam_out, _ = _run_py("session_agg_mapper.py", sr_out)
    sar_combined, _ = _run_py("session_agg_reducer.py", _hadoop_sort_2fields(sam_out))
    job2_out, _ = _run_py("session_agg_reducer.py", _hadoop_sort_2fields(sar_combined))

    # Job 3: Co-purchase pairs
    cm_out, _ = _run_py("copurchase_mapper.py", sr_out)
    cr_combined, _ = _run_py("reducer.py", _hadoop_sort_2fields(cm_out))
    job3_out, _ = _run_py("reducer.py", _hadoop_sort_2fields(cr_combined))

    return {
        "job1": _parse_tsv(job1_out),
        "job2": _parse_tsv(job2_out),
        "job3": _parse_tsv(job3_out),
        "mapper_stderr": m_err,
        "session_mapper_stderr": sm_err,
        "map_output_lines": len([l for l in m_out.splitlines() if l.strip()]),
        "combined_output_lines": len([l for l in c_out.splitlines() if l.strip()]) if use_combiner else None,
    }


def _parse_tsv(tsv_text):
    out = {}
    for ln in tsv_text.splitlines():
        ln = ln.strip()
        if not ln:
            continue
        parts = ln.split("\t")
        if len(parts) != 3:
            continue
        metric, key, val_s = parts
        val = float(val_s) if ("." in val_s or metric.endswith("REVENUE")) else int(val_s)
        out[(metric, key)] = val
    return out


def compute_pandas_parity(csv_path):
    df = pd.read_csv(csv_path, dtype={"price": float})
    ts = pd.to_datetime(df["timestamp"], utc=True)
    df["hh_utc"] = ts.dt.strftime("%H")
    df["date_str"] = ts.dt.strftime("%Y-%m-%d")
    ist_ts = ts + pd.Timedelta(minutes=330)
    df["hh_ist"] = ist_ts.dt.strftime("%H")
    df["epoch"] = (ts - pd.Timestamp("1970-01-01", tz="UTC")).dt.total_seconds().astype("int64")

    j1 = {}
    for k, v in df["action"].value_counts().items():
        j1[("FUNNEL", k)] = int(v)
    for k, v in df["hh_utc"].value_counts().items():
        j1[("HOURLY", k)] = int(v)
    for k, v in df["date_str"].value_counts().items():
        j1[("DAY_EVENTS", k)] = int(v)

    pur = df[df["action"] == "PURCHASE"]
    views = df[df["action"] == "VIEW"]
    carts = df[df["action"] == "ADD_TO_CART"]

    for k, v in pur["hh_utc"].value_counts().items():
        j1[("HOURLY_PURCHASE", k)] = int(v)
    for k, v in pur["date_str"].value_counts().items():
        j1[("DAY_PURCHASE", k)] = int(v)

    for k, v in views["product_id"].value_counts().items():
        j1[("PROD_VIEW", k)] = int(v)
    for (pid, cat, pr), v in views.groupby(["product_id", "category", "price"]).size().items():
        j1[("PROD_META", f"{pid}|{cat}|{pr:.2f}")] = int(v)
    for k, v in carts["product_id"].value_counts().items():
        j1[("PROD_CART", k)] = int(v)
    for k, v in pur["product_id"].value_counts().items():
        j1[("PROD_PURCHASE", k)] = int(v)
    for k, v in pur.groupby("product_id")["price"].sum().items():
        j1[("PROD_REVENUE", k)] = round(float(v), 2)
    for (pid, d), v in pur.groupby(["product_id", "date_str"]).size().items():
        j1[("PROD_DAY_PURCHASE", f"{pid}|{d}")] = int(v)

    for (cat, h), v in df.groupby(["category", "hh_ist"]).size().items():
        j1[("CAT_IST_HOUR", f"{cat}|{h}")] = int(v)
    for k, v in views["category"].value_counts().items():
        j1[("CAT_VIEW", k)] = int(v)
    for k, v in carts["category"].value_counts().items():
        j1[("CAT_CART", k)] = int(v)
    for k, v in pur["category"].value_counts().items():
        j1[("CAT_PURCHASE", k)] = int(v)
    for k, v in pur.groupby("category")["price"].sum().items():
        j1[("CAT_REVENUE", k)] = round(float(v), 2)

    for k, v in views["device"].value_counts().items():
        j1[("DEVICE_VIEW", k)] = int(v)
    for k, v in carts["device"].value_counts().items():
        j1[("DEVICE_CART", k)] = int(v)
    for k, v in pur["device"].value_counts().items():
        j1[("DEVICE_PURCHASE", k)] = int(v)

    for (loc, h), v in df.groupby(["location", "hh_ist"]).size().items():
        j1[("LOC_IST_HOUR", f"{loc}|{h}")] = int(v)
    for k, v in views["location"].value_counts().items():
        j1[("LOC_VIEW", k)] = int(v)
    for (loc, cat), v in views.groupby(["location", "category"]).size().items():
        j1[("LOC_CAT_VIEW", f"{loc}|{cat}")] = int(v)
    for k, v in carts["location"].value_counts().items():
        j1[("LOC_CART", k)] = int(v)
    for k, v in pur["location"].value_counts().items():
        j1[("LOC_PURCHASE", k)] = int(v)
    for (loc, cat), v in pur.groupby(["location", "category"]).size().items():
        j1[("LOC_CAT_PURCHASE", f"{loc}|{cat}")] = int(v)
    for (loc, cat), v in pur.groupby(["location", "category"])["price"].sum().items():
        j1[("LOC_CAT_REVENUE", f"{loc}|{cat}")] = round(float(v), 2)

    # Session & Bot & Co-purchase parity
    j2 = {}
    j3 = {}
    for sid, grp in df.groupby("session_id"):
        ev_cnt = len(grp)
        dur = int(grp["epoch"].max() - grp["epoch"].min())
        rate = ev_cnt / max(dur / 60.0, 1.0 / 60.0)
        is_bot = ev_cnt >= 20 and rate > 12.0
        if is_bot:
            j2[("BOT_FILTER", "SESSIONS_EXCLUDED")] = j2.get(("BOT_FILTER", "SESSIONS_EXCLUDED"), 0) + 1
            j2[("BOT_FILTER", "EVENTS_EXCLUDED")] = j2.get(("BOT_FILTER", "EVENTS_EXCLUDED"), 0) + ev_cnt
            continue

        j2[("SESSION_TOTAL", "VALID")] = j2.get(("SESSION_TOTAL", "VALID"), 0) + 1
        acts = set(grp["action"])
        for stg in ["SEARCH", "VIEW", "ADD_TO_CART", "PURCHASE"]:
            if stg in acts:
                j2[("SESSION_FUNNEL", stg)] = j2.get(("SESSION_FUNNEL", stg), 0) + 1

        has_p = "PURCHASE" in acts
        has_c = "ADD_TO_CART" in acts
        uid = grp["user_id"].iloc[0]
        dev = grp["device"].iloc[0]
        loc = grp["location"].iloc[0]
        last_day = int(grp.loc[grp["epoch"].idxmax(), "date_str"].replace("-", ""))
        rev = float(grp.loc[grp["action"] == "PURCHASE", "price"].sum())

        prefix = "BUYER" if has_p else "NONBUYER"
        j2[("SESSION_QUALITY", f"{prefix}_SESSIONS")] = j2.get(("SESSION_QUALITY", f"{prefix}_SESSIONS"), 0) + 1
        j2[("SESSION_QUALITY", f"{prefix}_DURATION_SUM")] = j2.get(("SESSION_QUALITY", f"{prefix}_DURATION_SUM"), 0) + dur
        j2[("SESSION_QUALITY", f"{prefix}_EVENTS_SUM")] = j2.get(("SESSION_QUALITY", f"{prefix}_EVENTS_SUM"), 0) + ev_cnt

        if has_c:
            j2[("SESSION_DEVICE_CARTED", dev)] = j2.get(("SESSION_DEVICE_CARTED", dev), 0) + 1
            j2[("SESSION_LOC_CARTED", loc)] = j2.get(("SESSION_LOC_CARTED", loc), 0) + 1
            if not has_p:
                j2[("SESSION_DEVICE_ABANDONED", dev)] = j2.get(("SESSION_DEVICE_ABANDONED", dev), 0) + 1
                j2[("SESSION_LOC_ABANDONED", loc)] = j2.get(("SESSION_LOC_ABANDONED", loc), 0) + 1
            cats_c = set(grp.loc[grp["action"] == "ADD_TO_CART", "category"])
            cats_p = set(grp.loc[grp["action"] == "PURCHASE", "category"])
            for c in cats_c:
                j2[("SESSION_CAT_CARTED", c)] = j2.get(("SESSION_CAT_CARTED", c), 0) + 1
                if c not in cats_p:
                    j2[("SESSION_CAT_ABANDONED", c)] = j2.get(("SESSION_CAT_ABANDONED", c), 0) + 1

        j2[("USER_SESSIONS", uid)] = j2.get(("USER_SESSIONS", uid), 0) + 1
        prev_d = j2.get(("USER_LAST_DAY", uid), 0)
        if last_day > prev_d:
            j2[("USER_LAST_DAY", uid)] = last_day
        if has_p:
            j2[("USER_ORDERS", uid)] = j2.get(("USER_ORDERS", uid), 0) + 1
            j2[("USER_REVENUE", uid)] = round(j2.get(("USER_REVENUE", uid), 0.0) + rev, 2)

        basket = sorted(set(grp.loc[grp["action"].isin(["ADD_TO_CART", "PURCHASE"]), "product_id"]))
        if basket:
            j3[("PAIR_BASKETS", "TOTAL")] = j3.get(("PAIR_BASKETS", "TOTAL"), 0) + 1
            for p in basket:
                j3[("PAIR_ITEM", p)] = j3.get(("PAIR_ITEM", p), 0) + 1
            for a, b in combinations(basket, 2):
                j3[("PAIR", f"{a}|{b}")] = j3.get(("PAIR", f"{a}|{b}"), 0) + 1

    return j1, j2, j3


def verify_parity(csv_path):
    mr = run_mapreduce_pipeline(csv_path, use_combiner=True)
    pd_j1, pd_j2, pd_j3 = compute_pandas_parity(csv_path)

    # Compare Job 1 exactly
    assert set(mr["job1"].keys()) == set(pd_j1.keys()), (
        "Job1 key mismatch: extra={0}, missing={1}".format(
            set(mr["job1"].keys()) - set(pd_j1.keys()),
            set(pd_j1.keys()) - set(mr["job1"].keys()),
        )
    )
    for k, expected in pd_j1.items():
        actual = mr["job1"][k]
        if isinstance(expected, float):
            assert abs(actual - expected) <= 0.02, f"Job1 float mismatch {k}: {actual} vs {expected}"
        else:
            assert actual == expected, f"Job1 int mismatch {k}: {actual} vs {expected}"

    # Compare Job 2 core keys (ignoring BOT_ADJ_* auxiliary keys)
    mr_j2_core = {k: v for k, v in mr["job2"].items() if not k[0].startswith("BOT_ADJ_")}
    assert set(mr_j2_core.keys()) == set(pd_j2.keys()), (
        "Job2 key mismatch: extra={0}, missing={1}".format(
            set(mr_j2_core.keys()) - set(pd_j2.keys()),
            set(pd_j2.keys()) - set(mr_j2_core.keys()),
        )
    )
    for k, expected in pd_j2.items():
        actual = mr_j2_core[k]
        if isinstance(expected, float):
            assert abs(actual - expected) <= 0.02, f"Job2 float mismatch {k}: {actual} vs {expected}"
        else:
            assert actual == expected, f"Job2 int mismatch {k}: {actual} vs {expected}"

    # Compare Job 3 co-purchase pairs
    assert mr["job3"] == pd_j3, "Job3 co-purchase mismatch"

    return {
        "job1_keys": len(pd_j1),
        "job2_keys": len(pd_j2),
        "job3_keys": len(pd_j3),
        "map_output_lines": mr["map_output_lines"],
        "combined_output_lines": mr["combined_output_lines"],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Verify MapReduce vs pandas groupby parity.")
    parser.add_argument("--csv", required=True, help="Path to clickstream CSV")
    args = parser.parse_args()
    summary = verify_parity(args.csv)
    print("PARITY PASS:", summary)
