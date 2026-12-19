const router = require('express').Router();
const jwt = require('jsonwebtoken');
const pool = require('../db');
const { auth, allowRoles } = require('../middleware');
const AppError = require('../lib/AppError');
const asyncHandler = require('../lib/asyncHandler');
const { parseSellerBanking } = require('../lib/sellerBanking');
const { encryptSensitive } = require('../lib/sensitiveDocuments');
const { parseSellerFoodSafety, saveSellerFoodSafetyCertificate } = require('../lib/sellerFoodSafety');
const { MAX_CERT_BYTES, ALLOWED_MIMES, matchesMagicBytes } = require('../lib/certificateFile');
const { createDirectUpload, readDirectUpload, deleteDirectUpload } = require('../services/directUploads');
const { parseSellerIdentityDocuments } = require('../lib/sellerIdentityDocuments');
const { lockUniqueSellerPhone } = require('../lib/sellerPhone');

router.post('/food-safety-upload-url', auth(), allowRoles('customer'), asyncHandler(async (req, res) => {
  const upload = await createDirectUpload({
    purpose: 'seller-onboard-certificate', userId: Number(req.user.id),
    mimeType: String(req.body.food_safety?.mime_type || req.body.mime_type || ''),
    size: Number(req.body.food_safety?.size ?? req.body.size),
    maxBytes: MAX_CERT_BYTES, allowedMimes: new Set(Object.keys(ALLOWED_MIMES)),
  });
  res.json(upload);
}));

router.post('/', auth(), allowRoles('customer'), asyncHandler(async (req, res) => {
  const farmName = String(req.body.farm_name || '').trim();
  const farmAddress = String(req.body.farm_address || '').trim();
  const identity = parseSellerIdentityDocuments(req.body);
  const banking = parseSellerBanking(req.body);
  const rawPhone = req.body.phone;
  let foodSafety;
  let pendingCertificateKey;
  const foodSafetyBody = req.body.food_safety || {};
  if (foodSafetyBody.upload_id) {
    const pending = await readDirectUpload({
      purpose: 'seller-onboard-certificate', userId: Number(req.user.id), uploadId: foodSafetyBody.upload_id,
      mimeType: String(foodSafetyBody.mime_type || ''), expectedSize: Number(foodSafetyBody.size),
      maxBytes: MAX_CERT_BYTES, allowedMimes: new Set(Object.keys(ALLOWED_MIMES)),
      validate: buffer => matchesMagicBytes(String(foodSafetyBody.mime_type || ''), buffer),
    });
    pendingCertificateKey = pending.key;
    try { foodSafety = parseSellerFoodSafety({ ...foodSafetyBody, file_buffer: pending.buffer, mime_type: pending.mimeType }); }
    catch (error) { await deleteDirectUpload(pendingCertificateKey).catch(() => {}); throw error; }
  } else {
    foodSafety = parseSellerFoodSafety(foodSafetyBody);
  }

  if (farmName.length < 2 || farmName.length > 180) throw new AppError(400, 'Tên gian hàng cần từ 2 đến 180 ký tự');
  if (farmAddress.length < 5 || farmAddress.length > 500) throw new AppError(400, 'Địa chỉ nông trại cần từ 5 đến 500 ký tự');

  const conn = await pool.getConnection();
  let releasePhoneLock;
  try {
    await conn.beginTransaction();
    const [[user]] = await conn.query('SELECT id, name, email, role, role_revision FROM users WHERE id = ? FOR UPDATE', [req.user.id]);
    if (!user || user.role !== 'customer') throw new AppError(409, 'Tài khoản này không thể tạo thêm gian hàng');
    const phoneLock = await lockUniqueSellerPhone(conn, rawPhone, user.id);
    releasePhoneLock = phoneLock.release;
    await conn.query("UPDATE users SET role = 'seller', role_revision = role_revision + 1, phone_verified_at = IF(verified_phone = ?, phone_verified_at, NULL), verified_phone = IF(verified_phone = ?, verified_phone, NULL), phone = ? WHERE id = ?", [phoneLock.phone, phoneLock.phone, phoneLock.phone, user.id]);
    await conn.query(
      "INSERT INTO seller_profiles(user_id, farm_name, farm_address, citizen_id, citizen_card_date, id_card_front_url, id_card_back_url, bank_account_name, bank_name, bank_account_no, tax_id, status) VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending') ON DUPLICATE KEY UPDATE farm_name=VALUES(farm_name), farm_address=VALUES(farm_address), citizen_id=VALUES(citizen_id), citizen_card_date=VALUES(citizen_card_date), id_card_front_url=VALUES(id_card_front_url), id_card_back_url=VALUES(id_card_back_url), bank_account_name=VALUES(bank_account_name), bank_name=VALUES(bank_name), bank_account_no=VALUES(bank_account_no), tax_id=VALUES(tax_id), status='pending', reviewed_at=NULL, reviewed_by=NULL, review_note=NULL",
      [user.id, farmName, farmAddress, encryptSensitive(identity.citizenId), identity.citizenCardDate, encryptSensitive(identity.idCardFrontUrl), encryptSensitive(identity.idCardBackUrl), encryptSensitive(banking.bankAccountName), encryptSensitive(banking.bankName), encryptSensitive(banking.bankAccountNo), encryptSensitive(banking.taxId)]
    );
    await saveSellerFoodSafetyCertificate(conn, user.id, foodSafety);
    const token = jwt.sign({ id: user.id, name: user.name, email: user.email, role: 'seller', role_revision: Number(user.role_revision) + 1 }, process.env.JWT_SECRET, { expiresIn: '7d' });
    await conn.commit();
    if (pendingCertificateKey) await deleteDirectUpload(pendingCertificateKey).catch(() => {});
    res.status(201).json({ token, user: { id: user.id, name: user.name, email: user.email, role: 'seller' } });
  } catch (error) {
    await conn.rollback();
    if (pendingCertificateKey) await deleteDirectUpload(pendingCertificateKey).catch(() => {});
    throw error;
  } finally {
    if (releasePhoneLock) await releasePhoneLock();
    conn.release();
  }
}));

module.exports = router;
