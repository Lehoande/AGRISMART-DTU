const pool = require('../db');
const { publicFoodSafetyEligibility } = require('../lib/productFoodSafety');

const STOPWORDS = new Set([
  'co', 'ban', 'khong', 'gia', 'bao', 'nhieu', 'cho', 'minh', 'toi', 'muon', 'mua',
  'shop', 'agrismart', 'hien', 'dang', 'loai', 'nao', 'o', 'dau', 'voi', 'la', 'cua',
  'tim', 'giup', 'nhe', 'a', 'vay', 'thi', 'het', 'tien', 'duoc', 'khach', 'san',
  'pham', 'nhung', 'cac', 'hay', 'va', 'hoac', 'duoi', 'tren', 'tu', 'den', 'tam',
  'khoang', 're', 'hon', 'ngon', 'nhat', 'tot', 'xem', 'hoi', 've', 'nay', 'do',
  'kia', 'vua', 'roi', 'con', 'hang', 'kg', 'tui', 'hop', 'hu', 'qua', 'trai',
  'website', 'web', 'he', 'thong', 'trong', 'ngoai', 'tai', 'sao', 'the', 'nhu',
  'can', 'tu', 'van', 'goi', 'y', 'so', 'sanh', 'them', 'bot', 'dat', 'giao',
]);

const SYNONYM_GROUPS = [
  ['gao', 'lua', 'st25', 'st24', 'nang hoa', 'jasmine', 'nep', 'tam', 'com', 'ngu coc'],
  ['trai cay', 'hoa qua', 'qua', 'sau rieng', 'xoai', 'cam', 'chuoi', 'buoi', 'man', 'dau', 'oi', 'bo', 'mit', 'nhan', 'vai'],
  ['rau', 'rau cu', 'cu', 'cai', 'bo xoi', 'bong cai', 'sup lo', 'ca chua', 'ca rot', 'khoai', 'xa lach', 'bi', 'hanh', 'toi'],
  ['huu co', 'organic', 'sach', 'vietgap', 'globalgap', 'ocop', 'an toan'],
  ['dac san', 'vung mien', 'ly son', 'buon ma thuot', 'ca phe', 'cafe', 'toi co don'],
  ['che bien', 'kho', 'say', 'say deo', 'mut', 'rang moc'],
  ['trung', 'trung ga', 'thuc pham sach'],
  ['dau', 'dau xanh', 'hat'],
  ['mien tay', 'dong bang song cuu long', 'dbscl', 'soc trang', 'vinh long', 'tien giang', 'ben tre', 'long an'],
  ['tay nguyen', 'da lat', 'lam dong', 'gia lai', 'dak lak', 'buon ma thuot', 'ta nung'],
  ['tay bac', 'moc chau', 'son la'],
  ['dong bac', 'tuyen quang', 'ham yen'],
  ['nam trung bo', 'duyen hai nam trung bo', 'quang ngai', 'ly son', 'khanh hoa', 'cam lam', 'quang nam'],
  ['dong bang song hong', 'ha noi', 'ba vi'],
];

function normalizeVi(input) {
  return String(input || '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  const dp = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i += 1) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

function parseVietnameseAmount(rawNum, unitHint = '') {
  const cleaned = String(rawNum || '').replace(/[.,\s]/g, '');
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = normalizeVi(unitHint);
  if (unit === 'k' || unit === 'ngan' || unit === 'nghin') return value * 1000;
  if (unit === 'tr' || unit === 'trieu') return value * 1000000;
  if (value < 1000 && !unit) return value * 1000;
  return value;
}

function extractPriceFilter(question) {
  const norm = normalizeVi(question);
  let minPrice = null;
  let maxPrice = null;

  const rangeMatch = norm.match(/tu\s+(\d+(?:[.,]\d+)?)\s*(k|ngan|nghin|tr|trieu|d|dong)?\s+den\s+(\d+(?:[.,]\d+)?)\s*(k|ngan|nghin|tr|trieu|d|dong)?/);
  if (rangeMatch) {
    minPrice = parseVietnameseAmount(rangeMatch[1], rangeMatch[2] || rangeMatch[4]);
    maxPrice = parseVietnameseAmount(rangeMatch[3], rangeMatch[4] || rangeMatch[2]);
    return { minPrice, maxPrice };
  }

  const underMatch = norm.match(/(?:duoi|nho hon|thap hon|re hon|toi da|khong qua)\s+(\d+(?:[.,]\d+)?)\s*(k|ngan|nghin|tr|trieu|d|dong)?/);
  if (underMatch) {
    maxPrice = parseVietnameseAmount(underMatch[1], underMatch[2]);
  }

  const overMatch = norm.match(/(?:tren|lon hon|cao hon|tu)\s+(\d+(?:[.,]\d+)?)\s*(k|ngan|nghin|tr|trieu|d|dong)?/);
  if (overMatch && !underMatch) {
    minPrice = parseVietnameseAmount(overMatch[1], overMatch[2]);
  }

  return { minPrice, maxPrice };
}

function extractKeywords(text) {
  const norm = normalizeVi(text)
    .replace(/\b(st)\s+(\d+)\b/g, '$1$2');
  const rawTokens = norm.split(' ').filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  const tokens = [...new Set(rawTokens)];
  const bigrams = [];
  for (let i = 0; i < rawTokens.length - 1; i += 1) {
    bigrams.push(`${rawTokens[i]} ${rawTokens[i + 1]}`);
  }
  return { norm, tokens, bigrams: [...new Set(bigrams)] };
}

function expandSynonyms(norm, tokens) {
  const expanded = new Set();
  for (const group of SYNONYM_GROUPS) {
    const matched = group.some((term) => norm.includes(term) || tokens.some((t) => t === term || (t.length >= 4 && levenshtein(t, term) <= 1)));
    if (matched) {
      for (const term of group) expanded.add(term);
    }
  }
  return [...expanded];
}

function isFollowUpQuestion(question, tokens) {
  const norm = normalizeVi(question);
  if (tokens.length <= 2) return true;
  return /\b(nay|do|kia|vua roi|loai nao|re hon|ngon hon|gia bao nhieu|con bao nhieu|con hang|o dau|xuat xu|nguon goc|so sanh|mua \d+)\b/.test(norm);
}

async function fetchLiveProducts() {
  const [rows] = await pool.query(
    `SELECT p.id, p.name, p.slug, p.description, p.price, p.unit, p.stock,
            p.origin, p.region, p.farmer_name, p.harvest_date, p.certification,
            p.traceability_code, p.storage_condition, p.variant_parent_id, p.variant_label,
            c.name AS category_name, c.slug AS category_slug,
            sp.farm_name AS seller_farm_name,
            fsc.status AS food_safety_status,
            (SELECT pc.status FROM product_food_safety_certificates pc WHERE pc.product_id = COALESCE(p.variant_parent_id, p.id) LIMIT 1) AS product_food_safety_status
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN seller_profiles sp ON sp.user_id = p.seller_id
     LEFT JOIN users shop_user ON shop_user.id = sp.user_id AND shop_user.role = 'seller'
     LEFT JOIN seller_food_safety_certificates fsc ON fsc.seller_id = p.seller_id
     WHERE p.is_active = 1
       AND ${publicFoodSafetyEligibility('p')}
       AND (p.variant_parent_id IS NULL OR EXISTS (SELECT 1 FROM products base WHERE base.id = p.variant_parent_id AND base.is_active = 1))
       AND (p.seller_id IS NULL OR (sp.status = 'approved' AND shop_user.id IS NOT NULL))
     ORDER BY p.id ASC`
  );

  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    category: row.category_name || 'Nông sản',
    category_slug: row.category_slug || null,
    price: Number(row.price || 0),
    unit: row.unit || 'kg',
    stock: Number(row.stock || 0),
    in_stock: Number(row.stock || 0) > 0,
    origin: row.origin || null,
    region: row.region || null,
    seller_name: row.seller_farm_name || row.farmer_name || 'Gian hàng AgriSmart',
    certification: row.certification || null,
    food_safety_verified: row.product_food_safety_status === 'verified' || row.food_safety_status === 'verified',
    traceability_code: row.traceability_code || null,
    harvest_date: row.harvest_date || null,
    storage_condition: row.storage_condition || null,
    variant_label: row.variant_label || null,
    description: row.description ? String(row.description).slice(0, 280) : null,
  }));
}

function scoreProduct(product, { norm, tokens, bigrams, synonyms, minPrice, maxPrice }) {
  const nameNorm = normalizeVi(product.name).replace(/\b(st)\s+(\d+)\b/g, '$1$2');
  const metaNorm = normalizeVi([
    product.category,
    product.origin,
    product.region,
    product.certification,
    product.seller_name,
    product.variant_label,
  ].filter(Boolean).join(' '));
  const descNorm = normalizeVi([product.description, product.storage_condition].filter(Boolean).join(' '));
  const allWords = `${nameNorm} ${metaNorm}`.split(' ').filter(Boolean);

  let score = 0;

  if (norm && nameNorm.includes(norm)) score += 30;

  for (const bg of bigrams) {
    if (nameNorm.includes(bg)) score += 18;
    else if (metaNorm.includes(bg)) score += 12;
    else if (descNorm.includes(bg)) score += 6;
  }

  for (const token of tokens) {
    if (nameNorm.includes(token)) {
      score += 12;
    } else if (metaNorm.includes(token)) {
      score += 8;
    } else if (descNorm.includes(token)) {
      score += 4;
    } else if (token.length >= 4) {
      const maxDist = token.length >= 7 ? 2 : 1;
      const fuzzyInName = nameNorm.split(' ').some((w) => w.length >= 3 && levenshtein(token, w) <= maxDist);
      const fuzzyInMeta = !fuzzyInName && allWords.some((w) => w.length >= 3 && levenshtein(token, w) <= maxDist);
      if (fuzzyInName) score += 7;
      else if (fuzzyInMeta) score += 4;
    }
  }

  for (const syn of synonyms) {
    if (nameNorm.includes(syn)) score += 4;
    else if (metaNorm.includes(syn)) score += 3;
  }

  let priceMatched = true;
  if (minPrice !== null && product.price < minPrice) priceMatched = false;
  if (maxPrice !== null && product.price > maxPrice) priceMatched = false;
  if ((minPrice !== null || maxPrice !== null) && !priceMatched) {
    score -= 20;
  } else if (minPrice !== null || maxPrice !== null) {
    score += 5;
  }

  if (score > 0 && product.in_stock) {
    score += 1.5;
  }

  return { score, priceMatched };
}

async function retrieveProductsForChat({ question, productIds = [], history = [] }) {
  const catalog = await fetchLiveProducts();
  const categories = [...new Set(catalog.map((p) => p.category))];

  const currentKeywords = extractKeywords(question);
  const { minPrice, maxPrice } = extractPriceFilter(question);

  let combinedText = question;
  if (isFollowUpQuestion(question, currentKeywords.tokens) && Array.isArray(history) && history.length) {
    const recentHistoryText = history
      .slice(-6)
      .map((m) => String(m?.text || ''))
      .join(' ');
    combinedText = `${question} ${recentHistoryText}`;
  }

  const combinedKeywords = extractKeywords(combinedText);
  const synonyms = expandSynonyms(combinedKeywords.norm, combinedKeywords.tokens);

  const pinnedSet = new Set(productIds.map(Number));
  const scored = catalog.map((product) => {
    const { score, priceMatched } = scoreProduct(product, {
      ...combinedKeywords,
      synonyms,
      minPrice,
      maxPrice,
    });
    const pinnedBoost = pinnedSet.has(product.id) ? 50 : 0;
    return {
      product,
      score: score + pinnedBoost,
      priceMatched,
    };
  });

  scored.sort((a, b) => b.score - a.score || Number(b.product.in_stock) - Number(a.product.in_stock) || a.product.price - b.product.price);

  const positiveMatches = scored
    .filter((item) => item.score > 2 && item.priceMatched)
    .slice(0, 15)
    .map((item) => item.product);

  const fallbackMatches = positiveMatches.length
    ? positiveMatches
    : scored.filter((item) => item.score > 0).slice(0, 12).map((item) => item.product);

  const selected = fallbackMatches.length
    ? fallbackMatches
    : catalog.filter((p) => p.in_stock).slice(0, 12);

  return {
    products: selected,
    totalCatalogCount: catalog.length,
    categories,
    appliedFilters: {
      minPrice,
      maxPrice,
      tokens: currentKeywords.tokens,
    },
  };
}

module.exports = {
  normalizeVi,
  fetchLiveProducts,
  retrieveProductsForChat,
};
