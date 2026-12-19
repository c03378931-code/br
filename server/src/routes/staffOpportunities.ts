import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { badRequest } from '../lib/errors.js';
import { storeDocument, documentMeta } from '../services/documentService.js';
import { prisma } from '../lib/db.js';
import { conflict, notFound, unprocessable } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import {
  ciContains,
  firstParam,
  pageArgs,
  paged,
  parseBody,
  parseQuery,
  paginationSchema,
} from '../lib/helpers.js';
import { opportunityReference } from '../lib/crypto.js';
import { notifyStaffByPermission, notifyUser } from '../lib/notify.js';
import { requirePermission } from '../middleware/auth.js';
import {
  ALL_OPPORTUNITY_STAGES,
  APPROVED_APPLICATION_STATUSES,
  CAMPAIGN_DURATIONS,
  CAMPAIGN_TYPES,
  COMPLIANCE_CHECKS_META,
  CONTRACT_STATUS_LABELS,
  CURRENCIES,
  STAGE_LABELS,
  type ComplianceCheckKey,
  type OpportunityStage,
} from '../domain/constants.js';
import {
  applicationDataFromApplication,
  evaluateOpportunityEligibility,
  manualChecksFromJson,
  opportunityComplianceInclude,
  verificationState,
} from '../services/compliance.js';
import {
  buildMachineContext,
  loadOpportunityDetail,
  loadOpportunityForMachine,
  latestContract,
  transitionOpportunity,
} from '../services/opportunityService.js';
import { getAllowedTransitions } from '../domain/opportunityMachine.js';
import { applicationInclude } from '../services/applicationService.js';

export const staffOpportunitiesRouter = Router();

export function complianceBadge(e: { complianceValid: boolean; complianceApproved: boolean; autoOk: boolean }): 'VALID' | 'INVALID' | 'BLOCKED' | 'PENDING' {
  if (e.complianceValid) return 'VALID';
  if (e.complianceApproved) return 'INVALID';
  if (!e.autoOk) return 'BLOCKED';
  return 'PENDING';
}

export function serializeContract(c: {
  id: string;
  opportunityId: string;
  title: string;
  status: string;
  valueCents: number;
  currency: string;
  commissionRateBps: number;
  commissionCents: number;
  paymentTerms: string | null;
  disclosureTerms: string | null;
  effectiveDate: Date | null;
  endDate: Date | null;
  creatorSignedAt: Date | null;
  creatorSignedName: string | null;
  partnerSignedAt: Date | null;
  partnerSignedName: string | null;
  partnerSignatoryRole: string | null;
  executedAt: Date | null;
  terminatedAt: Date | null;
  terminationReason: string | null;
  executedDocumentId: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy?: { id: string; fullName: string } | null;
}) {
  return {
    id: c.id,
    opportunityId: c.opportunityId,
    title: c.title,
    status: c.status,
    statusLabel: CONTRACT_STATUS_LABELS[c.status] ?? c.status,
    valueCents: c.valueCents,
    currency: c.currency,
    commissionRateBps: c.commissionRateBps,
    commissionCents: c.commissionCents,
    paymentTerms: c.paymentTerms,
    disclosureTerms: c.disclosureTerms,
    effectiveDate: c.effectiveDate,
    endDate: c.endDate,
    creatorSignedAt: c.creatorSignedAt,
    creatorSignedName: c.creatorSignedName,
    partnerSignedAt: c.partnerSignedAt,
    partnerSignedName: c.partnerSignedName,
    partnerSignatoryRole: c.partnerSignatoryRole,
    executedAt: c.executedAt,
    terminatedAt: c.terminatedAt,
    terminationReason: c.terminationReason,
    executedDocumentId: c.executedDocumentId,
    notes: c.notes,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    createdBy: c.createdBy ?? null,
  };
}

// ---------------------------------------------------------------------------
// GET /api/staff/opportunities
// ---------------------------------------------------------------------------
const listQuery = paginationSchema.extend({
  q: z.string().trim().max(120).optional(),
  stage: z.enum(ALL_OPPORTUNITY_STAGES).optional(),
  compliance: z.enum(['valid', 'pending', 'blocked', 'invalid']).optional(),
  assignedTo: z.string().max(60).optional(),
  partnerId: z.string().max(60).optional(),
  creatorProfileId: z.string().max(60).optional(),
  sort: z.enum(['updated', 'newest', 'value']).default('updated'),
});

staffOpportunitiesRouter.get('/opportunities', requirePermission('opportunities.view'), async (req, res) => {
  const q = parseQuery(listQuery, req.query);
  const and: import('@prisma/client').Prisma.SponsorshipOpportunityWhereInput[] = [];
  if (q.stage) and.push({ stage: q.stage });
  if (q.partnerId) and.push({ partnerId: q.partnerId });
  if (q.creatorProfileId) and.push({ creatorProfileId: q.creatorProfileId });
  if (q.assignedTo) {
    if (q.assignedTo === 'me') and.push({ assignedToId: req.auth!.user.id });
    else if (q.assignedTo === 'unassigned') and.push({ assignedToId: null });
    else and.push({ assignedToId: q.assignedTo });
  }
  if (q.q) {
    and.push({
      OR: [
        { reference: ciContains(q.q) },
        { partner: { name: ciContains(q.q) } },
        { creatorProfile: { preferredName: ciContains(q.q) } },
        { creatorProfile: { user: { fullName: ciContains(q.q) } } },
        { creatorProfile: { user: { email: ciContains(q.q) } } },
      ],
    });
  }
  const where: import('@prisma/client').Prisma.SponsorshipOpportunityWhereInput = and.length ? { AND: and } : {};
  const orderBy: import('@prisma/client').Prisma.SponsorshipOpportunityOrderByWithRelationInput[] =
    q.sort === 'newest'
      ? [{ createdAt: 'desc' }]
      : q.sort === 'value'
        ? [{ proposedCompensationCents: 'desc' }, { updatedAt: 'desc' }]
        : [{ updatedAt: 'desc' }];

  const [rows, total] = await Promise.all([
    prisma.sponsorshipOpportunity.findMany({
      where,
      orderBy,
      ...pageArgs(q.page, q.pageSize),
      include: {
        ...opportunityComplianceInclude,
        assignedTo: { select: { id: true, fullName: true } },
        contracts: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    }),
    prisma.sponsorshipOpportunity.count({ where }),
  ]);

  let items = [];
  for (const o of rows) {
    const eligibility = await evaluateOpportunityEligibility(o);
    items.push({
      id: o.id,
      reference: o.reference,
      stage: o.stage,
      stageLabel: STAGE_LABELS[o.stage as OpportunityStage] ?? o.stage,
      partner: { id: o.partner.id, name: o.partner.name, status: o.partner.status },
      creator: {
        profileId: o.creatorProfileId,
        name: o.creatorProfile.preferredName ?? 'Creator',
        country: o.creatorProfile.country,
      },
      campaignType: o.campaignType,
      proposedCompensationCents: o.proposedCompensationCents,
      currency: o.currency,
      complianceBadge: complianceBadge(eligibility),
      complianceStatus: o.complianceStatus,
      creatorDecision: o.creatorDecision,
      contractStatus: o.contractStatus,
      assignedTo: o.assignedTo,
      updatedAt: o.updatedAt,
      createdAt: o.createdAt,
      blockingReason: eligibility.blockingReasons[0] ?? null,
    });
  }

  if (q.compliance) {
    const map: Record<string, string> = { valid: 'VALID', pending: 'PENDING', blocked: 'BLOCKED', invalid: 'INVALID' };
    items = items.filter((i) => i.complianceBadge === map[q.compliance!]);
  }
  const filteredTotal = q.compliance ? items.length : total;
  if (q.compliance) {
    const start = (q.page - 1) * q.pageSize;
    items = items.slice(start, start + q.pageSize);
  }
  res.json(paged(items, filteredTotal, q.page, q.pageSize));
});

// ---------------------------------------------------------------------------
// POST /api/staff/opportunities — create & match approved creator + verified partner
// ---------------------------------------------------------------------------
const createSchema = z.object({
  applicationId: z.string().min(1, 'Select an approved creator.'),
  partnerId: z.string().min(1, 'Select a verified partner.'),
  campaignType: z.enum(CAMPAIGN_TYPES),
  proposedCompensationCents: z.coerce.number().int().min(0).max(1_000_000_000_00),
  currency: z.enum(CURRENCIES),
  commissionRateBps: z.coerce.number().int().min(0).max(5000),
  deliverables: z.string().trim().min(10, 'Describe the proposed deliverables (at least 10 characters).').max(4000),
  campaignDuration: z.string().trim().min(1, 'Enter the campaign duration.').max(80),
  assignedToUserId: z.string().max(60).optional().nullable(),
  negotiationNotes: z.string().trim().max(4000).optional().default(''),
});

async function uniqueOpportunityRef(): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const ref = opportunityReference();
    const existing = await prisma.sponsorshipOpportunity.findUnique({ where: { reference: ref }, select: { id: true } });
    if (!existing) return ref;
  }
  throw new Error('Unable to allocate opportunity reference');
}

staffOpportunitiesRouter.post('/opportunities', requirePermission('opportunities.manage'), async (req, res) => {
  const body = parseBody(createSchema, req.body);
  const actor = req.auth!.user;

  const application = await prisma.application.findUnique({
    where: { id: body.applicationId },
    include: { ...applicationInclude, creatorProfile: { include: { user: { select: { id: true, fullName: true } } } } },
  });
  if (!application || application.status === 'DRAFT') throw notFound('Application not found.');
  if (!APPROVED_APPLICATION_STATUSES.includes(application.status)) {
    throw unprocessable('Only approved creators can be matched to sponsorship opportunities.', { applicationId: `Application status is ${application.status}. Approve the creator first.` });
  }

  const partner = await prisma.casinoPartner.findUnique({ where: { id: body.partnerId }, include: { verifications: true } });
  if (!partner) throw notFound('Partner not found.');
  const vState = verificationState(partner.verifications);
  if (vState.state !== 'VERIFIED') {
    throw unprocessable('This partner does not have a current licence verification.', { partnerId: 'Record a valid licence verification before matching this partner.' });
  }
  if (!['VERIFIED', 'ACTIVE_PARTNER'].includes(partner.status)) {
    throw unprocessable('This partner must be marked Verified or Active Partner before matching.', { partnerId: 'Update the partner status after verification.' });
  }

  let assignedToId: string | null = body.assignedToUserId || null;
  if (assignedToId) {
    const staff = await prisma.user.findUnique({ where: { id: assignedToId }, include: { role: { include: { permissions: { include: { permission: true } } } } } });
    if (!staff || !staff.role.isStaff || staff.status !== 'ACTIVE') throw notFound('Assigned staff member not found.');
    const canView = staff.role.key === 'SUPER_ADMIN' || staff.role.permissions.some((p) => p.permission.key === 'opportunities.view');
    if (!canView) throw unprocessable('That staff member cannot access opportunities.', { assignedToUserId: 'Choose a partnership manager or administrator.' });
  }

  // Full automated compliance eligibility must be satisfied before matching.
  const precheck = await evaluateOpportunityEligibility({
    id: 'precheck',
    reference: '',
    creatorProfileId: application.creatorProfileId,
    partnerId: partner.id,
    applicationId: application.id,
    createdById: actor.id,
    assignedToId,
    campaignType: body.campaignType,
    proposedCompensationCents: body.proposedCompensationCents,
    currency: body.currency,
    commissionRateBps: body.commissionRateBps,
    deliverables: body.deliverables,
    campaignDuration: body.campaignDuration,
    negotiationNotes: body.negotiationNotes || null,
    complianceStatus: 'REQUIRED',
    complianceChecks: null,
    complianceNotes: null,
    complianceReviewedById: null,
    complianceReviewedAt: null,
    contractStatus: 'NONE',
    stage: 'OPPORTUNITY_IDENTIFIED',
    resumeStage: null,
    stageChangedAt: new Date(),
    sharedWithCreatorAt: null,
    creatorDecision: 'PENDING',
    creatorDecisionAt: null,
    creatorResponseNote: null,
    closedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    creatorProfile: application.creatorProfile,
    application: { ...application, socialAccounts: application.socialAccounts },
    partner,
  });
  if (!precheck.autoOk) {
    throw unprocessable(`Eligibility checks failed: ${precheck.blockingReasons.join(' ')}`, undefined, 'ELIGIBILITY_BLOCKED');
  }

  const reference = await uniqueOpportunityRef();
  const opp = await prisma.$transaction(async (tx) => {
    const created = await tx.sponsorshipOpportunity.create({
      data: {
        reference,
        creatorProfileId: application.creatorProfileId,
        partnerId: partner.id,
        applicationId: application.id,
        createdById: actor.id,
        assignedToId,
        campaignType: body.campaignType,
        proposedCompensationCents: body.proposedCompensationCents,
        currency: body.currency,
        commissionRateBps: body.commissionRateBps,
        deliverables: body.deliverables,
        campaignDuration: body.campaignDuration,
        negotiationNotes: body.negotiationNotes || null,
        stage: 'OPPORTUNITY_IDENTIFIED',
      },
    });
    await tx.sponsorshipStageHistory.create({
      data: { opportunityId: created.id, fromStage: null, toStage: 'OPPORTUNITY_IDENTIFIED', changedById: actor.id, note: 'Opportunity created.' },
    });
    return created;
  });

  await audit({ action: 'opportunity.created', entityType: 'SponsorshipOpportunity', entityId: opp.id, metadata: { reference, partnerId: partner.id, creatorProfileId: application.creatorProfileId }, req });
  if (assignedToId && assignedToId !== actor.id) {
    await notifyUser({
      userId: assignedToId,
      type: 'ASSIGNMENT',
      title: `Opportunity ${reference} assigned to you`,
      body: `${actor.fullName} assigned the ${partner.name} opportunity to you.`,
      link: `/staff/opportunities/${opp.id}`,
    });
  }
  res.status(201).json({ id: opp.id, reference });
});

// ---------------------------------------------------------------------------
// GET /api/staff/opportunities/:id — full detail with compliance & transitions
// ---------------------------------------------------------------------------
staffOpportunitiesRouter.get('/opportunities/:id', requirePermission('opportunities.view'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const opp = await loadOpportunityDetail(id);

  const { ctx, eligibility } = await buildMachineContext(opp);
  const options = getAllowedTransitions(ctx);
  const manualChecks = manualChecksFromJson(opp.complianceChecks);
  const data = opp.application ? applicationDataFromApplication(opp.application) : null;
  const contract = latestContract(opp.contracts);
  const latestVerification = opp.partner.verifications.find((v) => v.status === 'VALID') ?? opp.partner.verifications[0] ?? null;

  res.json({
    opportunity: {
      id: opp.id,
      reference: opp.reference,
      campaignType: opp.campaignType,
      proposedCompensationCents: opp.proposedCompensationCents,
      currency: opp.currency,
      commissionRateBps: opp.commissionRateBps,
      deliverables: opp.deliverables,
      campaignDuration: opp.campaignDuration,
      negotiationNotes: opp.negotiationNotes,
      complianceStatus: opp.complianceStatus,
      complianceNotes: opp.complianceNotes,
      complianceReviewedAt: opp.complianceReviewedAt,
      complianceReviewedBy: opp.complianceReviewedBy,
      contractStatus: opp.contractStatus,
      stage: opp.stage,
      stageLabel: STAGE_LABELS[opp.stage as OpportunityStage] ?? opp.stage,
      resumeStage: opp.resumeStage,
      stageChangedAt: opp.stageChangedAt,
      sharedWithCreatorAt: opp.sharedWithCreatorAt,
      creatorDecision: opp.creatorDecision,
      creatorDecisionAt: opp.creatorDecisionAt,
      creatorResponseNote: opp.creatorResponseNote,
      closedAt: opp.closedAt,
      createdAt: opp.createdAt,
      updatedAt: opp.updatedAt,
      assignedTo: opp.assignedTo,
      createdBy: opp.createdBy,
    },
    creator: {
      profileId: opp.creatorProfileId,
      userId: opp.creatorProfile.user.id,
      name: opp.creatorProfile.preferredName ?? opp.creatorProfile.user.fullName,
      legalName: data?.personal.legalName || opp.creatorProfile.user.fullName,
      email: opp.creatorProfile.user.email,
      country: opp.creatorProfile.country,
      timezone: opp.creatorProfile.timezone,
      age: eligibility.creator.age,
    },
    application: opp.application
      ? {
          id: opp.application.id,
          reference: opp.application.reference,
          status: opp.application.status,
          platforms: data?.platforms ?? [],
          audience: data?.audience ?? null,
          preferences: data?.preferences ?? null,
        }
      : null,
    partner: {
      id: opp.partner.id,
      name: opp.partner.name,
      website: opp.partner.website,
      status: opp.partner.status,
      contactName: opp.partner.contactName,
      contactEmail: opp.partner.contactEmail,
      verificationState: verificationState(opp.partner.verifications).state,
      latestVerification: latestVerification
        ? {
            id: latestVerification.id,
            authority: latestVerification.authority,
            licenseNumber: latestVerification.licenseNumber,
            verifiedAt: latestVerification.verifiedAt,
            expiresAt: latestVerification.expiresAt,
            status: latestVerification.status,
            permittedJurisdictions: JSON.parse(latestVerification.permittedJurisdictions) as string[],
          }
        : null,
    },
    eligibility,
    complianceChecks: manualChecks,
    complianceMeta: COMPLIANCE_CHECKS_META,
    transitions: options,
    contracts: opp.contracts.map((c) => serializeContract(c)),
    campaign: opp.campaign
      ? {
          id: opp.campaign.id,
          name: opp.campaign.name,
          status: opp.campaign.status,
          startDate: opp.campaign.startDate,
          endDate: opp.campaign.endDate,
          reportingRequirements: opp.campaign.reportingRequirements,
          notes: opp.campaign.notes,
          startedAt: opp.campaign.startedAt,
          completedAt: opp.campaign.completedAt,
          deliverables: opp.campaign.deliverables.map((d) => ({
            id: d.id,
            title: d.title,
            description: d.description,
            dueDate: d.dueDate,
            status: d.status,
            submissionNote: d.submissionNote,
            submissionUrl: d.submissionUrl,
            submittedAt: d.submittedAt,
            reviewedAt: d.reviewedAt,
            reviewNote: d.reviewNote,
            createdAt: d.createdAt,
          })),
        }
      : null,
    payments: opp.payments.map((p) => ({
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
      contractId: p.contractId,
      createdAt: p.createdAt,
    })),
    performanceReports: opp.performanceReports.map((r) => ({
      id: r.id,
      periodStart: r.periodStart,
      periodEnd: r.periodEnd,
      source: r.source,
      signups: r.signups,
      firstTimeDepositors: r.firstTimeDepositors,
      depositsCents: r.depositsCents,
      wageredCents: r.wageredCents,
      netRevenueCents: r.netRevenueCents,
      currency: r.currency,
      notes: r.notes,
      recordedBy: r.recordedBy?.fullName ?? null,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
    stageHistory: opp.stageHistory.map((h) => ({
      id: h.id,
      fromStage: h.fromStage,
      fromLabel: h.fromStage ? STAGE_LABELS[h.fromStage as OpportunityStage] ?? h.fromStage : null,
      toStage: h.toStage,
      toLabel: STAGE_LABELS[h.toStage as OpportunityStage] ?? h.toStage,
      note: h.note,
      createdAt: h.createdAt,
      changedBy: h.changedBy,
    })),
    documents: opp.documents.map((d) => ({
      id: d.id,
      category: d.category,
      originalName: d.originalName,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      createdAt: d.createdAt,
      visibility: d.visibility,
    })),
    threads: opp.threads,
    contract: contract ? serializeContract(contract) : null,
  });
});

// ---------------------------------------------------------------------------
// PATCH /api/staff/opportunities/:id — terms, notes, assignment
// ---------------------------------------------------------------------------
const patchSchema = z.object({
  campaignType: z.enum(CAMPAIGN_TYPES).optional(),
  proposedCompensationCents: z.coerce.number().int().min(0).max(1_000_000_000_00).optional(),
  currency: z.enum(CURRENCIES).optional(),
  commissionRateBps: z.coerce.number().int().min(0).max(5000).optional(),
  deliverables: z.string().trim().min(10, 'Describe the deliverables (at least 10 characters).').max(4000).optional(),
  campaignDuration: z.string().trim().min(1).max(80).optional(),
  negotiationNotes: z.string().trim().max(4000).optional(),
  assignedToId: z.string().max(60).nullable().optional(),
});

staffOpportunitiesRouter.patch('/opportunities/:id', requirePermission('opportunities.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const opp = await prisma.sponsorshipOpportunity.findUnique({ where: { id } });
  if (!opp) throw notFound('Opportunity not found.');
  const body = parseBody(patchSchema, req.body);
  const actor = req.auth!.user;

  if (['CAMPAIGN_COMPLETED', 'DECLINED', 'CANCELLED'].includes(opp.stage)) {
    throw conflict('This opportunity is closed and can no longer be edited.', 'OPPORTUNITY_CLOSED');
  }

  const commercialKeys = ['campaignType', 'proposedCompensationCents', 'currency', 'commissionRateBps', 'deliverables', 'campaignDuration'] as const;
  const commercialChanged = commercialKeys.some((k) => body[k] !== undefined && body[k] !== (opp as Record<string, unknown>)[k]);
  const termsEditableStages = ['OPPORTUNITY_IDENTIFIED', 'CREATOR_ELIGIBILITY_CHECKED', 'SPONSOR_CONTACTED', 'AWAITING_RESPONSE', 'NEGOTIATING', 'OFFER_RECEIVED', 'ON_HOLD'];
  const canEditTerms = termsEditableStages.includes(opp.stage) || (opp.stage === 'CREATOR_REVIEWING_OFFER' && opp.creatorDecision === 'PENDING');
  if (commercialChanged && !canEditTerms) {
    throw conflict('Commercial terms are locked after the creator accepted the offer. Return the opportunity to Negotiating first to reset acceptance, or edit terms before sharing.', 'TERMS_LOCKED');
  }

  const data: import('@prisma/client').Prisma.SponsorshipOpportunityUpdateInput = {};
  if (body.campaignType !== undefined) data.campaignType = body.campaignType;
  if (body.proposedCompensationCents !== undefined) data.proposedCompensationCents = body.proposedCompensationCents;
  if (body.currency !== undefined) data.currency = body.currency;
  if (body.commissionRateBps !== undefined) data.commissionRateBps = body.commissionRateBps;
  if (body.deliverables !== undefined) data.deliverables = body.deliverables;
  if (body.campaignDuration !== undefined) data.campaignDuration = body.campaignDuration;
  if (body.negotiationNotes !== undefined) data.negotiationNotes = body.negotiationNotes || null;

  let newAssignee: string | null | undefined;
  if (body.assignedToId !== undefined) {
    if (body.assignedToId === null || body.assignedToId === '') {
      data.assignedTo = { disconnect: true };
      newAssignee = null;
    } else {
      const staff = await prisma.user.findUnique({ where: { id: body.assignedToId }, include: { role: { include: { permissions: { include: { permission: true } } } } } });
      if (!staff || !staff.role.isStaff || staff.status !== 'ACTIVE') throw notFound('Staff member not found.');
      const canView = staff.role.key === 'SUPER_ADMIN' || staff.role.permissions.some((p) => p.permission.key === 'opportunities.view');
      if (!canView) throw unprocessable('That staff member cannot access opportunities.', { assignedToId: 'Choose a partnership manager or administrator.' });
      data.assignedTo = { connect: { id: staff.id } };
      newAssignee = staff.id;
    }
  }

  let complianceReset = false;
  if (commercialChanged && opp.complianceStatus === 'APPROVED') {
    data.complianceStatus = 'REQUIRED';
    data.complianceChecks = null;
    data.complianceNotes = null;
    data.complianceReviewedAt = null;
    data.complianceReviewedBy = { disconnect: true };
    complianceReset = true;
  }

  await prisma.$transaction(async (tx) => {
    await tx.sponsorshipOpportunity.update({ where: { id }, data });
    if (commercialChanged) {
      await tx.sponsorshipStageHistory.create({
        data: { opportunityId: id, fromStage: opp.stage, toStage: opp.stage, changedById: actor.id, note: 'Commercial terms updated.' },
      });
    }
  });

  await audit(
    { action: 'opportunity.updated', entityType: 'SponsorshipOpportunity', entityId: id, metadata: { fields: Object.keys(body), commercialChanged, complianceReset }, req },
  );
  if (newAssignee && newAssignee !== actor.id && newAssignee !== opp.assignedToId) {
    await notifyUser({
      userId: newAssignee,
      type: 'ASSIGNMENT',
      title: `Opportunity ${opp.reference} assigned to you`,
      body: `${actor.fullName} assigned this opportunity to you.`,
      link: `/staff/opportunities/${id}`,
    });
  }
  res.json({ ok: true, complianceReset });
});

// ---------------------------------------------------------------------------
// POST /api/staff/opportunities/:id/transition
// ---------------------------------------------------------------------------
staffOpportunitiesRouter.post('/opportunities/:id/transition', requirePermission('opportunities.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const body = parseBody(
    z.object({ stage: z.enum(ALL_OPPORTUNITY_STAGES), note: z.string().trim().max(2000).optional().default('') }),
    req.body,
  );
  const result = await transitionOpportunity(id, body.stage, body.note, { id: req.auth!.user.id, fullName: req.auth!.user.fullName }, req);
  res.json({ ok: true, ...result });
});

// ---------------------------------------------------------------------------
// POST /api/staff/opportunities/:id/compliance-review
// ---------------------------------------------------------------------------
staffOpportunitiesRouter.post('/opportunities/:id/compliance-review', requirePermission('opportunities.compliance_review'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const checksShape = Object.fromEntries(COMPLIANCE_CHECKS_META.map((m) => [m.key, z.boolean().optional()])) as Record<ComplianceCheckKey, z.ZodOptional<z.ZodBoolean>>;
  const body = parseBody(
    z.object({
      checks: z.object(checksShape),
      notes: z.string().trim().min(10, 'Record the rationale for this compliance decision (at least 10 characters).').max(4000),
    }),
    req.body,
  );
  const opp = await loadOpportunityForMachine(id);
  if (opp.stage !== 'COMPLIANCE_APPROVAL') {
    throw conflict(`Compliance approval can only be recorded while the opportunity is at the Compliance Approval stage (current stage: ${STAGE_LABELS[opp.stage as OpportunityStage] ?? opp.stage}).`, 'INVALID_STAGE');
  }
  if (opp.creatorDecision !== 'ACCEPTED') {
    throw conflict('The creator must have accepted the offer before compliance can be approved.', 'CREATOR_NOT_ACCEPTED');
  }

  const eligibility = await evaluateOpportunityEligibility(opp);
  if (!eligibility.autoOk) {
    throw unprocessable(`Automatic compliance checks are not satisfied and cannot be overridden: ${eligibility.blockingReasons.join(' ')}`, undefined, 'COMPLIANCE_BLOCKED');
  }
  const missing = COMPLIANCE_CHECKS_META.filter((m) => body.checks[m.key] !== true);
  if (missing.length > 0) {
    throw unprocessable('All compliance attestations must be confirmed before approval.', { checks: `Outstanding: ${missing.map((m) => m.label).join('; ')}` });
  }

  const now = new Date();
  const checksJson = JSON.stringify(Object.fromEntries(COMPLIANCE_CHECKS_META.map((m) => [m.key, true])));
  await prisma.$transaction(async (tx) => {
    await tx.sponsorshipOpportunity.update({
      where: { id },
      data: {
        complianceStatus: 'APPROVED',
        complianceChecks: checksJson,
        complianceNotes: body.notes,
        complianceReviewedById: req.auth!.user.id,
        complianceReviewedAt: now,
      },
    });
    await tx.sponsorshipStageHistory.create({
      data: { opportunityId: id, fromStage: opp.stage, toStage: opp.stage, changedById: req.auth!.user.id, note: 'Compliance review approved.' },
    });
  });
  await audit({ action: 'opportunity.compliance_approved', entityType: 'SponsorshipOpportunity', entityId: id, metadata: { reference: opp.reference, checks: body.checks }, req });
  await notifyStaffByPermission(
    'opportunities.manage',
    {
      type: 'COMPLIANCE_APPROVED',
      title: `Compliance approved — ${opp.reference}`,
      body: `${req.auth!.user.fullName} approved the compliance review. The opportunity can move to Agreement Pending.`,
      link: `/staff/opportunities/${id}`,
    },
    { excludeUserId: req.auth!.user.id },
  );
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// POST /api/staff/opportunities/:id/files — staff documents (executed contract PDFs etc.)
// ---------------------------------------------------------------------------
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 1 } });

staffOpportunitiesRouter.post('/opportunities/:id/files', requirePermission('opportunities.manage'), upload.single('file'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const opp = await prisma.sponsorshipOpportunity.findUnique({ where: { id }, select: { id: true, creatorProfileId: true, creatorProfile: { select: { userId: true } } } });
  if (!opp) throw notFound('Opportunity not found.');
  if (!req.file) throw badRequest('No file was uploaded.', 'FILE_MISSING');
  const category = ['CONTRACT', 'STAFF_DOCUMENT'].includes(String(req.body?.category)) ? String(req.body.category) : 'CONTRACT';
  const doc = await storeDocument({
    file: req.file,
    uploadedById: req.auth!.user.id,
    ownerId: opp.creatorProfile.userId,
    category,
    visibility: 'STAFF_ONLY',
    creatorProfileId: opp.creatorProfileId,
    opportunityId: id,
  });
  res.status(201).json({ document: documentMeta(doc) });
});

// Silence unused import warning for applicationInclude (kept for type parity with creator routes)
void applicationInclude;
