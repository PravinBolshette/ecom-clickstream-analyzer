-- =============================================================================
-- database/schema.sql
-- Hybrid Cloud Curated SQL Tier (Phase 6 - Unit I/III PaaS / DBaaS Readiness)
-- Works on private-data-tier PostgreSQL 15+ and managed DBaaS (Neon/Supabase)
-- =============================================================================

CREATE TABLE IF NOT EXISTS runs (
    run_id TEXT PRIMARY KEY,
    dataset_sha256 TEXT NOT NULL,
    rows BIGINT NOT NULL,
    elapsed_seconds DOUBLE PRECISION,
    source TEXT NOT NULL DEFAULT 'hadoop-mapreduce',
    loaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS curated_metrics (
    run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
    metric_type TEXT NOT NULL,
    key TEXT NOT NULL,
    value DOUBLE PRECISION NOT NULL,
    PRIMARY KEY (run_id, metric_type, key)
);

CREATE INDEX IF NOT EXISTS idx_curated_metrics_type
    ON curated_metrics (metric_type);

CREATE TABLE IF NOT EXISTS recommendations (
    id SERIAL PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
    rec_type TEXT NOT NULL,
    priority TEXT NOT NULL,
    target_entity TEXT,
    title TEXT NOT NULL,
    action_text TEXT NOT NULL,
    expected_impact TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(run_id, rec_type, title)
);
