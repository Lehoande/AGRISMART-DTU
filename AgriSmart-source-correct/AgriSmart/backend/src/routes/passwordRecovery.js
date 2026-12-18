const router = require('express').Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const pool = require('../db');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { sendRecoveryMail } = require('../services/mailer');

const digest = token => crypto.createHash('sha256').update(token).digest();

function validate(req, res, next) {
  const [error] = validationResult(req).array();
  if (error) return res.status(400).json({ message: error.msg });
  next();
}

router.post('/request', [
  body('email').isEmail().withMessage('Email không hợp lệ.').normalizeEmail(),
], validate, asyncHandler(async (req, res) => {
  if (!process.env.SMTP_HOST) throw new AppError(503, 'Dịch vụ gửi email khôi phục chưa được cấu hình.');
  const token = crypto.randomBytes(24).toString('base64url');
  const tokenHash = digest(token);
  const conn = await pool.getConnection();
  let recipient;
  try {
    await conn.beginTransaction();
    const [[account]] = await conn.query(
      "SELECT id, email, password_hash FROM users WHERE email = ? AND role IN ('customer','seller') AND is_active=1 FOR UPDATE",
      [req.body.email],
    );
    if (account) {
      const [[recent]] = await conn.query(
        'SELECT user_id FROM password_recoveries WHERE user_id = ? AND requested_at > NOW() - INTERVAL 2 MINUTE',
        [account.id],
      );
      if (!recent) {
        await conn.query(
          `INSERT INTO password_recoveries (user_id, token_hash, expected_password_hash, expires_at)
           VALUES (?, ?, ?, NOW() + INTERVAL 15 MINUTE)
           ON DUPLICATE KEY UPDATE token_hash = ?, expected_password_hash = ?,
             expires_at = NOW() + INTERVAL 15 MINUTE, requested_at = NOW()`,
          [account.id, tokenHash, account.password_hash, tokenHash, account.password_hash],
        );
        recipient = account.email;
      }
    }
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  res.json({ message: 'Nếu email thuộc tài khoản AgriSmart, bạn sẽ nhận được mã khôi phục.' });
  if (recipient) void sendRecoveryMail(recipient, token).catch(() => console.error('Không gửi được email khôi phục.'));
}));

router.post('/confirm', [
  body('code').isString().bail().trim().matches(/^[A-Za-z0-9_-]{32}$/).withMessage('Mã khôi phục không hợp lệ.'),
  body('password').isString().bail().custom(value => Buffer.byteLength(value, 'utf8') <= 72 && value.length >= 8)
    .withMessage('Mật khẩu cần ít nhất 8 ký tự và tối đa 72 byte.'),
], validate, asyncHandler(async (req, res) => {
  const tokenHash = digest(req.body.code);
  const [[recovery]] = await pool.query(
    'SELECT user_id FROM password_recoveries WHERE token_hash = ? AND expires_at > NOW()', [tokenHash],
  );
  if (!recovery) throw new AppError(400, 'Mã khôi phục hết hạn hoặc không hợp lệ.');
  const passwordHash = await bcrypt.hash(req.body.password, 12);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[account]] = await conn.query('SELECT password_hash,is_active FROM users WHERE id = ? FOR UPDATE', [recovery.user_id]);
    const [[token]] = await conn.query(
      'SELECT expected_password_hash FROM password_recoveries WHERE user_id = ? AND token_hash = ? AND expires_at > NOW() FOR UPDATE',
      [recovery.user_id, tokenHash],
    );
    if (!token || Number(account?.is_active) !== 1 || account?.password_hash !== token.expected_password_hash) {
      throw new AppError(400, 'Mã khôi phục hết hạn hoặc không hợp lệ.');
    }
    await conn.query('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, recovery.user_id]);
    await conn.query('DELETE FROM password_recoveries WHERE user_id = ?', [recovery.user_id]);
    await conn.commit();
    res.json({ message: 'Đã đặt lại mật khẩu.' });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));

module.exports = router;
