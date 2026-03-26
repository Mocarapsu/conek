const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const pool = require('../db');
const { createSaleIfNeeded } = require('../lib/saleCreator');

const router = express.Router();

// raw parser to keep the exact body (needed for signature verification)
router.use(express.raw({ type: 'application/json' }));

const FINAL_STATUSES = new Set(['paid', 'expired', 'canceled', 'failed']);
const SKIP_SIGNATURE_VERIFY = true;

function loadPublicKey() {
  const pem = process.env.CONEKTA_WEBHOOK_PUBLIC_KEY_PEM || '';
  const pemPath = process.env.CONEKTA_WEBHOOK_PUBLIC_KEY_PATH || '';
  let raw = '';
  if (pem) {
    raw = pem;
  } else if (pemPath) {
    const abs = path.isAbsolute(pemPath) ? pemPath : path.resolve(__dirname, pemPath);
    if (fs.existsSync(abs)) raw = fs.readFileSync(abs, 'utf8');
  }
  return raw ? raw.replace(/\\n/g, '\n') : null;
}
const PUBLIC_KEY = loadPublicKey();

function normalizeDigestHeader(digestHeader = '') {
  if (!digestHeader) return '';
  const val = String(digestHeader || '').trim();
  const parts = val.split('=');
  if (parts.length >= 2 && parts[0].toLowerCase().startsWith('sha')) {
    return parts.slice(1).join('=');
  }
  return val;
}

function verifyDigest(rawBody, digestHeader) {
  const digest = normalizeDigestHeader(digestHeader);
  if (!digest) return false;
  if (!PUBLIC_KEY) return false;
  try {
    const signature = Buffer.from(digest, 'base64');
    return crypto.verify('RSA-SHA256', rawBody, PUBLIC_KEY, signature);
  } catch {
    return false;
  }
}

function mapStatusFromEvent(eventType = '') {
  const t = String(eventType || '').toLowerCase();
  if (t.includes('.paid')) return 'paid';
  if (t.includes('.expired')) return 'expired';
  if (t.includes('.declined') || t.includes('.fraudulent')) return 'failed';
  if (t.includes('.canceled') || t.includes('.voided')) return 'canceled';
  return 'pending';
}

function extractIds(evt) {
  const obj = evt?.data?.object || {};
  const orderId = obj.order_id || obj.id || null;
  const ref = obj.metadata?.ref || null;
  return { orderId, ref };
}

async function updatePayment({ orderId, ref, status, rawJson }) {
  if (!orderId && !ref) return;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute(
      'SELECT * FROM conekta_payments WHERE (conekta_order_id = ? OR reference = ?) LIMIT 1 FOR UPDATE',
      [orderId, ref]
    );
    const row = rows[0];
    if (!row) {
      console.warn('[webhook] payment not found', { orderId, ref });
      await conn.rollback();
      return;
    }
    const currentStatus = row.status || 'pending';
    const isCurrentFinal = FINAL_STATUSES.has(currentStatus);
    const statusToSet = isCurrentFinal ? currentStatus : status || currentStatus;

    const fields = [];
    const params = [];
    if (!isCurrentFinal && status && status !== currentStatus) {
      fields.push('status = ?');
      params.push(statusToSet);
    }
    if (!row.conekta_order_id && orderId) {
      fields.push('conekta_order_id = ?');
      params.push(orderId);
    }
    fields.push('raw_order = ?');
    params.push(rawJson);
    fields.push('updated_at = NOW()');
    if (FINAL_STATUSES.has(statusToSet)) {
      fields.push('next_check_at = NULL', 'locked_at = NULL', 'locked_by = NULL');
    } else {
      fields.push('next_check_at = DATE_ADD(NOW(), INTERVAL 30 SECOND)');
    }
    if (!fields.length) {
      await conn.commit();
      return;
    }
    params.push(row.id);
    const sql = `UPDATE conekta_payments SET ${fields.join(', ')} WHERE id = ? LIMIT 1`;
    await conn.execute(sql, params);

    const effectiveStatus = statusToSet || currentStatus;
    let ventaId = row.venta_id ? Number(row.venta_id) : 0;
    
    // 🔥 EL HACK FINAL: Le quitamos la restricción. Siempre que diga 'paid', manda actualizar la tabla ventas.
    if (effectiveStatus === 'paid') {
      try {
        ventaId = await createSaleIfNeeded(conn, { ...row, status: effectiveStatus });
        if (ventaId) {
          await conn.execute(
            'UPDATE conekta_payments SET venta_id = ? WHERE id = ? AND (venta_id IS NULL OR venta_id = 0) LIMIT 1',
            [ventaId, row.id]
          );
        }
      } catch (err) {
        console.error('[webhook] error creando venta', err);
      }
    }
    await conn.commit();
  } catch (err) {
    try {
      await conn.rollback();
    } catch {}
    throw err;
  } finally {
    conn.release();
  }
}

router.post('/', async (req, res) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
  const digestHeader = req.headers['digest'] || req.get('DIGEST') || '';
  const env = process.env.NODE_ENV || 'production';
  const skipVerify = env === 'development' && SKIP_SIGNATURE_VERIFY;

  if (!skipVerify) {
    const ok = verifyDigest(rawBody, digestHeader);
    if (!ok) return res.status(401).send('invalid signature');
  }

  res.status(200).send('ok'); // respond asap

  try {
    const evt = JSON.parse(rawBody.toString('utf8') || '{}');
    const { orderId, ref } = extractIds(evt);
    const mapped = mapStatusFromEvent(evt?.type || '');
    await updatePayment({
      orderId,
      ref,
      status: mapped,
      rawJson: JSON.stringify(evt),
    });
  } catch (err) {
    console.error('[webhook] processing error', err);
  }
});

module.exports = router;