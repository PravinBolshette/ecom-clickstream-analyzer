import React, { useEffect, useState } from 'react';
import { fetchRecommendations } from '../../services/api.js';
import LoadingSkeleton from '../../components/LoadingSkeleton.jsx';
import ErrorState from '../../components/ErrorState.jsx';

export default function RecommendationsTab() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    fetchRecommendations()
      .then((res) => {
        if (!ignore) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!ignore) {
          setError(err.message || 'Failed to load recommendations');
          setLoading(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="tab-pane" role="tabpanel" id="tab-recommendations">
        <LoadingSkeleton height={320} lines={8} />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="tab-pane" role="tabpanel" id="tab-recommendations">
        <ErrorState message={error} onRetry={() => window.location.reload()} />
      </div>
    );
  }

  const recs = data.recommendations || [];
  const src = data.source || 'demo';
  const isSupabase = src === 'supabase-postgres';
  const priorityClass = (priority) => {
    const value = String(priority || 'LOW').toUpperCase();
    return value === 'HIGH' ? 'badge-high' : value === 'MEDIUM' ? 'badge-medium' : 'badge-low';
  };

  return (
    <div className="tab-pane" role="tabpanel" id="tab-recommendations">
      <div className="tab-header flex-between">
        <div>
          <h2>Actionable Business Recommendations</h2>
          <p className="sub">
            Recommendations are stored by run and ranked by business priority and impact.
          </p>
          {data.run_id && (
            <p className="sub">
              Run: <strong className="font-mono">{data.run_id}</strong>
              {data.loaded_at ? ` · Loaded ${new Date(data.loaded_at).toLocaleString()}` : ''}
            </p>
          )}
        </div>
        <span
          className={`source-badge ${isSupabase ? 'badge-hadoop' : 'badge-demo'}`}
          title={isSupabase ? 'Loaded from Supabase PostgreSQL' : 'Database unavailable; generated locally from Hadoop TSV outputs'}
        >
          <span className={`badge-dot ${isSupabase ? 'dot-green' : 'dot-orange'}`} aria-hidden="true" />
          {isSupabase ? 'Live Cloud DB: Supabase PostgreSQL' : 'Local Fallback'}
        </span>
      </div>

      <div className="recs-grid">
        {recs.map((rec) => (
          <div key={`${rec.id || rec.rank || rec.title}-${rec.title || rec.category}`} className="panel rec-card">
            <div className="rec-card-head">
              <span className="rec-rank-pill">
                {rec.rec_type || rec.category || 'Recommendation'}
              </span>
              {rec.priority && (
                <span className={`priority-badge ${priorityClass(rec.priority)}`}>
                  {String(rec.priority).toUpperCase()}
                </span>
              )}
            </div>
            <h3 className="rec-card-title">{rec.title || rec.category || 'Business Recommendation'}</h3>
            {rec.target_entity && (
              <small className="kpi-def-help">Target: {rec.target_entity}</small>
            )}
            <p className="rec-text">{rec.action_text || rec.text}</p>
            {(rec.expected_impact || rec.impact_score != null) && (
              <small className="kpi-def-help">
                {rec.expected_impact || `Impact score: ${Math.round(rec.impact_score).toLocaleString('en-US')}`}
              </small>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
