const crypto = require('node:crypto');
const AppError = require('../lib/AppError');
const { notifyUser } = require('./notificationService');

function makeOpeningCode(productId) {
  return `OPEN-${productId}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function createOpeningBatch(conn, { productId, sellerId, stock, harvestDate = null }) {
  const quantity = Number(stock);
  if (!Number.isInteger(quantity) || quantity <= 0) return;
  await conn.query(
    `INSERT INTO product_batches
       (batch_code, product_id, harvest_date, quality_standard, notes, created_by, quantity, remaining_quantity, status, is_legacy)
     VALUES (?, ?, COALESCE(?, CURRENT_DATE), 'Tồn kho chưa phân lô',
       'Lô chuyển tiếp cho tồn kho ban đầu. Tạo lô chi tiết để quản lý ngày thu hoạch và hạn dùng.', ?, ?, ?, 'approved', TRUE)`,
    [`OPEN-${productId}`, productId, harvestDate, sellerId || null, quantity, quantity],
  );
}

async function ensureOpeningBatch(conn, productId) {
  const [[product]] = await conn.query(
    'SELECT id, seller_id, stock, harvest_date FROM products WHERE id = ? FOR UPDATE', [productId],
  );
  if (!product || Number(product.stock) <= 0) return;
  const [[available]] = await conn.query(
    `SELECT COALESCE(SUM(remaining_quantity), 0) AS quantity
     FROM product_batches WHERE product_id = ? AND status = 'approved'`, [productId],
  );
  if (Number(available.quantity) >= Number(product.stock)) return;
  const gap = Number(product.stock) - Number(available.quantity);
  const [[legacy]] = await conn.query(
    `SELECT id FROM product_batches WHERE product_id = ? AND is_legacy = TRUE ORDER BY id LIMIT 1 FOR UPDATE`, [productId],
  );
  if (legacy) {
    await conn.query('UPDATE product_batches SET quantity = quantity + ?, remaining_quantity = remaining_quantity + ? WHERE id = ?', [gap, gap, legacy.id]);
  } else {
    await conn.query(
      `INSERT INTO product_batches
         (batch_code, product_id, harvest_date, quality_standard, notes, created_by, quantity, remaining_quantity, status, is_legacy)
       VALUES (?, ?, COALESCE(?, CURRENT_DATE), 'Tồn kho chưa phân lô',
         'Lô chuyển tiếp cho tồn kho cũ; người bán có thể tạo lô chi tiết mới.', ?, ?, ?, 'approved', TRUE)`,
      [makeOpeningCode(productId), productId, product.harvest_date, product.seller_id || null, gap, gap],
    );
  }
}

async function setProductStock(conn, productId, newStock) {
  const target = Number(newStock);
  if (!Number.isInteger(target) || target < 0) throw new AppError(400, 'Tồn kho mới không hợp lệ.');
  await ensureOpeningBatch(conn, productId);
  const [batches] = await conn.query(
    `SELECT id, is_legacy, remaining_quantity FROM product_batches
     WHERE product_id = ? AND status = 'approved'
     ORDER BY is_legacy DESC, expiry_date IS NULL, expiry_date, harvest_date, id FOR UPDATE`, [productId],
  );
  const available = batches.reduce((total, batch) => total + Number(batch.remaining_quantity), 0);
  let difference = target - available;
  if (difference > 0) {
    const legacy = batches.find(batch => batch.is_legacy);
    if (legacy) {
      await conn.query('UPDATE product_batches SET quantity = quantity + ?, remaining_quantity = remaining_quantity + ? WHERE id = ?', [difference, difference, legacy.id]);
    } else {
      const [[product]] = await conn.query('SELECT seller_id, harvest_date FROM products WHERE id = ?', [productId]);
      await conn.query(
        `INSERT INTO product_batches
           (batch_code, product_id, harvest_date, quality_standard, notes, created_by, quantity, remaining_quantity, status, is_legacy)
         VALUES (?, ?, COALESCE(?, CURRENT_DATE), 'Điều chỉnh tồn kho',
           'Phần tồn được điều chỉnh thủ công, chưa có lô chi tiết.', ?, ?, ?, 'approved', TRUE)`,
        [makeOpeningCode(productId), productId, product?.harvest_date || null, product?.seller_id || null, difference, difference],
      );
    }
  } else if (difference < 0) {
    let toRemove = -difference;
    for (const batch of batches) {
      if (!toRemove) break;
      const amount = Math.min(toRemove, Number(batch.remaining_quantity));
      if (amount) {
        await conn.query('UPDATE product_batches SET remaining_quantity = remaining_quantity - ? WHERE id = ?', [amount, batch.id]);
        toRemove -= amount;
      }
    }
    if (toRemove) throw new AppError(409, 'Tồn kho theo lô không khớp; hãy tải lại trước khi điều chỉnh.');
  }
  await conn.query('UPDATE products SET stock = ? WHERE id = ?', [target, productId]);
  return available + difference;
}

async function allocateOrderItemToBatches(conn, orderItemId, productId, quantity) {
  await ensureOpeningBatch(conn, productId);
  const [batches] = await conn.query(
    `SELECT id, remaining_quantity FROM product_batches
     WHERE product_id = ? AND status = 'approved' AND remaining_quantity > 0
       AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)
     ORDER BY expiry_date IS NULL, expiry_date, harvest_date, id FOR UPDATE`, [productId],
  );
  let remaining = Number(quantity);
  const allocations = [];
  for (const batch of batches) {
    if (!remaining) break;
    const amount = Math.min(remaining, Number(batch.remaining_quantity));
    if (!amount) continue;
    const [updated] = await conn.query(
      `UPDATE product_batches SET remaining_quantity = remaining_quantity - ?
       WHERE id = ? AND status = 'approved' AND remaining_quantity >= ?`, [amount, batch.id, amount],
    );
    if (updated.affectedRows !== 1) throw new AppError(409, 'Tồn kho của lô vừa thay đổi. Hãy tải lại giỏ hàng.');
    allocations.push([orderItemId, batch.id, amount]);
    remaining -= amount;
  }
  if (remaining) throw new AppError(409, 'Không đủ hàng trong các lô còn hạn để đáp ứng đơn này.');
  if (allocations.length) await conn.query('INSERT INTO order_item_batches (order_item_id, batch_id, quantity) VALUES ?', [allocations]);
  return allocations;
}

async function restoreOrderItemBatches(conn, orderItemId, productId, quantity) {
  const [allocations] = await conn.query(
    `SELECT ob.batch_id, ob.quantity, b.status, b.expiry_date
     FROM order_item_batches ob JOIN product_batches b ON b.id = ob.batch_id
     WHERE ob.order_item_id = ? ORDER BY b.id FOR UPDATE`, [orderItemId],
  );
  if (!allocations.length) return Number(quantity); // Orders created before batch allocations.
  let restored = 0;
  for (const allocation of allocations) {
    const amount = Number(allocation.quantity);
    const [result] = await conn.query(
      `UPDATE product_batches SET remaining_quantity = remaining_quantity + ?
       WHERE id = ? AND status = 'approved' AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)`,
      [amount, allocation.batch_id],
    );
    if (result.affectedRows) restored += amount;
  }
  return restored;
}

async function expireProductBatches(pool) {
  const [products] = await pool.query(
    `SELECT DISTINCT product_id FROM product_batches
     WHERE status = 'approved' AND expiry_date < CURRENT_DATE AND remaining_quantity > 0
     ORDER BY product_id LIMIT 200`,
  );
  for (const { product_id: productId } of products) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[product]] = await conn.query('SELECT id, stock, seller_id, name FROM products WHERE id = ? FOR UPDATE', [productId]);
      if (!product) { await conn.rollback(); continue; }
      const [expired] = await conn.query(
        `SELECT id, batch_code, remaining_quantity FROM product_batches
         WHERE product_id = ? AND status = 'approved' AND expiry_date < CURRENT_DATE AND remaining_quantity > 0
         ORDER BY id FOR UPDATE`, [productId],
      );
      const quantity = expired.reduce((sum, batch) => sum + Number(batch.remaining_quantity), 0);
      if (quantity) {
        await conn.query(
          `UPDATE product_batches SET status = 'expired', remaining_quantity = 0, reviewed_at = NOW(), review_note = 'Tự động hết hạn.'
           WHERE id IN (?)`, [expired.map(batch => batch.id)],
        );
        const nextStock = Math.max(0, Number(product.stock) - quantity);
        await conn.query('UPDATE products SET stock = ? WHERE id = ?', [nextStock, productId]);
        await conn.query(
          'INSERT INTO inventory_logs (product_id, change_qty, stock_after, reason, user_id) VALUES (?, ?, ?, ?, NULL)',
          [productId, -quantity, nextStock, `Lo hàng hết hạn: ${expired.map(batch => batch.batch_code).join(', ')}`.slice(0, 160)],
        );
        if (product.seller_id) await notifyUser(conn, product.seller_id, {
          type: 'batch_expired', title: 'Một lô hàng đã hết hạn',
          message: `${product.name}: ${expired.map(batch => batch.batch_code).join(', ')} · ${quantity} đơn vị đã được trừ khỏi tồn bán.`,
        });
      }
      await conn.commit();
    } catch (error) {
      await conn.rollback();
      console.error(`[batch-expiry] Product ${productId}:`, error.message);
    } finally {
      conn.release();
    }
  }
}

module.exports = { createOpeningBatch, ensureOpeningBatch, setProductStock, allocateOrderItemToBatches, restoreOrderItemBatches, expireProductBatches };
