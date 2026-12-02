const AppError = require('../lib/AppError');

function promotionDiscount(promotion, lines, subtotal, shippingFee) {
  const isShipping = promotion.discount_target === 'shipping';
  if (isShipping && shippingFee <= 0) {
    throw new AppError(400, 'Đơn hàng đã được miễn phí vận chuyển.');
  }
  const eligibleTotal = promotion.seller_id == null ? subtotal : lines.reduce((sum, line) =>
    Number(line.product.seller_id) === Number(promotion.seller_id) ? sum + Number(line.product.price) * line.quantity : sum, 0);
  if (!isShipping && promotion.seller_id != null && eligibleTotal <= 0) {
    throw new AppError(400, 'Giỏ hàng không có mặt hàng đủ điều kiện của gian hàng phát hành mã.');
  }
  const base = isShipping ? shippingFee : eligibleTotal;
  return Math.min(base, Math.round(base * Number(promotion.discount_percent) / 100));
}

module.exports = { promotionDiscount };
