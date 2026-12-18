CREATE TABLE IF NOT EXISTS order_item_batches (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_item_id BIGINT UNSIGNED NOT NULL,
  batch_id BIGINT UNSIGNED NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_order_item_batches_item FOREIGN KEY (order_item_id) REFERENCES order_items(id) ON DELETE CASCADE,
  CONSTRAINT fk_order_item_batches_batch FOREIGN KEY (batch_id) REFERENCES product_batches(id) ON DELETE RESTRICT,
  UNIQUE KEY uq_order_item_batch (order_item_id, batch_id),
  INDEX ix_order_item_batches_batch (batch_id)
);
