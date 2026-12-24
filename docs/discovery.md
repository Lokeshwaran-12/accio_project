# Discovery Note — Dellivery NDR Rescue Pilot

**Author:** Forward Deployed Engineer (5-day placement) · **Date:** December 2026

---

## Users

**NDR Desk Agents (40 people, Gurugram)** — work from a shared spreadsheet, call customers one by one after a failed attempt. No real-time view of colleagues' work. Limited to Hindi and English only.

**Team Lead — Ritu** — needs a live view of all conversations, the ability to intervene, and one number to report to brands: RTO rate.

**End customers** — D2C shoppers across India speaking English, Hindi, Hinglish, or Tamil. Some never ordered. Some are abusive. Most need a date change or address fix.

---

## Today's Process

```
Delivery fails → courier marks NDR in TMS → desk gets batch spreadsheet (not real-time)
→ agent manually dials → reaches ~35% of customers → types outcome into TMS by hand
→ if unreached within 3 days → shipment auto-returns (RTO)
```

**What breaks:** Customers contacted hours after failure. 65% never called before RTO. Manual TMS entry causes double-bookings (couriers penalised). No Tamil support. No audit trail.

---

## Success Metrics

| Metric | Baseline | Target | Achieved |
|---|---|---|---|
| RTO rate on pilot brands | 31% | Below 24% | Measuring |
| Re-attempt success rate | — | Above 70% | 80% eval accuracy |
| Time to first contact | Hours | Under 30 min | Under 2 min |
| Cost per rescued shipment | ~₹40 (agent time) | Under ₹10 | **₹0.02** |

---

## Scope

**In scope:** Poll TMS for NDR events → auto-contact customer via WhatsApp in their language within 30 min → collect one structured outcome (reschedule / address fix / prepaid switch / RTO / opt-out) → validate pincode serviceability → write outcome to TMS idempotently → one reminder if no reply → voice call after 24h → ops console with live list, filters, human takeover, shift metrics.

**Out of scope:** Real WhatsApp to live customers (pilot uses eval endpoints), payment link generation, courier app integration, refund/return processing, per-brand config (G2).

---

## Risks

| Risk | Mitigation |
|---|---|
| TMS drops a write that succeeded | Idempotency key stored before every write; verify-on-500 before retry |
| Wrong language detection on short messages | Re-detect language on every customer message, not just the first |
| PII leaking into AI logs | Phone, email, Aadhaar, PAN masked before Gemini call |
| Agent makes an unauthorised promise | System prompt hard-blocks refund/discount language; tested in eval |
| TMS random 500 errors (by design) | Exponential backoff: 1s → 2s → 4s, max 3 retries |
| Double reschedule on retry | Idempotency key table prevents duplicate TMS writes |

---

## Week 1 Measurement Plan (Real Rollout)

1. NDR-to-first-contact time — target under 30 min for 90% of NDRs
2. Customer response rate on WhatsApp vs 35% cold-call baseline
3. Outcome distribution — reschedule vs address fix vs RTO vs no-reply
4. Write-back error rate — idempotency failures, TMS rejections
5. Agent takeover rate — indicator of edge cases the AI missed
6. Cost per rescued shipment — monitor as volume scales (currently ₹0.02)
