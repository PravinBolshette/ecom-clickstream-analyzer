import React from 'react';

/**
 * Renders a clear badge indicating whether metrics come from live Hadoop
 * cluster outputs ("Live") or deterministic fallback data ("Demo").
 */
export default function SourceBadge({ source = 'live', status = null }) {
  if (status === 'SIMULATED' || source === 'simulated') {
    return (
      <span
        className="source-badge badge-simulated"
        title="Simulated cluster telemetry fallback: live NameNode RPC not reachable."
        aria-label="Cluster Status: Demo (Simulated)"
      >
        <span className="badge-dot dot-amber" aria-hidden="true" />
        Demo (Simulated)
      </span>
    );
  }

  if (source === 'demo') {
    return (
      <span
        className="source-badge badge-demo"
        title="Fallback demo data: Hadoop MapReduce part-* output not found."
        aria-label="Data Source: Demo"
      >
        <span className="badge-dot dot-orange" aria-hidden="true" />
        Demo
      </span>
    );
  }

  return (
    <span
      className="source-badge badge-hadoop"
      title="Live cluster output parsed from Hadoop Streaming MapReduce TSV files."
      aria-label="Data Source: Live"
    >
      <span className="badge-dot dot-green" aria-hidden="true" />
      Live
    </span>
  );
}
