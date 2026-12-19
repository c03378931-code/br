import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/db.js';
import { sha256 } from '../lib/crypto.js';
import { AppError, forbidden, unauthorized } from '../lib/errors.js';
import { SESSION_COOKIE } from '../services/authService.js';
import { addDays } from '../lib/helpers.js';
import { config } from '../config.js';
import { liftExpiredSuspension } from '../services/suspensionService.js';

interface PermCacheEntry {
  permissions: Set<string>;
  isStaff: boolean;
  expires: number;
}
const permCache = new Map<string, PermCacheEntry>();

export function invalidatePermissionCache(roleId?: string): void {
  if (roleId) permCache.delete(roleId);
  else permCache.clear();
}

async function loadRolePermissions(roleId: string): Promise<PermCacheEntry> {
  const cached = permCache.get(roleId);
  if (cached && cached.expires > Date.now()) return cached;
  const role = await prisma.role.findUnique({
    where: { id: roleId },
    select: { isStaff: true, permissions: { select: { permission: { select: { key: true } } } } },
  });
  const entry: PermCacheEntry = {
    permissions: new Set(role?.permissions.map((p) => p.permission.key) ?? []),
    isStaff: role?.isStaff ?? false,
    expires: Date.now() + 15_000,
  };
  permCache.set(roleId, entry);
  return entry;
}

/** Resolve the session cookie into req.auth. Never trusts client-supplied identity. */
export async function attachAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const raw = req.cookies?.[SESSION_COOKIE];
  if (typeof raw !== 'string' || raw.length < 20) return next();

  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(raw) },
    include: { user: { include: { role: true } } },
  });
  if (!session) return next();
  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return next();
  }
  const user = session.user;
  if (!user) return next();
  if (user.status === 'SUSPENDED') {
    // Temporary suspensions end automatically; permanent ones (or unexpired ones) block access.
    const lifted = await liftExpiredSuspension(user.id);
    if (!lifted) return next();
  } else if (user.status !== 'ACTIVE') {
    return next();
  }

  const roleInfo = await loadRolePermissions(user.roleId);

  // Sliding session: refresh activity/expiry at most once every 5 minutes.
  if (Date.now() - session.lastSeenAt.getTime() > 5 * 60 * 1000) {
    await prisma.session
      .update({
        where: { id: session.id },
        data: { lastSeenAt: new Date(), expiresAt: addDays(new Date(), config.sessionTtlDays) },
      })
      .catch(() => undefined);
  }

  req.auth = {
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      roleId: user.roleId,
      roleKey: user.role.key,
      isStaff: roleInfo.isStaff,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt,
      mfaEnabled: user.mfaEnabled,
    },
    session: { id: session.id, csrfToken: session.csrfToken, expiresAt: session.expiresAt },
    permissions: roleInfo.permissions,
  };
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) return next(unauthorized());
  next();
}

export function requireCreator(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) return next(unauthorized());
  if (req.auth.user.isStaff || req.auth.user.roleKey !== 'CREATOR') {
    return next(forbidden('This area is only available to creator accounts.', 'CREATOR_ONLY'));
  }
  next();
}

/** Staff role required. Staff without MFA enrolled are blocked from staff APIs. */
export function requireStaff(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) return next(unauthorized());
  if (!req.auth.user.isStaff) return next(forbidden('Staff access required.', 'STAFF_ONLY'));
  if (!req.auth.user.mfaEnabled) {
    return next(new AppError(403, 'MFA_SETUP_REQUIRED', 'Multi-factor authentication must be enabled before accessing staff tools.'));
  }
  next();
}

export function requirePermission(permission: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) return next(unauthorized());
    if (!req.auth.user.isStaff) return next(forbidden('Staff access required.', 'STAFF_ONLY'));
    // SUPER_ADMIN implicitly has every permission (also seeded as explicit rows).
    if (req.auth.user.roleKey !== 'SUPER_ADMIN' && !req.auth.permissions.has(permission)) {
      return next(forbidden(`Missing permission: ${permission}`, 'MISSING_PERMISSION'));
    }
    next();
  };
}

export function requireVerifiedEmail(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) return next(unauthorized());
  if (!req.auth.user.emailVerifiedAt) {
    return next(new AppError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email address to continue.'));
  }
  next();
}
