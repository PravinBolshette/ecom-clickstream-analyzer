// ==============================================================================
//  clickstream-ui/server/sla_cost.js
//  SLA Rolling-Window Monitor & Cloud Cost Simulation Estimator (Unit V)
// ==============================================================================

import fs from 'fs';

export function percentileMs(values, p) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  const clamped = Math.max(0, Math.min(sorted.length - 1, idx));
  return Number(sorted[clamped].toFixed(2));
}

export function createSlaTracker(maxSamples = 2000) {
  const samples = [];
  return {
    record(status, durationMs, nowMs = Date.now()) {
      samples.push({ ts: nowMs, status: Number(status), durationMs: Number(durationMs) });
      if (samples.length > maxSamples) {
        samples.splice(0, samples.length - maxSamples);
      }
    },
    getSamples(windowSeconds = 3600, nowMs = Date.now()) {
      const cutoff = nowMs - windowSeconds * 1000;
      return samples.filter((s) => s.ts >= cutoff);
    },
    clear() {
      samples.length = 0;
    }
  };
}

export function parseBenchmarkCsv(csvText) {
  if (!csvText) return [];
  const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const header = lines[0].split(',').map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    if (cols.length < header.length) continue;
    const obj = {};
    header.forEach((h, idx) => {
      const v = cols[idx];
      obj[h] = h === 'config' ? v : Number(v);
    });
    rows.push(obj);
  }
  return rows;
}

export function computeSlaReport(samples, slaConfig, benchmarkRows = []) {
  const targets = slaConfig.targets || {
    availability_pct_min: 99.9,
    api_p95_ms_max: 200,
    batch_2m_seconds_max: 60
  };
  const minRequests = Number(slaConfig.min_sample_requests ?? 20);
  const windowSec = Number(slaConfig.rolling_window_seconds ?? 3600);

  const reqCount = samples.length;
  const error5xx = samples.filter((s) => s.status >= 500).length;
  const availabilityPct = reqCount > 0 ? Number((((reqCount - error5xx) / reqCount) * 100).toFixed(3)) : null;

  const durations = samples.map((s) => s.durationMs);
  const p50 = reqCount > 0 ? percentileMs(durations, 50) : null;
  const p95 = reqCount > 0 ? percentileMs(durations, 95) : null;
  const p99 = reqCount > 0 ? percentileMs(durations, 99) : null;

  const rows2m = benchmarkRows.filter((r) => Number(r.rows) === 2000000 && !Number.isNaN(r.elapsed_seconds));
  const latest2m = rows2m.length > 0 ? rows2m[rows2m.length - 1] : null;
  const latestBatchSec = latest2m ? Number(latest2m.elapsed_seconds) : null;

  const availMet = availabilityPct !== null && availabilityPct >= targets.availability_pct_min;
  const p95Met = p95 !== null && p95 < targets.api_p95_ms_max;
  const batchMet = latestBatchSec !== null && latestBatchSec < targets.batch_2m_seconds_max;

  let compliance = 'Insufficient data';
  if (reqCount >= minRequests && latestBatchSec !== null) {
    compliance = availMet && p95Met && batchMet ? 'Met' : 'Breached';
  }

  return {
    compliance,
    observed_window_seconds: windowSec,
    request_count: reqCount,
    min_sample_requests: minRequests,
    error_5xx_count: error5xx,
    availability_pct: availabilityPct,
    latency_ms: { p50, p95, p99 },
    latest_batch_2m_seconds: latestBatchSec,
    latest_batch_config: latest2m?.config || null,
    targets,
    target_checks: {
      availability_met: reqCount >= minRequests ? availMet : null,
      p95_latency_met: reqCount >= minRequests ? p95Met : null,
      batch_runtime_met: latestBatchSec !== null ? batchMet : null
    },
    note: slaConfig.note || 'Availability and latency figures are measured only over the observed rolling window.'
  };
}

export function computeCostEstimate(pricingConfig, benchmarkRows = [], datasetBytes = 172894881) {
  const hoursPerMonth = Number(pricingConfig.hours_per_month || 730);
  const dailyRuns = Number(pricingConfig.daily_runs_per_month || 30);
  const sizing = pricingConfig.cluster_sizing || {};
  const vmCount = Number(sizing.baseline_vm_count || 3);
  const diskPerDnGb = Number(sizing.provisioned_disk_gb_per_datanode || 50);

  // Use baseline 2DN+1NM 2M-row mean runtime if present, else latest 2M run
  const base2m = benchmarkRows.filter((r) => r.config === '2DN+1NM' && Number(r.rows) === 2000000);
  const scaled2m = benchmarkRows.filter((r) => r.config === '3DN+2NM' && Number(r.rows) === 2000000);
  const avg = (arr) => (arr.length ? arr.reduce((s, r) => s + Number(r.elapsed_seconds), 0) / arr.length : 60);

  const baselineSec = Number(avg(base2m).toFixed(2));
  const scaledSec = Number(avg(scaled2m).toFixed(2));
  const rawDatasetGb = datasetBytes / (1024 ** 3);

  const providers = {};
  for (const [key, prov] of Object.entries(pricingConfig.providers || {})) {
    const vmRate = Number(prov.vm_hourly_usd);
    const storageRate = Number(prov.storage_gb_month_usd);
    const clusterHourlyUsd = vmCount * vmRate;
    const costPerJobRun = clusterHourlyUsd * (baselineSec / 3600);
    const costPer1mRows = costPerJobRun / 2;
    const monthly24x7Usd = clusterHourlyUsd * hoursPerMonth;
    const monthlyOnDemandBatchUsd = costPerJobRun * dailyRuns;

    const provisionedStorageRepl2Monthly = (2 * diskPerDnGb) * storageRate;
    const provisionedStorageRepl3Monthly = (3 * diskPerDnGb) * storageRate;
    const rawDataRepl2Monthly = (rawDatasetGb * 2) * storageRate;
    const rawDataRepl3Monthly = (rawDatasetGb * 3) * storageRate;

    providers[key] = {
      label: prov.label,
      instance_type: prov.instance_type,
      region: prov.region,
      vm_count_modeled: vmCount,
      vm_hourly_usd: vmRate,
      cluster_hourly_usd: Number(clusterHourlyUsd.toFixed(4)),
      cost_per_2m_job_run_usd: Number(costPerJobRun.toFixed(6)),
      cost_per_1m_rows_usd: Number(costPer1mRows.toFixed(6)),
      monthly_24x7_usd: Number(monthly24x7Usd.toFixed(2)),
      monthly_on_demand_30runs_usd: Number(monthlyOnDemandBatchUsd.toFixed(4)),
      storage_gb_month_usd: storageRate,
      storage_status: prov.storage_status,
      storage_repl2_provisioned_monthly_usd: Number(provisionedStorageRepl2Monthly.toFixed(2)),
      storage_repl3_provisioned_monthly_usd: Number(provisionedStorageRepl3Monthly.toFixed(2)),
      storage_repl2_raw_monthly_usd: Number(rawDataRepl2Monthly.toFixed(4)),
      storage_repl3_raw_monthly_usd: Number(rawDataRepl3Monthly.toFixed(4)),
      source_url: prov.source_url,
      checked_date: prov.checked_date
    };
  }

  return {
    simulation: true,
    disclaimer: pricingConfig.simulation_disclaimer || 'Cost numbers are a simulation based on stated price assumptions.',
    checked_date: pricingConfig.checked_date,
    benchmark_basis: {
      baseline_config: '2DN+1NM',
      baseline_2m_mean_seconds: baselineSec,
      scaled_config: '3DN+2NM',
      scaled_2m_mean_seconds: scaledSec,
      raw_dataset_gb: Number(rawDatasetGb.toFixed(4))
    },
    local_docker_run: {
      cost_per_job_run_usd: 0,
      monthly_usd: 0,
      note: 'Local Docker execution incurs $0 cloud billing (uses local host hardware).'
    },
    providers
  };
}

export function readJsonSafe(filePaths, fallback) {
  for (const fp of filePaths) {
    try {
      if (fs.existsSync(fp)) {
        return JSON.parse(fs.readFileSync(fp, 'utf8'));
      }
    } catch {
      // continue
    }
  }
  return fallback;
}

export function readTextSafe(filePaths) {
  for (const fp of filePaths) {
    try {
      if (fs.existsSync(fp)) {
        return fs.readFileSync(fp, 'utf8');
      }
    } catch {
      // continue
    }
  }
  return '';
}
