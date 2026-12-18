const router = require('express').Router();
const { randomBytes, createHash, createHmac } = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db');
const AppError = require('../lib/AppError');
const run = require('../lib/asyncHandler');

const randomKey = () => randomBytes(32).toString('hex');
const hash = value => createHash('sha256').update(value).digest('hex');
const codeVerifier = (state, secret) => createHmac('sha256', secret).update(state).digest('base64url');
const isKey = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const providerNames = ['google', 'facebook'];

function providerConfig(provider) {
  if (!providerNames.includes(provider)) return null;
  const prefix = provider.toUpperCase();
  const clientId = process.env[prefix + '_OAUTH_CLIENT_ID'];
  const clientSecret = process.env[prefix + '_OAUTH_CLIENT_SECRET'];
  const base = process.env.SOCIAL_AUTH_PUBLIC_URL?.replace(/\/$/, '');
  const version = process.env.FACEBOOK_GRAPH_API_VERSION;
  if (!clientId || !clientSecret || !base || (provider === 'facebook' && !/^v\d+\.\d+$/.test(version || ''))) return null;
  let redirect;
  try { redirect = new URL(base + '/' + provider + '/callback'); } catch { return null; }
  if (redirect.protocol !== 'https:' || redirect.username || redirect.password || redirect.search || redirect.hash) return null;
  return { clientId, clientSecret, redirect: redirect.href, version };
}

function browserResult(res, ok) {
  return res.status(ok ? 200 : 400).type('html').send(
    '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>AgriSmart</title><body style="font:18px system-ui;margin:2rem;color:#14532d"><h1>AgriSmart</h1><p>' +
    (ok ? 'Đã xác thực. Hãy quay lại app AgriSmart để tiếp tục.' : 'Không thể xác thực. Hãy quay lại app AgriSmart để thử lại.') +
    '</p></body></html>',
  );
}

router.use((_req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  next();
});

router.get('/providers', (_req, res) => {
  res.json({ providers: providerNames.filter(provider => providerConfig(provider)) });
});

router.post('/:provider/start', run(async (req, res) => {
  const { provider } = req.params;
  const config = providerConfig(provider);
  if (!config) throw new AppError(503, 'Phương thức đăng nhập này chưa được cấu hình.');
  const { proofHash } = req.body;
  if (!isKey(proofHash)) throw new AppError(400, 'Mã xác thực không hợp lệ.');

  const state = randomKey();
  const params = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirect, response_type: 'code', state,
    scope: provider === 'google' ? 'openid email profile' : 'email,public_profile',
  });
  const dialog = provider === 'google' ? 'https://accounts.google.com/o/oauth2/v2/auth'
    : 'https://www.facebook.com/' + config.version + '/dialog/oauth';
  if (provider === 'google') {
    params.set('prompt', 'select_account');
    params.set('code_challenge_method', 'S256');
    params.set('code_challenge', createHash('sha256').update(codeVerifier(state, config.clientSecret)).digest('base64url'));
  }
  await pool.query('DELETE FROM social_login_flows WHERE expires_at <= NOW()');
  await pool.query(
    'INSERT INTO social_login_flows (state, proof_hash, provider, expires_at) VALUES (?,?,?,DATE_ADD(NOW(), INTERVAL 5 MINUTE))',
    [state, proofHash, provider],
  );
  res.json({ state, url: dialog + '?' + params });
}));

async function fetchJson(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(10000) });
  const result = await response.json();
  if (!response.ok || result.error) throw new Error('Provider response failed');
  return result;
}

async function exchangeProfile(provider, config, code, state) {
  const google = provider === 'google';
  const graph = 'https://graph.facebook.com/' + config.version;
  const params = new URLSearchParams({
    client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirect, code,
  });
  if (google) {
    params.set('grant_type', 'authorization_code');
    params.set('code_verifier', codeVerifier(state, config.clientSecret));
  }
  const token = google
    ? await fetchJson('https://oauth2.googleapis.com/token', { method: 'POST', body: params })
    : await fetchJson(graph + '/oauth/access_token?' + params);
  if (typeof token.access_token !== 'string' || !token.access_token) throw new Error('Missing access token');

  const profile = await fetchJson(google ? 'https://openidconnect.googleapis.com/v1/userinfo' : graph + '/me?fields=id,name,email',
    { headers: { Authorization: 'Bearer ' + token.access_token } });
  const subject = google ? profile.sub : profile.id;
  const email = typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
  if (typeof subject !== 'string' || !/^[A-Za-z0-9_-]{1,190}$/.test(subject) ||
      email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (google && profile.email_verified !== true)) {
    throw new Error('Provider profile incomplete');
  }
  const name = typeof profile.name === 'string' ? profile.name.trim().slice(0, 120) : '';
  return { subject, email, name: name || 'Người mua AgriSmart' };
}

router.get('/:provider/callback', run(async (req, res) => {
  const { provider } = req.params;
  const { state, code } = req.query;
  const config = providerConfig(provider);
  if (!isKey(state) || !config) return browserResult(res, false);
  const [claim] = await pool.query(
    "UPDATE social_login_flows SET status='exchanging' WHERE state=? AND provider=? AND status='pending' AND expires_at>NOW()",
    [state, provider],
  );
  if (!claim.affectedRows) return browserResult(res, false);
  try {
    if (typeof code !== 'string' || !code || code.length > 4096) throw new Error('Missing code');
    const { subject, email, name } = await exchangeProfile(provider, config, code, state);
    const [saved] = await pool.query("UPDATE social_login_flows SET status='ready', subject=?, email=?, name=? WHERE state=? AND expires_at>NOW()",
      [subject, email, name, state]);
    return browserResult(res, Boolean(saved.affectedRows));
  } catch {
    await pool.query("UPDATE social_login_flows SET status='failed' WHERE state=?", [state]);
    return browserResult(res, false);
  }
}));

router.post('/complete', run(async (req, res) => {
  const { state, proof } = req.body;
  if (!isKey(state) || !isKey(proof)) throw new AppError(400, 'Mã xác thực không hợp lệ.');
  const conn = await pool.getConnection();
  let account;
  try {
    await conn.beginTransaction();
    const [[flow]] = await conn.query(
      'SELECT * FROM social_login_flows WHERE state=? AND proof_hash=? AND expires_at>NOW() FOR UPDATE',
      [state, hash(proof)],
    );
    if (!flow) throw new AppError(410, 'Phiên xác thực đã hết hạn. Hãy thử lại.');
    if (flow.status === 'pending' || flow.status === 'exchanging') {
      await conn.commit();
      return res.status(202).json({ pending: true });
    }
    if (flow.status === 'failed') throw new AppError(401, 'Xác thực bị hủy hoặc tài khoản chưa chia sẻ địa chỉ email.');
    [[account]] = await conn.query(
      'SELECT u.id,u.name,u.email,u.role,u.role_revision,u.two_factor_enabled,u.is_active FROM users u JOIN social_identities s ON s.user_id=u.id WHERE s.provider=? AND s.subject=? FOR UPDATE',
      [flow.provider, flow.subject],
    );
    if (!account) {
      const [[existing]] = await conn.query('SELECT id FROM users WHERE email=?', [flow.email]);
      if (existing) throw new AppError(409, 'Email đã có tài khoản AgriSmart. Hãy dùng phương thức đăng nhập đã đăng ký.');
      const passwordHash = await bcrypt.hash(randomKey(), 12);
      const [user] = await conn.query("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,'customer')",
        [flow.name, flow.email, passwordHash]);
      await conn.query('INSERT INTO social_identities (provider,subject,user_id) VALUES (?,?,?)', [flow.provider, flow.subject, user.insertId]);
      account = { id: user.insertId, name: flow.name, email: flow.email, role: 'customer', is_active: 1 };
    }
    if (Number(account.is_active) !== 1) throw new AppError(403, 'Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.');
    if (!['customer', 'seller'].includes(account.role)) throw new AppError(403, 'Phương thức này dành cho người mua và người bán.');
    await conn.query('DELETE FROM social_login_flows WHERE state=?', [state]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, 'Tài khoản vừa được tạo. Hãy xác thực lại.');
    throw error;
  } finally {
    conn.release();
  }
  if (account.two_factor_enabled) {
    return res.json({ requires_two_factor: true,
      challenge_token: jwt.sign({ sub: account.id, purpose: '2fa-login', role_revision: account.role_revision ?? 0 }, process.env.JWT_SECRET, { expiresIn: '5m' }) });
  }
  const { id, name, email, role } = account;
  const user = { id, name, email, role };
  res.json({ token: jwt.sign({ ...user, role_revision: account.role_revision ?? 0 }, process.env.JWT_SECRET, { expiresIn: '7d' }), user });
}));

module.exports = router;
