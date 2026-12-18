const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  CopyObjectCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const AppError = require('../lib/AppError');

let client;
let clientConfigKey;

function getStorageDriver() {
  const configured = String(process.env.AGRISMART_STORAGE_DRIVER || '').trim().toLowerCase();
  if (configured && configured !== 'local' && configured !== 's3') {
    throw new AppError(503, 'Cấu hình kho lưu trữ tệp không hợp lệ.');
  }
  if (process.env.VERCEL === '1' && configured !== 's3') {
    throw new AppError(503, 'Kho lưu trữ tệp bền vững chưa được cấu hình cho môi trường này.');
  }
  return configured || 'local';
}

function getS3Configuration() {
  const bucket = String(process.env.AGRISMART_STORAGE_BUCKET || '').trim();
  const region = String(process.env.AGRISMART_STORAGE_REGION || '').trim();
  const accessKeyId = String(process.env.AGRISMART_STORAGE_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.AGRISMART_STORAGE_SECRET_ACCESS_KEY || '').trim();
  const endpoint = String(process.env.AGRISMART_STORAGE_ENDPOINT || '').trim();
  if (!bucket || !region || !accessKeyId || !secretAccessKey) {
    throw new AppError(503, 'Kho lưu trữ S3 chưa được cấu hình đầy đủ.');
  }
  return {
    bucket,
    region,
    accessKeyId,
    secretAccessKey,
    endpoint: endpoint || undefined,
    forcePathStyle: String(process.env.AGRISMART_STORAGE_FORCE_PATH_STYLE || '').toLowerCase() === 'true',
  };
}

function getS3Client(config) {
  const key = JSON.stringify(config);
  if (!client || clientConfigKey !== key) {
    client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
    clientConfigKey = key;
  }
  return client;
}

function getObjectKey(key) {
  if (typeof key !== 'string' || !key || key.startsWith('/') || key.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new AppError(400, 'Khóa tệp lưu trữ không hợp lệ.');
  }
  return key;
}

async function bodyToBuffer(body) {
  if (!body) return Buffer.alloc(0);
  if (typeof body.transformToByteArray === 'function') return Buffer.from(await body.transformToByteArray());
  const chunks = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function putStoredObject(key, body, contentType) {
  const config = getS3Configuration();
  await getS3Client(config).send(new PutObjectCommand({
    Bucket: config.bucket,
    Key: getObjectKey(key),
    Body: Buffer.from(body),
    ContentType: contentType || 'application/octet-stream',
    // No public ACL: downloads always go through authenticated application routes.
  }));
}

async function getStoredObject(key) {
  const config = getS3Configuration();
  const result = await getS3Client(config).send(new GetObjectCommand({ Bucket: config.bucket, Key: getObjectKey(key) }));
  const buffer = await bodyToBuffer(result.Body);
  return {
    buffer,
    size: Number.isFinite(Number(result.ContentLength)) ? Number(result.ContentLength) : buffer.length,
    contentType: result.ContentType || 'application/octet-stream',
  };
}

async function headStoredObject(key) {
  const config = getS3Configuration();
  const result = await getS3Client(config).send(new HeadObjectCommand({ Bucket: config.bucket, Key: getObjectKey(key) }));
  return {
    size: Number(result.ContentLength || 0),
    contentType: result.ContentType || 'application/octet-stream',
    metadata: result.Metadata || {},
  };
}

async function deleteStoredObject(key) {
  const config = getS3Configuration();
  await getS3Client(config).send(new DeleteObjectCommand({ Bucket: config.bucket, Key: getObjectKey(key) }));
}

async function copyStoredObject(sourceKey, destinationKey, contentType) {
  const config = getS3Configuration();
  await getS3Client(config).send(new CopyObjectCommand({
    Bucket: config.bucket,
    Key: getObjectKey(destinationKey),
    CopySource: `${config.bucket}/${getObjectKey(sourceKey)}`,
    ContentType: contentType || 'application/octet-stream',
    MetadataDirective: 'REPLACE',
  }));
}

async function createStoredObjectUploadUrl(key, contentType, expiresIn = 300) {
  const commandInput = {
    Bucket: getS3Configuration().bucket,
    Key: getObjectKey(key),
    ContentType: contentType || 'application/octet-stream',
  };
  const config = getS3Configuration();
  return getSignedUrl(getS3Client(config), new PutObjectCommand(commandInput), { expiresIn });
}

async function storedObjectExists(key) {
  try {
    await headStoredObject(key);
    return true;
  } catch (error) {
    if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NotFound' || error?.name === 'NoSuchKey') return false;
    throw error;
  }
}

module.exports = {
  getStorageDriver,
  getS3Configuration,
  putStoredObject,
  getStoredObject,
  headStoredObject,
  deleteStoredObject,
  copyStoredObject,
  createStoredObjectUploadUrl,
  storedObjectExists,
};
