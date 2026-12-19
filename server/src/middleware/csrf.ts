import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { randomToken, safeEqual } from '../lib/crypto.js';
import { AppError } from '../lib/errors.js';
import { CSRF_COOKIE } from '../services/authService.js';

/** Ensure every visitor has a CSRF cookie (double-submit token). */
export function ensureCsrfCookie(req: Request, res: Response, next: NextFunction): void {
  const existing = req.cookies?.[CSRF_COOKIE];
  if (typeof existing !== 'string' || existing.length < 16) {
    res.cookie(CSRF_COOKIE, randomToken(24), {
      httpOnly: false,
      sameSite: 'lax',
      secure: config.cookieSecure,
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }
  next();
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function hostOf(value: string): string | null {
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * CSRF protection for state-changing requests:
 *  1. Origin header (when sent by browsers) must match the app host or an allowed origin.
 *  2. X-CSRF-Token header must match the bb_csrf cookie (double-submit).
 *  3. When authenticated, the header must also match the server-side session's CSRF token.
 */
export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) return next();

  // 1. Origin check
  const origin = req.headers.origin;
  if (origin) {
    const originHost = hostOf(origin);
    const allowedHosts = new Set<string>();
    const requestHost = (req.headers.host ?? '').toLowerCase();
    if (requestHost) allowedHosts.add(requestHost);
    const appHost = hostOf(config.appUrl);
    if (appHost) allowedHosts.add(appHost);
    for (const o of config.allowedOrigins) {
      const h = hostOf(o);
      if (h) allowedHosts.add(h);
    }
    if (!originHost || !allowedHosts.has(originHost)) {
      return next(new AppError(403, 'CSRF_ORIGIN', 'Request origin is not allowed.'));
    }
  }

  // 2. Double-submit cookie
  const headerToken = req.headers['x-csrf-token'];
  const cookieToken = req.cookies?.[CSRF_COOKIE];
  if (typeof headerToken !== 'string' || typeof cookieToken !== 'string' || !headerToken || !cookieToken) {
    return next(new AppError(403, 'CSRF_TOKEN', 'Security token missing. Refresh the page and try again.'));
  }
  if (!safeEqual(headerToken, cookieToken)) {
    return next(new AppError(403, 'CSRF_TOKEN', 'Security token mismatch. Refresh the page and try again.'));
  }

  // 3. Session-bound token
  if (req.auth && !safeEqual(headerToken, req.auth.session.csrfToken)) {
    return next(new AppError(403, 'CSRF_SESSION', 'Security token does not match the active session. Refresh the page and try again.'));
  }
  next();
}
