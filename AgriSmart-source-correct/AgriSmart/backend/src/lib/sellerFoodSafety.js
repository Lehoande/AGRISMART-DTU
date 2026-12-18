const AppError = require('./AppError');
const { parseCertificateDataUrl, parseCertificateBuffer } = require('./certificateFile');
const { encryptBuffer } = require('./sensitiveDocuments');

function validDate(value) {
  return !value || (/^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);
}

function parseSellerFoodSafety(body = {}) {
  const parsed = Buffer.isBuffer(body.file_buffer)
    ? parseCertificateBuffer(body.file_buffer, body.mime_type, body.file_name)
    : parseCertificateDataUrl(body.file_data, body.file_name);
  const documentKind = body.document_kind === 'exemption' ? 'exemption' : 'certificate';
  const certificateNumber = typeof body.certificate_number === 'string' ? body.certificate_number.trim() : '';
  const issuedBy = typeof body.issued_by === 'string' ? body.issued_by.trim() : '';
  const issuedAt = typeof body.issued_at === 'string' ? body.issued_at.trim() : '';
  const expiresAt = typeof body.expires_at === 'string' ? body.expires_at.trim() : '';
  const exemptionBasis = typeof body.exemption_basis === 'string' ? body.exemption_basis.trim() : '';

  if (documentKind === 'certificate' && (certificateNumber.length < 2 || certificateNumber.length > 120
    || issuedBy.length < 2 || issuedBy.length > 180 || !validDate(issuedAt) || !issuedAt
    || !validDate(expiresAt) || (expiresAt && expiresAt < issuedAt))) {
    throw new AppError(400, 'Nhập số giấy chứng nhận, cơ quan cấp, ngày cấp hợp lệ và ngày hết hạn nếu có.');
  }
  if (documentKind === 'exemption' && (exemptionBasis.length < 10 || exemptionBasis.length > 1000)) {
    throw new AppError(400, 'Nêu căn cứ miễn giấy chứng nhận từ 10 đến 1000 ký tự và tải lên tài liệu chứng minh.');
  }
  return {
    ...parsed, documentKind, certificateNumber, issuedBy, issuedAt, expiresAt, exemptionBasis,
  };
}

async function saveSellerFoodSafetyCertificate(db, sellerId, certificate) {
  await db.query(
    `INSERT INTO seller_food_safety_certificates (seller_id, file_name, mime_type, file_size, file_data, document_kind,
       certificate_number, issued_by, issued_at, expires_at, exemption_basis, status, review_note, reviewed_by, reviewed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL)
     ON DUPLICATE KEY UPDATE
       file_name = VALUES(file_name), mime_type = VALUES(mime_type), file_size = VALUES(file_size),
       file_data = VALUES(file_data), document_kind = VALUES(document_kind),
       certificate_number = VALUES(certificate_number), issued_by = VALUES(issued_by), issued_at = VALUES(issued_at),
       expires_at = VALUES(expires_at), exemption_basis = VALUES(exemption_basis), status = 'pending',
       review_note = NULL, reviewed_by = NULL, reviewed_at = NULL`,
    [sellerId, certificate.fileName, certificate.mimeType, certificate.fileSize, encryptBuffer(certificate.buffer),
      certificate.documentKind, certificate.documentKind === 'certificate' ? certificate.certificateNumber : null,
      certificate.documentKind === 'certificate' ? certificate.issuedBy : null,
      certificate.documentKind === 'certificate' ? certificate.issuedAt : null,
      certificate.documentKind === 'certificate' && certificate.expiresAt ? certificate.expiresAt : null,
      certificate.documentKind === 'exemption' ? certificate.exemptionBasis : null],
  );
}

module.exports = { parseSellerFoodSafety, saveSellerFoodSafetyCertificate };
