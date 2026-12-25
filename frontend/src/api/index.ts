const BASE = '/api';

export interface Conversation {
  id: string;
  awb: string;
  status: string;
  outcome: string | null;
  language: string | null;
  channel: string;
  human_takeover: boolean;
  opted_out: boolean;
  reminder_sent: boolean;
  voice_attempted: boolean;
  created_at: string;
  updated_at: string;
  ndr_reason: string;
  customer_name: string;
  customer_phone: string;
}

export interface Message {
  id: string;
  role: 'agent' | 'customer' | 'system';
  text: string;
  channel: string;
  created_at: string;
}

export interface TimelineEvent {
  event_type: string;
  event_data: Record<string, unknown>;
  created_at: string;
}

export interface ConversationDetail {
  conversation: Conversation;
  messages: Message[];
  timeline: TimelineEvent[];
}

export interface Metrics {
  total: number;
  contacted: number;
  contacted_pct: number;
  resolved: number;
  resolved_pct: number;
  rescued: number;
  rescued_pct: number;
  avg_resolution_minutes: number;
  today_total: number;
  today_rescued: number;
  today_rescued_pct: number;
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export const api = {
  getConversations: (params: Record<string, string> = {}) => {
    const q = new URLSearchParams(params).toString();
    return get<{ conversations: Conversation[]; total: number }>(
      `/ops/conversations${q ? `?${q}` : ''}`
    );
  },
  getConversation: (id: string) =>
    get<ConversationDetail>(`/ops/conversations/${id}`),

  getMetrics: () => get<Metrics>('/ops/metrics'),

  takeover: (id: string) =>
    post<{ success: boolean }>(`/ops/conversations/${id}/takeover`),
};
