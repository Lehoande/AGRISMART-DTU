const fs = require('node:fs');
const path = require('node:path');
const AppError = require('./AppError');

const MAX_VIDEO_BYTES = 15 * 1024 * 1024; // 15 MB
const VIDEO_DIR = path.resolve(__dirname, '../../uploads/product-videos');

const ALLOWED_VIDEO_MIMES = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

function matchesVideoMagicBytes(mimeType, buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  if (mimeType === 'video/mp4' || mimeType === 'video/quicktime') {
    return buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (mimeType === 'video/webm') {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  return false;
}

function parseVideoDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.trim()) {
    throw new AppError(400, 'Vui lòng chọn tệp video hợp lệ.');
  }
  const match = dataUrl.trim().match(/^data:(video\/mp4|video\/webm|video\/quicktime);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new AppError(400, 'Định dạng video không hợp lệ. Chỉ chấp nhận MP4, WebM hoặc MOV.');
  }
  const mimeType = match[1];
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length) throw new AppError(400, 'Tệp video trống.');
  if (buffer.length > MAX_VIDEO_BYTES) throw new AppError(413, 'Dung lượng video tối đa là 15 MB.');
  if (!matchesVideoMagicBytes(mimeType, buffer)) {
    throw new AppError(400, 'Nội dung tệp không phải video MP4, WebM hoặc MOV hợp lệ.');
  }
  return { mimeType, ext: ALLOWED_VIDEO_MIMES[mimeType], buffer };
}

async function saveProductVideo(productId, dataUrl) {
  const { mimeType, ext, buffer } = parseVideoDataUrl(dataUrl);
  await fs.promises.mkdir(VIDEO_DIR, { recursive: true });
  await removeProductVideoFiles(productId);
  const filePath = path.join(VIDEO_DIR, `${productId}.${ext}`);
  await fs.promises.writeFile(filePath, buffer);
  return { mimeType, filePath, size: buffer.length };
}

async function removeProductVideoFiles(productId) {
  for (const ext of Object.values(ALLOWED_VIDEO_MIMES)) {
    const candidate = path.join(VIDEO_DIR, `${productId}.${ext}`);
    try {
      await fs.promises.unlink(candidate);
    } catch (err) {
      if (err && err.code !== 'ENOENT') throw err;
    }
  }
}

async function findProductVideoFile(productId) {
  for (const [mimeType, ext] of Object.entries(ALLOWED_VIDEO_MIMES)) {
    const candidate = path.join(VIDEO_DIR, `${productId}.${ext}`);
    try {
      const stat = await fs.promises.stat(candidate);
      if (stat.isFile()) return { filePath: candidate, mimeType, size: stat.size };
    } catch {
      // continue checking other extensions
    }
  }
  return null;
}

module.exports = { MAX_VIDEO_BYTES, saveProductVideo, removeProductVideoFiles, findProductVideoFile };
