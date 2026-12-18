const { timingSafeEqual } = require('node:crypto');

function isCronAuthorized(authorization, secret = process.env.CRON_SECRET) {
  if (typeof secret !== 'string' || secret.length < 32 || typeof authorization !== 'string') return false;
  const expected = Buffer.from(`Bearer ${secret}`, 'utf8');
  const received = Buffer.from(authorization, 'utf8');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

module.exports = { isCronAuthorized };
