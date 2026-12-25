import { useState, useRef, useEffect } from 'react';

interface Msg { role: 'agent' | 'customer'; text: string; }

export function TestPanel() {
  const [awb, setAwb]       = useState('');
  const [tmsKey, setTmsKey] = useState('');
  const [convId, setConvId] = useState('');
  const [msgs, setMsgs]     = useState<Msg[]>([]);
  const [input, setInput]   = useState('');
  const [loading, setLoading] = useState(false);
  const [tmsStatus, setTmsStatus] = useState('');
  const [error, setError]   = useState('');
  const chatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: 'smooth' });
  }, [msgs]);

  const start = async () => {
    if (!awb.trim() || !tmsKey.trim()) return;
    setLoading(true);
    setError('');
    setMsgs([]);
    setTmsStatus('');
    setConvId('');
    try {
      const res = await fetch('/api/eval/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ awb: awb.trim(), tms_api_key: tmsKey.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to start');
      setConvId(data.conversation_id);
      setMsgs([{ role: 'agent', text: data.messages[0]?.text || '' }]);
    } catch (e: any) {
      setError(e.message);
    }
    setLoading(false);
  };

  const send = async () => {
    if (!input.trim() || !convId || loading) return;
    const userMsg = input.trim();
    setInput('');
    setMsgs(m => [...m, { role: 'customer', text: userMsg }]);
    setLoading(true);
    try {
      const res = await fetch(`/api/eval/conversations/${convId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: userMsg }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setMsgs(m => [...m, { role: 'agent', text: data.messages[0]?.text || '' }]);

      // Check TMS status after each message
      try {
        const tms = await fetch(`https://d2fx6o52qv8n2b.cloudfront.net/v1/shipments/${awb}`, {
          headers: { 'Authorization': `Bearer ${tmsKey}` },
        });
        const td = await tms.json();
        if (td.status) setTmsStatus(td.status);
      } catch {}
    } catch (e: any) {
      setError(e.message);
    }
    setLoading(false);
  };

  const reset = () => {
    setConvId(''); setMsgs([]); setTmsStatus(''); setError(''); setInput('');
  };

  return (
    <div style={{
      padding: '12px 14px',
      marginTop: 'auto',
      border: '1.5px solid var(--accent)',
      borderRadius: 'var(--radius)',
      margin: '12px 8px 10px',
      background: 'var(--accent-soft)',
      boxShadow: '0 0 0 3px rgba(255,69,0,0.08)',
      position: 'relative',
    }}>
      {/* Pulse dot */}
      <span style={{
        position: 'absolute', top: -5, right: -5,
        width: 10, height: 10, borderRadius: '50%',
        background: 'var(--accent)',
        boxShadow: '0 0 0 3px rgba(255,69,0,0.2)',
        display: 'block',
      }} />
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', marginBottom: 10, letterSpacing: 0.2 }}>
        Test a conversation
      </div>

      {!convId ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <input
            style={inputStyle}
            placeholder="AWB e.g. DLV55A3100000"
            value={awb}
            onChange={e => setAwb(e.target.value)}
          />
          <input
            style={inputStyle}
            placeholder="TMS API key"
            value={tmsKey}
            onChange={e => setTmsKey(e.target.value)}
          />
          {error && <div style={{ fontSize: 10, color: 'var(--red)' }}>{error}</div>}
          <button
            onClick={start}
            disabled={loading || !awb || !tmsKey}
            style={btnStyle(!loading && !!awb && !!tmsKey)}
          >
            {loading ? 'Starting…' : 'Start'}
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {/* Chat bubbles */}
          <div
            ref={chatRef}
            style={{
              maxHeight: 220, overflowY: 'auto', display: 'flex',
              flexDirection: 'column', gap: 6,
              scrollbarWidth: 'thin', scrollbarColor: 'var(--border) transparent',
            }}
          >
            {msgs.map((m, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: m.role === 'agent' ? 'flex-start' : 'flex-end' }}>
                <div style={{
                  maxWidth: '85%', padding: '6px 10px', fontSize: 11, lineHeight: 1.5,
                  borderRadius: 6,
                  background: m.role === 'agent' ? 'var(--bg)' : 'var(--accent)',
                  color: m.role === 'agent' ? 'var(--ink-1)' : 'white',
                  border: m.role === 'agent' ? '1px solid var(--border)' : 'none',
                  borderBottomLeftRadius: m.role === 'agent' ? 2 : 6,
                  borderBottomRightRadius: m.role === 'customer' ? 2 : 6,
                }}>
                  {m.text}
                </div>
              </div>
            ))}
            {loading && (
              <div style={{ alignSelf: 'flex-start' }}>
                <div style={{ padding: '6px 12px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 6, fontSize: 11, color: 'var(--ink-3)' }}>
                  typing…
                </div>
              </div>
            )}
          </div>

          {/* TMS status */}
          {tmsStatus && (
            <div style={{
              fontSize: 10, padding: '4px 8px', borderRadius: 4, textAlign: 'center',
              background: tmsStatus.includes('REATTEMPT') || tmsStatus.includes('SCHEDULED') ? 'var(--green-soft)' : 'var(--bg)',
              color: tmsStatus.includes('REATTEMPT') || tmsStatus.includes('SCHEDULED') ? 'var(--green)' : 'var(--ink-3)',
              border: '1px solid var(--border)', fontWeight: 600,
            }}>
              TMS: {tmsStatus}
            </div>
          )}

          {error && <div style={{ fontSize: 10, color: 'var(--red)' }}>{error}</div>}

          {/* Input row */}
          <div style={{ display: 'flex', gap: 5 }}>
            <input
              style={{ ...inputStyle, flex: 1 }}
              placeholder="Type as customer…"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && send()}
              disabled={loading}
            />
            <button onClick={send} disabled={loading || !input} style={btnStyle(!loading && !!input)}>
              {loading ? '…' : 'Send'}
            </button>
          </div>
          <button onClick={reset} style={{ fontSize: 10, color: 'var(--ink-3)', cursor: 'pointer', textAlign: 'left' }}>
            New conversation
          </button>
        </div>
      )}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  background: 'var(--bg)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  padding: '5px 8px',
  fontSize: 11,
  color: 'var(--ink-1)',
  outline: 'none',
  width: '100%',
};

function btnStyle(active: boolean): React.CSSProperties {
  return {
    background: active ? 'var(--accent)' : 'var(--border)',
    color: active ? 'white' : 'var(--ink-3)',
    border: 'none',
    borderRadius: 'var(--radius)',
    padding: '5px 12px',
    fontSize: 11,
    fontWeight: 600,
    cursor: active ? 'pointer' : 'not-allowed',
    transition: 'background 0.15s',
  };
}
