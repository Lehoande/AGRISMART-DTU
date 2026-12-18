const CATEGORY_KEYWORDS = Object.freeze({
  'Trái cây': ['sầu riêng', 'xoài', 'cam', 'chuối', 'bưởi', 'nhãn', 'vải', 'thanh long', 'dưa hấu', 'nho', 'mít', 'bơ', 'ổi', 'măng cụt'],
  'Rau củ': ['rau', 'cải', 'cà rốt', 'cà chua', 'dưa leo', 'dưa chuột', 'bắp cải', 'bí', 'khoai', 'hành', 'tỏi', 'ớt'],
  'Gạo & ngũ cốc': ['gạo', 'lúa', 'ngô', 'bắp', 'đậu', 'nếp', 'yến mạch'],
});

function toText(value) {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function isFutureDate(value) {
  const dateText = toText(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return null;
  const date = new Date(`${dateText}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateText) return null;
  const today = new Date().toISOString().slice(0, 10);
  return dateText > today;
}

function analyzeProduct(input = {}) {
  const name = toText(input.name);
  const category = toText(input.category);
  const description = toText(input.description);
  const origin = toText(input.origin);
  const certification = toText(input.certification);
  const harvestDate = input.harvest_date;
  const storageCondition = toText(input.storage_condition);
  const stock = input.stock == null ? null : Number(input.stock);

  const text = `${name} ${description}`.toLocaleLowerCase('vi-VN');
  let suggestedCategory = category || 'Nông sản khác';
  if (!category) {
    for (const [group, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
      if (keywords.some(keyword => text.includes(keyword))) {
        suggestedCategory = group;
        break;
      }
    }
  }

  const warnings = [];
  if ([...name.trim()].length < 3) warnings.push('Tên sản phẩm quá ngắn; hãy ghi rõ loại nông sản và giống.');
  if ([...description.trim()].length < 20) warnings.push('Bổ sung mô tả về đặc điểm, cách đóng gói và tình trạng sản phẩm.');
  if (!origin.trim()) warnings.push('Chưa có thông tin vùng trồng hoặc nơi sản xuất.');
  if (!harvestDate) warnings.push('Chưa có ngày thu hoạch.');
  else {
    const future = isFutureDate(harvestDate);
    if (future === true) warnings.push('Ngày thu hoạch đang ở tương lai; hãy kiểm tra lại.');
    else if (future === null) warnings.push('Ngày thu hoạch không đúng định dạng.');
  }
  if (stock !== null && stock <= 0) warnings.push('Tồn kho phải lớn hơn 0 trước khi mở bán.');
  if (!storageCondition.trim()) warnings.push('Nên bổ sung hướng dẫn bảo quản.');
  if (certification.trim()) warnings.push('Chứng nhận do người bán khai báo; hệ thống chưa xác minh tính hợp lệ.');

  return {
    engine: 'explainable-rules-v2',
    suggested_category: suggestedCategory,
    category_matches_input: !category || suggestedCategory.toLocaleLowerCase('vi-VN').includes(category.toLocaleLowerCase('vi-VN')),
    warnings,
    ready_for_review: !warnings.some(warning => warning.includes('tương lai') || warning.includes('lớn hơn 0')),
    disclaimer: 'Đây là kiểm tra tự động theo quy tắc và nội dung nhập. Hệ thống không phân tích ảnh, không xác minh chứng nhận, chất lượng hay nguồn gốc.',
  };
}

module.exports = { analyzeProduct };
