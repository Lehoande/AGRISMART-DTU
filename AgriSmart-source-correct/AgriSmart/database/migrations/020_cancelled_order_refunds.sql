CREATE TABLE IF NOT EXISTS cancelled_order_refunds (
  order_id BIGINT UNSIGNED PRIMARY KEY,
  amount DECIMAL(12,2) NOT NULL,
  transfer_reference VARCHAR(120) NOT NULL UNIQUE,
  recorded_by BIGINT UNSIGNED NOT NULL,
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (recorded_by) REFERENCES users(id)
);
