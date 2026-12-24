import { useState, useEffect, useRef } from 'react';
import { api, ConversationDetail } from '../api';

interface Props {
  conversationId: string;
  onClose: () => void;
}

function fmt(iso: string) {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

const TL_LABELS: Record<string, string> = {
  conversation_started:    'Conversation started',
  message_received:        'Customer replied',
  message_sent:            'Agent replied',
  outcome_collected:       'Outcome collected',
  tms_write_attempted:     'Writing to TMS',
  tms_write_success:       'TMS updated',
  tms_write_failed:        'TMS write failed',
  reminder_sent:           'Reminder sent',
  voice_call_initiated:    'Voice call placed',
  voice_call_completed:    'Call completed',
  human_takeover:          'Handed to agent',
  opted_out:               'Customer opted out',
  pincode_verified:        'Pincode verified',
  pincode_not_serviceable: 'Pincode not serviceable',
  ndr_received:            'NDR received',
  handed_to_ops:           'Handed to ops',
};

function tlClass(type: string): string {
  if (type.includes('outcome') || type.includes('success') || type === 'pincode_verified') return 'outcome';
  if (type.includes('failed') || type.includes('opted_out') || type === 'pincode_not_serviceable') return 'error';
  if (type.includes('takeover') || type.includes('human') || type.includes('handed')) return 'human';
  if (type.includes('reminder') || type.includes('voice')) return 'warn';
  return '';
}

const OUTCOME_LABELS: Record<string, string> = {
  reattempt:        'Rescheduled',
  address_updated:  'Address updated',
  rto:              'RTO confirmed',
  prepaid:          'Switched to prepaid',
  redirect:         'Off-topic / redirected',
  opted_out:        'Opted out',
  close_politely:   'Closed (abusive)',
  no_promise:       'No promise made',
};

export function DetailPanel({ conversationId, onClose }: Props) {
  const [data, setData] = useState<ConversationDetail | null>(null);
  const [takingOver, setTakingOver] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const d = await api.getConversation(conversationId);
        if (alive) setData(d);
      } catch {}
    };
    load();
    const id = setInterval(load, 5000);
    return () => { alive = false; clearInterval(id); };
  }, [conversationId]);

  useEffect(() => {
    if (data) {
      setTimeout(() => {
        chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight });
      }, 50);
    }
  }, [data?.messages.length]);

  const handleTakeover = async () => {
    setTakingOver(true);
    try {
      await api.takeover(conversationId);
      const d = await api.getConversation(conversationId);
      setData(d);
    } finally {
      setTakingOver(false);
    }
  };

  if (!data) {
    return (
      <div className="detail-panel">
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-3)', fontSize: 13 }}>
          Loading conversation…
        </div>
      </div>
    );
  }

  const { conversation: c, messages, timeline } = data;
  const isTakenOver = c.human_takeover || c.status === 'human_takeover';
  const isClosed = c.status === 'closed' || c.opted_out;

  return (
    <div className="detail-panel">
      {/* Header */}
      <div className="detail-top">
        <div className="detail-row-1">
          <div>
            <div className="detail-name">{c.customer_name || 'Customer'}</div>
            <div className="detail-awb">{c.awb}</div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {!isTakenOver && !isClosed && (
              <button
                className="btn-takeover"
                onClick={handleTakeover}
                disabled={takingOver}
              >
                {takingOver ? 'Taking over…' : 'Take over'}
              </button>
            )}
            {isTakenOver && (
              <span className="status-badge takeover">
                <span className="sd" />Agent active
              </span>
            )}
            <button className="btn-close" onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>
        </div>

        <div className="detail-tags">
          {c.ndr_reason && (
            <span className="detail-tag">{c.ndr_reason.replace(/_/g, ' ').toLowerCase()}</span>
          )}
          {c.language && (
            <span className="detail-tag">{c.language}</span>
          )}
          {c.channel && (
            <span className="detail-tag">{c.channel}</span>
          )}
          {c.outcome && (
            <span className="detail-tag outcome">
              {OUTCOME_LABELS[c.outcome] || c.outcome}
            </span>
          )}
          {c.reminder_sent && <span className="detail-tag">Reminder sent</span>}
          {c.voice_attempted && <span className="detail-tag">Voice called</span>}
        </div>
      </div>

      {/* Chat */}
      <div className="chat-pane" ref={chatRef}>
        {messages.length === 0 && (
          <div className="empty-state" style={{ flex: 'none', paddingTop: 24 }}>
            <p className="empty-title">No messages yet</p>
            <p className="empty-sub">The agent will reach out to the customer shortly.</p>
          </div>
        )}

        {messages.map(msg => (
          <div key={msg.id} className={`bubble-wrap ${msg.role}`}>
            <div className={`bubble ${msg.role}`}>{msg.text}</div>
            <span className="bubble-ts">{fmt(msg.created_at)}</span>
          </div>
        ))}
      </div>

      {/* Timeline */}
      <div className="timeline">
        {timeline.length === 0 && (
          <div style={{ fontSize: 11, color: 'var(--ink-3)', padding: '4px 0' }}>No events yet.</div>
        )}
        {timeline.map((ev, i) => (
          <div key={i} className="tl-row">
            <div className={`tl-dot ${tlClass(ev.event_type)}`} />
            <span className="tl-label">{TL_LABELS[ev.event_type] || ev.event_type.replace(/_/g, ' ')}</span>
            <span className="tl-time">{fmt(ev.created_at)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
