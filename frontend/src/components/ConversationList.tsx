import { Conversation } from '../api';

interface Props {
  conversations: Conversation[];
  loading: boolean;
  selected: string | null;
  search: string;
  onSearch: (v: string) => void;
  onSelect: (id: string) => void;
  onRefresh: () => void;
}

const REASON: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE:    'Unreachable',
  ADDRESS_ISSUE:             'Wrong address',
  CUSTOMER_REFUSED:          'Refused',
  FUTURE_DELIVERY_REQUESTED: 'Future date',
  COD_NOT_READY:             'No cash',
};

const LANG: Record<string, string> = {
  en: 'EN', hi: 'HI', ta: 'TA', hinglish: 'HG',
};

type StatusInfo = { label: string; cls: string };

function getStatus(c: Conversation): StatusInfo {
  if (c.human_takeover || c.status === 'human_takeover') return { label: 'Agent needed', cls: 'takeover' };
  if (c.opted_out) return { label: 'Opted out', cls: 'rto' };
  if (c.status === 'closed') {
    if (c.outcome === 'reattempt' || c.outcome === 'address_updated' || c.outcome === 'prepaid')
      return { label: c.outcome === 'reattempt' ? 'Rescheduled' : c.outcome === 'address_updated' ? 'Addr updated' : 'Prepaid', cls: 'rescued' };
    if (c.outcome === 'rto' || c.outcome === 'redirect') return { label: 'RTO', cls: 'rto' };
    return { label: 'Resolved', cls: 'rescued' };
  }
  if (c.status === 'collecting') return { label: 'In progress', cls: 'active' };
  if (c.status === 'initiated')  return { label: 'Waiting', cls: 'waiting' };
  return { label: c.status, cls: 'default' };
}

function priority(c: Conversation): 'high' | 'medium' | 'low' {
  if (c.human_takeover) return 'high';
  const mins = (Date.now() - new Date(c.created_at).getTime()) / 60000;
  if (mins > 30) return 'high';
  if (mins > 10) return 'medium';
  return 'low';
}

function waitTime(created: string): { text: string; overdue: boolean } {
  const ms = Date.now() - new Date(created).getTime();
  const min = Math.floor(ms / 60000);
  if (min < 1)  return { text: 'just now', overdue: false };
  if (min < 60) return { text: `${min}m`, overdue: min > 30 };
  const h = Math.floor(min / 60);
  return { text: `${h}h ${min % 60}m`, overdue: true };
}

export function ConversationList({ conversations, loading, selected, search, onSearch, onSelect, onRefresh }: Props) {
  return (
    <div className="list-area">
      {/* Toolbar */}
      <div className="toolbar">
        <div className="search-wrap">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
          </svg>
          <input
            className="search-input"
            type="search"
            placeholder="Search AWB, name, reason…"
            value={search}
            onChange={e => onSearch(e.target.value)}
          />
        </div>
        <div className="toolbar-right">
          <span className="toolbar-count">{conversations.length} conversations</span>
          <button className="btn-refresh" onClick={onRefresh}>Refresh</button>
        </div>
      </div>

      {/* Table head */}
      <div className="conv-thead">
        <div className="conv-th" />
        <div className="conv-th">Customer</div>
        <div className="conv-th">Reason</div>
        <div className="conv-th">Status</div>
        <div className="conv-th">Language</div>
        <div className="conv-th">Wait</div>
        <div className="conv-th">Amount</div>
      </div>

      {/* Table body */}
      <div className="conv-table">
        {loading && (
          <>
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="skel-row">
                <div className="skeleton" style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0 }} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div className="skeleton" style={{ width: '50%' }} />
                  <div className="skeleton" style={{ width: '30%', height: 10 }} />
                </div>
                <div className="skeleton" style={{ width: 80 }} />
                <div className="skeleton" style={{ width: 70 }} />
              </div>
            ))}
          </>
        )}

        {!loading && conversations.length === 0 && (
          <div className="empty-state">
            <p className="empty-title">
              {search ? 'No results found' : 'No conversations yet'}
            </p>
            <p className="empty-sub">
              {search ? 'Try a different search term.' : 'NDR conversations will appear here as they come in.'}
            </p>
          </div>
        )}

        {!loading && conversations.map(c => {
          const { label, cls } = getStatus(c);
          const { text: wt, overdue } = waitTime(c.created_at);
          const p = priority(c);
          const isTakeover = c.human_takeover || c.status === 'human_takeover';

          return (
            <div
              key={c.id}
              className={`conv-row ${selected === c.id ? 'selected' : ''} ${isTakeover ? 'takeover' : ''}`}
              onClick={() => onSelect(c.id)}
              role="button"
              tabIndex={0}
              onKeyDown={e => e.key === 'Enter' && onSelect(c.id)}
              aria-selected={selected === c.id}
            >
              <div>
                <div className={`priority-dot ${p}`} title={`${p} priority`} />
              </div>

              <div className="conv-customer">
                <span className="conv-name">{c.customer_name || 'Customer'}</span>
                <span className="conv-awb">{c.awb.slice(-12)}</span>
              </div>

              <div>
                <span style={{ fontSize: 12, color: 'var(--ink-2)' }}>
                  {REASON[c.ndr_reason] || c.ndr_reason || '—'}
                </span>
              </div>

              <div>
                <span className={`status-badge ${cls}`}>
                  <span className="sd" />
                  {label}
                </span>
              </div>

              <div>
                {c.language ? (
                  <span className="lang-tag">{LANG[c.language] || c.language.toUpperCase()}</span>
                ) : <span style={{ color: 'var(--ink-4)' }}>—</span>}
              </div>

              <div>
                <span className={`wait ${overdue ? 'overdue' : ''}`}>{wt}</span>
              </div>

              <div>
                <span className="amount">
                  {c.ndr_reason === 'COD_NOT_READY' || c.ndr_reason === 'CUSTOMER_NOT_REACHABLE' ? '₹—' : '₹—'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
