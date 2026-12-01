"""
test_mapreduce.py
─────────────────
Unit & parity tests for the root Hadoop Streaming scripts actually used on the cluster:
- mapper.py, reducer.py
- session_mapper.py, session_reducer.py, session_agg_mapper.py, session_agg_reducer.py
- copurchase_mapper.py
"""

import ast
import os
import subprocess
import sys

import pytest

ROOT_DIR = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, ROOT_DIR)

import generate_data
import parity_check

CLUSTER_SCRIPTS = [
    "mapper.py",
    "reducer.py",
    "session_mapper.py",
    "session_reducer.py",
    "session_agg_mapper.py",
    "session_agg_reducer.py",
    "copurchase_mapper.py",
]


def _run(script_name, stdin_data):
    res = subprocess.run(
        [sys.executable, os.path.join(ROOT_DIR, script_name)],
        input=stdin_data,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    assert res.returncode == 0, f"{script_name} failed:\n{res.stderr}"
    return res.stdout, res.stderr


class TestPython35AndLineEndings:
    @pytest.mark.parametrize("script", CLUSTER_SCRIPTS)
    def test_lf_line_endings(self, script):
        path = os.path.join(ROOT_DIR, script)
        with open(path, "rb") as f:
            raw = f.read()
        assert b"\r\n" not in raw, f"{script} contains CRLF line endings"

    @pytest.mark.parametrize("script", CLUSTER_SCRIPTS)
    def test_python35_compatibility_ast(self, script):
        path = os.path.join(ROOT_DIR, script)
        with open(path, "r", encoding="utf-8") as f:
            src = f.read()
        tree = ast.parse(src, filename=script)
        for node in ast.walk(tree):
            assert not isinstance(node, ast.JoinedStr), f"f-string found in {script}"
            assert not isinstance(node, ast.NamedExpr), f"walrus operator found in {script}"
            assert not isinstance(node, ast.AnnAssign), f"variable annotation found in {script}"
            if isinstance(node, ast.FunctionDef):
                assert node.returns is None, f"return annotation in {script}"
                for arg in node.args.args:
                    assert arg.annotation is None, f"arg annotation in {script}"


class TestMapperCountersAndCombiner:
    def test_hadoop_counters_no_silent_hour_fallback(self):
        bad_csv = "\n".join([
            "event_id,user_id,session_id,timestamp,action,product_id,category,price,device,location",
            "E1,U1,S1,not-a-timestamp,VIEW,P1001,Electronics,199.99,Mobile,Mumbai",
            "E2,U1,S1,2026-11-23T99:00:00Z,VIEW,P1001,Electronics,199.99,Mobile,Mumbai",
            "bad,row,too,short",
            "E3,U1,S1,2026-11-23T10:15:00Z,VIEW,P1001,Electronics,notprice,Mobile,Mumbai",
            "E4,U1,S1,2026-11-23T10:15:00Z,PURCHASE,P1001,Electronics,199.99,Desktop,Delhi",
        ]) + "\n"
        out, err = _run("mapper.py", bad_csv)
        assert err.count("reporter:counter:Clickstream,bad_timestamp,1") == 2
        assert err.count("reporter:counter:Clickstream,malformed_lines,1") == 2
        # Only E4 (hour 10 UTC) should appear; hour 00 must NOT appear via silent fallback
        lines = [l for l in out.splitlines() if l.strip()]
        assert all(not l.startswith("HOURLY\t00\t") for l in lines)
        assert "HOURLY\t10\t1" in lines
        assert "PROD_REVENUE\tP1001\t199.99" in lines

    def test_combiner_matches_direct_reducer(self, tmp_path):
        csv_path = str(tmp_path / "comb.csv")
        manifest_path = str(tmp_path / "m.json")
        generate_data.generate_clickstream_dataset(2500, csv_path, seed=7, manifest_file=manifest_path)

        res_with_comb = parity_check.run_mapreduce_pipeline(csv_path, use_combiner=True)
        res_no_comb = parity_check.run_mapreduce_pipeline(csv_path, use_combiner=False)
        assert res_with_comb["job1"] == res_no_comb["job1"]
        assert res_with_comb["combined_output_lines"] < res_with_comb["map_output_lines"]


class TestSessionFunnelBotsAndParity:
    def test_full_pandas_parity_and_bot_exclusion(self, tmp_path):
        csv_path = str(tmp_path / "parity.csv")
        manifest_path = str(tmp_path / "manifest.json")
        manifest = generate_data.generate_clickstream_dataset(
            num_rows=6000,
            output_file=csv_path,
            seed=99,
            manifest_file=manifest_path,
        )
        summary = parity_check.verify_parity(csv_path)
        assert summary["job1_keys"] > 50
        assert summary["job2_keys"] > 20
        assert summary["job3_keys"] > 0

        mr = parity_check.run_mapreduce_pipeline(csv_path, use_combiner=True)
        j2 = mr["job2"]
        bots_excluded = j2.get(("BOT_FILTER", "SESSIONS_EXCLUDED"), 0)
        valid_sessions = j2.get(("SESSION_TOTAL", "VALID"), 0)
        assert bots_excluded == manifest["sessions"]["bot"]
        assert valid_sessions == manifest["sessions"]["normal"]

        # Session funnel monotonicity & definition checks
        s_search = j2[("SESSION_FUNNEL", "SEARCH")]
        s_view = j2[("SESSION_FUNNEL", "VIEW")]
        s_cart = j2[("SESSION_FUNNEL", "ADD_TO_CART")]
        s_buy = j2[("SESSION_FUNNEL", "PURCHASE")]
        assert valid_sessions >= s_search >= s_view >= s_cart >= s_buy > 0
