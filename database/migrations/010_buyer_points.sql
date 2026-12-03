CREATE TABLE IF NOT EXISTS buyer_points_ledger (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  buyer_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  entry_type ENUM('earned','redeemed','restored') NOT NULL,
  points INT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (order_id, entry_type),
  KEY (buyer_id, id),
  FOREIGN KEY (buyer_id) REFERENCES users(id),
  FOREIGN KEY (order_id) REFERENCES orders(id)
);
