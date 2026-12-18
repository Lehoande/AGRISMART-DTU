const EVENT_WEIGHTS = Object.freeze({ view: 1, favorite: 2, purchase: 4 });

function recommendProducts({ products = [], interactions = [], preferredCategoryId = null, userId = null }) {
  const eligibleProducts = products.filter(product => Number(product.stock) > 0);
  const interestByCategory = new Map();

  for (const event of interactions) {
    const categoryId = event.category_id;
    if (categoryId === null || categoryId === undefined) continue;
    const eventWeight = EVENT_WEIGHTS[event.event_type] || 1;
    const rawWeight = Number(event.weight);
    const interactionWeight = Number.isFinite(rawWeight) ? Math.max(rawWeight, 0.1) : 1;
    interestByCategory.set(categoryId, (interestByCategory.get(categoryId) || 0) + eventWeight * interactionWeight);
  }

  const maxInterest = Math.max(0, ...interestByCategory.values());
  const preferred = preferredCategoryId === null ? null : Number(preferredCategoryId);
  const ranked = eligibleProducts.map(product => {
    const categoryInterest = interestByCategory.get(product.category_id) || 0;
    let categoryScore = maxInterest ? categoryInterest / maxInterest : 0;
    if (preferred && Number(product.category_id) === preferred) categoryScore = Math.max(categoryScore, 1);

    const stock = Number(product.stock) || 0;
    const availabilityScore = Math.min(stock, 50) / 50;
    const lowStockPenalty = stock <= 3 ? 0.25 : 0;
    const score = categoryScore * 0.72 + availabilityScore * 0.28 - lowStockPenalty;
    const reasons = [];

    if (preferred && Number(product.category_id) === preferred) reasons.push('Đúng nhóm bạn vừa chọn');
    else if (categoryScore > 0) reasons.push('Phù hợp với nhóm bạn thường xem hoặc mua');
    if (stock > 3) reasons.push('Còn hàng ổn định');
    else if (stock > 0) reasons.push('Số lượng còn ít');
    if (!reasons.length) reasons.push('Đang còn hàng');

    return { ...product, score: Math.round(score * 1000) / 1000, reason: reasons.join(' · '), _score: score };
  });

  ranked.sort((a, b) => b._score - a._score || Number(b.stock) - Number(a.stock));
  const hasInterests = interestByCategory.size > 0;
  return {
    strategy: hasInterests || preferred ? 'personalized-rules-v2' : 'inventory-rules-v2',
    user_id: userId,
    items: ranked.slice(0, 8).map(({ _score, ...product }) => product),
    explanation: 'Xếp hạng minh bạch theo danh mục quan tâm và lượng hàng còn lại; không phải mô hình học máy đã huấn luyện.',
  };
}

module.exports = { recommendProducts };
