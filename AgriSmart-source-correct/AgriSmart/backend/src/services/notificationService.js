/** Nhận `conn` để chạy chung transaction với nghiệp vụ gọi nó. */
async function notifyUser(conn, userId, { type, title, message, orderId = null }) {
  const [inserted] = await conn.query('INSERT INTO notifications (user_id, type, title, message, order_id) VALUES (?,?,?,?,?)',
    [userId, type, title, message, orderId]);
  await conn.query(
    `INSERT INTO push_outbox (notification_id, device_id)
     SELECT ?, id FROM push_devices WHERE user_id = ? AND active = TRUE`, [inserted.insertId, userId],
  );
}

/** Báo staff/manager khi sản phẩm xuống dưới ngưỡng tồn thấp. */
async function notifyLowStock(conn, productIds) {
  if (!productIds.length) return;
  const [low] = await conn.query(
    'SELECT id, name, stock, low_stock_threshold FROM products WHERE id IN (?) AND stock <= low_stock_threshold', [productIds]);
  if (!low.length) return;
  // A locking INSERT ... SELECT scans unrelated buyers and can deadlock checkout.
  const [recipients] = await conn.query("SELECT id FROM users WHERE role IN ('staff','manager','admin') ORDER BY id");
  if (!recipients.length) return;
  for (const product of low) {
    const values = recipients.map(({ id }) => [
      id, 'low_stock', 'Cảnh báo tồn kho thấp',
      `${product.name} chỉ còn ${product.stock} (ngưỡng ${product.low_stock_threshold})`,
    ]);
    await conn.query('INSERT INTO notifications (user_id, type, title, message) VALUES ?', [values]);
  }
}

module.exports = { notifyUser, notifyLowStock };
