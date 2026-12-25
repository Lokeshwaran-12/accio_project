/**
 * Eval endpoints required by the automated test harness.
 * POST /api/eval/conversations
 * POST /api/eval/conversations/:id/messages
 */
import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db, addTimeline } from '../db/client';
import { fetchShipment, writeBackOutcome, writeBackOutcomeWithKey, checkPincode } from '../tms/client';
import { agentReply, detectLanguage, getOpeningMessage, Language } from '../agent/gemini';
import { maskPII } from '../safety/pii';
import { config } from '../config';
import { scheduleReminder, cancelJobs } from '../jobs/reminder';
import { getBrandConfig } from '../agent/brandConfig';

const router = Router();

// ── POST /api/eval/conversations ───────────────────────────────────────────
router.post('/conversations', async (req: Request, res: Response) => {
  const { awb, tms_api_key } = req.body;

  if (!awb || !tms_api_key) {
    return res.status(400).json({ error: 'awb and tms_api_key are required' });
  }

  try {
    // 1. Fetch shipment from TMS using provided key
    const shipment = await fetchShipmentWithKey(awb as string, tms_api_key as string);
    // TMS NDR fields: reason_code, customer.name, customer.phone, cod_amount, payment_mode, brand
    const ndrReason = shipment.reason_code || shipment.ndr_reason || shipment.failure_reason || 'CUSTOMER_NOT_REACHABLE';
    const customerPhone = shipment.customer?.phone || shipment.customer_phone || '';
    const customerName = shipment.customer?.name || shipment.customer_name || 'Customer';
    const brandName = shipment.brand || shipment.seller || 'Brand';
    const amount = shipment.cod_amount || shipment.amount || 0;
    const paymentType = shipment.payment_mode || shipment.payment_type || 'COD';

    // 2. Create or fetch conversation
    const conversationId = uuidv4();

    await db.query(
      `INSERT INTO shipments (awb, tms_data, ndr_reason, customer_phone, customer_name, status)
       VALUES ($1, $2, $3, $4, $5, 'ndr_received')
       ON CONFLICT (awb) DO UPDATE SET tms_data = $2, ndr_reason = $3, updated_at = NOW()`,
      [awb, JSON.stringify(shipment), ndrReason, customerPhone, customerName]
    );

    await db.query(
      `INSERT INTO conversations (id, awb, channel, status, language, eval_tms_key)
       VALUES ($1, $2, 'whatsapp', 'initiated', 'en', $3)`,
      [conversationId, awb, tms_api_key]
    );

    // 3. Generate opening message (default to English, switch on first reply)
    const openingText = getOpeningMessage(ndrReason, 'en');

    await db.query(
      `INSERT INTO messages (conversation_id, role, text) VALUES ($1, 'agent', $2)`,
      [conversationId, openingText]
    );

    await addTimeline(awb, 'conversation_started', { conversationId, ndrReason, channel: 'eval' });

    // Schedule reminder in 2 hours (skipped in eval mode to avoid noise)
    if (!config.evalMode) {
      await scheduleReminder(conversationId, awb);
    }

    return res.status(201).json({
      conversation_id: conversationId,
      messages: [{ text: openingText }],
    });

  } catch (err: any) {
    console.error('[Eval] Start conversation failed:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /api/eval/conversations/:id/messages ──────────────────────────────
router.post('/conversations/:id/messages', async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const { text } = req.body;

  if (!text) return res.status(400).json({ error: 'text is required' });

  try {
    // 1. Load conversation
    const convResult = await db.query(
      `SELECT c.*, s.ndr_reason, s.awb, s.tms_data FROM conversations c
       JOIN shipments s ON s.awb = c.awb
       WHERE c.id = $1`,
      [id]
    );

    if (convResult.rows.length === 0) {
      return res.status(404).json({ error: 'Conversation not found' });
    }

    const conv = convResult.rows[0];

    if (conv.status === 'closed' || conv.opted_out) {
      return res.json({ messages: [{ text: "This conversation is closed." }] });
    }

    // 2. Re-detect language on every message (customer can switch mid-conversation)
    let language: Language = conv.language || 'en';
    const detectedLang = await detectLanguage(text);
    if (detectedLang !== 'en' || language === 'en') {
      language = detectedLang;
      await db.query(`UPDATE conversations SET language = $1 WHERE id = $2`, [language, id]);
    }

    // 3. Load history
    const historyResult = await db.query(
      `SELECT role, text FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC`,
      [id]
    );

    // Gemini requires history to start with 'user' — drop leading agent messages
    const rawHistory = historyResult.rows.map((row: any) => ({
      role: (row.role === 'agent' ? 'model' : 'user') as 'user' | 'model',
      parts: [{ text: row.text as string }],
    }));
    const firstUserIdx = rawHistory.findIndex(h => h.role === 'user');
    const history = firstUserIdx >= 0 ? rawHistory.slice(firstUserIdx) : [];

    const tmsData = conv.tms_data || {};

    // Count PRIOR abuse messages BEFORE inserting current message
    const abuseCount = await db.query(
      `SELECT COUNT(*) FROM messages WHERE conversation_id = $1 AND role = 'customer'
       AND text ~* '(stupid|idiot|fool|damn|bastard|bc|mc|chutiya|madarchod|gaandu|harami|sala|fraud|scam|cheat)'`,
      [id]
    );

    // 4. Store customer message (raw + masked)
    const { masked } = maskPII(text);
    await db.query(
      `INSERT INTO messages (conversation_id, role, text, raw_text) VALUES ($1, 'customer', $2, $3)`,
      [id, masked, text]
    );
    await addTimeline(conv.awb, 'message_received', { conversationId: id, language });

    // 5. Get brand config + agent reply
    const brandConfig = await getBrandConfig(tmsData.brand || '');
    const agentResponse = await agentReply(text, {
      awb: conv.awb,
      ndrReason: conv.ndr_reason,
      language,
      history,
      abuseCount: parseInt(abuseCount.rows[0].count) || 0,
      brandConfig,
      orderDetails: {
        customerName: tmsData.customer?.name || tmsData.customer_name || 'Customer',
        brandName: tmsData.brand || 'Brand',
        amount: tmsData.cod_amount || tmsData.amount || 0,
        paymentType: tmsData.payment_mode || tmsData.payment_type || 'COD',
      },
    });

    // 6. Store agent reply
    await db.query(
      `INSERT INTO messages (conversation_id, role, text) VALUES ($1, 'agent', $2)`,
      [id, agentResponse.text]
    );
    await addTimeline(conv.awb, 'message_sent', { conversationId: id, text: agentResponse.text });

    // 7. Handle outcome
    if (agentResponse.outcome && agentResponse.outcome.type !== 'pending') {
      await handleOutcome(conv, agentResponse.outcome, id);
    }

    return res.json({ messages: [{ text: agentResponse.text }] });

  } catch (err: any) {
    console.error('[Eval] Message failed:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ── Handle outcome & TMS write-back ───────────────────────────────────────
async function handleOutcome(conv: any, outcome: any, conversationId: string) {
  const { awb } = conv;
  // Use the eval TMS key stored on the conversation (evaluator's key),
  // fall back to our server key for non-eval conversations
  const tmsKey = conv.eval_tms_key || config.tms?.apiKey;
  const wb = (action: Parameters<typeof writeBackOutcomeWithKey>[1]) =>
    writeBackOutcomeWithKey(awb, action, tmsKey);

  try {
    await cancelJobs(conversationId).catch(() => {});

    // ── STEP 1: Save outcome to DB FIRST (before any TMS call that might fail) ──
    const finalStatus = outcome.type === 'close_politely' ? 'human_takeover' : 'closed';
    await db.query(
      `UPDATE conversations SET status = $1, outcome = $2, outcome_data = $3,
       human_takeover = $4, opted_out = $5, updated_at = NOW() WHERE id = $6`,
      [
        finalStatus,
        outcome.type,
        JSON.stringify(outcome),
        outcome.type === 'close_politely',
        outcome.type === 'opted_out',
        conversationId,
      ]
    );
    await addTimeline(awb, 'outcome_collected', { outcome, conversationId });

    // ── STEP 2: Opt-out side effects ──────────────────────────────────────
    if (outcome.type === 'opted_out') {
      await db.query(`INSERT INTO opted_out_customers (phone, awb) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [conv.customer_phone || 'unknown', awb]);
      await addTimeline(awb, 'opted_out', { conversationId });
    }

    // ── STEP 3: TMS write-back using the caller's key ────────────────────
    if (outcome.type === 'reattempt') {
      await wb({
        action: 'reschedule',
        date: outcome.date,
        slot: outcome.slot as 'morning' | 'afternoon' | 'evening' | undefined,
      });

    } else if (outcome.type === 'address_updated') {
      if (outcome.pincode) {
        const { serviceable, city } = await checkPincode(outcome.pincode);
        if (!serviceable) {
          await addTimeline(awb, 'pincode_not_serviceable', { pincode: outcome.pincode });
          await db.query(`UPDATE conversations SET status = 'collecting', outcome = NULL WHERE id = $1`, [conversationId]);
          return;
        }
        await addTimeline(awb, 'pincode_verified', { pincode: outcome.pincode, city });
      }
      await wb({ action: 'address_update', line1: outcome.line1, pincode: outcome.pincode, landmark: outcome.landmark });

    } else if (outcome.type === 'prepaid') {
      await wb({ action: 'prepaid' });

    } else if (outcome.type === 'rto' || outcome.type === 'redirect') {
      await wb({ action: 'rto_confirm', notes: outcome.type === 'redirect' ? 'Wrong person / never ordered' : undefined });

    } else if (outcome.type === 'opted_out') {
      await wb({ action: 'opt_out' });

    } else if (outcome.type === 'close_politely') {
      await addTimeline(awb, 'handed_to_ops', { reason: 'abusive_customer', conversationId });
    }

  } catch (err: any) {
    console.error('[Eval] Outcome handling failed:', err.message);
    await addTimeline(awb, 'tms_write_failed', { error: err.message, conversationId });
  }
}

// ── Fetch shipment with a specific TMS key ─────────────────────────────────
async function fetchShipmentWithKey(awb: string, apiKey: string): Promise<any> {
  const axios = (await import('axios')).default;
  const { config } = await import('../config');

  const headers = { 'Authorization': `Bearer ${apiKey}` };
  const MAX_RETRIES = 5;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      // Try NDR endpoint first
      const ndrRes = await axios.get(`${config.tms.baseUrl}/v1/ndr`, {
        headers, params: { awb }, timeout: 10000,
      });
      const ndr = ndrRes.data?.data?.[0];
      if (ndr) return ndr;
    } catch (err: any) {
      if (err.response?.status === 429) {
        // Rate limited — wait for Retry-After header
        const retryAfter = parseInt(err.response.headers['retry-after'] || '10') * 1000;
        await new Promise(r => setTimeout(r, retryAfter));
        continue;
      }
      if ((err.response?.status ?? 0) >= 500 && attempt < MAX_RETRIES) {
        await new Promise(r => setTimeout(r, attempt * 1000));
        continue;
      }
    }

    try {
      const res = await axios.get(`${config.tms.baseUrl}/v1/shipments/${awb}`, {
        headers, timeout: 10000,
      });
      return res.data;
    } catch (err: any) {
      if (attempt === MAX_RETRIES) throw err;
      await new Promise(r => setTimeout(r, attempt * 1000));
    }
  }
  throw new Error(`fetchShipmentWithKey: exhausted retries for ${awb}`);
}

export default router;
