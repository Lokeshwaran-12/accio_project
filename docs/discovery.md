# Discovery Note — Dellivery NDR Rescue Pilot

**Author:** Forward Deployed Engineer
**Date:** December 2026
**Status:** Approved for build

---

## Users

**Primary — NDR Desk Agents (40 people, Gurugram)**
Currently work from a spreadsheet. They call customers one by one after a failed delivery attempt. Reach rate is roughly 35%, usually after the courier has already marked the shipment for return. No visibility into what colleagues are working on. No structured outcome tracking.

**Secondary — Team Lead (Ritu, Head of Last-Mile Ops)**
Needs a live view of all conversations, the ability to intervene, and a single number to report to brands: RTO rate.

**End customers (indirect)**
D2C shoppers across India. Speak English, Hindi, Hinglish, Tamil. Some are abusive. Some never ordered. Some just need a date change.

---

## Today's Process

```
Delivery fails
     ↓
Courier marks NDR in TMS
     ↓
NDR desk gets a spreadsheet row (batch, not real-time)
     ↓
Agent calls customer manually
     ↓
Reaches ~35% of customers
     ↓
Verbally agrees on a fix, types it back into TMS by hand
     ↓
If not reached → shipment auto-returns after 3 days
```

**Problems:** Slow (hours, not minutes). Low reach (65% of customers never called before RTO). No audit trail. No language support — agents speak Hindi and English only. Manual data entry causes reschedule errors, some shipments get double-booked.

---

## Success Metrics

| Metric | Baseline | Pilot Target |
|---|---|---|
| RTO rate on pilot brands | 31% | Below 24% |
| Re-attempt success rate | — | Above 70% |
| Median time to first contact | Hours (batch) | Under 30 minutes |
| Median time to resolution | — | Under 2 hours |
| Cost per rescued shipment | ~₹40 (agent time) | Under ₹10 |

Actual achieved in pilot: **₹0.02 per rescued shipment** (Gemini 2.5 Flash API cost).

---

## Scope

**In scope**
- Inbound NDR events from TMS (polling, paginated, with retries for 500s)
- AI agent contacts customer via WhatsApp in their language within 30 minutes of NDR
- Collects one structured outcome per shipment: reschedule, address correction, switch to prepaid, RTO, opt-out
- Validates new pincode against TMS serviceability before writing
- Writes outcome back to TMS idempotently (no double reschedules)
- One WhatsApp reminder if no reply within 2 hours
- Outbound voice call if still no reply after 24 hours
- Ops console: live list, filters, conversation view, human takeover, shift metrics
- Safety: PII masked before LLM, no refund or discount promises, STOP opt-out

**Out of scope (this pilot)**
- Real WhatsApp Business messaging to actual customers (pilot uses eval endpoints)
- Refund or return processing
- Courier app integration
- Payment link generation for prepaid switch (TMS sends the link, we just trigger it)
- SLA enforcement or escalation routing beyond human takeover

---

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| TMS drops a write that succeeded | High (observed) | Double reschedule, courier penalised | Idempotency key on every write + verify-before-retry |
| Customer language mismatch | Medium | Wrong-language reply damages trust | Auto-detect on first message, re-detect on every turn |
| Abusive customers | Low | Legal / brand risk | Close politely on first abuse, never argue |
| WhatsApp Business API rate limits | Medium | Delayed outreach | Message queue, priority for oldest NDRs first |
| PII in AI logs | Medium | GDPR / legal | Phone, email, Aadhaar, PAN masked before Gemini call; raw text stored only in our DB |
| Brand makes a promise through the agent | Low | Financial liability | System prompt hard-blocks refund and discount language |

---

## Week 1 Measurement Plan (Real Rollout)

1. NDR-to-first-contact time — target under 30 minutes for 90% of NDRs
2. Customer response rate on WhatsApp vs cold call baseline (35%)
3. Outcome distribution — how many reschedule vs RTO vs no-reply
4. Write-back error rate — idempotency failures, TMS rejections
5. Agent takeover rate — how often the AI hands off to a human
