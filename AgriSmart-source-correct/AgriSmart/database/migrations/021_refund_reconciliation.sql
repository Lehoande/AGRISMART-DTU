CREATE TABLE IF NOT EXISTS refund_transfer_references (
  reference VARCHAR(120) NOT NULL PRIMARY KEY
);

INSERT IGNORE INTO refund_transfer_references(reference)
SELECT transfer_reference FROM order_item_refunds WHERE transfer_reference IS NOT NULL AND transfer_reference <> '';

INSERT IGNORE INTO refund_transfer_references(reference)
SELECT transfer_reference FROM cancelled_order_refunds;

CREATE TABLE IF NOT EXISTS late_payment_refunds (
  webhook_event_id BIGINT UNSIGNED PRIMARY KEY,
  incoming_reference VARCHAR(120) NOT NULL UNIQUE,
  transfer_reference VARCHAR(120) NOT NULL,
  recorded_by BIGINT UNSIGNED NOT NULL,
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (webhook_event_id) REFERENCES payment_webhook_events(id),
  FOREIGN KEY (recorded_by) REFERENCES users(id)
);
