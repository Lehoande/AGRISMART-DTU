CREATE TABLE IF NOT EXISTS order_item_refunds (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  complaint_id BIGINT UNSIGNED NOT NULL UNIQUE,
  order_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  buyer_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  points_restored INT NOT NULL DEFAULT 0,
  points_reversed INT NOT NULL DEFAULT 0,
  transfer_reference VARCHAR(100) NULL UNIQUE,
  recorded_by BIGINT UNSIGNED NOT NULL,
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (order_id, product_id),
  KEY (buyer_id, id),
  FOREIGN KEY (complaint_id) REFERENCES complaints(id),
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (buyer_id) REFERENCES users(id),
  FOREIGN KEY (recorded_by) REFERENCES users(id)
);
