import twilio from 'twilio';
import { config } from '../config';
import { getVoiceScript } from './gnani';
import { addTimeline } from '../db/client';
import { db } from '../db/client';

const client = twilio(config.twilio.accountSid, config.twilio.authToken);

// ── Initiate outbound voice call ───────────────────────────────────────────
export async function initiateVoiceCall(
  toPhone: string,
  awb: string,
  ndrReason: string,
  language: string
): Promise<string | null> {
  try {
    const script = getVoiceScript(ndrReason, language);

    // TwiML that speaks the message in the customer's language
    const twiml = buildTwiML(script, awb, language);
    const twimlUrl = `${config.publicUrl}/api/voice/twiml/${awb}?lang=${language}&reason=${encodeURIComponent(ndrReason)}`;

    const call = await client.calls.create({
      to: toPhone,
      from: config.twilio.phoneNumber,
      url: twimlUrl,
      statusCallback: `${config.publicUrl}/api/voice/status/${awb}`,
      statusCallbackMethod: 'POST',
      timeout: 30,
    });

    console.log(`[Voice] Call initiated to ${toPhone}: ${call.sid}`);
    await addTimeline(awb, 'voice_call_initiated', {
      callSid: call.sid,
      to: toPhone,
      language,
      ndrReason,
    });

    await db.query(
      `UPDATE conversations SET voice_attempted = true WHERE awb = $1 AND status NOT IN ('closed')`,
      [awb]
    );

    return call.sid;
  } catch (err: any) {
    console.error('[Voice] Call failed:', err.message);
    await addTimeline(awb, 'voice_call_failed', { error: err.message, to: toPhone });
    return null;
  }
}

// ── Build TwiML for the call ───────────────────────────────────────────────
export function buildTwiML(script: string, awb: string, language: string): string {
  const langMap: Record<string, string> = {
    ta: 'ta-IN',
    hi: 'hi-IN',
    hinglish: 'hi-IN',
    en: 'en-IN',
  };
  const voiceLang = langMap[language] || 'en-IN';

  // Use Amazon Polly voices for Indian languages via Twilio
  const voiceMap: Record<string, string> = {
    'ta-IN': 'Polly.Aditi',   // Hindi Indian female (closest available)
    'hi-IN': 'Polly.Aditi',   // Hindi Indian female
    'en-IN': 'Polly.Aditi',   // Indian English female
  };
  const voice = voiceMap[voiceLang] || 'Polly.Aditi';

  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="${voice}" language="${voiceLang}">${script}</Say>
  <Gather numDigits="1" action="${config.publicUrl}/api/voice/gather/${awb}" method="POST" timeout="10">
    <Say voice="${voice}" language="${voiceLang}">Press 1 to reschedule. Press 2 to speak with an agent.</Say>
  </Gather>
  <Say voice="${voice}" language="${voiceLang}">We did not receive your input. We will try to reach you again. Thank you.</Say>
</Response>`;
}
