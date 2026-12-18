const pool = require('../db');

const root = 'https://exp.host/--/api/v2/push';

async function expo(path, body) {
  const response = await fetch(root + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Expo Push HTTP ${response.status}`);
  const result = await response.json();
  if (!result.data) throw new Error('Expo Push response did not include data');
  return result.data;
}

function retry(id, attempts) {
  const delay = Math.min(60 * 15, 30 * 2 ** attempts);
  return pool.query(
    `UPDATE push_outbox SET status = IF(attempts >= 8, 'failed', 'queued'),
       next_attempt_at = DATE_ADD(NOW(), INTERVAL ? SECOND) WHERE id = ?`, [delay, id],
  );
}

async function finish(job, result) {
  const error = result?.details?.error;
  if (error === 'DeviceNotRegistered') {
    await pool.query('UPDATE push_devices SET active = FALSE WHERE id = ? AND user_id = ? AND token = ?',
      [job.device_id, job.user_id, job.token]);
  }
  if (error === 'MessageRateExceeded') return retry(job.id, job.attempts);
  await pool.query('UPDATE push_outbox SET status = ? WHERE id = ?', [result?.status === 'ok' ? 'sent' : 'failed', job.id]);
}

async function processJob(id) {
  const [claim] = await pool.query(
    `UPDATE push_outbox SET attempts = attempts + 1, next_attempt_at = DATE_ADD(NOW(), INTERVAL 2 MINUTE)
     WHERE id = ? AND status = 'queued' AND next_attempt_at <= NOW() AND attempts < 8`, [id],
  );
  if (!claim.affectedRows) return;

  const [[job]] = await pool.query(
    `SELECT j.*, d.token, d.active, (d.user_id = n.user_id) AS same_user, n.user_id, n.order_id, n.conversation_id, n.message_id, u.role
     FROM push_outbox j JOIN push_devices d ON d.id = j.device_id JOIN notifications n ON n.id = j.notification_id
     JOIN users u ON u.id = n.user_id WHERE j.id = ?`, [id],
  );
  if (!job) return;
  if (!job.active || !job.same_user || !['customer', 'seller'].includes(job.role)) return finish(job, null);
  try {
    if (job.ticket_id) {
      const receipts = await expo('/getReceipts', { ids: [job.ticket_id] });
      const receipt = receipts[job.ticket_id];
      return receipt ? finish(job, receipt) : retry(id, job.attempts);
    }
    // Keep lock-screen content generic, even if a device signs out before a push arrives.
    const data = await expo('/send', [{
      to: job.token, title: 'AgriSmart', body: 'Bạn có cập nhật mới. Mở AgriSmart để xem.',
      channelId: 'orders', sound: 'default', ttl: 3600,
      data: { kind: 'agri-update', ...(job.order_id ? { orderId: Number(job.order_id) } : {}), ...(job.conversation_id ? { conversationId: Number(job.conversation_id) } : {}), ...(job.message_id ? { messageId: Number(job.message_id) } : {}) },
    }]);
    const ticket = data[0];
    if (ticket?.status !== 'ok' || !ticket.id) return finish(job, ticket);
    await pool.query(
      'UPDATE push_outbox SET ticket_id = ?, next_attempt_at = DATE_ADD(NOW(), INTERVAL 15 MINUTE) WHERE id = ?', [ticket.id, id],
    );
  } catch {
    await retry(id, job.attempts);
  }
}

let running = false;
async function drainPushOutbox() {
  if (running || process.env.EXPO_PUSH_ENABLED !== '1') return;
  running = true;
  try {
    await pool.query("UPDATE push_outbox SET status = 'failed' WHERE status = 'queued' AND (created_at < NOW() - INTERVAL 24 HOUR OR (attempts >= 8 AND next_attempt_at <= NOW()))");
    const [jobs] = await pool.query(
      "SELECT id FROM push_outbox WHERE status = 'queued' AND next_attempt_at <= NOW() AND attempts < 8 ORDER BY id LIMIT 24",
    );
    for (let start = 0; start < jobs.length; start += 4) {
      await Promise.all(jobs.slice(start, start + 4).map(job => processJob(job.id)));
    }
  } finally {
    running = false;
  }
}

module.exports = { drainPushOutbox };
