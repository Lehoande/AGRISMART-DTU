const crypto = require('crypto');

const PREFIX = 'enc:v1:';
const BUFFER_PREFIX = Buffer.from('ASD1');

function encryptionKey() {
  const secret = process.env.AGRISMART_DOCUMENT_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!secret || String(secret).length < 32) {
    throw new Error('Configure AGRISMART_DOCUMENT_ENCRYPTION_KEY (32+ characters) or a 32+ character JWT_SECRET.');
  }
  return crypto.createHash('sha256').update(`agrismart:seller-documents:v1:${secret}`).digest();
}

function encryptSensitive(value) {
  if (value == null || value === '') return value;
  const text = String(value);
  if (text.startsWith(PREFIX)) return text;
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${Buffer.concat([nonce, tag, ciphertext]).toString('base64')}`;
}

function decryptSensitive(value) {
  if (value == null || value === '') return value;
  const text = String(value);
  if (!text.startsWith(PREFIX)) return text; // Legacy records are encrypted by the migration.
  try {
    const payload = Buffer.from(text.slice(PREFIX.length), 'base64');
    if (payload.length < 29) throw new Error('invalid payload');
    const nonce = payload.subarray(0, 12);
    const tag = payload.subarray(12, 28);
    const ciphertext = payload.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Seller identity document decryption failed. Check AGRISMART_DOCUMENT_ENCRYPTION_KEY.');
  }
}

function encryptBuffer(value) {
  if (value == null) return value;
  const buffer = Buffer.from(value);
  if (buffer.subarray(0, BUFFER_PREFIX.length).equals(BUFFER_PREFIX)) return buffer;
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  const ciphertext = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return Buffer.concat([BUFFER_PREFIX, nonce, cipher.getAuthTag(), ciphertext]);
}

function decryptBuffer(value) {
  if (value == null) return value;
  const buffer = Buffer.from(value);
  if (!buffer.subarray(0, BUFFER_PREFIX.length).equals(BUFFER_PREFIX)) return buffer;
  try {
    const nonce = buffer.subarray(4, 16);
    const tag = buffer.subarray(16, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(buffer.subarray(32)), decipher.final()]);
  } catch {
    throw new Error('Seller document file decryption failed. Check AGRISMART_DOCUMENT_ENCRYPTION_KEY.');
  }
}

module.exports = { encryptSensitive, decryptSensitive, encryptBuffer, decryptBuffer, isEncryptedSensitive: value => String(value || '').startsWith(PREFIX) };
