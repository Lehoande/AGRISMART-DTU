const AppError = require('../lib/AppError');

function normalizeMobile(value) {
  if (typeof value !== 'string') return null;
  const compact = value.trim().replace(/[ .-]/g, '');
  const match = compact.match(/^(?:0|\+?84)([35789]\d{8})$/);
  return match ? '+84' + match[1] : null;
}

function smsConfigured() {
  const { TWILIO_VERIFY_SERVICE_SID: service, TWILIO_VERIFY_API_KEY: key, TWILIO_VERIFY_API_SECRET: secret } = process.env;
  return /^VA[a-f0-9]{32}$/i.test(service ?? '') && /^SK[a-f0-9]{32}$/i.test(key ?? '') && !!secret;
}

async function verifyRequest(path, form) {
  if (!smsConfigured()) throw new AppError(503, 'Dịch vụ OTP qua SMS chưa được cấu hình.');
  const { TWILIO_VERIFY_SERVICE_SID: service, TWILIO_VERIFY_API_KEY: key, TWILIO_VERIFY_API_SECRET: secret } = process.env;
  let response;
  try {
    response = await fetch(`https://verify.twilio.com/v2/Services/${service}/${path}`, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + Buffer.from(key + ':' + secret).toString('base64') },
      body: new URLSearchParams(form),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new AppError(502, 'Chưa kết nối được dịch vụ OTP. Hãy thử lại sau.');
  }
  const data = await response.json().catch(() => null);
  if (response.status === 429) throw new AppError(429, 'Đã vượt giới hạn yêu cầu OTP. Hãy chờ rồi thử lại.');
  if (path === 'VerificationCheck' && response.status === 404) {
    throw new AppError(400, 'Mã OTP đã hết hạn. Hãy yêu cầu mã mới.');
  }
  if (!response.ok || !data) throw new AppError(502, 'Dịch vụ SMS chưa xử lý được yêu cầu.');
  return data;
}

async function sendOtp(phone) {
  const data = await verifyRequest('Verifications', { To: phone, Channel: 'sms' });
  if (data.status !== 'pending' || data.to !== phone || !/^VE[a-f0-9]{32}$/i.test(data.sid ?? '')) {
    throw new AppError(502, 'Nhà cung cấp chưa xác nhận gửi mã OTP.');
  }
  return data.sid;
}

async function checkOtp(sid, phone, code) {
  const data = await verifyRequest('VerificationCheck', { VerificationSid: sid, Code: code });
  return data.status === 'approved' && data.valid === true && data.to === phone;
}

module.exports = { normalizeMobile, smsConfigured, sendOtp, checkOtp };
