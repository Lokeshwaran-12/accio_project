import { Metrics } from '../api';

interface Props { metrics: Metrics | null; }

export function TopBar({ metrics }: Props) {
  const total      = metrics?.total        ?? 0;
  const rescued_n  = metrics?.rescued      ?? 0;
  const resolved   = metrics?.resolved     ?? 0;
  const avgMin     = metrics?.avg_resolution_minutes ?? 0;
  const rto        = Math.max(0, total - rescued_n - resolved);

  // Use today's rescue % for the hero bar; fall back to all-time if no today data
  const todayPct   = metrics?.today_rescued_pct ?? metrics?.rescued_pct ?? 0;
  const todayCount = metrics?.today_rescued ?? 0;
  const todayTotal = metrics?.today_total ?? 0;
  const hasToday   = todayTotal > 0;

  return (
    <header className="topbar">
      <div className="topbar-brand">
        NDR <em>Desk</em>
      </div>

      <div className="rescue-hero">
        <span className="rescue-pct">{todayPct}%</span>
        <span className="rescue-sub">
          {hasToday ? `rescued today (${todayCount}/${todayTotal})` : 'rescued all-time'}
        </span>
      </div>

      <div className="rescue-track-wrap">
        <div className="rescue-track">
          <div
            className="rescue-fill"
            style={{ width: `${todayPct}%` }}
            role="progressbar"
            aria-valuenow={todayPct}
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
