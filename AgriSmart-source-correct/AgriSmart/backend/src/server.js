require('dotenv').config({ path: ['.env.local', '.env'] });
const { normalizeMobile } = require('./services/smsVerification');
const { parseOptionalJpeg } = require('./lib/jpeg');
const { encryptSensitive } = require('./lib/sensitiveDocuments');
const { parseSellerFoodSafety, saveSellerFoodSafetyCertificate } = require('./lib/sellerFoodSafety');
const { parseSellerIdentityDocuments } = require('./lib/sellerIdentityDocuments');
const { lockUniqueSellerPhone } = require('./lib/sellerPhone');
const { createDirectUpload, readDirectUpload, deleteDirectUpload } = require('./services/directUploads');
const { MAX_CERT_BYTES, ALLOWED_MIMES, matchesMagicBytes } = require('./lib/certificateFile');
const { isCronAuthorized } = require('./lib/cronAuth');
const { runMaintenanceJobs, startBackgroundJobs } = require('./services/backgroundJobs');
const { publicFoodSafetyEligibility } = require('./lib/productFoodSafety');
const { recommendProducts } = require('./services/productRecommendations');
const { randomUUID } = require('crypto');
const { writePrivateFile, readPrivateFile, deletePrivateFile } = require('./services/privateFileStore');
const express=require('express'),cors=require('cors'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken'),{body,validationResult}=require('express-validator'),pool=require('./db'),{auth,allowRoles,BUYER_ROLES}=require('./middleware');
const app=express();app.use(cors({origin:process.env.CLIENT_ORIGIN||true}));
app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
});
app.use('/api/payments/sepay/webhook',express.json({limit:'1mb',verify:(req,_res,buf)=>{req.rawBody=Buffer.from(buf)}}));
app.use(express.json({limit:'32mb'}));
app.use(express.urlencoded({limit:'32mb',extended:true}));
const run=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const check=(req,res,next)=>{const e=validationResult(req);if(!e.isEmpty())return res.status(400).json({message:e.array()[0].msg});next()};
app.use('/api/auth/social', require('./routes/socialAuth'));
app.get('/api/health',(q,s)=>s.json({status:'ok'}));
app.use('/api/public',require('./routes/public'));
app.use('/api/admin/payouts', require('./routes/adminPayouts'));
app.use('/api/admin/refunds', require('./routes/adminRefunds'));
app.use('/api/admin/chat-reports', require('./routes/adminChatReports'));
app.use('/api/admin',require('./routes/admin'));
app.get('/api/categories',run(async(q,s)=>{const [rows]=await pool.query('SELECT id,name,slug FROM categories ORDER BY name');s.json(rows)}));
app.post('/api/categories',auth(),allowRoles('admin','manager'),run(async(q,s)=>{const name=String(q.body.name||'').trim();const slug=String(q.body.slug||name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')).trim();if(name.length<2||name.length>100||!/^[-a-z0-9]{2,120}$/.test(slug))return s.status(400).json({message:'Tên hoặc mã danh mục không hợp lệ'});try{const [r]=await pool.query('INSERT INTO categories(name,slug) VALUES(?,?)',[name,slug]);s.status(201).json({id:r.insertId,name,slug})}catch(e){if(e.code==='ER_DUP_ENTRY')return s.status(409).json({message:'Tên hoặc mã danh mục đã tồn tại'});throw e}}));
app.patch('/api/categories/:id',auth(),allowRoles('admin','manager'),run(async(q,s)=>{const id=Number(q.params.id),name=String(q.body.name||'').trim(),slug=String(q.body.slug||'').trim();if(!Number.isSafeInteger(id)||id<1||name.length<2||name.length>100||!/^[-a-z0-9]{2,120}$/.test(slug))return s.status(400).json({message:'Tên hoặc mã danh mục không hợp lệ'});try{const [r]=await pool.query('UPDATE categories SET name=?,slug=? WHERE id=?',[name,slug,id]);if(!r.affectedRows)return s.status(404).json({message:'Không tìm thấy danh mục'});s.json({id,name,slug})}catch(e){if(e.code==='ER_DUP_ENTRY')return s.status(409).json({message:'Tên hoặc mã danh mục đã tồn tại'});throw e}}));
app.delete('/api/categories/:id',auth(),allowRoles('admin'),run(async(q,s)=>{const id=Number(q.params.id);if(!Number.isSafeInteger(id)||id<1)return s.status(400).json({message:'Mã danh mục không hợp lệ'});const [[{used}]]=await pool.query('SELECT COUNT(*) used FROM products WHERE category_id=?',[id]);if(used)return s.status(409).json({message:'Danh mục đang được sản phẩm sử dụng; hãy chuyển các sản phẩm sang danh mục khác trước.'});const [r]=await pool.query('DELETE FROM categories WHERE id=?',[id]);if(!r.affectedRows)return s.status(404).json({message:'Không tìm thấy danh mục'});s.json({message:'Đã xóa danh mục'})}));
const registrationPhone = () => body('phone').custom(value => typeof value === 'string' && value.length <= 30 && Boolean(normalizeMobile(value))).withMessage('Nhập số điện thoại di động Việt Nam đủ 10 chữ số hoặc dùng mã +84.');
app.post('/api/auth/register-seller/upload-url',run(async(q,s)=>{
  const foodSafety = q.body?.food_safety || q.body || {};
  const upload = await createDirectUpload({
    purpose:'seller-registration-certificate', userId:0,
    mimeType:String(foodSafety.mime_type || ''), size:Number(foodSafety.size),
    maxBytes:MAX_CERT_BYTES, allowedMimes:new Set(Object.keys(ALLOWED_MIMES)),
  });
  s.json(upload);
}));
app.post('/api/auth/register',[body('name').trim().isLength({min:2,max:120}),body('email').isEmail().normalizeEmail(),body('password').isLength({min:8}),registrationPhone().optional({nullable:true}),body('address').optional({nullable:true}).isLength({max:5000})],check,run(async(q,s)=>{const {name,email,password}=q.body;const phone=normalizeMobile(q.body.phone),address=q.body.address?String(q.body.address).trim():null;const [old]=await pool.query('SELECT id FROM users WHERE email=?',[email]);if(old.length)return s.status(409).json({message:'Email đã được đăng ký.'});const hash=await bcrypt.hash(password,12);const [r]=await pool.query('INSERT INTO users(name,email,password_hash,phone,address) VALUES(?,?,?,?,?)',[name,email,hash,phone,address]);s.status(201).json({id:r.insertId,message:'Account created.'})}));
app.post('/api/auth/register-seller',[
  body('name').trim().isLength({min:2,max:120}), body('email').isEmail().normalizeEmail(),
  body('password').isLength({min:8}), registrationPhone(),
  body('farm_name').trim().isLength({min:2,max:180}), body('farm_address').trim().isLength({min:5,max:500}),
  body('citizen_id').optional({nullable:true}).trim().matches(/^\d{9,12}$/).withMessage('Số Căn cước công dân phải từ 9 đến 12 chữ số'),
  body('citizen_card_date').optional({nullable:true}).isISO8601().withMessage('Ngày cấp CCCD không hợp lệ'),
],check,run(async(q,s)=>{
  const {name,email,password,phone,farm_name,farm_address}=q.body;
  const { parseSellerBanking } = require('./lib/sellerBanking');
  const banking = parseSellerBanking(q.body);
  let foodSafety;
  let pendingCertificateKey;
  const foodSafetyBody = q.body.food_safety || {};
  if (foodSafetyBody.upload_id) {
    const pending = await readDirectUpload({
      purpose:'seller-registration-certificate', userId:0, uploadId:foodSafetyBody.upload_id,
      mimeType:String(foodSafetyBody.mime_type || ''), expectedSize:Number(foodSafetyBody.size),
      maxBytes:MAX_CERT_BYTES, allowedMimes:new Set(Object.keys(ALLOWED_MIMES)),
      validate:buffer=>matchesMagicBytes(String(foodSafetyBody.mime_type || ''),buffer),
    });
    pendingCertificateKey = pending.key;
    try { foodSafety = parseSellerFoodSafety({ ...foodSafetyBody, file_buffer:pending.buffer, mime_type:pending.mimeType }); }
    catch(error) { await deleteDirectUpload(pendingCertificateKey).catch(()=>{}); throw error; }
  } else {
    foodSafety = parseSellerFoodSafety(foodSafetyBody);
  }
  const identity = parseSellerIdentityDocuments(q.body);
  const conn=await pool.getConnection();
  let releasePhoneLock;
  try {
    await conn.beginTransaction();
    const [old]=await conn.query('SELECT id FROM users WHERE email=? FOR UPDATE',[email]);
    if(old.length){await conn.rollback();return s.status(409).json({message:'Email đã được đăng ký.'})}
    const phoneLock = await lockUniqueSellerPhone(conn, phone);
    releasePhoneLock = phoneLock.release;
    const hash=await bcrypt.hash(password,12);
    const [created]=await conn.query('INSERT INTO users(name,email,password_hash,phone,address,role) VALUES(?,?,?,?,?,\'seller\')',[name.trim(),email,hash,phoneLock.phone,farm_address.trim()]);
    await conn.query("INSERT INTO seller_profiles(user_id,farm_name,farm_address,citizen_id,citizen_card_date,id_card_front_url,id_card_back_url,bank_account_name,bank_name,bank_account_no,tax_id,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending')",[created.insertId,farm_name.trim(),farm_address.trim(),encryptSensitive(identity.citizenId),identity.citizenCardDate,encryptSensitive(identity.idCardFrontUrl),encryptSensitive(identity.idCardBackUrl),encryptSensitive(banking.bankAccountName),encryptSensitive(banking.bankName),encryptSensitive(banking.bankAccountNo),encryptSensitive(banking.taxId)]);
    await saveSellerFoodSafetyCertificate(conn, created.insertId, foodSafety);
    await conn.commit();
    if (pendingCertificateKey) await deleteDirectUpload(pendingCertificateKey).catch(()=>{});
    s.status(201).json({id:created.insertId,message:'Seller account created.'});
  } catch(error) { await conn.rollback(); if (pendingCertificateKey) await deleteDirectUpload(pendingCertificateKey).catch(()=>{}); throw error; }
  finally { if (releasePhoneLock) await releasePhoneLock(); conn.release(); }
}));
async function finishLogin(res, account, password) {
  if (!account || !await bcrypt.compare(password, account.password_hash)) {
    return res.status(401).json({message:'Thông tin đăng nhập không chính xác.'});
  }
  if (Number(account.is_active) !== 1) return res.status(403).json({ message: 'Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.' });
  if (account.two_factor_enabled) {
    return res.json({requires_two_factor:true,
      challenge_token:jwt.sign({sub:account.id,purpose:'2fa-login',role_revision:account.role_revision},process.env.JWT_SECRET,{expiresIn:'5m'})});
  }
  const {id,name,email,role}=account;
  const user={id,name,email,role};
  return res.json({token:jwt.sign({...user,role_revision:account.role_revision},process.env.JWT_SECRET,{expiresIn:'7d'}),user});
}

app.post('/api/auth/login', [body('email').isEmail().normalizeEmail(), body('password').notEmpty()], check, run(async (req, res) => {
  const [[account]] = await pool.query(
    'SELECT id,name,email,password_hash,role,role_revision,two_factor_enabled,is_active FROM users WHERE email=?', [req.body.email],
  );
  return finishLogin(res, account, req.body.password);
}));

app.post('/api/auth/seller-login', [
  body('phone').isString().bail().trim().matches(/^[+\d][\d .-]{7,14}$/).withMessage('Số điện thoại không hợp lệ.'),
  body('password').isString().bail().notEmpty(),
], check, run(async (req, res) => {
  const phone = normalizeMobile(req.body.phone) || req.body.phone.replace(/[ .-]/g, '');
  const local = phone.startsWith('+84') ? '0' + phone.slice(3) : phone;
  const international = local.startsWith('0') ? '+84' + local.slice(1) : local;
  const [accounts] = await pool.query(
    `SELECT id,name,email,password_hash,role,role_revision,two_factor_enabled,is_active FROM users
     WHERE role='seller' AND REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '.', '') IN (?, ?) LIMIT 2`,
    [local, international],
  );
  return finishLogin(res, accounts.length === 1 ? accounts[0] : undefined, req.body.password);
}));
app.get('/api/auth/me',auth(),run(async(q,s)=>{const [r]=await pool.query('SELECT id,public_id,name,email,phone,address,ward,district,province,role,avatar_url,created_at,is_active FROM users WHERE id=?',[q.user.id]);s.json(r[0]||{})}));
app.patch('/api/auth/avatar',auth(),run(async(q,s)=>{const avatar=q.body.avatar_url;if(avatar!==null&&(typeof avatar!=='string'||avatar.length>60000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(avatar)))return s.status(400).json({message:'Ảnh đại diện không hợp lệ hoặc quá lớn.'});await pool.query('UPDATE users SET avatar_url=? WHERE id=?',[avatar,q.user.id]);s.json({avatar_url:avatar})}));
app.patch('/api/auth/me',[
  auth(), body('name').trim().isLength({ min: 2, max: 120 }),
  body('phone').optional({ nullable: true }).isLength({ max: 30 }),
  body('address').optional({ nullable: true }).isLength({ max: 5000 }),
  body('ward').optional({ nullable: true }).isLength({ max: 120 }),
  body('district').optional({ nullable: true }).isLength({ max: 120 }),
  body('province').optional({ nullable: true }).isLength({ max: 120 }),
], check, run(async (q, s) => {
  const name = String(q.body.name).trim();
  let phone = q.body.phone ? String(q.body.phone).trim() : null;
  const address = q.body.address ? String(q.body.address).trim() : null;
  const ward = q.body.ward ? String(q.body.ward).trim() : null;
  const district = q.body.district ? String(q.body.district).trim() : null;
  const province = q.body.province ? String(q.body.province).trim() : null;
  if (phone && !/^[+\d][\d\s.-]{7,14}$/.test(phone)) return s.status(400).json({ message: 'Số điện thoại không hợp lệ' });

  const conn = await pool.getConnection();
  let releasePhoneLock;
  try {
    await conn.beginTransaction();
    if (q.user.role === 'seller' && phone) {
      const phoneLock = await lockUniqueSellerPhone(conn, phone, q.user.id);
      releasePhoneLock = phoneLock.release;
      phone = phoneLock.phone;
    } else {
      phone = normalizeMobile(phone) || phone;
    }
    await conn.query(
      'UPDATE users SET name=?,phone=?,address=?,ward=?,district=?,province=?,phone_verified_at=IF(verified_phone=?,phone_verified_at,NULL),verified_phone=IF(verified_phone=?,verified_phone,NULL) WHERE id=?',
      [name, phone, address, ward, district, province, normalizeMobile(phone), normalizeMobile(phone), q.user.id],
    );
    const [rows] = await conn.query('SELECT id,public_id,name,email,phone,address,ward,district,province,role,avatar_url,created_at FROM users WHERE id=?', [q.user.id]);
    await conn.commit();
    s.json(rows[0]);
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    if (releasePhoneLock) await releasePhoneLock();
    conn.release();
  }
}));
app.use('/api/products',require('./routes/products'));
app.use('/api/seller/onboard',require('./routes/sellerOnboard'));
app.use('/api/seller',require('./routes/seller'));
// --- Khải Hoàn: cart, checkout/orders, inventory, stats, QR, notifications (xem src/routes) ---
app.use('/api/cart',require('./routes/cart'));
app.use('/api/orders',require('./routes/orders'));
app.use('/api/payments',require('./routes/payments'));
app.use('/api/promotions',require('./routes/promotions'));
app.use('/api/complaints',require('./routes/complaints'));
app.use('/api/inventory',require('./routes/inventory'));
app.use('/api/stats',require('./routes/stats'));
app.use('/api/qr',require('./routes/qr'));
app.use('/api/notifications',require('./routes/notifications'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/auth/phone-verification', require('./routes/phoneVerification'));
app.use('/api/auth/recovery', require('./routes/passwordRecovery'));
app.use('/api/buyer/points', require('./routes/buyerPoints'));
app.use('/api/buyer/traffic', require('./routes/buyerTraffic'));
app.use('/api/buyer/saved', require('./routes/buyerSaved'));
app.use('/api/addresses', require('./routes/addresses'));
app.use('/api/security',require('./routes/security'));
app.get('/api/products/:id/reviews', run(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT r.id, r.user_id, r.product_id, r.rating, r.comment, r.created_at, u.name AS customer_name,
       (r.review_image IS NOT NULL OR r.review_image_storage_key IS NOT NULL) AS has_image,
       EXISTS (SELECT 1 FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE o.user_id = r.user_id AND oi.product_id = r.product_id
           AND o.status = 'completed' AND COALESCE(o.order_source, 'buyer') <> 'seller_manual') AS verified_purchase
     FROM reviews r JOIN users u ON u.id = r.user_id JOIN products p ON p.id = r.product_id
     WHERE (r.product_id = ? OR p.variant_parent_id = ?) AND p.is_active = 1 AND ${publicFoodSafetyEligibility('p')}
       AND (COALESCE((SELECT owner.seller_id FROM products owner WHERE owner.id = p.variant_parent_id), p.seller_id) IS NULL OR EXISTS (
         SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller'
         WHERE sp.user_id = COALESCE((SELECT owner.seller_id FROM products owner WHERE owner.id = p.variant_parent_id), p.seller_id) AND sp.status = 'approved'
       )) ORDER BY r.created_at DESC`, [req.params.id, req.params.id],
  );
  res.json(rows);
}));
app.get('/api/products/:id/reviews/:reviewId/image', run(async (req, res) => {
  const [[review]] = await pool.query(
    `SELECT r.review_image, r.review_image_storage_key FROM reviews r JOIN products p ON p.id = r.product_id
     WHERE r.id = ? AND (r.product_id = ? OR p.variant_parent_id = ?) AND p.is_active = 1 AND ${publicFoodSafetyEligibility('p')}
       AND (COALESCE((SELECT owner.seller_id FROM products owner WHERE owner.id = p.variant_parent_id), p.seller_id) IS NULL OR EXISTS (
         SELECT 1 FROM seller_profiles sp JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller'
         WHERE sp.user_id = COALESCE((SELECT owner.seller_id FROM products owner WHERE owner.id = p.variant_parent_id), p.seller_id) AND sp.status = 'approved'
       ))`, [req.params.reviewId, req.params.id, req.params.id],
  );
  if (!review || (!review.review_image && !review.review_image_storage_key)) return res.status(404).json({ message: 'Không tìm thấy ảnh đánh giá.' });
  let image = review.review_image;
  if (review.review_image_storage_key) {
    try { image = await readPrivateFile(review.review_image_storage_key); }
    catch (error) {
      if (error.code === 'ENOENT') return res.status(404).json({ message: 'Không tìm thấy tệp ảnh đánh giá.' });
      throw error;
    }
  }
  res.type('image/jpeg').set('Cache-Control', 'private, no-cache').set('X-Content-Type-Options', 'nosniff').send(image);
}));
app.get('/api/reviews/mine',auth(),run(async(q,s)=>{const [[r]]=await pool.query('SELECT COUNT(*) AS total FROM reviews WHERE user_id=?',[q.user.id]);s.json({total:Number(r.total)})}));
app.get('/api/reviews/mine/:productId',auth(),run(async(q,s)=>{const [rows]=await pool.query('SELECT id,product_id,rating,comment,created_at,(review_image IS NOT NULL OR review_image_storage_key IS NOT NULL) AS has_image FROM reviews WHERE user_id=? AND product_id=?',[q.user.id,q.params.productId]);s.json(rows[0]||null)}));
app.delete('/api/reviews/:id',auth(),run(async(q,s)=>{const [[review]]=await pool.query('SELECT review_image_storage_key FROM reviews WHERE id=? AND user_id=?',[q.params.id,q.user.id]);if(!review)return s.status(404).json({message:'Không tìm thấy đánh giá của bạn'});await pool.query('DELETE FROM reviews WHERE id=? AND user_id=?',[q.params.id,q.user.id]);if(review.review_image_storage_key)await deletePrivateFile(review.review_image_storage_key).catch(()=>{});s.json({message:'Đã xóa đánh giá'})}));
app.post('/api/products/:id/reviews', auth(), allowRoles(...BUYER_ROLES), run(async (req, res) => {
  const rating = Number(req.body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ message: 'Điểm đánh giá phải từ 1 đến 5.' });
  const hasImageUpdate = Object.hasOwn(req.body, 'image');
  const image = req.body.image === null ? null : parseOptionalJpeg(req.body.image);
  const [purchases] = await pool.query(
    `SELECT oi.id FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.user_id = ? AND oi.product_id = ? AND o.status = 'completed' AND o.order_source <> 'seller_manual' LIMIT 1`, [req.user.id, req.params.id],
  );
  if (!purchases.length) return res.status(403).json({ message: 'Chỉ tài khoản đã mua và nhận hàng mới có thể đánh giá.' });
  let imageStorageKey = null;
  const conn = await pool.getConnection();
  let oldImageStorageKey = null;
  try {
    imageStorageKey = hasImageUpdate && image ? await writePrivateFile(Buffer.from(image.data, 'base64')) : null;
    await conn.beginTransaction();
    const [[oldReview]] = await conn.query('SELECT review_image_storage_key FROM reviews WHERE user_id = ? AND product_id = ? FOR UPDATE', [req.user.id, req.params.id]);
    oldImageStorageKey = oldReview?.review_image_storage_key || null;
    await conn.query(
      `INSERT INTO reviews(user_id, product_id, rating, comment, review_image, review_image_storage_key) VALUES(?, ?, ?, ?, NULL, ?)
       ON DUPLICATE KEY UPDATE rating = VALUES(rating), comment = VALUES(comment),
         review_image = IF(?, NULL, review_image),
         review_image_storage_key = IF(?, VALUES(review_image_storage_key), review_image_storage_key)`,
      [req.user.id, req.params.id, rating, String(req.body.comment || '').slice(0, 2000), imageStorageKey, hasImageUpdate, hasImageUpdate],
    );
    await conn.commit();
    if (hasImageUpdate && oldImageStorageKey) await deletePrivateFile(oldImageStorageKey).catch(() => {});
  } catch (error) {
    await conn.rollback();
    if (imageStorageKey) await deletePrivateFile(imageStorageKey).catch(() => {});
    throw error;
  } finally { conn.release(); }
  res.status(201).json({ message: 'Đã lưu đánh giá.' });
}));
app.get('/api/recommendations', auth(false), run(async (q, s) => {
  const [p] = await pool.query(
    `SELECT id, name, price, unit, stock, origin, image_url, category_id
     FROM products p
     WHERE p.is_active = 1 AND p.stock > 0 AND ${publicFoodSafetyEligibility('p')}`,
  );
  const interactions = [];
  if (q.user?.id) {
    const [views] = await pool.query(
      `SELECT p.category_id, b.event_type, COUNT(*) weight FROM browsing_events b
       JOIN products p ON p.id = b.product_id
       WHERE b.user_id = ? AND b.created_at >= DATE_SUB(NOW(), INTERVAL 90 DAY)
       GROUP BY p.category_id, b.event_type`, [q.user.id],
    );
    interactions.push(...views);
    const [purchases] = await pool.query(
      `SELECT p.category_id, 'purchase' event_type, SUM(oi.quantity) weight FROM orders o
       JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
       WHERE o.user_id = ? AND o.status <> 'cancelled' GROUP BY p.category_id`, [q.user.id],
    );
    interactions.push(...purchases);
  }
  const preferredCategoryId = Number(q.query.categoryId) || null;
  s.json(recommendProducts({
    userId: q.user?.id || null,
    products: p,
    interactions,
    preferredCategoryId,
  }));
}));
app.use('/api/ai',require('./routes/ai'));
app.get('/api/internal/jobs/maintenance',run(async(q,s)=>{
  if (!isCronAuthorized(q.get('authorization'))) return s.status(process.env.CRON_SECRET ? 401 : 503).json({ message: 'Scheduled jobs are not authorized.' });
  const result = await runMaintenanceJobs();
  s.status(result.status === 'partial_failure' ? 503 : 200).json(result);
}));
app.use('/api', (req, res) => res.status(404).json({ message: 'Không tìm thấy API được yêu cầu.', request_id: req.requestId }));
app.use(require('./lib/errorHandler'));
const backgroundJobsMode = process.env.BACKGROUND_JOBS_MODE;
if (backgroundJobsMode === 'inline' || (!backgroundJobsMode && process.env.NODE_ENV !== 'production')) startBackgroundJobs();
app.listen(Number(process.env.PORT||4000),()=>console.log('AgriSmart API on port '+(process.env.PORT||4000)));
