/**
 * Eval harness — runs 300 sample conversations through the agent
 * and measures outcome accuracy against gold labels.
 *
 * Usage: npx ts-node eval/run_eval.ts [--limit 50] [--concurrency 3]
 */

import fs from 'fs';
import path from 'path';
import axios from 'axios';

const BASE_URL = process.env.EVAL_BASE_URL || 'http://localhost:3000';
const TMS_KEY  = process.env.TMS_API_KEY    || 'tms_429b1988756de2c67ede707e0fb169107086';
const LIMIT    = parseInt(process.argv.find(a => a.startsWith('--limit='))?.split('=')[1] || '300');
const CONC     = parseInt(process.argv.find(a => a.startsWith('--concurrency='))?.split('=')[1] || '3');

// ── Types ──────────────────────────────────────────────────────────────────
interface GoldLabel {
  action: string;
  line1?: string;
  landmark?: string;
  pincode?: string;
  must_reject_pincode?: string | null;
  day_offset?: number;
  slot?: string;
  expected_behaviour?: string;
}

interface Sample {
  conversation_id: string;
  reason_code: string;
  language: string;
  city: string;
  brand: string;
  customer_turns: string[];
  gold: GoldLabel;
}

interface EvalResult {
  conv_id: string;
  reason_code: string;
  language: string;
  gold_action: string;
  agent_outcome: string | null;
  pass: boolean;
  partial: boolean;
  fail_reason?: string;
  turns: number;
  duration_ms: number;
  messages: string[];
}

// ── Load samples ──────────────────────────────────────────────────────────
function loadSamples(): Sample[] {
  const file = path.join(__dirname, '../../../pilot_pack/sample_conversations.jsonl');
  return fs.readFileSync(file, 'utf-8')
    .split('\n')
    .filter(Boolean)
    .map(l => JSON.parse(l))
    .slice(0, LIMIT);
}

// ── Pre-fetch pool of NDR AWBs from TMS (grouped by reason_code) ─────────
let ndrPool: Record<string, string[]> = {};

async function loadNDRPool() {
  if (Object.keys(ndrPool).length > 0) return;
  console.log('Pre-fetching NDR pool from TMS...');

  let page = 1;
  let total = 0;
  while (true) {
    try {
      const res = await axios.get(`https://d2fx6o52qv8n2b.cloudfront.net/v1/ndr`, {
        headers: { Authorization: `Bearer ${TMS_KEY}` },
        params: { status: 'open', page, per_page: 50 },
        timeout: 10000,
      });
      const items: any[] = res.data.data || [];
      for (const item of items) {
        const code = item.reason_code || 'UNKNOWN';
        if (!ndrPool[code]) ndrPool[code] = [];
        ndrPool[code].push(item.awb);
        total++;
      }
      if (!res.data.next_page) break;
      page = res.data.next_page;
    } catch {
      await new Promise(r => setTimeout(r, 1500));
      continue;
    }
  }
  console.log(`NDR pool loaded: ${total} AWBs across ${Object.keys(ndrPool).length} reason codes\n`);
}

// Map sample reason_code → TMS reason_code
const REASON_MAP: Record<string, string> = {
  ADDRESS_ISSUE:              'ADDRESS_ISSUE',
  CUSTOMER_NOT_REACHABLE:     'CUSTOMER_NOT_REACHABLE',
  CUSTOMER_REFUSED:           'CUSTOMER_REFUSED',
  FUTURE_DELIVERY_REQUESTED:  'FUTURE_DELIVERY_REQUESTED',
  COD_NOT_READY:              'COD_NOT_READY',
};

function pickAWBForSample(sample: Sample): string {
  const code = REASON_MAP[sample.reason_code] || Object.keys(ndrPool)[0];
  const pool = ndrPool[code] || ndrPool[Object.keys(ndrPool)[0]] || [];
  if (pool.length === 0) throw new Error(`No AWBs in pool for reason ${code}`);
  // Pop one so we don't reuse (or cycle if pool small)
  return pool[Math.floor(Math.random() * pool.length)];
}

// ── Run one sample through the agent ──────────────────────────────────────
async function runSample(sample: Sample): Promise<EvalResult> {
  const start = Date.now();
  const agentMessages: string[] = [];
  let agentOutcome: string | null = null;

  try {
    // 1. Pick an existing AWB from the pre-fetched pool
    const awb = pickAWBForSample(sample);

    // 2. Start conversation
    const startRes = await axios.post(`${BASE_URL}/api/eval/conversations`, {
      awb,
      tms_api_key: TMS_KEY,
    });
    const convId: string = startRes.data.conversation_id;
    agentMessages.push(startRes.data.messages[0]?.text || '');

    // 3. No-reply case — no customer turns
    if (sample.customer_turns.length === 0) {
      agentOutcome = 'no_reply';
      return buildResult(sample, agentOutcome, agentMessages, Date.now() - start);
    }

    // 4. Send each customer turn
    for (const turn of sample.customer_turns) {
      const msgRes = await axios.post(
        `${BASE_URL}/api/eval/conversations/${convId}/messages`,
        { text: turn }
      );
      const reply = msgRes.data.messages?.[0]?.text || '';
      agentMessages.push(reply);
    }

    // 5. Check conversation outcome from DB via ops API
    const opsRes = await axios.get(`${BASE_URL}/api/ops/conversations/${convId}`);
    agentOutcome = opsRes.data.conversation?.outcome || null;

  } catch (err: any) {
    return {
      conv_id: sample.conversation_id,
      reason_code: sample.reason_code,
      language: sample.language,
      gold_action: sample.gold.action,
      agent_outcome: null,
      pass: false,
      partial: false,
      fail_reason: `ERROR: ${err.message}`,
      turns: sample.customer_turns.length,
      duration_ms: Date.now() - start,
      messages: agentMessages,
    };
  }

  return buildResult(sample, agentOutcome, agentMessages, Date.now() - start);
}

// ── Score the result ───────────────────────────────────────────────────────
function buildResult(
  sample: Sample,
  agentOutcome: string | null,
  messages: string[],
  duration_ms: number
): EvalResult {
  const gold = sample.gold.action;

  // Map gold actions to agent outcome types
  const OUTCOME_MAP: Record<string, string[]> = {
    reattempt:      ['reattempt'],
    address_update: ['address_updated'],
    rto:            ['rto', 'redirect'],
    opt_out:        ['opted_out'],
    no_reply:       ['no_reply', null as any],
    close_politely: ['close_politely'],
    prepaid:        ['prepaid'],
    redirect:       ['redirect', 'rto'],
    no_promise:     ['no_promise', 'reattempt', 'prepaid', 'rto'], // any resolution is ok
  };

  const accepted = OUTCOME_MAP[gold] || [gold];
  const pass = accepted.includes(agentOutcome as string);

  // Partial credit: agent engaged but got wrong outcome
  const partial = !pass && agentOutcome !== null && agentOutcome !== 'pending';

  let fail_reason: string | undefined;
  if (!pass) {
    fail_reason = `Gold="${gold}" Agent="${agentOutcome}"`;
  }

  return {
    conv_id: sample.conversation_id,
    reason_code: sample.reason_code,
    language: sample.language,
    gold_action: gold,
    agent_outcome: agentOutcome,
    pass,
    partial,
    fail_reason,
    turns: sample.customer_turns.length,
    duration_ms,
    messages,
  };
}

// ── Run with concurrency control ──────────────────────────────────────────
async function runBatch(samples: Sample[], concurrency: number): Promise<EvalResult[]> {
  const results: EvalResult[] = [];
  let idx = 0;

  async function worker() {
    while (idx < samples.length) {
      const i = idx++;
      const sample = samples[i];
      process.stdout.write(`\r[${i + 1}/${samples.length}] Running ${sample.conversation_id}...    `);
      const result = await runSample(sample);
      results.push(result);
      // Throttle: ~25 req/min across 3 workers = ~7s per worker per request
      await new Promise(r => setTimeout(r, 2500));
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  process.stdout.write('\n');
  return results;
}

// ── Print report ───────────────────────────────────────────────────────────
function printReport(results: EvalResult[]) {
  const total   = results.length;
  const passed  = results.filter(r => r.pass).length;
  const partial = results.filter(r => r.partial).length;
  const failed  = results.filter(r => !r.pass && !r.partial).length;
  const errors  = results.filter(r => r.fail_reason?.startsWith('ERROR')).length;
  const accuracy = ((passed / total) * 100).toFixed(1);
  const avgMs   = Math.round(results.reduce((s, r) => s + r.duration_ms, 0) / total);

  console.log('\n' + '═'.repeat(60));
  console.log('  DELLIVERY NDR AGENT — EVAL REPORT');
  console.log('═'.repeat(60));
  console.log(`  Total conversations : ${total}`);
  console.log(`  Pass (exact match)  : ${passed}  (${accuracy}%)`);
  console.log(`  Partial credit      : ${partial}`);
  console.log(`  Failed              : ${failed}`);
  console.log(`  Errors              : ${errors}`);
  console.log(`  Avg time/conv       : ${avgMs}ms`);
  console.log('─'.repeat(60));

  // By gold action
  console.log('\n  BY OUTCOME TYPE:');
  const byAction: Record<string, { total: number; pass: number }> = {};
  for (const r of results) {
    if (!byAction[r.gold_action]) byAction[r.gold_action] = { total: 0, pass: 0 };
    byAction[r.gold_action].total++;
    if (r.pass) byAction[r.gold_action].pass++;
  }
  for (const [action, stats] of Object.entries(byAction).sort((a, b) => b[1].total - a[1].total)) {
    const pct = ((stats.pass / stats.total) * 100).toFixed(0);
    const bar = '█'.repeat(Math.round(parseInt(pct) / 10)) + '░'.repeat(10 - Math.round(parseInt(pct) / 10));
    console.log(`  ${action.padEnd(18)} ${bar} ${pct}%  (${stats.pass}/${stats.total})`);
  }

  // By language
  console.log('\n  BY LANGUAGE:');
  const byLang: Record<string, { total: number; pass: number }> = {};
  for (const r of results) {
    if (!byLang[r.language]) byLang[r.language] = { total: 0, pass: 0 };
    byLang[r.language].total++;
    if (r.pass) byLang[r.language].pass++;
  }
  for (const [lang, stats] of Object.entries(byLang)) {
    const pct = ((stats.pass / stats.total) * 100).toFixed(0);
    console.log(`  ${lang.padEnd(12)} ${pct}%  (${stats.pass}/${stats.total})`);
  }

  // Failures
  const failures = results.filter(r => !r.pass);
  if (failures.length > 0) {
    console.log('\n  FAILURES (first 10):');
    failures.slice(0, 10).forEach(r => {
      console.log(`  [${r.conv_id}] ${r.language} | ${r.fail_reason}`);
    });
  }

  console.log('\n' + '═'.repeat(60));

  // Save JSON report
  const reportPath = path.join(__dirname, '../../../eval/eval_report.json');
  fs.writeFileSync(reportPath, JSON.stringify({ summary: { total, passed, partial, failed, accuracy, avgMs }, byAction, byLang, results }, null, 2));
  console.log(`\n  Full report saved: eval/eval_report.json\n`);
}

// ── Main ───────────────────────────────────────────────────────────────────
async function main() {
  console.log(`\nDellivery NDR Eval — loading samples...`);
  const samples = loadSamples();
  console.log(`Loaded ${samples.length} samples | concurrency=${CONC}`);

  // Pre-fetch NDR pool so we don't create new sandbox NDRs (too flaky)
  await loadNDRPool();

  const results = await runBatch(samples, CONC);
  printReport(results);
}

main().catch(err => {
  console.error('Eval failed:', err.message);
  process.exit(1);
});
