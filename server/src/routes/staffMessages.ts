import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/db.js';
import { config } from '../config.js';
import { badRequest, notFound } from '../lib/errors.js';
import { firstParam, parseBody, parseQuery, paginationSchema } from '../lib/helpers.js';
import { requirePermission } from '../middleware/auth.js';
import {
  createThreadByStaff,
  getThreadForStaff,
  listStaffThreads,
  postMessage,
  staffUnreadMessageCount,
} from '../services/messageService.js';
import { documentMeta, storeDocument } from '../services/documentService.js';
import { ciContains } from '../lib/helpers.js';

export const staffMessagesRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 1 } });

staffMessagesRouter.get('/threads', requirePermission('messages.view'), async (req, res) => {
  const q = parseQuery(
    paginationSchema.extend({
      q: z.string().trim().max(120).optional(),
      unreadOnly: z.enum(['true', 'false']).optional(),
    }),
    req.query,
  );
  const result = await listStaffThreads(req.auth!.user.id, {
    page: q.page,
    pageSize: q.pageSize,
    q: q.q,
    unreadOnly: q.unreadOnly === 'true',
  });
  res.json(result);
});

staffMessagesRouter.get('/threads/unread-count', requirePermission('messages.view'), async (req, res) => {
  res.json({ unread: await staffUnreadMessageCount(req.auth!.user.id) });
});

staffMessagesRouter.get('/message-users', requirePermission('messages.send'), async (req, res) => {
  const q = parseQuery(z.object({ q: z.string().trim().max(120).optional() }), req.query);
  const search = q.q?.trim();
  const users = await prisma.user.findMany({
    where: {
      status: 'ACTIVE',
      id: { not: req.auth!.user.id },
      ...(search
        ? { OR: [{ fullName: { contains: search } }, { email: { contains: search } }] }
        : {}),
    },
    select: { id: true, fullName: true, email: true, role: { select: { key: true, name: true, isStaff: true } } },
    orderBy: { fullName: 'asc' },
    take: 25,
  });
  res.json({
    items: users.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      roleKey: u.role.key,
      roleName: u.role.name,
      isStaff: u.role.isStaff,
    })),
  });
});

staffMessagesRouter.post('/threads', requirePermission('messages.send'), async (req, res) => {
  const body = parseBody(
    z.object({
      // `creatorUserId` is retained for existing application-page callers.
      creatorUserId: z.string().min(1).optional(),
      recipientUserId: z.string().min(1).optional(),
      subject: z.string().trim().min(3, 'Enter a subject.').max(120),
      body: z.string().trim().min(1, 'Write a message.').max(5000),
      applicationId: z.string().max(60).optional().nullable(),
      opportunityId: z.string().max(60).optional().nullable(),
      attachmentIds: z.array(z.string()).max(5).optional(),
    }).refine((data) => !!(data.recipientUserId || data.creatorUserId), {
      message: 'Select a recipient.',
      path: ['recipientUserId'],
    }),
    req.body,
  );
  const recipientUserId = body.recipientUserId ?? body.creatorUserId!;
  if (body.applicationId) {
    const app = await prisma.application.findUnique({ where: { id: body.applicationId }, select: { id: true, creatorProfile: { select: { userId: true } } } });
    if (!app) throw notFound('Application not found.');
  }
  if (body.opportunityId) {
    const opp = await prisma.sponsorshipOpportunity.findUnique({ where: { id: body.opportunityId }, select: { id: true } });
    if (!opp) throw notFound('Opportunity not found.');
  }
  const result = await createThreadByStaff(
    { id: req.auth!.user.id, fullName: req.auth!.user.fullName },
    {
      recipientUserId,
      subject: body.subject,
      body: body.body,
      applicationId: body.applicationId || null,
      opportunityId: body.opportunityId || null,
      attachmentIds: body.attachmentIds,
    },
  );
  res.status(201).json(result);
});

staffMessagesRouter.get('/threads/:threadId', requirePermission('messages.view'), async (req, res) => {
  const id = firstParam(req.params.threadId) ?? '';
  res.json(await getThreadForStaff(id, req.auth!.user.id));
});

staffMessagesRouter.post('/threads/:threadId/messages', requirePermission('messages.send'), async (req, res) => {
  const id = firstParam(req.params.threadId) ?? '';
  const body = parseBody(
    z.object({
      body: z.string().trim().max(5000).default(''),
      internal: z.boolean().optional().default(false),
      attachmentIds: z.array(z.string()).max(5).optional(),
    }),
    req.body,
  );
  const actor = req.auth!.user;
  const result = await postMessage(
    id,
    { id: actor.id, fullName: actor.fullName, isStaff: true, roleKey: actor.roleKey },
    { body: body.body, internal: body.internal, attachmentIds: body.attachmentIds },
  );
  res.status(201).json(result);
});

staffMessagesRouter.post('/files', requirePermission('messages.send'), upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('No file was uploaded.', 'FILE_MISSING');
  const doc = await storeDocument({
    file: req.file,
    uploadedById: req.auth!.user.id,
    ownerId: req.auth!.user.id,
    category: 'MESSAGE_ATTACHMENT',
    visibility: 'CREATOR_AND_STAFF',
  });
  res.status(201).json({ document: documentMeta(doc) });
});

// Keep ciContains referenced for parity with other staff routes (case-insensitive search handled in service for SQLite)
void ciContains;
