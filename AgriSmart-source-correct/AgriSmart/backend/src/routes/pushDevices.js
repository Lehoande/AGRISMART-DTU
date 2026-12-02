const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');

router.use(auth(), allowRoles('customer', 'seller'));

function deviceId(value) {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)) throw new AppError(400, 'Mã thiết bị không hợp lệ.');
  return value.toLowerCase();
}

router.put('/:id', asyncHandler(async (req, res) => {
  if (process.env.EXPO_PUSH_ENABLED !== '1') throw new AppError(503, 'Máy chủ chưa được cấu hình gửi thông báo đẩy.');
  const id = deviceId(req.params.id);
  const token = req.body.token;
  if (!['customer', 'seller'].includes(req.user.role) || typeof token !== 'string'
      || !/^(?:Exponent|Expo)PushToken\[[A-Za-z0-9_-]{16,130}\]$/.test(token)) {
    throw new AppError(400, 'Mã thông báo thiết bị không hợp lệ.');
  }
  try {
    await pool.query(
      `INSERT INTO push_devices (id, user_id, token) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE user_id = IF(id = VALUES(id), VALUES(user_id), user_id),
         token = IF(id = VALUES(id), VALUES(token), token), active = IF(id = VALUES(id), TRUE, active)`,
      [id, req.user.id, token],
    );
    const [[device]] = await pool.query(
      'SELECT id FROM push_devices WHERE id = ? AND user_id = ? AND token = ? AND active = TRUE', [id, req.user.id, token],
    );
    if (!device) throw new AppError(409, 'Thiết bị đã được đăng ký bằng cấu hình khác.');
    res.json({ enabled: true });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, 'Thiết bị đã được đăng ký bằng cấu hình khác.');
    throw error;
  }
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  await pool.query('UPDATE push_devices SET active = FALSE WHERE id = ? AND user_id = ?', [deviceId(req.params.id), req.user.id]);
  res.json({ enabled: false });
}));

module.exports = router;
