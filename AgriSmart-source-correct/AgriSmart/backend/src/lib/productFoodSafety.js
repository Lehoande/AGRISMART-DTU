function publicFoodSafetyEligibility(alias = 'p') {
  if (!/^[a-z][a-z0-9_]*$/i.test(alias)) throw new TypeError('Invalid SQL table alias');
  const sellerId = `COALESCE((SELECT owner.seller_id FROM products owner WHERE owner.id = ${alias}.variant_parent_id), ${alias}.seller_id)`;
  // Unowned/legacy rows are not storefront listings. Every public product must
  // belong to an approved seller and have its own ATTP evidence verified.
  return `(${sellerId} IS NOT NULL AND
    EXISTS (
      SELECT 1 FROM product_food_safety_certificates pfs
      WHERE pfs.product_id = COALESCE(${alias}.variant_parent_id, ${alias}.id)
        AND pfs.status = 'verified'
    )
    AND EXISTS (
      SELECT 1 FROM seller_profiles public_seller
      JOIN users public_seller_user ON public_seller_user.id = public_seller.user_id
        AND public_seller_user.role = 'seller' AND public_seller_user.is_active = 1
      WHERE public_seller.user_id = ${sellerId} AND public_seller.status = 'approved'
    ))`;
}

module.exports = { publicFoodSafetyEligibility };
