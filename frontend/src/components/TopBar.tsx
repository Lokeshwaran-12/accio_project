import { Metrics } from '../api';

interface Props { metrics: Metrics | null; }

export function TopBar({ metrics }: Props) {
  const rescued  = metrics?.rescued_pct  ?? 0;
  const total    = metrics?.total        ?? 0;
  const rescued_n = metrics?.rescued     ?? 0;
  const resolved = metrics?.resolved     ?? 0;
  const avgMin   = metrics?.avg_resolution_minutes ?? 0;
  const rto = total - rescued_n - resolved;

  return (
    <header className="topbar">
      <div className="topbar-brand">
        NDR <em>Desk</em>
      </div>

      <div className="rescue-hero">
        <span className="rescue-pct">{rescued}%</span>
        <span className="rescue-sub">rescued today</span>
      </div>

      <div className="rescue-track-wrap">
        <div className="rescue-track">
          <div
            className="rescue-fill"
            style={{ width: `${rescued}%` }}
            role="progressbar"
            aria-valuenow={rescued}
            aria-valuemin={0}
            aria-valuemax={100}
          />
        </div>
        <span style={{ fontSize: 10, color: 'var(--ink-3)' }}>
          {total} total NDRs
        </span>
      </div>

      <div className="topbar-metrics">
        <div className="topbar-metric">
          <span className="mv c-accent">{metrics?.contacted ?? 0}</span>
          <span className="ml">contacted</span>
        </div>
        <div className="topbar-metric">
          <span className="mv c-green">{resolved}</span>
          <span className="ml">resolved</span>
        </div>
        <div className="topbar-metric">
          <span className="mv c-red">{rto > 0 ? rto : 0}</span>
          <span className="ml">RTO</span>
        </div>
        <div className="topbar-metric">
          <span className="mv">{avgMin}m</span>
          <span className="ml">avg time</span>
        </div>
      </div>
    </header>
  );
}
