CREATE TABLE IF NOT EXISTS bank_receipt_references (
  provider VARCHAR(24) NOT NULL,
  transaction_reference VARCHAR(120) NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (provider, transaction_reference),
  FOREIGN KEY (order_id) REFERENCES orders(id)
);

INSERT IGNORE INTO bank_receipt_references(provider, transaction_reference, order_id)
SELECT provider, transaction_reference, order_id
FROM payment_webhook_events
WHERE status='paid' AND transaction_reference IS NOT NULL AND order_id IS NOT NULL
ORDER BY id;

UPDATE payment_webhook_events e JOIN orders o ON o.id=e.order_id
LEFT JOIN late_payment_refunds r ON r.webhook_event_id=e.id
LEFT JOIN bank_receipt_references receipt ON receipt.provider=e.provider AND receipt.transaction_reference=e.transaction_reference
SET e.status='manual_review'
WHERE e.provider='sepay' AND e.status IN ('already_paid','late_payment')
  AND o.payment_ref LIKE 'BANK-MANUAL-%' AND r.webhook_event_id IS NULL AND receipt.order_id IS NULL;
