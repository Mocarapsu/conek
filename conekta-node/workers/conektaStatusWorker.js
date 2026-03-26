const os = require('os');
const pool = require('../db');
const { createSaleIfNeeded } = require('../lib/saleCreator');

const CONEKTA_SECRET_KEY = process.env.CONEKTA_SECRET_KEY || '';
const API_BASE = process.env.CONEKTA_API_BASE || 'https://api.conekta.io';

const WORKER_ID = process.env.WORKER_ID || `${os.hostname()}-${process.pid}`;
const TICK_MS = Number(process.env.WORKER_TICK_MS || 20000);
const BATCH = Number(process.env.WORKER_BATCH || 5);
const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY || 2);
const WATCHDOG_MS = Number(process.env.WORKER_WATCHDOG_MS || 20000);

const FINAL = new Set(['paid', 'expired', 'canceled', 'failed']);

function backoffSeconds(attempt) {
  const base = 30 * Math.pow(2, Math.max(0, attempt));
  return Math.min(base, 900); // cap 15 minutos
}

function deriveStatus(paymentStatus = '') {
  const s = String(paymentStatus || '').toLowerCase();
  if (s === 'paid') return 'paid';
  if (s === 'expired') return 'expired';
  if (s === 'void' || s === 'voided' || s === 'canceled') return 'canceled';
  if (s === 'declined' || s === 'fraudulent') return 'failed';
  return 'pending';
}

async function claimPending() {
  const conn = await pool.getConnection();
  try {
    const lockCondition = `status = "pending"
      AND (locked_at IS NULL OR locked_at < DATE_SUB(NOW(), INTERVAL 2 MINUTE))`;
    const [upd] = await conn.query(
      `UPDATE conekta_payments
         SET locked_at = NOW(), locked_by = ?, next_check_at = NOW()
       WHERE ${lockCondition}
       ORDER BY next_check_at ASC
       LIMIT ?`,
      [WORKER_ID, BATCH]
    );
    if (!upd.affectedRows) return [];
    const [rows] = await conn.query(
      'SELECT * FROM conekta_payments WHERE locked_by = ? AND status = "pending" ORDER BY updated_at ASC LIMIT ?',
      [WORKER_ID, BATCH]
    );
    return rows;
  } finally {
    conn.release();
  }
}

async function hasPendingDue() {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(
      `SELECT COUNT(*) AS c FROM conekta_payments
       WHERE status = "pending"
         AND (next_check_at IS NULL OR next_check_at <= NOW())
         AND (locked_at IS NULL OR locked_at < DATE_SUB(NOW(), INTERVAL 2 MINUTE))`
    );
    const c = rows?.[0]?.c || 0;
    return Number(c);
  } finally {
    conn.release();
  }
}

async function releaseLock(id, fields) {
  const conn = await pool.getConnection();
  try {
    const sets = ['locked_at = NULL', 'locked_by = NULL'];
    const params = [];
    if (fields?.next_check_at) {
      sets.push('next_check_at = ?');
      params.push(fields.next_check_at);
    }
    if (typeof fields?.status !== 'undefined') {
      sets.push('status = ?');
      params.push(fields.status);
    }
    if (fields?.raw_order) {
      sets.push('raw_order = ?');
      params.push(fields.raw_order);
    }
    if (fields?.conekta_order_id) {
      sets.push('conekta_order_id = COALESCE(conekta_order_id, ?)');
      params.push(fields.conekta_order_id);
    }
    if (fields?.updated_at) {
      sets.push('updated_at = NOW()');
    }
    if (fields?.last_check_at) {
      sets.push('last_check_at = NOW()');
    }
    if (typeof fields?.check_attempts_inc === 'number') {
      sets.push('check_attempts = check_attempts + ?');
      params.push(fields.check_attempts_inc);
    }
    const sql = `UPDATE conekta_payments SET ${sets.join(', ')} WHERE id = ? LIMIT 1`;
    params.push(id);
    await conn.execute(sql, params);
  } finally {
    conn.release();
  }
}

async function fetchOrder(orderId) {
  const auth = Buffer.from(`${CONEKTA_SECRET_KEY}:`).toString('base64');
  console.log('[worker] GET Conekta order', { orderId });
  const resp = await fetch(`${API_BASE}/orders/${encodeURIComponent(orderId)}`, {
    headers: {
      Authorization: `Basic ${auth}`,
      Accept: 'application/vnd.conekta-v2.1.0+json',
      'Accept-Language': 'es',
    },
    timeout: 15000,
  });
  const text = await resp.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { ok: resp.ok, status: resp.status, json, text };
}

async function ensureSaleForPayment(paymentId, orderId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute('SELECT * FROM conekta_payments WHERE id = ? FOR UPDATE', [paymentId]);
    const row = rows[0];
    if (!row) {
      await conn.rollback();
      return null;
    }
    if (orderId && !row.conekta_order_id) {
      await conn.execute(
        'UPDATE conekta_payments SET conekta_order_id = ? WHERE id = ? LIMIT 1',
        [orderId, paymentId]
      );
      row.conekta_order_id = orderId;
    }
    if (row.status !== 'paid') {
      await conn.commit();
      return null;
    }
    if (row.venta_id) {
      await conn.commit();
      return Number(row.venta_id);
    }
    let ventaId = null;
    try {
      ventaId = await createSaleIfNeeded(conn, row);
    } catch (err) {
      console.error('[worker] error creando venta', err);
    }
    if (ventaId) {
      await conn.execute(
        'UPDATE conekta_payments SET venta_id = ? WHERE id = ? AND (venta_id IS NULL OR venta_id = 0) LIMIT 1',
        [ventaId, paymentId]
      );
    }
    await conn.commit();
    return ventaId;
  } catch (err) {
    try { await conn.rollback(); } catch {}
    console.error('[worker] ensureSaleForPayment error', err);
    return null;
  } finally {
    conn.release();
  }
}

async function processRecord(rec) {
  const id = rec.id;
  const orderId = rec.conekta_order_id;
  if (!orderId) {
    const next = new Date(Date.now() + 60 * 1000);
    await releaseLock(id, { next_check_at: next, last_check_at: true, check_attempts_inc: 1 });
    console.warn('[worker] pendiente sin conekta_order_id', { id, reference: rec.reference });
    return;
  }

  try {
    const { ok, status, json, text } = await fetchOrder(orderId);
    console.log('[worker] respuesta conekta', { orderId, http: status, ok });
    if (!ok || !json || typeof json !== 'object') {
      const next = new Date(Date.now() + backoffSeconds(rec.check_attempts + 1) * 1000);
      await releaseLock(id, {
        next_check_at: next,
        last_check_at: true,
        check_attempts_inc: 1,
        raw_order: text,
        updated_at: true,
      });
      return;
    }

    const paymentStatus = json.payment_status || '';
    const derived = deriveStatus(paymentStatus);
    const isFinal = FINAL.has(derived);
    const next = isFinal
      ? null
      : new Date(Date.now() + backoffSeconds(rec.check_attempts + 1) * 1000);

    await releaseLock(id, {
      status: derived,
      conekta_order_id: orderId,
      raw_order: JSON.stringify(json),
      updated_at: true,
      last_check_at: true,
      check_attempts_inc: 1,
      next_check_at: next,
    });
    if (derived === 'paid') {
      await ensureSaleForPayment(id, orderId);
    }
  } catch (err) {
    const next = new Date(Date.now() + backoffSeconds(rec.check_attempts + 1) * 1000);
    await releaseLock(id, {
      next_check_at: next,
      last_check_at: true,
      check_attempts_inc: 1,
      updated_at: true,
    });
    console.error('[worker] error procesando', { orderId, err: err?.message || err });
  }
}

let running = false;
async function runTick(reason = 'timer') {
  if (running) return;
  running = true;
  try {
    console.log(`[worker] tick (${reason}) consultando pendientes...`);
    const due = await claimPending();
    if (!due.length) {
      console.log(`[worker] tick (${reason}) sin pendientes listos`);
      return;
    }
    console.log(`[worker] procesando ${due.length} pendientes (${reason})`);
    const queue = [...due];
    const runners = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async function run() {
      while (queue.length) {
        const rec = queue.shift();
        await processRecord(rec);
      }
    });
    await Promise.all(runners);
  } catch (err) {
    console.error('[worker] tick error', err);
  } finally {
    running = false;
  }
}

function startWorker() {
  if (!CONEKTA_SECRET_KEY) {
    console.warn('[worker] SIN CONEKTA_SECRET_KEY, worker no se ejecuta');
    return;
  }
  console.log(`[worker] iniciado id=${WORKER_ID} tick=${TICK_MS}ms batch=${BATCH} conc=${CONCURRENCY}`);
  runTick('startup');
  setInterval(() => { runTick('timer'); }, TICK_MS);
  setInterval(async () => {
    try {
      const pending = await hasPendingDue();
      console.log(`[worker] watchdog: pendientes programados=${pending}`);
      if (pending > 0) await runTick('watchdog');
    } catch (err) {
      console.error('[worker] watchdog error', err);
    }
  }, WATCHDOG_MS);
}

module.exports = { startWorker };
