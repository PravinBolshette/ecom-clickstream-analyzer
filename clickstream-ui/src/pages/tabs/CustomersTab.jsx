import React, { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer
} from 'recharts';
import { fetchInsightsCustomers } from '../../services/api.js';
import SourceBadge from '../../components/SourceBadge.jsx';
import LoadingSkeleton from '../../components/LoadingSkeleton.jsx';
import ErrorState from '../../components/ErrorState.jsx';
import TiltCard from '../../components/TiltCard.jsx';

const fmt = (n) => Math.round(n || 0).toLocaleString('en-IN');
const fmtUSD = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function CustomersTab() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    fetchInsightsCustomers()
      .then((res) => {
        if (!ignore) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!ignore) {
          setError(err.message || 'Failed to load Customer analytics');
          setLoading(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="tab-pane" role="tabpanel" id="tab-customers">
        <LoadingSkeleton height={360} lines={6} />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="tab-pane" role="tabpanel" id="tab-customers">
        <ErrorState message={error} onRetry={() => window.location.reload()} />
      </div>
    );
  }

  const src = data.source || 'demo';
  const rfm = data.rfm || { segments: [] };
  const hotspots = data.abandonment_hotspots || {};
  const deviceGap = data.device_gap || [];
  const sq = data.session_quality || { buyers: {}, non_buyers: {} };

  return (
    <div className="tab-pane" role="tabpanel" id="tab-customers">
      <div className="tab-header flex-between">
        <div>
          <h2>Customers, RFM & Session Behavior</h2>
          <p className="sub">
            RFM customer value segments, session-based cart abandonment hot spots, device traffic-to-conversion gap, and session quality.
          </p>
        </div>
        <SourceBadge source={src} />
      </div>

      {/* Session Quality & RFM Overview Cards */}
      <div className="kpis-grid">
        <TiltCard maxTilt={8} className="kpi-card-panel">
          <div className="kpi-card-head">
            <span className="kpi-title">Buyer Session Quality</span>
            <SourceBadge source={src} />
          </div>
          <b className="kpi-metric-val">{sq.buyers?.avg_events_per_session ?? 0} ev/sess</b>
          <span className="kpi-meta-sub">Avg duration: {sq.buyers?.avg_duration_sec ?? 0}s ({fmt(sq.buyers?.sessions)} sessions)</span>
          <small className="kpi-def-help">Metric definition: Mean events and duration across purchasing human sessions.</small>
        </TiltCard>

        <TiltCard maxTilt={8} className="kpi-card-panel">
          <div className="kpi-card-head">
            <span className="kpi-title">Non-Buyer Session Quality</span>
            <SourceBadge source={src} />
          </div>
          <b className="kpi-metric-val">{sq.non_buyers?.avg_events_per_session ?? 0} ev/sess</b>
          <span className="kpi-meta-sub">Avg duration: {sq.non_buyers?.avg_duration_sec ?? 0}s ({fmt(sq.non_buyers?.sessions)} sessions)</span>
          <small className="kpi-def-help">Metric definition: Mean events and duration across non-purchasing human sessions.</small>
        </TiltCard>

        <TiltCard maxTilt={8} className="kpi-card-panel">
          <div className="kpi-card-head">
            <span className="kpi-title">Active Buyers (RFM)</span>
            <SourceBadge source={src} />
          </div>
          <b className="kpi-metric-val">{fmt(rfm.total_buyers)}</b>
          <span className="kpi-meta-sub">{fmt(rfm.non_buying_users)} browsers · {fmtUSD(rfm.total_revenue)}</span>
          <small className="kpi-def-help">Metric definition: Buyers segmented by Recency, Frequency (orders), and Monetary revenue.</small>
        </TiltCard>
      </div>

      {/* RFM Segmentation & Device Gap Charts */}
      <div className="behavior-grid">
        <div className="panel">
          <div className="panel-title-row">
            <div>
              <h3>RFM Customer Segments</h3>
              <p className="sub">Metric definition: Champions (≥3 orders, recent), Loyal (≥2 orders), At-risk (1 order, older), One-time (1 order, recent).</p>
            </div>
            <SourceBadge source={src} />
          </div>
          <div className="table-wrapper">
            <table className="enterprise-table">
              <thead>
                <tr>
                  <th>Segment</th>
                  <th className="text-right">Users</th>
                  <th className="text-right">User %</th>
                  <th className="text-right">Revenue</th>
                  <th className="text-right">Rev Share %</th>
                </tr>
              </thead>
              <tbody>
                {rfm.segments.map((s) => (
                  <tr key={s.segment}>
                    <td className="font-bold">{s.segment}</td>
                    <td className="text-right font-mono">{fmt(s.users)}</td>
                    <td className="text-right font-mono">{s.user_share_pct.toFixed(1)}%</td>
                    <td className="text-right font-mono">{fmtUSD(s.revenue)}</td>
                    <td className="text-right font-mono text-emerald font-bold">{s.revenue_share_pct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-title-row">
            <div>
              <h3>Device Gap: Traffic Share vs. Conversion Share</h3>
              <p className="sub">Metric definition: Share Gap (pp) = Conversion Share % − Traffic Share %.</p>
            </div>
            <SourceBadge source={src} />
          </div>
          <div className="chart" style={{ height: '260px', width: '100%' }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={deviceGap}>
                <XAxis dataKey="device" tick={{ fill: 'var(--ink)' }} />
                <YAxis unit="%" tick={{ fill: 'var(--muted)' }} />
                <Tooltip formatter={(v) => `${v}%`} />
                <Legend />
                <Bar dataKey="traffic_share_pct" name="Traffic Share %" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="conversion_share_pct" name="Conversion Share %" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="device-stats-list mt-2">
            {deviceGap.map((d) => (
              <div key={d.device} className="device-stat-row">
                <span className="font-semibold">{d.device}</span>
                <span className="font-mono">
                  Conv {d.conversion_rate}% · Gap {d.share_gap_pp >= 0 ? `+${d.share_gap_pp}` : d.share_gap_pp} pp
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Session-Based Cart Abandonment Hot Spots */}
      <div className="panel wide">
        <div className="panel-title-row">
          <div>
            <h3>Session-Based Cart Abandonment Hot Spots</h3>
            <p className="sub">Metric definition: Abandonment Rate = carted sessions without purchase / total carted sessions per segment.</p>
          </div>
          <SourceBadge source={src} />
        </div>
        <div className="hotspots-three-col">
          {[
            { title: 'By Category', rows: hotspots.by_category || [] },
            { title: 'By Device', rows: hotspots.by_device || [] },
            { title: 'By City', rows: hotspots.by_city || [] }
          ].map((blk) => (
            <div key={blk.title} className="hotspot-card">
              <h4>{blk.title}</h4>
              <table className="enterprise-table">
                <thead>
                  <tr>
                    <th>Segment</th>
                    <th className="text-right">Abandoned</th>
                    <th className="text-right">Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {blk.rows.map((r) => (
                    <tr key={r.name}>
                      <td>{r.name}</td>
                      <td className="text-right font-mono">{fmt(r.abandoned_sessions)}</td>
                      <td className="text-right font-mono text-amber font-bold">{r.abandonment_rate.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
