import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/db.js';
import { audit } from '../lib/audit.js';
import { forbidden, notFound } from '../lib/errors.js';
import { parseBody, parseQuery, firstParam } from '../lib/helpers.js';
import { notifyUser } from '../lib/notify.js';
import { requirePermission } from '../middleware/auth.js';
import { staffWorkload } from '../services/assignmentService.js';

export const staffAssignmentsRouter = Router();

const dateString = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Enter a valid date.');

function canAssign(req: import('express').Request): boolean {
  return req.auth!.user.roleKey === 'SUPER_ADMIN' || req.auth!.permissions.has('applications.assign');
}

// ---------------------------------------------------------------------------
// Workload & availability
// ---------------------------------------------------------------------------

staffAssignmentsRouter.get('/assignments/workload', requirePermission('applications.assign'), async (_req, res) => {
  res.json(await staffWorkload());
});

staffAssignmentsRouter.patch('/staff/:id/availability', requirePermission('applications.assign'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const body = parseBody(
    z.object({
      available: z.boolean().optional(),
      maxActiveWorkload: z.coerce.number().int().min(1).max(200).optional(),
      specialisations: z.string().trim().max(300).optional(),
    }),
    req.body,
  );
  const target = await prisma.user.findUnique({ where: { id }, select: { id: true, role: { select: { isStaff: true } } } });
  if (!target || !target.role.isStaff) throw notFound('Staff member not found.');

  const availability = await prisma.staffAvailability.upsert({
    where: { userId: id },
    create: {
      userId: id,
      available: body.available ?? true,
      maxActiveWorkload: body.maxActiveWorkload ?? 20,
      specialisations: body.specialisations || null,
    },
    update: {
      ...(body.available !== undefined ? { available: body.available } : {}),
      ...(body.maxActiveWorkload !== undefined ? { maxActiveWorkload: body.maxActiveWorkload } : {}),
      ...(body.specialisations !== undefined ? { specialisations: body.specialisations || null } : {}),
    },
  });
  await audit({
    action: 'staff.availability_updated',
    entityType: 'User',
    entityId: id,
    metadata: { available: availability.available, maxActiveWorkload: availability.maxActiveWorkload },
    req,
  });
  res.json({
    availability: {
      available: availability.available,
      maxActiveWorkload: availability.maxActiveWorkload,
      specialisations: availability.specialisations,
    },
  });
});

// ---------------------------------------------------------------------------
// Follow-up tasks / reminders
// ---------------------------------------------------------------------------

const taskInclude = {
  assignedTo: { select: { id: true, fullName: true } },
  createdBy: { select: { fullName: true } },
  application: { select: { id: true, reference: true } },
  opportunity: { select: { id: true, reference: true } },
} as const;

type TaskRow = import('@prisma/client').Prisma.StaffTaskGetPayload<{ include: typeof taskInclude }>;

function serializeTask(task: TaskRow) {
  const overdue = task.status === 'OPEN' && task.dueDate.getTime() < Date.now();
  return {
    id: task.id,
    title: task.title,
    notes: task.notes,
    dueDate: task.dueDate,
    status: task.status,
    overdue,
    completedAt: task.completedAt,
    createdAt: task.createdAt,
    assignedTo: task.assignedTo,
    createdBy: task.createdBy?.fullName ?? null,
    application: task.application,
    opportunity: task.opportunity,
  };
}

staffAssignmentsRouter.get('/tasks', requirePermission('applications.view'), async (req, res) => {
  const q = parseQuery(
    z.object({
      scope: z.enum(['me', 'all']).default('me'),
      status: z.enum(['OPEN', 'DONE', 'CANCELLED', 'ALL']).default('OPEN'),
      overdueOnly: z.enum(['true', 'false']).optional(),
    }),
    req.query,
  );
  if (q.scope === 'all' && !canAssign(req)) throw forbidden('Missing permission: applications.assign', 'MISSING_PERMISSION');
  const actor = req.auth!.user;
  const items = await prisma.staffTask.findMany({
    where: {
      ...(q.scope === 'me' ? { assignedToId: actor.id } : {}),
      ...(q.status === 'ALL' ? {} : { status: q.status }),
      ...(q.overdueOnly === 'true' ? { status: 'OPEN', dueDate: { lt: new Date() } } : {}),
    },
    include: taskInclude,
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
    take: 200,
  });
  const serialized = items.map(serializeTask);
  res.json({
    items: serialized,
    counts: {
      open: serialized.filter((t) => t.status === 'OPEN').length,
      overdue: serialized.filter((t) => t.overdue).length,
    },
  });
});

staffAssignmentsRouter.post('/tasks', requirePermission('applications.view'), async (req, res) => {
  const actor = req.auth!.user;
  const body = parseBody(
    z.object({
      title: z.string().trim().min(3, 'Describe the follow-up.').max(200),
      notes: z.string().trim().max(1000).optional().default(''),
      dueDate: dateString,
      applicationId: z.string().max(60).optional().nullable(),
      opportunityId: z.string().max(60).optional().nullable(),
      assignedToId: z.string().max(60).optional().nullable(),
    }),
    req.body,
  );
  const assignedToId = body.assignedToId || actor.id;
  if (assignedToId !== actor.id && !canAssign(req)) throw forbidden('You can only create reminders for yourself.', 'MISSING_PERMISSION');
  if (body.applicationId) {
    const application = await prisma.application.findUnique({ where: { id: body.applicationId }, select: { id: true } });
    if (!application) throw notFound('Application not found.');
  }
  if (body.opportunityId) {
    const opportunity = await prisma.sponsorshipOpportunity.findUnique({ where: { id: body.opportunityId }, select: { id: true } });
    if (!opportunity) throw notFound('Opportunity not found.');
  }
  const task = await prisma.staffTask.create({
    data: {
      title: body.title,
      notes: body.notes || null,
      dueDate: new Date(body.dueDate),
      applicationId: body.applicationId || null,
      opportunityId: body.opportunityId || null,
      assignedToId,
      createdById: actor.id,
    },
    include: taskInclude,
  });
  await audit({ action: 'staff_task.created', entityType: 'StaffTask', entityId: task.id, metadata: { assignedToId, dueDate: body.dueDate }, req });
  if (assignedToId !== actor.id) {
    await notifyUser({
      userId: assignedToId,
      type: 'TASK',
      title: `Follow-up assigned: ${task.title}`,
      body: `${actor.fullName} assigned you a follow-up due ${task.dueDate.toISOString().slice(0, 10)}.`,
      link: '/staff/assignments',
    });
  }
  res.status(201).json({ task: serializeTask(task) });
});

staffAssignmentsRouter.patch('/tasks/:id', requirePermission('applications.view'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const actor = req.auth!.user;
  const existing = await prisma.staffTask.findUnique({ where: { id } });
  if (!existing) throw notFound('Follow-up not found.');
  if (existing.assignedToId !== actor.id && !canAssign(req)) throw forbidden('This follow-up belongs to another staff member.', 'MISSING_PERMISSION');
  const body = parseBody(
    z.object({
      status: z.enum(['OPEN', 'DONE', 'CANCELLED']).optional(),
      title: z.string().trim().min(3).max(200).optional(),
      notes: z.string().trim().max(1000).optional(),
      dueDate: dateString.optional(),
    }),
    req.body,
  );
  const task = await prisma.staffTask.update({
    where: { id },
    data: {
      ...(body.status !== undefined ? { status: body.status, completedAt: body.status === 'DONE' ? new Date() : null } : {}),
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
      ...(body.dueDate !== undefined ? { dueDate: new Date(body.dueDate) } : {}),
    },
    include: taskInclude,
  });
  await audit({ action: 'staff_task.updated', entityType: 'StaffTask', entityId: id, metadata: { status: task.status }, req });
  res.json({ task: serializeTask(task) });
});
