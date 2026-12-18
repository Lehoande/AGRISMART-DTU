const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');
const { getStorageDriver, putStoredObject, getStoredObject, deleteStoredObject } = require('./objectStorage');

function getLocalPrivateFilesRoot() {
  return path.resolve(process.env.AGRISMART_PRIVATE_FILES_DIR || path.join(__dirname, '../../storage/private'));
}

function resolveKey(key) {
  if (typeof key !== 'string' || !/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(key)) {
    throw new Error('Invalid private file key');
  }
  return path.join(getLocalPrivateFilesRoot(), key);
}

async function writePrivateFileWithKey(key, data, contentType = 'application/octet-stream') {
  const buffer = Buffer.from(data);
  if (getStorageDriver() === 's3') {
    resolveKey(key); // Validate the database key before using it as an object name.
    await putStoredObject(`private/${key}`, buffer, contentType);
    return key;
  }
  const filePath = resolveKey(key);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, buffer, { flag: 'wx', mode: 0o600 });
  return key;
}

async function writePrivateFile(data, contentType = 'application/octet-stream') {
  const key = randomUUID();
  if (getStorageDriver() === 's3') {
    await putStoredObject(`private/${key}`, Buffer.from(data), contentType);
    return key;
  }
  await writePrivateFileWithKey(key, data, contentType);
  return key;
}

async function readPrivateFile(key) {
  const fileName = path.basename(resolveKey(key));
  if (getStorageDriver() === 's3') {
    const result = await getStoredObject(`private/${fileName}`);
    return result.buffer;
  }
  return fs.readFile(resolveKey(key));
}

async function deletePrivateFile(key) {
  if (!key) return;
  const fileName = path.basename(resolveKey(key));
  if (getStorageDriver() === 's3') {
    await deleteStoredObject(`private/${fileName}`);
    return;
  }
  await fs.unlink(resolveKey(key)).catch(error => { if (error.code !== 'ENOENT') throw error; });
}

module.exports = {
  writePrivateFile,
  writePrivateFileWithKey,
  readPrivateFile,
  deletePrivateFile,
  resolveKey,
  getLocalPrivateFilesRoot,
};
