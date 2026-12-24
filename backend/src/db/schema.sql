-- Dellivery NDR Agent — Database Schema

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ── Shipments ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS shipments (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  awb           VARCHAR(100) UNIQUE NOT NULL,
  tms_data      JSONB NOT NULL DEFAULT '{}',
  ndr_reason    VARCHAR(100),
  customer_phone VARCHAR(20),
  customer_name  VARCHAR(200),
  status        VARCHAR(50) NOT NULL DEFAULT 'ndr_received',
  brand_id      VARCHAR(100),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Conversations ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS conversations (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  shipment_id     UUID REFERENCES shipments(id),
  awb             VARCHAR(100) NOT NULL,
  channel         VARCHAR(20) NOT NULL DEFAULT 'whatsapp', -- whatsapp | voice
  status          VARCHAR(50) NOT NULL DEFAULT 'initiated',
  -- initiated | language_detected | collecting | confirmed | closed | human_takeover
  language        VARCHAR(10),   -- en | hi | hinglish | ta
  outcome         VARCHAR(50),   -- rescheduled | address_updated | rto_confirmed | refused | opted_out
  outcome_data    JSONB DEFAULT '{}',
  opted_out       BOOLEAN DEFAULT FALSE,
  human_takeover  BOOLEAN DEFAULT FALSE,
  reminder_sent   BOOLEAN DEFAULT FALSE,
  voice_attempted BOOLEAN DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Messages ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS messages (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id UUID REFERENCES conversations(id),
  role            VARCHAR(20) NOT NULL,  -- agent | customer | system
  text            TEXT NOT NULL,
  raw_text        TEXT,  -- original before PII masking (never sent to LLM)
  channel         VARCHAR(20) DEFAULT 'whatsapp',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Timeline (per shipment event log) ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS timeline (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  awb             VARCHAR(100) NOT NULL,
  event_type      VARCHAR(100) NOT NULL,
  -- ndr_received | conversation_started | message_sent | message_received |
  -- outcome_collected | tms_write_attempted | tms_write_success | tms_write_failed |
  -- reminder_sent | voice_call_initiated | human_takeover | opted_out
  event_data      JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Brand config (G2: per-brand tone, actions, languages) ───────────────────
CREATE TABLE IF NOT EXISTS brand_configs (
  brand_id        VARCHAR(100) PRIMARY KEY,
  tone            VARCHAR(50)  NOT NULL DEFAULT 'friendly',
  allowed_actions TEXT[]       NOT NULL DEFAULT ARRAY['reschedule','address_update','prepaid','rto','opt_out'],
  languages       TEXT[]       NOT NULL DEFAULT ARRAY['en','hi','hinglish','ta'],
  brand_note      TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ── Idempotency keys (prevent double TMS writes) ──────────────────────────────
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key             VARCHAR(200) PRIMARY KEY,
  status          VARCHAR(20) NOT NULL DEFAULT 'pending',  -- pending | success | failed
  response_data   JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Opted-out customers ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS opted_out_customers (
  phone           VARCHAR(20) PRIMARY KEY,
  opted_out_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  awb             VARCHAR(100)
);

-- ── Indexes ───────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_shipments_awb ON shipments(awb);
CREATE INDEX IF NOT EXISTS idx_conversations_awb ON conversations(awb);
CREATE INDEX IF NOT EXISTS idx_conversations_status ON conversations(status);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_timeline_awb ON timeline(awb);
CREATE INDEX IF NOT EXISTS idx_timeline_created ON timeline(created_at DESC);
