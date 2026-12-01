import React, { useEffect, useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceDot
} from 'recharts';
import { fetchSummary, fetchHourly, fetchFunnel } from '../../services/api.js';
import SourceBadge from '../../components/SourceBadge.jsx';
import LoadingSkeleton from '../../components/LoadingSkeleton.jsx';
import ErrorState from '../../components/ErrorState.jsx';
import TiltCard from '../../components/TiltCard.jsx';
import IsometricFunnel from '../../components/IsometricFunnel.jsx';

const fmt = (n) => Math.round(n || 0).toLocaleString('en-IN');

export default function OverviewTab() {
  const [summary, setSummary] = useState(null);
  const [hourlyData, setHourlyData] = useState(null);
  const [funnelData, setFunnelData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = () => {
    setLoading(true);
    setError(null);
    Promise.all([fetchSummary(), fetchHourly(), fetchFunnel()])
      .then(([sRes, hRes, fRes]) => {
        setSummary(sRes);
        setHourlyData(hRes);
        setFunnelData(fRes);
      })
      .catch((err) => {
        setError(err.message || 'Error communicating with analytics API');
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    let ignore = false;
    Promise.all([fetchSummary(), fetchHourly(), fetchFunnel()])
      .then(([sRes, hRes, fRes]) => {
        if (!ignore) {
          setSummary(sRes);
          setHourlyData(hRes);
          setFunnelData(fRes);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!ignore) {
          setError(err.message || 'Error communicating with analytics API');
          setLoading(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="tab-pane" role="tabpanel" id="tab-overview" aria-labelledby="tab-link-overview">
        <LoadingSkeleton height={320} lines={5} />
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="tab-pane" role="tabpanel" id="tab-overview" aria-labelledby="tab-link-overview">
        <ErrorState message={error} onRetry={loadData} />
      </div>
    );
  }

  const {
    totalEvents = 0,
    sessions = 0,
    views = 0,
    cartAdds = 0,
    purchases = 0,
    conversionRate = 0,
    cartAbandonmentRate = 0,
    eventConversionRate = 0,
    botSessionsExcluded = 0,
    peakHour = 15,
    peakEvents = 0,
    source = 'demo'
  } = summary;

  const peakHourStr = String(peakHour).padStart(2, '0');
  const scaleOutHour = String((peakHour - 1 + 24) % 24).padStart(2, '0');
  const totalSessions = funnelData?.totalSessions || sessions || 1;
  const funnel = funnelData?.stages || [
    { stage: 'SEARCH', count: 0 },
    { stage: 'VIEW', count: 0 },
    { stage: 'ADD_TO_CART', count: 0 },
    { stage: 'PURCHASE', count: 0 }
  ];
  const evLevel = funnelData?.eventLevel || { SEARCH: 0, VIEW: views, ADD_TO_CART: cartAdds, PURCHASE: purchases };

  return (
    <div className="tab-pane" role="tabpanel" id="tab-overview" aria-labelledby="tab-link-overview">
      {/* Tab Header with Badge */}
      <div className="tab-header flex-between">
        <div>
          <h2>E-Commerce Overview & Telemetry</h2>
          <p className="sub">
            Real-time aggregate telemetry processed via Hadoop Streaming across partitioned HDFS blocks.
          </p>
        </div>
        <SourceBadge source={source} />
      </div>

      {/* KPI Cards Row with Parallax TiltCard (+/-10deg), Live/Demo Badge & Metric Definitions */}
      <div className="kpis-grid" role="region" aria-label="Key Performance Indicators">
        <TiltCard maxTilt={10} className="kpi-card-panel kpi-events">
          <div className="kpi-card-head">
            <span className="kpi-title">Valid Sessions / Events</span>
            <SourceBadge source={source} />
          </div>
          <b className="kpi-metric-val">{fmt(totalSessions)}</b>
          <span className="kpi-meta-sub">{fmt(totalEvents)} events ({fmt(botSessionsExcluded)} bot sessions excluded)</span>
          <small className="kpi-def-help">Metric definition: Human sessions after excluding high-velocity bot sessions.</small>
        </TiltCard>

        <TiltCard maxTilt={10} className="kpi-card-panel kpi-conversion">
          <div className="kpi-card-head">
            <span className="kpi-title">Session Conversion Rate</span>
            <SourceBadge source={source} />
          </div>
          <b className="kpi-metric-val">{conversionRate.toFixed(2)}%</b>
          <span className="kpi-meta-sub">Event-level: {eventConversionRate.toFixed(2)}% ({fmt(purchases)} orders)</span>
          <small className="kpi-def-help">Metric definition: Purchasing sessions / total valid sessions.</small>
        </TiltCard>

        <TiltCard maxTilt={10} className="kpi-card-panel kpi-abandonment">
          <div className="kpi-card-head">
            <span className="kpi-title">Session Cart Abandonment</span>
            <SourceBadge source={source} />
          </div>
          <b className="kpi-metric-val">{cartAbandonmentRate.toFixed(2)}%</b>
          <span className="kpi-meta-sub">{fmt(funnel[2]?.dropOff || 0)} carted sessions dropped</span>
          <small className="kpi-def-help">Metric definition: Carted sessions without purchase / carted sessions.</small>
        </TiltCard>

        <TiltCard maxTilt={10} className="kpi-card-panel kpi-peak">
          <div className="kpi-card-head">
            <span className="kpi-title">Peak Traffic Window</span>
            <SourceBadge source={hourlyData?.source || source} />
          </div>
          <b className="kpi-metric-val">{peakHourStr}:00 UTC</b>
          <span className="kpi-meta-sub">{fmt(peakEvents)} human clicks in peak hour</span>
          <small className="kpi-def-help">Metric definition: Hour with highest bot-filtered event count.</small>
        </TiltCard>
      </div>

      {/* Scaling Recommendation Alert */}
      <div className="insight-card" role="region" aria-label="YARN Scaling Recommendation">
        <div className="insight-icon" aria-hidden="true">⚡</div>
        <p className="insight-text">
          Click volume crests at <strong>{peakHourStr}:00 UTC</strong> with <strong>{fmt(peakEvents)} events</strong>.
          Scale out YARN NodeManager containers before <strong>{scaleOutHour}:00 UTC</strong> to guarantee sub-second latency.
        </p>
      </div>

      {/* 24-Hour Traffic Line / Area Chart wrapped with subtle TiltCard (+/-4deg) */}
      <TiltCard maxTilt={4} className="panel wide">
        <div className="panel-title-row">
          <div>
            <h3>24-Hour Traffic Distribution</h3>
            <p className="sub">Hourly event volume calculated from ISO timestamps via Python mapper.</p>
          </div>
          <SourceBadge source={hourlyData?.source || 'hadoop'} />
        </div>

        <div className="chart" style={{ height: '340px', width: '100%', minHeight: '340px' }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={hourlyData?.hourly || []}
              margin={{ left: 14, right: 20, top: 16, bottom: 6 }}
            >
              <defs>
                <linearGradient id="trafficGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2a6f97" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#2a6f97" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="hour"
                tickLine={false}
                axisLine={false}
                tickFormatter={(h) => `${h}h`}
                interval={1}
                tick={{ fill: 'var(--muted)', fontSize: 12 }}
              />
              <YAxis
                width={56}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`}
                tick={{ fill: 'var(--muted)', fontSize: 12 }}
              />
              <Tooltip
                formatter={(v) => [fmt(v), 'Events']}
                labelFormatter={(h) => `${String(h).padStart(2, '0')}:00 UTC`}
                contentStyle={{
                  backgroundColor: 'rgba(15, 23, 42, 0.95)',
                  borderColor: 'rgba(255, 255, 255, 0.15)',
                  borderRadius: '10px',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                  color: '#ffffff'
                }}
              />
              <Area
                type="monotone"
                dataKey="events"
                name="Hourly Events"
                stroke="#38bdf8"
                strokeWidth={2.5}
                fill="url(#trafficGradient)"
              />
              <ReferenceDot
                x={peakHour}
                y={peakEvents}
                r={7}
                fill="#f59e0b"
                stroke="#ffffff"
                strokeWidth={2.5}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </TiltCard>

      {/* Pure-CSS Layered Isometric Funnel Section (Session-Based) */}
      <div className="panel wide">
        <div className="panel-title-row">
          <div>
            <h3>Session-Based Conversion Funnel (Ordered Stages)</h3>
            <p className="sub">
              Metric definition: Unique valid sessions reaching SEARCH → VIEW → ADD_TO_CART → PURCHASE.
            </p>
          </div>
          <SourceBadge source={funnelData?.source || source} />
        </div>

        <IsometricFunnel stages={funnel} totalEvents={totalSessions} />

        {/* 2D Pipeline summary cards */}
        <div className="funnel-pipeline-grid mt-4">
          {funnel.map((step, idx) => {
            const pctOfTotal = totalSessions > 0 ? (step.count / totalSessions) * 100 : 0;
            return (
              <div key={step.stage} className="funnel-step-box">
                <div className="funnel-step-header">
                  <span className="step-tag">STAGE {idx + 1}</span>
                  <span className="step-name">{step.stage}</span>
                </div>
                <div className="funnel-step-val">{fmt(step.count)}</div>
                <div className="funnel-step-pct">{pctOfTotal.toFixed(1)}% of valid sessions</div>

                {step.dropOff > 0 && (
                  <div className="funnel-drop-badge">
                    <span>- {fmt(step.dropOff)} dropped ({step.dropOffRate}%)</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="event-level-strip mt-3">
          <strong>Event-level counts (for reference):</strong> SEARCH {fmt(evLevel.SEARCH)} → VIEW {fmt(evLevel.VIEW)} → ADD_TO_CART {fmt(evLevel.ADD_TO_CART)} → PURCHASE {fmt(evLevel.PURCHASE)}
        </div>
      </div>
    </div>
  );
}
