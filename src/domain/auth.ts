import type { AuthUser, PasswordRecord, UserRole } from './types';

export const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const len = Math.floor(clean.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

/** Generate a cryptographically random 16-byte salt as hex. */
export function generateSaltHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/** Constant-time string comparison to avoid timing leaks on password hashes. */
function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** Derive a salted PBKDF2-SHA256 hex hash using Web Crypto API (100% offline). */
export async function hashSecretPBKDF2(
  secret: string,
  saltHex = generateSaltHex(),
  iterations = PBKDF2_ITERATIONS
): Promise<PasswordRecord> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const saltBuffer = saltBytes.buffer.slice(
    saltBytes.byteOffset,
    saltBytes.byteOffset + saltBytes.byteLength
  ) as ArrayBuffer;
  const derivedBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    saltHex,
    hashHex: bytesToHex(new Uint8Array(derivedBits)),
    iterations,
  };
}

/** Verify a password or recovery code against a stored salted PBKDF2 record. */
export async function verifySecretPBKDF2(
  secret: string,
  record: PasswordRecord | undefined
): Promise<boolean> {
  if (!record || !record.saltHex || !record.hashHex) return false;
  const derived = await hashSecretPBKDF2(secret, record.saltHex, record.iterations || PBKDF2_ITERATIONS);
  return timingSafeEqualHex(derived.hashHex, record.hashHex);
}

/** Generate a readable one-time recovery code (e.g. A7K9-M2P4-X8Q3-R5W6). */
export function generateRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}-${chars.slice(12, 16).join('')}`;
}

export function normalizeRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export async function createUserRecord(params: {
  username: string;
  displayName: string;
  password: string;
  role: UserRole;
  phone?: string;
  withRecoveryCode?: boolean;
}): Promise<{ user: AuthUser; recoveryCode?: string }> {
  const cleanUser = normalizeUsername(params.username);
  if (!cleanUser || cleanUser.length < 3) {
    throw new Error('Username must be at least 3 characters.');
  }
  if (!params.password || params.password.length < 4) {
    throw new Error('Password must be at least 4 characters.');
  }
  const password = await hashSecretPBKDF2(params.password);
  let recovery: PasswordRecord | undefined;
  let recoveryCode: string | undefined;
  if (params.withRecoveryCode) {
    recoveryCode = generateRecoveryCode();
    recovery = await hashSecretPBKDF2(normalizeRecoveryCode(recoveryCode));
  }
  const user: AuthUser = {
    id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    username: cleanUser,
    displayName: params.displayName.trim() || cleanUser,
    role: params.role,
    phone: (params.phone ?? '').trim(),
    password,
    recovery,
    active: true,
    createdAt: new Date().toISOString(),
  };
  return { user, recoveryCode };
}
