const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseGhnOrder, serializeTracking } = require('../../src/services/ghnTracking');

const shipment = { tracking_number: 'ab123', shipping_phone: '090 123 4567' };
const provider = { order_code: 'AB123', shop_id: 123, status: 'delivering', to_phone: '+84901234567',
  updated_date: '2026-08-26T11:00:00+07:00', leadtime: '2026-08-27T17:00:00Z' };

test('retains only verified tracking status and dates', () => {
  assert.deepEqual(parseGhnOrder(provider, shipment, 123), {
    status: 'delivering', statusAt: '2026-08-26T04:00:00.000Z', eta: '2026-08-27T17:00:00.000Z',
  });
  assert.equal(parseGhnOrder({ ...provider, leadtime: '0001-01-01T00:00:00Z' }, shipment, 123).eta, null);
});

test('rejects GHN details for a different recipient, tracking code or shop', () => {
  assert.throws(() => parseGhnOrder({ ...provider, to_phone: '0901234568' }, shipment, 123), { status: 409 });
  assert.throws(() => parseGhnOrder({ ...provider, order_code: 'DIFF1' }, shipment, 123), { status: 409 });
  assert.throws(() => parseGhnOrder(provider, shipment, 321), { status: 409 });
});

test('normalizes stored history to an array', () => {
  assert.deepEqual(serializeTracking({ carrier_history: null }).carrier_history, []);
  assert.deepEqual(serializeTracking({ carrier_history: '[{"status":"picked"}]' }).carrier_history, [{ status: 'picked' }]);
});
