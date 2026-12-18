CREATE TABLE IF NOT EXISTS product_content_reports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(80) NOT NULL,
  details VARCHAR(1000) NULL,
  status ENUM('pending','reviewed','dismissed') NOT NULL DEFAULT 'pending',
  staff_note VARCHAR(1000) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  INDEX ix_product_content_reports_queue (status, created_at),
  INDEX ix_product_content_reports_product (product_id, status),
  INDEX ix_product_content_reports_user (user_id, product_id, reason, status),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
);
