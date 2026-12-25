import { Router, Request, Response } from 'express';
import { db } from '../db/client';

const router = Router();

// ── GET /api/ops/conversations — Live list with filters ───────────────────
router.get('/conversations', async (req: Request, res: Response) => {
  const { status, outcome, language, limit = 1000, offset = 0 } = req.query;

  let where = 'WHERE 1=1';
  const params: any[] = [];
  let idx = 1;

  if (status) { where += ` AND c.status = $${idx++}`; params.push(status); }
  if (outcome) { where += ` AND c.outcome = $${idx++}`; params.push(outcome); }
  if (language) { where += ` AND c.language = $${idx++}`; params.push(language); }

  const result = await db.query(
    `SELECT c.id, c.awb, c.status, c.outcome, c.language, c.channel,
            c.human_takeover, c.opted_out, c.reminder_sent, c.voice_attempted, c.created_at, c.updated_at,
            s.ndr_reason, s.customer_name, s.customer_phone
     FROM conversations c
     JOIN shipments s ON s.awb = c.awb
     ${where}
     ORDER BY c.created_at DESC
     LIMIT $${idx++} OFFSET $${idx++}`,
    [...params, limit, offset]
  );

  const countResult = await db.query(
    `SELECT COUNT(*) FROM conversations c JOIN shipments s ON s.awb = c.awb ${where}`,
    params
  );

  res.json({
    conversations: result.rows,
    total: parseInt(countResult.rows[0].count),
  });
});

// ── GET /api/ops/conversations/:id — Single conversation view ─────────────
router.get('/conversations/:id', async (req: Request, res: Response) => {
  const { id } = req.params;

  const [conv, messages, timeline] = await Promise.all([
    db.query(
      `SELECT c.*, s.ndr_reason, s.tms_data, s.customer_name, s.customer_phone
       FROM conversations c JOIN shipments s ON s.awb = c.awb WHERE c.id = $1`,
      [id]
    ),
    db.query(
      `SELECT id, role, text, channel, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC`,
      [id]
    ),
    db.query(
      `SELECT event_type, event_data, created_at FROM timeline WHERE awb = (
        SELECT awb FROM conversations WHERE id = $1
       ) ORDER BY created_at ASC`,
      [id]
    ),
  ]);

  if (conv.rows.length === 0) return res.status(404).json({ error: 'Not found' });

  res.json({
    conversation: conv.rows[0],
    messages: messages.rows,
    timeline: timeline.rows,
  });
});

// ── POST /api/ops/conversations/:id/takeover — Human takeover ─────────────
router.post('/conversations/:id/takeover', async (req: Request, res: Response) => {
  const { id } = req.params;

  await db.query(
    `UPDATE conversations SET human_takeover = true, status = 'human_takeover', updated_at = NOW() WHERE id = $1`,
    [id]
  );

  const conv = await db.query(`SELECT awb FROM conversations WHERE id = $1`, [id]);
  if (conv.rows.length > 0) {
    await db.query(
      `INSERT INTO timeline (awb, event_type, event_data) VALUES ($1, 'human_takeover', $2)`,
      [conv.rows[0].awb, JSON.stringify({ conversationId: id, by: 'ops_agent' })]
    );
  }

  res.json({ success: true, message: 'Conversation handed over to human agent' });
});

// ── GET /api/ops/metrics — Dashboard metrics ──────────────────────────────
router.get('/metrics', async (_req: Request, res: Response) => {
  const result = await db.query(`
    SELECT
      -- All-time totals
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE status != 'initiated') AS contacted,
      COUNT(*) FILTER (WHERE outcome IS NOT NULL) AS resolved,
      COUNT(*) FILTER (WHERE outcome IN ('reattempt', 'address_updated', 'prepaid')) AS rescued,
      AVG(EXTRACT(EPOCH FROM (updated_at - created_at))/60)
        FILTER (WHERE outcome IS NOT NULL) AS avg_resolution_minutes,

      -- Today only (IST = UTC+5:30)
      COUNT(*) FILTER (WHERE created_at >= NOW() AT TIME ZONE 'Asia/Kolkata' - INTERVAL '1 day') AS today_total,
      COUNT(*) FILTER (
        WHERE created_at >= NOW() AT TIME ZONE 'Asia/Kolkata' - INTERVAL '1 day'
        AND outcome IN ('reattempt', 'address_updated', 'prepaid')
      ) AS today_rescued
    FROM conversations
  `);

  const row = result.rows[0];
  const total = parseInt(row.total) || 1;
  const todayTotal = parseInt(row.today_total) || 0;
  const todayRescued = parseInt(row.today_rescued) || 0;

  res.json({
    total,
    contacted: parseInt(row.contacted),
    contacted_pct: Math.round((parseInt(row.contacted) / total) * 100),
    resolved: parseInt(row.resolved),
    resolved_pct: Math.round((parseInt(row.resolved) / total) * 100),
    rescued: parseInt(row.rescued),
    rescued_pct: Math.round((parseInt(row.rescued) / total) * 100),
    avg_resolution_minutes: Math.round(parseFloat(row.avg_resolution_minutes) || 0),
    // Today's rescue rate (what the UI shows as "rescued today")
    today_total: todayTotal,
    today_rescued: todayRescued,
    today_rescued_pct: todayTotal > 0 ? Math.round((todayRescued / todayTotal) * 100) : 0,
  });
});

// ── GET /api/ops/timeline/:awb — Per-shipment timeline ────────────────────
router.get('/timeline/:awb', async (req: Request, res: Response) => {
  const result = await db.query(
    `SELECT event_type, event_data, created_at FROM timeline WHERE awb = $1 ORDER BY created_at ASC`,
    [req.params.awb]
  );
  res.json({ awb: req.params.awb, timeline: result.rows });
});

export default router;
