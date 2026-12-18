const pool = require('../db');
const AppError = require('../lib/AppError');
const { canTransition, STATUS_VI } = require('./orderStatus');
const { notifyUser, notifyLowStock } = require('./notificationService');
const { maximumPoints, earnedPoints, pointValue, getBalance, recordPoints } = require('./loyaltyPoints');
const { promotionDiscount } = require('./promotionDiscount');
const { sendMail } = require('./mailer');
const { nextWorkingDay } = require('./workingDays');
const { publicFoodSafetyEligibility } = require('../lib/productFoodSafety');
const { allocateOrderItemToBatches, restoreOrderItemBatches } = require('./productBatchInventory');

async function getCheckoutReplay(conn, userId, idempotencyKey) {
  const [[order]] = await conn.query(`SELECT o.id,
    (SELECT COALESCE(SUM(oi.unit_price * oi.quantity),0) FROM order_items oi WHERE oi.order_id=o.id) AS subtotal,
    o.discount_code,o.discount_amount,o.discount_target,o.points_used,o.points_discount,o.shipping_fee,o.total,o.status,o.payment_status
    FROM checkout_idempotency ci JOIN orders o ON o.id=ci.order_id
    WHERE ci.user_id=? AND ci.idempotency_key=?`, [userId, idempotencyKey]);
  return order ? {
    id: Number(order.id), subtotal: Number(order.subtotal), discount_code: order.discount_code,
    discount_amount: Number(order.discount_amount), discount_target: order.discount_target, shipping_fee: Number(order.shipping_fee),
    points_used: Number(order.points_used), points_discount: Number(order.points_discount),
    total: Number(order.total), status: order.status, payment_status: order.payment_status,
    idempotent_replay: true,
  } : null;
}

const vnd = (n) => `${Number(n).toLocaleString('vi-VN')}đ`;

function initialPaymentState(method) {
  if (['cod', 'banking', 'vnpay', 'momo'].includes(method)) return { paymentStatus: 'unpaid', ref: null };
  throw new AppError(400, 'Phương thức thanh toán này chưa được kết nối.');
}

/**
 * CHECKOUT - xử lý rủi ro R1 (race condition tồn kho). Một transaction duy nhất:
 * đọc giỏ -> khoá dòng products theo thứ tự id (FOR UPDATE, tránh deadlock) -> kiểm tra tồn
 * -> xác nhận phương thức và trạng thái thanh toán ban đầu -> tạo order/items -> ghi log -> xoá giỏ -> thông báo.
 */
async function checkout(userId, { shipping_name, shipping_phone, shipping_address, shipping_street_address, shipping_ward, shipping_district, shipping_province, payment_method, promo_code, items, points_used = 0 }, idempotencyKey = null) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [[buyer]] = await conn.query('SELECT id, role FROM users WHERE id = ? FOR UPDATE', [userId]);
    if (!buyer) throw new AppError(404, 'Không tìm thấy tài khoản đặt hàng.');
    if (!['customer', 'seller'].includes(buyer.role)) throw new AppError(403, 'Tài khoản này không có quyền đặt mua.');

    // The locked buyer row already serializes checkout for this buyer. Avoid locking
    // a missing idempotency key, which can gap-lock inserts for other buyers.
    if (idempotencyKey) {
      const [[existing]] = await conn.query(`SELECT order_id FROM checkout_idempotency
        WHERE user_id=? AND idempotency_key=?`, [userId, idempotencyKey]);
      if (existing?.order_id) {
        const replay = await getCheckoutReplay(conn, userId, idempotencyKey);
        if (!replay) throw new AppError(409, 'Yêu cầu đặt hàng đã được xử lý. Hãy kiểm tra danh sách đơn hàng.');
        if (!items) await conn.query('DELETE FROM cart_items WHERE user_id=?', [userId]);
        await conn.commit();
        return replay;
      }
    }

    const cart = items ?? (await conn.query(
      'SELECT product_id, quantity FROM cart_items WHERE user_id = ? ORDER BY product_id', [userId],
    ))[0];
    if (!cart.length) throw new AppError(400, 'Cart is empty');

    if (idempotencyKey) {
      await conn.query('INSERT INTO checkout_idempotency(user_id,idempotency_key,order_id) VALUES(?,?,NULL)', [userId, idempotencyKey]);
    }

    const ids = cart.map((c) => c.product_id);
    const [products] = await conn.query(
      `SELECT p.id, p.name, p.price, p.stock, p.is_active, p.seller_id FROM products p
       WHERE p.id IN (?) AND ${publicFoodSafetyEligibility('p')}
         AND (p.variant_parent_id IS NULL OR EXISTS (SELECT 1 FROM products base WHERE base.id = p.variant_parent_id AND base.is_active = 1))
         AND (p.seller_id IS NULL OR EXISTS (
         SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller' WHERE sp.user_id = p.seller_id AND sp.status = 'approved'
       )) ORDER BY p.id FOR UPDATE`, [ids]);
    const byId = new Map(products.map((p) => [p.id, p]));

    const problems = [];
    let total = 0;
    const lines = cart.map((c) => {
      const p = byId.get(c.product_id);
      if (!p || !p.is_active) problems.push({ product_id: c.product_id, reason: 'Sản phẩm không còn kinh doanh' });
      else if (p.stock < c.quantity) {
        problems.push({ product_id: p.id, name: p.name, requested: c.quantity, available: p.stock, reason: 'Không đủ hàng' });
      } else total += p.price * c.quantity;
      return { product: p, quantity: c.quantity };
    });
    if (problems.length) throw new AppError(409, `Insufficient stock for ${problems[0].name || 'một số sản phẩm'}`, problems);

    for (const l of lines) {
      // stock >= qty là lớp bảo vệ thứ 2; CHECK (stock >= 0) ở DB là lớp thứ 3
      const [r] = await conn.query('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?',
        [l.quantity, l.product.id, l.quantity]);
      if (r.affectedRows !== 1) throw new AppError(409, `Insufficient stock for ${l.product.name}`);
    }

    const shippingFee = total >= 250000 ? 0 : 25000;
    let discountAmount = 0;
    let discountTarget = null;
    let discountSellerId = null;
    if (promo_code) {
      const [[promotion]] = await conn.query(
        `SELECT code, discount_percent, seller_id, discount_target FROM promotions WHERE code = ? AND active = 1
         AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at >= NOW())
         AND (max_uses IS NULL OR use_count < max_uses) FOR UPDATE`, [promo_code]);
      if (!promotion) throw new AppError(400, 'Mã giảm giá không hợp lệ hoặc đã hết lượt sử dụng');
      discountTarget = promotion.discount_target;
      discountSellerId = promotion.seller_id;
      discountAmount = promotionDiscount(promotion, lines, total, shippingFee);
    }
    const netItems = total - (discountTarget === 'items' ? discountAmount : 0);
    if (points_used && (points_used > maximumPoints(netItems) || points_used > await getBalance(conn, userId))) {
      throw new AppError(409, 'Số điểm vượt số dư hoặc giới hạn của đơn hàng. Hãy tải lại và chọn lại số điểm.');
    }
    const pointsDiscount = points_used * pointValue;
    const grandTotal = total + shippingFee - discountAmount - pointsDiscount;
    const pay = initialPaymentState(payment_method);

    const [o] = await conn.query(
      `INSERT INTO orders (user_id, total, shipping_fee, discount_code, discount_amount, discount_target, discount_seller_id, points_used, points_discount, status, shipping_name, shipping_phone, shipping_address, shipping_ward, shipping_district, shipping_province, payment_method, payment_status, payment_ref)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [userId, grandTotal, shippingFee, promo_code || null, discountAmount, discountTarget, discountSellerId, points_used, pointsDiscount, 'pending', shipping_name, shipping_phone, shipping_address, shipping_ward, shipping_district, shipping_province, payment_method, pay.paymentStatus, pay.ref]);
    const orderId = o.insertId;
    await recordPoints(conn, userId, orderId, 'redeemed', -points_used);
    if (idempotencyKey) await conn.query('UPDATE checkout_idempotency SET order_id=? WHERE user_id=? AND idempotency_key=?', [orderId, userId, idempotencyKey]);

    await conn.query('INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity) VALUES ?',
      [lines.map((l) => [orderId, l.product.id, l.product.name, l.product.price, l.quantity])]);
    const [createdItems] = await conn.query(
      'SELECT id, product_id, quantity FROM order_items WHERE order_id = ? ORDER BY id', [orderId],
    );
    for (const item of createdItems) {
      await allocateOrderItemToBatches(conn, item.id, item.product_id, item.quantity);
    }
    await conn.query('INSERT INTO inventory_logs (product_id, change_qty, stock_after, reason, user_id) VALUES ?',
      [lines.map((l) => [l.product.id, -l.quantity, l.product.stock - l.quantity, `Bán cho đơn #${orderId}`, userId])]);
    await conn.query('INSERT INTO browsing_events (user_id, product_id, event_type) VALUES ?',
      [lines.map((l) => [userId, l.product.id, 'purchase'])]);
    await conn.query('INSERT INTO order_status_history (order_id, from_status, to_status, changed_by) VALUES (?,?,?,?)',
      [orderId, null, 'pending', userId]);
    if (!items) await conn.query('DELETE FROM cart_items WHERE user_id = ?', [userId]);
    if (promo_code) await conn.query('UPDATE promotions SET use_count = use_count + 1 WHERE code = ?', [promo_code]);

    const buyerNotification = pay.paymentStatus === 'paid'
      ? { title: 'Thanh toán thành công', message: `Đơn #${orderId} đã được xác nhận thanh toán, tổng ${vnd(grandTotal)}.` }
      : payment_method === 'cod'
        ? { title: 'Đơn hàng đã được tiếp nhận', message: `Đơn #${orderId} đã được ghi nhận, tổng ${vnd(grandTotal)}. Bạn thanh toán khi nhận hàng.` }
        : { title: 'Đơn hàng đang chờ thanh toán', message: `Đơn #${orderId} đã được tạo, tổng ${vnd(grandTotal)}. Đơn chỉ được xử lý sau khi hệ thống xác nhận đã nhận tiền.` };
    await notifyUser(conn, userId, {
      type: 'order_status', ...buyerNotification, orderId,
    });
    const sellerIds = new Set(lines.map(line => line.product.seller_id).filter(id => id != null));
    for (const sellerId of sellerIds) {
      await notifyUser(conn, sellerId, {
        type: 'order_status', title: `Đơn bán mới #${orderId}`,
        message: 'Gian hàng có đơn bán mới. Mở mục Đơn bán để xem chi tiết.', orderId,
      });
    }
    await notifyLowStock(conn, ids);

    const [[user]] = await conn.query('SELECT email, name FROM users WHERE id = ?', [userId]);
    // Keep the latest successful checkout details as the buyer's default profile for next time.
    await conn.query('UPDATE users SET name = ?, phone = IF(phone_verified_at IS NOT NULL AND phone = verified_phone, phone, ?), address = ?, ward = ?, district = ?, province = ? WHERE id = ?',
      [shipping_name, shipping_phone, shipping_street_address || shipping_address, shipping_ward || null, shipping_district || null, shipping_province || null, userId]);
    await conn.commit();

    const paymentMessage = pay.paymentStatus === 'paid'
      ? 'Thanh toán đã được xác nhận.'
      : payment_method === 'cod'
        ? 'Bạn sẽ thanh toán khi nhận hàng.'
        : 'Đơn đang chờ thanh toán và chỉ được xử lý sau khi hệ thống xác nhận đã nhận tiền.';
    sendMail({
      to: user.email,
      subject: `AgriSmart - Thông tin đơn hàng #${orderId}`,
      text: `Xin chào ${user.name},\n\nĐơn #${orderId} đã được ghi nhận. ${paymentMessage}\nTạm tính: ${vnd(total)}\nPhí vận chuyển: ${vnd(shippingFee)}\nTổng tiền: ${vnd(grandTotal)}\nĐịa chỉ giao: ${shipping_address}\n\nCảm ơn bạn đã mua nông sản tại AgriSmart!`,
    });
    return { id: orderId, subtotal: total, discount_code: promo_code || null, discount_amount: discountAmount, discount_target: discountTarget, points_used, points_discount: pointsDiscount, shipping_fee: shippingFee, total: grandTotal, status: 'pending', payment_status: pay.paymentStatus };
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY' && idempotencyKey) {
      const replay = await getCheckoutReplay(conn, userId, idempotencyKey);
      if (replay) return replay;
    }
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Đổi trạng thái đơn. actor = { id, role }.
 * Khách chỉ được huỷ đơn của mình khi còn pending. Huỷ đơn sẽ hoàn kho.
 */
async function updateStatus(orderId, newStatus, actor, cancellationReason = null) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[order]] = await conn.query(
      `SELECT o.*, u.email, u.role AS customer_role, u.name AS customer_name,
        (o.created_at <= DATE_SUB(NOW(), INTERVAL 5 MINUTE)) AS payment_expired
       FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ? FOR UPDATE`, [orderId]);
    if (!order) throw new AppError(404, 'Không tìm thấy đơn hàng');

    if (actor.role === 'system' && (newStatus !== 'cancelled' || order.payment_method !== 'banking' || order.payment_status !== 'unpaid' || !Number(order.payment_expired))) {
      throw new AppError(409, 'Đơn hàng chưa đến hạn tự hủy hoặc đã được thanh toán');
    }

    if (actor.role === 'customer') {
      if (order.user_id !== actor.id) throw new AppError(403, 'Không phải đơn hàng của bạn');
      if (newStatus !== 'cancelled' || order.status !== 'pending') {
        throw new AppError(409, 'Bạn chỉ có thể huỷ đơn khi đang chờ xác nhận');
      }
    }
    if (actor.role === 'seller') {
      const [[sellerItem]] = await conn.query('SELECT oi.id FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? AND p.seller_id = ? LIMIT 1', [orderId, actor.id]);
      if (!sellerItem) throw new AppError(403, 'Đơn hàng không có sản phẩm của gian hàng bạn');
      const [[otherShopItem]] = await conn.query(
        'SELECT oi.id FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? AND NOT (p.seller_id <=> ?) LIMIT 1',
        [orderId, actor.id],
      );
      if (otherShopItem) throw new AppError(409, 'Đơn nhiều gian hàng cần được tách theo từng người bán trước khi xử lý.');
      if (newStatus === 'cancelled') {
        if (order.status !== 'pending') throw new AppError(409, 'Người bán chỉ có thể từ chối đơn khi đơn còn chờ xác nhận.');
        if (order.payment_status === 'paid') throw new AppError(409, 'Đơn đã thanh toán cần đi qua quy trình hoàn tiền trước khi hủy.');
        if (typeof cancellationReason !== 'string' || cancellationReason.trim().length < 5 || cancellationReason.trim().length > 500) {
          throw new AppError(400, 'Nhập lý do từ chối đơn hàng (5–500 ký tự).');
        }
      } else if (!['confirmed', 'shipping'].includes(newStatus)) {
        throw new AppError(403, 'Người bán chỉ được xác nhận, từ chối đơn chờ xử lý hoặc chuyển đơn sang giao hàng.');
      }
      if (['vnpay', 'momo'].includes(order.payment_method) && order.payment_status !== 'paid' && newStatus !== 'cancelled') {
        throw new AppError(409, 'Chỉ xử lý đơn online sau khi thanh toán thành công');
      }
    }
    if (['banking', 'vnpay', 'momo'].includes(order.payment_method) && order.payment_status !== 'paid' && newStatus !== 'cancelled') {
      throw new AppError(409, 'Chỉ xử lý đơn chuyển khoản sau khi quản trị viên xác nhận đã nhận tiền');
    }
    if (!canTransition(order.status, newStatus)) {
      throw new AppError(409, `Không thể chuyển từ "${order.status}" sang "${newStatus}"`);
    }

    let paymentStatus = order.payment_status;
    if (newStatus === 'cancelled') {
      const [items] = await conn.query('SELECT id, product_id, quantity FROM order_items WHERE order_id = ? ORDER BY product_id, id', [orderId]);
      const ids = items.map((i) => i.product_id);
      const [locked] = await conn.query('SELECT id, stock FROM products WHERE id IN (?) ORDER BY id FOR UPDATE', [ids]);
      const stockOf = new Map(locked.map((p) => [p.id, p.stock]));
      for (const it of items) {
        const restored = await restoreOrderItemBatches(conn, it.id, it.product_id, it.quantity);
        if (!restored) continue;
        const stockAfter = Number(stockOf.get(it.product_id) || 0) + restored;
        await conn.query('UPDATE products SET stock = stock + ? WHERE id = ?', [restored, it.product_id]);
        stockOf.set(it.product_id, stockAfter);
        await conn.query('INSERT INTO inventory_logs (product_id, change_qty, stock_after, reason, user_id) VALUES (?,?,?,?,?)',
          [it.product_id, restored, stockAfter, `Hoàn kho do huỷ đơn #${orderId}`, actor.id]);
      }
    }
    if (newStatus === 'completed' && order.payment_method === 'cod') {
      const [shipments] = await conn.query(
        'SELECT seller_id, carrier_status, ghn_cod_expected, ghn_cod_received, ghn_cod_confirmed_at FROM seller_shipments WHERE order_id=? AND ghn_client_code IS NOT NULL FOR UPDATE',
        [orderId],
      );
      if (shipments.length) {
        const [shops] = await conn.query(
          'SELECT DISTINCT p.seller_id FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=?', [orderId],
        );
        if (shipments.length !== shops.length || shops.some(shop => !shipments.some(parcel => Number(parcel.seller_id) === Number(shop.seller_id)))
          || shipments.some(parcel => parcel.carrier_status !== 'delivered' || parcel.ghn_cod_expected == null || parcel.ghn_cod_received == null
            || Number(parcel.ghn_cod_received) !== Number(parcel.ghn_cod_expected) || !parcel.ghn_cod_confirmed_at)
          || shipments.reduce((sum, parcel) => sum + Number(parcel.ghn_cod_expected), 0) !== Math.round(Number(order.total))) {
          throw new AppError(409, 'Cần xác nhận đủ tiền COD của tất cả kiện GHN đã giao trước khi hoàn thành đơn.');
        }
      }
      paymentStatus = 'paid';
    }

    if (newStatus === 'cancelled') {
      await recordPoints(conn, order.user_id, orderId, 'restored', Number(order.points_used));
    } else if (newStatus === 'completed' && paymentStatus === 'paid' && order.order_source !== 'seller_manual'
      && ['customer', 'seller'].includes(order.customer_role)) {
      const [[{ subtotal }]] = await conn.query(
        'SELECT COALESCE(SUM(unit_price * quantity), 0) AS subtotal FROM order_items WHERE order_id = ?', [orderId],
      );
      const merchandiseDiscount = order.discount_target === 'shipping' ? 0 : Number(order.discount_amount);
      const netItems = Number(subtotal) - merchandiseDiscount - Number(order.points_discount);
      await recordPoints(conn, order.user_id, orderId, 'earned', earnedPoints(netItems));
    }

    await conn.query('UPDATE orders SET status = ?, payment_status = ? WHERE id = ?', [newStatus, paymentStatus, orderId]);
    if (newStatus === 'cancelled' && cancellationReason) {
      await conn.query(
        'UPDATE orders SET cancellation_reason = ?, cancellation_due_at = ? WHERE id = ?',
        [cancellationReason, nextWorkingDay(new Date()).toISOString().slice(0, 19).replace('T', ' '), orderId],
      );
    }
    await conn.query('INSERT INTO order_status_history (order_id, from_status, to_status, changed_by) VALUES (?,?,?,?)',
      [orderId, order.status, newStatus, actor.id]);
    await notifyUser(conn, order.user_id, {
      type: newStatus === 'cancelled' ? 'order_cancelled' : 'order_status', title: `Đơn #${orderId}: ${STATUS_VI[newStatus]}`,
      message: cancellationReason && newStatus === 'cancelled'
        ? `Đơn hàng #${orderId} đã được hủy. Thời gian xử lý yêu cầu hủy tối đa 1 ngày làm việc.`
        : `Trạng thái đơn hàng #${orderId} đã chuyển sang "${STATUS_VI[newStatus]}".`,
      orderId,
    });
    if (newStatus === 'cancelled') {
      const [owners] = await conn.query('SELECT DISTINCT p.seller_id FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=? AND p.seller_id IS NOT NULL', [orderId]);
      for (const owner of owners) await notifyUser(conn, owner.seller_id, { type:'order_cancelled', title:`Đơn #${orderId} đã bị hủy`, message:`Đơn hàng có sản phẩm của gian hàng bạn đã được hủy.`, orderId });
    }
    await conn.commit();

    sendMail({
      to: order.email,
      subject: `AgriSmart - Đơn #${orderId}: ${STATUS_VI[newStatus]}`,
      text: `Xin chào ${order.customer_name},\n\nĐơn hàng #${orderId} của bạn hiện ở trạng thái: ${STATUS_VI[newStatus]}.`,
    });
    return { id: orderId, from: order.status, to: newStatus, payment_status: paymentStatus };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function getOrderDetail(orderId) {
  const [[order]] = await pool.query(
    `SELECT o.*, DATE_FORMAT(o.cancellation_due_at, '%Y-%m-%dT%H:%i:%sZ') AS cancellation_due_at,
       u.name AS customer_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?`, [orderId]);
  if (!order) throw new AppError(404, 'Không tìm thấy đơn hàng');
  const [items] = await pool.query(
    `SELECT oi.id AS order_item_id, oi.product_id, oi.product_name, oi.unit_price, oi.quantity, oi.unit_price * oi.quantity AS line_total,
            p.seller_id, sp.farm_name AS seller_name
     FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
     LEFT JOIN seller_profiles sp ON sp.user_id = p.seller_id WHERE oi.order_id = ?`, [orderId]);
  const [allocations] = items.length ? await pool.query(
    `SELECT ob.order_item_id, b.batch_code, b.harvest_date, b.expiry_date, ob.quantity
     FROM order_item_batches ob JOIN product_batches b ON b.id = ob.batch_id
     WHERE ob.order_item_id IN (?) ORDER BY b.expiry_date IS NULL, b.expiry_date, b.harvest_date, b.id`,
    [items.map(item => item.order_item_id)],
  ) : [[]];
  const batchesByItem = new Map();
  for (const allocation of allocations) {
    const group = batchesByItem.get(allocation.order_item_id) || [];
    group.push({ batch_code: allocation.batch_code, harvest_date: allocation.harvest_date, expiry_date: allocation.expiry_date, quantity: allocation.quantity });
    batchesByItem.set(allocation.order_item_id, group);
  }
  for (const item of items) {
    item.batches = batchesByItem.get(item.order_item_id) || [];
    delete item.order_item_id;
  }
  const [history] = await pool.query(
    'SELECT from_status, to_status, changed_by, created_at FROM order_status_history WHERE order_id = ? ORDER BY id', [orderId]);
  return { ...order, items, history };
}

// Expire unpaid bank transfers five minutes after checkout, returning reserved stock.
async function expireUnpaidBankTransfers() {
  const [orders] = await pool.query(
    `SELECT id, user_id FROM orders
     WHERE payment_method = 'banking' AND payment_status = 'unpaid'
       AND status = 'pending' AND created_at <= DATE_SUB(NOW(), INTERVAL 5 MINUTE)
     ORDER BY id LIMIT 50`);
  for (const order of orders) {
    try {
      await updateStatus(order.id, 'cancelled', { id: order.user_id, role: 'system' });
    } catch (error) {
      if (error.status !== 409) console.error(`Could not expire bank transfer order #${order.id}:`, error.message);
    }
  }
}

module.exports = { checkout, updateStatus, getOrderDetail, expireUnpaidBankTransfers };
