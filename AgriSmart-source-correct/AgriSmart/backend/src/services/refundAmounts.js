const cent = value => BigInt(Math.round(Number(value || 0) * 100));

function allocate(total, weights) {
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0n);
  if (!weightTotal) return weights.map(() => 0n);
  let cumulative = 0n;
  let previous = 0n;
  return weights.map(weight => {
    cumulative += weight;
    const share = total * cumulative / weightTotal;
    const result = share - previous;
    previous = share;
    return result;
  });
}

function refundAmounts(order, lines) {
  const merchandise = lines.map(line => cent(line.unit_price) * BigInt(line.quantity));
  const weights = merchandise.map((amount, index) =>
    order.discount_seller_id == null || Number(lines[index].seller_id) === Number(order.discount_seller_id) ? amount : 0n);
  const itemDiscount = allocate(order.discount_target === 'shipping' ? 0n : cent(order.discount_amount), weights);
  const eligible = merchandise.map((amount, index) => amount - itemDiscount[index]);
  const cashDiscount = allocate(cent(order.points_discount), eligible);
  const restored = allocate(BigInt(order.points_used || 0), eligible);
  return lines.map((line, index) => ({
    productId: Number(line.product_id),
    amount: Number(eligible[index] - cashDiscount[index]) / 100,
    pointsRestored: Number(restored[index]),
  }));
}

module.exports = { refundAmounts };
