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
          <h2>Time, Location &amp; Daily Trends</h2>
          <p className="sub">
            See when shoppers are most active in India (IST), which categories win in each city, next-day product demand, and bot traffic removed.
          </p>
        </div>
        <SourceBadge source={src} />
      </div>

      {/* Quality & Risk KPI Strip */}
      <div className="kpis-grid">
        <TiltCard maxTilt={8} className="kpi-card-panel">
          <div className="kpi-card-head">
            <span className="kpi-title">Bot Sessions Removed</span>
            <SourceBadge source={qual.source || src} />
          </div>
          <b className="kpi-metric-val">{fmt(qual.bot_sessions_excluded)}</b>
          <span className="kpi-meta-sub">{qual.bot_session_pct}% of sessions ({fmt(qual.bot_events_excluded)} events)</span>
          <small className="kpi-def-help">Automated scraper sessions are filtered out so numbers reflect real shoppers.</small>
        </TiltCard>

        <TiltCard maxTilt={8} className="kpi-card-panel">
          <div className="kpi-card-head">
            <span className="kpi-title">Average Hourly Traffic</span>
            <SourceBadge source={qual.source || src} />
          </div>
          <b className="kpi-metric-val">{fmt(qual.hourly_mean)}</b>
          <span className="kpi-meta-sub">High-traffic alert above {fmt(qual.threshold_upper)} events/hr</span>
          <small className="kpi-def-help">Typical number of real shopper clicks per hour across the day.</small>
        </TiltCard>

        <TiltCard maxTilt={8} className="kpi-card-panel">
          <div className="kpi-card-head">
            <span className="kpi-title">Unusual Traffic Spikes</span>
            <SourceBadge source={qual.source || src} />
          </div>
          <b className="kpi-metric-val">{qual.anomalous_hours?.length || 0}</b>
          <span className="kpi-meta-sub">
            {qual.anomalous_hours?.length ? qual.anomalous_hours.map((h) => h.label_ist).join(', ') : 'All 24 hours are within normal range'}
          </span>
          <small className="kpi-def-help">Hours where traffic jumped unusually high or dropped unusually low.</small>
        </TiltCard>
      </div>

      {/* 24-Hour Traffic Curve */}
      <TiltCard maxTilt={3} className="panel wide">
        <div className="panel-title-row">
          <div>
            <h3>24-Hour Shopper Traffic</h3>
            <p className="sub">Hourly shopper clicks (with bot traffic removed) compared against the high-traffic alert line ({fmt(qual.threshold_upper)}).</p>
          </div>
          <SourceBadge source={qual.source || src} />
        </div>
        <div className="chart" style={{ height: '300px', width: '100%' }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={qual.hourly_series || []}>
              <XAxis dataKey="hour_utc" tickFormatter={(h) => `${h}h`} tick={{ fill: 'var(--muted)' }} />
              <YAxis tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} tick={{ fill: 'var(--muted)' }} />
              <Tooltip formatter={(v) => [fmt(v), 'Events']} labelFormatter={(h) => `${String(h).padStart(2, '0')}:00 UTC`} />
              <ReferenceLine y={qual.threshold_upper} stroke="#ef4444" strokeDasharray="4 4" label="High Traffic Limit" />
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
