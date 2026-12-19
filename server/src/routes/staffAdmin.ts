import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/db.js';
import { AppError, badRequest, conflict, forbidden, notFound, unprocessable } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import {
  ciContains,
  countryName,
  firstParam,
  isValidCountryCode,
  pageArgs,
  paged,
  parseBody,
  parseQuery,
  paginationSchema,
} from '../lib/helpers.js';
import { randomToken } from '../lib/crypto.js';
import { hashPassword } from '../lib/crypto.js';
import { appLink, sendTemplate } from '../lib/mailer.js';
import { requirePermission, invalidatePermissionCache } from '../middleware/auth.js';
import { ROLE_KEYS, PARTNERSHIP_VISIBLE_STAGES, STAGE_LABELS, type OpportunityStage, type RoleKey } from '../domain/constants.js';
import { issueVerificationToken } from '../services/authService.js';
import { seedJurisdictionRules } from '../services/bootstrap.js';
import { notifyUser } from '../lib/notify.js';
import { liftSuspension, reviewSuspensionAppeal, suspendAccount } from '../services/suspensionService.js';

export const staffAdminRouter = Router();

const STAFF_ROLES = ['SUPER_ADMIN', 'ADMINISTRATOR', 'APPLICATION_REVIEWER', 'PARTNERSHIP_MANAGER'] as const;

// ---------------------------------------------------------------------------
// Staff accounts & roles (staff.manage)
// ---------------------------------------------------------------------------
staffAdminRouter.get('/roles', requirePermission('staff.manage'), async (_req, res) => {
  const roles = await prisma.role.findMany({
    orderBy: { createdAt: 'asc' },
    include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } },
  });
  res.json({
    items: roles.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      isStaff: r.isStaff,
      userCount: r._count.users,
      permissions: r.permissions.map((p) => ({ key: p.permission.key, description: p.permission.description })).sort((a, b) => a.key.localeCompare(b.key)),
    })),
  });
});

staffAdminRouter.get('/roles/:roleKey/users', requirePermission('staff.manage'), async (req, res) => {
  const roleKey = firstParam(req.params.roleKey) ?? '';
  const q = parseQuery(z.object({ q: z.string().trim().max(120).optional() }), req.query);
  const role = await prisma.role.findUnique({
    where: { key: roleKey },
    select: { key: true, name: true, isStaff: true },
  });
  if (!role) throw notFound('Role not found.');

  const search = q.q?.trim();
  const users = await prisma.user.findMany({
    where: {
      role: { key: roleKey },
      ...(search ? { OR: [{ fullName: { contains: search } }, { email: { contains: search } }] } : {}),
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      status: true,
      mfaEnabled: true,
      lastLoginAt: true,
      creatorProfile: { select: { id: true } },
    },
    orderBy: [{ status: 'asc' }, { fullName: 'asc' }],
    take: 100,
  });

  const items = await Promise.all(users.map(async (u) => {
    const partnershipWhere: Prisma.SponsorshipOpportunityWhereInput = {
      stage: { in: PARTNERSHIP_VISIBLE_STAGES },
      ...(role.isStaff
        ? { assignedToId: u.id }
        : u.creatorProfile
          ? { creatorProfileId: u.creatorProfile.id }
          : { id: '__none__' }),
    };
    const [partnershipCount, stageRows] = await Promise.all([
      prisma.sponsorshipOpportunity.count({ where: partnershipWhere }),
      prisma.sponsorshipOpportunity.findMany({ where: partnershipWhere, select: { stage: true }, distinct: ['stage'] }),
    ]);
    return {
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      status: u.status,
      mfaEnabled: u.mfaEnabled,
      lastLoginAt: u.lastLoginAt,
      partnershipCount,
      hasPartnerships: partnershipCount > 0,
      partnershipStages: stageRows.map((row) => STAGE_LABELS[row.stage as OpportunityStage] ?? row.stage),
    };
  }));

  res.json({ role: { key: role.key, name: role.name, isStaff: role.isStaff }, items, truncated: users.length === 100 });
});

staffAdminRouter.get('/staff', requirePermission('staff.manage'), async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { role: { isStaff: true } },
    orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      fullName: true,
      email: true,
      status: true,
      mfaEnabled: true,
      lastLoginAt: true,
      createdAt: true,
      role: { select: { key: true, name: true } },
    },
  });
  const invitations = await prisma.verificationToken.findMany({
    where: { type: 'STAFF_INVITE', usedAt: null, expiresAt: { gt: new Date() }, user: { status: 'INVITED' } },
    select: { userId: true, expiresAt: true },
  });
  const inviteMap = new Map(invitations.map((i) => [i.userId, i.expiresAt]));
  res.json({
    items: users.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      status: u.status,
      mfaEnabled: u.mfaEnabled,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
      roleKey: u.role.key,
      roleName: u.role.name,
      inviteExpiresAt: inviteMap.get(u.id) ?? null,
    })),
  });
});

staffAdminRouter.post('/staff/invite', requirePermission('staff.manage'), async (req, res) => {
  const body = parseBody(
    z.object({
      fullName: z.string().trim().min(2, 'Enter the staff member’s full name.').max(120),
      email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Enter a valid email address.'),
      roleKey: z.enum(STAFF_ROLES),
    }),
    req.body,
  );
  if (body.roleKey === 'SUPER_ADMIN' && req.auth!.user.roleKey !== 'SUPER_ADMIN') {
    throw forbidden('Only a Super Administrator can invite another Super Administrator.');
  }
  const existing = await prisma.user.findUnique({ where: { email: body.email } });
  if (existing) {
    throw unprocessable('An account with this email already exists.', { email: 'This email is already registered.' });
  }
  const role = await prisma.role.findUnique({ where: { key: body.roleKey } });
  if (!role || !role.isStaff) throw badRequest('Invalid staff role.');

  // Unusable random password until the invitation is accepted.
  const placeholder = await hashPassword(randomToken(32));
  const { user, token } = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        email: body.email,
        fullName: body.fullName,
        passwordHash: placeholder,
        roleId: role.id,
        status: 'INVITED',
        notificationPreference: { create: {} },
      },
    });
    const inviteToken = await issueVerificationToken(created.id, 'STAFF_INVITE', 72 * 60 * 60 * 1000, tx);
    return { user: created, token: inviteToken };
  });

  await audit({ action: 'staff.invited', entityType: 'User', entityId: user.id, metadata: { email: user.email, roleKey: body.roleKey }, req });
  await sendTemplate(user.email, 'staff_invite', `You're invited to join BackerBridge as ${role.name}`, {
    heading: `Welcome to the BackerBridge team, ${user.fullName}`,
    paragraphs: [
      `${req.auth!.user.fullName} has invited you to join BackerBridge as ${role.name}.`,
      'Accept your invitation to set your password. You will then be required to set up two-factor authentication before accessing staff tools.',
      'This invitation link expires in 72 hours and can only be used once.',
    ],
    panel: { label: 'Invitation', lines: [`Role: ${role.name}`, `Sign-in email: ${user.email}`] },
    cta: { label: 'Accept Invitation', url: appLink(`/staff-invite?token=${token}`) },
    footnote: 'If you were not expecting this invitation, you can ignore this email.',
  });
  res.status(201).json({ id: user.id, email: user.email, roleKey: role.key, roleName: role.name });
});

staffAdminRouter.post('/staff/:id/resend-invite', requirePermission('staff.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const user = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!user || !user.role.isStaff) throw notFound('Staff member not found.');
  if (user.status !== 'INVITED') throw conflict('This staff member has already accepted their invitation.', 'ALREADY_ACTIVE');
  if (user.role.key === 'SUPER_ADMIN' && req.auth!.user.roleKey !== 'SUPER_ADMIN') {
    throw new AppError(403, 'FORBIDDEN', 'Only a Super Administrator can manage another Super Administrator.');
  }
  await prisma.verificationToken.updateMany({ where: { userId: user.id, type: 'STAFF_INVITE', usedAt: null }, data: { usedAt: new Date() } });
  const token = await issueVerificationToken(user.id, 'STAFF_INVITE', 72 * 60 * 60 * 1000);
  await sendTemplate(user.email, 'staff_invite', `You're invited to join BackerBridge as ${user.role.name}`, {
    heading: `Welcome to the BackerBridge team, ${user.fullName}`,
    paragraphs: [
      `${req.auth!.user.fullName} has sent you a new invitation to join BackerBridge as ${user.role.name}.`,
      'Accept your invitation to set your password. You will then be required to set up two-factor authentication before accessing staff tools.',
      'This invitation link expires in 72 hours and can only be used once.',
    ],
    panel: { label: 'Invitation', lines: [`Role: ${user.role.name}`, `Sign-in email: ${user.email}`] },
    cta: { label: 'Accept Invitation', url: appLink(`/staff-invite?token=${token}`) },
  });
  await audit({ action: 'staff.invite_resent', entityType: 'User', entityId: user.id, req });
  res.json({ ok: true });
});

staffAdminRouter.patch('/staff/:id', requirePermission('staff.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const body = parseBody(
    z.object({
      roleKey: z.enum(STAFF_ROLES).optional(),
      status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
      note: z.string().trim().max(500).optional().default(''),
    }),
    req.body,
  );
  const target = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!target || !target.role.isStaff) throw notFound('Staff member not found.');
  if (target.id === req.auth!.user.id && (body.roleKey || body.status === 'SUSPENDED')) {
    throw conflict('You cannot change your own role or suspend your own account.', 'SELF_MODIFICATION');
  }
  if (target.role.key === 'SUPER_ADMIN' && req.auth!.user.roleKey !== 'SUPER_ADMIN') {
    throw new AppError(403, 'FORBIDDEN', 'Only a Super Administrator can manage another Super Administrator.');
  }
  if (body.roleKey === 'SUPER_ADMIN' && req.auth!.user.roleKey !== 'SUPER_ADMIN') {
    throw new AppError(403, 'FORBIDDEN', 'Only a Super Administrator can grant the Super Administrator role.');
  }
  if (target.status === 'INVITED') {
    throw conflict('This invitation has not been accepted yet. Resend or wait for the invitation to be accepted.', 'INVITE_PENDING');
  }

  // Protect against removing the last active Super Administrator.
  const removingSuper =
    (body.roleKey && target.role.key === 'SUPER_ADMIN' && body.roleKey !== 'SUPER_ADMIN') ||
    (body.status === 'SUSPENDED' && target.role.key === 'SUPER_ADMIN');
  if (removingSuper) {
    const otherSupers = await prisma.user.count({
      where: { id: { not: target.id }, status: 'ACTIVE', role: { key: 'SUPER_ADMIN' } },
    });
    if (otherSupers === 0) {
      throw conflict('BackerBridge must keep at least one active Super Administrator.', 'LAST_SUPER_ADMIN');
    }
  }

  const data: import('@prisma/client').Prisma.UserUpdateInput = {};
  let newRole: { id: string; key: string; name: string } | null = null;
  if (body.roleKey && body.roleKey !== target.role.key) {
    const role = await prisma.role.findUnique({ where: { key: body.roleKey } });
    if (!role || !role.isStaff) throw badRequest('Invalid staff role.');
    data.role = { connect: { id: role.id } };
    newRole = { id: role.id, key: role.key, name: role.name };
  }
  if (body.status && body.status !== target.status) {
    data.status = body.status;
  }
  if (Object.keys(data).length === 0) throw badRequest('Nothing to update.');

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data });
    if (body.status === 'SUSPENDED' || newRole) {
      await tx.session.deleteMany({ where: { userId: target.id } });
      await tx.mfaChallenge.deleteMany({ where: { userId: target.id } });
    }
  });
  if (newRole) invalidatePermissionCache(newRole.id);
  invalidatePermissionCache(target.roleId);
  await audit({
    action: 'staff.updated',
    entityType: 'User',
    entityId: target.id,
    metadata: { roleFrom: target.role.key, roleTo: newRole?.key ?? target.role.key, statusFrom: target.status, statusTo: body.status ?? target.status, note: body.note || null },
    req,
  });
  res.json({ ok: true });
});

staffAdminRouter.post('/staff/:id/reset-mfa', requirePermission('staff.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const target = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!target || !target.role.isStaff) throw notFound('Staff member not found.');
  if (target.id === req.auth!.user.id) throw conflict('You cannot reset your own two-factor authentication. Contact another Super Administrator.', 'SELF_MODIFICATION');
  if (target.role.key === 'SUPER_ADMIN' && req.auth!.user.roleKey !== 'SUPER_ADMIN') {
    throw new AppError(403, 'FORBIDDEN', 'Only a Super Administrator can manage another Super Administrator.');
  }
  await prisma.$transaction([
    prisma.user.update({
      where: { id: target.id },
      data: { mfaEnabled: false, mfaSecretEnc: null, mfaPendingSecretEnc: null, mfaRecoveryCodeHashes: null },
    }),
    prisma.session.deleteMany({ where: { userId: target.id } }),
    prisma.mfaChallenge.deleteMany({ where: { userId: target.id } }),
  ]);
  await audit({ action: 'staff.mfa_reset', entityType: 'User', entityId: target.id, req });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// All user accounts: suspend / reactivate (users.manage)
// ---------------------------------------------------------------------------
staffAdminRouter.get('/users', requirePermission('users.manage'), async (req, res) => {
  const q = parseQuery(
    paginationSchema.extend({
      q: z.string().trim().max(120).optional(),
      status: z.enum(['ACTIVE', 'SUSPENDED', 'INVITED']).optional(),
    }),
    req.query,
  );
  const where: import('@prisma/client').Prisma.UserWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.q ? { OR: [{ fullName: { contains: q.q } }, { email: { contains: q.q } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: {
        id: true,
        fullName: true,
        email: true,
        status: true,
        role: { select: { key: true, name: true, isStaff: true } },
        createdAt: true,
        lastLoginAt: true,
        creatorProfile: { select: { country: true } },
        suspensions: { where: { liftedAt: null }, take: 1, orderBy: { createdAt: 'desc' as const }, select: { id: true, reason: true, permanent: true, suspendedUntil: true, appealStatus: true } },
        _count: { select: { sessions: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.user.count({ where }),
  ]);
  res.json(
    paged(
      rows.map((u) => ({
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        status: u.status,
        roleKey: u.role.key,
        roleName: u.role.name,
        isStaff: u.role.isStaff,
        country: u.creatorProfile?.country ?? null,
        activeSessions: u._count.sessions,
        suspension: u.suspensions[0]
          ? {
              id: u.suspensions[0].id,
              reason: u.suspensions[0].reason,
              permanent: u.suspensions[0].permanent,
              suspendedUntil: u.suspensions[0].suspendedUntil,
              appealStatus: u.suspensions[0].appealStatus,
            }
          : null,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
      })),
      total,
      q.page,
      q.pageSize,
    ),
  );
});

staffAdminRouter.patch('/users/:id/status', requirePermission('users.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const body = parseBody(
    z.object({
      status: z.enum(['ACTIVE', 'SUSPENDED']),
      reason: z.string().trim().max(500).optional().default(''),
      permanent: z.boolean().optional().default(true),
      suspendedUntil: z.coerce.date().optional(),
    }),
    req.body,
  );
  if (id === req.auth!.user.id) throw conflict('You cannot change your own account status.', 'SELF_STATUS_CHANGE');
  const target = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!target) throw notFound('Account not found.');
  if (target.status === 'INVITED') {
    throw conflict('Invited accounts must accept or lose their invitation before they can be suspended.', 'ACCOUNT_INVITED');
  }
  if (body.status === 'SUSPENDED' && target.role.key === 'SUPER_ADMIN') {
    const activeSupers = await prisma.user.count({ where: { status: 'ACTIVE', role: { key: 'SUPER_ADMIN' } } });
    if (activeSupers <= 1) throw conflict('The last active Super Administrator cannot be suspended.', 'LAST_SUPER_ADMIN');
    if (req.auth!.user.roleKey !== 'SUPER_ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Only a Super Administrator can manage another Super Administrator.');
    }
  }

  if (body.status === 'SUSPENDED') {
    if (body.reason.trim().length < 5) {
      throw unprocessable('Explain why the account is being suspended.', { reason: 'Enter at least 5 characters.' });
    }
    if (!body.permanent && !body.suspendedUntil) {
      throw unprocessable('Choose when the suspension ends, or make it permanent.', { suspendedUntil: 'Choose an end date.' });
    }
    await suspendAccount(
      id,
      { reason: body.reason.trim(), permanent: body.permanent, suspendedUntil: body.suspendedUntil ?? null },
      req.auth!.user.id,
    );
  } else {
    await liftSuspension(id, req.auth!.user.id);
  }

  await audit({
    action: body.status === 'SUSPENDED' ? 'user.suspended' : 'user.reactivated',
    entityType: 'User',
    entityId: id,
    metadata: {
      email: target.email,
      roleKey: target.role.key,
      reason: body.reason || null,
      permanent: body.status === 'SUSPENDED' ? body.permanent : null,
      suspendedUntil: body.status === 'SUSPENDED' && !body.permanent ? body.suspendedUntil?.toISOString() ?? null : null,
    },
    req,
  });
  res.json({ ok: true, status: body.status });
});

staffAdminRouter.get('/suspensions', requirePermission('users.manage'), async (req, res) => {
  const q = parseQuery(
    paginationSchema.extend({
      appealStatus: z.enum(['NONE', 'PENDING', 'APPROVED', 'DENIED']).optional(),
      active: z.enum(['true', 'false']).optional(),
    }),
    req.query,
  );
  const where: import('@prisma/client').Prisma.AccountSuspensionWhereInput = {
    ...(q.appealStatus ? { appealStatus: q.appealStatus } : {}),
    ...(q.active === 'true' ? { liftedAt: null } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.accountSuspension.findMany({
      where,
      include: {
        user: { select: { id: true, fullName: true, email: true, status: true, suspendedUntil: true, role: { select: { key: true, name: true } } } },
        suspendedBy: { select: { fullName: true } },
      },
      orderBy: [{ appealStatus: 'asc' }, { createdAt: 'desc' }],
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.accountSuspension.count({ where }),
  ]);
  res.json(
    paged(
      rows.map((s) => ({
        id: s.id,
        reason: s.reason,
        permanent: s.permanent,
        suspendedUntil: s.suspendedUntil,
        liftedAt: s.liftedAt,
        appealStatus: s.appealStatus,
        appealMessage: s.appealMessage,
        appealCreatedAt: s.appealCreatedAt,
        appealReviewNote: s.appealReviewNote,
        appealReviewedAt: s.appealReviewedAt,
        createdAt: s.createdAt,
        suspendedBy: s.suspendedBy?.fullName ?? null,
        user: {
          id: s.user.id,
          fullName: s.user.fullName,
          email: s.user.email,
          status: s.user.status,
          roleKey: s.user.role.key,
          roleName: s.user.role.name,
        },
      })),
      total,
      q.page,
      q.pageSize,
    ),
  );
});

staffAdminRouter.post('/suspensions/:id/review', requirePermission('users.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const body = parseBody(
    z.object({
      decision: z.enum(['APPROVE', 'DENY']),
      note: z.string().trim().max(1000).optional().default(''),
    }),
    req.body,
  );
  const result = await reviewSuspensionAppeal(id, body.decision, body.note, req.auth!.user.id);
  await audit({
    action: body.decision === 'APPROVE' ? 'suspension_appeal.approved' : 'suspension_appeal.denied',
    entityType: 'AccountSuspension',
    entityId: id,
    metadata: { note: body.note || null },
    req,
  });
  res.json({ ok: true, ...result });
});

// ---------------------------------------------------------------------------
// Jurisdiction compliance rules (settings.manage)
// ---------------------------------------------------------------------------
staffAdminRouter.get('/jurisdictions', requirePermission('settings.manage'), async (req, res) => {
  await seedJurisdictionRules(prisma);
  const q = parseQuery(
    paginationSchema.extend({
      q: z.string().trim().max(120).optional(),
      filter: z.enum(['all', 'restricted', 'age21', 'creator_restricted', 'partner_restricted']).default('all'),
    }),
    req.query,
  );
  const where: import('@prisma/client').Prisma.JurisdictionRuleWhereInput = {};
  if (q.q) {
    const upper = q.q.toUpperCase();
    where.OR = [
      { code: upper },
      { name: ciContains(q.q) },
    ];
  }
  if (q.filter === 'restricted') where.AND = [{ OR: [{ creatorAllowed: false }, { partnerOperationsAllowed: false }] }];
  if (q.filter === 'age21') where.minCreatorAge = { gte: 21 };
  if (q.filter === 'creator_restricted') where.creatorAllowed = false;
  if (q.filter === 'partner_restricted') where.partnerOperationsAllowed = false;

  const [rows, total, counts] = await Promise.all([
    prisma.jurisdictionRule.findMany({
      where,
      orderBy: [{ code: 'asc' }],
      ...pageArgs(q.page, q.pageSize),
      include: { updatedBy: { select: { fullName: true } } },
    }),
    prisma.jurisdictionRule.count({ where }),
    prisma.jurisdictionRule.groupBy({ by: ['creatorAllowed'], _count: { _all: true } }),
  ]);
  const restrictedCount = await prisma.jurisdictionRule.count({ where: { OR: [{ creatorAllowed: false }, { partnerOperationsAllowed: false }] } });
  const age21Count = await prisma.jurisdictionRule.count({ where: { minCreatorAge: { gte: 21 } } });
  res.json({
    ...paged(
      rows.map((r) => ({
        code: r.code,
        name: r.name,
        creatorAllowed: r.creatorAllowed,
        partnerOperationsAllowed: r.partnerOperationsAllowed,
        minCreatorAge: r.minCreatorAge,
        notes: r.notes,
        updatedAt: r.updatedAt,
        updatedBy: r.updatedBy?.fullName ?? null,
      })),
      total,
      q.page,
      q.pageSize,
    ),
    summary: {
      total: counts.reduce((s, c) => s + c._count._all, 0),
      restricted: restrictedCount,
      age21: age21Count,
    },
  });
});

staffAdminRouter.patch('/jurisdictions/:code', requirePermission('settings.manage'), async (req, res) => {
  const code = (firstParam(req.params.code) ?? '').toUpperCase();
  if (!isValidCountryCode(code)) throw notFound('Jurisdiction not found.');
  await seedJurisdictionRules(prisma);
  const before = await prisma.jurisdictionRule.findUnique({ where: { code } });
  if (!before) throw notFound('Jurisdiction not found.');
  const body = parseBody(
    z.object({
      creatorAllowed: z.boolean(),
      partnerOperationsAllowed: z.boolean(),
      minCreatorAge: z.coerce.number().int().min(18, 'Minimum creator age cannot be below 18.').max(25, 'Minimum creator age cannot exceed 25.'),
      notes: z.string().trim().max(1000).optional().default(''),
    }),
    req.body,
  );
  const updated = await prisma.jurisdictionRule.update({
    where: { code },
    data: {
      creatorAllowed: body.creatorAllowed,
      partnerOperationsAllowed: body.partnerOperationsAllowed,
      minCreatorAge: body.minCreatorAge,
      notes: body.notes || null,
      updatedById: req.auth!.user.id,
    },
    include: { updatedBy: { select: { fullName: true } } },
  });
  await audit({
    action: 'settings.jurisdiction_updated',
    entityType: 'JurisdictionRule',
    entityId: code,
    metadata: {
      before: { creatorAllowed: before.creatorAllowed, partnerOperationsAllowed: before.partnerOperationsAllowed, minCreatorAge: before.minCreatorAge, notes: before.notes },
      after: { creatorAllowed: body.creatorAllowed, partnerOperationsAllowed: body.partnerOperationsAllowed, minCreatorAge: body.minCreatorAge, notes: body.notes },
    },
    req,
  });
  res.json({
    jurisdiction: {
      code: updated.code,
      name: countryName(updated.code),
      creatorAllowed: updated.creatorAllowed,
      partnerOperationsAllowed: updated.partnerOperationsAllowed,
      minCreatorAge: updated.minCreatorAge,
      notes: updated.notes,
      updatedAt: updated.updatedAt,
      updatedBy: updated.updatedBy?.fullName ?? null,
    },
  });
});

// ---------------------------------------------------------------------------
// Audit log (audit.view) — read-only, immutable
// ---------------------------------------------------------------------------
staffAdminRouter.get('/audit-logs', requirePermission('audit.view'), async (req, res) => {
  const q = parseQuery(
    paginationSchema.extend({
      q: z.string().trim().max(120).optional(),
      action: z.string().trim().max(80).optional(),
      entityType: z.string().trim().max(60).optional(),
      actorId: z.string().max(60).optional(),
      from: z.string().optional(),
      to: z.string().optional(),
    }),
    req.query,
  );
  const where: import('@prisma/client').Prisma.AuditLogWhereInput = {};
  if (q.action) where.action = ciContains(q.action);
  if (q.entityType) where.entityType = q.entityType;
  if (q.actorId) where.actorId = q.actorId;
  if (q.q) {
    where.OR = [
      { action: ciContains(q.q) },
      { entityType: ciContains(q.q) },
      { entityId: ciContains(q.q) },
      { metadata: ciContains(q.q) },
      { actor: { fullName: ciContains(q.q) } },
      { actor: { email: ciContains(q.q) } },
    ];
  }
  if (q.from || q.to) {
    const createdAt: { gte?: Date; lte?: Date } = {};
    if (q.from && !Number.isNaN(Date.parse(q.from))) createdAt.gte = new Date(q.from);
    if (q.to && !Number.isNaN(Date.parse(q.to))) createdAt.lte = new Date(q.to);
    if (Object.keys(createdAt).length) where.createdAt = createdAt;
  }
  const [rows, total, actions] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...pageArgs(q.page, q.pageSize),
      include: { actor: { select: { id: true, fullName: true, email: true, role: { select: { key: true, name: true } } } } },
    }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' }, take: 200 }),
  ]);
  res.json({
    ...paged(
      rows.map((r) => ({
        id: r.id,
        actor: r.actor ? { id: r.actor.id, fullName: r.actor.fullName, email: r.actor.email, roleName: r.actor.role.name } : null,
        actorRole: r.actorRole,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        metadata: r.metadata ? JSON.parse(r.metadata) : null,
        ip: r.ip,
        userAgent: r.userAgent,
        createdAt: r.createdAt,
      })),
      total,
      q.page,
      q.pageSize,
    ),
    actions: actions.map((a) => a.action),
  });
});

// ---------------------------------------------------------------------------
// Revenue & commission reporting (revenue.view)
// ---------------------------------------------------------------------------
staffAdminRouter.get('/revenue', requirePermission('revenue.view'), async (req, res) => {
  const q = parseQuery(
    pagedQuery(),
    req.query,
  );
  const payments = await prisma.paymentRecord.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      opportunity: {
        select: {
          id: true,
          reference: true,
          stage: true,
          partner: { select: { id: true, name: true } },
          creatorProfile: { select: { preferredName: true } },
        },
      },
      contract: { select: { id: true, title: true, status: true } },
    },
  });

  type CurrencySummary = {
    currency: string;
    commissionOutstandingCents: number;
    commissionPaidCents: number;
    commissionVoidCents: number;
    creatorPayoutOutstandingCents: number;
    creatorPayoutPaidCents: number;
    adjustmentsCents: number;
    contractValueExecutedCents: number;
    paidContractValueCents: number;
  };
  const summaries = new Map<string, CurrencySummary>();
  const ensure = (currency: string) => {
    let s = summaries.get(currency);
    if (!s) {
      s = {
        currency,
        commissionOutstandingCents: 0,
        commissionPaidCents: 0,
        commissionVoidCents: 0,
        creatorPayoutOutstandingCents: 0,
        creatorPayoutPaidCents: 0,
        adjustmentsCents: 0,
        contractValueExecutedCents: 0,
        paidContractValueCents: 0,
      };
      summaries.set(currency, s);
    }
    return s;
  };

  let filtered = payments;
  if (q.currency) filtered = filtered.filter((p) => p.currency === q.currency);
  if (q.status) filtered = filtered.filter((p) => p.status === q.status);
  if (q.kind) filtered = filtered.filter((p) => p.kind === q.kind);
  if (q.q) {
    const term = q.q.toLowerCase();
    filtered = filtered.filter(
      (p) =>
        p.description.toLowerCase().includes(term) ||
        p.opportunity.reference.toLowerCase().includes(term) ||
        p.opportunity.partner.name.toLowerCase().includes(term),
    );
  }

  for (const p of filtered) {
    const s = ensure(p.currency);
    if (p.kind === 'COMMISSION') {
      if (p.status === 'PAID') s.commissionPaidCents += p.amountCents;
      else if (p.status === 'VOID') s.commissionVoidCents += p.amountCents;
      else s.commissionOutstandingCents += p.amountCents;
    } else if (p.kind === 'CREATOR_PAYOUT') {
      if (p.status === 'PAID') s.creatorPayoutPaidCents += p.amountCents;
      else if (p.status === 'OUTSTANDING') s.creatorPayoutOutstandingCents += p.amountCents;
    } else if (p.kind === 'ADJUSTMENT' && p.status !== 'VOID') {
      s.adjustmentsCents += p.amountCents;
    }
  }

  // Executed contract value (economic value of confirmed partnerships), regardless of payment filters.
  const executed = await prisma.sponsorshipContract.findMany({
    where: { status: 'FULLY_EXECUTED' },
    select: { valueCents: true, currency: true, opportunityId: true },
  });
  const paidByOpp = new Map<string, number>();
  for (const p of payments) {
    if (p.kind === 'CREATOR_PAYOUT' && p.status === 'PAID') {
      paidByOpp.set(`${p.opportunityId}:${p.currency}`, (paidByOpp.get(`${p.opportunityId}:${p.currency}`) ?? 0) + p.amountCents);
    }
  }
  for (const c of executed) {
    const s = ensure(c.currency);
    s.contractValueExecutedCents += c.valueCents;
    if ((paidByOpp.get(`${c.opportunityId}:${c.currency}`) ?? 0) >= c.valueCents && c.valueCents > 0) {
      s.paidContractValueCents += c.valueCents;
    }
  }

  const total = filtered.length;
  const start = (q.page - 1) * q.pageSize;
  const pageRows = filtered.slice(start, start + q.pageSize);

  res.json({
    summaries: [...summaries.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    payments: paged(
      pageRows.map((p) => ({
        id: p.id,
        kind: p.kind,
        description: p.description,
        amountCents: p.amountCents,
        currency: p.currency,
        status: p.status,
        dueDate: p.dueDate,
        paidAt: p.paidAt,
        reference: p.reference,
        notes: p.notes,
        createdAt: p.createdAt,
        opportunity: { id: p.opportunity.id, reference: p.opportunity.reference, stage: p.opportunity.stage, partnerName: p.opportunity.partner.name, creatorName: p.opportunity.creatorProfile.preferredName ?? 'Creator' },
        contract: p.contract,
      })),
      total,
      q.page,
      q.pageSize,
    ),
    generatedAt: new Date(),
  });
});

function pagedQuery() {
  return paginationSchema.extend({
    q: z.string().trim().max(120).optional(),
    currency: z.string().length(3).optional(),
    status: z.enum(['OUTSTANDING', 'PAID', 'VOID']).optional(),
    kind: z.enum(['COMMISSION', 'CREATOR_PAYOUT', 'ADJUSTMENT']).optional(),
  });
}

// ---------------------------------------------------------------------------
// Contact inbox (messages.view) — public contact form submissions
// ---------------------------------------------------------------------------
staffAdminRouter.get('/contact-messages', requirePermission('messages.view'), async (req, res) => {
  const q = parseQuery(
    paginationSchema.extend({
      status: z.enum(['NEW', 'READ', 'CLOSED']).optional(),
    }),
    req.query,
  );
  const where: import('@prisma/client').Prisma.ContactMessageWhereInput = q.status ? { status: q.status } : {};
  const [items, total, newCount] = await Promise.all([
    prisma.contactMessage.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q.page, q.pageSize) }),
    prisma.contactMessage.count({ where }),
    prisma.contactMessage.count({ where: { status: 'NEW' } }),
  ]);
  res.json({ ...paged(items, total, q.page, q.pageSize), newCount });
});

staffAdminRouter.patch('/contact-messages/:id', requirePermission('messages.view'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const body = parseBody(z.object({ status: z.enum(['NEW', 'READ', 'CLOSED']) }), req.body);
  const existing = await prisma.contactMessage.findUnique({ where: { id } });
  if (!existing) throw notFound('Message not found.');
  await prisma.contactMessage.update({ where: { id }, data: { status: body.status } });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Creator experience reviews (applications.review)
// ---------------------------------------------------------------------------
staffAdminRouter.get('/reviews', requirePermission('applications.review'), async (req, res) => {
  const query = parseQuery(paginationSchema.extend({
    status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).default('PENDING'),
    q: z.string().trim().max(120).optional(),
  }), req.query);
  const where: import('@prisma/client').Prisma.CreatorReviewWhereInput = { status: query.status };
  if (query.q) {
    where.OR = [
      { displayName: ciContains(query.q) },
      { title: ciContains(query.q) },
      { body: ciContains(query.q) },
      { creator: { email: ciContains(query.q) } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.creatorReview.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }],
      ...pageArgs(query.page, query.pageSize),
      include: { creator: { select: { id: true, fullName: true, email: true } }, moderatedBy: { select: { id: true, fullName: true } } },
    }),
    prisma.creatorReview.count({ where }),
  ]);
  res.json(paged(rows.map((review) => ({
    id: review.id,
    displayName: review.displayName,
    rating: review.rating,
    title: review.title,
    body: review.body,
    status: review.status,
    moderationNote: review.moderationNote,
    createdAt: review.createdAt,
    moderatedAt: review.moderatedAt,
    creator: review.creator,
    moderatedBy: review.moderatedBy,
  })), total, query.page, query.pageSize));
});

staffAdminRouter.patch('/reviews/:id', requirePermission('applications.review'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const review = await prisma.creatorReview.findUnique({ where: { id } });
  if (!review) throw notFound('Review not found.');
  if (review.status !== 'PENDING') throw conflict('Only pending reviews can be moderated.', 'REVIEW_ALREADY_MODERATED');
  const body = parseBody(z.object({
    status: z.enum(['APPROVED', 'REJECTED']),
    moderationNote: z.string().trim().max(1000).optional().default(''),
  }), req.body);
  if (body.status === 'REJECTED' && body.moderationNote.length < 5) {
    throw unprocessable('Provide a brief moderation reason.', { moderationNote: 'Enter at least 5 characters.' });
  }
  const moderated = await prisma.creatorReview.update({
    where: { id },
    data: { status: body.status, moderationNote: body.moderationNote || null, moderatedById: req.auth!.user.id, moderatedAt: new Date() },
  });
  await audit({ action: body.status === 'APPROVED' ? 'creator.review_approved' : 'creator.review_rejected', entityType: 'CreatorReview', entityId: id, metadata: { rating: review.rating, moderationNote: body.moderationNote || null }, req });
  await notifyUser({
    userId: review.creatorUserId,
    type: 'REVIEW_MODERATION',
    title: body.status === 'APPROVED' ? 'Your experience review was published' : 'An update on your experience review',
    body: body.status === 'APPROVED' ? 'Thank you for sharing your experience. Your review is now visible on the BackerBridge website.' : 'Your experience review was not published. You may revise it and submit it again.',
    link: '/app',
  });
  res.json({ ok: true, review: { id: moderated.id, status: moderated.status, moderatedAt: moderated.moderatedAt } });
});

export type { RoleKey };
void ROLE_KEYS;
