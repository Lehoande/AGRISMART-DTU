CREATE TABLE IF NOT EXISTS product_code_seq (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  next_val BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB;

INSERT IGNORE INTO product_code_seq (id, next_val) VALUES (1, 1);

UPDATE product_code_seq
SET next_val = GREATEST(next_val, (
  SELECT COALESCE(MAX(CAST(SUBSTRING(traceability_code, 6) AS UNSIGNED)), 0) + 1
  FROM products
  WHERE traceability_code REGEXP '^AGRI-[0-9]{1,15}$'
))
WHERE id = 1;
