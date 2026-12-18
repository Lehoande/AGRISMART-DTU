CREATE DATABASE IF NOT EXISTS agrismart CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE agrismart;
CREATE TABLE IF NOT EXISTS users (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120) NOT NULL,
 email VARCHAR(190) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL,
 public_id CHAR(13) NOT NULL DEFAULT (CONCAT('AG-', HEX(RANDOM_BYTES(5)))),
 UNIQUE KEY uq_users_public_id (public_id),
 avatar_url TEXT NULL,
 two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE, two_factor_secret TEXT NULL,
 two_factor_pending_secret TEXT NULL, two_factor_pending_at DATETIME NULL,
 phone VARCHAR(30), address TEXT, ward VARCHAR(120), district VARCHAR(120), province VARCHAR(120),
 role ENUM('customer','seller','staff','manager','admin') NOT NULL DEFAULT 'customer',
 role_revision INT UNSIGNED NOT NULL DEFAULT 0,
 is_active BOOLEAN NOT NULL DEFAULT TRUE,
 deactivated_at DATETIME NULL,
 deactivation_reason VARCHAR(160) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS seller_profiles (
 user_id BIGINT UNSIGNED PRIMARY KEY, farm_name VARCHAR(180) NOT NULL, farm_address VARCHAR(500) NOT NULL,
 citizen_id MEDIUMTEXT NULL, citizen_card_date DATE NULL, id_card_front_url MEDIUMTEXT NULL, id_card_back_url MEDIUMTEXT NULL,
 description VARCHAR(1000) NULL, logo_url VARCHAR(1000) NULL, cover_image_url VARCHAR(1000) NULL,
 bank_account_name MEDIUMTEXT NULL, bank_name MEDIUMTEXT NULL, bank_account_no MEDIUMTEXT NULL, tax_id MEDIUMTEXT NULL,
 status ENUM('pending','approved','rejected','needs_update','suspended') NOT NULL DEFAULT 'pending',
 reviewed_at DATETIME NULL, reviewed_by BIGINT UNSIGNED NULL, review_note VARCHAR(1000) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS seller_food_safety_certificates (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 seller_id BIGINT UNSIGNED NOT NULL UNIQUE,
 file_name VARCHAR(255) NOT NULL,
 mime_type VARCHAR(60) NOT NULL,
 file_size INT UNSIGNED NOT NULL,
 file_data LONGBLOB NOT NULL,
 document_kind ENUM('certificate','exemption') NOT NULL DEFAULT 'certificate',
 certificate_number VARCHAR(120) NULL,
 issued_by VARCHAR(180) NULL,
 issued_at DATE NULL,
 expires_at DATE NULL,
 exemption_basis VARCHAR(1000) NULL,
 status ENUM('pending','verified','rejected') NOT NULL DEFAULT 'pending',
 review_note VARCHAR(1000) NULL,
 reviewed_by BIGINT UNSIGNED NULL,
 reviewed_at DATETIME NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY(seller_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS categories (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100) NOT NULL UNIQUE,
 slug VARCHAR(120) NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS product_code_seq (
 id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
 next_val BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS products (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, category_id BIGINT UNSIGNED,
 name VARCHAR(180) NOT NULL, slug VARCHAR(200) NOT NULL UNIQUE, description TEXT,
 price DECIMAL(12,2) NOT NULL DEFAULT 0, unit VARCHAR(40) NOT NULL DEFAULT 'kg',
 stock INT NOT NULL DEFAULT 0, origin VARCHAR(160), farmer_name VARCHAR(160),
 image_url TEXT, traceability_code VARCHAR(100) UNIQUE, is_active BOOLEAN NOT NULL DEFAULT TRUE,
 seller_id BIGINT UNSIGNED NULL, certification VARCHAR(80), region VARCHAR(120), harvest_date DATE, storage_condition VARCHAR(255),
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX ix_products_active_created_id (is_active, created_at, id),
 INDEX ix_products_seller_active_created_id (seller_id, is_active, created_at, id),
 FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
 FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS cart_items (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
 product_id BIGINT UNSIGNED NOT NULL, quantity INT NOT NULL DEFAULT 1,
 UNIQUE KEY uq_cart_user_product(user_id,product_id),
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS orders (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
 total DECIMAL(12,2) NOT NULL,
 status ENUM('pending','confirmed','shipping','completed','cancelled') NOT NULL DEFAULT 'pending',
 shipping_name VARCHAR(120) NOT NULL, shipping_phone VARCHAR(30) NOT NULL,
 shipping_address TEXT NOT NULL, shipping_fee DECIMAL(12,2) NOT NULL DEFAULT 0,
 shipping_provider VARCHAR(24) NOT NULL DEFAULT 'GHN',
 payment_method ENUM('cod','card','vnpay','momo','banking') NOT NULL DEFAULT 'cod',
 payment_status ENUM('unpaid','paid','failed','refunded') NOT NULL DEFAULT 'unpaid', payment_ref VARCHAR(60) NULL,
 bank_transfer_claimed_at DATETIME NULL,
 cancellation_reason VARCHAR(500) NULL,
 order_source ENUM('marketplace','seller_manual') NOT NULL DEFAULT 'marketplace',
 created_by_seller_id BIGINT UNSIGNED NULL,
 discount_code VARCHAR(40) NULL, discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX ix_orders_user_created_id (user_id, created_at, id),
 INDEX ix_orders_status_created_id (status, created_at, id),
 FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS order_items (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_id BIGINT UNSIGNED NOT NULL,
 product_id BIGINT UNSIGNED NOT NULL, product_name VARCHAR(180) NOT NULL,
 unit_price DECIMAL(12,2) NOT NULL, quantity INT NOT NULL,
 INDEX ix_order_items_order_product (order_id, product_id),
 FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE,
 FOREIGN KEY(product_id) REFERENCES products(id)
);
CREATE TABLE IF NOT EXISTS product_batches (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, batch_code VARCHAR(40) NOT NULL UNIQUE,
 product_id BIGINT UNSIGNED NOT NULL, harvest_date DATE NOT NULL, expiry_date DATE NULL,
 quality_standard VARCHAR(160) NULL, region VARCHAR(160) NULL, storage_condition VARCHAR(255) NULL,
 notes VARCHAR(255) NULL, quantity INT UNSIGNED NOT NULL DEFAULT 0, remaining_quantity INT UNSIGNED NOT NULL DEFAULT 0,
 status ENUM('pending','approved','rejected','recalled','expired') NOT NULL DEFAULT 'approved',
 review_note VARCHAR(1000) NULL, reviewed_by BIGINT UNSIGNED NULL, reviewed_at DATETIME NULL,
 is_legacy BOOLEAN NOT NULL DEFAULT FALSE, created_by BIGINT UNSIGNED NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX ix_product_batches_status_expiry (status, expiry_date, product_id),
 FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE,
 FOREIGN KEY(reviewed_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS order_item_batches (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, order_item_id BIGINT UNSIGNED NOT NULL,
 batch_id BIGINT UNSIGNED NOT NULL, quantity INT UNSIGNED NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_order_item_batch (order_item_id, batch_id),
 INDEX ix_order_item_batches_batch (batch_id),
 FOREIGN KEY(order_item_id) REFERENCES order_items(id) ON DELETE CASCADE,
 FOREIGN KEY(batch_id) REFERENCES product_batches(id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS reviews (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
 product_id BIGINT UNSIGNED NOT NULL, rating TINYINT UNSIGNED NOT NULL, comment TEXT,
 review_image MEDIUMBLOB NULL, review_image_storage_key CHAR(36) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY uq_review_user_product(user_id,product_id),
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE, CHECK(rating BETWEEN 1 AND 5)
);
CREATE TABLE IF NOT EXISTS promotions (
 code VARCHAR(40) PRIMARY KEY, discount_percent DECIMAL(5,2) NOT NULL,
 seller_id BIGINT UNSIGNED NULL, discount_target ENUM('items','shipping') NOT NULL DEFAULT 'items',
 active BOOLEAN NOT NULL DEFAULT TRUE, starts_at DATETIME NULL, ends_at DATETIME NULL,
 max_uses INT NULL, use_count INT NOT NULL DEFAULT 0,
 CHECK(discount_percent > 0 AND discount_percent <= 100)
);
CREATE TABLE IF NOT EXISTS complaints (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
 order_id BIGINT UNSIGNED NOT NULL, product_id BIGINT UNSIGNED NULL,
 issue_type VARCHAR(80) NOT NULL, description TEXT NOT NULL, evidence_url TEXT NULL,
 status ENUM('submitted','investigating','resolved','rejected','undetermined') NOT NULL DEFAULT 'submitted',
 staff_note TEXT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX ix_complaints_user_created_id (user_id, created_at, id),
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE,
 FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS product_content_reports (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 user_id BIGINT UNSIGNED NOT NULL, product_id BIGINT UNSIGNED NOT NULL,
 reason VARCHAR(80) NOT NULL, details VARCHAR(1000) NULL,
 status ENUM('pending','reviewed','dismissed') NOT NULL DEFAULT 'pending',
 staff_note VARCHAR(1000) NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 reviewed_at DATETIME NULL, reviewed_by BIGINT UNSIGNED NULL,
 INDEX ix_product_content_reports_queue (status, created_at),
 INDEX ix_product_content_reports_product (product_id, status),
 INDEX ix_product_content_reports_user (user_id, product_id, reason, status),
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE,
 FOREIGN KEY(reviewed_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS browsing_events (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, user_id BIGINT UNSIGNED,
 product_id BIGINT UNSIGNED NOT NULL, event_type ENUM('view','favorite','purchase') NOT NULL DEFAULT 'view',
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL,
 FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS seller_profiles (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  farm_name VARCHAR(180) NOT NULL,
  farm_address VARCHAR(500) NOT NULL,
  description VARCHAR(1000) NULL,
  logo_url VARCHAR(1000) NULL,
  cover_image_url VARCHAR(1000) NULL,
  citizen_id MEDIUMTEXT NULL,
  citizen_card_date DATE NULL,
  id_card_front_url MEDIUMTEXT NULL,
  id_card_back_url MEDIUMTEXT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reviewed_at DATETIME NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  review_note VARCHAR(1000) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS store_visits (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  seller_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NULL,
  visitor_user_id BIGINT UNSIGNED NULL,
  session_key VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_store_visits_seller_date (seller_id, created_at),
  INDEX idx_store_visits_dedup (seller_id, session_key, product_id, created_at),
  FOREIGN KEY (seller_id) REFERENCES seller_profiles(user_id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
  FOREIGN KEY (visitor_user_id) REFERENCES users(id) ON DELETE SET NULL
);

INSERT IGNORE INTO categories(name,slug) VALUES ('Rau củ','rau-cu'),('Trái cây','trai-cay'),('Gạo & ngũ cốc','gao-ngu-coc'),('Nông sản khác','nong-san-khac');
