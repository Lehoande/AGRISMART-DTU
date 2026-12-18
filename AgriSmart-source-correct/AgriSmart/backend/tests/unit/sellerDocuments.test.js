const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.AGRISMART_DOCUMENT_ENCRYPTION_KEY = 'agrismart-unit-test-document-key-2026';

const { parseSellerIdentityDocuments } = require('../../src/lib/sellerIdentityDocuments');
const { parseSellerFoodSafety } = require('../../src/lib/sellerFoodSafety');
const { encryptSensitive, decryptSensitive, encryptBuffer, decryptBuffer } = require('../../src/lib/sensitiveDocuments');

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const jpegDataUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
const pdf = Buffer.from('%PDF-1.4\nATTP test file');
const pdfDataUrl = `data:application/pdf;base64,${pdf.toString('base64')}`;

test('seller identity requires a 12-digit CCCD and both JPEG sides', () => {
  const identity = parseSellerIdentityDocuments({
    citizen_id: '012345678901', citizen_card_date: '2020-01-10',
    id_card_front_url: jpegDataUrl, id_card_back_url: jpegDataUrl,
  });
  assert.equal(identity.citizenId, '012345678901');
  assert.throws(() => parseSellerIdentityDocuments({ citizen_id: '12345678901' }), /12 chữ số/);
  assert.throws(() => parseSellerIdentityDocuments({
    citizen_id: '012345678901', citizen_card_date: '2020-01-10',
    id_card_front_url: jpegDataUrl, id_card_back_url: 'data:image/jpeg;base64,QUJDREVGR0hJSktM',
  }), /không hợp lệ/);
});

test('food-safety certificate requires real file bytes and issuance metadata', () => {
  const certificate = parseSellerFoodSafety({
    file_data: pdfDataUrl, file_name: 'attp.pdf', document_kind: 'certificate',
    certificate_number: 'ATTP-TEST-01', issued_by: 'Cơ quan cấp thử nghiệm', issued_at: '2024-01-01',
    expires_at: '2027-01-01',
  });
  assert.equal(certificate.mimeType, 'application/pdf');
  assert.equal(certificate.certificateNumber, 'ATTP-TEST-01');
  assert.throws(() => parseSellerFoodSafety({ file_data: pdfDataUrl, file_name: 'attp.pdf' }), /số giấy chứng nhận/);
  assert.throws(() => parseSellerFoodSafety({
    file_data: pdfDataUrl, file_name: 'mien.pdf', document_kind: 'exemption', exemption_basis: 'Miễn',
  }), /10 đến 1000 ký tự/);
});

test('seller exemption evidence accepts an uploaded file and a substantive legal basis', () => {
  const exemption = parseSellerFoodSafety({
    file_data: pdfDataUrl, file_name: 'can-cu-mien.pdf', document_kind: 'exemption',
    exemption_basis: 'Cơ sở thuộc nhóm được miễn theo quy định hiện hành.',
  });
  assert.equal(exemption.documentKind, 'exemption');
  assert.equal(exemption.exemptionBasis.length > 10, true);
});

test('encrypted identity values and document files round-trip and reject tampering', () => {
  const encryptedValue = encryptSensitive('012345678901');
  assert.notEqual(encryptedValue, '012345678901');
  assert.equal(decryptSensitive(encryptedValue), '012345678901');

  const encryptedFile = encryptBuffer(pdf);
  assert.equal(decryptBuffer(encryptedFile).toString(), pdf.toString());
  const tampered = Buffer.from(encryptedFile);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decryptBuffer(tampered), /decryption failed/);
});
