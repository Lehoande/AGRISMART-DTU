-- Extra tables for buyer/seller chat safety and reporting.
-- The chat and notification columns are added idempotently by backend/src/migrate.js.
CREATE TABLE IF NOT EXISTS buyer_seller_blocks (
  blocker_id BIGINT UNSIGNED NOT NULL,
  blocked_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (blocker_id, blocked_id),
  KEY idx_chat_blocks_target (blocked_id),
  CONSTRAINT fk_chat_blocker FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_blocked FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_chat_block_not_self CHECK (blocker_id <> blocked_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS buyer_seller_chat_reports (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  conversation_id BIGINT UNSIGNED NOT NULL,
  reporter_id BIGINT UNSIGNED NOT NULL,
  reported_user_id BIGINT UNSIGNED NOT NULL,
  message_id BIGINT UNSIGNED NULL,
  reason ENUM('spam','harassment','fraud','unsafe','other') NOT NULL,
  details VARCHAR(1000) NULL,
  status ENUM('submitted','reviewing','resolved','dismissed') NOT NULL DEFAULT 'submitted',
  staff_note VARCHAR(1000) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  KEY idx_chat_report_status (status, created_at),
  KEY idx_chat_report_user (reported_user_id, created_at),
  CONSTRAINT fk_chat_report_conversation FOREIGN KEY (conversation_id) REFERENCES buyer_seller_conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_report_reporter FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_report_subject FOREIGN KEY (reported_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_report_message FOREIGN KEY (message_id) REFERENCES buyer_seller_messages(id) ON DELETE SET NULL,
  CONSTRAINT fk_chat_report_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
