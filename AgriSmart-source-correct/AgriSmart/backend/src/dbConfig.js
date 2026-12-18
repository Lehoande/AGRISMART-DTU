require('dotenv').config({ path: ['.env.local', '.env'] });

const isVercel = process.env.VERCEL === '1';

function positiveInteger(value, fallback, max = 1000) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= max ? parsed : fallback;
}

function getMysqlConnectionOptions() {
  const host = String(process.env.DB_HOST || '').trim();
  const user = String(process.env.DB_USER || '').trim();
  const password = process.env.DB_PASSWORD || '';
  const database = String(process.env.DB_NAME || '').trim();

  if (isVercel) {
    if (!host || !user || !password || !database) {
      throw new Error('Vercel MySQL configuration is incomplete. Set DB_HOST, DB_USER, DB_PASSWORD, and DB_NAME.');
    }
    if (/^(localhost|127\.0\.0\.1|::1)$/i.test(host)) {
      throw new Error('Vercel cannot connect to a local MySQL server. Set DB_HOST to a publicly reachable hosted database.');
    }
  }

  const requestedSsl = process.env.DB_SSL == null
    ? isVercel
    : /^(1|true|yes)$/i.test(String(process.env.DB_SSL).trim());
  if (isVercel && !requestedSsl) {
    throw new Error('DB_SSL must be enabled on Vercel so MySQL connections use TLS.');
  }

  const sslCa = String(process.env.DB_SSL_CA || '').replace(/\\n/g, '\n').trim();
  const ssl = requestedSsl
    ? { rejectUnauthorized: true, ...(sslCa ? { ca: sslCa } : {}) }
    : undefined;

  return {
    host: host || 'localhost',
    port: positiveInteger(process.env.DB_PORT, 3306, 65535),
    user: user || 'root',
    password,
    database: database || 'agrismart',
    ssl,
    connectTimeout: positiveInteger(process.env.DB_CONNECT_TIMEOUT_MS, 10000, 120000),
    decimalNumbers: true,
  };
}

function getMysqlPoolOptions() {
  const connectionLimit = positiveInteger(process.env.DB_POOL_LIMIT, isVercel ? 3 : 10, 100);
  return {
    ...getMysqlConnectionOptions(),
    waitForConnections: true,
    connectionLimit,
    maxIdle: Math.min(connectionLimit, positiveInteger(
      process.env.DB_POOL_MAX_IDLE,
      isVercel ? 1 : connectionLimit,
      100,
    )),
    idleTimeout: positiveInteger(process.env.DB_POOL_IDLE_TIMEOUT_MS, isVercel ? 5000 : 60000, 3600000),
    queueLimit: positiveInteger(process.env.DB_POOL_QUEUE_LIMIT, isVercel ? 50 : 1000, 10000),
  };
}

module.exports = { isVercel, getMysqlConnectionOptions, getMysqlPoolOptions };
