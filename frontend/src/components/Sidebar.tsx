import { Conversation } from '../api';
import { TestPanel } from './TestPanel';

const FILTERS = [
  { key: 'all',            label: 'All' },
  { key: 'initiated',      label: 'Waiting reply' },
  { key: 'collecting',     label: 'In progress' },
  { key: 'closed',         label: 'Resolved' },
  { key: 'human_takeover', label: 'Needs agent' },
] as const;

interface Props {
  active: string;
  conversations: Conversation[];
  onSelect: (key: string) => void;
}

export function Sidebar({ active, conversations, onSelect }: Props) {
  const count = (key: string) => {
    if (key === 'all') return conversations.length;
    return conversations.filter(c => c.status === key).length;
  };

  const needsAgent = count('human_takeover');

  return (
    <nav className="sidebar">
      <div className="sidebar-section">Conversations</div>
      <div className="sidebar-nav">
        {FILTERS.map(f => {
          const n = count(f.key);
          const isAlert = f.key === 'human_takeover' && n > 0;
          return (
            <button
              key={f.key}
              className={`sidebar-item ${active === f.key ? 'active' : ''}`}
              onClick={() => onSelect(f.key)}
            >
              <span>{f.label}</span>
              <span className={`sidebar-count ${isAlert ? 'alert' : ''}`}>{n}</span>
            </button>
          );
        })}
      </div>

      <div className="sidebar-section" style={{ marginTop: 8 }}>Channels</div>
      <div className="sidebar-nav">
        <button className="sidebar-item" style={{ cursor: 'default', opacity: 0.5 }}>
          <span>WhatsApp</span>
        </button>
        <button className="sidebar-item" style={{ cursor: 'default', opacity: 0.5 }}>
          <span>Voice calls</span>
        </button>
      </div>

      {needsAgent > 0 && (
        <div style={{
          margin: '16px 12px 0',
          background: 'var(--accent-soft)',
          border: '1px solid var(--accent)',
          borderRadius: 'var(--radius)',
          padding: '10px 12px',
        }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)', marginBottom: 2 }}>
            {needsAgent} need{needsAgent > 1 ? '' : 's'} attention
          </div>
          <div style={{ fontSize: 11, color: 'var(--ink-2)' }}>
            Conversations waiting for a human agent.
          </div>
        </div>
      )}

      <TestPanel />
    </nav>
  );
}
