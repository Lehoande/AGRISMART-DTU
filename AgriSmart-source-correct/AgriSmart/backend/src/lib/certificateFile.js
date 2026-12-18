const path = require('node:path');
const AppError = require('./AppError');

const MAX_CERT_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIMES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function matchesMagicBytes(mimeType, buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  if (mimeType === 'application/pdf') {
    return buf.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

function sanitizeFileName(rawName, mimeType) {
  const ext = ALLOWED_MIMES[mimeType] || 'bin';
  const base = path
    .basename(typeof rawName === 'string' ? rawName.trim() : '')
    .replace(/[^\w.\-\u00C0-\u024F\u1E00-\u1EFF ]+/g, '_')
    .slice(0, 100);
  if (!base) return `chung-chi-attp.${ext}`;
  return base;
}

/**
 * Validates and decodes a base64 data URL for a food safety certificate (PDF, JPG, PNG, WebP, max 5 MB).
 */
function parseCertificateDataUrl(dataUrl, rawFileName) {
  if (typeof dataUrl !== 'string' || !dataUrl.trim()) {
    throw new AppError(400, 'Vui lòng chọn tệp chứng chỉ (ảnh JPG/PNG/WebP hoặc PDF).');
  }
  const match = dataUrl.trim().match(/^data:(application\/pdf|image\/jpeg|image\/png|image\/webp);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new AppError(400, 'Định dạng không hợp lệ. Chỉ chấp nhận PDF, JPG, PNG hoặc WebP.');
  }
  const mimeType = match[1];
  const base64 = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64, 'base64');

  if (!buffer.length) {
    throw new AppError(400, 'Tệp chứng chỉ trống.');
  }
  if (buffer.length > MAX_CERT_BYTES) {
    throw new AppError(413, 'Dung lượng tệp tối đa là 5 MB.');
  }
  return parseCertificateBuffer(buffer, mimeType, rawFileName);
}

function parseCertificateBuffer(buffer, mimeType, rawFileName) {
  if (!ALLOWED_MIMES[mimeType]) {
    throw new AppError(400, 'Định dạng không hợp lệ. Chỉ chấp nhận PDF, JPG, PNG hoặc WebP.');
  }
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new AppError(400, 'Tệp chứng chỉ trống.');
  }
  if (buffer.length > MAX_CERT_BYTES) {
    throw new AppError(413, 'Dung lượng tệp tối đa là 5 MB.');
  }
  if (!matchesMagicBytes(mimeType, buffer)) {
    throw new AppError(400, 'Nội dung tệp không khớp với định dạng ảnh hoặc PDF hợp lệ.');
  }

  return {
    fileName: sanitizeFileName(rawFileName, mimeType),
    mimeType,
    fileSize: buffer.length,
    buffer,
  };
}

module.exports = { MAX_CERT_BYTES, parseCertificateDataUrl, parseCertificateBuffer, ALLOWED_MIMES, matchesMagicBytes };
