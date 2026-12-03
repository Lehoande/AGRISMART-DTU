const assert = require('node:assert/strict');
const { test } = require('node:test');
const { packagePayload, previewHash } = require('../../src/services/ghnShipping');

const order = { id: 23, shipping_phone: '+84901234567', shipping_name: 'Nguyen Van A', shipping_address: 'Duong 1',
  shipping_ward: 'Phường Sài Gòn', shipping_province: 'Hồ Chí Minh', payment_method: 'cod', payment_status: 'unpaid', total: '125000.00' };
const lines = [{ seller_id: 7, product_id: 16, product_name: 'Ổi', quantity: 2 }];
const config = { prefix: 'agri-test', shopId: 11, environment: 'staging' };
const parcel = { weight: 1100, length: 20, width: 12, height: 14, pick_shift: 3 };

test('builds a single-shop COD shipment from order data and uses a stable retry key', () => {
  const result = packagePayload(order, lines, 7, config, parcel);
  assert.equal(result.cod_amount, 125000);
  assert.equal(result.to_phone, '0901234567');
  assert.equal(result.is_new_to_address, true);
  assert.equal(result.payment_type_id, 1);
  assert.deepEqual(result.pick_shift, [3]);
  const changed = packagePayload(order, lines, 7, config, { ...parcel, weight: 1200 });
  assert.equal(changed.client_order_code, result.client_order_code);
  assert.notEqual(previewHash(config, changed), previewHash(config, result));
  assert.notEqual(previewHash({ ...config, environment: 'production' }, result), previewHash(config, result));
});

test('rejects multi-seller unpaid COD and unpaid bank orders before carrier submission', () => {
  const multi = [...lines, { ...lines[0], seller_id: 8 }];
  assert.throws(() => packagePayload(order, multi, 7, config, parcel), { status: 409 });
  assert.throws(() => packagePayload({ ...order, payment_method: 'banking' }, lines, 7, config, parcel), { status: 409 });
  assert.equal(packagePayload({ ...order, payment_status: 'paid' }, multi, 7, config, parcel).cod_amount, 0);
});

test('rejects parcels beyond the supported single-parcel range', () => {
  assert.throws(() => packagePayload(order, lines, 7, config, { ...parcel, weight: 20000 }), { status: 400 });
});
