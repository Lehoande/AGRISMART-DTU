const { createHash } = require('node:crypto');
const AppError = require('./AppError');
const { normalizeMobile } = require('../services/smsVerification');

async function lockUniqueSellerPhone(conn, rawPhone, exceptUserId = null) {
  const phone = normalizeMobile(rawPhone);
  if (!phone) throw new AppError(400, 'Nhập số điện thoại người bán hợp lệ.');

  // MySQL named locks serialize registrations/profile updates for the same
  // canonical number, including concurrent requests on different app workers.
  const lockName = `agri_seller_phone_${createHash('sha256').update(phone).digest('hex').slice(0, 40)}`;
  const [[lockResult]] = await conn.query('SELECT GET_LOCK(?, 10) AS acquired', [lockName]);
  if (Number(lockResult?.acquired) !== 1) {
    throw new AppError(503, 'Chưa kiểm tra được số điện thoại. Vui lòng thử lại.');
  }

  let released = false;
  const release = async () => {
    if (released) return;
    released = true;
    await conn.query('SELECT RELEASE_LOCK(?) AS released', [lockName]).catch(() => {});
  };

  try {
    const params = [];
    let query = "SELECT id, phone FROM users WHERE role = 'seller' AND phone IS NOT NULL";
    if (exceptUserId != null) {
      query += ' AND id <> ?';
      params.push(exceptUserId);
    }
    query += ' FOR UPDATE';
    const [sellers] = await conn.query(query, params);
    if (sellers.some((seller) => normalizeMobile(String(seller.phone || '')) === phone)) {
      throw new AppError(409, 'Số điện thoại này đã được tài khoản người bán khác sử dụng.');
    }
    return { phone, release };
  } catch (error) {
    await release();
    throw error;
  }
}

module.exports = { lockUniqueSellerPhone };
