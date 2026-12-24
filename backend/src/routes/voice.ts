import { Router, Request, Response } from 'express';
import { buildTwiML } from '../voice/twilio-caller';
import { db, addTimeline } from '../db/client';
import { getVoiceScript } from '../voice/gnani';
import { sendWhatsAppMessage } from '../whatsapp/meta';

const router = Router();

// ── GET/POST /api/voice/twiml/:awb — Serve TwiML for the call ─────────────
router.all('/twiml/:awb', (req: Request, res: Response) => {
  const awb = req.params.awb as string;
  const lang = (req.query.lang as string) || 'en';
  const reason = (req.query.reason as string) || 'unreachable';

  const script = getVoiceScript(reason, lang);
  const twiml = buildTwiML(script, awb, lang);

  res.set('Content-Type', 'text/xml');
  res.send(twiml);
});

// ── POST /api/voice/gather/:awb — Handle keypress response ────────────────
router.post('/gather/:awb', async (req: Request, res: Response) => {
  const awb = req.params.awb as string;
  const digit = req.body.Digits;

  let responseXml = '';

  if (digit === '1') {
    // Customer pressed 1 — reschedule
    responseXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Aditi" language="en-IN">Thank you! We will reschedule your delivery. You will receive a WhatsApp message to confirm your preferred time slot. Goodbye!</Say>
  <Hangup/>
</Response>`;

    await addTimeline(awb, 'voice_keypress_reschedule', { digit, awb });

    // Find conversation and send WhatsApp follow-up
    try {
      const shipResult = await db.query(`SELECT customer_phone, ndr_reason FROM shipments WHERE awb = $1`, [awb]);
      if (shipResult.rows.length > 0) {
        const { customer_phone } = shipResult.rows[0];
        await sendWhatsAppMessage(
          customer_phone,
          "Great! You pressed 1 to reschedule. Please reply with your preferred delivery time slot:\n\n1. Morning (9AM - 12PM)\n2. Afternoon (12PM - 4PM)\n3. Evening (4PM - 7PM)"
        );
      }
    } catch (err: any) {
      console.error('[Voice] WhatsApp follow-up failed:', err.message);
    }

  } else if (digit === '2') {
    // Customer pressed 2 — human agent
    responseXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Aditi" language="en-IN">Please hold while we connect you to our delivery agent.</Say>
  <Dial>${process.env.OPS_PHONE_NUMBER || ''}</Dial>
</Response>`;

    await addTimeline(awb, 'voice_keypress_human', { digit, awb });
    await db.query(`UPDATE conversations SET human_takeover = true WHERE awb = $1`, [awb]);

  } else {
    responseXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Aditi" language="en-IN">Sorry, we did not get a valid response. We will send you a WhatsApp message. Thank you!</Say>
  <Hangup/>
</Response>`;
  }

  res.set('Content-Type', 'text/xml');
  res.send(responseXml);
});

// ── POST /api/voice/status/:awb — Twilio call status callback ─────────────
router.post('/status/:awb', async (req: Request, res: Response) => {
  const awb = req.params.awb as string;
  const { CallStatus, CallSid, CallDuration } = req.body;

  console.log(`[Voice] Call ${CallSid} status: ${CallStatus} (${CallDuration}s)`);
  await addTimeline(awb, `voice_call_${CallStatus}`, { CallSid, CallStatus, CallDuration });

  if (CallStatus === 'no-answer' || CallStatus === 'busy' || CallStatus === 'failed') {
    // Customer didn't pick up — mark for RTO review
    await db.query(
      `UPDATE conversations SET voice_attempted = true WHERE awb = $1`,
      [awb]
    );
  }

  res.status(200).send('OK');
});

export default router;
