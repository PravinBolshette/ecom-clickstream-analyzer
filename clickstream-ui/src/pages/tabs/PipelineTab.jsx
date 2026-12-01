import { useEffect, useState } from 'react';
import { fetchPipeline, fetchHistory } from '../../services/api.js';
import LoadingSkeleton from '../../components/LoadingSkeleton.jsx';

const PIPELINE_NODES = [
  {
    id: 'generator',
    name: 'Data Generator',
    subtitle: 'generate_data.py',
    tag: 'Synthetic Ingestion',
    concept: 'Big Data Ingestion & Workload Synthesis',
    details:
      'Generates 2,000,000 synthetic clickstream events across 7 UTC days with Zipf product popularity, IST diurnal traffic curves, and strict Search -> View -> Cart -> Purchase session causality.',
    cloudConcept:
      'Simulates high-velocity enterprise clickstream workloads before loading into distributed storage.'
  },
  {
    id: 'hdfs',
    name: 'HDFS Data Lake',
    subtitle: 'namenode + datanodes',
    tag: 'Replication: 2',
    concept: 'Distributed Storage & Block Replication (Private IaaS)',
    details:
      'NameNode splits clickstream.csv into discrete 16 MB blocks (dfs.blocksize=16777216) and replicates blocks across datanode1 and datanode2 on private-data-tier (172.28.2.0/24).',
    cloudConcept:
      'Decouples raw immutable event logs from downstream compute and eliminates single-node storage bottlenecks.'
  },
  {
    id: 'yarn',
    name: 'YARN Batch Compute',
    subtitle: 'ResourceManager + NM',
    tag: 'Distributed Compute',
    concept: 'Resource Negotiation & Data Locality',
    details:
      'YARN schedules parallel Python 3.5 Hadoop Streaming MapReduce jobs (Job 1 KPIs + Session Job 2A/2B + Co-purchase Job 3) under explicit cgroup CPU/RAM resource limits.',
    cloudConcept:
      'Moves compute tasks to data blocks and shrinks 2M raw events down to curated <METRIC>\\t<KEY>\\t<VALUE> summaries.'
  },
  {
    id: 'postgres',
    name: 'Curated SQL Tier',
    subtitle: 'PostgreSQL / DBaaS',
    tag: 'PaaS / DBaaS Ready',
    concept: 'Hybrid Cloud Curated Warehousing (runs + curated_metrics)',
    details:
      'scripts/load_to_postgres.py upserts run provenance (dataset SHA-256, runtime, rows) and curated MapReduce metrics idempotently into PostgreSQL on private-data-tier or managed cloud DBaaS (?sslmode=require).',
    cloudConcept:
      'Bridges private Hadoop batch processing with durable SQL run history for longitudinal comparisons across runs.'
  },
  {
    id: 'api',
    name: 'JWT REST Gateway',
    subtitle: 'Express API (:4000)',
    tag: 'Public + Private Tier',
    concept: 'Dual-Homed Security Boundary & RBAC',
    details:
      'Containerized Express API bridges public-tier (172.28.1.10) and private-data-tier (172.28.2.40), enforcing JWT authentication, admin/analyst RBAC, SLA tracking, and cost simulation.',
    cloudConcept:
      'Bastion/API gateway pattern keeping Hadoop and PostgreSQL ports unreachable from public networks.'
  },
  {
    id: 'dashboard',
    name: 'Analytics Portal',
    subtitle: 'React 19 + Streamlit',
    tag: 'SaaS Presentation',
    concept: 'Cloud Observability & Business Intelligence UI',
    details:
      'Interactive analytics portal presenting executive funnel KPIs, product scoring, market-basket pairs, SLA health, cloud cost simulations, and SQL run history.',
    cloudConcept:
      'Delivers role-scoped SaaS consumption of Hadoop & PostgreSQL analytics over HTTPS/HTTP without cluster shell access.'
  }
];

export default function PipelineTab() {
  const [selectedNodeId, setSelectedNodeId] = useState('postgres');
  const [pipeline, setPipeline] = useState(null);
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadData = () => {
    setLoading(true);
    Promise.all([
      fetchPipeline().catch(() => null),
      fetchHistory().catch(() => null)
    ])
      .then(([pRes, hRes]) => {
        setPipeline(pRes);
        setHistory(hRes);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let ignore = false;
    Promise.all([
      fetchPipeline().catch(() => null),
      fetchHistory().catch(() => null)
    ])
      .then(([pRes, hRes]) => {
        if (!ignore) {
          setPipeline(pRes);
          setHistory(hRes);
          setLoading(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="tab-pane" role="tabpanel" id="tab-how-it-works" aria-labelledby="tab-link-pipeline">
        <LoadingSkeleton height={320} lines={6} />
      </div>
    );
  }

  const selectedNode = PIPELINE_NODES.find((n) => n.id === selectedNodeId) || PIPELINE_NODES[3];
  const runs = history?.runs || [];
  const latestRun = runs[0] || null;
  const previousRun = runs[1] || null;

  return (
    <div className="tab-pane" role="tabpanel" id="tab-how-it-works" aria-labelledby="tab-link-pipeline">
      <div className="tab-header flex-between">
        <div>
          <h2>Hybrid Cloud Data Pipeline &amp; SQL Run History</h2>
          <p className="sub">
            {pipeline?.topology ||
              'Private cloud compute (Docker/IaaS) + managed database (PaaS/DBaaS) + web analytics portal (SaaS)'}
          </p>
        </div>
        <button type="button" className="filter-pill-btn active" onClick={loadData}>
          Refresh SQL History
        </button>
      </div>

      {/* Live 4-Tier Hybrid Architecture Status */}
      {pipeline?.tiers && (
        <div className="cluster-metrics-bar">
          {pipeline.tiers.map((t) => (
            <div className="cluster-metric-item" key={t.stage}>
              <span>{t.stage}</span>
              <b style={{ fontSize: 13 }}>{t.status}</b>
              <small style={{ color: 'var(--muted)', fontSize: 11 }}>{t.tech}</small>
            </div>
          ))}
        </div>
      )}

      {/* Interactive 6-Stage Data Journey SVG */}
      <div className="panel wide pipeline-diagram-panel">
        <div className="diagram-container">
          <svg viewBox="0 0 1020 130" className="pipeline-svg" role="img" aria-label="Architecture Pipeline Map">
            <defs>
              <marker id="arrow-hybrid" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 8 5 L 0 9 z" fill="var(--view)" />
              </marker>
            </defs>

            {[
              [140, 190],
              [310, 360],
              [480, 530],
              [650, 700],
              [820, 870]
            ].map(([x1, x2], idx) => (
              <g key={idx}>
                <line x1={x1} y1="65" x2={x2} y2="65" stroke="var(--line-strong)" strokeWidth="2" />
                <line
                  x1={x1}
                  y1="65"
                  x2={x2}
                  y2="65"
                  stroke="var(--view)"
                  strokeWidth="2.5"
                  strokeDasharray="6 5"
                  className="connector-flow"
                  markerEnd="url(#arrow-hybrid)"
                />
              </g>
            ))}

            {PIPELINE_NODES.map((node, i) => {
              const x = 20 + i * 170;
              const isSelected = node.id === selectedNodeId;
              return (
                <g
                  key={node.id}
                  transform={`translate(${x}, 20)`}
                  className={`pipeline-node-g ${isSelected ? 'selected' : ''}`}
                  tabIndex={0}
                  role="button"
                  aria-pressed={isSelected}
                  aria-label={`${node.name}: ${node.subtitle}`}
                  onClick={() => setSelectedNodeId(node.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedNodeId(node.id);
                    }
                  }}
                >
                  <rect
                    width="120"
                    height="90"
                    rx="10"
                    className="node-rect"
                    fill={isSelected ? 'var(--panel-elevated)' : 'var(--panel)'}
                    stroke={isSelected ? 'var(--view)' : 'var(--line)'}
                    strokeWidth={isSelected ? '2.5' : '1.5'}
                  />
                  <rect x="8" y="8" width="104" height="18" rx="4" fill={isSelected ? 'var(--view-tint)' : 'var(--bg)'} />
                  <text x="60" y="21" textAnchor="middle" className="node-stage-num">
                    STEP {i + 1}
                  </text>
                  <text x="60" y="48" textAnchor="middle" className="node-title">
                    {node.name.length > 13 ? `${node.name.slice(0, 12)}…` : node.name}
                  </text>
                  <text x="60" y="66" textAnchor="middle" className="node-sub">
                    {node.subtitle.length > 15 ? `${node.subtitle.slice(0, 14)}…` : node.subtitle}
                  </text>
                  <circle cx="60" cy="80" r="4" fill={isSelected ? 'var(--view)' : 'var(--line-strong)'} />
                </g>
              );
            })}
          </svg>
        </div>

        <div className="stage-explanation-card">
          <div className="explanation-header">
            <span className="concept-pill">{selectedNode.concept}</span>
            <h3>{selectedNode.name}</h3>
            <span className="subtitle-code">({selectedNode.subtitle})</span>
          </div>
          <p className="explanation-body">{selectedNode.details}</p>
          <div className="cloud-concept-highlight">
            <strong>Cloud Computing Concept:</strong> {selectedNode.cloudConcept}
          </div>
        </div>
      </div>

      {/* Curated SQL Run History & Run-over-Run Comparison */}
      <div className="panel wide">
        <div className="panel-title-row">
          <div>
            <h3>Curated SQL Tier — Batch Run History (`/api/history`)</h3>
            <p className="sub">
              PostgreSQL persistence on <code>private-data-tier</code> (`172.28.2.30:5432`) or managed DBaaS (`sslmode=require`).{' '}
              Status: <strong>{history?.connected ? 'Connected' : history?.configured ? 'Configured / Unavailable' : 'Not Configured'}</strong>
            </p>
          </div>
          {latestRun && previousRun && (
            <span className="simulation-pill">
              Δ Conv: {(latestRun.session_conversion_pct - previousRun.session_conversion_pct).toFixed(2)} pts vs previous run
            </span>
          )}
        </div>

        {history?.note && <p className="sub" style={{ marginTop: 8 }}>{history.note}</p>}

        {runs.length > 0 ? (
          <div className="table-wrapper" style={{ marginTop: 12 }}>
            <table className="enterprise-table">
              <thead>
                <tr>
                  <th>Run ID</th>
                  <th>Dataset SHA-256</th>
                  <th>Rows</th>
                  <th>Elapsed (s)</th>
                  <th>Total Sessions</th>
                  <th>Views</th>
                  <th>Cart Adds</th>
                  <th>Purchases</th>
                  <th>Session Conv.</th>
                  <th>Source</th>
                  <th>Loaded At</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.run_id}>
                    <td><code>{r.run_id}</code></td>
                    <td><code>{String(r.dataset_sha256 || '').slice(0, 12)}…</code></td>
                    <td>{Number(r.rows).toLocaleString()}</td>
                    <td>{r.elapsed_seconds !== null ? `${r.elapsed_seconds}s` : '—'}</td>
                    <td>{Number(r.total_sessions || 0).toLocaleString()}</td>
                    <td>{Number(r.views || 0).toLocaleString()}</td>
                    <td>{Number(r.carts || 0).toLocaleString()}</td>
                    <td>{Number(r.purchases || 0).toLocaleString()}</td>
                    <td>{r.session_conversion_pct !== null ? `${r.session_conversion_pct}%` : '—'}</td>
                    <td>{r.source}</td>
                    <td>{new Date(r.loaded_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="sub" style={{ marginTop: 12 }}>
            No curated SQL runs stored yet. Run <code>scripts/load_to_postgres.py</code> to ingest Hadoop outputs.
          </p>
        )}
      </div>
    </div>
  );
}
