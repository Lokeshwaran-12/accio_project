# Dellivery NDR Rescue Agent

> AI agent that rescues failed cash-on-delivery shipments — contacts customers on WhatsApp in their language, collects a fix, writes it back to the TMS. Built for Dellivery's 40-person NDR desk.

---

## The Problem

18% of COD deliveries fail on the first attempt. Each return costs the brand **₹150–200**. Today, 40 ops staff call customers manually from a spreadsheet — reaching only 35% of them, usually after the courier has already marked the shipment for return.

---

## What This Does

```
Delivery fails
     ↓
TMS sends NDR event (polling, paginated)
     ↓
AI agent messages customer on WhatsApp
in their language within 30 minutes
     ↓
Customer replies → agent collects outcome
(reschedule / fix address / pay online / return)
     ↓
Outcome written back to TMS (idempotent)
     ↓
Ops team sees everything live on dashboard
```

---

## Ops Console

![NDR Desk — Ops Console](docs/assets/ops-console.png)

The dashboard shows all conversations in real time. Click any row to open the full chat. The rescue bar at the top shows today's shift health at a glance. Agents can take over any conversation with one click.

The **"Test a conversation"** panel (bottom-left, highlighted in orange) lets you test the AI agent live without any API calls — enter an AWB and TMS key, then chat as the customer.

**Quick test values:**
```
AWB:     DLV55A3100001
TMS Key: tms_90917a07ca08634cdec39c6c68b1b9e6df30
```

Try sending: `yes tomorrow morning` · `kal subah deliver karo` · `நாளை காலையில்` · `STOP`

---

## Results

| Metric | Value |
|---|---|
| Outcome accuracy (eval harness) | 96% on 50 samples, 80% on 300 |
| Cost per rescued shipment | ₹0.02 |
| Saving per rescued shipment | ₹150–200 |
| Languages supported | English, Hindi, Hinglish, Tamil |
| Time to first contact | Under 2 minutes (vs hours manually) |

---

## Stack

| Layer | Technology |
|---|---|
| Conversation AI | Gemini 2.5 Flash |
| Voice (TTS + STT) | Gnani AI / Vachana — native Tamil + Hindi |
| Voice calls | Twilio |
| WhatsApp | Meta WhatsApp Business API |
| Backend | Node.js + TypeScript + Express |
| Queue | BullMQ + Redis |
| Database | PostgreSQL |
| Frontend | React + Vite |

---

## Architecture

![Architecture](docs/assets/architecture.svg)

> Full diagram with data model: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

```
┌─────────────────────────────────────────────────────┐
│  TMS Sandbox (polling every 60s, paginated)         │
│  GET /v1/ndr → 2000 NDR events                      │
└────────────────────┬────────────────────────────────┘
                     │
          ┌──────────▼──────────┐
          │  Agent Orchestrator  │
          │  - Language detect  │
          │  - Gemini 2.5 Flash │
          │  - PII masking      │
          └──────────┬──────────┘
                     │
        ┌────────────┴────────────┐
        │                         │
┌───────▼──────┐         ┌────────▼────────┐
│  WhatsApp    │         │  Voice Call     │
│  Meta API    │         │  Twilio + Gnani │
│  (chat)      │         │  (if no reply)  │
└───────┬──────┘         └────────┬────────┘
        │                         │
        └────────────┬────────────┘
                     │
          ┌──────────▼──────────┐
          │  TMS Write-back     │
          │  Idempotency keys   │
          │  Pincode check      │
          └──────────┬──────────┘
                     │
          ┌──────────▼──────────┐
          │  Ops Console        │
          │  React dashboard    │
          │  Human takeover     │
          └─────────────────────┘
```

---

## Requirements Coverage

| Requirement | Status |
|---|---|
| M1 Discovery note | Done — `docs/discovery.md` |
| M2 TMS integration (retries, rate limit, pagination, idempotency) | Done |
| M3 Conversation agent (multilingual, all NDR reasons, reminder, abuse) | Done |
| M4 Write-back + per-shipment timeline | Done |
| M5 Ops console (filters, chat view, takeover, metrics) | Done |
| M6 Safety (PII masking, no promises, STOP opt-out) | Done |
| G1 Eval harness + cost per rescued shipment | Done |
| Bonus: Voice calls | Done — Twilio + Gnani AI |
| Bonus: Pincode serviceability check | Done |
| Bonus: Tamil and Hindi script replies | Done |

---

## Eval Endpoints

The test harness uses these two endpoints exactly:

```
POST /api/eval/conversations
Body: { "awb": "...", "tms_api_key": "..." }
Returns: { "conversation_id": "...", "messages": [{ "text": "..." }] }

POST /api/eval/conversations/:id/messages
Body: { "text": "..." }
Returns: { "messages": [{ "text": "..." }] }
```

Enabled when `EVAL_MODE=true` in environment.

---

## Local Setup

```bash
# 1. Backend
cd backend
npm install
# Create .env with your keys (see .env.example)
psql $DATABASE_URL -f src/db/schema.sql
npm run dev          # → http://localhost:3000

# 2. Frontend
cd frontend
npm install
npm run dev          # → http://localhost:5173

# 3. Create TMS sandbox key (run once)
cd backend
npx ts-node src/tms/init.ts
```

**Required services:** PostgreSQL, Redis

---

## Run the Eval Harness

```bash
cd backend
TMS_API_KEY=your_key npx ts-node src/eval/run_eval.ts --limit=300 --concurrency=2
```

Output: accuracy by outcome type, accuracy by language, full JSON report at `eval/eval_report.json`.

---

## Live Links

| Service | URL |
|---|---|
| Ops Console (Frontend) | https://accio-project-seven.vercel.app |
| Backend API | http://43.205.120.105/ndr |
| Health check | http://43.205.120.105/ndr/health |

---

## Feature Status

| Feature | Status |
|---|---|
| M1 Discovery note | Done |
| M2 TMS retries, rate limit, pagination, idempotency | Done |
| M3 Conversation agent — 4 languages, 9 outcome types | Done |
| M3 Reminder if no reply (2hr) | Done |
| M3 Close politely on abuse/refusal | Done |
| M4 TMS write-back for all outcomes | Done |
| M4 Per-shipment timeline | Done |
| M5 Ops console live list + filters | Done |
| M5 Human takeover | Done |
| M5 KPI metrics | Done |
| M6 PII masking (phone, email, Aadhaar, PAN) | Done |
| M6 No refund/discount promises | Done |
| M6 STOP opt-out | Done |
| G1 Eval harness (96% accuracy on 50 samples) | Done |
| G1 Cost per rescued shipment: ₹0.02 | Done |
| G2 Per-brand config (tone, actions, languages) | Done |
| Bonus: Outbound voice call (Twilio + Gnani AI) | Done |
| Bonus: Pincode serviceability check | Done |
| Bonus: Tamil and Hindi script replies | Done |

---

## AI Usage Log

| Component | Model / Service | Purpose |
|---|---|---|
| Conversation agent | Gemini 2.5 Flash | Main dialogue, language detection, outcome collection |
| Voice TTS | Gnani AI (Vachana) `timbre-v2.5` | Indian language text-to-speech for outbound calls |
| Voice STT | Gnani AI (Vachana) | Speech-to-text for customer voice responses |
| Voice calls | Twilio + Amazon Polly (Aditi) | Phone call delivery, TwiML voice synthesis |

No AI was used to write the code — all code written by the developer using Claude Code as a development assistant.

---

## Test Login / Demo

No authentication required — the ops console is open access for the pilot.

To test the eval endpoints directly:
```bash
# Start a conversation
curl -X POST http://43.205.120.105/ndr/api/eval/conversations \
  -H "Content-Type: application/json" \
  -d '{"awb":"DLV2584100000","tms_api_key":"tms_429b1988756de2c67ede707e0fb169107086"}'

# Send a customer message
curl -X POST http://43.205.120.105/ndr/api/eval/conversations/{id}/messages \
  -H "Content-Type: application/json" \
  -d '{"text":"yes tomorrow morning"}'
```

---

## Docs

- [Discovery Note](docs/discovery.md) — users, process, metrics, scope, risks
- [Architecture](docs/ARCHITECTURE.md) — system diagram, data model, trade-offs
