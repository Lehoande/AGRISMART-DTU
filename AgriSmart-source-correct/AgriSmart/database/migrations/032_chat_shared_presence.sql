-- Keep presence and typing state shared across serverless/API instances.
CREATE TABLE IF NOT EXISTS buyer_seller_chat_presence (
  user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_chat_presence_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS buyer_seller_chat_typing_presence (
  conversation_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  PRIMARY KEY (conversation_id, user_id),
  KEY ix_chat_typing_expiry (expires_at),
  CONSTRAINT fk_chat_typing_conversation FOREIGN KEY (conversation_id) REFERENCES buyer_seller_conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_typing_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
