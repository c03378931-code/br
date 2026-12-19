import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/db.js';
import { config } from '../config.js';
import { AppError, badRequest, conflict, forbidden, notFound, unprocessable } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { firstParam, parseBody, parseQuery, paginationSchema, paged } from '../lib/helpers.js';
import { requireCreator, requireVerifiedEmail } from '../middleware/auth.js';
import {
  APPLICATION_STATUS_LABELS,
  CREATOR_VISIBLE_STAGES,
  EDITABLE_APPLICATION_STATUSES,
  PARTNERSHIP_STAGES,
  PARTNERSHIP_VISIBLE_STAGES,
  type ApplicationStatus,
} from '../domain/constants.js';
import { emptyApplicationData, type ApplicationData } from '../domain/application.js';
import {
  creatorTimeline,
  draftDataFromApplication,
  findCreatorApplication,
  saveDraft,
  submitApplication,
} from '../services/applicationService.js';
import { documentMeta, storeDocument, deleteDocument } from '../services/documentService.js';
import {
  createThreadByCreator,
  getThreadForCreator,
  listCreatorThreads,
  postMessage,
  creatorUnreadMessageCount,
} from '../services/messageService.js';
import { creatorOpportunityInclude, serializeCreatorOpportunity } from '../services/creatorView.js';
import { creatorPerformance } from '../services/performanceService.js';
import { createCreatorCasinoLink, deleteCreatorCasinoLink, listCreatorCasinoLinks } from '../services/casinoLinkService.js';
import { syncApplicationPipelineStatus } from '../services/opportunityService.js';
import { notifyStaffByPermission } from '../lib/notify.js';

export const creatorRouter = Router();
creatorRouter.use(requireCreator);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 1 } });

async function loadContext(req: import('express').Request) {
  const user = await prisma.user.findUnique({
    where: { id: req.auth!.user.id },
    include: { creatorProfile: true, role: true },
  });
  if (!user || !user.creatorProfile) throw notFound('Creator profile not found.');
  return { user, profile: user.creatorProfile };
}

function assertEmailVerified(req: import('express').Request): void {
  if (!req.auth!.user.emailVerifiedAt) {
    throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email address before continuing. Check your inbox or resend the verification email from your dashboard.');
  }
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
creatorRouter.get('/dashboard', async (req, res) => {
  const { user, profile } = await loadContext(req);
  const app = await findCreatorApplication(profile.id);
  const unreadMessages = await creatorUnreadMessageCount(user.id);

  const [notifications, unreadNotifications, opps, documentsCount] = await Promise.all([
    prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 5 }),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    prisma.sponsorshipOpportunity.findMany({
      where: { creatorProfileId: profile.id, sharedWithCreatorAt: { not: null }, stage: { in: CREATOR_VISIBLE_STAGES } },
      include: creatorOpportunityInclude,
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.document.count({ where: { ownerId: user.id } }),
  ]);

  const shared = opps.map(serializeCreatorOpportunity);
  const partnerships = shared.filter((o) => PARTNERSHIP_VISIBLE_STAGES.includes(o.stage));
  const openOffers = shared.filter((o) => o.canRespond);

  const timeline = app
    ? creatorTimeline(app)
        .slice(-4)
        .reverse()
    : [];

  const representative = app
    ? await prisma.staffAssignment.findFirst({
        where: { applicationId: app.id, active: true },
        include: { staff: { select: { fullName: true, role: { select: { name: true } } } } },
        orderBy: { createdAt: 'desc' },
      })
    : null;

  const actions: Array<{ kind: string; title: string; description: string; link: string; cta: string }> = [];
  if (!user.emailVerifiedAt) {
    actions.push({
      kind: 'verify_email',
      title: 'Verify your email address',
      description: 'Confirm your email so you can submit your application and exchange messages with our team.',
      link: '/app/settings',
      cta: 'Verify email',
    });
  }
  if (!app || app.status === 'DRAFT') {
    actions.push({
      kind: 'application',
      title: app && app.responses.length > 0 ? 'Continue your sponsorship application' : 'Start your sponsorship application',
      description: 'Complete all six sections — your progress saves automatically.',
      link: '/app/application',
      cta: 'Open application',
    });
  } else if (app.status === 'ADDITIONAL_INFO_REQUIRED') {
    actions.push({
      kind: 'info_required',
      title: 'Additional information requested',
      description: app.statusNote || 'Our review team needs more information before continuing your review.',
      link: '/app/application',
      cta: 'Update application',
    });
  }
  for (const offer of openOffers) {
    actions.push({
      kind: 'offer',
      title: `Review sponsorship offer from ${offer.partnerName}`,
      description: `${offer.campaignTypeLabel} · ${offer.campaignDuration}`,
      link: '/app/opportunities',
      cta: 'Review offer',
    });
  }
  for (const p of partnerships) {
    if (p.contract?.needsSignature) {
      actions.push({
        kind: 'sign_contract',
        title: `Sign sponsorship agreement with ${p.partnerName}`,
        description: 'Your agreement is ready for review and signature.',
        link: `/app/partnerships/${p.id}`,
        cta: 'Review & sign',
      });
    }
    const revision = p.campaign?.deliverables.find((d) => d.status === 'REVISION_REQUESTED');
    if (revision) {
      actions.push({
        kind: 'deliverable',
        title: `Revise deliverable: ${revision.title}`,
        description: revision.reviewNote || 'BackerBridge requested changes to your submission.',
        link: `/app/partnerships/${p.id}`,
        cta: 'Open partnership',
      });
    }
  }

  res.json({
    profile: {
      fullName: user.fullName,
      email: user.email,
      emailVerified: !!user.emailVerifiedAt,
      preferredName: profile.preferredName,
      country: profile.country,
      timezone: profile.timezone,
    },
    application: app
      ? {
          id: app.id,
          reference: app.reference,
          status: app.status,
          statusLabel: APPLICATION_STATUS_LABELS[app.status as ApplicationStatus] ?? app.status,
          statusNote: app.statusNote,
          submittedAt: app.lastSubmittedAt,
          updatedAt: app.updatedAt,
          revision: app.revision,
          timeline,
        }
      : null,
    representative: representative
      ? {
          fullName: representative.staff.fullName,
          roleName: representative.staff.role.name,
          assignedAt: representative.createdAt,
          contactMethod: profile.contactMethod,
          latestUpdate: timeline[0]?.note ?? null,
        }
      : null,
    stats: {
      unreadMessages,
      unreadNotifications,
      openOffers: openOffers.length,
      activePartnerships: partnerships.filter((p) => ['PARTNERSHIP_CONFIRMED', 'CAMPAIGN_ACTIVE'].includes(p.stage)).length,
      documents: documentsCount,
      opportunities: shared.length,
    },
    actions,
    opportunities: shared.slice(0, 3),
    partnerships: partnerships.slice(0, 3),
    notifications,
  });
});

// ---------------------------------------------------------------------------
// Application (six-step wizard, autosave draft)
// ---------------------------------------------------------------------------
async function applicationResponse(req: import('express').Request) {
  const { user, profile } = await loadContext(req);
  const app = await findCreatorApplication(profile.id);
  const prefill: Partial<ApplicationData['personal']> = {
    legalName: user.fullName,
    preferredName: profile.preferredName ?? user.fullName.split(' ')[0],
    email: user.email,
    country: profile.country,
    timezone: profile.timezone,
    contactMethod: profile.contactMethod,
  };
  const data = draftDataFromApplication(app, prefill);
  if (app) {
    data.personal.legalName = data.personal.legalName || user.fullName;
    data.personal.email = user.email;
    data.personal.country = profile.country;
  }
  const editable = !app || EDITABLE_APPLICATION_STATUSES.includes(app.status);
  const timeline = app
    ? app.statusHistory
        .filter((h) => h.visibleToCreator)
        .map((h) => ({
          id: h.id,
          toStatus: h.toStatus,
          statusLabel: APPLICATION_STATUS_LABELS[h.toStatus as ApplicationStatus] ?? h.toStatus,
          note: h.note,
          createdAt: h.createdAt,
        }))
    : [];
  return {
    user,
    profile,
    application: app
      ? {
          id: app.id,
          reference: app.reference,
          status: app.status,
          statusLabel: APPLICATION_STATUS_LABELS[app.status as ApplicationStatus] ?? app.status,
          statusNote: app.statusNote,
          revision: app.revision,
          currentStep: app.currentStep,
          submittedAt: app.submittedAt,
          lastSubmittedAt: app.lastSubmittedAt,
          updatedAt: app.updatedAt,
          editable,
        }
      : null,
    data,
    editable,
    timeline,
    documents: app
      ? app.documents
          .filter((d) => d.category === 'ANALYTICS_SCREENSHOT' || d.category === 'SUPPORTING_DOCUMENT')
          .map((d) => documentMeta(d))
      : [],
  };
}

creatorRouter.get('/application', async (req, res) => {
  res.json(await applicationResponse(req));
});

const draftBodySchema = z.object({
  data: z.unknown(),
  currentStep: z.coerce.number().int().min(1).max(6).optional(),
});

creatorRouter.put('/application/draft', async (req, res) => {
  const { user, profile } = await loadContext(req);
  const body = parseBody(draftBodySchema, req.body);
  const result = await saveDraft({
    userId: user.id,
    profileId: profile.id,
    email: user.email,
    country: profile.country,
    input: body.data,
    currentStep: body.currentStep,
  });
  res.json({
    savedAt: new Date().toISOString(),
    application: { id: result.application.id, status: result.application.status, currentStep: result.application.currentStep },
    data: result.data,
  });
});

creatorRouter.post('/application/submit', requireVerifiedEmail, async (req, res) => {
  const { user, profile } = await loadContext(req);
  const body = parseBody(draftBodySchema, req.body);
  const result = await submitApplication({
    userId: user.id,
    profileId: profile.id,
    email: user.email,
    country: profile.country,
    input: body.data,
    currentStep: 6,
    req,
  });
  res.status(201).json({
    ok: true,
    reference: result.reference,
    applicationId: result.application.id,
    resubmission: result.resubmission,
    status: 'PENDING_REVIEW',
  });
});

// ---------------------------------------------------------------------------
// Creator experience reviews (published only after human moderation)
// ---------------------------------------------------------------------------
creatorRouter.get('/reviews/me', async (req, res) => {
  const { profile } = await loadContext(req);
  const [submittedApplication, review] = await Promise.all([
    prisma.application.findFirst({ where: { creatorProfileId: profile.id, status: { not: 'DRAFT' } }, select: { id: true } }),
    prisma.creatorReview.findUnique({ where: { creatorUserId: req.auth!.user.id }, select: { id: true, displayName: true, rating: true, title: true, body: true, status: true, createdAt: true } }),
  ]);
  res.json({
    hasEligibleExperience: !!submittedApplication,
    canSubmit: !!submittedApplication && (!review || review.status === 'REJECTED'),
    review,
  });
});

creatorRouter.post('/reviews', requireVerifiedEmail, async (req, res) => {
  const { profile } = await loadContext(req);
  const body = parseBody(z.object({
    displayName: z.string().trim().min(2, 'Enter the name to display.').max(60),
    rating: z.coerce.number().int().min(1).max(5),
    title: z.string().trim().min(3, 'Add a short review title.').max(100),
    body: z.string().trim().min(20, 'Please write at least 20 characters about your experience.').max(2000),
    consentToPublish: z.literal(true, { message: 'Please confirm your review may be published after moderation.' }),
  }), req.body);
  const submittedApplication = await prisma.application.findFirst({ where: { creatorProfileId: profile.id, status: { not: 'DRAFT' } }, select: { id: true } });
  if (!submittedApplication) throw forbidden('Submit a BackerBridge application before reviewing your experience.');

  const existing = await prisma.creatorReview.findUnique({ where: { creatorUserId: req.auth!.user.id } });
  if (existing && existing.status !== 'REJECTED') {
    throw conflict(existing.status === 'APPROVED' ? 'You already have a published review.' : 'Your review is awaiting moderation.', 'REVIEW_ALREADY_EXISTS');
  }
  const review = existing
    ? await prisma.creatorReview.update({
        where: { id: existing.id },
        data: { displayName: body.displayName, rating: body.rating, title: body.title, body: body.body, status: 'PENDING', moderationNote: null, moderatedById: null, moderatedAt: null },
      })
    : await prisma.creatorReview.create({
        data: { creatorUserId: req.auth!.user.id, displayName: body.displayName, rating: body.rating, title: body.title, body: body.body },
      });
  await audit({ action: 'creator.review_submitted', entityType: 'CreatorReview', entityId: review.id, metadata: { rating: body.rating, resubmission: !!existing }, req });
  res.status(201).json({ ok: true, review: { id: review.id, status: review.status, createdAt: review.createdAt } });
});

// ---------------------------------------------------------------------------
// Profile & settings
// ---------------------------------------------------------------------------
creatorRouter.get('/profile', async (req, res) => {
  const { user, profile } = await loadContext(req);
  res.json({
    fullName: user.fullName,
    email: user.email,
    emailVerified: !!user.emailVerifiedAt,
    mfaEnabled: user.mfaEnabled,
    preferredName: profile.preferredName,
    country: profile.country,
    timezone: profile.timezone,
    contactMethod: profile.contactMethod,
    createdAt: user.createdAt,
  });
});

const profileSchema = z.object({
  preferredName: z.string().trim().min(1, 'Enter a preferred name.').max(80).optional(),
  timezone: z
    .string()
    .trim()
    .max(64)
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
        return true;
      } catch {
        return false;
      }
    }, 'Select a valid time zone.')
    .optional(),
  contactMethod: z.enum(['EMAIL', 'PHONE', 'OTHER']).optional(),
});

creatorRouter.patch('/profile', async (req, res) => {
  const { user, profile } = await loadContext(req);
  const body = parseBody(profileSchema, req.body);
  const updated = await prisma.creatorProfile.update({
    where: { id: profile.id },
    data: {
      ...(body.preferredName !== undefined ? { preferredName: body.preferredName } : {}),
      ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
      ...(body.contactMethod !== undefined ? { contactMethod: body.contactMethod } : {}),
    },
  });
  await audit({ action: 'creator.profile_updated', entityType: 'CreatorProfile', entityId: profile.id, metadata: { fields: Object.keys(body) }, req });
  res.json({ ok: true, profile: { preferredName: updated.preferredName, timezone: updated.timezone, contactMethod: updated.contactMethod } });
});

// ---------------------------------------------------------------------------
// File uploads (analytics screenshots, supporting documents, message attachments)
// ---------------------------------------------------------------------------
const CREATOR_UPLOAD_LIMITS: Record<string, { max: number; section: string }> = {
  ANALYTICS_SCREENSHOT: { max: 8, section: 'ANALYTICS' },
  SUPPORTING_DOCUMENT: { max: 5, section: 'ADDITIONAL' },
};

creatorRouter.post('/files', upload.single('file'), async (req, res) => {
  const { user, profile } = await loadContext(req);
  if (!req.file) throw badRequest('No file was uploaded.', 'FILE_MISSING');
  const category = String(req.body?.category ?? '');
  if (!['ANALYTICS_SCREENSHOT', 'SUPPORTING_DOCUMENT', 'MESSAGE_ATTACHMENT'].includes(category)) {
    throw unprocessable('Unsupported upload category.', { category: 'Invalid category.' });
  }

  let applicationId: string | null = null;
  let section: string | null = null;

  if (category !== 'MESSAGE_ATTACHMENT') {
    let app = await prisma.application.findFirst({ where: { creatorProfileId: profile.id }, orderBy: { createdAt: 'desc' } });
    if (app && !EDITABLE_APPLICATION_STATUSES.includes(app.status)) {
      throw conflict('Documents can only be added while your application is editable. Send additional files through Messages instead.', 'APPLICATION_LOCKED');
    }
    if (!app) {
      app = await prisma.application.create({ data: { creatorProfileId: profile.id, status: 'DRAFT' } });
    }
    const limits = CREATOR_UPLOAD_LIMITS[category];
    const count = await prisma.document.count({ where: { applicationId: app.id, category } });
    if (count >= limits.max) {
      throw conflict(`You can upload up to ${limits.max} ${category === 'ANALYTICS_SCREENSHOT' ? 'analytics screenshots' : 'supporting documents'}.`, 'UPLOAD_LIMIT_REACHED');
    }
    applicationId = app.id;
    section = limits.section;
  }

  const doc = await storeDocument({
    file: req.file,
    uploadedById: user.id,
    ownerId: user.id,
    category,
    visibility: 'CREATOR_AND_STAFF',
    creatorProfileId: profile.id,
    applicationId,
    section,
  });
  res.status(201).json({ document: documentMeta(doc) });
});

creatorRouter.delete('/files/:id', async (req, res) => {
  const { user, profile } = await loadContext(req);
  const doc = await prisma.document.findUnique({ where: { id: firstParam(req.params.id) ?? '' } });
  if (!doc || doc.ownerId !== user.id || doc.creatorProfileId !== profile.id) throw notFound('Document not found.');

  if (doc.category === 'MESSAGE_ATTACHMENT') {
    if (doc.messageId) throw conflict('Attachments that have already been sent cannot be removed.', 'DOCUMENT_LOCKED');
  } else if (doc.applicationId) {
    const app = await prisma.application.findUnique({ where: { id: doc.applicationId } });
    if (!app || !EDITABLE_APPLICATION_STATUSES.includes(app.status)) {
      throw conflict('Documents attached to a submitted application cannot be removed.', 'DOCUMENT_LOCKED');
    }
  } else {
    throw forbidden('This document cannot be removed.');
  }

  await deleteDocument(doc);
  await audit({ action: 'document.deleted', entityType: 'Document', entityId: doc.id, metadata: { category: doc.category }, req });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------
creatorRouter.get('/threads', async (req, res) => {
  const { user } = await loadContext(req);
  res.json({ items: await listCreatorThreads(user.id) });
});

creatorRouter.post('/threads', requireVerifiedEmail, async (req, res) => {
  const { user } = await loadContext(req);
  const body = parseBody(
    z.object({
      subject: z.string().trim().max(120).optional(),
      body: z.string().trim().min(1, 'Write a message.').max(5000),
      attachmentIds: z.array(z.string()).max(5).optional(),
    }),
    req.body,
  );
  const result = await createThreadByCreator({ id: user.id, fullName: user.fullName }, body);
  res.status(201).json(result);
});

creatorRouter.get('/threads/:threadId', async (req, res) => {
  const { user } = await loadContext(req);
  res.json(await getThreadForCreator(firstParam(req.params.threadId) ?? '', user.id));
});

creatorRouter.post('/threads/:threadId/messages', async (req, res) => {
  assertEmailVerified(req);
  const { user } = await loadContext(req);
  const body = parseBody(
    z.object({
      body: z.string().trim().max(5000).default(''),
      attachmentIds: z.array(z.string()).max(5).optional(),
    }),
    req.body,
  );
  const threadId = firstParam(req.params.threadId) ?? '';
  const result = await postMessage(threadId, { id: user.id, fullName: user.fullName, isStaff: false, roleKey: 'CREATOR' }, { body: body.body, internal: false, attachmentIds: body.attachmentIds });
  res.status(201).json(result);
});

// ---------------------------------------------------------------------------
// Opportunities & partnerships
// ---------------------------------------------------------------------------
creatorRouter.get('/opportunities', async (req, res) => {
  const { profile } = await loadContext(req);
  const opps = await prisma.sponsorshipOpportunity.findMany({
    where: { creatorProfileId: profile.id, sharedWithCreatorAt: { not: null }, stage: { in: CREATOR_VISIBLE_STAGES } },
    include: creatorOpportunityInclude,
    orderBy: { updatedAt: 'desc' },
  });
  res.json({ items: opps.map(serializeCreatorOpportunity) });
});

creatorRouter.get('/opportunities/:id', async (req, res) => {
  const { profile } = await loadContext(req);
  const opp = await prisma.sponsorshipOpportunity.findUnique({
    where: { id: firstParam(req.params.id) ?? '' },
    include: creatorOpportunityInclude,
  });
  if (!opp || opp.creatorProfileId !== profile.id || !opp.sharedWithCreatorAt || !CREATOR_VISIBLE_STAGES.includes(opp.stage)) {
    throw notFound('Opportunity not found.');
  }
  res.json({ opportunity: serializeCreatorOpportunity(opp) });
});

creatorRouter.post('/opportunities/:id/respond', async (req, res) => {
  const { user, profile } = await loadContext(req);
  const body = parseBody(
    z.object({
      decision: z.enum(['ACCEPTED', 'DECLINED']),
      note: z.string().trim().max(1000).optional().default(''),
    }),
    req.body,
  );
  const oppId = firstParam(req.params.id) ?? '';
  const opp = await prisma.sponsorshipOpportunity.findUnique({ where: { id: oppId }, include: { partner: { select: { name: true } } } });
  if (!opp || opp.creatorProfileId !== profile.id || !opp.sharedWithCreatorAt) throw notFound('Opportunity not found.');
  if (opp.stage !== 'CREATOR_REVIEWING_OFFER' || opp.creatorDecision !== 'PENDING') {
    throw conflict('This offer is no longer awaiting your response.', 'OFFER_NOT_PENDING');
  }

  const now = new Date();
  const note = body.note || null;
  await prisma.$transaction(async (tx) => {
    if (body.decision === 'ACCEPTED') {
      await tx.sponsorshipOpportunity.update({
        where: { id: opp.id },
        data: { creatorDecision: 'ACCEPTED', creatorDecisionAt: now, creatorResponseNote: note },
      });
      await tx.sponsorshipStageHistory.create({
        data: { opportunityId: opp.id, fromStage: opp.stage, toStage: opp.stage, changedById: user.id, note: `Creator accepted the offer.${note ? ` Note: ${note}` : ''}` },
      });
    } else {
      await tx.sponsorshipOpportunity.update({
        where: { id: opp.id },
        data: { creatorDecision: 'DECLINED', creatorDecisionAt: now, creatorResponseNote: note, stage: 'DECLINED', stageChangedAt: now, closedAt: now },
      });
      await tx.sponsorshipStageHistory.create({
        data: { opportunityId: opp.id, fromStage: opp.stage, toStage: 'DECLINED', changedById: user.id, note: `Creator declined the offer.${note ? ` Reason: ${note}` : ''}` },
      });
      await syncApplicationPipelineStatus(profile.id, tx);
    }
  });

  await audit({ action: 'opportunity.creator_responded', entityType: 'SponsorshipOpportunity', entityId: opp.id, metadata: { decision: body.decision }, req });
  await notifyStaffByPermission(
    'opportunities.manage',
    {
      type: 'OPPORTUNITY_UPDATE',
      title: `Creator ${body.decision === 'ACCEPTED' ? 'accepted' : 'declined'} offer — ${opp.reference}`,
      body: `${profile.preferredName ?? 'Creator'} ${body.decision === 'ACCEPTED' ? 'accepted' : 'declined'} the ${opp.partner.name} offer.${note ? ` Note: ${note.slice(0, 200)}` : ''}`,
      link: `/staff/opportunities/${opp.id}`,
    },
    { excludeUserId: user.id },
  );
  res.json({ ok: true, decision: body.decision });
});

creatorRouter.get('/partnerships', async (req, res) => {
  const { profile } = await loadContext(req);
  const opps = await prisma.sponsorshipOpportunity.findMany({
    where: { creatorProfileId: profile.id, sharedWithCreatorAt: { not: null }, stage: { in: PARTNERSHIP_VISIBLE_STAGES } },
    include: creatorOpportunityInclude,
    orderBy: { updatedAt: 'desc' },
  });
  res.json({ items: opps.map(serializeCreatorOpportunity) });
});

creatorRouter.get('/partnerships/:id', async (req, res) => {
  const { profile } = await loadContext(req);
  const opp = await prisma.sponsorshipOpportunity.findUnique({
    where: { id: firstParam(req.params.id) ?? '' },
    include: creatorOpportunityInclude,
  });
  if (!opp || opp.creatorProfileId !== profile.id || !opp.sharedWithCreatorAt || !PARTNERSHIP_VISIBLE_STAGES.includes(opp.stage)) {
    throw notFound('Partnership not found.');
  }
  const partnerContact = await prisma.casinoPartner.findUnique({ where: { id: opp.partnerId }, select: { website: true } });
  res.json({ partnership: { ...serializeCreatorOpportunity(opp), partnerWebsite: partnerContact?.website ?? null } });
});

creatorRouter.get('/performance', async (req, res) => {
  const { user } = await loadContext(req);
  res.json(await creatorPerformance(user.id));
});

creatorRouter.get('/casino-links', async (req, res) => {
  const { user } = await loadContext(req);
  res.json({ items: await listCreatorCasinoLinks(user.id) });
});

creatorRouter.post('/casino-links', requireVerifiedEmail, async (req, res) => {
  const { user } = await loadContext(req);
  const body = parseBody(
    z.object({
      opportunityId: z.string().max(60).optional().nullable(),
      affiliateId: z.string().trim().min(2).max(120),
      affiliateLink: z.string().trim().max(500).optional().nullable(),
    }),
    req.body,
  );
  const link = await createCreatorCasinoLink(user.id, body);
  await audit({ action: 'affiliate_link.submitted', entityType: 'CasinoAccountLink', entityId: link.id, metadata: { partnerId: link.partnerId, opportunityId: link.opportunityId }, req });
  res.status(201).json({ link });
});

creatorRouter.delete('/casino-links/:id', async (req, res) => {
  const { user } = await loadContext(req);
  const id = firstParam(req.params.id) ?? '';
  await deleteCreatorCasinoLink(user.id, id);
  await audit({ action: 'affiliate_link.withdrawn', entityType: 'CasinoAccountLink', entityId: id, req });
  res.json({ ok: true });
});

creatorRouter.post('/contracts/:contractId/sign', async (req, res) => {
  const { user, profile } = await loadContext(req);
  const body = parseBody(
    z.object({
      signatureName: z.string().trim().min(2, 'Type your full name to sign.').max(120),
      consent: z.literal(true, { message: 'You must agree to sign this agreement electronically.' }),
    }),
    req.body,
  );
  const contract = await prisma.sponsorshipContract.findUnique({
    where: { id: firstParam(req.params.contractId) ?? '' },
    include: { opportunity: true },
  });
  if (!contract || contract.opportunity.creatorProfileId !== profile.id || !contract.opportunity.sharedWithCreatorAt) {
    throw notFound('Contract not found.');
  }
  if (contract.status !== 'SENT') {
    throw conflict('This agreement is not awaiting your signature.', 'CONTRACT_NOT_SIGNABLE');
  }
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.sponsorshipContract.update({
      where: { id: contract.id },
      data: { status: 'CREATOR_SIGNED', creatorSignedAt: now, creatorSignedName: body.signatureName },
    });
    await tx.sponsorshipOpportunity.update({ where: { id: contract.opportunityId }, data: { contractStatus: 'CREATOR_SIGNED' } });
  });
  await audit(
    { action: 'contract.creator_signed', entityType: 'SponsorshipContract', entityId: contract.id, metadata: { opportunityId: contract.opportunityId, signedName: body.signatureName }, req },
  );
  await notifyStaffByPermission(
    'opportunities.manage',
    {
      type: 'CONTRACT_MILESTONE',
      title: `Contract signed by creator — ${contract.opportunity.reference}`,
      body: `${profile.preferredName ?? user.fullName} signed “${contract.title}”. Record the partner countersignature to fully execute the agreement.`,
      link: `/staff/opportunities/${contract.opportunityId}`,
    },
    { excludeUserId: user.id },
  );
  res.json({ ok: true });
});

creatorRouter.post('/deliverables/:id/submit', async (req, res) => {
  const { user, profile } = await loadContext(req);
  const body = parseBody(
    z.object({
      note: z.string().trim().min(3, 'Describe what you delivered.').max(2000),
      url: z
        .string()
        .trim()
        .max(500)
        .optional()
        .default('')
        .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'Enter a valid URL starting with http(s)://'),
    }),
    req.body,
  );
  const deliverable = await prisma.campaignDeliverable.findUnique({
    where: { id: firstParam(req.params.id) ?? '' },
    include: { campaign: { include: { opportunity: true } } },
  });
  if (!deliverable || deliverable.campaign.opportunity.creatorProfileId !== profile.id || !deliverable.campaign.opportunity.sharedWithCreatorAt) {
    throw notFound('Deliverable not found.');
  }
  if (!['PENDING', 'REVISION_REQUESTED'].includes(deliverable.status)) {
    throw conflict('This deliverable cannot be submitted in its current state.', 'DELIVERABLE_NOT_SUBMITTABLE');
  }
  if (!['LIVE', 'PAUSED'].includes(deliverable.campaign.status)) {
    throw conflict('Deliverables can only be submitted while the campaign is live.', 'CAMPAIGN_NOT_LIVE');
  }
  await prisma.campaignDeliverable.update({
    where: { id: deliverable.id },
    data: {
      status: 'SUBMITTED',
      submissionNote: body.note,
      submissionUrl: body.url || null,
      submittedAt: new Date(),
    },
  });
  await audit({ action: 'deliverable.submitted', entityType: 'CampaignDeliverable', entityId: deliverable.id, metadata: { campaignId: deliverable.campaignId }, req });
  await notifyStaffByPermission(
    'opportunities.manage',
    {
      type: 'CAMPAIGN_UPDATE',
      title: `Deliverable submitted — ${deliverable.campaign.opportunity.reference}`,
      body: `${profile.preferredName ?? user.fullName} submitted “${deliverable.title}” for review.`,
      link: `/staff/opportunities/${deliverable.campaign.opportunityId}`,
    },
    { excludeUserId: user.id },
  );
  res.json({ ok: true });
});

// Re-export for convenience elsewhere
export { paged, parseQuery, paginationSchema, emptyApplicationData };
