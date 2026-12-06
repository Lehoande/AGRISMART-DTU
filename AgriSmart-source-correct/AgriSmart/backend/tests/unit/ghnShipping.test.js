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

test('rejects COD without line amounts and rejects unpaid bank orders', () => {
  const multi = [...lines, { ...lines[0], seller_id: 8 }];
  assert.throws(() => packagePayload(order, multi, 7, config, parcel), { status: 409 });
  assert.throws(() => packagePayload({ ...order, payment_method: 'banking' }, lines, 7, config, parcel), { status: 409 });
  assert.equal(packagePayload({ ...order, payment_status: 'paid' }, multi, 7, config, parcel).cod_amount, 0);
});

test('splits multi-shop COD deterministically and preserves every dong', () => {
  const multi = [{ ...lines[0], unit_price: 40000 }, { ...lines[0], product_id: 17, seller_id: 8, quantity: 1, unit_price: 50000 }];
  const first = packagePayload(order, multi, 7, config, parcel);
  const second = packagePayload(order, [...multi].reverse(), 8, config, parcel);
  assert.equal(first.cod_amount, 76923);
  assert.equal(first.cod_amount + second.cod_amount, 125000);
  assert.notEqual(first.client_order_code, second.client_order_code);
  assert.deepEqual(first.items.map(item => item.code), ['16']);
  assert.deepEqual(second.items.map(item => item.code), ['17']);
});

test('keeps a shop voucher on that shop parcel and allocates shared shipping separately', () => {
  const two = [{ ...lines[0], quantity: 1, unit_price: 100000 }, { ...lines[0], product_id: 17, seller_id: 8, quantity: 1, unit_price: 100000 }];
  const discounted = { ...order, total: 190000, discount_amount: 20000, discount_target: 'items', discount_seller_id: 7 };
  assert.equal(packagePayload(discounted, two, 7, config, parcel).cod_amount, 85000);
  assert.equal(packagePayload(discounted, two, 8, config, parcel).cod_amount, 105000);
});

test('rejects parcels beyond the supported single-parcel range', () => {
  assert.throws(() => packagePayload(order, lines, 7, config, { ...parcel, weight: 20000 }), { status: 400 });
});

test('rounds a COD order to the nearest dong once before allocating parcels', () => {
  const two = [{ ...lines[0], unit_price: 50000 }, { ...lines[0], product_id: 17, seller_id: 8, unit_price: 50000 }];
  const fractional = { ...order, total: '125000.75' };
  const first = packagePayload(fractional, two, 7, config, parcel);
  const second = packagePayload(fractional, two, 8, config, parcel);
  assert.equal(first.cod_amount + second.cod_amount, 125001);
});
