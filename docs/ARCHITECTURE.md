# Architecture — Dellivery NDR Rescue Agent

## System Architecture

![System Architecture](assets/architecture.svg)

## Data Model (ERD)

![Database Schema](assets/data-model.svg)

---

## Request Flow

```
1.  TMS polling (every 60s) → new NDR found
2.  Insert into shipments table
3.  Create conversation (status: initiated)
4.  Schedule BullMQ reminder job (2hr delay)
5.  Send opening WhatsApp message via Meta API

6.  Customer replies → POST /api/whatsapp/webhook
7.  Count prior abuse messages (BEFORE inserting)
8.  Insert customer message (PII masked for LLM)
9.  Detect language on every message (Gemini)
10. Fetch brand config from brand_configs table
11. Call agentReply (Gemini 2.5 Flash)
12. Parse [OUTCOME:...] tag from response
13. Send reply via Meta WhatsApp API
14. Outcome collected → write to TMS (idempotent) → update conversation

15. No reply after 2hrs → BullMQ sends WhatsApp reminder
16. No reply after 24hrs → Twilio calls customer (Gnani AI voice)
17. Ops agent → POST /api/ops/:id/takeover → human takes over
```

---

## Trade-offs

| Decision | Choice | Reason |
|---|---|---|
| Polling vs Webhook | Polling (60s) | TMS drops webhook events; polling is reliable |
| AI model | Gemini 2.5 Flash | Speed <2s, cost ₹0.02/rescue vs Opus at ₹0.40 |
| Outcome saved before TMS write | Yes | TMS 500s don't lose outcome; verify-before-retry |
| Language re-detect every message | Yes | Customers switch languages mid-conversation |
| Pincodes not PII-masked | Intentional | Geographic codes needed for serviceability check |
| Cloudflare tunnel → Vercel proxy | Vercel rewrites | Stable permanent URL, no dependency on tunnel |
