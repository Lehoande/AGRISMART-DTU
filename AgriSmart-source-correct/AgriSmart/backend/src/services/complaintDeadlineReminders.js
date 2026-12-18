const { notifyUser } = require('./notificationService');

const ACTIVE_STATUSES = "'submitted','investigating','needs_info','undetermined'";

async function remindComplaintDeadlines(pool) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [dueSoon] = await conn.query(
      `SELECT id, user_id, assigned_to, order_id, due_at, status
       FROM complaints
       WHERE status IN (${ACTIVE_STATUSES}) AND due_at > NOW()
         AND due_at <= DATE_ADD(NOW(), INTERVAL 24 HOUR)
         AND due_reminder_sent_at IS NULL
       ORDER BY due_at LIMIT 100 FOR UPDATE`,
    );
    for (const complaint of dueSoon) {
      await conn.query('UPDATE complaints SET due_reminder_sent_at = NOW() WHERE id = ? AND due_reminder_sent_at IS NULL', [complaint.id]);
      const title = complaint.status === 'needs_info' ? 'Sắp hết hạn bổ sung khiếu nại' : 'Khiếu nại sắp đến hạn xử lý';
      const buyerMessage = complaint.status === 'needs_info'
        ? `Hồ sơ #${complaint.id} cần bạn bổ sung trước ${new Date(complaint.due_at).toLocaleString('vi-VN')}.`
        : `Hồ sơ #${complaint.id} dự kiến được xử lý trước ${new Date(complaint.due_at).toLocaleString('vi-VN')}.`;
      await notifyUser(conn, complaint.user_id, { type: 'complaint_update', title, message: buyerMessage, orderId: complaint.order_id });
      const staffIds = complaint.assigned_to
        ? [complaint.assigned_to]
        : (await conn.query("SELECT id FROM users WHERE role IN ('staff','manager','admin') ORDER BY id"))[0].map(({ id }) => id);
      for (const staffId of new Set(staffIds.map(Number))) {
        await notifyUser(conn, staffId, {
          type: 'complaint_update', title: 'Hồ sơ khiếu nại sắp đến hạn',
          message: `Hồ sơ #${complaint.id} đến hạn ${new Date(complaint.due_at).toLocaleString('vi-VN')}.`, orderId: complaint.order_id,
        });
      }
      await conn.query(
        `INSERT INTO complaint_timeline_events (complaint_id, actor_id, event_type, note, internal_only)
         VALUES (?, NULL, 'deadline_reminder', 'Đã gửi thông báo trước hạn xử lý 24 giờ.', TRUE)`, [complaint.id],
      );
    }

    const [overdue] = await conn.query(
      `SELECT id, user_id, assigned_to, order_id, due_at
       FROM complaints
       WHERE status IN (${ACTIVE_STATUSES}) AND due_at <= NOW()
         AND overdue_reminder_sent_at IS NULL
       ORDER BY due_at LIMIT 100 FOR UPDATE`,
    );
    for (const complaint of overdue) {
      await conn.query('UPDATE complaints SET overdue_reminder_sent_at = NOW() WHERE id = ? AND overdue_reminder_sent_at IS NULL', [complaint.id]);
      await notifyUser(conn, complaint.user_id, {
        type: 'complaint_update', title: 'Hồ sơ khiếu nại đang quá hạn',
        message: `Hồ sơ #${complaint.id} đã quá hạn dự kiến. Bộ phận phụ trách đã được nhắc xử lý.`, orderId: complaint.order_id,
      });
      const staffIds = complaint.assigned_to
        ? [complaint.assigned_to]
        : (await conn.query("SELECT id FROM users WHERE role IN ('staff','manager','admin') ORDER BY id"))[0].map(({ id }) => id);
      for (const staffId of new Set(staffIds.map(Number))) {
        await notifyUser(conn, staffId, {
          type: 'complaint_update', title: 'Hồ sơ khiếu nại đã quá hạn',
          message: `Hồ sơ #${complaint.id} quá hạn từ ${new Date(complaint.due_at).toLocaleString('vi-VN')}.`, orderId: complaint.order_id,
        });
      }
      await conn.query(
        `INSERT INTO complaint_timeline_events (complaint_id, actor_id, event_type, note, internal_only)
         VALUES (?, NULL, 'deadline_overdue', 'Đã gửi thông báo quá hạn cho người mua và bộ phận phụ trách.', TRUE)`, [complaint.id],
      );
    }

    await conn.commit();
    return { dueSoon: dueSoon.length, overdue: overdue.length };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

module.exports = { remindComplaintDeadlines };
