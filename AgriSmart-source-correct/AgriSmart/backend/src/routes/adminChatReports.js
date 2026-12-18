const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { positiveInt } = require('../lib/validate');

router.use(auth(), allowRoles('staff', 'manager', 'admin'));

router.get('/', asyncHandler(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT r.id, r.conversation_id, r.reporter_id, reporter.public_id AS reporter_public_id,
            reporter.name AS reporter_name, r.reported_user_id, subject.public_id AS reported_public_id,
            subject.name AS reported_name, r.message_id, r.reason, r.details, r.status,
            r.priority, r.assigned_to, assignee.name AS assignee_name,
            r.staff_note, r.created_at, r.reviewed_at, reviewer.name AS reviewer_name
     FROM buyer_seller_chat_reports r
     JOIN users reporter ON reporter.id = r.reporter_id
     JOIN users subject ON subject.id = r.reported_user_id
     LEFT JOIN users reviewer ON reviewer.id = r.reviewed_by
     LEFT JOIN users assignee ON assignee.id = r.assigned_to
     ORDER BY FIELD(r.status, 'submitted', 'reviewing', 'resolved', 'dismissed'), r.created_at DESC
     LIMIT 300`,
  );
  const ids = rows.map(row => row.id);
  const [events] = ids.length ? await pool.query(`SELECT e.*, u.name AS actor_name FROM buyer_seller_chat_report_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.report_id IN (?) ORDER BY e.created_at, e.id`, [ids]) : [[]];
  res.json(rows.map(row => ({ ...row, events: events.filter(event => event.report_id === row.id) })));
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'report_id');
  const allowed = new Set(['reviewing', 'resolved', 'dismissed']);
  const status = req.body?.status === undefined ? null : String(req.body.status);
  const priority = req.body?.priority === undefined ? null : String(req.body.priority);
  const assignedTo = req.body?.assigned_to === undefined ? undefined : (req.body.assigned_to === null || req.body.assigned_to === '' ? null : positiveInt(req.body.assigned_to, 'assigned_to'));
  const staffNote = typeof req.body?.staff_note === 'string' ? req.body.staff_note.trim().slice(0, 1000) : '';
  if (status !== null && !allowed.has(status)) throw new AppError(400, 'Trạng thái báo cáo không hợp lệ.');
  if (priority !== null && !['low','normal','high','urgent'].includes(priority)) throw new AppError(400, 'Mức độ ưu tiên không hợp lệ.');
  if (status !== null && !staffNote) throw new AppError(400, 'Nhập ghi chú nội bộ trước khi cập nhật trạng thái.');
  if (assignedTo) {
    const [[assignee]] = await pool.query("SELECT id FROM users WHERE id = ? AND role IN ('staff','manager','admin')", [assignedTo]);
    if (!assignee) throw new AppError(400, 'Chỉ giao báo cáo cho nhân viên hỗ trợ hoặc quản trị viên.');
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[current]] = await conn.query('SELECT status, priority, assigned_to, reporter_id FROM buyer_seller_chat_reports WHERE id = ? FOR UPDATE', [id]);
    if (!current) throw new AppError(404, 'Không tìm thấy báo cáo chat.');
    const nextStatus = status ?? current.status;
    const nextPriority = priority ?? current.priority;
    const nextAssignee = assignedTo === undefined ? current.assigned_to : assignedTo;
    await conn.query(`UPDATE buyer_seller_chat_reports SET status = ?, priority = ?, assigned_to = ?,
      staff_note = COALESCE(?, staff_note), reviewed_by = IF(? IS NULL, reviewed_by, ?), reviewed_at = IF(? IS NULL, reviewed_at, CURRENT_TIMESTAMP)
      WHERE id = ?`, [nextStatus, nextPriority, nextAssignee, staffNote || null, status, req.user.id, status, id]);
    if (status !== null) {
      await conn.query(`INSERT INTO buyer_seller_chat_report_events (report_id, actor_id, old_status, new_status, staff_note)
        VALUES (?, ?, ?, ?, ?)`, [id, req.user.id, current.status, nextStatus, staffNote]);
      const publicStatus = ({ reviewing: 'đang được xem xét', resolved: 'đã được xử lý', dismissed: 'không xác định vi phạm' })[nextStatus];
      await notifyUser(conn, current.reporter_id, { type: 'chat_report_update', title: 'Cập nhật báo cáo chat', message: `Báo cáo #${id} ${publicStatus}.` });
    }
    if (assignedTo !== undefined && Number(nextAssignee || 0) !== Number(current.assigned_to || 0)) {
      await conn.query(`INSERT INTO buyer_seller_chat_report_events (report_id, actor_id, old_status, new_status, staff_note)
        VALUES (?, ?, ?, ?, ?)`, [id, req.user.id, current.status, current.status, nextAssignee ? `assigned:${nextAssignee}` : 'assignment:cleared']);
    }
    if (priority !== null && nextPriority !== current.priority) {
      await conn.query(`INSERT INTO buyer_seller_chat_report_events (report_id, actor_id, old_status, new_status, staff_note)
        VALUES (?, ?, ?, ?, ?)`, [id, req.user.id, current.status, current.status, `priority:${current.priority}→${nextPriority}`]);
    }
    await conn.commit();
    res.json({ id, status: nextStatus, priority: nextPriority, assigned_to: nextAssignee });
  } catch (error) { await conn.rollback(); throw error; }
  finally { conn.release(); }
}));

module.exports = router;
