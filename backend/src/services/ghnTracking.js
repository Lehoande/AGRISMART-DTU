const pool = require('../db');
const AppError = require('../lib/AppError');
const { normalizeMobile } = require('./smsVerification');

const carrierNames = ['ghn', 'giao hàng nhanh', 'giao hang nhanh'];
const finalStates = new Set(['delivered', 'returned', 'cancel', 'exception', 'lost', 'damage', 'scrap']);

function configuredShops() {
  if (!process.env.GHN_TOKEN) return {};
  try {
    return Object.fromEntries(Object.entries(JSON.parse(process.env.GHN_SELLER_SHOPS_JSON || '{}')).filter(([seller, shop]) =>
      /^[1-9]\d{0,15}$/.test(seller) && Number.isSafeInteger(Number(shop)) && Number(shop) > 0));
  } catch {
    return {};
  }
}

function isGhn(carrier) {
  return typeof carrier === 'string' && carrierNames.includes(carrier.trim().toLowerCase());
}

function isoTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && time > Date.UTC(2000, 0, 1) ? new Date(time).toISOString() : null;
}

function parseGhnOrder(data, shipment, shopId) {
  const buyerPhone = normalizeMobile(shipment.shipping_phone);
  if (!data || Number(data.shop_id) !== Number(shopId) || !buyerPhone || normalizeMobile(data.to_phone) !== buyerPhone
      || data.order_code !== shipment.tracking_number.toUpperCase()
      || typeof data.status !== 'string' || !/^[a-z_]{2,50}$/.test(data.status)) {
    throw new AppError(409, 'Không xác minh được vận đơn GHN với gian hàng và số người nhận của đơn.');
  }
  return { status: data.status, statusAt: isoTime(data.updated_date), eta: isoTime(data.leadtime) };
}

function historyFrom(value) {
  try {
    const data = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function fetchGhn(shipment, shopId) {
  const host = process.env.GHN_ENV === 'production' ? 'online-gateway.ghn.vn' : 'dev-online-gateway.ghn.vn';
  const url = new URL('/shiip/public-api/v2/shipping-order/detail', 'https://' + host);
  url.searchParams.set('order_code', shipment.tracking_number.toUpperCase());
  let response;
  try {
    response = await fetch(url, { headers: { Token: process.env.GHN_TOKEN, ShopId: String(shopId) }, signal: AbortSignal.timeout(7000) });
  } catch {
    throw new AppError(502, 'Chưa kết nối được GHN. Hãy thử lại sau.');
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.code !== 200) throw new AppError(502, 'GHN chưa trả được dữ liệu vận đơn. Kiểm tra mã và cấu hình gian hàng.');
  return parseGhnOrder(payload.data, shipment, shopId);
}

async function synchronizeGhn(orderId, sellerId, manual = false) {
  const shopId = configuredShops()[sellerId];
  if (!shopId) throw new AppError(503, 'Gian hàng chưa được cấu hình kết nối GHN.');
  const [[shipment]] = await pool.query(
    `SELECT ss.carrier, ss.tracking_number, ss.carrier_status, ss.carrier_history, DATE_FORMAT(ss.carrier_status_at, '%Y-%m-%dT%H:%i:%sZ') AS previous_status_at, o.shipping_phone
     FROM seller_shipments ss JOIN orders o ON o.id = ss.order_id
     WHERE ss.order_id = ? AND ss.seller_id = ? AND o.status <> 'cancelled'`, [orderId, sellerId],
  );
  if (!isGhn(shipment?.carrier) || !/^[a-z0-9]{4,32}$/i.test(shipment.tracking_number ?? '')) {
    throw new AppError(400, 'Hãy nhập hãng GHN và mã vận đơn hợp lệ trước.');
  }
  const keys = [orderId, sellerId, shipment.carrier, shipment.tracking_number];
  const [claim] = await pool.query(
    `UPDATE seller_shipments SET carrier_last_attempt_at = UTC_TIMESTAMP(), carrier_next_sync_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 45 SECOND)
     WHERE order_id = ? AND seller_id = ? AND carrier = ? AND tracking_number = ?
       AND (carrier_last_attempt_at IS NULL OR carrier_last_attempt_at <= UTC_TIMESTAMP() - INTERVAL 45 SECOND)
       AND (? OR carrier_next_sync_at IS NULL OR carrier_next_sync_at <= UTC_TIMESTAMP())`, [...keys, manual],
  );
  if (!claim.affectedRows) throw new AppError(429, 'Vận đơn vừa được đồng bộ. Hãy thử lại sau.');
  try {
    const result = await fetchGhn(shipment, shopId);
    if (result.statusAt && shipment.previous_status_at && Date.parse(result.statusAt) < Date.parse(shipment.previous_status_at)) {
      await pool.query(
        `UPDATE seller_shipments SET carrier_synced_at = UTC_TIMESTAMP(),
           carrier_next_sync_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 15 MINUTE)
         WHERE order_id = ? AND seller_id = ? AND carrier = ? AND tracking_number = ?`, keys,
      );
      return { carrier_status: shipment.carrier_status };
    }
    const history = historyFrom(shipment.carrier_history);
    if (result.status !== shipment.carrier_status) {
      history.unshift({ status: result.status, at: result.statusAt ?? new Date().toISOString() });
    }
    const dbDate = iso => iso?.slice(0, 19).replace('T', ' ') ?? null;
    const [saved] = await pool.query(
      `UPDATE seller_shipments SET carrier_status = ?, carrier_status_at = ?, estimated_delivery_at = ?,
       carrier_history = ?, carrier_synced_at = UTC_TIMESTAMP(), carrier_next_sync_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 15 MINUTE)
       WHERE order_id = ? AND seller_id = ? AND carrier = ? AND tracking_number = ?`,
      [result.status, dbDate(result.statusAt), dbDate(result.eta), JSON.stringify(history.slice(0, 20)), ...keys],
    );
    if (!saved.affectedRows) throw new AppError(409, 'Mã vận đơn đã thay đổi. Hãy tải lại đơn.');
    return { carrier_status: result.status };
  } catch (error) {
    await pool.query(
      `UPDATE seller_shipments SET carrier_next_sync_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 MINUTE)
       WHERE order_id = ? AND seller_id = ? AND carrier = ? AND tracking_number = ?`, keys,
    );
    throw error;
  }
}

let running = false;
async function refreshGhnShipments() {
  const sellers = Object.keys(configuredShops());
  if (running || !sellers.length) return;
  running = true;
  try {
    const [rows] = await pool.query(
      `SELECT ss.order_id, ss.seller_id FROM seller_shipments ss JOIN orders o ON o.id = ss.order_id
       WHERE ss.seller_id IN (?) AND LOWER(TRIM(ss.carrier)) IN (?) AND ss.tracking_number REGEXP '^[A-Za-z0-9]{4,32}$'
         AND o.status IN ('confirmed','shipping','completed') AND o.created_at > NOW() - INTERVAL 60 DAY
         AND (ss.carrier_next_sync_at IS NULL OR ss.carrier_next_sync_at <= UTC_TIMESTAMP())
         AND (ss.carrier_status IS NULL OR ss.carrier_status NOT IN (?))
       ORDER BY ss.carrier_next_sync_at, ss.order_id LIMIT 12`, [sellers, carrierNames, [...finalStates]],
    );
    for (let start = 0; start < rows.length; start += 3) {
      await Promise.allSettled(rows.slice(start, start + 3).map(row => synchronizeGhn(row.order_id, row.seller_id)));
    }
  } finally {
    running = false;
  }
}

function serializeTracking(row) {
  return {
    ...row,
    carrier_history: historyFrom(row.carrier_history),
  };
}

module.exports = { configuredShops, isGhn, parseGhnOrder, refreshGhnShipments, synchronizeGhn, serializeTracking };
