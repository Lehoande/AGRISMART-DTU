const { test } = require('node:test');
const assert = require('node:assert/strict');
const { earnedPoints, maximumPoints } = require('../../src/services/loyaltyPoints');

test('earns one point per full 10,000 đồng of merchandise paid', () => {
  assert.equal(earnedPoints(9999), 0);
  assert.equal(earnedPoints(34999), 3);
  assert.equal(earnedPoints(-1), 0);
});

test('redemption rounds down so the discount never exceeds 10% of merchandise', () => {
  assert.equal(maximumPoints(999), 0);
  assert.equal(maximumPoints(1000), 1);
  assert.equal(maximumPoints(75999), 75);
});
