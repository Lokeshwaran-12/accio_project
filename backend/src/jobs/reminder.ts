import { Queue, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../config';
import { db, addTimeline } from '../db/client';
import { sendWhatsAppMessage } from '../whatsapp/meta';
import { getReminderMessage, Language } from '../agent/gemini';
import { initiateVoiceCall } from '../voice/twilio-caller';

const connection = new IORedis(config.redis.url, { maxRetriesPerRequest: null });

// ── Queues ─────────────────────────────────────────────────────────────────
export const reminderQueue = new Queue('ndr-reminders', { connection });
export const voiceQueue = new Queue('ndr-voice-calls', { connection });

// ── Schedule reminder 2 hours after conversation starts ───────────────────
export async function scheduleReminder(conversationId: string, awb: string, delayMs = 2 * 60 * 60 * 1000) {
  await reminderQueue.add(
    'send-reminder',
    { conversationId, awb },
    {
      jobId: `reminder_${conversationId}`, // prevent duplicates
      delay: delayMs,
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    }
  );
  console.log(`[Reminder] Scheduled for conv ${conversationId} in ${delayMs / 60000} min`);
}

// ── Schedule voice call 24 hours after if still no response ───────────────
export async function scheduleVoiceCall(conversationId: string, awb: string, delayMs = 24 * 60 * 60 * 1000) {
  await voiceQueue.add(
    'make-voice-call',
    { conversationId, awb },
    {
      jobId: `voice_${conversationId}`,
      delay: delayMs,
      attempts: 2,
      backoff: { type: 'exponential', delay: 10000 },
    }
  );
  console.log(`[Voice] Call scheduled for conv ${conversationId} in ${delayMs / 60000} min`);
}

// ── Cancel pending jobs when conversation closes ───────────────────────────
export async function cancelJobs(conversationId: string) {
  const reminderJob = await reminderQueue.getJob(`reminder_${conversationId}`);
  const voiceJob = await voiceQueue.getJob(`voice_${conversationId}`);
  if (reminderJob) await reminderJob.remove();
  if (voiceJob) await voiceJob.remove();
}

// ── Reminder worker ────────────────────────────────────────────────────────
export const reminderWorker = new Worker(
  'ndr-reminders',
  async (job: Job) => {
    const { conversationId, awb } = job.data;

    const result = await db.query(
      `SELECT c.status, c.opted_out, c.language, c.reminder_sent, s.customer_phone
       FROM conversations c JOIN shipments s ON s.awb = c.awb
       WHERE c.id = $1`,
      [conversationId]
    );

    if (!result.rows.length) return;
    const conv = result.rows[0];

    // Skip if already closed/resolved/opted-out
    if (conv.status === 'closed' || conv.opted_out || conv.reminder_sent) {
      console.log(`[Reminder] Skipping ${conversationId} — already ${conv.status}`);
      return;
    }

    const lang = (conv.language || 'en') as Language;
    const reminderText = getReminderMessage(lang);

    // Send WhatsApp reminder
    if (conv.customer_phone) {
      await sendWhatsAppMessage(conv.customer_phone, reminderText);
    }

    // Mark reminder sent + store message
    await db.query(
      `UPDATE conversations SET reminder_sent = true, updated_at = NOW() WHERE id = $1`,
      [conversationId]
    );
    await db.query(
      `INSERT INTO messages (conversation_id, role, text) VALUES ($1, 'agent', $2)`,
      [conversationId, reminderText]
    );
    await addTimeline(awb, 'reminder_sent', { conversationId, channel: 'whatsapp' });

    // Schedule voice call for 24h if still no reply
    await scheduleVoiceCall(conversationId, awb);

    console.log(`[Reminder] Sent to ${conv.customer_phone} for conv ${conversationId}`);
  },
  { connection }
);

// ── Voice call worker ──────────────────────────────────────────────────────
export const voiceWorker = new Worker(
  'ndr-voice-calls',
  async (job: Job) => {
    const { conversationId, awb } = job.data;

    const result = await db.query(
      `SELECT c.status, c.opted_out, c.voice_attempted, c.language, s.customer_phone, s.ndr_reason
       FROM conversations c JOIN shipments s ON s.awb = c.awb
       WHERE c.id = $1`,
      [conversationId]
    );

    if (!result.rows.length) return;
    const conv = result.rows[0];

    if (conv.status === 'closed' || conv.opted_out || conv.voice_attempted) {
      console.log(`[Voice] Skipping ${conversationId} — ${conv.status}`);
      return;
    }

    if (!conv.customer_phone) return;

    await initiateVoiceCall(conv.customer_phone, awb, conv.ndr_reason, conv.language || 'en');

    // Hand to ops after voice attempt
    await db.query(
      `UPDATE conversations SET status = 'human_takeover', human_takeover = true WHERE id = $1`,
      [conversationId]
    );
    await addTimeline(awb, 'handed_to_ops', { conversationId, reason: 'no_reply_after_reminder_and_voice' });

    console.log(`[Voice] Called ${conv.customer_phone}, handed to ops`);
  },
  { connection }
);

reminderWorker.on('failed', (job, err) => {
  console.error(`[Reminder] Job failed: ${job?.id} — ${err.message}`);
});
voiceWorker.on('failed', (job, err) => {
  console.error(`[Voice] Job failed: ${job?.id} — ${err.message}`);
});
