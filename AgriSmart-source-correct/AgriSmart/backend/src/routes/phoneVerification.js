const { randomUUID } = require('node:crypto');
const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const { lockUniqueSellerPhone } = require('../lib/sellerPhone');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { normalizeMobile, smsConfigured, sendOtp, checkOtp } = require('../services/smsVerification');

router.use(auth(), allowRoles('customer', 'seller'));

router.get('/', asyncHandler(async (req, res) => {
  const [[user]] = await pool.query('SELECT phone, verified_phone, phone_verified_at FROM users WHERE id = ?', [req.user.id]);
  const verified = !!user?.phone_verified_at && normalizeMobile(user.phone) === user.verified_phone;
  res.json({ phone: user?.phone ?? '', verified, available: smsConfigured() });
}));

router.post('/request', asyncHandler(async (req, res) => {
  if (!smsConfigured()) throw new AppError(503, 'Dịch vụ OTP qua SMS chưa được cấu hình.');
  const phone = normalizeMobile(req.body.phone);
  if (!phone) throw new AppError(400, 'Nhập số di động Việt Nam hợp lệ.');
  const nonce = randomUUID();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[user]] = await conn.query(
      'SELECT phone, verified_phone, phone_verified_at FROM users WHERE id = ? FOR UPDATE', [req.user.id],
    );
    if (!user) throw new AppError(404, 'Không tìm thấy tài khoản.');
    if (user.phone_verified_at && user.verified_phone === phone && normalizeMobile(user.phone) === phone) {
      throw new AppError(409, 'Số điện thoại này đã được xác minh.');
    }
    const [[pending]] = await conn.query(
      `SELECT requested_at > NOW() - INTERVAL 60 SECOND AS cooling,
              IF(send_day = CURDATE(), sends, 0) AS today,
              checking_until > NOW() AS checking
       FROM phone_verification_challenges WHERE user_id = ? FOR UPDATE`, [req.user.id],
    );
    if (pending?.cooling || pending?.checking || Number(pending?.today ?? 0) >= 5) {
      throw new AppError(429, 'Hãy chờ ít nhất 60 giây. Mỗi tài khoản được gửi tối đa 5 mã mỗi ngày.');
    }
    await conn.query(
      `INSERT INTO phone_verification_limits (phone, send_day, sends) VALUES (?, CURDATE(), 0)
       ON DUPLICATE KEY UPDATE phone = phone`, [phone],
    );
    const [[limit]] = await conn.query(
      'SELECT IF(send_day = CURDATE(), sends, 0) AS today FROM phone_verification_limits WHERE phone = ? FOR UPDATE', [phone],
    );
    if (Number(limit.today) >= 5) throw new AppError(429, 'Số điện thoại đã đạt giới hạn gửi mã hôm nay.');
    await conn.query('UPDATE phone_verification_limits SET sends = ?, send_day = CURDATE() WHERE phone = ?',
      [Number(limit.today) + 1, phone]);
    const sends = Number(pending?.today ?? 0) + 1;
    await conn.query(
      `INSERT INTO phone_verification_challenges (user_id, phone, nonce, requested_at, expires_at, send_day, sends)
       VALUES (?, ?, ?, NOW(), NOW() + INTERVAL 10 MINUTE, CURDATE(), ?)
       ON DUPLICATE KEY UPDATE phone = VALUES(phone), nonce = VALUES(nonce), provider_sid = NULL,
         requested_at = NOW(), expires_at = NOW() + INTERVAL 10 MINUTE, send_day = CURDATE(), sends = VALUES(sends),
         checking_until = NULL, attempts = 0, consumed_at = NULL`, [req.user.id, phone, nonce, sends],
    );
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  const sid = await sendOtp(phone);
  await pool.query('UPDATE phone_verification_challenges SET provider_sid = ? WHERE user_id = ? AND nonce = ?',
    [sid, req.user.id, nonce]);
  res.json({ challenge: nonce, phone });
}));

router.post('/confirm', asyncHandler(async (req, res) => {
  const { challenge, code } = req.body;
  if (typeof challenge !== 'string' || !/^[a-f0-9-]{36}$/i.test(challenge)
      || typeof code !== 'string' || !/^\d{4,10}$/.test(code)) throw new AppError(400, 'Mã OTP không hợp lệ.');
  const [claim] = await pool.query(
    `UPDATE phone_verification_challenges SET attempts = attempts + 1, checking_until = NOW() + INTERVAL 15 SECOND
     WHERE user_id = ? AND nonce = ? AND provider_sid IS NOT NULL AND consumed_at IS NULL AND expires_at > NOW()
       AND attempts < 5 AND (checking_until IS NULL OR checking_until <= NOW())`, [req.user.id, challenge],
  );
  if (!claim.affectedRows) throw new AppError(409, 'Yêu cầu đã hết hạn, đang được kiểm tra hoặc đã dùng hết lượt nhập mã.');
  try {
    const [[pending]] = await pool.query(
      'SELECT phone, provider_sid FROM phone_verification_challenges WHERE user_id = ? AND nonce = ?', [req.user.id, challenge],
    );
    if (!pending || !await checkOtp(pending.provider_sid, pending.phone, code)) {
      throw new AppError(400, 'Mã OTP không đúng. Hãy thử lại.');
    }
    const conn = await pool.getConnection();
    let releasePhoneLock;
    try {
      await conn.beginTransaction();
      await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [req.user.id]);
      let verifiedPhone = pending.phone;
      if (req.user.role === 'seller') {
        const phoneLock = await lockUniqueSellerPhone(conn, pending.phone, req.user.id);
        releasePhoneLock = phoneLock.release;
        verifiedPhone = phoneLock.phone;
      }
      const [consumed] = await conn.query(
        `UPDATE phone_verification_challenges SET consumed_at = NOW()
         WHERE user_id = ? AND nonce = ? AND consumed_at IS NULL AND expires_at > NOW()`, [req.user.id, challenge],
      );
      if (!consumed.affectedRows) throw new AppError(409, 'Yêu cầu đã hết hạn hoặc đã thay đổi.');
      await conn.query('UPDATE users SET phone = ?, verified_phone = ?, phone_verified_at = NOW() WHERE id = ?',
        [verifiedPhone, verifiedPhone, req.user.id]);
      await conn.commit();
      res.json({ phone: verifiedPhone, verified: true, available: true });
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      if (releasePhoneLock) await releasePhoneLock();
      conn.release();
    }
  } finally {
    await pool.query('UPDATE phone_verification_challenges SET checking_until = NULL WHERE user_id = ? AND nonce = ?',
      [req.user.id, challenge]).catch(() => {});
  }
}));

module.exports = router;
