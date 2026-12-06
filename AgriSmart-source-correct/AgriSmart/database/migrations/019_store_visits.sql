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
