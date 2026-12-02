const { createHash } = require('node:crypto');
const AppError = require('../lib/AppError');
const { normalizeMobile } = require('./smsVerification');
const { configuredShops } = require('./ghnTracking');

function shippingConfig(sellerId) {
  const shopId = configuredShops()[sellerId];
  const prefix = process.env.GHN_CLIENT_PREFIX || '';
  if (!shopId || !/^[a-z0-9]{2,14}$/i.test(prefix)) return null;
  const environment = process.env.GHN_ENV === 'production' ? 'production' : 'staging';
  return { shopId: Number(shopId), prefix, environment };
}

async function ghnCall(config, path, body) {
  const host = config.environment === 'production' ? 'online-gateway.ghn.vn' : 'dev-online-gateway.ghn.vn';
  let response;
  try {
    response = await fetch(`https://${host}/shiip/public-api/v2/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Token: process.env.GHN_TOKEN, ShopId: String(config.shopId), 'Content-Type': 'application/json' },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(7000),
    });
  } catch {
    throw new AppError(502, 'Chưa nhận được phản hồi từ GHN. Hãy kiểm tra lại kết quả hoặc thử lại với cùng đơn.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.code !== 200 || !result.data) {
    throw new AppError(response.status === 400 ? 400 : 502,
      response.status === 400 ? 'GHN từ chối thông tin kiện hoặc tuyến giao. Hãy kiểm tra địa chỉ, ca lấy và kích thước.'
        : 'GHN chưa xử lý được yêu cầu. Hãy kiểm tra cấu hình rồi thử lại.');
  }
  return result.data;
}

function packagePayload(order, lines, sellerId, config, input) {
  function measure(key, max) {
    const value = input[key];
    if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new AppError(400, 'Khối lượng và kích thước kiện GHN không hợp lệ.');
    return value;
  }
  const address = (value, fallback) => (typeof value === 'string' ? value.trim() : String(fallback || '').trim());
  const province = address(input.province, order.shipping_province);
  const ward = address(input.ward, order.shipping_ward);
  const district = address(input.district, order.shipping_district);
  const recipient = normalizeMobile(order.shipping_phone);
  if (!recipient || !province || !ward || [ward, district, province].some(part => part.length > 120)) {
    throw new AppError(400, 'Kiểm tra số người nhận, tên phường/xã và tỉnh/thành theo GHN.');
  }
  const owned = lines.filter(line => Number(line.seller_id) === Number(sellerId));
  if (!owned.length) throw new AppError(404, 'Không tìm thấy mặt hàng của gian hàng trong đơn.');
  const unpaidCod = order.payment_method === 'cod' && order.payment_status === 'unpaid';
  if (unpaidCod && owned.length !== lines.length) {
    throw new AppError(409, 'Đơn COD có nhiều gian hàng cần được xử lý thủ công để tránh thu trùng tiền.');
  }
  if (!unpaidCod && order.payment_status !== 'paid') {
    throw new AppError(409, 'Đơn cần được xác nhận đã thanh toán trước khi tạo vận đơn.');
  }
  const cod = unpaidCod ? Number(order.total) : 0;
  if (!Number.isSafeInteger(cod) || cod < 0 || cod > 50000000) {
    throw new AppError(400, 'Tiền thu hộ của đơn vượt giới hạn GHN hoặc không phải số đồng nguyên.');
  }
  const shift = input.pick_shift == null ? [] : [measure('pick_shift', 2147483647)];
  const weight = measure('weight', 19999);
  const length = measure('length', 200), width = measure('width', 200), height = measure('height', 200);
  if (length * width * height >= 100000) throw new AppError(400, 'Kiện vượt giới hạn khối lượng quy đổi của luồng một kiện.');
  return {
    client_order_code: `${config.prefix}-${createHash('sha256').update(`${order.id}:${sellerId}`).digest('hex').slice(0, 26)}`,
    to_name: order.shipping_name,
    to_phone: '0' + recipient.slice(3),
    to_address: order.shipping_address,
    to_ward_name: ward, to_district_name: district, to_province_name: province, is_new_to_address: !district,
    weight, length, width, height, service_type_id: 2, payment_type_id: 1, required_note: 'CHOXEMHANGKHONGTHU',
    cod_amount: cod, ...(shift.length ? { pick_shift: shift } : {}),
    items: owned.map(line => ({ name: line.product_name, code: String(line.product_id), quantity: Number(line.quantity) })),
  };
}

function previewHash(config, payload) {
  return createHash('sha256').update(JSON.stringify([config.environment, config.shopId, payload])).digest('hex');
}

function quoteDetails(data) {
  if (!Number.isSafeInteger(data.total_fee) || data.total_fee < 0) throw new AppError(502, 'GHN chưa trả về phí vận chuyển hợp lệ.');
  const eta = typeof data.expected_delivery_time === 'string' && Date.parse(data.expected_delivery_time) > Date.UTC(2000, 0, 1)
    ? new Date(data.expected_delivery_time).toISOString() : null;
  return { fee: data.total_fee, eta };
}

async function pickupShifts(config) {
  const data = await ghnCall(config, 'shift/date');
  if (!Array.isArray(data)) throw new AppError(502, 'GHN chưa trả danh sách ca lấy hàng.');
  return data.filter(shift => Number.isSafeInteger(shift.id) && shift.id > 0 && typeof shift.title === 'string')
    .map(shift => ({ id: shift.id, title: shift.title.slice(0, 160) }));
}

module.exports = { shippingConfig, ghnCall, packagePayload, previewHash, quoteDetails, pickupShifts };
