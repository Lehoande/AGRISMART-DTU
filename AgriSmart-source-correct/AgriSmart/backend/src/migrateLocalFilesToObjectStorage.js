require('dotenv').config({ path: ['.env.local', '.env'] });
const fs = require('node:fs/promises');
const mysql = require('mysql2/promise');
const { getMysqlConnectionOptions } = require('./dbConfig');
const { getStorageDriver, getS3Configuration, putStoredObject, storedObjectExists } = require('./services/objectStorage');
const { resolveKey } = require('./services/privateFileStore');
const { ALLOWED_VIDEO_MIMES, getLocalProductVideoDir, videoObjectKey } = require('./lib/videoFile');
const path = require('node:path');

async function localFileExists(filePath) {
  try { return await fs.readFile(filePath); }
  catch (error) { if (error?.code === 'ENOENT') return null; throw error; }
}

async function migratePrivateFiles(conn, summary) {
  const sources = [
    ['reviews', 'review_image_storage_key'],
    ['buyer_seller_messages', 'attachment_storage_key'],
    ['complaint_attachments', 'storage_key'],
    ['product_photos', 'storage_key'],
  ];
  const keys = new Set();
  for (const [table, column] of sources) {
    const [rows] = await conn.query(`SELECT DISTINCT ${column} storage_key FROM ${table} WHERE ${column} IS NOT NULL`);
    for (const row of rows) if (row.storage_key) keys.add(String(row.storage_key));
  }

  for (const key of keys) {
    const objectKey = `private/${path.basename(resolveKey(key))}`;
    if (await storedObjectExists(objectKey)) {
      summary.privateAlreadyPresent += 1;
      continue;
    }
    const buffer = await localFileExists(resolveKey(key));
    if (!buffer) {
      summary.privateMissing += 1;
      continue;
    }
    await putStoredObject(objectKey, buffer, 'application/octet-stream');
    summary.privateCopied += 1;
  }
}

async function migrateProductVideos(conn, summary) {
  const [products] = await conn.query(
    "SELECT id FROM products WHERE video_url = CONCAT('/api/products/', id, '/video')",
  );
  const directory = getLocalProductVideoDir();
  const mimeByExtension = Object.fromEntries(Object.entries(ALLOWED_VIDEO_MIMES).map(([mime, ext]) => [ext, mime]));
  for (const product of products) {
    let found = false;
    for (const ext of Object.values(ALLOWED_VIDEO_MIMES)) {
      const objectKey = videoObjectKey(product.id, ext);
      if (await storedObjectExists(objectKey)) {
        summary.videosAlreadyPresent += 1;
        found = true;
        break;
      }
      const buffer = await localFileExists(path.join(directory, `${Number(product.id)}.${ext}`));
      if (!buffer) continue;
      await putStoredObject(objectKey, buffer, mimeByExtension[ext]);
      summary.videosCopied += 1;
      found = true;
      break;
    }
    if (!found) summary.videosMissing += 1;
  }
}

async function main() {
  if (getStorageDriver() !== 's3') throw new Error('Set AGRISMART_STORAGE_DRIVER=s3 before migrating files.');
  getS3Configuration();
  const conn = await mysql.createConnection(getMysqlConnectionOptions());
  const summary = {
    privateCopied: 0,
    privateAlreadyPresent: 0,
    privateMissing: 0,
    videosCopied: 0,
    videosAlreadyPresent: 0,
    videosMissing: 0,
    localFilesDeleted: 0,
  };
  try {
    await migratePrivateFiles(conn, summary);
    await migrateProductVideos(conn, summary);
    console.log(JSON.stringify(summary, null, 2));
    if (summary.privateMissing || summary.videosMissing) process.exitCode = 2;
  } finally {
    await conn.end();
  }
}

main().catch(error => {
  console.error(`Storage migration stopped: ${error.message}`);
  process.exitCode = 1;
});
