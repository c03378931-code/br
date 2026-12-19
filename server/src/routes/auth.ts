import { Router } from 'express';
import { z } from 'zod';
import QRCode from 'qrcode';
import { prisma } from '../lib/db.js';
import { config } from '../config.js';
import {
  decryptSecret,
  encryptSecret,
  getDummyHash,
  hashPassword,
  randomToken,
  sha256,
  verifyPassword,
} from '../lib/crypto.js';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from '../lib/totp.js';
import { AppError, badRequest, conflict, forbidden, unauthorized, unprocessable } from '../lib/errors.js';
import { liftExpiredSuspension } from '../services/suspensionService.js';
import { audit } from '../lib/audit.js';
import {
  ageFromDob,
  clientIp,
  countryName,
  firstParam,
  isValidCountryCode,
  parseBody,
  userAgentOf,
} from '../lib/helpers.js';
import { appLink, sendTemplate } from '../lib/mailer.js';
import { attachAuth, requireAuth } from '../middleware/auth.js';
import {
  CSRF_COOKIE,
  MFA_COOKIE,
  SESSION_COOKIE,
  clearSessionCookies,
  createSession,
  emailSchema,
  findValidToken,
  issueMfaChallenge,
  issueVerificationToken,
  passwordSchema,
  recoveryCodeHash,
} from '../services/authService.js';
import { getJurisdictionRule } from '../services/compliance.js';
import { ROLE_DEFINITIONS, ROLE_KEYS } from '../domain/constants.js';

export const authRouter = Router();

const honeypot = z.string().max(200).optional().default('');

function publicUser(user: {
  id: string;
  email: string;
  fullName: string;
  status: string;
  emailVerifiedAt: Date | null;
  mfaEnabled: boolean;
  createdAt: Date;
  role: { key: string; name: string; isStaff: boolean };
}) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    status: user.status,
    emailVerifiedAt: user.emailVerifiedAt,
    mfaEnabled: user.mfaEnabled,
    createdAt: user.createdAt,
    role: { key: user.role.key, name: user.role.name, isStaff: user.role.isStaff },
  };
}

// ---------------------------------------------------------------------------
// GET /api/auth/csrf — ensure the double-submit cookie exists
// ---------------------------------------------------------------------------
authRouter.get('/csrf', (req, res) => {
  res.json({ csrfToken: req.cookies?.[CSRF_COOKIE] ?? null });
});

// ---------------------------------------------------------------------------
// GET /api/auth/me
// ---------------------------------------------------------------------------
authRouter.get('/me', attachAuth, (req, res) => {
  if (!req.auth) {
    res.json({ user: null, permissions: [], csrfToken: req.cookies?.[CSRF_COOKIE] ?? null });
    return;
  }
  const { user } = req.auth;
  res.json({
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      status: user.status,
      emailVerifiedAt: user.emailVerifiedAt,
      mfaEnabled: user.mfaEnabled,
      role: {
      key: user.roleKey,
      name: ROLE_DEFINITIONS[user.roleKey as keyof typeof ROLE_DEFINITIONS]?.name ?? user.roleKey,
      isStaff: user.isStaff,
    },
    },
    permissions: [...req.auth.permissions],
    csrfToken: req.auth.session.csrfToken,
  });
});

// ---------------------------------------------------------------------------
// POST /api/auth/register (creators)
// ---------------------------------------------------------------------------
const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name.').max(120),
  email: emailSchema,
  password: passwordSchema,
  country: z.string().trim().toUpperCase().length(2, 'Select your country of residence.'),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter your date of birth.'),
  ageConfirmed: z.literal(true, { message: 'You must confirm you meet the minimum age requirement.' }),
  termsAccepted: z.literal(true, { message: 'You must agree to the Terms of Service and Privacy Policy.' }),
  website: honeypot,
});

authRouter.post('/register', async (req, res) => {
  const body = parseBody(registerSchema, req.body);
  if (body.website) throw badRequest('Registration could not be processed.');

  const dob = new Date(`${body.dateOfBirth}T00:00:00.000Z`);
  if (Number.isNaN(dob.getTime()) || dob.getTime() > Date.now()) {
    throw unprocessable('Please check the highlighted fields.', { dateOfBirth: 'Enter a valid date of birth.' });
  }
  const age = ageFromDob(dob);
  if (!isValidCountryCode(body.country)) {
    throw unprocessable('Please check the highlighted fields.', { country: 'Select a valid country of residence.' });
  }
  const rule = await getJurisdictionRule(body.country);
  if (age < rule.minCreatorAge) {
    throw unprocessable(`You must be at least ${rule.minCreatorAge} years old to register from ${countryName(body.country)}.`, {
      dateOfBirth: `Minimum age for ${countryName(body.country)} is ${rule.minCreatorAge}.`,
    });
  }
  if (!rule.creatorAllowed) {
    throw unprocessable('Creator registration is not available for this country under our current eligibility policy.', {
      country: 'Registration is not currently supported for this country.',
    });
  }

  const existing = await prisma.user.findUnique({ where: { email: body.email } });
  if (existing) {
    throw unprocessable('An account with this email address already exists.', { email: 'This email is already registered. Try signing in instead.' });
  }

  const creatorRole = await prisma.role.findUnique({ where: { key: ROLE_KEYS.CREATOR } });
  if (!creatorRole) throw new AppError(500, 'SETUP_INCOMPLETE', 'Platform roles have not been initialised.');

  const passwordHash = await hashPassword(body.password);
  const now = new Date();

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        email: body.email,
        fullName: body.fullName,
        passwordHash,
        roleId: creatorRole.id,
        status: 'ACTIVE',
        notificationPreference: { create: {} },
        creatorProfile: {
          create: {
            country: body.country,
            dateOfBirth: dob,
            timezone: 'UTC',
            preferredName: body.fullName.split(' ')[0],
            ageConfirmedAt: now,
          },
        },
      },
      include: { role: true },
    });
    const token = await issueVerificationToken(created.id, 'EMAIL_VERIFY', 24 * 60 * 60 * 1000, tx);
    return { created, token };
  });

  await audit(
    { actorId: user.created.id, actorRole: ROLE_KEYS.CREATOR, action: 'auth.register', entityType: 'User', entityId: user.created.id, metadata: { country: body.country }, req },
    prisma,
  );

  const verifyUrl = appLink(`/verify-email?token=${user.token}`);
  await sendTemplate(user.created.email, 'verify_email', 'Verify your BackerBridge email address', {
    heading: 'Confirm your email address',
    paragraphs: [
      `Hi ${user.created.fullName}, welcome to BackerBridge. Please confirm your email address to activate application submissions and account notifications.`,
      'This link expires in 24 hours. If you did not create this account you can safely ignore this email.',
    ],
    cta: { label: 'Verify Email Address', url: verifyUrl },
  });

  await createSession(user.created.id, res, { ip: clientIp(req), userAgent: userAgentOf(req) });
  res.status(201).json({ user: publicUser(user.created), verificationEmailSent: true });
});

// ---------------------------------------------------------------------------
// POST /api/auth/login
// ---------------------------------------------------------------------------
const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.').max(200),
  website: honeypot,
});

authRouter.post('/login', async (req, res) => {
  const body = parseBody(loginSchema, req.body);
  if (body.website) throw badRequest('Login could not be processed.');

  const user = await prisma.user.findUnique({ where: { email: body.email }, include: { role: true } });
  if (!user) {
    await verifyPassword(body.password, await getDummyHash());
    await audit({ action: 'auth.login_failed', entityType: 'Auth', metadata: { email: body.email, reason: 'unknown_account' }, req });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
    const mins = Math.max(1, Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60000));
    throw new AppError(423, 'ACCOUNT_LOCKED', `Too many failed sign-in attempts. Please try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
  }

  const ok = await verifyPassword(body.password, user.passwordHash);
  if (!ok) {
    const attempts = user.failedLoginAttempts + 1;
    const shouldLock = attempts >= config.loginLockThreshold;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: shouldLock ? 0 : attempts,
        lockedUntil: shouldLock ? new Date(Date.now() + config.loginLockMinutes * 60 * 1000) : null,
      },
    });
    await audit({ actorId: user.id, actorRole: user.role.key, action: 'auth.login_failed', entityType: 'Auth', metadata: { reason: 'bad_password' }, req });
    if (shouldLock) {
      throw new AppError(423, 'ACCOUNT_LOCKED', `Too many failed sign-in attempts. Your account is locked for ${config.loginLockMinutes} minutes.`);
    }
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  if (user.status === 'SUSPENDED') {
    const lifted = await liftExpiredSuspension(user.id);
    if (!lifted) {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended. If you believe this is a mistake, you can appeal the decision.');
    }
  }
  if (user.status === 'INVITED') {
    throw new AppError(403, 'INVITE_PENDING', 'Your staff invitation has not been accepted yet. Please use the link in your invitation email.');
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null },
  });

  if (user.mfaEnabled && user.mfaSecretEnc) {
    await issueMfaChallenge(user.id, res);
    await audit({ actorId: user.id, actorRole: user.role.key, action: 'auth.mfa_challenge', entityType: 'Auth', req });
    res.json({ mfaRequired: true });
    return;
  }

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await createSession(user.id, res, { ip: clientIp(req), userAgent: userAgentOf(req) });
  await audit({ actorId: user.id, actorRole: user.role.key, action: 'auth.login', entityType: 'User', entityId: user.id, req });
  res.json({ mfaRequired: false, user: publicUser(user) });
});

// ---------------------------------------------------------------------------
// POST /api/auth/mfa/verify — complete login with TOTP or recovery code
// ---------------------------------------------------------------------------
const mfaVerifySchema = z.object({ code: z.string().trim().min(6, 'Enter the 6-digit code.').max(20) });

authRouter.post('/mfa/verify', async (req, res) => {
  const body = parseBody(mfaVerifySchema, req.body);
  const raw = req.cookies?.[MFA_COOKIE];
  if (typeof raw !== 'string' || !raw) throw new AppError(401, 'MFA_CHALLENGE_INVALID', 'Your verification session has expired. Please sign in again.');

  const challenge = await prisma.mfaChallenge.findUnique({ where: { tokenHash: sha256(raw) }, include: { user: { include: { role: true } } } });
  if (!challenge || challenge.expiresAt.getTime() < Date.now() || challenge.user.status !== 'ACTIVE') {
    res.clearCookie(MFA_COOKIE);
    throw new AppError(401, 'MFA_CHALLENGE_INVALID', 'Your verification session has expired. Please sign in again.');
  }
  if (challenge.attempts >= 6) {
    await prisma.mfaChallenge.delete({ where: { id: challenge.id } });
    res.clearCookie(MFA_COOKIE);
    throw new AppError(429, 'MFA_TOO_MANY_ATTEMPTS', 'Too many incorrect codes. Please sign in again.');
  }

  const user = challenge.user;
  let verified = false;
  if (user.mfaSecretEnc) {
    try {
      verified = verifyTotp(decryptSecret(user.mfaSecretEnc), body.code);
    } catch {
      verified = false;
    }
  }

  if (!verified && user.mfaRecoveryCodeHashes) {
    // Recovery code login
    const normalized = normalizeRecoveryCode(body.code);
    const hashes: string[] = JSON.parse(user.mfaRecoveryCodeHashes || '[]');
    const candidate = recoveryCodeHash(normalized);
    const idx = hashes.indexOf(candidate);
    if (idx >= 0) {
      hashes.splice(idx, 1);
      await prisma.user.update({ where: { id: user.id }, data: { mfaRecoveryCodeHashes: JSON.stringify(hashes) } });
      verified = true;
      await audit({ actorId: user.id, actorRole: user.role.key, action: 'auth.mfa_recovery_used', entityType: 'User', entityId: user.id, req });
    }
  }

  if (!verified) {
    await prisma.mfaChallenge.update({ where: { id: challenge.id }, data: { attempts: { increment: 1 } } });
    await audit({ actorId: user.id, actorRole: user.role.key, action: 'auth.mfa_failed', entityType: 'Auth', req });
    throw new AppError(401, 'INVALID_MFA_CODE', 'That code is not valid. Check your authenticator app and try again.');
  }

  await prisma.$transaction([
    prisma.mfaChallenge.delete({ where: { id: challenge.id } }),
    prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
  ]);
  res.clearCookie(MFA_COOKIE);
  await createSession(user.id, res, { ip: clientIp(req), userAgent: userAgentOf(req) });
  await audit({ actorId: user.id, actorRole: user.role.key, action: 'auth.login', entityType: 'User', entityId: user.id, metadata: { mfa: true }, req });
  res.json({ mfaRequired: false, user: publicUser(user) });
});

// ---------------------------------------------------------------------------
// POST /api/auth/logout
// ---------------------------------------------------------------------------
authRouter.post('/logout', attachAuth, async (req, res) => {
  if (req.auth) {
    await prisma.session.deleteMany({ where: { id: req.auth.session.id } });
    await audit({ actorId: req.auth.user.id, actorRole: req.auth.user.roleKey, action: 'auth.logout', entityType: 'User', entityId: req.auth.user.id, req });
  }
  clearSessionCookies(res);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Email verification
// ---------------------------------------------------------------------------
authRouter.post('/verify-email', async (req, res) => {
  const body = parseBody(z.object({ token: z.string().min(10, 'Verification token is missing.') }), req.body);
  const record = await findValidToken(body.token, 'EMAIL_VERIFY');
  if (!record) throw badRequest('This verification link is invalid or has expired. Request a new one from your dashboard.', 'INVALID_TOKEN');
  const user = await prisma.user.findUnique({ where: { id: record.userId } });
  if (!user) throw badRequest('This verification link is invalid or has expired.', 'INVALID_TOKEN');
  await prisma.$transaction([
    prisma.verificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: user.emailVerifiedAt ?? new Date() } }),
  ]);
  await audit({ actorId: user.id, action: 'auth.email_verified', entityType: 'User', entityId: user.id, req });
  res.json({ ok: true, email: user.email });
});

authRouter.post('/resend-verification', attachAuth, requireAuth, async (req, res) => {
  if (req.auth!.user.emailVerifiedAt) throw badRequest('Your email address is already verified.', 'ALREADY_VERIFIED');
  const user = await prisma.user.findUnique({ where: { id: req.auth!.user.id } });
  if (!user) throw unauthorized();

  const recent = await prisma.verificationToken.findFirst({
    where: { userId: user.id, type: 'EMAIL_VERIFY', createdAt: { gt: new Date(Date.now() - 60 * 1000) } },
  });
  if (recent) throw new AppError(429, 'RESEND_COOLDOWN', 'Please wait a minute before requesting another verification email.');

  await prisma.verificationToken.updateMany({
    where: { userId: user.id, type: 'EMAIL_VERIFY', usedAt: null },
    data: { usedAt: new Date() },
  });
  const token = await issueVerificationToken(user.id, 'EMAIL_VERIFY', 24 * 60 * 60 * 1000);
  await sendTemplate(user.email, 'verify_email', 'Verify your BackerBridge email address', {
    heading: 'Confirm your email address',
    paragraphs: [
      `Hi ${user.fullName}, here is a new verification link for your BackerBridge account.`,
      'This link expires in 24 hours. If you did not request it you can ignore this email.',
    ],
    cta: { label: 'Verify Email Address', url: appLink(`/verify-email?token=${token}`) },
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------------------
authRouter.post('/forgot-password', async (req, res) => {
  const body = parseBody(z.object({ email: emailSchema, website: honeypot }), req.body);
  if (body.website) throw badRequest('Request could not be processed.');
  const user = await prisma.user.findUnique({ where: { email: body.email } });
  if (user && user.status === 'ACTIVE') {
    const recent = await prisma.verificationToken.findFirst({
      where: { userId: user.id, type: 'PASSWORD_RESET', createdAt: { gt: new Date(Date.now() - 60 * 1000) } },
    });
    if (!recent) {
      await prisma.verificationToken.updateMany({
        where: { userId: user.id, type: 'PASSWORD_RESET', usedAt: null },
        data: { usedAt: new Date() },
      });
      const token = await issueVerificationToken(user.id, 'PASSWORD_RESET', 60 * 60 * 1000);
      await sendTemplate(user.email, 'password_reset', 'Reset your BackerBridge password', {
        heading: 'Reset your password',
        paragraphs: [
          `We received a request to reset the password for your BackerBridge account (${user.email}).`,
          'Click the button below to choose a new password. This link expires in 1 hour and can only be used once. If you did not request a reset, no action is needed — your password remains unchanged.',
        ],
        cta: { label: 'Choose a New Password', url: appLink(`/reset-password?token=${token}`) },
      });
      await audit({ actorId: user.id, action: 'auth.password_reset_requested', entityType: 'User', entityId: user.id, req });
    }
  }
  // Always the same response — no account enumeration.
  res.json({ ok: true, message: 'If an account exists for that email address, a password reset link has been sent.' });
});

authRouter.post('/reset-password', async (req, res) => {
  const body = parseBody(z.object({ token: z.string().min(10, 'Reset token is missing.'), password: passwordSchema }), req.body);
  const record = await findValidToken(body.token, 'PASSWORD_RESET');
  if (!record) throw badRequest('This password reset link is invalid or has expired. Please request a new one.', 'INVALID_TOKEN');
  const user = await prisma.user.findUnique({ where: { id: record.userId }, include: { role: true } });
  if (!user || user.status !== 'ACTIVE') throw badRequest('This password reset link is invalid or has expired.', 'INVALID_TOKEN');

  const passwordHash = await hashPassword(body.password);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
    }),
    prisma.verificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    prisma.session.deleteMany({ where: { userId: user.id } }),
  ]);
  await audit({ actorId: user.id, actorRole: user.role.key, action: 'auth.password_reset', entityType: 'User', entityId: user.id, req });
  await sendTemplate(user.email, 'password_changed', 'Your BackerBridge password was changed', {
    heading: 'Your password has been changed',
    paragraphs: [
      'Your BackerBridge password was successfully reset and all existing sessions were signed out.',
      'If you did not make this change, contact BackerBridge support immediately.',
    ],
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Change password (authenticated)
// ---------------------------------------------------------------------------
authRouter.post('/change-password', attachAuth, requireAuth, async (req, res) => {
  const body = parseBody(
    z.object({ currentPassword: z.string().min(1, 'Enter your current password.'), newPassword: passwordSchema }),
    req.body,
  );
  const user = await prisma.user.findUnique({ where: { id: req.auth!.user.id } });
  if (!user) throw unauthorized();
  if (!(await verifyPassword(body.currentPassword, user.passwordHash))) {
    throw unprocessable('Your current password is incorrect.', { currentPassword: 'Incorrect password.' });
  }
  if (await verifyPassword(body.newPassword, user.passwordHash)) {
    throw unprocessable('Choose a password you have not used here before.', { newPassword: 'New password must be different from your current password.' });
  }
  const passwordHash = await hashPassword(body.newPassword);
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
    prisma.session.deleteMany({ where: { userId: user.id, id: { not: req.auth!.session.id } } }),
  ]);
  await audit({ action: 'auth.password_changed', entityType: 'User', entityId: user.id, req });
  await sendTemplate(user.email, 'password_changed', 'Your BackerBridge password was changed', {
    heading: 'Your password has been changed',
    paragraphs: ['Your BackerBridge password was changed and other sessions were signed out.', 'If you did not make this change, contact BackerBridge support immediately.'],
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Staff invitation acceptance
// ---------------------------------------------------------------------------
authRouter.get('/invite/:token', async (req, res) => {
  const token = firstParam(req.params.token) ?? '';
  const record = await findValidToken(token, 'STAFF_INVITE');
  if (!record) throw new AppError(410, 'INVITE_INVALID', 'This invitation link is invalid or has expired. Ask a Super Administrator to send a new invitation.');
  const user = await prisma.user.findUnique({ where: { id: record.userId }, include: { role: true } });
  if (!user || user.status !== 'INVITED') throw new AppError(410, 'INVITE_INVALID', 'This invitation has already been used.');
  res.json({ fullName: user.fullName, email: user.email, roleName: user.role.name });
});

authRouter.post('/accept-invite', async (req, res) => {
  const body = parseBody(z.object({ token: z.string().min(10), password: passwordSchema }), req.body);
  const record = await findValidToken(body.token, 'STAFF_INVITE');
  if (!record) throw new AppError(410, 'INVITE_INVALID', 'This invitation link is invalid or has expired.');
  const user = await prisma.user.findUnique({ where: { id: record.userId }, include: { role: true } });
  if (!user || user.status !== 'INVITED') throw new AppError(410, 'INVITE_INVALID', 'This invitation has already been used.');

  const passwordHash = await hashPassword(body.password);
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, status: 'ACTIVE', emailVerifiedAt: now, notificationPreference: { upsert: { create: {}, update: {} } } },
    }),
    prisma.verificationToken.update({ where: { id: record.id }, data: { usedAt: now } }),
  ]);
  await audit({ actorId: user.id, actorRole: user.role.key, action: 'staff.invite_accepted', entityType: 'User', entityId: user.id, req });
  await createSession(user.id, res, { ip: clientIp(req), userAgent: userAgentOf(req) });
  res.json({ user: publicUser({ ...user, status: 'ACTIVE', emailVerifiedAt: now }), mfaSetupRequired: !user.mfaEnabled });
});

// ---------------------------------------------------------------------------
// Multi-factor authentication (TOTP) setup for authenticated users
// ---------------------------------------------------------------------------
authRouter.post('/mfa/setup', attachAuth, requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.auth!.user.id } });
  if (!user) throw unauthorized();
  if (user.mfaEnabled) throw conflict('Two-factor authentication is already enabled on this account.', 'MFA_ALREADY_ENABLED');

  const secret = generateTotpSecret();
  await prisma.user.update({ where: { id: user.id }, data: { mfaPendingSecretEnc: encryptSecret(secret) } });
  const url = otpauthUrl(user.email, secret, config.mfaIssuer);
  const qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 240, color: { dark: '#0B1120', light: '#FFFFFF' } });
  res.json({ secret, otpauthUrl: url, qrDataUrl });
});

authRouter.post('/mfa/enable', attachAuth, requireAuth, async (req, res) => {
  const body = parseBody(z.object({ code: z.string().trim().min(6, 'Enter the 6-digit code from your authenticator app.').max(10) }), req.body);
  const user = await prisma.user.findUnique({ where: { id: req.auth!.user.id } });
  if (!user) throw unauthorized();
  if (user.mfaEnabled) throw conflict('Two-factor authentication is already enabled.', 'MFA_ALREADY_ENABLED');
  if (!user.mfaPendingSecretEnc) throw badRequest('Start two-factor setup again — no pending setup was found.', 'MFA_SETUP_MISSING');

  const secret = decryptSecret(user.mfaPendingSecretEnc);
  if (!verifyTotp(secret, body.code)) {
    throw unprocessable('That code is not valid. Make sure your device clock is accurate and try again.', { code: 'Invalid authenticator code.' });
  }
  const recoveryCodes = generateRecoveryCodes(8);
  const hashes = recoveryCodes.map((c) => recoveryCodeHash(normalizeRecoveryCode(c)));
  await prisma.user.update({
    where: { id: user.id },
    data: {
      mfaEnabled: true,
      mfaSecretEnc: user.mfaPendingSecretEnc,
      mfaPendingSecretEnc: null,
      mfaRecoveryCodeHashes: JSON.stringify(hashes),
    },
  });
  await audit({ action: 'auth.mfa_enabled', entityType: 'User', entityId: user.id, req });
  res.json({ ok: true, recoveryCodes });
});

authRouter.post('/mfa/disable', attachAuth, requireAuth, async (req, res) => {
  if (req.auth!.user.isStaff) {
    throw forbidden('Two-factor authentication is mandatory for staff accounts and cannot be disabled.', 'MFA_REQUIRED_FOR_STAFF');
  }
  const body = parseBody(z.object({ password: z.string().min(1, 'Enter your password.'), code: z.string().trim().min(6, 'Enter your current authenticator code.') }), req.body);
  const user = await prisma.user.findUnique({ where: { id: req.auth!.user.id } });
  if (!user) throw unauthorized();
  if (!user.mfaEnabled || !user.mfaSecretEnc) throw badRequest('Two-factor authentication is not enabled.', 'MFA_NOT_ENABLED');
  if (!(await verifyPassword(body.password, user.passwordHash))) {
    throw unprocessable('Your password is incorrect.', { password: 'Incorrect password.' });
  }
  if (!verifyTotp(decryptSecret(user.mfaSecretEnc), body.code)) {
    throw unprocessable('That authenticator code is not valid.', { code: 'Invalid authenticator code.' });
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { mfaEnabled: false, mfaSecretEnc: null, mfaPendingSecretEnc: null, mfaRecoveryCodeHashes: null },
  });
  await audit({ action: 'auth.mfa_disabled', entityType: 'User', entityId: user.id, req });
  res.json({ ok: true });
});

