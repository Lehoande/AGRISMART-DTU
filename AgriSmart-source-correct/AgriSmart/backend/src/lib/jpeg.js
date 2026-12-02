const AppError = require('./AppError');

function parseOptionalJpeg(image) {
  if (image === undefined) return undefined;
  const data = image?.data;
  if (image?.mimeType !== 'image/jpeg' || typeof data !== 'string' || !data.length) {
    throw new AppError(400, 'Ảnh đính kèm phải có định dạng JPEG.');
  }
  const maxBytes = 4 * 1024 * 1024;
  if (data.length > Math.ceil(maxBytes / 3) * 4) throw new AppError(413, 'Ảnh phải nhỏ hơn 4 MB.');
  if (data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new AppError(400, 'Không đọc được ảnh đính kèm.');
  }
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > maxBytes) throw new AppError(413, 'Ảnh phải nhỏ hơn 4 MB.');
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new AppError(400, 'Không đọc được ảnh JPEG đính kèm.');
  }
  return { data, mimeType: 'image/jpeg' };
}

module.exports = { parseOptionalJpeg };
