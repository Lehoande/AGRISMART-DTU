/* npm run migrate - nâng cấp schema của Huy (idempotent, chạy lại nhiều lần được). */
require('dotenv').config({ path: ['.env.local', '.env'] });
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

(async () => {
  const db = process.env.DB_NAME || 'agrismart';
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: db,
    multipleStatements: true,
  });
  const hasColumn = async (t, c) => (await conn.query(
    'SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name=?', [db, t, c]))[0].length > 0;
  const addColumn = async (t, c, ddl) => {
    if (await hasColumn(t, c)) return;
    await conn.query(`ALTER TABLE ${t} ADD COLUMN ${c} ${ddl}`);
    console.log(`+ ${t}.${c}`);
  };

  try {
    await addColumn('users', 'public_id', 'CHAR(13) NULL');
    await conn.query("UPDATE users SET public_id=CONCAT('AG-', HEX(RANDOM_BYTES(5))) WHERE public_id IS NULL");
    const [publicIdIndex] = await conn.query("SHOW INDEX FROM users WHERE Key_name = 'uq_users_public_id'");
    if (!publicIdIndex.length) await conn.query('ALTER TABLE users ADD UNIQUE KEY uq_users_public_id (public_id)');
    await conn.query("ALTER TABLE users MODIFY COLUMN public_id CHAR(13) NOT NULL DEFAULT (CONCAT('AG-', HEX(RANDOM_BYTES(5))))");
    await addColumn('users', 'role_revision', 'INT UNSIGNED NOT NULL DEFAULT 0');
    await addColumn('users', 'ward', 'VARCHAR(120) NULL');
    await addColumn('reviews', 'review_image', 'MEDIUMBLOB NULL');
    await addColumn('users', 'district', 'VARCHAR(120) NULL');
    await addColumn('users', 'province', 'VARCHAR(120) NULL');
    await addColumn('users', 'avatar_url', 'TEXT NULL');
    await addColumn('users', 'two_factor_enabled', 'BOOLEAN NOT NULL DEFAULT FALSE');
    await addColumn('users', 'two_factor_secret', 'VARCHAR(64) NULL');
    await addColumn('users', 'two_factor_pending_secret', 'VARCHAR(64) NULL');
    await addColumn('users', 'two_factor_pending_at', 'DATETIME NULL');
    await conn.query('ALTER TABLE users MODIFY COLUMN two_factor_secret TEXT NULL');
    await conn.query('ALTER TABLE users MODIFY COLUMN two_factor_pending_secret TEXT NULL');
    await conn.query("ALTER TABLE users MODIFY COLUMN role ENUM('customer','seller','staff','manager','admin') NOT NULL DEFAULT 'customer'");
    await conn.query(`CREATE TABLE IF NOT EXISTS seller_profiles (
      user_id BIGINT UNSIGNED PRIMARY KEY, farm_name VARCHAR(180) NOT NULL, farm_address VARCHAR(500) NOT NULL,
      status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
      reviewed_at DATETIME NULL, reviewed_by BIGINT UNSIGNED NULL, review_note VARCHAR(1000) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)`);
    await conn.query("ALTER TABLE seller_profiles MODIFY COLUMN status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending'");
    await addColumn('seller_profiles', 'reviewed_at', 'DATETIME NULL');
    await addColumn('seller_profiles', 'reviewed_by', 'BIGINT UNSIGNED NULL');
    await addColumn('seller_profiles', 'review_note', 'VARCHAR(1000) NULL');
    await addColumn('seller_profiles', 'citizen_id', 'VARCHAR(20) NULL');
    await addColumn('seller_profiles', 'citizen_card_date', 'DATE NULL');
    await addColumn('seller_profiles', 'id_card_front_url', 'MEDIUMTEXT NULL');
    await addColumn('seller_profiles', 'id_card_back_url', 'MEDIUMTEXT NULL');
    await addColumn('products', 'low_stock_threshold', 'INT NOT NULL DEFAULT 10');
    await addColumn('products', 'seller_id', 'BIGINT UNSIGNED NULL');
    await addColumn('products', 'certification', 'VARCHAR(80) NULL');
    await addColumn('products', 'region', 'VARCHAR(120) NULL');
    await addColumn('products', 'harvest_date', 'DATE NULL');
    await addColumn('products', 'storage_condition', 'VARCHAR(255) NULL');
    const [sellerFk] = await conn.query("SELECT 1 FROM information_schema.key_column_usage WHERE table_schema=? AND table_name='products' AND column_name='seller_id' AND referenced_table_name='users' AND referenced_column_name='id'", [db]);
    if (!sellerFk.length) await conn.query('ALTER TABLE products ADD CONSTRAINT fk_products_seller FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE SET NULL');
    await addColumn('orders', 'payment_method', "ENUM('cod','card','vnpay','momo','banking') NOT NULL DEFAULT 'cod'");
    await conn.query("ALTER TABLE orders MODIFY COLUMN payment_method ENUM('cod','card','vnpay','momo','banking') NOT NULL DEFAULT 'cod'");
    await addColumn('orders', 'payment_status', "ENUM('unpaid','paid','failed','refunded') NOT NULL DEFAULT 'unpaid'");
    await addColumn('orders', 'payment_ref', 'VARCHAR(60) NULL');
    await addColumn('orders', 'bank_transfer_claimed_at', 'DATETIME NULL');
    await addColumn('orders', 'cancellation_reason', 'VARCHAR(500) NULL');
    await addColumn('orders', 'order_source', "ENUM('marketplace','seller_manual') NOT NULL DEFAULT 'marketplace'");
    await addColumn('orders', 'created_by_seller_id', 'BIGINT UNSIGNED NULL');
    await addColumn('orders', 'shipping_fee', 'DECIMAL(12,2) NOT NULL DEFAULT 0');
    await addColumn('orders', 'updated_at', 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
    await addColumn('orders', 'discount_code', 'VARCHAR(40) NULL');
    await addColumn('orders', 'discount_amount', 'DECIMAL(12,2) NOT NULL DEFAULT 0');

    const [chk] = await conn.query(
      "SELECT 1 FROM information_schema.table_constraints WHERE table_schema=? AND table_name='products' AND constraint_name='chk_products_stock_non_negative'", [db]);
    if (!chk.length) {
      try {
        await conn.query('ALTER TABLE products ADD CONSTRAINT chk_products_stock_non_negative CHECK (stock >= 0)');
        console.log('+ CHECK products.stock >= 0');
      } catch (e) {
        console.warn('! Không thêm được CHECK stock >= 0 (có dòng tồn kho âm?):', e.message);
      }
    }

    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/001_cart_order_inventory_qr.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/002_sepay_webhook.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/003_checkout_idempotency.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/004_buyer_seller_chat.sql'), 'utf8'));
    await addColumn('buyer_seller_messages', 'image', 'MEDIUMBLOB NULL');
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/005_customer_addresses.sql'), 'utf8'));
    await conn.query(`CREATE TABLE IF NOT EXISTS promotions (
      code VARCHAR(40) PRIMARY KEY, discount_percent DECIMAL(5,2) NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE, starts_at DATETIME NULL, ends_at DATETIME NULL,
      max_uses INT NULL, use_count INT NOT NULL DEFAULT 0,
      CHECK(discount_percent > 0 AND discount_percent <= 100))`);
    await conn.query(`CREATE TABLE IF NOT EXISTS complaints (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
      order_id BIGINT UNSIGNED NOT NULL, product_id BIGINT UNSIGNED NULL,
      issue_type VARCHAR(80) NOT NULL, description TEXT NOT NULL, evidence_url TEXT NULL,
      status ENUM('submitted','investigating','resolved','rejected','undetermined') NOT NULL DEFAULT 'submitted',
      staff_note TEXT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE SET NULL)`);
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/006_seller_operations.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/007_buyer_saved.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/008_buyer_traffic.sql'), 'utf8'));
    await addColumn('buyer_product_views', 'first_viewed_at', 'DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP');
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/009_password_recovery.sql'), 'utf8'));
    await addColumn('promotions', 'seller_id', 'BIGINT UNSIGNED NULL');
    await addColumn('complaints', 'return_status', "ENUM('approved','declined','sent','received') NULL");
    await addColumn('complaints', 'return_address', 'VARCHAR(500) NULL');
    await addColumn('complaints', 'return_note', 'VARCHAR(500) NULL');
    await addColumn('complaints', 'return_carrier', 'VARCHAR(80) NULL');
    await addColumn('complaints', 'return_tracking', 'VARCHAR(100) NULL');
    await addColumn('complaints', 'return_updated_at', 'DATETIME NULL');
    await addColumn('products', 'variant_parent_id', 'BIGINT UNSIGNED NULL');
    await addColumn('products', 'variant_label', 'VARCHAR(80) NULL');
    const [variantIndex] = await conn.query(
      "SHOW INDEX FROM products WHERE Key_name = 'idx_product_variants'",
    );
    if (!variantIndex.length) {
      await conn.query('ALTER TABLE products ADD INDEX idx_product_variants (variant_parent_id, is_active)');
    }
    await addColumn('promotions', 'discount_target', "ENUM('items','shipping') NOT NULL DEFAULT 'items'");
    await addColumn('orders', 'discount_target', "ENUM('items','shipping') NULL");
    await addColumn('orders', 'points_used', 'INT UNSIGNED NOT NULL DEFAULT 0');
    await addColumn('orders', 'points_discount', 'DECIMAL(12,2) NOT NULL DEFAULT 0');
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/010_buyer_points.sql'), 'utf8'));
    await addColumn('orders', 'discount_seller_id', 'BIGINT UNSIGNED NULL');
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/011_order_refunds.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/012_seller_payouts.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/013_push_notifications.sql'), 'utf8'));
    await addColumn('users', 'verified_phone', 'VARCHAR(16) NULL');
    await addColumn('users', 'phone_verified_at', 'DATETIME NULL');
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/014_phone_verification.sql'), 'utf8'));
    await addColumn('seller_shipments', 'carrier_status', 'VARCHAR(50) NULL');
    await addColumn('seller_shipments', 'estimated_delivery_at', 'DATETIME NULL');
    await addColumn('seller_shipments', 'carrier_status_at', 'DATETIME NULL');
    await addColumn('seller_shipments', 'carrier_synced_at', 'DATETIME NULL');
    await addColumn('seller_shipments', 'carrier_next_sync_at', 'DATETIME NULL');
    await addColumn('seller_shipments', 'carrier_last_attempt_at', 'DATETIME NULL');
    await addColumn('seller_shipments', 'carrier_history', 'JSON NULL');
    for (const field of ['shipping_ward', 'shipping_district', 'shipping_province']) {
      await addColumn('orders', field, 'VARCHAR(120) NULL');
    }
    await addColumn('seller_shipments', 'ghn_client_code', 'VARCHAR(50) NULL');
    await addColumn('seller_shipments', 'ghn_pickup_label', 'VARCHAR(160) NULL');
    await addColumn('seller_shipments', 'ghn_fee', 'INT UNSIGNED NULL');
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/015_sepay_refunds.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/016_product_moderation.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/017_social_login.sql'), 'utf8'));
    await addColumn('products', 'video_url', 'VARCHAR(2000) NULL');
    await addColumn('orders', 'shipping_provider', "VARCHAR(24) NOT NULL DEFAULT 'GHN'");
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/018_product_videos.sql'), 'utf8'));
    await conn.query(`CREATE TABLE IF NOT EXISTS seller_food_safety_certificates (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      seller_id BIGINT UNSIGNED NOT NULL UNIQUE,
      file_name VARCHAR(255) NOT NULL,
      mime_type VARCHAR(60) NOT NULL,
      file_size INT UNSIGNED NOT NULL,
      file_data LONGBLOB NOT NULL,
      status ENUM('pending', 'verified', 'rejected') NOT NULL DEFAULT 'pending',
      review_note VARCHAR(1000) NULL,
      reviewed_by BIGINT UNSIGNED NULL,
      reviewed_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE CASCADE
    )`);
    await addColumn('seller_profiles', 'bank_account_name', 'VARCHAR(160) NULL');
    await addColumn('seller_profiles', 'bank_name', 'VARCHAR(120) NULL');
    await addColumn('seller_profiles', 'bank_account_no', 'VARCHAR(50) NULL');
    await addColumn('seller_profiles', 'tax_id', 'VARCHAR(30) NULL');
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/019_store_visits.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/020_cancelled_order_refunds.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/021_refund_reconciliation.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/022_bank_receipt_reconciliation.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/023_product_code_sequence.sql'), 'utf8'));
    await addColumn('orders', 'cancellation_due_at', 'DATETIME NULL');
    await addColumn('seller_shipments', 'ghn_cod_expected', 'INT UNSIGNED NULL');
    await addColumn('seller_shipments', 'ghn_cod_received', 'INT UNSIGNED NULL');
    await addColumn('seller_shipments', 'ghn_cod_confirmed_at', 'DATETIME NULL');
    await addColumn('seller_shipments', 'ghn_cod_confirmed_by', 'BIGINT UNSIGNED NULL');
    await addColumn('late_payment_refunds', 'verified_transaction_id', 'VARCHAR(120) NULL');
    await addColumn('cancelled_order_refunds', 'verified_transaction_id', 'VARCHAR(120) NULL');
    await addColumn('order_item_refunds', 'verified_transaction_id', 'VARCHAR(120) NULL');
    await conn.query(`UPDATE seller_shipments ss JOIN orders o ON o.id=ss.order_id
      SET ss.ghn_cod_expected=o.total
      WHERE ss.ghn_cod_expected IS NULL AND ss.ghn_client_code IS NOT NULL
        AND o.payment_method='cod' AND o.payment_status='unpaid' AND o.total BETWEEN 0 AND 50000000
        AND o.total=FLOOR(o.total)
        AND NOT EXISTS (SELECT 1 FROM order_items oi JOIN products p ON p.id=oi.product_id
          WHERE oi.order_id=o.id AND NOT (p.seller_id <=> ss.seller_id))`);
    await addColumn('buyer_seller_conversations', 'buyer_read_message_id', 'BIGINT UNSIGNED NOT NULL DEFAULT 0');
    await addColumn('buyer_seller_conversations', 'seller_read_message_id', 'BIGINT UNSIGNED NOT NULL DEFAULT 0');
    console.log('Migrate xong.');
  } finally {
    await conn.end();
  }
})().catch((e) => { console.error(e); process.exit(1); });
