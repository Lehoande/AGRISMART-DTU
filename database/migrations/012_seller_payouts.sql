CREATE TABLE IF NOT EXISTS seller_payouts (
  order_id BIGINT UNSIGNED NOT NULL,
  seller_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  fee DECIMAL(12,2) NOT NULL DEFAULT 0,
  status ENUM('prepared','paid') NOT NULL DEFAULT 'prepared',
  prepared_by BIGINT UNSIGNED NOT NULL,
  prepared_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  recorded_by BIGINT UNSIGNED NULL,
  paid_at TIMESTAMP NULL,
  transfer_reference VARCHAR(100) NULL UNIQUE,
  PRIMARY KEY (order_id, seller_id),
  KEY (seller_id, order_id),
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (seller_id) REFERENCES users(id),
  FOREIGN KEY (prepared_by) REFERENCES users(id),
  FOREIGN KEY (recorded_by) REFERENCES users(id)
);
