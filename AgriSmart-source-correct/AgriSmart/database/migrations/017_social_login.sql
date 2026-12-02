CREATE TABLE IF NOT EXISTS social_identities (
  provider ENUM('google','facebook') NOT NULL,
  subject VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (provider, subject),
  UNIQUE KEY social_user_provider (user_id, provider),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS social_login_flows (
  state CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  proof_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  provider ENUM('google','facebook') NOT NULL,
  status ENUM('pending','exchanging','ready','failed') NOT NULL DEFAULT 'pending',
  subject VARCHAR(190) CHARACTER SET ascii COLLATE ascii_bin NULL,
  email VARCHAR(190) NULL,
  name VARCHAR(120) NULL,
  expires_at DATETIME NOT NULL,
  INDEX social_flow_expiry (expires_at)
);
