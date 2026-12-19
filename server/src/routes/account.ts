import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/db.js';
import { AppError, notFound } from '../lib/errors.js';
import { firstParam, pageArgs, paged, parseBody, parseQuery, paginationSchema } from '../lib/helpers.js';
import { requireAuth } from '../middleware/auth.js';

export const accountRouter = Router();

/** Staff members must have MFA enabled before using shared account endpoints. */
function staffMfaGate(req: Request, _res: Response, next: NextFunction): void {
  if (req.auth?.user.isStaff && !req.auth.user.mfaEnabled) {
    return next(new AppError(403, 'MFA_SETUP_REQUIRED', 'Multi-factor authentication must be enabled before accessing staff tools.'));
  }
  next();
}

accountRouter.use(requireAuth, staffMfaGate);

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
accountRouter.get('/notifications', async (req, res) => {
  const q = parseQuery(paginationSchema.extend({ filter: z.enum(['all', 'unread']).default('all') }), req.query);
  const userId = req.auth!.user.id;
  const where = { userId, ...(q.filter === 'unread' ? { readAt: null } : {}) };
  const [items, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...pageArgs(q.page, q.pageSize) }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);
  res.json({ ...paged(items, total, q.page, q.pageSize), unreadCount });
});

accountRouter.delete('/notifications', async (req, res) => {
  const q = parseQuery(z.object({ filter: z.enum(['all', 'read']).default('all') }), req.query);
  const result = await prisma.notification.deleteMany({
    where: { userId: req.auth!.user.id, ...(q.filter === 'read' ? { readAt: { not: null } } : {}) },
  });
  res.json({ ok: true, deleted: result.count });
});

accountRouter.delete('/notifications/:id', async (req, res) => {
  const result = await prisma.notification.deleteMany({
    where: { id: firstParam(req.params.id) ?? '', userId: req.auth!.user.id },
  });
  if (result.count === 0) throw notFound('Notification not found.');
  res.json({ ok: true });
});

accountRouter.post('/notifications/read-all', async (req, res) => {
  await prisma.notification.updateMany({ where: { userId: req.auth!.user.id, readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true });
});

accountRouter.post('/notifications/:id/read', async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const result = await prisma.notification.updateMany({
    where: { id, userId: req.auth!.user.id, readAt: null },
    data: { readAt: new Date() },
  });
  if (result.count === 0) {
    const exists = await prisma.notification.findFirst({ where: { id, userId: req.auth!.user.id }, select: { id: true } });
    if (!exists) throw notFound('Notification not found.');
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Notification preferences
// ---------------------------------------------------------------------------
const prefsSelect = {
  emailApplicationUpdates: true,
  emailMessages: true,
  emailOpportunities: true,
  emailContractMilestones: true,
} as const;

async function getOrCreatePrefs(userId: string) {
  return prisma.notificationPreference.upsert({
    where: { userId },
    create: { userId },
    update: {},
    select: prefsSelect,
  });
}

accountRouter.get('/preferences', async (req, res) => {
  res.json({ preferences: await getOrCreatePrefs(req.auth!.user.id) });
});

accountRouter.patch('/preferences', async (req, res) => {
  const body = parseBody(
    z.object({
      emailApplicationUpdates: z.boolean().optional(),
      emailMessages: z.boolean().optional(),
      emailOpportunities: z.boolean().optional(),
      emailContractMilestones: z.boolean().optional(),
    }),
    req.body,
  );
  await getOrCreatePrefs(req.auth!.user.id);
  const updated = await prisma.notificationPreference.update({
    where: { userId: req.auth!.user.id },
    data: body,
    select: prefsSelect,
  });
  res.json({ preferences: updated });
});
