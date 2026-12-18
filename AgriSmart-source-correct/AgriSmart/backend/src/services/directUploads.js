const { randomUUID } = require('node:crypto');
const AppError = require('../lib/AppError');
const {
  getStorageDriver,
  createStoredObjectUploadUrl,
  getStoredObject,
  headStoredObject,
  deleteStoredObject,
} = require('./objectStorage');

const UUID_PATTERN = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

function pendingUploadKey(purpose, userId, contextId, uploadId) {
  const isPublicSellerRegistration = purpose === 'seller-registration-certificate' && Number(userId) === 0;
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(purpose)
      || !Number.isSafeInteger(Number(userId)) || (Number(userId) < 1 && !isPublicSellerRegistration)
      || !UUID_PATTERN.test(String(uploadId))) {
    throw new AppError(400, 'Phiên tải tệp không hợp lệ.');
  }
  const context = contextId == null ? 'new' : String(Number(contextId));
  if (context !== 'new' && (!/^\d+$/.test(context) || Number(context) < 1)) {
    throw new AppError(400, 'Ngữ cảnh tải tệp không hợp lệ.');
  }
  return `private/pending/${purpose}/${Number(userId)}/${context}/${String(uploadId).toLowerCase()}`;
}

async function createDirectUpload({ purpose, userId, contextId = null, mimeType, size, maxBytes, allowedMimes }) {
  if (!allowedMimes.has(mimeType)) throw new AppError(400, 'Định dạng tệp chưa được hỗ trợ.');
  if (!Number.isSafeInteger(size) || size < 1 || size > maxBytes) {
    throw new AppError(size > maxBytes ? 413 : 400, `Dung lượng tệp tối đa ${Math.ceil(maxBytes / 1024 / 1024)} MB.`);
  }
  if (getStorageDriver() !== 's3') return { direct_upload: false };
  const uploadId = randomUUID();
  const objectKey = pendingUploadKey(purpose, userId, contextId, uploadId);
  const uploadUrl = await createStoredObjectUploadUrl(objectKey, mimeType, 300);
  return { direct_upload: true, upload_id: uploadId, upload_url: uploadUrl, mime_type: mimeType, size, expires_in: 300 };
}

async function readDirectUpload({ purpose, userId, contextId = null, uploadId, mimeType, expectedSize, maxBytes, allowedMimes, validate }) {
  if (!allowedMimes.has(mimeType)) throw new AppError(400, 'Định dạng tệp chưa được hỗ trợ.');
  const key = pendingUploadKey(purpose, userId, contextId, uploadId);
  let metadata;
  try {
    metadata = await headStoredObject(key);
  } catch (error) {
    if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NotFound' || error?.name === 'NoSuchKey') {
      throw new AppError(400, 'Chưa tải tệp lên hoặc phiên tải đã hết hạn. Hãy chọn lại tệp.');
    }
    throw error;
  }
  if (!metadata.size || metadata.size > maxBytes || (Number.isSafeInteger(expectedSize) && metadata.size !== expectedSize)) {
    await deleteStoredObject(key).catch(() => {});
    throw new AppError(metadata.size > maxBytes ? 413 : 400, 'Kích thước tệp tải lên không khớp hoặc vượt giới hạn.');
  }
  if (metadata.contentType && metadata.contentType.split(';')[0].trim().toLowerCase() !== mimeType) {
    await deleteStoredObject(key).catch(() => {});
    throw new AppError(400, 'Định dạng tệp tải lên không khớp.');
  }
  const object = await getStoredObject(key);
  if (object.buffer.length !== metadata.size || (validate && !validate(object.buffer))) {
    await deleteStoredObject(key).catch(() => {});
    throw new AppError(400, 'Nội dung tệp không khớp với định dạng đã chọn.');
  }
  return { key, buffer: object.buffer, size: object.buffer.length, mimeType };
}

function deleteDirectUpload(key) {
  if (!key) return Promise.resolve();
  return deleteStoredObject(key);
}

module.exports = { createDirectUpload, readDirectUpload, deleteDirectUpload };
