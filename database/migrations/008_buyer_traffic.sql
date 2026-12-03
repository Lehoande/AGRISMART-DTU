CREATE TABLE IF NOT EXISTS buyer_product_views (
  buyer_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  viewed_on DATE NOT NULL,
  PRIMARY KEY (buyer_id, product_id, viewed_on),
  KEY (product_id, viewed_on),
  FOREIGN KEY (buyer_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS buyer_shop_views (
  buyer_id BIGINT UNSIGNED NOT NULL,
  seller_id BIGINT UNSIGNED NOT NULL,
  viewed_on DATE NOT NULL,
  PRIMARY KEY (buyer_id, seller_id, viewed_on),
  KEY (seller_id, viewed_on),
  FOREIGN KEY (buyer_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE CASCADE
);
