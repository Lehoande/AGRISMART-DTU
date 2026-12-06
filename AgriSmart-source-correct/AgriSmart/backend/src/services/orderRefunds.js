const AppError = require('../lib/AppError');
const { refundAmounts } = require('./refundAmounts');
const { earnedPoints } = require('./loyaltyPoints');
const { notifyUser } = require('./notificationService');

const issueType = 'Yêu cầu đổi trả / hoàn tiền';

async function getOrder(db, id, lock = false) {
  const [[order]] = await db.query(
    `SELECT o.*, COALESCE(o.discount_seller_id, m.seller_id) AS discount_seller_id
     FROM orders o JOIN users u ON u.id = o.user_id LEFT JOIN promotions m ON m.code = o.discount_code
     WHERE o.id = ?${lock ? ' FOR UPDATE' : ''}`, [id],
  );
  return order;
}

async function getAmounts(db, order) {
  const [lines] = await db.query(
    `SELECT oi.product_id, oi.unit_price, oi.quantity, p.seller_id
     FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
     WHERE oi.order_id = ? ORDER BY oi.id`, [order.id],
  );
  const amounts = refundAmounts(order, lines);
  const cashTotal = amounts.reduce((sum, line) => sum + Math.round(line.amount * 100), 0);
  if (amounts.some(line => line.amount < 0) || cashTotal > Math.round(Number(order.total) * 100)) {
    throw new AppError(409, 'Dữ liệu tiền hàng không khớp số tiền đã thanh toán.');
  }
  return amounts;
}

function findAmount(amounts, productId) {
  const lines = amounts.filter(line => line.productId === Number(productId));
  if (!lines.length) throw new AppError(409, 'Không tìm thấy mặt hàng để hoàn.');
  return {
    amount: Math.round(lines.reduce((sum, line) => sum + line.amount, 0) * 100) / 100,
    pointsRestored: lines.reduce((sum, line) => sum + line.pointsRestored, 0),
  };
}

function assertEligible(order, complaint) {
  if (!order || order.status !== 'completed' || order.payment_status !== 'paid' || !complaint
      || complaint.issue_type !== issueType || complaint.return_status !== 'received'
      || !['submitted', 'investigating'].includes(complaint.status) || !complaint.product_id
      || Number(order.user_id) !== Number(complaint.user_id)) {
    throw new AppError(409, 'Yêu cầu hiện chưa đủ điều kiện hoặc đã được xử lý.');
  }
}

async function recordRefund(conn, order, complaint, amounts, refund, reference, adminId) {
  const { amount, pointsRestored } = refund;
  const [[ledger]] = await conn.query(
    `SELECT
       COALESCE((SELECT points FROM buyer_points_ledger WHERE order_id = ? AND entry_type = 'earned'), 0) AS earned,
       COALESCE(SUM(amount), 0) AS cash_refunded, COALESCE(SUM(points_reversed), 0) AS reversed
     FROM order_item_refunds WHERE order_id = ?`, [order.id, order.id],
  );
  const merchandisePaid = amounts.reduce((sum, line) => sum + Math.round(line.amount * 100), 0);
  const remaining = (merchandisePaid - Math.round(Number(ledger.cash_refunded) * 100) - Math.round(amount * 100)) / 100;
  const pointsReversed = Math.max(0, Number(ledger.earned) - Number(ledger.reversed) - earnedPoints(remaining));
  if (reference) await conn.query('INSERT INTO refund_transfer_references(reference) VALUES (?)', [reference]);
  const [inserted] = await conn.query(
    `INSERT INTO order_item_refunds
     (complaint_id, order_id, product_id, buyer_id, amount, points_restored, points_reversed, transfer_reference, recorded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [complaint.id, order.id, complaint.product_id, order.user_id, amount, pointsRestored, pointsReversed, reference || null, adminId],
  );
  await conn.query("UPDATE complaints SET status = 'resolved' WHERE id = ?", [complaint.id]);
  await notifyUser(conn, order.user_id, {
    type: 'order_status', title: `Đơn #${order.id}: Đã xử lý hoàn tiền`,
    message: `Kết quả xử lý mặt hàng trả đã có trong Hỗ trợ đơn hàng.`, orderId: order.id,
  });
  return { id: inserted.insertId, amount };
}

module.exports = { issueType, getOrder, getAmounts, findAmount, assertEligible, recordRefund };
