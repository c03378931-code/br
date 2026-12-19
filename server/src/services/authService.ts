import crypto from 'node:crypto';
import type { Response } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../lib/db.js';
import type { Db } from '../lib/db.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { addDays } from '../lib/helpers.js';

export const SESSION_COOKIE = 'bb_session';
export const CSRF_COOKIE = 'bb_csrf';
export const MFA_COOKIE = 'bb_mfa';

export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters long.')
  .max(200, 'Password is too long.')
  .regex(/[a-z]/, 'Password must include a lowercase letter.')
  .regex(/[A-Z]/, 'Password must include an uppercase letter.')
  .regex(/\d/, 'Password must include a number.');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Enter a valid email address.');

export type TokenType = 'EMAIL_VERIFY' | 'PASSWORD_RESET' | 'STAFF_INVITE' | 'MFA_CHALLENGE';

const cookieBase = () => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: config.cookieSecure,
  path: '/',
});

export function setSessionCookies(res: Response, token: string, csrfToken: string): void {
  res.cookie(SESSION_COOKIE, token, { ...cookieBase(), maxAge: config.sessionTtlDays * 24 * 60 * 60 * 1000 });
  res.cookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge: config.sessionTtlDays * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookies(res: Response): void {
  res.clearCookie(SESSION_COOKIE, cookieBase());
  res.clearCookie(MFA_COOKIE, cookieBase());
}

/** Create a server-side session; returns raw token placed in an httpOnly cookie. */
export async function createSession(
  userId: string,
  res: Response,
  meta: { ip?: string; userAgent?: string } = {},
  db: Db = prisma,
): Promise<{ sessionId: string; csrfToken: string }> {
  const token = randomToken(32);
  const csrfToken = randomToken(24);
  const expiresAt = addDays(new Date(), config.sessionTtlDays);
  const session = await db.session.create({
    data: {
      userId,
      tokenHash: sha256(token),
      csrfToken,
      expiresAt,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    },
    select: { id: true },
  });
  setSessionCookies(res, token, csrfToken);
  return { sessionId: session.id, csrfToken };
}

export async function issueVerificationToken(
  userId: string,
  type: TokenType,
  ttlMs: number,
  db: Db = prisma,
): Promise<string> {
  const raw = randomToken(32);
  await db.verificationToken.create({
    data: { userId, type, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + ttlMs) },
  });
  return raw;
}

export async function findValidToken(raw: string, type: TokenType, db: Db = prisma) {
  if (!raw) return null;
  const record = await db.verificationToken.findUnique({ where: { tokenHash: sha256(raw) } });
  if (!record || record.type !== type || record.usedAt || record.expiresAt.getTime() < Date.now()) return null;
  return record;
}

export async function issueMfaChallenge(userId: string, res: Response, db: Db = prisma): Promise<void> {
  const raw = randomToken(32);
  await db.mfaChallenge.create({
    data: { userId, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + 10 * 60 * 1000) },
  });
  res.cookie(MFA_COOKIE, raw, { ...cookieBase(), maxAge: 10 * 60 * 1000 });
}

export function recoveryCodeHash(code: string): string {
  return crypto.createHash('sha256').update(`bb-recovery:${code}`).digest('hex');
}
