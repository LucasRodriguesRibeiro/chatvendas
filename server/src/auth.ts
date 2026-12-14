import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { CONFIG } from './config.js';
import { getSettingRaw, setSettingRaw } from './db/database.js';

function hashPassword(password: string, salt?: string): string {
  const useSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, useSalt, 64).toString('hex');
  return `${useSalt}:${hash}`;
}

function verifyPasswordHash(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function verifyAdminPassword(password: string): boolean {
  const storedHash = getSettingRaw('admin_password_hash');
  if (storedHash) {
    return verifyPasswordHash(password, storedHash);
  }
  const a = Buffer.from(password);
  const b = Buffer.from(CONFIG.adminPassword);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function updateAdminPassword(newPassword: string): void {
  setSettingRaw('admin_password_hash', hashPassword(newPassword));
}

interface TokenPayload {
  role: 'admin';
  exp: number;
}

export function createAuthToken(): string {
  const payload: TokenPayload = {
    role: 'admin',
    exp: Date.now() + 1000 * 60 * 60 * 24 * 30, // 30 days
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', CONFIG.jwtSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac('sha256', CONFIG.jwtSecret)
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as TokenPayload;
    return payload.role === 'admin' && payload.exp > Date.now();
  } catch {
    return false;
  }
}

export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization || '';
  const queryToken =
    typeof req.query.token === 'string' ? req.query.token : undefined;
  const token = header.startsWith('Bearer ') ? header.slice(7) : queryToken;
  if (!verifyAuthToken(token)) {
    res.status(401).json({ error: 'Não autorizado. Faça login novamente.' });
    return;
  }
  next();
}
