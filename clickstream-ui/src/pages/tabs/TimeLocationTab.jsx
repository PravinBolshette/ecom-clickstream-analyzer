import React, { useEffect, useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine
} from 'recharts';
import { fetchInsightsTimeLocation, fetchInsightsQuality } from '../../services/api.js';
import SourceBadge from '../../components/SourceBadge.jsx';
import LoadingSkeleton from '../../components/LoadingSkeleton.jsx';
import ErrorState from '../../components/ErrorState.jsx';
import TiltCard from '../../components/TiltCard.jsx';

const fmt = (n) => Math.round(n || 0).toLocaleString('en-IN');
const fmtUSD = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function TimeLocationTab() {
  const [tl, setTl] = useState(null);
  const [qual, setQual] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    Promise.all([fetchInsightsTimeLocation(), fetchInsightsQuality()])
      .then(([tlRes, qRes]) => {
        if (!ignore) {
          setTl(tlRes);
          setQual(qRes);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!ignore) {
          setError(err.message || 'Failed to load Time & Location analytics');
          setLoading(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="tab-pane" role="tabpanel" id="tab-time-location">
        <LoadingSkeleton height={360} lines={6} />
      </div>
    );
  }
  if (error || !tl || !qual) {
    return (
      <div className="tab-pane" role="tabpanel" id="tab-time-location">
        <ErrorState message={error} onRetry={() => window.location.reload()} />
      </div>
    );
  }

  const src = tl.source || 'demo';
  const forecast = tl.demand_forecast || { top5_products: [] };

  return (
    <div className="tab-pane" role="tabpanel" id="tab-time-location">
      <div className="tab-header flex-between">
        <div>
          <h2>Time, Location, Forecasting & Quality Risk</h2>
          <p className="sub">
            IST peak hours by category/city, winning category per metro, 7-day moving average demand forecast, 2σ hourly anomaly detection, and bot filtering.
          </p>
        </div>
        <SourceBadge source={src} />
      </div>

      {/* Quality & Risk KPI Strip */}
      <div className="kpis-grid">
        <TiltCard maxTilt={8} className="kpi-card-panel">
          <div className="kpi-card-head">
            <span className="kpi-title">Bot Sessions Excluded</span>
            <SourceBadge source={qual.source || src} />
          </div>
          <b className="kpi-metric-val">{fmt(qual.bot_sessions_excluded)}</b>
          <span className="kpi-meta-sub">{qual.bot_session_pct}% of sessions ({fmt(qual.bot_events_excluded)} events)</span>
          <small className="kpi-def-help">Metric definition: Sessions with ≥20 events and &gt;12 events/min excluded from business KPIs.</small>
        </TiltCard>

        <TiltCard maxTilt={8} className="kpi-card-panel">
          <div className="kpi-card-head">
            <span className="kpi-title">Hourly Mean ± 2σ Band</span>
            <SourceBadge source={qual.source || src} />
          </div>
          <b className="kpi-metric-val">{fmt(qual.hourly_mean)}</b>
          <span className="kpi-meta-sub">σ={fmt(qual.hourly_stdev)} · Upper 2σ={fmt(qual.threshold_upper)}</span>
          <small className="kpi-def-help">Metric definition: Hours exceeding mean ± 2 standard deviations are flagged as anomalies.</small>
        </TiltCard>

        <TiltCard maxTilt={8} className="kpi-card-panel">
          <div className="kpi-card-head">
            <span className="kpi-title">2σ Anomalous Hours</span>
            <SourceBadge source={qual.source || src} />
          </div>
          <b className="kpi-metric-val">{qual.anomalous_hours?.length || 0}</b>
          <span className="kpi-meta-sub">
            {qual.anomalous_hours?.length ? qual.anomalous_hours.map((h) => h.label_ist).join(', ') : 'All 24h within ±2σ'}
          </span>
          <small className="kpi-def-help">Metric definition: Count of hourly buckets where |z-score| &gt; 2.0.</small>
        </TiltCard>
      </div>

      {/* 24-Hour Curve with 2-Sigma Threshold */}
      <TiltCard maxTilt={3} className="panel wide">
        <div className="panel-title-row">
          <div>
            <h3>24-Hour Traffic Quality & ±2σ Anomaly Threshold</h3>
            <p className="sub">Metric definition: Bot-filtered hourly event curve plotted against the μ + 2σ ceiling ({fmt(qual.threshold_upper)}).</p>
          </div>
          <SourceBadge source={qual.source || src} />
        </div>
        <div className="chart" style={{ height: '300px', width: '100%' }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={qual.hourly_series || []}>
              <XAxis dataKey="hour_utc" tickFormatter={(h) => `${h}h`} tick={{ fill: 'var(--muted)' }} />
              <YAxis tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} tick={{ fill: 'var(--muted)' }} />
              <Tooltip formatter={(v) => [fmt(v), 'Events']} labelFormatter={(h) => `${String(h).padStart(2, '0')}:00 UTC`} />
              <ReferenceLine y={qual.threshold_upper} stroke="#ef4444" strokeDasharray="4 4" label="μ+2σ" />
              <Area type="monotone" dataKey="events" stroke="#38bdf8" fill="rgba(56, 189, 248, 0.25)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </TiltCard>

      {/* IST Peaks & Best Category per City */}
      <div className="behavior-grid">
        <div className="panel">
          <div className="panel-title-row">
            <div>
              <h3>IST Peak Hours by Category & City</h3>
              <p className="sub">Metric definition: Hour in IST (UTC+05:30) with peak bot-filtered click volume.</p>
            </div>
            <SourceBadge source={src} />
          </div>
          <div className="table-wrapper">
            <table className="enterprise-table">
              <thead>
                <tr>
                  <th>Segment</th>
                  <th>Peak Hour (IST)</th>
                  <th className="text-right">Events</th>
                </tr>
              </thead>
              <tbody>
                {(tl.category_ist_peaks || []).map((c) => (
                  <tr key={c.category}>
                    <td>Category: {c.category}</td>
                    <td className="font-mono font-bold">{c.peak_hour_ist_label}</td>
                    <td className="text-right font-mono">{fmt(c.events)}</td>
                  </tr>
                ))}
                {(tl.city_ist_peaks || []).map((c) => (
                  <tr key={c.city}>
                    <td>City: {c.city}</td>
                    <td className="font-mono font-bold">{c.peak_hour_ist_label}</td>
                    <td className="text-right font-mono">{fmt(c.events)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-title-row">
            <div>
              <h3>Best Category per City</h3>
              <p className="sub">Metric definition: Leading category by total revenue and by conversion rate within each city.</p>
            </div>
            <SourceBadge source={src} />
          </div>
          <div className="table-wrapper">
            <table className="enterprise-table">
              <thead>
                <tr>
                  <th>City</th>
                  <th>Top Revenue Category</th>
                  <th className="text-right">Revenue</th>
                  <th>Top Conv Category</th>
                  <th className="text-right">Conv %</th>
                </tr>
              </thead>
              <tbody>
                {(tl.best_category_per_city || []).map((c) => (
                  <tr key={c.city}>
                    <td className="font-bold">{c.city}</td>
                    <td>{c.top_revenue_category}</td>
                    <td className="text-right font-mono">{fmtUSD(c.top_revenue)}</td>
                    <td>{c.top_conversion_category}</td>
                    <td className="text-right font-mono text-emerald font-bold">{c.top_conversion_rate.toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 7-Day Moving Average Next-Day Demand Forecast */}
      <div className="panel wide">
        <div className="panel-title-row">
          <div>
            <h3>Top 5 Products — Next-Day Demand Forecast</h3>
            <p className="sub">
              <strong>Method:</strong> {forecast.method} · <strong>Limits:</strong> {forecast.limitations}
            </p>
          </div>
          <SourceBadge source={src} />
        </div>
        <div className="table-wrapper">
          <table className="enterprise-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Category</th>
                <th className="text-right">7-Day Units</th>
                <th className="text-right">Min Day</th>
                <th className="text-right">Max Day</th>
                <th className="text-right">Next-Day Forecast (Units)</th>
              </tr>
            </thead>
            <tbody>
              {(forecast.top5_products || []).map((p) => (
                <tr key={p.product_id}>
                  <td className="font-mono font-bold">{p.product_id}</td>
                  <td>{p.category}</td>
                  <td className="text-right font-mono">{fmt(p.total_7d_units)}</td>
                  <td className="text-right font-mono">{fmt(p.min_daily_units)}</td>
                  <td className="text-right font-mono">{fmt(p.max_daily_units)}</td>
                  <td className="text-right font-mono text-emerald font-bold">{p.forecast_next_day_units} units/day</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
