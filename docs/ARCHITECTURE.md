# Architecture — Dellivery NDR Rescue Agent

## System Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                         EXTERNAL                                 │
│  TMS Sandbox API          Meta WhatsApp        Twilio Voice      │
│  d2fx6o52qv8n2b.cf        Business API         + Gnani AI        │
└──────────┬───────────────────────┬──────────────────┬───────────┘
           │ polling (60s)          │ webhook           │ call status
           ▼                       ▼                   ▼
┌─────────────────────────────────────────────────────────────────┐
│                        BACKEND  (Node.js + TypeScript)           │
│                                                                  │
│  ┌─────────────┐   ┌──────────────────┐   ┌──────────────────┐  │
│  │ TMS Client  │   │  Agent           │   │  Voice           │  │
│  │ - retries   │   │  Orchestrator    │   │  - Gnani TTS/STT │  │
│  │ - rate limit│   │  - Gemini 2.5    │   │  - Twilio calls  │  │
│  │ - pagination│   │  - lang detect   │   │  - TwiML server  │  │
│  │ - idempotent│   │  - PII masking   │   └──────────────────┘  │
│  └──────┬──────┘   │  - brand config  │                          │
│         │          └────────┬─────────┘   ┌──────────────────┐  │
│         │                   │             │  Job Queues      │  │
│         │                   │             │  BullMQ + Redis  │  │
│         │                   │             │  - 2hr reminder  │  │
│         │                   │             │  - 24hr voice    │  │
│         │                   │             └──────────────────┘  │
│         │                   │                                    │
│  ┌──────▼───────────────────▼──────────────────────────────┐    │
│  │                   PostgreSQL (Supabase)                  │    │
│  │  shipments  │  conversations  │  messages  │  timeline   │    │
│  │  brand_configs  │  idempotency_keys  │  opted_out        │    │
│  └─────────────────────────────────────────────────────────┘    │
└──────────────────────────────────┬──────────────────────────────┘
                                   │ REST + Socket.IO
                                   ▼
┌─────────────────────────────────────────────────────────────────┐
│              FRONTEND  (React + Vite → Vercel)                   │
│  Ops Console: live list, filters, chat view, human takeover      │
│  Rescue bar, KPI metrics, timeline panel                         │
└─────────────────────────────────────────────────────────────────┘
```

## Data Model

### `shipments`
Stores NDR events fetched from TMS. One row per AWB.
```
awb (PK) | tms_data (JSONB) | ndr_reason | customer_phone | customer_name | brand_id | status
```

### `conversations`
One per customer contact attempt.
```
id (UUID PK) | awb (FK) | channel | status | language | outcome | outcome_data
human_takeover | opted_out | reminder_sent | voice_attempted | created_at | updated_at
```

### `messages`
Every message in a conversation (agent + customer).
```
id | conversation_id (FK) | role (agent/customer) | text (masked) | raw_text | created_at
```

### `timeline`
Immutable event log per shipment. Used for ops console timeline view.
```
id | awb | event_type | event_data (JSONB) | created_at
```

### `idempotency_keys`
Prevents double TMS writes. Checked before every write, marked success/failed after.
```
key (PK) | status (pending/success/failed) | response_data | created_at | updated_at
```

### `brand_configs`
Per-brand agent configuration (G2).
```
brand_id (PK) | tone | allowed_actions (array) | languages (array) | brand_note
```

## Request Flow

```
1. TMS polling → new NDR found
2. Insert into shipments table
3. Create conversation record (status: initiated)
4. Schedule BullMQ reminder job (2hr delay)
5. Send opening WhatsApp message via Meta API

6. Customer replies → webhook hits POST /api/whatsapp/webhook
7. Count prior abuse messages (BEFORE inserting new message)
8. Insert customer message (PII masked)
9. Detect language (Gemini, re-detected on every message)
10. Fetch brand config from brand_configs
11. Call agentReply (Gemini 2.5 Flash with system prompt)
12. Parse [OUTCOME:...] tag from response
13. Send reply via Meta WhatsApp API
14. If outcome collected → write to TMS (idempotent) + update conversation

15. If no reply after 2hrs → BullMQ sends reminder message
16. If no reply after 24hrs → Twilio calls customer (Gnani AI voice)
17. Ops agent can take over any conversation via POST /api/ops/:id/takeover
```

## Trade-offs

### Polling vs Webhook
Chose **polling** as primary because the TMS has unreliable webhook delivery (noted in kickoff: "it drops events sometimes"). Poll every 60s with idempotent upsert — no duplicate conversations.

### Gemini 2.5 Flash vs Opus
Chose **Flash** for speed (target <2s language detection) and cost (₹0.02 per rescued shipment). Opus would improve edge-case accuracy but increase cost ~20x.

### Single DB write before TMS write
Outcome saved to DB **before** TMS write-back. If TMS returns 500, outcome is preserved. We then verify if write actually landed before retrying. This prevents both data loss and double-writes.

### Language re-detection on every message
Customer language is re-detected on every message (not just first). Adds ~200ms but handles mid-conversation language switches (e.g. customer starts in English, switches to Tamil).

### PII masking scope
Phone, email, Aadhaar, PAN masked before Gemini. Pincodes intentionally **not** masked — they are geographic area codes, not personal identifiers, and the agent needs the actual value for serviceability validation.

### Cloudflare Tunnel → Vercel Proxy
Initially used Cloudflare tunnel for HTTPS. Changed to Vercel `rewrites` config proxying to the backend — permanent URL, no dependency on tunnel restarts.
