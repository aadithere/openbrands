import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../env.js';

export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hashToken(token: string): string {
  return createHmac('sha256', 'openbrands-token').update(token).digest('hex');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** Canonical JSON with sorted keys, used for approval payload hashes. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function hashApprovalPayload(payload: unknown): string {
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}

let cachedKey: Buffer | null = null;

/**
 * Master key for the local secret vault. Prefers OPENBRANDS_MASTER_KEY, otherwise
 * creates a 0600 key file outside source control. Secret values are never logged.
 */
function vaultKey(): Buffer {
  if (cachedKey) return cachedKey;
  if (env.masterKey) {
    const raw = env.masterKey.length === 64 ? Buffer.from(env.masterKey, 'hex') : Buffer.from(env.masterKey, 'base64');
    if (raw.length !== 32) throw new Error('OPENBRANDS_MASTER_KEY must be 32 bytes (hex or base64).');
    cachedKey = raw;
    return raw;
  }
  const keyPath = path.join(env.dataDir, '.vault-key');
  fs.mkdirSync(env.dataDir, { recursive: true });
  if (fs.existsSync(keyPath)) {
    cachedKey = Buffer.from(fs.readFileSync(keyPath, 'utf8').trim(), 'base64');
    return cachedKey;
  }
  const key = randomBytes(32);
  fs.writeFileSync(keyPath, key.toString('base64'), { mode: 0o600 });
  cachedKey = key;
  return key;
}

export interface SealedSecret {
  ciphertext: string;
  iv: string;
  tag: string;
}

export function sealSecret(plaintext: string): SealedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', vaultKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
}

export function openSecret(sealed: SealedSecret): string {
  const decipher = createDecipheriv('aes-256-gcm', vaultKey(), Buffer.from(sealed.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, 'base64')), decipher.final()]).toString('utf8');
}

/** Best-effort redaction for logs and event payloads. */
export function redact(value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .replace(/(sk-[A-Za-z0-9_-]{10,})/g, '[redacted-key]')
      .replace(/(Bearer\s+)[A-Za-z0-9._-]{10,}/gi, '$1[redacted]')
      .replace(/(api[_-]?key["'\s:=]+)[A-Za-z0-9._-]{8,}/gi, '$1[redacted]');
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = /token|secret|password|authorization|api[_-]?key|cookie/i.test(key) ? '[redacted]' : redact(item);
    }
    return out;
  }
  return value;
}
