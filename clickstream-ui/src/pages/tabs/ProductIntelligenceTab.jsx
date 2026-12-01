import React, { useEffect, useState, useMemo } from 'react';
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  ZAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  ReferenceLine
} from 'recharts';
import { fetchInsightsProducts, fetchInsightsPairs } from '../../services/api.js';
import SourceBadge from '../../components/SourceBadge.jsx';
import LoadingSkeleton from '../../components/LoadingSkeleton.jsx';
import ErrorState from '../../components/ErrorState.jsx';
import TiltCard from '../../components/TiltCard.jsx';

const fmt = (n) => Math.round(n || 0).toLocaleString('en-IN');
const fmtUSD = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const QUADRANT_COLORS = {
  Stars: '#10b981',
  'Hidden gems': '#38bdf8',
  'Traffic traps': '#f59e0b',
  Dogs: '#64748b'
};

export default function ProductIntelligenceTab() {
  const [data, setData] = useState(null);
  const [pairsData, setPairsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [categoryFilter, setCategoryFilter] = useState('All');
  const [quadrantFilter, setQuadrantFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [wRev, setWRev] = useState(50);
  const [wV2c, setWV2c] = useState(25);
  const [wC2p, setWC2p] = useState(25);
  const [minSupport, setMinSupport] = useState(0.00005);
  const [sortField, setSortField] = useState('product_score');
  const [sortAsc, setSortAsc] = useState(false);

  useEffect(() => {
    let ignore = false;
    Promise.all([
      fetchInsightsProducts({ wRev: wRev / 100, wV2c: wV2c / 100, wC2p: wC2p / 100 }),
      fetchInsightsPairs({ minSupport })
    ])
      .then(([pRes, pairRes]) => {
        if (!ignore) {
          setData(pRes);
          setPairsData(pairRes);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!ignore) {
          setError(err.message || 'Failed to load Product Intelligence');
          setLoading(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, [wRev, wV2c, wC2p, minSupport]);

  const filteredProducts = useMemo(() => {
    let list = data?.products || [];
    if (categoryFilter !== 'All') list = list.filter((p) => p.category === categoryFilter);
    if (quadrantFilter !== 'All') list = list.filter((p) => p.quadrant === quadrantFilter);
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((p) => p.product_id.toLowerCase().includes(q) || p.category.toLowerCase().includes(q));
    }
    return [...list].sort((a, b) => {
      const va = a[sortField];
      const vb = b[sortField];
      if (typeof va === 'string') return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
      return sortAsc ? (va || 0) - (vb || 0) : (vb || 0) - (va || 0);
    });
  }, [data, categoryFilter, quadrantFilter, searchQuery, sortField, sortAsc]);

  const handleSort = (field) => {
    if (sortField === field) setSortAsc(!sortAsc);
    else {
      setSortField(field);
      setSortAsc(field === 'revenue_rank' || field === 'unit_rank');
    }
  };

  if (loading && !data) {
    return (
      <div className="tab-pane" role="tabpanel" id="tab-product-intelligence">
        <LoadingSkeleton height={380} lines={7} />
      </div>
    );
  }
  if (error && !data) {
    return (
      <div className="tab-pane" role="tabpanel" id="tab-product-intelligence">
        <ErrorState message={error} onRetry={() => setWRev((v) => v)} />
      </div>
    );
  }

  const src = data?.source || 'demo';
  const thresholds = data?.thresholds || { median_views: 0, median_conversion_rate: 0 };
  const abc = data?.abc_summary || {};
  const quadCounts = data?.quadrant_counts || {};
  const priceBands = data?.price_bands || [];
  const pairs = pairsData?.pairs || [];

  return (
    <div className="tab-pane" role="tabpanel" id="tab-product-intelligence">
      <div className="tab-header flex-between">
        <div>
          <h2>Product Intelligence & Basket Affinity</h2>
          <p className="sub">
            Revenue vs. unit rankings, configurable 0–100 saleability score, median quadrants, Pareto ABC, price bands, and co-purchase lift.
          </p>
        </div>
        <SourceBadge source={src} />
      </div>

      {/* Pareto / ABC Summary KPI Cards */}
      <div className="kpis-grid">
        {['A', 'B', 'C'].map((cls) => (
          <TiltCard key={cls} maxTilt={8} className="kpi-card-panel">
            <div className="kpi-card-head">
              <span className="kpi-title">Pareto Class {cls}</span>
              <SourceBadge source={src} />
            </div>
            <b className="kpi-metric-val">{abc[cls]?.revenue_share_pct ?? 0}%</b>
            <span className="kpi-meta-sub">{abc[cls]?.count ?? 0} products ({fmtUSD(abc[cls]?.revenue)})</span>
            <small className="kpi-def-help">
              Metric definition: {cls === 'A' ? 'First 80% cumulative revenue' : cls === 'B' ? 'Next 15% (80–95%) revenue' : 'Remaining 5% tail revenue'}.
            </small>
          </TiltCard>
        ))}

        <TiltCard maxTilt={8} className="kpi-card-panel">
          <div className="kpi-card-head">
            <span className="kpi-title">Median Split Quadrants</span>
            <SourceBadge source={src} />
          </div>
          <b className="kpi-metric-val">{quadCounts.Stars || 0} Stars</b>
          <span className="kpi-meta-sub">
            {quadCounts['Hidden gems'] || 0} Gems · {quadCounts['Traffic traps'] || 0} Traps · {quadCounts.Dogs || 0} Dogs
          </span>
          <small className="kpi-def-help">
            Metric definition: Split at median views ({fmt(thresholds.median_views)}) and median conv ({thresholds.median_conversion_rate}%).
          </small>
        </TiltCard>
      </div>

      {/* Score Weight & Filter Controls */}
      <div className="panel wide product-controls-panel">
        <div className="panel-title-row">
          <div>
            <h3>Configurable Product Score Weights & Filters</h3>
            <p className="sub">Metric definition: Score (0–100) = normalized blend of revenue, view→cart rate, and cart→purchase rate. Top 10 = Highly saleable.</p>
          </div>
          <SourceBadge source={src} />
        </div>
        <div className="controls-grid">
          <div className="control-item">
            <label htmlFor="pi-cat">Category</label>
            <select id="pi-cat" className="styled-select" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              {['All', 'Electronics', 'Fashion', 'Home', 'Sports', 'Books'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="control-item">
            <label htmlFor="pi-quad">Quadrant</label>
            <select id="pi-quad" className="styled-select" value={quadrantFilter} onChange={(e) => setQuadrantFilter(e.target.value)}>
              {['All', 'Stars', 'Hidden gems', 'Traffic traps', 'Dogs'].map((q) => (
                <option key={q} value={q}>{q}</option>
              ))}
            </select>
          </div>
          <div className="control-item">
            <label htmlFor="pi-search">Search Product</label>
            <input id="pi-search" className="styled-input" type="text" placeholder="e.g. P1011" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
          </div>
          <div className="control-item">
            <label htmlFor="w-rev">Revenue Weight ({wRev})</label>
            <input id="w-rev" className="styled-slider" type="range" min="10" max="80" step="5" value={wRev} onChange={(e) => setWRev(Number(e.target.value))} />
          </div>
          <div className="control-item">
            <label htmlFor="w-v2c">View→Cart Weight ({wV2c})</label>
            <input id="w-v2c" className="styled-slider" type="range" min="5" max="60" step="5" value={wV2c} onChange={(e) => setWV2c(Number(e.target.value))} />
          </div>
          <div className="control-item">
            <label htmlFor="w-c2p">Cart→Buy Weight ({wC2p})</label>
            <input id="w-c2p" className="styled-slider" type="range" min="5" max="60" step="5" value={wC2p} onChange={(e) => setWC2p(Number(e.target.value))} />
          </div>
        </div>
      </div>

      {/* Quadrant Scatter Plot */}
      <TiltCard maxTilt={3} className="panel wide">
        <div className="panel-title-row">
          <div>
            <h3>Product Performance Quadrants (Median Split)</h3>
            <p className="sub">Metric definition: Stars (high views, high conv), Hidden gems (low views, high conv), Traffic traps (high views, low conv), Dogs (low/low).</p>
          </div>
          <SourceBadge source={src} />
        </div>
        <div className="chart" style={{ height: '340px', width: '100%' }}>
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 20, right: 24, bottom: 16, left: 14 }}>
              <XAxis type="number" dataKey="views" name="Views" tickFormatter={(v) => `${(v / 1000).toFixed(1)}k`} tick={{ fill: 'var(--muted)', fontSize: 12 }} />
              <YAxis type="number" dataKey="conversion_rate" name="Conversion %" unit="%" tick={{ fill: 'var(--muted)', fontSize: 12 }} />
              <ZAxis type="number" dataKey="revenue" range={[60, 420]} name="Revenue" />
              <ReferenceLine x={thresholds.median_views} stroke="#94a3b8" strokeDasharray="4 4" />
              <ReferenceLine y={thresholds.median_conversion_rate} stroke="#94a3b8" strokeDasharray="4 4" />
              <Tooltip
                content={({ payload }) => {
                  if (!payload || !payload.length) return null;
                  const d = payload[0].payload;
                  return (
                    <div className="custom-chart-tooltip">
                      <strong>{d.product_id}</strong> ({d.category}) — <b>{d.quadrant}</b>
                      <div>Views: <b>{fmt(d.views)}</b> · Units: <b>{fmt(d.units)}</b></div>
                      <div>Revenue: <b>{fmtUSD(d.revenue)}</b> · Conv: <b>{d.conversion_rate}%</b></div>
                      <div>Score: <b>{d.product_score}</b> {d.highly_saleable ? '· ★ Highly saleable' : ''}</div>
                    </div>
                  );
                }}
              />
              <Scatter data={filteredProducts}>
                {filteredProducts.map((entry) => (
                  <Cell key={entry.product_id} fill={QUADRANT_COLORS[entry.quadrant] || '#38bdf8'} />
                ))}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </TiltCard>

      {/* Revenue vs Unit Ranking + Score + Pareto Table */}
      <div className="panel wide">
        <div className="panel-title-row">
          <div>
            <h3>Side-by-Side Revenue vs. Unit Ranking & Score</h3>
            <p className="sub">Metric definition: Rank Δ = Unit Rank − Revenue Rank (positive means higher revenue rank than unit volume rank).</p>
          </div>
          <SourceBadge source={src} />
        </div>
        <div className="table-wrapper">
          <table className="enterprise-table">
            <thead>
              <tr>
                <th onClick={() => handleSort('product_id')} className="sortable-th">Product</th>
                <th>Category</th>
                <th>Band</th>
                <th onClick={() => handleSort('revenue_rank')} className="sortable-th text-right">Rev Rank</th>
                <th onClick={() => handleSort('unit_rank')} className="sortable-th text-right">Unit Rank</th>
                <th className="text-right">Rank Δ</th>
                <th onClick={() => handleSort('revenue')} className="sortable-th text-right">Revenue</th>
                <th onClick={() => handleSort('units')} className="sortable-th text-right">Units</th>
                <th onClick={() => handleSort('conversion_rate')} className="sortable-th text-right">Conv %</th>
                <th onClick={() => handleSort('product_score')} className="sortable-th text-right">Score</th>
                <th>ABC</th>
                <th>Quadrant</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map((p) => (
                <tr key={p.product_id}>
                  <td className="font-mono font-bold">
                    {p.product_id} {p.highly_saleable && <span className="pill-badge-saleable">Highly saleable</span>}
                  </td>
                  <td>{p.category}</td>
                  <td>{p.price_band}</td>
                  <td className="text-right font-mono">#{p.revenue_rank}</td>
                  <td className="text-right font-mono">#{p.unit_rank}</td>
                  <td className="text-right font-mono">{p.rank_delta >= 0 ? `+${p.rank_delta}` : p.rank_delta}</td>
                  <td className="text-right font-mono">{fmtUSD(p.revenue)}</td>
                  <td className="text-right font-mono">{fmt(p.units)}</td>
                  <td className="text-right font-mono">{p.conversion_rate.toFixed(2)}%</td>
                  <td className="text-right font-mono font-bold">{p.product_score.toFixed(1)}</td>
                  <td><span className={`abc-pill abc-${p.abc_class}`}>{p.abc_class}</span></td>
                  <td><span style={{ color: QUADRANT_COLORS[p.quadrant], fontWeight: 600 }}>{p.quadrant}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Price-Band Performance & Frequently Bought Together */}
      <div className="behavior-grid">
        <div className="panel">
          <div className="panel-title-row">
            <div>
              <h3>Price-Band Performance by Category</h3>
              <p className="sub">Metric definition: Products split into Budget, Mid, and Premium tertiles within each category.</p>
            </div>
            <SourceBadge source={src} />
          </div>
          <div className="table-wrapper">
            <table className="enterprise-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Band</th>
                  <th className="text-right">Price Range</th>
                  <th className="text-right">Revenue</th>
                  <th className="text-right">Conv %</th>
                </tr>
              </thead>
              <tbody>
                {priceBands.map((b) => (
                  <tr key={`${b.category}-${b.band}`}>
                    <td>{b.category}</td>
                    <td>{b.band}</td>
                    <td className="text-right font-mono">${b.min_price}–${b.max_price}</td>
                    <td className="text-right font-mono">{fmtUSD(b.revenue)}</td>
                    <td className="text-right font-mono">{b.conversion_rate.toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-title-row">
            <div>
              <h3>Frequently Bought Together (Lift &gt; 1)</h3>
              <p className="sub">Metric definition: Support = P(A∩B), Confidence = P(B|A), Lift = P(A∩B) / (P(A)·P(B)).</p>
            </div>
            <SourceBadge source={pairsData?.source || src} />
          </div>
          <div className="control-item mb-3">
            <label htmlFor="min-sup">Min Support: {minSupport}</label>
            <input id="min-sup" className="styled-slider" type="range" min="0.00001" max="0.001" step="0.00001" value={minSupport} onChange={(e) => setMinSupport(Number(e.target.value))} />
          </div>
          {pairs.length === 0 ? (
            <p className="sub">No pairs exceed lift &gt; 1.0 at minSupport={minSupport}.</p>
          ) : (
            <div className="table-wrapper">
              <table className="enterprise-table">
                <thead>
                  <tr>
                    <th>Pair</th>
                    <th className="text-right">Co-occur</th>
                    <th className="text-right">Support</th>
                    <th className="text-right">Max Conf %</th>
                    <th className="text-right">Lift</th>
                  </tr>
                </thead>
                <tbody>
                  {pairs.map((pr) => (
                    <tr key={pr.pair}>
                      <td className="font-mono font-bold">{pr.product_a} + {pr.product_b}</td>
                      <td className="text-right font-mono">{fmt(pr.co_occurrences)}</td>
                      <td className="text-right font-mono">{(pr.support * 100).toFixed(4)}%</td>
                      <td className="text-right font-mono">{pr.max_confidence.toFixed(2)}%</td>
                      <td className="text-right font-mono text-emerald font-bold">{pr.lift.toFixed(3)}x</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
