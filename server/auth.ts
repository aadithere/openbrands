import { createHmac, randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { db } from './context.js';
import { env } from './env.js';
import { ForbiddenError, HttpError } from './lib/errors.js';
import { hashToken, randomToken, safeEqual } from './lib/crypto.js';
import { nowIso } from './db/store.js';

export interface AuthUser {
  id: string;
  email: string | null;
  displayName: string;
  source: 'local' | 'supabase';
}

export const SESSION_COOKIE = 'ob_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

function bearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function base64urlJson(segment: string): Record<string, unknown> {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<string, unknown>;
}

/**
 * Verifies a Supabase-issued HS256 JWT when SUPABASE_JWT_SECRET is configured.
 * Returns null for non-JWT tokens so local sessions keep working side by side.
 */
export function verifySupabaseJwt(token: string): AuthUser | null {
  if (!env.supabaseJwtSecret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signature] = parts;
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = base64urlJson(headerB64);
    payload = base64urlJson(payloadB64);
  } catch {
    throw new HttpError(401, 'Malformed bearer token.', 'invalid_token');
  }
  if (header.alg !== 'HS256') throw new HttpError(401, 'Unsupported token algorithm.', 'invalid_token');
  const expected = createHmac('sha256', env.supabaseJwtSecret).update(`${headerB64}.${payloadB64}`).digest('base64url');
  if (!safeEqual(expected, signature)) throw new HttpError(401, 'Invalid token signature.', 'invalid_token');
  if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
    throw new HttpError(401, 'Token expired.', 'invalid_token');
  }
  if (env.supabaseJwtAudience && payload.aud && payload.aud !== env.supabaseJwtAudience) {
    throw new HttpError(401, 'Token audience mismatch.', 'invalid_token');
  }
  const sub = typeof payload.sub === 'string' ? payload.sub : null;
  if (!sub) throw new HttpError(401, 'Token has no subject.', 'invalid_token');
  const email = typeof payload.email === 'string' ? payload.email : null;
  upsertUser(sub, email, email?.split('@')[0] ?? 'Supabase user');
  return { id: sub, email, displayName: email ?? sub, source: 'supabase' };
}

export function upsertUser(id: string, email: string | null, displayName: string): void {
  const existing = db().get<{ id: string }>('SELECT id FROM users WHERE id = ?', id);
  if (existing) return;
  db().run('INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)', id, email, displayName, nowIso());
}

export function createSession(userId: string): { token: string; expiresAt: string } {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  db().run(
    'INSERT INTO auth_sessions (id, user_id, token_hash, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)',
    randomUUID(),
    userId,
    hashToken(token),
    nowIso(),
    expiresAt,
    nowIso(),
  );
  return { token, expiresAt };
}

export function sessionUser(token: string): AuthUser | null {
  const row = db().get<{ user_id: string; email: string | null; display_name: string; expires_at: string }>(
    `SELECT s.user_id, u.email, u.display_name, s.expires_at
       FROM auth_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`,
    hashToken(token),
  );
  if (!row) return null;
  if (row.expires_at <= nowIso()) return null;
  db().run('UPDATE auth_sessions SET last_seen_at = ? WHERE token_hash = ?', nowIso(), hashToken(token));
  return { id: row.user_id, email: row.email, displayName: row.display_name, source: 'local' };
}

/** Resolves the caller without creating a session. Null means anonymous. */
export function currentUser(req: Request): AuthUser | null {
  const headerToken = bearer(req);
  if (headerToken) {
    const jwtUser = verifySupabaseJwt(headerToken);
    if (jwtUser) return jwtUser;
    const local = sessionUser(headerToken);
    if (local) return local;
  }
  const cookie = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (cookie) return sessionUser(cookie);
  return null;
}

export function requireUser(req: Request): AuthUser {
  const user = currentUser(req);
  if (!user) throw new HttpError(401, 'Sign in to continue.', 'unauthenticated');
  return user;
}

export function ensureLocalOwner(displayName = 'Local owner'): AuthUser {
  const email = 'owner@localhost';
  const existing = db().get<{ id: string; email: string; display_name: string }>('SELECT id, email, display_name FROM users WHERE email = ?', email);
  if (existing) return { id: existing.id, email: existing.email, displayName: existing.display_name, source: 'local' };
  const id = randomUUID();
  upsertUser(id, email, displayName);
  return { id, email, displayName, source: 'local' };
}

export function setSessionCookie(res: Response, token: string, expiresAt: string): void {
  const maxAge = Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000));
  const secure = env.publicOrigin.startsWith('https://') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}

export function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function revokeSession(req: Request): void {
  const token = bearer(req) ?? parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return;
  db().run('DELETE FROM auth_sessions WHERE token_hash = ?', hashToken(token));
}

export function requireMembership(userId: string, workspaceId: string, minimumRole: 'viewer' | 'member' | 'admin' | 'owner' = 'viewer'): string {
  const row = db().get<{ role: string }>(
    'SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?',
    workspaceId,
    userId,
  );
  if (!row) throw new ForbiddenError();
  const rank: Record<string, number> = { viewer: 1, member: 2, admin: 3, owner: 4 };
  if ((rank[row.role] ?? 0) < rank[minimumRole]) throw new ForbiddenError('Your workspace role does not allow this action.');
  return row.role;
}
