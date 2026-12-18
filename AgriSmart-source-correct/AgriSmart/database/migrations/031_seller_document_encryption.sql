-- Encrypted values need room for AES-256-GCM nonce, tag and encoded ciphertext.
-- The application migration encrypts legacy values after these columns are widened.
ALTER TABLE seller_profiles
  MODIFY citizen_id MEDIUMTEXT NULL,
  MODIFY id_card_front_url MEDIUMTEXT NULL,
  MODIFY id_card_back_url MEDIUMTEXT NULL,
  MODIFY bank_account_name MEDIUMTEXT NULL,
  MODIFY bank_name MEDIUMTEXT NULL,
  MODIFY bank_account_no MEDIUMTEXT NULL,
  MODIFY tax_id MEDIUMTEXT NULL;
