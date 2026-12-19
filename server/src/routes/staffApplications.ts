import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/db.js';
import {
  badRequest,
  conflict,
  notFound,
  unprocessable,
} from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import {
  ciContains,
  countryName,
  firstParam,
  pageArgs,
  paged,
  parseBody,
  parseQuery,
  paginationSchema,
} from '../lib/helpers.js';
import { appLink } from '../lib/mailer.js';
import { notifyStaffByPermission, notifyUser } from '../lib/notify.js';
import { requirePermission } from '../middleware/auth.js';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_LABELS,
  CONTENT_CATEGORIES,
  PLATFORMS,
  type ApplicationStatus,
} from '../domain/constants.js';
import {
  applicationDataFromApplication,
  manualChecksFromJson,
} from '../services/compliance.js';
import { applicationInclude } from '../services/applicationService.js';

export const staffApplicationsRouter = Router();

// ---------------------------------------------------------------------------
// GET /api/staff/applications — search, filter, sort, paginate
// ---------------------------------------------------------------------------
const listQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(120).optional(),
  status: z.string().optional(),
  platform: z.enum(PLATFORMS).optional(),
  country: z.string().length(2).optional(),
  category: z.enum(CONTENT_CATEGORIES).optional(),
  minAudience: z.coerce.number().int().min(0).optional(),
  maxAudience: z.coerce.number().int().min(0).optional(),
  assignedTo: z.string().max(60).optional(),
  sort: z.enum(['newest', 'oldest', 'updated', 'score']).default('newest'),
});

staffApplicationsRouter.get('/applications', requirePermission('applications.view'), async (req, res) => {
  const q = parseQuery(listQuerySchema, req.query);
  const and: Prisma.ApplicationWhereInput[] = [{ status: { not: 'DRAFT' } }];

  if (q.q) {
    and.push({
      OR: [
        { reference: ciContains(q.q) },
        { creatorProfile: { user: { fullName: ciContains(q.q) } } },
        { creatorProfile: { user: { email: ciContains(q.q) } } },
        { creatorProfile: { preferredName: ciContains(q.q) } },
        { socialAccounts: { some: { username: ciContains(q.q) } } },
      ],
    });
  }
  if (q.status) {
    const statuses = q.status.split(',').filter((s) => (APPLICATION_STATUSES as readonly string[]).includes(s));
    if (statuses.length === 0) throw unprocessable('Invalid status filter.');
    and.push({ status: statuses.length === 1 ? statuses[0] : { in: statuses } });
  }
  if (q.country) {
    and.push({ creatorProfile: { country: q.country.toUpperCase() } });
  }
  const accountFilter: Prisma.SocialAccountWhereInput = {};
  if (q.platform) accountFilter.platform = q.platform;
  if (q.category) accountFilter.contentCategory = q.category;
  if (q.minAudience !== undefined || q.maxAudience !== undefined) {
    accountFilter.followers = {
      ...(q.minAudience !== undefined ? { gte: q.minAudience } : {}),
      ...(q.maxAudience !== undefined ? { lte: q.maxAudience } : {}),
    };
  }
  if (Object.keys(accountFilter).length > 0) {
    and.push({ socialAccounts: { some: accountFilter } });
  }
  if (q.assignedTo) {
    if (q.assignedTo === 'me') and.push({ assignedToId: req.auth!.user.id });
    else if (q.assignedTo === 'unassigned') and.push({ assignedToId: null });
    else and.push({ assignedToId: q.assignedTo });
  }

  const where: Prisma.ApplicationWhereInput = { AND: and };
  const orderBy: Prisma.ApplicationOrderByWithRelationInput[] =
    q.sort === 'oldest'
      ? [{ submittedAt: 'asc' }, { createdAt: 'asc' }]
      : q.sort === 'updated'
        ? [{ updatedAt: 'desc' }]
        : q.sort === 'score'
          ? [{ scoreTotal: { sort: 'desc', nulls: 'last' } }, { submittedAt: 'desc' }]
          : [{ submittedAt: 'desc' }, { createdAt: 'desc' }];

  const [rows, total] = await Promise.all([
    prisma.application.findMany({
      where,
      orderBy,
      ...pageArgs(q.page, q.pageSize),
      include: {
        creatorProfile: { include: { user: { select: { fullName: true, email: true } } } },
        socialAccounts: true,
        assignedTo: { select: { id: true, fullName: true } },
      },
    }),
    prisma.application.count({ where }),
  ]);

  const items = rows.map((a) => {
    const accounts = [...a.socialAccounts].sort((x, y) => y.followers - x.followers);
    const top = accounts[0];
    return {
      id: a.id,
      reference: a.reference,
      status: a.status,
      statusLabel: APPLICATION_STATUS_LABELS[a.status as ApplicationStatus] ?? a.status,
      revision: a.revision,
      submittedAt: a.submittedAt,
      updatedAt: a.updatedAt,
      scoreTotal: a.scoreTotal,
      creator: {
        fullName: a.creatorProfile.user.fullName,
        preferredName: a.creatorProfile.preferredName,
        email: a.creatorProfile.user.email,
        country: a.creatorProfile.country,
        countryName: countryName(a.creatorProfile.country),
      },
      platforms: [...new Set(accounts.map((x) => x.platform))],
      totalFollowers: accounts.reduce((sum, x) => sum + x.followers, 0),
      topCategory: top?.contentCategory ?? null,
      topPlatform: top?.platform ?? null,
      assignedTo: a.assignedTo,
    };
  });

  res.json(paged(items, total, q.page, q.pageSize));
});

// ---------------------------------------------------------------------------
// GET /api/staff/applications/:id — full applicant profile
// ---------------------------------------------------------------------------
staffApplicationsRouter.get('/applications/:id', requirePermission('applications.view'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const app = await prisma.application.findUnique({
    where: { id },
    include: {
      ...applicationInclude,
      creatorProfile: { include: { user: { select: { id: true, email: true, fullName: true, emailVerifiedAt: true, lastLoginAt: true, createdAt: true, status: true } } } },
      decidedBy: { select: { id: true, fullName: true } },
      assignedTo: { select: { id: true, fullName: true, email: true } },
      reviews: { orderBy: { createdAt: 'desc' }, include: { reviewer: { select: { id: true, fullName: true } } } },
      assignments: { orderBy: { createdAt: 'desc' }, include: { staff: { select: { id: true, fullName: true } }, assignedBy: { select: { id: true, fullName: true } } } },
      statusHistory: { orderBy: { createdAt: 'asc' }, include: { changedBy: { select: { id: true, fullName: true } } } },
      threads: { orderBy: { lastMessageAt: 'desc' }, select: { id: true, subject: true, lastMessageAt: true } },
      opportunities: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, reference: true, stage: true, partner: { select: { id: true, name: true } } },
      },
    },
  });
  if (!app || app.status === 'DRAFT') throw notFound('Application not found.');

  const data = applicationDataFromApplication(app);
  // Staff uploads linked to this application (e.g. requested documents)
  const extraDocuments = await prisma.document.findMany({
    where: { applicationId: app.id, uploadedById: { not: app.creatorProfile.userId } },
    orderBy: { createdAt: 'desc' },
  });

  res.json({
    application: {
      id: app.id,
      reference: app.reference,
      status: app.status,
      statusLabel: APPLICATION_STATUS_LABELS[app.status as ApplicationStatus] ?? app.status,
      statusNote: app.statusNote,
      revision: app.revision,
      submittedAt: app.submittedAt,
      lastSubmittedAt: app.lastSubmittedAt,
      decisionAt: app.decisionAt,
      decidedBy: app.decidedBy,
      assignedTo: app.assignedTo,
      scoreTotal: app.scoreTotal,
      scoreBreakdown: app.scoreBreakdown ? JSON.parse(app.scoreBreakdown) : null,
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
    },
    creator: {
      userId: app.creatorProfile.user.id,
      fullName: app.creatorProfile.user.fullName,
      email: app.creatorProfile.user.email,
      emailVerified: !!app.creatorProfile.user.emailVerifiedAt,
      status: app.creatorProfile.user.status,
      lastLoginAt: app.creatorProfile.user.lastLoginAt,
      memberSince: app.creatorProfile.user.createdAt,
      profileId: app.creatorProfile.id,
      preferredName: app.creatorProfile.preferredName,
      country: app.creatorProfile.country,
      countryName: countryName(app.creatorProfile.country),
      timezone: app.creatorProfile.timezone,
      dateOfBirth: app.creatorProfile.dateOfBirth,
      contactMethod: app.creatorProfile.contactMethod,
      ageConfirmedAt: app.creatorProfile.ageConfirmedAt,
    },
    data,
    documents: [
      ...app.documents.map((d) => ({
        id: d.id,
        category: d.category,
        section: d.section,
        originalName: d.originalName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        createdAt: d.createdAt,
        visibility: d.visibility,
        uploadedByStaff: d.uploadedById !== app.creatorProfile.userId,
      })),
      ...extraDocuments.map((d) => ({
        id: d.id,
        category: d.category,
        section: d.section,
        originalName: d.originalName,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        createdAt: d.createdAt,
        visibility: d.visibility,
        uploadedByStaff: true,
      })),
    ],
    reviews: app.reviews.map((r) => ({
      id: r.id,
      type: r.type,
      decision: r.decision,
      notes: r.notes,
      scores: r.scores ? JSON.parse(r.scores) : null,
      createdAt: r.createdAt,
      reviewer: r.reviewer,
    })),
    history: app.statusHistory.map((h) => ({
      id: h.id,
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      toStatusLabel: APPLICATION_STATUS_LABELS[h.toStatus as ApplicationStatus] ?? h.toStatus,
      note: h.note,
      visibleToCreator: h.visibleToCreator,
      createdAt: h.createdAt,
      changedBy: h.changedBy,
    })),
    assignments: app.assignments.map((s) => ({
      id: s.id,
      staff: s.staff,
      assignedBy: s.assignedBy,
      active: s.active,
      note: s.note,
      createdAt: s.createdAt,
      endedAt: s.endedAt,
    })),
    threads: app.threads,
    opportunities: app.opportunities.map((o) => ({
      id: o.id,
      reference: o.reference,
      stage: o.stage,
      partnerName: o.partner.name,
    })),
  });
});

// ---------------------------------------------------------------------------
// Review workflow actions
// ---------------------------------------------------------------------------
async function loadApp(id: string) {
  const app = await prisma.application.findUnique({
    where: { id },
    include: {
      creatorProfile: { include: { user: { select: { id: true, email: true, fullName: true } } } },
    },
  });
  if (!app || app.status === 'DRAFT') throw notFound('Application not found.');
  return app;
}

staffApplicationsRouter.post('/applications/:id/start-review', requirePermission('applications.review'), async (req, res) => {
  const app = await loadApp(firstParam(req.params.id) ?? '');
  if (app.status === 'UNDER_REVIEW') throw conflict('This application is already under review.', 'ALREADY_UNDER_REVIEW');
  if (app.status !== 'PENDING_REVIEW') {
    throw conflict(`Only applications pending review can be started (current status: ${APPLICATION_STATUS_LABELS[app.status as ApplicationStatus] ?? app.status}).`, 'INVALID_STATUS');
  }
  const actor = req.auth!.user;
  const now = new Date();
  const ref = app.reference ?? 'application';

  await prisma.$transaction(async (tx) => {
    await tx.application.update({
      where: { id: app.id },
      data: {
        status: 'UNDER_REVIEW',
        ...(app.assignedToId ? {} : { assignedToId: actor.id }),
      },
    });
    await tx.applicationStatusHistory.create({
      data: { applicationId: app.id, fromStatus: app.status, toStatus: 'UNDER_REVIEW', changedById: actor.id, note: 'Application is under review by our team.', visibleToCreator: true },
    });
    if (!app.assignedToId) {
      await tx.staffAssignment.updateMany({ where: { applicationId: app.id, active: true }, data: { active: false, endedAt: now } });
      await tx.staffAssignment.create({ data: { applicationId: app.id, staffId: actor.id, assignedById: actor.id, note: 'Auto-assigned when review started' } });
    }
  });

  await audit({ action: 'application.review_started', entityType: 'Application', entityId: app.id, metadata: { reference: ref }, req });
  await notifyUser({
    userId: app.creatorProfile.user.id,
    type: 'APPLICATION_STATUS',
    title: 'Your application is under review',
    body: `Our review team has started reviewing application ${ref}.`,
    link: '/app/application',
    email: {
      subject: `Application ${ref} is under review`,
      category: 'application',
      heading: 'Your application is under review',
      paragraphs: [`Our review team has started reviewing your BackerBridge application ${ref}.`, 'We will contact you through your dashboard if we need any additional information, and you will be notified as soon as a decision is made.'],
      cta: { label: 'Track Your Application', url: appLink('/app/application') },
    },
  });
  res.json({ ok: true, status: 'UNDER_REVIEW' });
});

staffApplicationsRouter.post('/applications/:id/notes', requirePermission('applications.review'), async (req, res) => {
  const app = await loadApp(firstParam(req.params.id) ?? '');
  const body = parseBody(z.object({ note: z.string().trim().min(2, 'Write a note.').max(5000) }), req.body);
  const review = await prisma.applicationReview.create({
    data: { applicationId: app.id, reviewerId: req.auth!.user.id, type: 'NOTE', notes: body.note },
    include: { reviewer: { select: { id: true, fullName: true } } },
  });
  await audit({ action: 'application.note_added', entityType: 'Application', entityId: app.id, metadata: { reviewId: review.id }, req });
  res.status(201).json({ review: { id: review.id, type: review.type, notes: review.notes, createdAt: review.createdAt, reviewer: review.reviewer } });
});

const SCORE_WEIGHTS = {
  audienceSize: 20,
  engagement: 20,
  demographics: 20,
  consistency: 15,
  sponsorshipExperience: 10,
  platformEligibility: 15,
} as const;

const scoreSchema = z.object({
  factors: z.object({
    audienceSize: z.coerce.number().int().min(1).max(5),
    engagement: z.coerce.number().int().min(1).max(5),
    demographics: z.coerce.number().int().min(1).max(5),
    consistency: z.coerce.number().int().min(1).max(5),
    sponsorshipExperience: z.coerce.number().int().min(1).max(5),
    platformEligibility: z.coerce.number().int().min(1).max(5),
  }),
  notes: z.string().trim().max(3000).optional().default(''),
});

staffApplicationsRouter.post('/applications/:id/score', requirePermission('applications.review'), async (req, res) => {
  const app = await loadApp(firstParam(req.params.id) ?? '');
  const body = parseBody(scoreSchema, req.body);
  let total = 0;
  for (const [key, weight] of Object.entries(SCORE_WEIGHTS)) {
    total += (body.factors[key as keyof typeof SCORE_WEIGHTS] / 5) * weight;
  }
  const scoreTotal = Math.round(total);
  const breakdown = { factors: body.factors, weights: SCORE_WEIGHTS, weightedTotal: scoreTotal };

  await prisma.$transaction([
    prisma.applicationReview.create({
      data: { applicationId: app.id, reviewerId: req.auth!.user.id, type: 'SCORING', notes: body.notes || null, scores: JSON.stringify(breakdown) },
    }),
    prisma.application.update({ where: { id: app.id }, data: { scoreTotal, scoreBreakdown: JSON.stringify(breakdown) } }),
  ]);
  await audit({ action: 'application.scored', entityType: 'Application', entityId: app.id, metadata: { scoreTotal }, req });
  // Score supports human decisions only — no automatic status change.
  res.json({ ok: true, scoreTotal, breakdown });
});

staffApplicationsRouter.post('/applications/:id/request-info', requirePermission('applications.decide'), async (req, res) => {
  const app = await loadApp(firstParam(req.params.id) ?? '');
  const body = parseBody(
    z.object({
      message: z.string().trim().min(10, 'Explain what information is needed (at least 10 characters).').max(2000),
      internalNote: z.string().trim().max(3000).optional().default(''),
    }),
    req.body,
  );
  if (!['PENDING_REVIEW', 'UNDER_REVIEW'].includes(app.status)) {
    throw conflict(`Information can only be requested while an application is pending or under review (current status: ${APPLICATION_STATUS_LABELS[app.status as ApplicationStatus] ?? app.status}).`, 'INVALID_STATUS');
  }
  const actor = req.auth!.user;
  const ref = app.reference ?? 'application';
  const creatorUserId = app.creatorProfile.user.id;

  const thread = await prisma.$transaction(async (tx) => {
    await tx.application.update({ where: { id: app.id }, data: { status: 'ADDITIONAL_INFO_REQUIRED', statusNote: body.message } });
    await tx.applicationStatusHistory.create({
      data: { applicationId: app.id, fromStatus: app.status, toStatus: 'ADDITIONAL_INFO_REQUIRED', changedById: actor.id, note: `Additional information requested: ${body.message}`, visibleToCreator: true },
    });
    await tx.applicationReview.create({
      data: { applicationId: app.id, reviewerId: actor.id, type: 'INFO_REQUEST', notes: body.internalNote || body.message, decision: 'ADDITIONAL_INFO_REQUIRED' },
    });
    const created = await tx.messageThread.create({
      data: {
        subject: `Additional information requested — ${ref}`,
        creatorUserId,
        createdById: actor.id,
        applicationId: app.id,
        participants: { create: [{ userId: creatorUserId, lastReadAt: new Date(0) }, { userId: actor.id, lastReadAt: new Date() }] },
      },
    });
    await tx.message.create({ data: { threadId: created.id, senderId: actor.id, body: body.message } });
    return created;
  });

  await audit({ action: 'application.info_requested', entityType: 'Application', entityId: app.id, metadata: { reference: ref, threadId: thread.id }, req });
  await notifyUser({
    userId: creatorUserId,
    type: 'INFO_REQUEST',
    title: 'Additional information needed for your application',
    body: `Our team has requested more information for application ${ref}.`,
    link: '/app/application',
    email: {
      subject: `Action needed: additional information for ${ref}`,
      category: 'application',
      heading: 'We need a little more information',
      paragraphs: [`Our review team has a question about your application ${ref}. Please review the request below, update your application and resubmit.`],
      panel: { label: 'Request from the review team', lines: [body.message] },
      cta: { label: 'Update Your Application', url: appLink('/app/application') },
    },
  });
  res.json({ ok: true, status: 'ADDITIONAL_INFO_REQUIRED', threadId: thread.id });
});

staffApplicationsRouter.post('/applications/:id/approve', requirePermission('applications.decide'), async (req, res) => {
  const app = await loadApp(firstParam(req.params.id) ?? '');
  const body = parseBody(
    z.object({
      publicMessage: z.string().trim().max(2000).optional().default(''),
      internalNote: z.string().trim().max(3000).optional().default(''),
    }),
    req.body,
  );
  if (!['PENDING_REVIEW', 'UNDER_REVIEW'].includes(app.status)) {
    throw conflict(`Only applications pending review or under review can be approved (current status: ${APPLICATION_STATUS_LABELS[app.status as ApplicationStatus] ?? app.status}).`, 'INVALID_STATUS');
  }
  const actor = req.auth!.user;
  const ref = app.reference ?? 'application';
  const creatorUserId = app.creatorProfile.user.id;
  const defaultMessage = 'Your application has been approved. Our partnerships team will now explore suitable sponsorship opportunities for you.';
  const creatorMessage = body.publicMessage || defaultMessage;

  await prisma.$transaction(async (tx) => {
    await tx.application.update({
      where: { id: app.id },
      data: { status: 'APPROVED', decisionAt: new Date(), decidedById: actor.id, statusNote: creatorMessage },
    });
    await tx.applicationStatusHistory.create({
      data: { applicationId: app.id, fromStatus: app.status, toStatus: 'APPROVED', changedById: actor.id, note: creatorMessage, visibleToCreator: true },
    });
    await tx.applicationReview.create({
      data: { applicationId: app.id, reviewerId: actor.id, type: 'DECISION', decision: 'APPROVED', notes: body.internalNote || null },
    });
  });

  await audit({ action: 'application.approved', entityType: 'Application', entityId: app.id, metadata: { reference: ref }, req });
  await notifyUser({
    userId: creatorUserId,
    type: 'APPLICATION_STATUS',
    title: 'Your application has been approved',
    body: `Application ${ref} passed our initial eligibility review.`,
    link: '/app/application',
    email: {
      subject: `Application ${ref} approved`,
      category: 'application',
      heading: 'Your application has been approved',
      paragraphs: [
        creatorMessage,
        'Approval means you are eligible to be considered for suitable sponsorship opportunities. It does not guarantee a sponsorship, and every partnership remains subject to partner fit and compliance review.',
        'There is nothing you need to do right now. We will contact you through your dashboard when an opportunity matches your profile.',
      ],
      panel: { label: 'Application reference', lines: [ref] },
      cta: { label: 'Open Your Dashboard', url: appLink('/app') },
    },
  });
  res.json({ ok: true, status: 'APPROVED' });
});

staffApplicationsRouter.post('/applications/:id/reject', requirePermission('applications.decide'), async (req, res) => {
  const app = await loadApp(firstParam(req.params.id) ?? '');
  const body = parseBody(
    z.object({
      reason: z.string().trim().min(10, 'Provide a short, respectful reason the applicant will see (at least 10 characters).').max(2000),
      internalNote: z.string().trim().max(3000).optional().default(''),
    }),
    req.body,
  );
  if (!['PENDING_REVIEW', 'UNDER_REVIEW', 'ADDITIONAL_INFO_REQUIRED'].includes(app.status)) {
    throw conflict(`This application cannot be rejected from its current status (${APPLICATION_STATUS_LABELS[app.status as ApplicationStatus] ?? app.status}).`, 'INVALID_STATUS');
  }
  const actor = req.auth!.user;
  const ref = app.reference ?? 'application';
  const creatorUserId = app.creatorProfile.user.id;

  await prisma.$transaction(async (tx) => {
    await tx.application.update({
      where: { id: app.id },
      data: { status: 'REJECTED', decisionAt: new Date(), decidedById: actor.id, statusNote: body.reason },
    });
    await tx.applicationStatusHistory.create({
      data: { applicationId: app.id, fromStatus: app.status, toStatus: 'REJECTED', changedById: actor.id, note: body.reason, visibleToCreator: true },
    });
    await tx.applicationReview.create({
      data: { applicationId: app.id, reviewerId: actor.id, type: 'DECISION', decision: 'REJECTED', notes: body.internalNote || null },
    });
  });

  await audit({ action: 'application.rejected', entityType: 'Application', entityId: app.id, metadata: { reference: ref }, req });
  await notifyUser({
    userId: creatorUserId,
    type: 'APPLICATION_STATUS',
    title: 'Update on your application',
    body: `Application ${ref} was not successful at this time.`,
    link: '/app/application',
    email: {
      subject: `Update on application ${ref}`,
      category: 'application',
      heading: 'An update on your application',
      paragraphs: ['Thank you for taking the time to apply to BackerBridge. After careful review, we are unable to progress your application at this time.', `Reason: ${body.reason}`, 'You are welcome to contact us through your dashboard if you have questions.'],
      cta: { label: 'View Application', url: appLink('/app/application') },
    },
  });
  res.json({ ok: true, status: 'REJECTED' });
});

staffApplicationsRouter.post('/applications/:id/assign', requirePermission('applications.assign'), async (req, res) => {
  const app = await loadApp(firstParam(req.params.id) ?? '');
  const body = parseBody(
    z.object({
      staffUserId: z.string().min(1, 'Select a staff member.'),
      note: z.string().trim().max(500).optional().default(''),
      reason: z.string().trim().max(300).optional().default(''),
    }),
    req.body,
  );
  const target = await prisma.user.findUnique({ where: { id: body.staffUserId }, include: { role: { include: { permissions: { include: { permission: true } } } } } });
  if (!target || !target.role.isStaff || target.status !== 'ACTIVE') throw notFound('Staff member not found.');
  if (target.role.key !== 'SUPER_ADMIN' && !target.role.permissions.some((p) => p.permission.key === 'applications.view')) {
    throw unprocessable('That staff member does not have access to applications.', { staffUserId: 'Choose a reviewer, administrator or super administrator.' });
  }
  const actor = req.auth!.user;
  const ref = app.reference ?? 'application';
  const now = new Date();
  const previous = await prisma.staffAssignment.findFirst({
    where: { applicationId: app.id, active: true },
    include: { staff: { select: { id: true, fullName: true } } },
  });

  await prisma.$transaction(async (tx) => {
    await tx.staffAssignment.updateMany({ where: { applicationId: app.id, active: true }, data: { active: false, endedAt: now } });
    await tx.staffAssignment.create({
      data: { applicationId: app.id, staffId: target.id, assignedById: actor.id, note: body.note || null, reason: body.reason || null },
    });
    await tx.application.update({ where: { id: app.id }, data: { assignedToId: target.id } });
    await tx.applicationStatusHistory.create({
      data: {
        applicationId: app.id,
        fromStatus: app.status,
        toStatus: app.status,
        changedById: actor.id,
        note: `Your BackerBridge representative is now ${target.fullName}.`,
        visibleToCreator: true,
      },
    });
  });

  await audit({ action: 'application.assigned', entityType: 'Application', entityId: app.id, metadata: { reference: ref, assignedTo: target.id, previousStaffId: previous?.staffId ?? null, reason: body.reason || null }, req });
  await notifyUser({
    userId: target.id,
    type: 'ASSIGNMENT',
    title: `Application ${ref} assigned to you`,
    body: `${actor.fullName} assigned application ${ref} to you for review.`,
    link: `/staff/applications/${app.id}`,
  });
  if (previous && previous.staffId !== target.id) {
    await notifyUser({
      userId: previous.staffId,
      type: 'ASSIGNMENT',
      title: `Application ${ref} reassigned`,
      body: `${actor.fullName} transferred application ${ref} from you to ${target.fullName}.`,
      link: `/staff/applications/${app.id}`,
    });
  }
  res.json({ ok: true });
});
