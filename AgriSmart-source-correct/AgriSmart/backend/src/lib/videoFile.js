const fs = require('node:fs/promises');
const path = require('node:path');
const AppError = require('./AppError');
const { getStorageDriver, putStoredObject, getStoredObject, deleteStoredObject } = require('../services/objectStorage');

const MAX_VIDEO_BYTES = 15 * 1024 * 1024; // 15 MB

function getLocalProductVideoDir() {
  return path.resolve(process.env.AGRISMART_PRODUCT_VIDEO_DIR || path.join(__dirname, '../../uploads/product-videos'));
}

function videoObjectKey(productId, ext) {
  if (!Number.isSafeInteger(Number(productId)) || Number(productId) <= 0 || !Object.values(ALLOWED_VIDEO_MIMES).includes(ext)) {
    throw new AppError(400, 'Thông tin video sản phẩm không hợp lệ.');
  }
  return `product-videos/${Number(productId)}.${ext}`;
}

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

function validateVideoBuffer(mimeType, buffer) {
  if (!Object.hasOwn(ALLOWED_VIDEO_MIMES, mimeType)) {
    throw new AppError(400, 'Định dạng video không hợp lệ. Chỉ chấp nhận MP4, WebM hoặc MOV.');
  }
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new AppError(400, 'Tệp video trống.');
  if (buffer.length > MAX_VIDEO_BYTES) throw new AppError(413, 'Dung lượng video tối đa là 15 MB.');
  if (!matchesVideoMagicBytes(mimeType, buffer)) {
    throw new AppError(400, 'Nội dung tệp không phải video MP4, WebM hoặc MOV hợp lệ.');
  }
  return { mimeType, ext: ALLOWED_VIDEO_MIMES[mimeType], buffer };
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
  return validateVideoBuffer(mimeType, buffer);
}

function pendingVideoObjectKey(productId, uploadId, mimeType) {
  if (!Number.isSafeInteger(Number(productId)) || Number(productId) <= 0
    || typeof uploadId !== 'string' || !/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(uploadId)
    || !Object.hasOwn(ALLOWED_VIDEO_MIMES, mimeType)) {
    throw new AppError(400, 'Thông tin tải video không hợp lệ.');
  }
  return `product-videos/pending/${Number(productId)}/${uploadId}.${ALLOWED_VIDEO_MIMES[mimeType]}`;
}

async function saveProductVideo(productId, dataUrl) {
  const { mimeType, ext, buffer } = parseVideoDataUrl(dataUrl);
  const driver = getStorageDriver();
  if (driver === 's3') {
    const key = videoObjectKey(productId, ext);
    await putStoredObject(key, buffer, mimeType);
    for (const oldExt of Object.values(ALLOWED_VIDEO_MIMES)) {
      if (oldExt !== ext) await deleteStoredObject(videoObjectKey(productId, oldExt));
    }
    return { mimeType, key, size: buffer.length };
  }
  const directory = getLocalProductVideoDir();
  await fs.mkdir(directory, { recursive: true });
  const filePath = path.join(directory, `${Number(productId)}.${ext}`);
  await fs.writeFile(filePath, buffer, { mode: 0o600 });
  for (const oldExt of Object.values(ALLOWED_VIDEO_MIMES)) {
    if (oldExt !== ext) await fs.unlink(path.join(directory, `${Number(productId)}.${oldExt}`)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
  return { mimeType, filePath, size: buffer.length };
}

async function removeProductVideoFiles(productId) {
  const driver = getStorageDriver();
  if (driver === 's3') {
    await Promise.all(Object.values(ALLOWED_VIDEO_MIMES).map(ext => deleteStoredObject(videoObjectKey(productId, ext))));
    return;
  }
  const directory = getLocalProductVideoDir();
  for (const ext of Object.values(ALLOWED_VIDEO_MIMES)) {
    const candidate = path.join(directory, `${Number(productId)}.${ext}`);
    try {
      await fs.unlink(candidate);
    } catch (err) {
      if (err && err.code !== 'ENOENT') throw err;
    }
  }
}

async function findProductVideoFile(productId) {
  const driver = getStorageDriver();
  for (const [mimeType, ext] of Object.entries(ALLOWED_VIDEO_MIMES)) {
    if (driver === 's3') {
      try {
        const result = await getStoredObject(videoObjectKey(productId, ext));
        return { buffer: result.buffer, mimeType, size: result.size };
      } catch (error) {
        if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NoSuchKey' || error?.name === 'NotFound') continue;
        throw error;
      }
    }
    const candidate = path.join(getLocalProductVideoDir(), `${Number(productId)}.${ext}`);
    try {
      const buffer = await fs.readFile(candidate);
      return { buffer, filePath: candidate, mimeType, size: buffer.length };
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      throw error;
    }
  }
  return null;
}

module.exports = {
  MAX_VIDEO_BYTES,
  ALLOWED_VIDEO_MIMES,
  parseVideoDataUrl,
  validateVideoBuffer,
  pendingVideoObjectKey,
  saveProductVideo,
  removeProductVideoFiles,
  findProductVideoFile,
  getLocalProductVideoDir,
  videoObjectKey,
};
