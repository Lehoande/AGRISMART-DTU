const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isCronAuthorized } = require('../../src/lib/cronAuth');
const { getBackgroundJobSchedules } = require('../../src/services/backgroundJobs');

test('scheduled maintenance token is required and compared exactly', () => {
  const secret = 'background-jobs-test-secret-at-least-32';
  assert.equal(isCronAuthorized(undefined, secret), false);
  assert.equal(isCronAuthorized(`Bearer ${secret}`, ''), false);
  assert.equal(isCronAuthorized(`Bearer ${secret}x`, secret), false);
  assert.equal(isCronAuthorized(`Bearer ${secret}`, secret), true);
});

test('all existing maintenance tasks are registered with their operational cadence', () => {
  const schedules = Object.fromEntries(getBackgroundJobSchedules().map(job => [job.name, job.intervalMs]));
  assert.deepEqual(schedules, {
    'push-outbox': 15_000,
    'shipment-sync': 60_000,
    'sepay-refunds': 30_000,
    'payment-expiry': 10_000,
    'complaint-deadlines': 30 * 60_000,
    'batch-expiry': 60_000,
  });
});
