const AppError = require('./AppError');

/**
 * Validates required seller banking and tax information during shop registration/onboarding.
 */
function parseSellerBanking(body) {
  const bankAccountName = typeof body.bank_account_name === 'string' ? body.bank_account_name.trim() : '';
  const bankName = typeof body.bank_name === 'string' ? body.bank_name.trim() : '';
  const bankAccountNo = typeof body.bank_account_no === 'string' ? body.bank_account_no.replace(/\s+/g, '').trim() : '';
  const taxId = typeof body.tax_id === 'string' ? body.tax_id.trim() : '';

  if (bankAccountName.length < 2 || bankAccountName.length > 160) {
    throw new AppError(400, 'Họ tên chủ tài khoản ngân hàng cần từ 2 đến 160 ký tự.');
  }
  if (bankName.length < 2 || bankName.length > 120) {
    throw new AppError(400, 'Tên ngân hàng cần từ 2 đến 120 ký tự.');
  }
  if (!/^[A-Za-z0-9]{6,30}$/.test(bankAccountNo)) {
    throw new AppError(400, 'Số tài khoản ngân hàng cần từ 6 đến 30 ký tự chữ/số.');
  }
  if (!/^\d{10}(\d{3}|-\d{3})?$/.test(taxId)) {
    throw new AppError(400, 'Mã số thuế phải gồm 10 chữ số hoặc 13 chữ số (hoặc dạng 10-3 số).');
  }

  return { bankAccountName, bankName, bankAccountNo, taxId };
}

module.exports = { parseSellerBanking };
