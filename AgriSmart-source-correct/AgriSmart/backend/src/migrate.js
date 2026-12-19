/* npm run migrate - nâng cấp schema của Huy (idempotent, chạy lại nhiều lần được). */
require('dotenv').config({ path: ['.env.local', '.env'] });
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { getMysqlConnectionOptions } = require('./dbConfig');
const { encryptSensitive, isEncryptedSensitive, encryptBuffer } = require('./lib/sensitiveDocuments');

(async () => {
  const db = process.env.DB_NAME || 'agrismart';
  const connectDb = () => mysql.createConnection({
    ...getMysqlConnectionOptions(),
    database: db,
    multipleStatements: true,
  });
  let conn = await connectDb();
  try {
    const [[pkt]] = await conn.query('SELECT @@max_allowed_packet AS max_pkt');
    if (Number(pkt?.max_pkt || 0) < 16777216) {
      await conn.query('SET GLOBAL max_allowed_packet = 16777216');
      await conn.end();
      conn = await connectDb();
    }
  } catch {
    // Cloud MySQL users without SUPER privilege already have larger packet limits.
  }
  const hasColumn = async (t, c) => (await conn.query(
    'SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name=?', [db, t, c]))[0].length > 0;
  const addColumn = async (t, c, ddl) => {
    if (await hasColumn(t, c)) return;
    await conn.query(`ALTER TABLE ${t} ADD COLUMN ${c} ${ddl}`);
    console.log(`+ ${t}.${c}`);
  };
  const ensureIndex = async (table, indexName, columns) => {
    // Only called with static identifiers from this migration; also recognize
    // an equivalent left-prefix index to avoid adding redundant DB indexes.
    const [rows] = await conn.query(`SHOW INDEX FROM ${table}`);
    const byName = new Map();
    for (const row of rows) {
      const values = byName.get(row.Key_name) || [];
      values[Number(row.Seq_in_index) - 1] = row.Column_name;
      byName.set(row.Key_name, values);
    }
    const exists = [...byName.values()].some(existing => columns.every((column, index) => existing[index] === column));
    if (exists) return;
    await conn.query(`CREATE INDEX ${indexName} ON ${table} (${columns.join(', ')})`);
    console.log(`+ INDEX ${table}.${indexName}`);
  };

  try {
    await addColumn('users', 'public_id', 'CHAR(13) NULL');
    await conn.query("UPDATE users SET public_id=CONCAT('AG-', UPPER(SUBSTRING(REPLACE(UUID(), '-', ''), 1, 10))) WHERE public_id IS NULL");
    const [publicIdIndex] = await conn.query("SHOW INDEX FROM users WHERE Key_name = 'uq_users_public_id'");
    if (!publicIdIndex.length) await conn.query('ALTER TABLE users ADD UNIQUE KEY uq_users_public_id (public_id)');
    await conn.query("ALTER TABLE users MODIFY COLUMN public_id CHAR(13) NOT NULL DEFAULT (CONCAT('AG-', UPPER(SUBSTRING(REPLACE(UUID(), '-', ''), 1, 10))))");
    await addColumn('users', 'role_revision', 'INT UNSIGNED NOT NULL DEFAULT 0');
    await addColumn('users', 'is_active', 'BOOLEAN NOT NULL DEFAULT TRUE');
    await addColumn('users', 'deactivated_at', 'DATETIME NULL');
    await addColumn('users', 'deactivation_reason', 'VARCHAR(160) NULL');
    await addColumn('users', 'ward', 'VARCHAR(120) NULL');
    await addColumn('reviews', 'review_image', 'MEDIUMBLOB NULL');
    await addColumn('reviews', 'review_image_storage_key', 'CHAR(36) NULL');
    await conn.query('ALTER TABLE reviews MODIFY review_image MEDIUMBLOB NULL');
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
    await addColumn('seller_profiles', 'description', 'VARCHAR(1000) NULL');
    await addColumn('seller_profiles', 'logo_url', 'VARCHAR(1000) NULL');
    await addColumn('seller_profiles', 'cover_image_url', 'VARCHAR(1000) NULL');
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
    await addColumn('product_photos', 'storage_key', 'CHAR(36) NULL');
    await conn.query('ALTER TABLE product_photos MODIFY jpeg MEDIUMBLOB NULL');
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
    await conn.query("ALTER TABLE seller_profiles MODIFY COLUMN status ENUM('pending','approved','rejected','needs_update','suspended') NOT NULL DEFAULT 'pending'");
    await addColumn('seller_food_safety_certificates', 'document_kind', "ENUM('certificate','exemption') NOT NULL DEFAULT 'certificate'");
    await addColumn('seller_food_safety_certificates', 'certificate_number', 'VARCHAR(120) NULL');
    await addColumn('seller_food_safety_certificates', 'issued_by', 'VARCHAR(180) NULL');
    await addColumn('seller_food_safety_certificates', 'issued_at', 'DATE NULL');
    await addColumn('seller_food_safety_certificates', 'expires_at', 'DATE NULL');
    await addColumn('seller_food_safety_certificates', 'exemption_basis', 'VARCHAR(1000) NULL');
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/019_store_visits.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/020_cancelled_order_refunds.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/021_refund_reconciliation.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/022_bank_receipt_reconciliation.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/023_product_code_sequence.sql'), 'utf8'));
    await conn.query(fs.readFileSync(path.join(__dirname, '../../database/migrations/024_product_content_reports.sql'), 'utf8'));
    await addColumn('buyer_seller_conversations', 'context_product_id', 'BIGINT UNSIGNED NULL');
    await addColumn('buyer_seller_conversations', 'context_order_id', 'BIGINT UNSIGNED NULL');
    await addColumn('buyer_seller_conversations', 'buyer_pinned_at', 'DATETIME NULL');
    await addColumn('buyer_seller_conversations', 'seller_pinned_at', 'DATETIME NULL');
    await addColumn('buyer_seller_messages', 'client_message_id', 'VARCHAR(64) NULL');
    await addColumn('buyer_seller_messages', 'attachment_data', 'MEDIUMBLOB NULL');
    await addColumn('buyer_seller_messages', 'attachment_name', 'VARCHAR(255) NULL');
    await addColumn('buyer_seller_messages', 'attachment_mime', 'VARCHAR(120) NULL');
    await addColumn('buyer_seller_messages', 'attachment_size', 'INT UNSIGNED NULL');
    await addColumn('buyer_seller_messages', 'attachment_storage_key', 'CHAR(36) NULL');
    await addColumn('notifications', 'conversation_id', 'BIGINT UNSIGNED NULL');
    await addColumn('notifications', 'message_id', 'BIGINT UNSIGNED NULL');
    await addColumn('buyer_seller_conversations', 'buyer_chat_muted_until', 'DATETIME NULL');
    await addColumn('buyer_seller_conversations', 'seller_chat_muted_until', 'DATETIME NULL');
    const [chatMessageKey] = await conn.query("SHOW INDEX FROM buyer_seller_messages WHERE Key_name = 'uq_chat_sender_client_message'");
    if (!chatMessageKey.length) await conn.query('ALTER TABLE buyer_seller_messages ADD UNIQUE KEY uq_chat_sender_client_message (sender_id, client_message_id)');
    const [chatContextProductFk] = await conn.query("SELECT 1 FROM information_schema.key_column_usage WHERE table_schema=? AND table_name='buyer_seller_conversations' AND constraint_name='fk_chat_context_product'", [db]);
    if (!chatContextProductFk.length) await conn.query('ALTER TABLE buyer_seller_conversations ADD CONSTRAINT fk_chat_context_product FOREIGN KEY (context_product_id) REFERENCES products(id) ON DELETE SET NULL');
    const [chatContextOrderFk] = await conn.query("SELECT 1 FROM information_schema.key_column_usage WHERE table_schema=? AND table_name='buyer_seller_conversations' AND constraint_name='fk_chat_context_order'", [db]);
    if (!chatContextOrderFk.length) await conn.query('ALTER TABLE buyer_seller_conversations ADD CONSTRAINT fk_chat_context_order FOREIGN KEY (context_order_id) REFERENCES orders(id) ON DELETE SET NULL');
    const [chatNotificationFk] = await conn.query("SELECT 1 FROM information_schema.key_column_usage WHERE table_schema=? AND table_name='notifications' AND constraint_name='fk_notification_conversation'", [db]);
    if (!chatNotificationFk.length) await conn.query('ALTER TABLE notifications ADD CONSTRAINT fk_notification_conversation FOREIGN KEY (conversation_id) REFERENCES buyer_seller_conversations(id) ON DELETE SET NULL');
    const [chatNotificationMessageFk] = await conn.query("SELECT 1 FROM information_schema.key_column_usage WHERE table_schema=? AND table_name='notifications' AND constraint_name='fk_notification_message'", [db]);
    if (!chatNotificationMessageFk.length) await conn.query('ALTER TABLE notifications ADD CONSTRAINT fk_notification_message FOREIGN KEY (message_id) REFERENCES buyer_seller_messages(id) ON DELETE SET NULL');
    const runMigrationFile = async (file) => {
      const sql = fs.readFileSync(path.join(__dirname, '../../database/migrations', file), 'utf8');
      for (const statement of sql.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean)) await conn.query(statement);
    };
    await runMigrationFile('025_chat_enhancements.sql');
    await addColumn('buyer_seller_chat_reports', 'priority', "ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal'");
    await addColumn('buyer_seller_chat_reports', 'assigned_to', 'BIGINT UNSIGNED NULL');
    await addColumn('complaints', 'priority', "ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal'");
    await addColumn('complaints', 'assigned_to', 'BIGINT UNSIGNED NULL');
    await addColumn('complaints', 'due_at', 'DATETIME NULL');
    await addColumn('complaints', 'needs_info_message', 'VARCHAR(1000) NULL');
    await addColumn('complaints', 'conversation_id', 'BIGINT UNSIGNED NULL');
    const [[complaintStatus]] = await conn.query("SELECT column_type AS column_type FROM information_schema.columns WHERE table_schema=? AND table_name='complaints' AND column_name='status'", [db]);
    if (complaintStatus && !complaintStatus.column_type.includes('needs_info')) {
      await conn.query("ALTER TABLE complaints MODIFY status ENUM('submitted','investigating','needs_info','resolved','rejected','undetermined') NOT NULL DEFAULT 'submitted'");
    }
    const [chatReportAssigneeFk] = await conn.query("SELECT 1 FROM information_schema.key_column_usage WHERE table_schema=? AND table_name='buyer_seller_chat_reports' AND constraint_name='fk_chat_report_assignee'", [db]);
    if (!chatReportAssigneeFk.length) await conn.query('ALTER TABLE buyer_seller_chat_reports ADD CONSTRAINT fk_chat_report_assignee FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL');
    const [complaintAssigneeFk] = await conn.query("SELECT 1 FROM information_schema.key_column_usage WHERE table_schema=? AND table_name='complaints' AND constraint_name='fk_complaint_assignee'", [db]);
    if (!complaintAssigneeFk.length) await conn.query('ALTER TABLE complaints ADD CONSTRAINT fk_complaint_assignee FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL');
    const [complaintConversationFk] = await conn.query("SELECT 1 FROM information_schema.key_column_usage WHERE table_schema=? AND table_name='complaints' AND constraint_name='fk_complaint_conversation'", [db]);
    if (!complaintConversationFk.length) await conn.query('ALTER TABLE complaints ADD CONSTRAINT fk_complaint_conversation FOREIGN KEY (conversation_id) REFERENCES buyer_seller_conversations(id) ON DELETE SET NULL');
    await runMigrationFile('026_chat_complaint_workflow.sql');
    await runMigrationFile('028_admin_audit_log.sql');
    await runMigrationFile('029_product_food_safety_certificates.sql');
    await runMigrationFile('031_seller_document_encryption.sql');
    await runMigrationFile('032_chat_shared_presence.sql');
    const [sellerDocuments] = await conn.query('SELECT user_id, citizen_id, id_card_front_url, id_card_back_url, bank_account_name, bank_name, bank_account_no, tax_id FROM seller_profiles');
    for (const seller of sellerDocuments) {
      const citizenId = isEncryptedSensitive(seller.citizen_id) ? seller.citizen_id : encryptSensitive(seller.citizen_id);
      const front = isEncryptedSensitive(seller.id_card_front_url) ? seller.id_card_front_url : encryptSensitive(seller.id_card_front_url);
      const back = isEncryptedSensitive(seller.id_card_back_url) ? seller.id_card_back_url : encryptSensitive(seller.id_card_back_url);
      const bankAccountName = isEncryptedSensitive(seller.bank_account_name) ? seller.bank_account_name : encryptSensitive(seller.bank_account_name);
      const bankName = isEncryptedSensitive(seller.bank_name) ? seller.bank_name : encryptSensitive(seller.bank_name);
      const bankAccountNo = isEncryptedSensitive(seller.bank_account_no) ? seller.bank_account_no : encryptSensitive(seller.bank_account_no);
      const taxId = isEncryptedSensitive(seller.tax_id) ? seller.tax_id : encryptSensitive(seller.tax_id);
      if (citizenId !== seller.citizen_id || front !== seller.id_card_front_url || back !== seller.id_card_back_url
        || bankAccountName !== seller.bank_account_name || bankName !== seller.bank_name
        || bankAccountNo !== seller.bank_account_no || taxId !== seller.tax_id) {
        await conn.query(`UPDATE seller_profiles SET citizen_id=?, id_card_front_url=?, id_card_back_url=?,
          bank_account_name=?, bank_name=?, bank_account_no=?, tax_id=? WHERE user_id=?`,
          [citizenId, front, back, bankAccountName, bankName, bankAccountNo, taxId, seller.user_id]);
      }
    }
    const [legacyCertificates] = await conn.query('SELECT seller_id, file_data FROM seller_food_safety_certificates WHERE file_data IS NOT NULL');
    for (const cert of legacyCertificates) {
      const protectedFile = encryptBuffer(cert.file_data);
      if (!Buffer.from(cert.file_data).equals(protectedFile)) {
        await conn.query('UPDATE seller_food_safety_certificates SET file_data=? WHERE seller_id=?', [protectedFile, cert.seller_id]);
      }
    }
    await addColumn('product_batches', 'quantity', 'INT UNSIGNED NOT NULL DEFAULT 0');
    await addColumn('product_batches', 'remaining_quantity', 'INT UNSIGNED NOT NULL DEFAULT 0');
    await addColumn('product_batches', 'expiry_date', 'DATE NULL');
    await addColumn('product_batches', 'region', 'VARCHAR(160) NULL');
    await addColumn('product_batches', 'storage_condition', 'VARCHAR(255) NULL');
    await addColumn('product_batches', 'status', "ENUM('pending','approved','rejected','recalled','expired') NOT NULL DEFAULT 'approved'");
    await addColumn('product_batches', 'review_note', 'VARCHAR(1000) NULL');
    await addColumn('product_batches', 'reviewed_by', 'BIGINT UNSIGNED NULL');
    await addColumn('product_batches', 'reviewed_at', 'DATETIME NULL');
    await addColumn('product_batches', 'is_legacy', 'BOOLEAN NOT NULL DEFAULT FALSE');
    const [batchStatusIndex] = await conn.query("SHOW INDEX FROM product_batches WHERE Key_name = 'ix_product_batches_status_expiry'");
    if (!batchStatusIndex.length) await conn.query('CREATE INDEX ix_product_batches_status_expiry ON product_batches (status, expiry_date, product_id)');
    const [batchReviewerFk] = await conn.query("SELECT 1 FROM information_schema.key_column_usage WHERE table_schema=? AND table_name='product_batches' AND constraint_name='fk_product_batches_reviewer'", [db]);
    if (!batchReviewerFk.length) await conn.query('ALTER TABLE product_batches ADD CONSTRAINT fk_product_batches_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL');
    await runMigrationFile('030_product_batch_inventory.sql');
    await conn.query(`INSERT INTO product_batches
      (batch_code, product_id, harvest_date, quality_standard, notes, created_by, quantity, remaining_quantity, status, is_legacy)
      SELECT CONCAT('OPEN-', p.id), p.id, COALESCE(p.harvest_date, CURRENT_DATE), 'Tồn kho ban đầu',
        'Tồn kho chuyển đổi trước khi quản lý theo lô; người bán có thể tạo lô chi tiết mới.', p.seller_id,
        p.stock, p.stock, 'approved', TRUE
      FROM products p
      WHERE p.stock > 0 AND NOT EXISTS (
        SELECT 1 FROM product_batches b WHERE b.product_id = p.id AND b.is_legacy = TRUE
      )`);
    await addColumn('complaints', 'due_reminder_sent_at', 'DATETIME NULL');
    await addColumn('complaints', 'overdue_reminder_sent_at', 'DATETIME NULL');
    const [complaintDeadlineIndex] = await conn.query("SELECT 1 FROM information_schema.statistics WHERE table_schema=? AND table_name='complaints' AND index_name='ix_complaints_deadline_reminders'", [db]);
    if (!complaintDeadlineIndex.length) await conn.query('CREATE INDEX ix_complaints_deadline_reminders ON complaints (status, due_at, due_reminder_sent_at, overdue_reminder_sent_at)');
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
    await ensureIndex('products', 'ix_products_active_created_id', ['is_active', 'created_at', 'id']);
    await ensureIndex('products', 'ix_products_seller_active_created_id', ['seller_id', 'is_active', 'created_at', 'id']);
    await ensureIndex('orders', 'ix_orders_user_created_id', ['user_id', 'created_at', 'id']);
    await ensureIndex('orders', 'ix_orders_status_created_id', ['status', 'created_at', 'id']);
    await ensureIndex('order_items', 'ix_order_items_order_product', ['order_id', 'product_id']);
    await ensureIndex('complaints', 'ix_complaints_user_created_id', ['user_id', 'created_at', 'id']);
    await ensureIndex('complaints', 'ix_complaints_assignee_status_created', ['assigned_to', 'status', 'created_at', 'id']);
    await ensureIndex('buyer_seller_conversations', 'ix_chat_buyer_updated_id', ['buyer_id', 'updated_at', 'id']);
    console.log('Migrate xong.');
  } finally {
    await conn.end();
  }
})().catch((e) => { console.error(e); process.exit(1); });
