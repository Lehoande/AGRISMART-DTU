const AppError = require('../lib/AppError');

function matchingOutgoing(rows, reference, amount, account, orderId) {
  const matches = (Array.isArray(rows) ? rows : []).filter(row =>
    typeof row.id !== 'undefined' && /^[\w-]{1,100}$/.test(String(row.id))
    && String(row.account_number || '').replace(/\D/g, '') === account
    && row.reference_number === reference
    && Number(row.amount_out) === Number(amount)
    && Number(row.amount_in || 0) === 0
    && Number(String(row.transaction_content || '').match(/\bAGRISMART[\s#:_-]*(\d{1,20})\b/i)?.[1]) === orderId);
  return matches.length === 1 ? String(matches[0].id) : null;
}

async function verifyOutgoingRefund(reference, amount, orderId) {
  const token = process.env.SEPAY_RECONCILIATION_TOKEN?.trim();
  const account = String(process.env.SEPAY_ACCOUNT_NO || process.env.BANK_ACCOUNT_NO || '').replace(/\D/g, '');
  if (!token || !account) throw new AppError(503, 'Chưa cấu hình SePay để xác minh giao dịch hoàn tiền.');
  const url = new URL('https://my.sepay.vn/userapi/transactions/list');
  url.search = new URLSearchParams({ account_number: account, reference_number: reference, amount_out: String(amount), limit: '10' }).toString();
  let response;
  try {
    response = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(7000), redirect: 'error' });
  } catch {
    throw new AppError(502, 'Chưa kết nối được API đối soát SePay.');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(body?.transactions)) throw new AppError(502, 'SePay chưa trả được dữ liệu đối soát.');
  const id = matchingOutgoing(body.transactions, reference, amount, account, orderId);
  if (!id) throw new AppError(409, 'Chưa tìm thấy giao dịch tiền ra khớp mã, tài khoản, số tiền và nội dung AGRISMART kèm mã đơn.');
  return id;
}

async function reserveVerifiedRefund(conn, id) {
  await conn.query('INSERT INTO refund_transfer_references(reference) VALUES (?)', [`SEPAY-OUT:${id}`]);
}

module.exports = { matchingOutgoing, verifyOutgoingRefund, reserveVerifiedRefund };
