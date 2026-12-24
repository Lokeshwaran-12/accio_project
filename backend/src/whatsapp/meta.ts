import axios from 'axios';
import { config } from '../config';

const BASE_URL = `https://graph.facebook.com/v21.0/${config.whatsapp.phoneNumberId}`;

const headers = {
  Authorization: `Bearer ${config.whatsapp.token}`,
  'Content-Type': 'application/json',
};

// ── Send a text message ────────────────────────────────────────────────────
export async function sendWhatsAppMessage(to: string, text: string): Promise<string | null> {
  try {
    const res = await axios.post(
      `${BASE_URL}/messages`,
      {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { body: text, preview_url: false },
      },
      { headers }
    );
    const msgId = res.data?.messages?.[0]?.id;
    console.log(`[WhatsApp] Sent to ${to}: ${msgId}`);
    return msgId;
  } catch (err: any) {
    console.error('[WhatsApp] Send failed:', err.response?.data || err.message);
    return null;
  }
}

// ── Send a template message (for first outbound) ───────────────────────────
export async function sendWhatsAppTemplate(
  to: string,
  templateName: string,
  languageCode: string,
  components: object[] = []
): Promise<string | null> {
  try {
    const res = await axios.post(
      `${BASE_URL}/messages`,
      {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: templateName,
          language: { code: languageCode },
          components,
        },
      },
      { headers }
    );
    return res.data?.messages?.[0]?.id;
  } catch (err: any) {
    console.error('[WhatsApp] Template send failed:', err.response?.data || err.message);
    return null;
  }
}

// ── Parse incoming webhook payload ────────────────────────────────────────
export interface IncomingMessage {
  from: string;
  messageId: string;
  text: string;
  timestamp: number;
}

export function parseWebhookPayload(body: any): IncomingMessage | null {
  try {
    const entry = body.entry?.[0];
    const changes = entry?.changes?.[0];
    const value = changes?.value;
    const message = value?.messages?.[0];

    if (!message || message.type !== 'text') return null;

    return {
      from: message.from,
      messageId: message.id,
      text: message.text.body,
      timestamp: parseInt(message.timestamp),
    };
  } catch {
    return null;
  }
}

// ── Verify Meta webhook signature ─────────────────────────────────────────
export function verifyWebhookToken(token: string): boolean {
  return token === config.whatsapp.webhookVerifyToken;
}
