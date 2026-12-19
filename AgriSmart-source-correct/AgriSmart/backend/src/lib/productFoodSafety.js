function publicFoodSafetyEligibility(alias = 'p') {
  if (!/^[a-z][a-z0-9_]*$/i.test(alias)) throw new TypeError('Invalid SQL table alias');
  const baseProductId = `COALESCE((SELECT owner.id FROM products owner WHERE owner.id = ${alias}.variant_parent_id), ${alias}.id)`;
  const sellerId = `COALESCE((SELECT owner.seller_id FROM products owner WHERE owner.id = ${alias}.variant_parent_id), ${alias}.seller_id)`;
  // Unowned/legacy rows are not storefront listings. Seller-submitted ATTP
  // evidence is enough to publish; Admin can still supervise listings.
  return `(${sellerId} IS NOT NULL AND
    EXISTS (
      SELECT 1 FROM products declared_product
      WHERE declared_product.id = ${baseProductId}
        AND declared_product.category_id IS NOT NULL
        AND CHAR_LENGTH(TRIM(COALESCE(declared_product.description, ''))) >= 10
        AND CHAR_LENGTH(TRIM(COALESCE(declared_product.origin, ''))) >= 2
        AND CHAR_LENGTH(TRIM(COALESCE(declared_product.region, ''))) >= 2
        AND declared_product.harvest_date IS NOT NULL AND declared_product.harvest_date <= CURRENT_DATE
        AND CHAR_LENGTH(TRIM(COALESCE(declared_product.storage_condition, ''))) >= 3
        AND (SELECT COUNT(*) FROM product_photos required_photos WHERE required_photos.product_id = declared_product.id) >= 2
    )
    AND EXISTS (
      SELECT 1 FROM product_food_safety_certificates pfs
      WHERE pfs.product_id = ${baseProductId}
        AND pfs.status IN ('pending', 'verified')
    )
    AND EXISTS (
      SELECT 1 FROM seller_profiles public_seller
      JOIN users public_seller_user ON public_seller_user.id = public_seller.user_id
        AND public_seller_user.role = 'seller' AND public_seller_user.is_active = 1
      WHERE public_seller.user_id = ${sellerId} AND public_seller.status = 'approved'
    ))`;
}

module.exports = { publicFoodSafetyEligibility };
