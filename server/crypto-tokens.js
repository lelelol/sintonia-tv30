import crypto from 'node:crypto';

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf-8');
  return buf.toString('base64url');
}

function base64UrlDecode(str) {
  return Buffer.from(String(str), 'base64url').toString('utf-8');
}

export function generateSecretHex(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function signJwt(payload, secret, { expiresInSec = 7200 } = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const body = {
    ...payload,
    iat: nowSec,
    exp: nowSec + expiresInSec,
    jti: crypto.randomUUID(),
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(body));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

export function decodeJwtClaims(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    return JSON.parse(base64UrlDecode(parts[1]));
  } catch {
    return null;
  }
}

export function verifyJwt(token, secret, { expectedType } = {}) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) {
      return { valid: false, error: 'Formato JWT inválido.' };
    }
    const [encodedHeader, encodedPayload, providedSig] = parts;
    const header = JSON.parse(base64UrlDecode(encodedHeader));
    if (header?.alg !== 'HS256' || header?.typ !== 'JWT') {
      return { valid: false, error: 'Cabeçalho JWT inválido.' };
    }
    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(signingInput)
      .digest('base64url');

    const a = Buffer.from(providedSig, 'utf-8');
    const b = Buffer.from(expectedSig, 'utf-8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, error: 'Assinatura HMAC-SHA256 inválida.' };
    }

    const claims = JSON.parse(base64UrlDecode(encodedPayload));
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
      return { valid: false, error: 'Token expirado.' };
    }
    if (expectedType && claims.token_type !== expectedType) {
      return { valid: false, error: `token_type inválido (esperado ${expectedType}).` };
    }
    return { valid: true, claims };
  } catch (err) {
    return { valid: false, error: err.message };
  }
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  const entries = keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`);
  return `{${entries.join(',')}}`;
}

export function signPrivacyReceipt(receiptPayload, secret) {
  const unsigned = {
    ...receiptPayload,
    alg: 'HMAC-SHA256',
  };
  const canonical = canonicalJson(unsigned);
  const signature = crypto.createHmac('sha256', secret).update(canonical).digest('hex');
  return {
    ...unsigned,
    signature,
  };
}

export function verifyPrivacyReceipt(receipt, secret) {
  try {
    if (!receipt || typeof receipt !== 'object' || !receipt.signature || !secret) {
      return false;
    }
    const { signature, ...rest } = receipt;
    const unsigned = {
      ...rest,
      alg: rest.alg || 'HMAC-SHA256',
    };
    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(canonicalJson(unsigned))
      .digest('hex');
    const providedBuf = Buffer.from(String(signature), 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    return (
      providedBuf.length === expectedBuf.length &&
      providedBuf.length > 0 &&
      crypto.timingSafeEqual(providedBuf, expectedBuf)
    );
  } catch {
    return false;
  }
}
