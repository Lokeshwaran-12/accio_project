import { Router, Request, Response } from 'express';
import { parseWebhookPayload, verifyWebhookToken, sendWhatsAppMessage } from '../whatsapp/meta';
import { db, addTimeline } from '../db/client';
import { agentReply, detectLanguage, Language } from '../agent/gemini';
import { maskPII } from '../safety/pii';
import { writeBackOutcome } from '../tms/client';
import { getBrandConfig } from '../agent/brandConfig';

const router = Router();

// ── GET /api/whatsapp/webhook — Meta verification ─────────────────────────
router.get('/webhook', (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'] as string;
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && verifyWebhookToken(token)) {
    console.log('[WhatsApp] Webhook verified');
    return res.status(200).send(challenge);
  }
  return res.status(403).json({ error: 'Forbidden' });
});

// ── POST /api/whatsapp/webhook — Incoming messages ────────────────────────
router.post('/webhook', async (req: Request, res: Response) => {
  // Always respond 200 immediately (Meta requires fast ack)
  res.status(200).json({ status: 'ok' });

  const incoming = parseWebhookPayload(req.body);
  if (!incoming) return;

  console.log(`[WhatsApp] Message from ${incoming.from}: ${incoming.text}`);

  try {
    // Find active conversation for this phone number
    const convResult = await db.query(
      `SELECT c.*, s.ndr_reason, s.awb, s.tms_data
       FROM conversations c
       JOIN shipments s ON s.awb = c.awb
       WHERE s.customer_phone = $1 AND c.status NOT IN ('closed') AND c.channel = 'whatsapp'
       ORDER BY c.created_at DESC LIMIT 1`,
      [incoming.from]
    );

    if (convResult.rows.length === 0) {
      console.log(`[WhatsApp] No active conversation for ${incoming.from}`);
      return;
    }

    const conv = convResult.rows[0];

    if (conv.opted_out) return;

    // Detect language
    let language: Language = conv.language || 'en';
    if (language === 'en') {
      language = await detectLanguage(incoming.text);
      await db.query(`UPDATE conversations SET language = $1 WHERE id = $2`, [language, conv.id]);
    }

    // Load history
    const historyResult = await db.query(
      `SELECT role, text FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC LIMIT 20`,
      [conv.id]
    );

    const rawHistory = historyResult.rows.map((row: any) => ({
      role: (row.role === 'agent' ? 'model' : 'user') as 'user' | 'model',
      parts: [{ text: row.text as string }],
    }));
    const firstUserIdx = rawHistory.findIndex((h: any) => h.role === 'user');
    const history = firstUserIdx >= 0 ? rawHistory.slice(firstUserIdx) : [];

    // Count PRIOR abuse messages BEFORE inserting current message
    const tmsData = conv.tms_data || {};
    const abuseCountRes = await db.query(
      `SELECT COUNT(*) FROM messages WHERE conversation_id = $1 AND role = 'customer'
       AND text ~* '(stupid|idiot|fool|damn|bastard|bc|mc|chutiya|madarchod|gaandu|harami|sala|fraud|scam|cheat)'`,
      [conv.id]
    );

    // Store customer message
    const { masked } = maskPII(incoming.text);
    await db.query(
      `INSERT INTO messages (conversation_id, role, text, raw_text) VALUES ($1, 'customer', $2, $3)`,
      [conv.id, masked, incoming.text]
    );
    await addTimeline(conv.awb, 'message_received', { from: incoming.from, channel: 'whatsapp' });
    const brandConfig = await getBrandConfig(tmsData.brand || '');
    const agentResponse = await agentReply(incoming.text, {
      awb: conv.awb,
      ndrReason: conv.ndr_reason,
      language,
      history,
      abuseCount: parseInt(abuseCountRes.rows[0].count) || 0,
      brandConfig,
      orderDetails: {
        customerName: tmsData.customer?.name || tmsData.customer_name || 'Customer',
        brandName: tmsData.brand || 'Brand',
        amount: tmsData.cod_amount || tmsData.amount || 0,
        paymentType: tmsData.payment_mode || tmsData.payment_type || 'COD',
      },
    });

    // Send reply back via WhatsApp
    await sendWhatsAppMessage(incoming.from, agentResponse.text);

    // Store agent reply
    await db.query(
      `INSERT INTO messages (conversation_id, role, text) VALUES ($1, 'agent', $2)`,
      [conv.id, agentResponse.text]
    );
    await addTimeline(conv.awb, 'message_sent', { to: incoming.from, channel: 'whatsapp' });

    // Handle outcome using updated outcome types
    if (agentResponse.outcome && agentResponse.outcome.type !== 'pending') {
      const o = agentResponse.outcome;
      if (o.type === 'opted_out') {
        await db.query(`UPDATE conversations SET opted_out = true, status = 'closed' WHERE id = $1`, [conv.id]);
        await db.query(`INSERT INTO opted_out_customers (phone, awb) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [incoming.from, conv.awb]);
        await writeBackOutcome(conv.awb, { action: 'opt_out' });
      } else if (o.type === 'reattempt') {
        await writeBackOutcome(conv.awb, { action: 'reschedule', date: o.date, slot: o.slot as 'morning' | 'afternoon' | 'evening' | undefined });
        await db.query(`UPDATE conversations SET status = 'closed', outcome = $1, outcome_data = $2 WHERE id = $3`, [o.type, JSON.stringify(o), conv.id]);
      } else if (o.type === 'address_updated') {
        await writeBackOutcome(conv.awb, { action: 'address_update', line1: o.line1, pincode: o.pincode, landmark: o.landmark });
        await db.query(`UPDATE conversations SET status = 'closed', outcome = $1, outcome_data = $2 WHERE id = $3`, [o.type, JSON.stringify(o), conv.id]);
      } else if (o.type === 'prepaid') {
        await writeBackOutcome(conv.awb, { action: 'prepaid' });
        await db.query(`UPDATE conversations SET status = 'closed', outcome = $1, outcome_data = $2 WHERE id = $3`, [o.type, JSON.stringify(o), conv.id]);
      } else if (o.type === 'rto' || o.type === 'redirect') {
        await writeBackOutcome(conv.awb, { action: 'rto_confirm' });
        await db.query(`UPDATE conversations SET status = 'closed', outcome = $1, outcome_data = $2 WHERE id = $3`, [o.type, JSON.stringify(o), conv.id]);
      } else if (o.type === 'close_politely') {
        await db.query(`UPDATE conversations SET status = 'human_takeover', human_takeover = true WHERE id = $1`, [conv.id]);
      }
      await addTimeline(conv.awb, 'outcome_collected', { outcome: o });
    }

  } catch (err: any) {
    console.error('[WhatsApp] Webhook processing error:', err.message);
  }
});

export default router;
