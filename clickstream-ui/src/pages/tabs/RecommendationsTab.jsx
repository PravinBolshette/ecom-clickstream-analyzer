import React, { useEffect, useState } from 'react';
import { fetchInsightsRecommendations } from '../../services/api.js';
import SourceBadge from '../../components/SourceBadge.jsx';
import LoadingSkeleton from '../../components/LoadingSkeleton.jsx';
import ErrorState from '../../components/ErrorState.jsx';

export default function RecommendationsTab() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    fetchInsightsRecommendations()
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

  return (
    <div className="tab-pane" role="tabpanel" id="tab-recommendations">
      <div className="tab-header flex-between">
        <div>
          <h2>Actionable Business Recommendations</h2>
          <p className="sub">
            Metric definition: Dynamically generated plain-English insights derived strictly from MapReduce TSV metrics, ranked by estimated revenue/volume impact.
          </p>
        </div>
        <SourceBadge source={src} />
      </div>

      <div className="recs-grid">
        {recs.map((rec) => (
          <div key={`${rec.rank}-${rec.category}`} className="panel rec-card">
            <div className="rec-card-head">
              <span className="rec-rank-pill">#{rec.rank} · {rec.category}</span>
              <SourceBadge source={src} />
            </div>
            <p className="rec-text">{rec.text}</p>
            <small className="kpi-def-help">Impact score: {Math.round(rec.impact_score).toLocaleString('en-US')}</small>
          </div>
        ))}
      </div>
    </div>
  );
}
