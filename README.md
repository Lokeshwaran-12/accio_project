# Dellivery NDR Rescue Agent

AI agent that rescues failed cash-on-delivery shipments by contacting customers on WhatsApp in their language, collecting a fix, and writing it back to the TMS.

## Stack

- **Backend:** Node.js + TypeScript + Express
- **AI:** Gemini 2.5 Flash (conversation agent, language detection)
- **Voice:** Gnani AI / Vachana (Indian language TTS + STT) + Twilio (outbound calls)
- **WhatsApp:** Meta WhatsApp Business API
- **Queue:** BullMQ + Redis
- **Database:** PostgreSQL
- **Frontend:** React + Vite (Ops Console)

## Architecture

```
TMS (polling) → Agent Orchestrator → WhatsApp (Meta API)
                      ↓                      ↓
               Gemini 2.5 Flash      Customer replies
                      ↓
               TMS Write-back (idempotent)
                      ↓
               Ops Console (live dashboard)
```

## Setup

```bash
# Backend
cd backend
npm install
cp .env.example .env   # fill in your keys
npm run db:setup       # create postgres schema
npm run dev            # starts on port 3000

# Frontend
cd frontend
npm install
npm run dev            # starts on port 5173
```

## Eval

```bash
cd backend
TMS_API_KEY=your_key npx ts-node src/eval/run_eval.ts --limit=300 --concurrency=2
```

## Eval Endpoints (required by test harness)

```
POST /api/eval/conversations          {"awb", "tms_api_key"}
POST /api/eval/conversations/:id/messages   {"text"}
```

Both enabled when `EVAL_MODE=true` in `.env`.

## Results

- **Accuracy:** 96% on 50-sample test, 80% on full 300
- **Cost per rescued shipment:** ₹0.02
- **Languages:** English, Hindi, Hinglish, Tamil (script)
- **Bonus:** Voice calls (Twilio + Gnani), pincode check, Tamil/Hindi script replies

## Docs

- [Discovery Note](docs/discovery.md)
