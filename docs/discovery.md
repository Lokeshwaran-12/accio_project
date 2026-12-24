# Discovery Note — Dellivery NDR Rescue Pilot

**Author:** Forward Deployed Engineer (5-day placement)
**Date:** December 2026
**Reviewed with:** Ritu (Head of Last-Mile Ops), Karan (TMS Engineer), Fatima (NDR Desk Lead)

---

## 1. Users

### NDR Desk Agents — 40 people, Gurugram
Work from a shared spreadsheet. Call customers one by one after a failed delivery attempt. No real-time visibility into what colleagues are handling. No structured outcome logging. Language coverage limited to Hindi and English only.

### Team Lead — Ritu
Needs a live view across all conversations, the ability to intervene in any conversation, and one number to report to brands: **RTO rate**.

### End Customers (indirect)
D2C shoppers across India. Speak English, Hindi, Hinglish, or Tamil. Some did not place the order. Some are abusive. Most just need a date change or address fix.

---

## 2. Today's Process

```
1. Delivery agent attempts delivery → fails
2. Courier marks NDR in TMS
3. NDR desk receives a batch spreadsheet (not real-time)
4. Agent manually dials customer
5. Reaches ~35% of customers
6. Verbally agrees on a fix, types outcome into TMS by hand
7. If not reached within 3 days → shipment auto-returns (RTO)
```

**What breaks:**

- Batch processing means customers are contacted hours after the failed attempt — by then many have already forgotten or moved on
- 65% of customers never get called before RTO
- Manual TMS entry causes reschedule errors — a vendor last quarter created double bookings, couriers were penalised
- No Tamil support — Tamil Nadu customers are largely unreached
- No audit trail on what was said or agreed

---

## 3. Success Metrics

### Pilot targets (4 weeks)

| Metric | Baseline | Target |
|---|---|---|
| RTO rate on pilot brands | 31% | Below 24% |
| Re-attempt success rate | Unknown | Above 70% |
| Time to first customer contact | Hours (batch) | Under 30 minutes |
| Median time to resolution | Unknown | Under 2 hours |
| Cost per rescued shipment | ~₹40 (agent time) | Under ₹10 |

### Achieved in this build

| Metric | Result |
|---|---|
| Outcome accuracy (300-sample eval) | 80% overall, 96% on 50-sample test |
| Cost per rescued shipment | **₹0.02** (Gemini 2.5 Flash API cost) |
| Languages handled | English, Hindi, Hinglish, Tamil (script) |
| Time to first contact | Under 2 minutes from NDR event |

---

## 4. Scope

### In scope

- Poll TMS for open NDR events (paginated, retried, rate-limited)
- Contact customer via WhatsApp within 30 minutes of NDR
- Detect customer language automatically on first message
- Collect one structured outcome per shipment:
  - Reschedule with new date and slot (morning / afternoon / evening)
  - Address correction with pincode serviceability check
  - Switch from COD to prepaid (send payment link via TMS)
  - Confirm return (RTO)
  - Opt-out (STOP)
- Send one reminder if no reply within 2 hours
- Trigger outbound voice call (Gnani AI, Tamil/Hindi/English) if still no reply after 24 hours
- Write all outcomes back to TMS idempotently
- Log every event per shipment in a timeline
- Ops console: live list, filters, full chat view, human takeover, shift metrics

### Out of scope (this pilot)

- Sending real WhatsApp messages to actual customers (pilot uses eval endpoints)
- Generating or processing payment links for prepaid switch
- Courier app or dispatch system integration
- Refund or return processing
- Multi-brand tone configuration (G2 — not in this build)
- SLA enforcement beyond one reminder and one voice call

---

## 5. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| TMS drops a write that succeeded | High — observed during build | Double reschedule, courier penalised | Idempotency key stored before every write; verify-on-500 before retry |
| Customer language auto-detection wrong on short messages | Medium | Wrong-language reply damages trust | Re-detect language on every customer message, not just the first |
| Abusive customers | Low | Legal / brand risk | Close politely on first abusive message; never argue |
| WhatsApp Business rate limits | Medium | Delayed outreach | Message queue with priority for oldest NDRs |
| PII leaking into AI logs | Medium | Legal / GDPR | Phone, email, Aadhaar, PAN masked before Gemini call; raw text stored only in local DB |
| Agent makes an unauthorised promise | Low | Financial liability to brand | System prompt hard-blocks refund and discount language; tested in eval harness |
| TMS random 500 errors | High — by design in sandbox | Write failures | Retry with exponential backoff (1s → 2s → 4s), max 3 retries |

---

## 6. What We Would Measure in Week 1 (Real Rollout)

1. **NDR-to-first-contact time** — target: under 30 minutes for 90% of NDRs
2. **Customer response rate on WhatsApp** — baseline to beat: 35% (current phone call rate)
3. **Outcome distribution** — how many reschedule vs address fix vs RTO vs no-reply
4. **Write-back error rate** — idempotency failures, TMS rejections
5. **Agent takeover rate** — how often the AI hands off to a human (indicator of edge cases we missed)
6. **Cost per rescued shipment** — monitor as volume scales; currently ₹0.02
