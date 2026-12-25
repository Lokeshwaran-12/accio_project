import axios, { AxiosInstance } from 'axios';
import axiosRetry from 'axios-retry';
import Bottleneck from 'bottleneck';
import { config } from '../config';
import { db } from '../db/client';

// ── Rate limiter: max 25 req/min (buffer under 30) ────────────────────────
const limiter = new Bottleneck({
  reservoir: 25,
  reservoirRefreshAmount: 25,
  reservoirRefreshInterval: 60 * 1000,
  maxConcurrent: 3,
});

// ── Axios client with retries ──────────────────────────────────────────────
const http: AxiosInstance = axios.create({
  baseURL: config.tms.baseUrl,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${config.tms.apiKey}`,
  },
});

axiosRetry(http, {
  retries: config.tms.maxRetries,
  retryDelay: axiosRetry.exponentialDelay, // 1s → 2s → 4s
  retryCondition: (error) => {
    // Retry on network errors or 5xx (TMS is flaky)
    return axiosRetry.isNetworkError(error) || (error.response?.status ?? 0) >= 500;
  },
  onRetry: (retryCount, error) => {
    console.warn(`[TMS] Retry ${retryCount} for ${error.config?.url} — ${error.message}`);
  },
});

// ── Wrapped request through rate limiter ──────────────────────────────────
async function tmsRequest<T>(method: string, url: string, data?: object, extraHeaders?: object): Promise<T> {
  return limiter.schedule(async () => {
    const res = await http.request<T>({ method, url, data, headers: extraHeaders });
    return res.data;
  });
}

// ── One-off request with a specific API key (for eval write-backs) ────────
async function tmsRequestWithKey<T>(method: string, url: string, apiKey: string, data?: object, extraHeaders?: object): Promise<T> {
  return limiter.schedule(async () => {
    const res = await http.request<T>({
      method, url, data,
      headers: {
        ...extraHeaders,
        'Authorization': `Bearer ${apiKey}`,
      },
    });
    return res.data;
  });
}

// ── Fetch all open NDR events (paginated) ─────────────────────────────────
// Docs: GET /v1/ndr?status=open|closed&page=1&per_page=50
export async function fetchAllNDRs(): Promise<any[]> {
  const all: any[] = [];
  let page = 1;
  let nextPage: number | null = 1;

  while (nextPage !== null) {
    console.log(`[TMS] Fetching NDRs page ${page}...`);
    const res: any = await tmsRequest('GET', `/v1/ndr?status=open&page=${page}&per_page=50`);
    const items: any[] = res.data || [];
    all.push(...items);

    nextPage = res.next_page ?? null;
    page = nextPage ?? page;

    if (!nextPage) break;
  }

  console.log(`[TMS] Total NDRs fetched: ${all.length}`);
  return all;
}

// ── Fetch single NDR by AWB ────────────────────────────────────────────────
// Docs: GET /v1/ndr?awb=<awb>
export async function fetchNDRByAWB(awb: string): Promise<any> {
  const res: any = await tmsRequest('GET', `/v1/ndr?awb=${awb}`);
  return res.data?.[0] || res;
}

// ── Fetch shipment status and timeline ────────────────────────────────────
// Docs: GET /v1/shipments/{awb}
export async function fetchShipment(awb: string): Promise<any> {
  return tmsRequest('GET', `/v1/shipments/${awb}`);
}

// ── Check pincode serviceability ──────────────────────────────────────────
// Docs: GET /v1/pincodes/{pincode}
export async function checkPincode(pincode: string): Promise<{ serviceable: boolean; city?: string }> {
  try {
    const res: any = await tmsRequest('GET', `/v1/pincodes/${pincode}`);
    return { serviceable: res.serviceable ?? true, city: res.city };
  } catch {
    return { serviceable: true }; // fail open
  }
}

// ── Idempotent write-back ──────────────────────────────────────────────────
export async function writeBackOutcome(awb: string, outcome: {
  action: 'reschedule' | 'address_update' | 'rto_confirm' | 'opt_out' | 'prepaid';
  date?: string;
  slot?: 'morning' | 'afternoon' | 'evening';
  line1?: string;
  address?: string;
  pincode?: string;
  landmark?: string;
  notes?: string;
}): Promise<{ success: boolean; already_done?: boolean }> {
  const idempotencyKey = `tms_write_${awb}_${outcome.action}`;

  // 1. Check if already successfully written
  const existing = await db.query(
    `SELECT status FROM idempotency_keys WHERE key = $1`,
    [idempotencyKey]
  );
  if (existing.rows.length > 0 && existing.rows[0].status === 'success') {
    console.log(`[TMS] Already written: ${idempotencyKey}, skipping`);
    return { success: true, already_done: true };
  }

  // 2. Mark as pending before attempting
  await db.query(
    `INSERT INTO idempotency_keys (key, status) VALUES ($1, 'pending')
     ON CONFLICT (key) DO UPDATE SET status = 'pending', updated_at = NOW()`,
    [idempotencyKey]
  );

  // 3. Build endpoint + payload from TMS docs
  let endpoint = '';
  let payload: object = {};

  if (outcome.action === 'reschedule') {
    // POST /v1/shipments/{awb}/reattempt {"date","slot","note"}
    endpoint = `/v1/shipments/${awb}/reattempt`;
    payload = { date: outcome.date, slot: outcome.slot, note: outcome.notes };
  } else if (outcome.action === 'address_update') {
    // POST /v1/shipments/{awb}/address {"line1","landmark","city","pincode"}
    endpoint = `/v1/shipments/${awb}/address`;
    payload = { line1: outcome.line1 || outcome.address, landmark: outcome.landmark, pincode: outcome.pincode };
  } else if (outcome.action === 'rto_confirm') {
    // POST /v1/shipments/{awb}/rto {"reason"}
    endpoint = `/v1/shipments/${awb}/rto`;
    payload = { reason: outcome.notes || 'Customer refused delivery' };
  } else if (outcome.action === 'opt_out') {
    // POST /v1/shipments/{awb}/opt-out {}
    endpoint = `/v1/shipments/${awb}/opt-out`;
    payload = {};
  } else if (outcome.action === 'prepaid') {
    // POST /v1/shipments/{awb}/payment-mode {"mode":"prepaid"}
    endpoint = `/v1/shipments/${awb}/payment-mode`;
    payload = { mode: 'prepaid' };
  }

  try {
    const result = await tmsRequest('POST', endpoint, payload, {
      'Idempotency-Key': idempotencyKey, // TMS supports this header
    });

    await db.query(
      `UPDATE idempotency_keys SET status = 'success', response_data = $2, updated_at = NOW() WHERE key = $1`,
      [idempotencyKey, JSON.stringify(result)]
    );
    console.log(`[TMS] Write-back success: ${idempotencyKey}`);
    return { success: true };

  } catch (err: any) {
    // 4. On 500 — verify if write landed anyway (TMS is flaky)
    if ((err.response?.status ?? 0) >= 500) {
      console.warn(`[TMS] Got 500, verifying if write actually landed...`);
      try {
        const shipment = await fetchShipment(awb);
        if (verifyOutcomeApplied(shipment, outcome)) {
          await db.query(
            `UPDATE idempotency_keys SET status = 'success', updated_at = NOW() WHERE key = $1`,
            [idempotencyKey]
          );
          console.log(`[TMS] Verified write landed despite 500`);
          return { success: true };
        }
      } catch (_) {}
    }

    await db.query(
      `UPDATE idempotency_keys SET status = 'failed', updated_at = NOW() WHERE key = $1`,
      [idempotencyKey]
    );
    console.error(`[TMS] Write-back failed: ${idempotencyKey} —`, err.message);
    throw err;
  }
}

// ── Write-back using a caller-supplied TMS key (for eval endpoints) ───────
export async function writeBackOutcomeWithKey(
  awb: string,
  outcome: Parameters<typeof writeBackOutcome>[1],
  apiKey: string
): Promise<{ success: boolean }> {
  const idempotencyKey = `tms_write_${awb}_${outcome.action}_${apiKey.slice(-8)}`;

  const existing = await db.query(`SELECT status FROM idempotency_keys WHERE key = $1`, [idempotencyKey]);
  if (existing.rows.length > 0 && existing.rows[0].status === 'success') {
    return { success: true };
  }

  await db.query(
    `INSERT INTO idempotency_keys (key, status) VALUES ($1, 'pending') ON CONFLICT (key) DO UPDATE SET status = 'pending', updated_at = NOW()`,
    [idempotencyKey]
  );

  let endpoint = '';
  let payload: object = {};

  if (outcome.action === 'reschedule')       { endpoint = `/v1/shipments/${awb}/reattempt`;     payload = { date: outcome.date, slot: outcome.slot, note: outcome.notes }; }
  else if (outcome.action === 'address_update') { endpoint = `/v1/shipments/${awb}/address`;    payload = { line1: outcome.line1, landmark: outcome.landmark, pincode: outcome.pincode }; }
  else if (outcome.action === 'rto_confirm') { endpoint = `/v1/shipments/${awb}/rto`;            payload = { reason: outcome.notes || 'Customer refused' }; }
  else if (outcome.action === 'opt_out')     { endpoint = `/v1/shipments/${awb}/opt-out`;        payload = {}; }
  else if (outcome.action === 'prepaid')     { endpoint = `/v1/shipments/${awb}/payment-mode`;   payload = { mode: 'prepaid' }; }

  try {
    const result = await tmsRequestWithKey('POST', endpoint, apiKey, payload, { 'Idempotency-Key': idempotencyKey });
    await db.query(`UPDATE idempotency_keys SET status = 'success', response_data = $2, updated_at = NOW() WHERE key = $1`, [idempotencyKey, JSON.stringify(result)]);
    return { success: true };
  } catch (err: any) {
    await db.query(`UPDATE idempotency_keys SET status = 'failed', updated_at = NOW() WHERE key = $1`, [idempotencyKey]);
    throw err;
  }
}

function verifyOutcomeApplied(shipment: any, outcome: any): boolean {
  const status = shipment?.status || shipment?.data?.status;
  if (outcome.action === 'reschedule') return status === 'reattempt_scheduled';
  if (outcome.action === 'rto_confirm') return status === 'rto';
  if (outcome.action === 'address_update') return !!(shipment?.updated_address || shipment?.data?.updated_address);
  return false;
}
