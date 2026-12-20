import crypto from 'node:crypto';

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_COST_N = 16384;
const SCRYPT_BLOCK_SIZE_R = 8;
const SCRYPT_PARALLELIZATION_P = 1;
const SALT_BYTES = 16;

export interface PasswordHashResult {
  hash: string;
  salt: string;
}

/**
 * Hashes a plaintext password using Node.js native scrypt with a unique cryptographic salt per user.
 * Never returns or logs the plaintext password.
 */
export function hashPassword(password: string, existingSalt?: string): PasswordHashResult {
  const salt = existingSalt || crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_COST_N,
    r: SCRYPT_BLOCK_SIZE_R,
    p: SCRYPT_PARALLELIZATION_P,
  });
  return {
    hash: derived.toString('hex'),
    salt,
  };
}

/**
 * Verifies a plaintext password against a stored scrypt hash and salt using constant-time comparison.
 */
export function verifyPassword(password: string, storedHash: string, storedSalt: string): boolean {
  if (!password || !storedHash || !storedSalt) {
    return false;
  }
  try {
    const { hash: candidateHex } = hashPassword(password, storedSalt);
    const storedBuf = Buffer.from(storedHash, 'hex');
    const candidateBuf = Buffer.from(candidateHex, 'hex');
    if (storedBuf.length !== candidateBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(storedBuf, candidateBuf);
  } catch {
    return false;
  }
}

/**
 * Enforces baseline password strength for local institutional accounts.
 */
export function validatePasswordStrength(password: string): { valid: boolean; message?: string } {
  if (typeof password !== 'string') {
    return { valid: false, message: 'La contraseña es obligatoria.' };
  }
  if (password.length < 8) {
    return { valid: false, message: 'La contraseña debe tener al menos 8 caracteres.' };
  }
  if (password.length > 128) {
    return { valid: false, message: 'La contraseña no puede superar los 128 caracteres.' };
  }
  if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(password) || !/[0-9]/.test(password)) {
    return {
      valid: false,
      message: 'La contraseña debe incluir al menos una letra y un número.',
    };
  }
  return { valid: true };
}

/**
 * Generates a 256-bit cryptographically random session token (base64url).
 */
export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Produces a SHA-256 hex digest of a session token or string.
 * Stored in SQLite instead of raw tokens so DB inspection cannot hijack active sessions.
 */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Computes SHA-256 hex checksum of a Buffer (used for backup verification).
 */
export function sha256Buffer(data: Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/**
 * Generates safe, URL-friendly entity IDs matching REGEX_PATTERNS.docId.
 */
export function generateEntityId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'id';
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return `${cleanPrefix}_${rand}`;
}

/**
 * Parses an HTTP Cookie header safely without external dependencies.
 */
export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return result;
  }

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = pair.slice(0, eqIndex).trim();
    const rawValue = pair.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawValue);
    } catch {
      result[key] = rawValue;
    }
  }
  return result;
}
