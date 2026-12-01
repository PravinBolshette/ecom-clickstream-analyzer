import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlaTracker, computeSlaReport, computeCostEstimate, parseBenchmarkCsv } from './sla_cost.js';

const SLA_CFG = {
  rolling_window_seconds: 3600,
  min_sample_requests: 5,
  targets: { availability_pct_min: 99.9, api_p95_ms_max: 200, batch_2m_seconds_max: 60 }
};

const PRICING_CFG = {
  checked_date: '2026-12-01',
  hours_per_month: 730,
  daily_runs_per_month: 30,
  cluster_sizing: { baseline_vm_count: 3, provisioned_disk_gb_per_datanode: 50 },
  providers: {
    gcp: {
      label: 'GCP',
      instance_type: 'e2-standard-2',
      region: 'us-central1',
      vm_hourly_usd: 0.067,
      storage_gb_month_usd: 0.10,
      storage_status: 'ASSUMED',
      source_url: 'https://cloud.google.com/compute/vm-instance-pricing',
      checked_date: '2026-12-01'
    }
  }
};

test('SLA monitor returns Insufficient data, Met, and Breached accurately', () => {
  const tracker = createSlaTracker(100);
  const now = 1000000;
  tracker.record(200, 10, now);
  tracker.record(200, 20, now);

  const benchMet = [{ config: '3DN+2NM', rows: 2000000, elapsed_seconds: 50 }];
  const insuff = computeSlaReport(tracker.getSamples(3600, now), SLA_CFG, benchMet);
  assert.equal(insuff.compliance, 'Insufficient data');

  for (let i = 0; i < 4; i++) tracker.record(200, 30, now);
  const met = computeSlaReport(tracker.getSamples(3600, now), SLA_CFG, benchMet);
  assert.equal(met.compliance, 'Met');
  assert.equal(met.availability_pct, 100);
  assert.ok(met.latency_ms.p95 < 200);

  tracker.record(500, 250, now);
  const breached = computeSlaReport(tracker.getSamples(3600, now), SLA_CFG, benchMet);
  assert.equal(breached.compliance, 'Breached');
});

test('Cost estimator computes deterministic job, monthly, and replication 2 vs 3 costs', () => {
  const csv = [
    'config,run,elapsed_seconds,rows,file_size_bytes,block_count',
    '2DN+1NM,1,90,2000000,172894881,11',
    '3DN+2NM,1,50,2000000,172894881,11'
  ].join('\n');
  const rows = parseBenchmarkCsv(csv);
  const est = computeCostEstimate(PRICING_CFG, rows, 172894881);

  assert.equal(est.simulation, true);
  assert.equal(est.local_docker_run.cost_per_job_run_usd, 0);
  const gcp = est.providers.gcp;
  // 3 VMs * 0.067 = 0.201/hr. 90s = 0.025 hr -> 0.005025 per 2M job
  assert.equal(gcp.cluster_hourly_usd, 0.201);
  assert.equal(gcp.cost_per_2m_job_run_usd, 0.005025);
  assert.equal(gcp.cost_per_1m_rows_usd, 0.002513);
  assert.equal(gcp.monthly_24x7_usd, 146.73);
  assert.equal(gcp.storage_repl2_provisioned_monthly_usd, 10);
  assert.equal(gcp.storage_repl3_provisioned_monthly_usd, 15);
});
