const { randomUUID } = require('node:crypto');
const pool = require('../db');
const AppError = require('../lib/AppError');
const { getOrder, getAmounts, assertEligible, findAmount, recordRefund } = require('./orderRefunds');

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const finalFailure = new Set(['not_available', 'unsupported_bank', 'unsupported_currency', 'not_refundable',
  'no_original_transaction', 'unsupported_amount_precision', 'refund_declined', 'refund_failed', 'refund_rejected']);

function sepayConfig() {
  const { SEPAY_AUTO_REFUNDS_ENABLED: enabled, SEPAY_REFUND_TOKEN: token, SEPAY_REFUND_ENV: environment,
    SEPAY_REFUND_BANK_ACCOUNT_ID: bankId } = process.env;
  if (enabled !== '1' || !token || !uuid.test(bankId ?? '') || !['sandbox', 'production'].includes(environment)) return null;
  return { token, bankId: bankId.toLowerCase(), environment,
    host: environment === 'sandbox' ? 'https://userapi-sandbox.sepay.vn' : 'https://userapi.sepay.vn' };
}

async function call(config, path, payload, key) {
  let response;
  try {
    response = await fetch(config.host + '/v2' + path, {
      method: payload ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + config.token, ...(payload && {
        'Content-Type': 'application/json', 'X-Idempotency-Key': key,
      }) },
      ...(payload && { body: JSON.stringify(payload) }),
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new AppError(502, 'Không nhận được phản hồi từ SePay.');
  }
  const body = await response.json().catch(() => null);
  if (response.ok && body?.status === 'success' && body.data) return { data: body.data };
  const code = body?.error_code ?? body?.error?.code;
  if (payload && response.status === 422 && finalFailure.has(code)) return { failed: code };
  throw new AppError(502, 'SePay chưa xác nhận kết quả. Hệ thống sẽ tiếp tục đối soát.');
}

function originalTransaction(rows, job) {
  if (!Array.isArray(rows)) return null;
  const matched = rows.filter(row => {
    const text = [row.code, row.transaction_content].filter(value => typeof value === 'string').join(' ');
    return uuid.test(row.id || '') && String(row.bank_account_id || '').toLowerCase() === job.bank_account_id.toLowerCase()
      && row.transfer_type === 'in' && row.reference_number === job.bank_reference
      && Number(row.amount_in) === Number(job.original_amount)
      && Number(text.match(/\bAGRISMART[\s#:_-]*(\d{1,20})\b/i)?.[1]) === Number(job.order_id);
  });
  return matched.length === 1 ? matched[0].id : null;
}

function refundState(data, job) {
  if (!data || typeof data.refund_id !== 'string' || !/^[A-Za-z0-9-]{4,94}$/.test(data.refund_id)
      || (job.provider_refund_id && data.refund_id !== job.provider_refund_id)
      || String(data.transaction_id || '').toLowerCase() !== String(job.transaction_id).toLowerCase()
      || data.currency !== 'VND' || data.amount !== Number(job.amount)
      || !['pending', 'succeeded', 'failed', 'rejected'].includes(data.status)) {
    throw new AppError(502, 'Dữ liệu hoàn tiền từ SePay chưa khớp lệnh.');
  }
  return data.status;
}

async function queueSepayRefund(id, approvedAmount, adminId) {
  const config = sepayConfig();
  if (!config) throw new AppError(503, 'Chưa cấu hình hoàn tiền qua SePay.');
  if (!Number.isSafeInteger(approvedAmount) || approvedAmount <= 0) throw new AppError(400, 'Số tiền hoàn phải là số đồng nguyên dương.');
  const [[target]] = await pool.query('SELECT order_id FROM complaints WHERE id = ?', [id]);
  if (!target) throw new AppError(404, 'Không tìm thấy yêu cầu đổi trả.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const order = await getOrder(conn, target.order_id, true);
    const [[complaint]] = await conn.query(
      'SELECT * FROM complaints WHERE id = ? AND order_id = ? FOR UPDATE', [id, target.order_id],
    );
    assertEligible(order, complaint);
    const [[job]] = await conn.query('SELECT complaint_id, status FROM sepay_refund_jobs WHERE order_id = ? AND product_id = ?',
      [order.id, complaint.product_id]);
    if (job) {
      if (Number(job.complaint_id) !== id || job.status === 'failed') {
        throw new AppError(409, 'Mặt hàng đã có lệnh hoàn SePay. Hãy kiểm tra trạng thái trước.');
      }
      await conn.commit();
      return { status: job.status };
    }
    const [[recorded]] = await conn.query('SELECT id FROM order_item_refunds WHERE order_id = ? AND product_id = ?',
      [order.id, complaint.product_id]);
    if (recorded || order.payment_method !== 'banking') throw new AppError(409, 'Mặt hàng đã hoàn hoặc đơn không thanh toán qua SePay.');
    const [evidence] = await conn.query(
      `SELECT transaction_reference, transfer_amount FROM payment_webhook_events
       WHERE order_id = ? AND provider = 'sepay' AND status = 'paid'`, [order.id],
    );
    if (evidence.length !== 1 || !evidence[0].transaction_reference || Number(evidence[0].transfer_amount) !== Number(order.total)) {
      throw new AppError(409, 'Chưa có giao dịch thu SePay được xác nhận khớp với đơn.');
    }
    const { amount } = findAmount(await getAmounts(conn, order), complaint.product_id);
    if (amount !== approvedAmount) throw new AppError(409, 'Số tiền đã thay đổi. Hãy tải lại.');
    await conn.query(
      `INSERT INTO sepay_refund_jobs (complaint_id, order_id, product_id, admin_id, idempotency_key,
        environment, bank_account_id, bank_reference, original_amount, amount) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [id, order.id, complaint.product_id, adminId, `agri-refund-${id}-${randomUUID()}`, config.environment,
        config.bankId, evidence[0].transaction_reference, order.total, amount],
    );
    await conn.commit();
    return { status: 'queued' };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function complete(job, providerId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const order = await getOrder(conn, job.order_id, true);
    const [[complaint]] = await conn.query(
      'SELECT * FROM complaints WHERE id = ? AND order_id = ? FOR UPDATE', [job.complaint_id, job.order_id],
    );
    const [[current]] = await conn.query('SELECT status FROM sepay_refund_jobs WHERE complaint_id = ? FOR UPDATE', [job.complaint_id]);
    if (current.status !== 'completed') {
      assertEligible(order, complaint);
      const amounts = await getAmounts(conn, order);
      const calculated = findAmount(amounts, job.product_id);
      if (calculated.amount !== Number(job.amount)) throw new AppError(409, 'Sổ hoàn tiền cần được đối soát thủ công.');
      await recordRefund(conn, order, complaint, amounts, calculated, 'SEPAY:' + providerId, job.admin_id);
      await conn.query(
        "UPDATE sepay_refund_jobs SET provider_refund_id = ?, status = 'completed', last_error = NULL WHERE complaint_id = ?",
        [providerId, job.complaint_id],
      );
    }
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function processJob(config, id) {
  const [lease] = await pool.query(
    `UPDATE sepay_refund_jobs SET next_attempt_at = DATE_ADD(NOW(), INTERVAL 2 MINUTE)
     WHERE complaint_id = ? AND status IN ('queued','pending') AND next_attempt_at <= NOW()
       AND environment = ? AND bank_account_id = ?`, [id, config.environment, config.bankId],
  );
  if (!lease.affectedRows) return;
  const [[job]] = await pool.query('SELECT * FROM sepay_refund_jobs WHERE complaint_id = ?', [id]);
  try {
    if (!job.transaction_id) {
      const filter = new URLSearchParams({ bank_account_id: config.bankId, reference_number: job.bank_reference,
        transfer_type: 'in', per_page: '10' });
      const { data } = await call(config, '/transactions?' + filter.toString());
      const transaction = originalTransaction(data, job);
      if (!transaction) throw new AppError(502, 'Chưa tìm được giao dịch gốc khớp duy nhất.');
      await pool.query('UPDATE sepay_refund_jobs SET transaction_id = ? WHERE complaint_id = ?', [transaction, id]);
      job.transaction_id = transaction;
    }

    const result = job.provider_refund_id
      ? await call(config, `/bank-accounts/${config.bankId}/refunds/${encodeURIComponent(job.provider_refund_id)}`)
      : await call(config, `/transactions/${encodeURIComponent(job.transaction_id)}/refund`, { refund_amount: Number(job.amount) }, job.idempotency_key);
    if (result.failed) {
      await pool.query("UPDATE sepay_refund_jobs SET status = 'failed', last_error = ? WHERE complaint_id = ?", [result.failed, id]);
      return;
    }
    const state = refundState(result.data, job);
    const providerId = result.data.refund_id;
    const status = state === 'failed' || state === 'rejected' ? 'failed' : 'pending';
    await pool.query(
      'UPDATE sepay_refund_jobs SET provider_refund_id = ?, status = ?, last_error = ? WHERE complaint_id = ?',
      [providerId, status, status === 'failed' ? state : null, id],
    );
    if (state === 'succeeded') await complete(job, providerId);
  } catch (error) {
    const readable = error instanceof AppError ? error.message : 'Chưa đối soát được lệnh SePay.';
    await pool.query(
      "UPDATE sepay_refund_jobs SET last_error = ? WHERE complaint_id = ? AND status IN ('queued','pending')",
      [readable.slice(0, 120), id],
    );
  }
}

let running = false;
async function syncSepayRefundJobs() {
  const config = sepayConfig();
  if (running || !config) return;
  running = true;
  try {
    const [pending] = await pool.query(
      `SELECT complaint_id FROM sepay_refund_jobs WHERE environment = ? AND bank_account_id = ?
       AND status IN ('queued','pending') AND next_attempt_at <= NOW() ORDER BY next_attempt_at LIMIT 10`,
      [config.environment, config.bankId],
    );
    await Promise.allSettled(pending.map(job => processJob(config, job.complaint_id)));
  } finally {
    running = false;
  }
}

module.exports = { sepayConfig, queueSepayRefund, syncSepayRefundJobs, originalTransaction, refundState };
