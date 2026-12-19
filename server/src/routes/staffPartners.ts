import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/db.js';
import { config } from '../config.js';
import { badRequest, conflict, notFound, unprocessable } from '../lib/errors.js';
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
import { notifyStaffByPermission } from '../lib/notify.js';
import { requirePermission } from '../middleware/auth.js';
import {
  CONTENT_CATEGORIES,
  PARTNER_STATUSES,
  PARTNER_STATUS_LABELS,
  type PartnerStatus,
} from '../domain/constants.js';
import {
  getJurisdictionRulesMap,
  ruleOrUnknown,
  verificationState,
} from '../services/compliance.js';
import { documentMeta, storeDocument } from '../services/documentService.js';

export const staffPartnersRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 1 } });

const httpUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Enter a valid URL starting with http:// or https://');

const countryArray = z
  .array(z.string().trim().toUpperCase())
  .max(80)
  .transform((arr) => [...new Set(arr)])
  .refine((arr) => arr.every((c) => isValidCountryCode(c)), 'One or more country codes are invalid.');

function serializeVerification(v: {
  id: string;
  authority: string;
  licenseNumber: string;
  permittedJurisdictions: string;
  sourceUrls: string;
  evidenceSummary: string;
  method: string;
  verifiedAt: Date;
  expiresAt: Date;
  status: string;
  revokedAt: Date | null;
  revocationReason: string | null;
  notes: string | null;
  createdAt: Date;
  verifiedBy?: { id: string; fullName: string } | null;
  revokedBy?: { id: string; fullName: string } | null;
}) {
  return {
    id: v.id,
    authority: v.authority,
    licenseNumber: v.licenseNumber,
    permittedJurisdictions: JSON.parse(v.permittedJurisdictions) as string[],
    sourceUrls: JSON.parse(v.sourceUrls) as string[],
    evidenceSummary: v.evidenceSummary,
    method: v.method,
    verifiedAt: v.verifiedAt,
    expiresAt: v.expiresAt,
    status: v.status,
    revokedAt: v.revokedAt,
    revocationReason: v.revocationReason,
    notes: v.notes,
    createdAt: v.createdAt,
    verifiedBy: v.verifiedBy ?? null,
    revokedBy: v.revokedBy ?? null,
  };
}

// ---------------------------------------------------------------------------
// GET /api/staff/partners
// ---------------------------------------------------------------------------
const partnerListQuery = paginationSchema.extend({
  q: z.string().trim().max(120).optional(),
  status: z.enum(PARTNER_STATUSES).optional(),
  jurisdiction: z.string().length(2).optional(),
  verified: z.enum(['valid', 'invalid', 'none', 'any']).default('any'),
  sort: z.enum(['name', 'updated', 'created']).default('name'),
});

staffPartnersRouter.get('/partners', requirePermission('partners.view'), async (req, res) => {
  const q = parseQuery(partnerListQuery, req.query);
  const where: import('@prisma/client').Prisma.CasinoPartnerWhereInput = {};
  if (q.status) where.status = q.status;
  if (q.jurisdiction) where.operatingJurisdictions = { contains: `"${q.jurisdiction.toUpperCase()}"` };
  if (q.q) {
    where.OR = [
      { name: ciContains(q.q) },
      { contactName: ciContains(q.q) },
      { contactEmail: ciContains(q.q) },
      { licensingInfo: ciContains(q.q) },
    ];
  }
  const rows = await prisma.casinoPartner.findMany({
    where,
    orderBy: q.sort === 'name' ? { name: 'asc' } : q.sort === 'created' ? { createdAt: 'desc' } : { updatedAt: 'desc' },
    include: {
      verifications: { orderBy: { verifiedAt: 'desc' } },
      _count: { select: { opportunities: true } },
    },
  });

  const now = new Date();
  let items = rows.map((p) => {
    const state = verificationState(p.verifications, now);
    return {
      id: p.id,
      name: p.name,
      website: p.website,
      contactName: p.contactName,
      contactEmail: p.contactEmail,
      status: p.status,
      statusLabel: PARTNER_STATUS_LABELS[p.status as PartnerStatus] ?? p.status,
      verification: state.state,
      verificationExpiresAt: state.verification?.status === 'VALID' ? state.verification.expiresAt : null,
      permittedJurisdictions: state.state === 'VERIFIED' ? (JSON.parse(state.verification!.permittedJurisdictions) as string[]) : [],
      preferredCreatorCategories: JSON.parse(p.preferredCreatorCategories) as string[],
      opportunitiesCount: p._count.opportunities,
      updatedAt: p.updatedAt,
    };
  });

  if (q.verified === 'valid') items = items.filter((i) => i.verification === 'VERIFIED');
  else if (q.verified === 'invalid') items = items.filter((i) => i.verification === 'EXPIRED' || i.verification === 'REVOKED');
  else if (q.verified === 'none') items = items.filter((i) => i.verification === 'NONE');

  const total = items.length;
  const start = (q.page - 1) * q.pageSize;
  res.json({ ...paged(items.slice(start, start + q.pageSize), total, q.page, q.pageSize), serverTime: now });
});

// ---------------------------------------------------------------------------
// POST /api/staff/partners
// ---------------------------------------------------------------------------
const partnerBaseSchema = z.object({
  name: z.string().trim().min(2, 'Enter the casino or operator name.').max(140),
  website: httpUrl,
  contactName: z.string().trim().min(2, 'Enter a business contact name.').max(120),
  contactRole: z.string().trim().max(120).optional().default(''),
  contactEmail: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Enter a valid contact email.'),
  contactPhone: z.string().trim().max(40).optional().default(''),
  operatingJurisdictions: countryArray.optional().default([]),
  licensingInfo: z.string().trim().max(4000).optional().default(''),
  partnershipRequirements: z.string().trim().max(4000).optional().default(''),
  preferredCreatorCategories: z.array(z.enum(CONTENT_CATEGORIES)).max(20).optional().default([]),
  audienceRestrictions: z.string().trim().max(2000).optional().default(''),
  notes: z.string().trim().max(4000).optional().default(''),
});

staffPartnersRouter.post('/partners', requirePermission('partners.manage'), async (req, res) => {
  const body = parseBody(partnerBaseSchema, req.body);
  const partner = await prisma.casinoPartner.create({
    data: {
      name: body.name,
      website: body.website,
      contactName: body.contactName,
      contactRole: body.contactRole || null,
      contactEmail: body.contactEmail,
      contactPhone: body.contactPhone || null,
      status: 'PROSPECT',
      operatingJurisdictions: JSON.stringify(body.operatingJurisdictions),
      licensingInfo: body.licensingInfo || null,
      partnershipRequirements: body.partnershipRequirements || null,
      preferredCreatorCategories: JSON.stringify(body.preferredCreatorCategories),
      audienceRestrictions: body.audienceRestrictions || null,
      notes: body.notes || null,
      createdById: req.auth!.user.id,
    },
  });
  await audit({ action: 'partner.created', entityType: 'CasinoPartner', entityId: partner.id, metadata: { name: partner.name }, req });
  res.status(201).json({ id: partner.id });
});

// ---------------------------------------------------------------------------
// GET /api/staff/partners/:id
// ---------------------------------------------------------------------------
staffPartnersRouter.delete('/partners/:id', requirePermission('partners.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const partner = await prisma.casinoPartner.findUnique({
    where: { id },
    select: { id: true, name: true, _count: { select: { opportunities: true } } },
  });
  if (!partner) throw notFound('Partner not found.');
  if (partner._count.opportunities > 0) {
    throw conflict(
      `This partner has ${partner._count.opportunities} sponsorship opportunity(ies). Close or remove them before deleting the partner.`,
      'PARTNER_HAS_OPPORTUNITIES',
    );
  }
  await prisma.casinoPartner.delete({ where: { id } });
  await audit({ action: 'partner.deleted', entityType: 'CasinoPartner', entityId: id, metadata: { name: partner.name }, req });
  res.json({ ok: true });
});

staffPartnersRouter.get('/partners/:id', requirePermission('partners.view'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const partner = await prisma.casinoPartner.findUnique({
    where: { id },
    include: {
      createdBy: { select: { id: true, fullName: true } },
      verifications: {
        orderBy: { verifiedAt: 'desc' },
        include: { verifiedBy: { select: { id: true, fullName: true } }, revokedBy: { select: { id: true, fullName: true } } },
      },
      contactLogs: { orderBy: { contactDate: 'desc' }, include: { staff: { select: { id: true, fullName: true } } } },
      opportunities: {
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          reference: true,
          stage: true,
          complianceStatus: true,
          currency: true,
          proposedCompensationCents: true,
          updatedAt: true,
          creatorProfile: { select: { preferredName: true } },
        },
      },
      documents: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!partner) throw notFound('Partner not found.');

  const state = verificationState(partner.verifications);
  const rules = await getJurisdictionRulesMap();
  const jurisdictionNames = (codes: string[]) =>
    codes.map((c) => ({ code: c, name: countryName(c), partnerOperationsAllowed: ruleOrUnknown(rules, c).partnerOperationsAllowed }));

  res.json({
    partner: {
      id: partner.id,
      name: partner.name,
      website: partner.website,
      contactName: partner.contactName,
      contactRole: partner.contactRole,
      contactEmail: partner.contactEmail,
      contactPhone: partner.contactPhone,
      status: partner.status,
      statusLabel: PARTNER_STATUS_LABELS[partner.status as PartnerStatus] ?? partner.status,
      operatingJurisdictions: JSON.parse(partner.operatingJurisdictions) as string[],
      licensingInfo: partner.licensingInfo,
      partnershipRequirements: partner.partnershipRequirements,
      preferredCreatorCategories: JSON.parse(partner.preferredCreatorCategories) as string[],
      audienceRestrictions: partner.audienceRestrictions,
      notes: partner.notes,
      verifiedAt: partner.verifiedAt,
      createdBy: partner.createdBy,
      createdAt: partner.createdAt,
      updatedAt: partner.updatedAt,
    },
    verificationState: state.state,
    activeVerification: state.state === 'VERIFIED' ? serializeVerification(state.verification as never) : null,
    verifications: partner.verifications.map((v) => serializeVerification(v)),
    contactLogs: partner.contactLogs.map((c) => ({
      id: c.id,
      contactDate: c.contactDate,
      channel: c.channel,
      summary: c.summary,
      outcome: c.outcome,
      createdAt: c.createdAt,
      staff: c.staff,
    })),
    opportunities: partner.opportunities.map((o) => ({
      id: o.id,
      reference: o.reference,
      stage: o.stage,
      complianceStatus: o.complianceStatus,
      currency: o.currency,
      proposedCompensationCents: o.proposedCompensationCents,
      updatedAt: o.updatedAt,
      creatorName: o.creatorProfile.preferredName,
    })),
    documents: partner.documents.map((d) => ({ ...documentMeta(d), uploadedByStaff: true })),
    jurisdictionInfo: {
      operating: jurisdictionNames(JSON.parse(partner.operatingJurisdictions) as string[]),
      permitted: state.state === 'VERIFIED' ? jurisdictionNames(JSON.parse((state.verification as { permittedJurisdictions: string }).permittedJurisdictions) as string[]) : [],
    },
  });
});

// ---------------------------------------------------------------------------
// PATCH /api/staff/partners/:id
// ---------------------------------------------------------------------------
staffPartnersRouter.patch('/partners/:id', requirePermission('partners.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const partner = await prisma.casinoPartner.findUnique({ where: { id } });
  if (!partner) throw notFound('Partner not found.');
  const body = parseBody(partnerBaseSchema.partial(), req.body);

  const data: import('@prisma/client').Prisma.CasinoPartnerUpdateInput = {};
  if (body.name !== undefined) data.name = body.name;
  if (body.website !== undefined) data.website = body.website;
  if (body.contactName !== undefined) data.contactName = body.contactName;
  if (body.contactRole !== undefined) data.contactRole = body.contactRole || null;
  if (body.contactEmail !== undefined) data.contactEmail = body.contactEmail;
  if (body.contactPhone !== undefined) data.contactPhone = body.contactPhone || null;
  if (body.operatingJurisdictions !== undefined) data.operatingJurisdictions = JSON.stringify(body.operatingJurisdictions);
  if (body.licensingInfo !== undefined) data.licensingInfo = body.licensingInfo || null;
  if (body.partnershipRequirements !== undefined) data.partnershipRequirements = body.partnershipRequirements || null;
  if (body.preferredCreatorCategories !== undefined) data.preferredCreatorCategories = JSON.stringify(body.preferredCreatorCategories);
  if (body.audienceRestrictions !== undefined) data.audienceRestrictions = body.audienceRestrictions || null;
  if (body.notes !== undefined) data.notes = body.notes || null;

  await prisma.casinoPartner.update({ where: { id }, data });
  await audit({ action: 'partner.updated', entityType: 'CasinoPartner', entityId: id, metadata: { fields: Object.keys(body) }, req });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// POST /api/staff/partners/:id/status
// ---------------------------------------------------------------------------
staffPartnersRouter.post('/partners/:id/status', requirePermission('partners.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const partner = await prisma.casinoPartner.findUnique({ where: { id }, include: { verifications: true } });
  if (!partner) throw notFound('Partner not found.');
  const body = parseBody(
    z.object({ status: z.enum(PARTNER_STATUSES), note: z.string().trim().max(1000).optional().default('') }),
    req.body,
  );
  if (body.status === partner.status) throw conflict(`Partner status is already ${PARTNER_STATUS_LABELS[body.status]}.`, 'SAME_STATUS');

  if (['VERIFIED', 'ACTIVE_PARTNER'].includes(body.status)) {
    const state = verificationState(partner.verifications);
    if (state.state !== 'VERIFIED') {
      throw unprocessable('A current licence verification must be recorded before this partner can be marked Verified or Active.', {
        status: 'Record a valid, unexpired verification first.',
      });
    }
  }

  await prisma.$transaction([
    prisma.casinoPartner.update({ where: { id }, data: { status: body.status } }),
    prisma.partnerContactLog.create({
      data: {
        partnerId: id,
        staffId: req.auth!.user.id,
        contactDate: new Date(),
        channel: 'OTHER',
        summary: `Status changed: ${PARTNER_STATUS_LABELS[partner.status as PartnerStatus] ?? partner.status} → ${PARTNER_STATUS_LABELS[body.status]}`,
        outcome: body.note || null,
      },
    }),
  ]);
  await audit({ action: 'partner.status_changed', entityType: 'CasinoPartner', entityId: id, metadata: { from: partner.status, to: body.status, note: body.note }, req });

  if (['INACTIVE', 'REJECTED'].includes(body.status)) {
    const activeOpps = await prisma.sponsorshipOpportunity.count({
      where: { partnerId: id, stage: { notIn: ['CAMPAIGN_COMPLETED', 'DECLINED', 'CANCELLED'] } },
    });
    if (activeOpps > 0) {
      await notifyStaffByPermission(
        'opportunities.manage',
        {
          type: 'PARTNER_UPDATE',
          title: `Partner ${partner.name} marked ${PARTNER_STATUS_LABELS[body.status]}`,
          body: `${activeOpps} open sponsorship opportunit${activeOpps === 1 ? 'y is' : 'ies are'} affected. Compliance gates will block progression until resolved.`,
          link: `/staff/partners/${id}`,
        },
        { excludeUserId: req.auth!.user.id },
      );
    }
  }
  res.json({ ok: true, status: body.status });
});

// ---------------------------------------------------------------------------
// Verification workflow (record / revoke)
// ---------------------------------------------------------------------------
const verificationSchema = z.object({
  authority: z.string().trim().min(2, 'Enter the licensing authority.').max(160),
  licenseNumber: z.string().trim().min(2, 'Enter the licence number.').max(120),
  permittedJurisdictions: countryArray.refine((arr) => arr.length > 0, 'Select at least one permitted jurisdiction.'),
  sourceUrls: z
    .array(httpUrl)
    .min(1, 'Add at least one authoritative source URL.')
    .max(6),
  evidenceSummary: z.string().trim().min(20, 'Summarise the evidence checked (at least 20 characters).').max(4000),
  verifiedAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Enter a valid verification date.'),
  expiresAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Enter a valid review/expiry date.'),
  notes: z.string().trim().max(2000).optional().default(''),
  confirmChecked: z.literal(true, { message: 'You must confirm you checked authoritative licensing records.' }),
});

staffPartnersRouter.post('/partners/:id/verifications', requirePermission('partners.verify'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const partner = await prisma.casinoPartner.findUnique({ where: { id } });
  if (!partner) throw notFound('Partner not found.');
  const body = parseBody(verificationSchema, req.body);

  const verifiedAt = new Date(body.verifiedAt);
  const expiresAt = new Date(body.expiresAt);
  const now = new Date();
  if (verifiedAt.getTime() > now.getTime() + 24 * 60 * 60 * 1000) {
    throw unprocessable('Verification date cannot be in the future.', { verifiedAt: 'Date cannot be in the future.' });
  }
  if (expiresAt.getTime() <= verifiedAt.getTime()) {
    throw unprocessable('Review/expiry date must be after the verification date.', { expiresAt: 'Must be after the verification date.' });
  }
  if (expiresAt.getTime() <= now.getTime()) {
    throw unprocessable('Verification is already expired. Enter a future expiry date.', { expiresAt: 'Must be in the future.' });
  }

  const rules = await getJurisdictionRulesMap();
  const blocked = body.permittedJurisdictions.filter((c) => !ruleOrUnknown(rules, c).partnerOperationsAllowed);
  if (blocked.length > 0) {
    throw unprocessable(
      `These jurisdictions are restricted by current policy and cannot be included: ${blocked.map(countryName).join(', ')}.`,
      { permittedJurisdictions: 'Remove restricted jurisdictions.' },
    );
  }

  const verification = await prisma.$transaction(async (tx) => {
    const created = await tx.partnerVerification.create({
      data: {
        partnerId: id,
        authority: body.authority,
        licenseNumber: body.licenseNumber,
        permittedJurisdictions: JSON.stringify(body.permittedJurisdictions),
        sourceUrls: JSON.stringify(body.sourceUrls),
        evidenceSummary: body.evidenceSummary,
        verifiedAt,
        expiresAt,
        notes: body.notes || null,
        verifiedById: req.auth!.user.id,
      },
      include: { verifiedBy: { select: { id: true, fullName: true } }, revokedBy: { select: { id: true, fullName: true } } },
    });
    await tx.casinoPartner.update({ where: { id }, data: { verifiedAt } });
    return created;
  });

  await audit(
    {
      action: 'partner.verification_recorded',
      entityType: 'CasinoPartner',
      entityId: id,
      metadata: { verificationId: verification.id, authority: body.authority, licenseNumber: body.licenseNumber, permittedJurisdictions: body.permittedJurisdictions, expiresAt: expiresAt.toISOString() },
      req,
    },
  );
  res.status(201).json({ verification: serializeVerification(verification) });
});

staffPartnersRouter.post('/partners/:id/verifications/:verificationId/revoke', requirePermission('partners.verify'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const verificationId = firstParam(req.params.verificationId) ?? '';
  const verification = await prisma.partnerVerification.findUnique({ where: { id: verificationId }, include: { partner: true } });
  if (!verification || verification.partnerId !== id) throw notFound('Verification record not found.');
  if (verification.status !== 'VALID') throw conflict('This verification has already been revoked.', 'ALREADY_REVOKED');
  const body = parseBody(z.object({ reason: z.string().trim().min(5, 'Explain why the verification is being revoked.').max(1000) }), req.body);

  await prisma.partnerVerification.update({
    where: { id: verificationId },
    data: { status: 'REVOKED', revokedAt: new Date(), revokedById: req.auth!.user.id, revocationReason: body.reason },
  });
  await audit({ action: 'partner.verification_revoked', entityType: 'CasinoPartner', entityId: id, metadata: { verificationId, reason: body.reason }, req });

  const affected = await prisma.sponsorshipOpportunity.findMany({
    where: { partnerId: id, stage: { notIn: ['CAMPAIGN_COMPLETED', 'DECLINED', 'CANCELLED'] } },
    select: { id: true, reference: true },
  });
  if (affected.length > 0) {
    await notifyStaffByPermission(
      'opportunities.manage',
      {
        type: 'COMPLIANCE_ALERT',
        title: `Partner verification revoked — ${verification.partner.name}`,
        body: `${affected.length} open opportunity(ies) involving this partner are now blocked by compliance gates: ${affected.map((o) => o.reference).join(', ')}.`,
        link: `/staff/partners/${id}`,
      },
      { excludeUserId: req.auth!.user.id },
    );
  }
  res.json({ ok: true, affectedOpportunities: affected.map((o) => o.reference) });
});

// ---------------------------------------------------------------------------
// Contact history
// ---------------------------------------------------------------------------
staffPartnersRouter.post('/partners/:id/contacts', requirePermission('partners.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const partner = await prisma.casinoPartner.findUnique({ where: { id } });
  if (!partner) throw notFound('Partner not found.');
  const body = parseBody(
    z.object({
      contactDate: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Enter a valid contact date.'),
      channel: z.enum(['EMAIL', 'CALL', 'MEETING', 'VIDEO_CALL', 'OTHER']),
      summary: z.string().trim().min(3, 'Summarise the contact.').max(2000),
      outcome: z.string().trim().max(1000).optional().default(''),
    }),
    req.body,
  );
  const contactDate = new Date(body.contactDate);
  if (contactDate.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
    throw unprocessable('Contact date cannot be in the future.', { contactDate: 'Date cannot be in the future.' });
  }
  const log = await prisma.$transaction(async (tx) => {
    const created = await tx.partnerContactLog.create({
      data: { partnerId: id, staffId: req.auth!.user.id, contactDate, channel: body.channel, summary: body.summary, outcome: body.outcome || null },
      include: { staff: { select: { id: true, fullName: true } } },
    });
    if (partner.status === 'PROSPECT' && body.channel !== 'OTHER') {
      await tx.casinoPartner.update({ where: { id }, data: { status: 'CONTACTED' } });
    }
    return created;
  });
  await audit({ action: 'partner.contact_logged', entityType: 'CasinoPartner', entityId: id, metadata: { channel: body.channel, contactDate: contactDate.toISOString() }, req });
  res.status(201).json({
    contact: { id: log.id, contactDate: log.contactDate, channel: log.channel, summary: log.summary, outcome: log.outcome, createdAt: log.createdAt, staff: log.staff },
  });
});

// ---------------------------------------------------------------------------
// Partner evidence / documents (staff-only)
// ---------------------------------------------------------------------------
staffPartnersRouter.post('/partners/:id/files', requirePermission('partners.manage'), upload.single('file'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const partner = await prisma.casinoPartner.findUnique({ where: { id } });
  if (!partner) throw notFound('Partner not found.');
  if (!req.file) throw badRequest('No file was uploaded.', 'FILE_MISSING');
  const category = ['PARTNER_EVIDENCE', 'STAFF_DOCUMENT'].includes(String(req.body?.category)) ? String(req.body.category) : 'PARTNER_EVIDENCE';
  const doc = await storeDocument({
    file: req.file,
    uploadedById: req.auth!.user.id,
    ownerId: req.auth!.user.id,
    category,
    visibility: 'STAFF_ONLY',
    partnerId: id,
  });
  res.status(201).json({ document: { ...documentMeta(doc), uploadedByStaff: true } });
});

export { pageArgs };
