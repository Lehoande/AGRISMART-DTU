const assert = require('node:assert/strict');
const { test } = require('node:test');
const { normalizeMobile, smsConfigured, sendOtp, checkOtp } = require('../../src/services/smsVerification');

test('normalizes Vietnamese mobile numbers and rejects unrelated formats', () => {
  assert.equal(normalizeMobile('090 123 4567'), '+84901234567');
  assert.equal(normalizeMobile('+84-901-234-567'), '+84901234567');
  assert.equal(normalizeMobile('84901234567'), '+84901234567');
  assert.equal(normalizeMobile('0212345678'), null);
  assert.equal(normalizeMobile('+19012345678'), null);
});

test('OTP confirmation requires a provider-approved code for the same number', async t => {
  const previousFetch = global.fetch;
  const variables = ['TWILIO_VERIFY_SERVICE_SID', 'TWILIO_VERIFY_API_KEY', 'TWILIO_VERIFY_API_SECRET'];
  const old = variables.map(name => process.env[name]);
  t.after(() => {
    global.fetch = previousFetch;
    variables.forEach((name, index) => {
      if (old[index] === undefined) delete process.env[name];
      else process.env[name] = old[index];
    });
  });
  variables.forEach(name => delete process.env[name]);
  assert.equal(smsConfigured(), false);
  await assert.rejects(sendOtp('+84901234567'), { status: 503 });
  process.env.TWILIO_VERIFY_SERVICE_SID = 'VA' + 'a'.repeat(32);
  process.env.TWILIO_VERIFY_API_KEY = 'SK' + 'b'.repeat(32);
  process.env.TWILIO_VERIFY_API_SECRET = 'test-secret';
  const sid = 'VE' + 'c'.repeat(32);
  global.fetch = async (url, request) => {
    if (url.endsWith('/Verifications')) {
      assert.equal(request.body.get('Channel'), 'sms');
      return { ok: true, json: async () => ({ status: 'pending', to: '+84901234567', sid }) };
    }
    assert.equal(request.body.get('VerificationSid'), sid);
    return { ok: true, json: async () => ({
      status: request.body.get('Code') === '654321' ? 'approved' : 'pending', valid: true, to: '+84901234567',
    }) };
  };
  assert.equal(await sendOtp('+84901234567'), sid);
  assert.equal(await checkOtp(sid, '+84901234567', '654321'), true);
  assert.equal(await checkOtp(sid, '+84901234568', '654321'), false);
  assert.equal(await checkOtp(sid, '+84901234567', '123456'), false);
});
