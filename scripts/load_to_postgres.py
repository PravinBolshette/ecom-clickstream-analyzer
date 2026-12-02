#!/usr/bin/env python3
"""
scripts/load_to_postgres.py
Idempotent ETL loader pushing Hadoop MapReduce part-* metrics, manifest
provenance, and benchmark run timings into PostgreSQL (local private-data-tier
or external managed PaaS DB such as Neon / Supabase with ?sslmode=require).
"""

from __future__ import annotations

import argparse
import csv
import glob
import hashlib
import json
import os
import re
import sys
from pathlib import Path

import psycopg2
from psycopg2.extras import execute_values


def load_dotenv_file(env_path: Path) -> None:
    if not env_path.exists():
        return
    for raw in env_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def resolve_latest_benchmark_seconds(csv_path: Path, target_rows: int) -> float | None:
    if not csv_path.exists():
        return None
    latest = None
    with csv_path.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            try:
                if target_rows and int(float(row.get("rows", 0))) != target_rows:
                    continue
                val = float(row["elapsed_seconds"])
                latest = val
            except (KeyError, TypeError, ValueError):
                continue
    return latest


def parse_part_files(part_paths: list[Path]) -> tuple[list[tuple[str, str, float]], str]:
    hasher = hashlib.sha256()
    seen: dict[tuple[str, str], float] = {}
    for path in sorted(part_paths):
        raw_bytes = path.read_bytes()
        hasher.update(raw_bytes)
        for line in raw_bytes.decode("utf-8", errors="replace").splitlines():
            if not line.strip():
                continue
            parts = line.split("\t")
            if len(parts) < 3:
                continue
            metric_type = parts[0].strip()
            key = parts[1].strip()
            try:
                val = float(parts[2].strip())
            except ValueError:
                continue
            seen[(metric_type, key)] = val
    rows = [(mt, k, v) for (mt, k), v in seen.items()]
    return rows, hasher.hexdigest()


def classify_recommendation(rec: dict) -> tuple[str, str, str | None]:
    category = str(rec.get("category", "General"))
    text = str(rec.get("text", ""))
    if category in ("Product Star", "Traffic Trap", "Hidden Gem"):
        rec_type = "MERCHANDISING"
        priority = "HIGH" if category in ("Product Star", "Traffic Trap") else "MEDIUM"
        match = re.search(r"\b(P\d+)\b", text)
        target = match.group(1) if match else None
    elif category in ("Pareto Revenue", "Cross-Sell Bundle"):
        rec_type = "MERCHANDISING" if category == "Pareto Revenue" else "COPURCHASE_BUNDLE"
        priority = "HIGH" if category == "Pareto Revenue" else "MEDIUM"
        if category == "Cross-Sell Bundle":
            match = re.search(r"\b(P\d+)\b.*\b(P\d+)\b", text)
            target = f"{match.group(1)}|{match.group(2)}" if match else None
        else:
            target = "Class A"
    elif category in ("Abandonment Hot Spot", "Device Gap", "Peak Capacity", "Traffic Anomaly", "Data Quality"):
        rec_type = "FUNNEL_OPTIMIZATION"
        priority = "HIGH" if category in ("Abandonment Hot Spot", "Device Gap") else "MEDIUM"
        if category == "Abandonment Hot Spot":
            target = text.split(" shows ", 1)[0].strip() or None
        elif category == "Device Gap":
            target = "Mobile"
        elif category == "Peak Capacity":
            target = text.split(" peaks ", 1)[0].strip() or None
        elif category == "Traffic Anomaly":
            target = "Hourly Traffic"
        else:
            target = "Sessions"
    elif category == "Customer Retention":
        rec_type = "RETENTION"
        priority = "HIGH"
        target = "At-risk"
    else:
        rec_type = "FUNNEL_OPTIMIZATION"
        priority = "MEDIUM"
        target = None
    return rec_type, priority, target


def generate_structured_recommendations(repo_root: Path, data_dir: Path) -> list[tuple[str, str, str | None, str, str, str | None]]:
    sys.path.insert(0, str(repo_root))
    from analytics.insights import build_all_insights

    insights = build_all_insights(str(data_dir))
    structured = []
    for rec in insights.get("recommendations", []):
        rec_type, priority, target = classify_recommendation(rec)
        category = str(rec.get("category", "Business Recommendation")).strip()
        title = f"{category}: {target}" if target else category
        action_text = str(rec.get("text", "")).strip()
        impact = rec.get("impact_score")
        expected_impact = f"Estimated impact score: {float(impact):,.2f}" if impact is not None else None
        structured.append((rec_type, priority, target, title, action_text, expected_impact))
    return structured


def main() -> int:
    repo_root = Path(__file__).resolve().parent.parent
    load_dotenv_file(repo_root / ".env")

    parser = argparse.ArgumentParser(description="Load Hadoop MapReduce part-* metrics into PostgreSQL.")
    parser.add_argument("--data-dir", default=str(repo_root), help="Directory containing part-*, clickstream_manifest.json, benchmark_results.csv")
    parser.add_argument("--database-url", default=os.environ.get("DATABASE_URL", ""), help="PostgreSQL connection string (supports ?sslmode=require)")
    parser.add_argument("--run-id", default="", help="Optional explicit run_id (defaults to deterministic sha256 prefix)")
    parser.add_argument("--source", default="hadoop-mapreduce", help="Run provenance label")
    parser.add_argument("--schema", default=str(repo_root / "database" / "schema.sql"), help="Path to SQL schema file")
    args = parser.parse_args()

    if not args.database_url:
        print("ERROR: DATABASE_URL is not set. Set it in .env or pass --database-url.", file=sys.stderr)
        return 2

    data_dir = Path(args.data_dir)
    manifest_path = data_dir / "clickstream_manifest.json"
    dataset_sha = "unknown"
    dataset_rows = 0
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        dataset_sha = str(manifest.get("sha256", "unknown"))
        dataset_rows = int(manifest.get("rows", 0))

    part_paths = [
        Path(p)
        for p in sorted(glob.glob(str(data_dir / "part-*")))
        if not p.endswith(".bak") and Path(p).is_file()
    ]
    if not part_paths:
        print(f"ERROR: No part-* files found in {data_dir}", file=sys.stderr)
        return 1

    metrics, parts_sha = parse_part_files(part_paths)
    run_id = args.run_id or f"{dataset_sha[:12]}-{parts_sha[:8]}"
    elapsed = resolve_latest_benchmark_seconds(data_dir / "benchmark_results.csv", dataset_rows)
    recommendations = generate_structured_recommendations(repo_root, data_dir)

    schema_sql = Path(args.schema).read_text(encoding="utf-8")

    conn = psycopg2.connect(args.database_url)
    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute(schema_sql)
                cur.execute(
                    """
                    INSERT INTO runs (run_id, dataset_sha256, rows, elapsed_seconds, source, loaded_at)
                    VALUES (%s, %s, %s, %s, %s, NOW())
                    ON CONFLICT (run_id) DO UPDATE SET
                        dataset_sha256 = EXCLUDED.dataset_sha256,
                        rows = EXCLUDED.rows,
                        elapsed_seconds = EXCLUDED.elapsed_seconds,
                        source = EXCLUDED.source,
                        loaded_at = NOW();
                    """,
                    (run_id, dataset_sha, dataset_rows, elapsed, args.source),
                )

                payload = [(run_id, mt, k, v) for (mt, k, v) in metrics]
                execute_values(
                    cur,
                    """
                    INSERT INTO curated_metrics (run_id, metric_type, key, value)
                    VALUES %s
                    ON CONFLICT (run_id, metric_type, key) DO UPDATE SET
                        value = EXCLUDED.value;
                    """,
                    payload,
                    page_size=5000,
                )

                recommendation_payload = [
                    (run_id, rec_type, priority, target, title, action_text, expected_impact)
                    for rec_type, priority, target, title, action_text, expected_impact in recommendations
                ]
                if recommendation_payload:
                    execute_values(
                        cur,
                        """
                        INSERT INTO recommendations
                            (run_id, rec_type, priority, target_entity, title, action_text, expected_impact)
                        VALUES %s
                        ON CONFLICT (run_id, rec_type, title) DO UPDATE SET
                            priority = EXCLUDED.priority,
                            target_entity = EXCLUDED.target_entity,
                            action_text = EXCLUDED.action_text,
                            expected_impact = EXCLUDED.expected_impact,
                            created_at = recommendations.created_at;
                        """,
                        recommendation_payload,
                        page_size=1000,
                    )

                cur.execute("SELECT COUNT(*) FROM runs;")
                total_runs = cur.fetchone()[0]
                cur.execute("SELECT COUNT(*) FROM curated_metrics WHERE run_id = %s;", (run_id,))
                run_metric_rows = cur.fetchone()[0]
                cur.execute("SELECT COUNT(*) FROM recommendations WHERE run_id = %s;", (run_id,))
                db_recommendations_count = cur.fetchone()[0]

        print(
            json.dumps(
                {
                    "ok": True,
                    "run_id": run_id,
                    "dataset_sha256": dataset_sha,
                    "dataset_rows": dataset_rows,
                    "elapsed_seconds": elapsed,
                    "part_files": [p.name for p in part_paths],
                    "metrics_upserted": len(metrics),
                    "recommendations_upserted": len(recommendations),
                    "db_recommendations_count": db_recommendations_count,
                    "db_runs_count": total_runs,
                    "db_run_metrics_count": run_metric_rows,
                },
                indent=2,
            )
        )
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
