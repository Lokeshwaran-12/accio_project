import { Pool } from 'pg';
import { config } from '../config';

export const db = new Pool({
  connectionString: config.db.url,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

db.on('error', (err) => {
  console.error('[DB] Unexpected error on idle client:', err);
});

export async function testDbConnection(): Promise<boolean> {
  try {
    const client = await db.connect();
    await client.query('SELECT 1');
    client.release();
    console.log('[DB] Connected to PostgreSQL');
    return true;
  } catch (err) {
    console.error('[DB] Connection failed:', err);
    return false;
  }
}

// ── Timeline helper ────────────────────────────────────────────────────────
export async function addTimeline(awb: string, eventType: string, eventData: object = {}) {
  await db.query(
    `INSERT INTO timeline (awb, event_type, event_data) VALUES ($1, $2, $3)`,
    [awb, eventType, JSON.stringify(eventData)]
  );
}
