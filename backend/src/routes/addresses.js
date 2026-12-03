const router = require('express').Router();
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const asyncHandler = require('../lib/asyncHandler');
const AppError = require('../lib/AppError');
const { positiveInt } = require('../lib/validate');

router.use(auth(), allowRoles('customer', 'seller'));

const fields = { label: 60, name: 120, phone: 30, address: 500, ward: 120, district: 120, province: 120 };

function parseAddress(body) {
  const result = Object.fromEntries(Object.entries(fields).map(([key, max]) => {
    const value = typeof body?.[key] === 'string' ? body[key].trim() : '';
    if (value.length > max) throw new AppError(400, 'Thông tin địa chỉ vượt quá độ dài cho phép.');
    return [key, value];
  }));
  if (!result.label || result.name.length < 2 || !/^[+\d][\d\s.-]{7,14}$/.test(result.phone)
    || result.address.length < 5 || !result.ward || !result.province) {
    throw new AppError(400, 'Hãy kiểm tra tên địa chỉ, người nhận, điện thoại, số nhà, phường/xã và tỉnh/thành.');
  }
  return result;
}

router.get('/', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id,label,name,phone,address,ward,district,province FROM customer_addresses WHERE user_id=? ORDER BY id DESC',
    [req.user.id],
  );
  res.json(rows);
}));

router.post('/', asyncHandler(async (req, res) => {
  const address = parseAddress(req.body);
  const [created] = await pool.query(
    'INSERT INTO customer_addresses(user_id,label,name,phone,address,ward,district,province) VALUES(?,?,?,?,?,?,?,?)',
    [req.user.id, ...Object.values(address)],
  );
  res.status(201).json({ id: created.insertId, ...address });
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const id = positiveInt(req.params.id, 'address_id');
  const address = parseAddress(req.body);
  const [updated] = await pool.query(
    'UPDATE customer_addresses SET label=?,name=?,phone=?,address=?,ward=?,district=?,province=? WHERE user_id=? AND id=?',
    [...Object.values(address), req.user.id, id],
  );
  if (!updated.affectedRows) throw new AppError(404, 'Không tìm thấy địa chỉ.');
  res.json({ id, ...address });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const [removed] = await pool.query('DELETE FROM customer_addresses WHERE user_id=? AND id=?',
    [req.user.id, positiveInt(req.params.id, 'address_id')]);
  if (!removed.affectedRows) throw new AppError(404, 'Không tìm thấy địa chỉ.');
  res.json({ message: 'Đã xóa địa chỉ.' });
}));

module.exports = router;
