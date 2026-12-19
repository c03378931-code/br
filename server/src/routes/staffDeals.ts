import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/db.js';
import { conflict, notFound, unprocessable } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { appLink } from '../lib/mailer.js';
import { firstParam, formatMoney, parseBody } from '../lib/helpers.js';
import { notifyStaffByPermission, notifyUser } from '../lib/notify.js';
import { requirePermission } from '../middleware/auth.js';
import {
  CAMPAIGN_TYPE_LABELS,
  CURRENCIES,
  PAYMENT_KINDS,
  PAYMENT_STATUSES,
  type OpportunityStage,
} from '../domain/constants.js';
import {
  buildMachineContext,
  loadOpportunityForMachine,
  latestContract,
} from '../services/opportunityService.js';
import { serializeContract } from './staffOpportunities.js';
import {
  deletePerformanceReport,
  recordPerformanceReport,
  updatePerformanceReport,
} from '../services/performanceService.js';

export const staffDealsRouter = Router();

const dateString = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Enter a valid date.');
const optionalDate = z.union([dateString, z.literal(''), z.null()]).optional();

function toDate(value: string | null | undefined): Date | null {
  if (value === undefined || value === null || value === '') return null;
  return new Date(value);
}

export function computeCommissionCents(valueCents: number, rateBps: number): number {
  return Math.round((valueCents * rateBps) / 10000);
}

async function getContractFull(contractId: string) {
  const contract = await prisma.sponsorshipContract.findUnique({
    where: { id: contractId },
    include: { createdBy: { select: { id: true, fullName: true } } },
  });
  if (!contract) throw notFound('Contract not found.');
  return contract;
}

// ---------------------------------------------------------------------------
// Contracts
// ---------------------------------------------------------------------------
const contractSchema = z.object({
  title: z.string().trim().min(3, 'Enter a contract title.').max(160),
  valueCents: z.coerce.number().int().min(0).max(1_000_000_000_00),
  currency: z.enum(CURRENCIES).optional(),
  commissionRateBps: z.coerce.number().int().min(0).max(5000).optional(),
  paymentTerms: z.string().trim().max(3000).optional().default(''),
  disclosureTerms: z.string().trim().max(3000).optional().default(''),
  effectiveDate: optionalDate,
  endDate: optionalDate,
  notes: z.string().trim().max(3000).optional().default(''),
});

staffDealsRouter.post('/opportunities/:id/contract', requirePermission('opportunities.manage'), async (req, res) => {
  const oppId = firstParam(req.params.id) ?? '';
  const opp = await loadOpportunityForMachine(oppId);
  if (opp.stage !== 'AGREEMENT_PENDING') {
    throw conflict('Move the opportunity to Agreement Pending before drafting the contract.', 'INVALID_STAGE');
  }
  const { ctx } = await buildMachineContext(opp);
  if (!ctx.complianceValid) throw unprocessable('Compliance approval must be valid before drafting a contract.', undefined, 'COMPLIANCE_REQUIRED');
  const existing = opp.contracts.find((c) => c.status !== 'TERMINATED');
  if (existing) throw conflict('A contract already exists for this opportunity. Edit the draft or terminate it before creating another.', 'CONTRACT_EXISTS');

  const body = parseBody(contractSchema, req.body);
  const effectiveDate = toDate(body.effectiveDate);
  const endDate = toDate(body.endDate);
  if (effectiveDate && endDate && endDate.getTime() < effectiveDate.getTime()) {
    throw unprocessable('End date must be on or after the effective date.', { endDate: 'Must be on or after the effective date.' });
  }
  const currency = body.currency ?? opp.currency;
  const rateBps = body.commissionRateBps ?? opp.commissionRateBps;
  const commissionCents = computeCommissionCents(body.valueCents, rateBps);

  const contract = await prisma.$transaction(async (tx) => {
    const created = await tx.sponsorshipContract.create({
      data: {
        opportunityId: oppId,
        title: body.title,
        valueCents: body.valueCents,
        currency,
        commissionRateBps: rateBps,
        commissionCents,
        paymentTerms: body.paymentTerms || null,
        disclosureTerms: body.disclosureTerms || null,
        effectiveDate,
        endDate,
        notes: body.notes || null,
        createdById: req.auth!.user.id,
      },
      include: { createdBy: { select: { id: true, fullName: true } } },
    });
    await tx.sponsorshipOpportunity.update({ where: { id: oppId }, data: { contractStatus: 'DRAFT' } });
    await tx.sponsorshipStageHistory.create({
      data: { opportunityId: oppId, fromStage: opp.stage, toStage: opp.stage, changedById: req.auth!.user.id, note: `Contract drafted: “${body.title}”.` },
    });
    return created;
  });

  await audit({ action: 'contract.created', entityType: 'SponsorshipContract', entityId: contract.id, metadata: { opportunityId: oppId, valueCents: body.valueCents, currency, commissionCents }, req });
  res.status(201).json({ contract: serializeContract(contract) });
});

staffDealsRouter.patch('/contracts/:id', requirePermission('opportunities.manage'), async (req, res) => {
  const contract = await getContractFull(firstParam(req.params.id) ?? '');
  if (contract.status !== 'DRAFT') throw conflict('Only draft contracts can be edited. Recall the contract first if changes are needed.', 'CONTRACT_LOCKED');
  const body = parseBody(contractSchema.partial(), req.body);

  const data: import('@prisma/client').Prisma.SponsorshipContractUpdateInput = {};
  if (body.title !== undefined) data.title = body.title;
  if (body.valueCents !== undefined) data.valueCents = body.valueCents;
  if (body.currency !== undefined) data.currency = body.currency;
  if (body.commissionRateBps !== undefined) data.commissionRateBps = body.commissionRateBps;
  if (body.paymentTerms !== undefined) data.paymentTerms = body.paymentTerms || null;
  if (body.disclosureTerms !== undefined) data.disclosureTerms = body.disclosureTerms || null;
  if (body.effectiveDate !== undefined) data.effectiveDate = toDate(body.effectiveDate);
  if (body.endDate !== undefined) data.endDate = toDate(body.endDate);
  if (body.notes !== undefined) data.notes = body.notes || null;

  const valueCents = body.valueCents ?? contract.valueCents;
  const rateBps = body.commissionRateBps ?? contract.commissionRateBps;
  data.commissionCents = computeCommissionCents(valueCents, rateBps);

  const effectiveDate = body.effectiveDate !== undefined ? toDate(body.effectiveDate) : contract.effectiveDate;
  const endDate = body.endDate !== undefined ? toDate(body.endDate) : contract.endDate;
  if (effectiveDate && endDate && endDate.getTime() < effectiveDate.getTime()) {
    throw unprocessable('End date must be on or after the effective date.', { endDate: 'Must be on or after the effective date.' });
  }

  const updated = await prisma.sponsorshipContract.update({
    where: { id: contract.id },
    data,
    include: { createdBy: { select: { id: true, fullName: true } } },
  });
  await audit({ action: 'contract.updated', entityType: 'SponsorshipContract', entityId: contract.id, metadata: { fields: Object.keys(body) }, req });
  res.json({ contract: serializeContract(updated) });
});

const milestoneSchema = z.object({
  action: z.enum(['SEND', 'RECALL', 'MARK_CREATOR_SIGNED', 'EXECUTE', 'TERMINATE']),
  note: z.string().trim().max(2000).optional().default(''),
  partnerSignedName: z.string().trim().max(120).optional(),
  partnerSignatoryRole: z.string().trim().max(120).optional(),
  executedDocumentId: z.string().max(60).optional().nullable(),
});

staffDealsRouter.post('/contracts/:id/milestones', requirePermission('opportunities.manage'), async (req, res) => {
  const contract = await getContractFull(firstParam(req.params.id) ?? '');
  const body = parseBody(milestoneSchema, req.body);
  const opp = await loadOpportunityForMachine(contract.opportunityId);
  const actor = req.auth!.user;
  const now = new Date();
  const creatorUserId = opp.creatorProfile.userId;
  const partnerName = opp.partner.name;
  const amount = formatMoney(contract.valueCents, contract.currency);
  const creatorLink = `/app/partnerships/${opp.id}`;

  if (body.action === 'SEND') {
    if (contract.status !== 'DRAFT') throw conflict('Only draft contracts can be sent.', 'INVALID_CONTRACT_STATE');
    if (opp.stage !== 'AGREEMENT_PENDING') throw conflict('The opportunity must be at Agreement Pending to send the contract.', 'INVALID_STAGE');
    const { ctx } = await buildMachineContext(opp);
    if (!ctx.complianceValid) throw unprocessable('Compliance approval must be valid before sending the agreement.', undefined, 'COMPLIANCE_REQUIRED');
    if (ctx.creatorDecision !== 'ACCEPTED') throw conflict('The creator must have accepted the offer.', 'CREATOR_NOT_ACCEPTED');

    await prisma.$transaction(async (tx) => {
      await tx.sponsorshipContract.update({ where: { id: contract.id }, data: { status: 'SENT' } });
      await tx.sponsorshipOpportunity.update({ where: { id: opp.id }, data: { contractStatus: 'SENT' } });
      await tx.sponsorshipStageHistory.create({
        data: { opportunityId: opp.id, fromStage: opp.stage, toStage: opp.stage, changedById: actor.id, note: `Contract “${contract.title}” sent to creator for signature.` },
      });
    });
    await audit({ action: 'contract.sent', entityType: 'SponsorshipContract', entityId: contract.id, metadata: { opportunityId: opp.id }, req });
    await notifyUser({
      userId: creatorUserId,
      type: 'CONTRACT_MILESTONE',
      title: `Agreement ready for signature: ${partnerName}`,
      body: `Your sponsorship agreement “${contract.title}” is ready to review and sign.`,
      link: creatorLink,
      email: {
        subject: `Action needed: sign your sponsorship agreement with ${partnerName}`,
        category: 'contract',
        heading: 'Your sponsorship agreement is ready',
        paragraphs: ['BackerBridge has prepared your sponsorship agreement. Please review the terms in your dashboard and sign electronically.'],
        panel: { label: contract.title, lines: [`Sponsor: ${partnerName}`, `Agreement value: ${amount}`, `Payment terms: ${contract.paymentTerms || 'As per agreement'}`] },
        cta: { label: 'Review & Sign Agreement', url: appLink(creatorLink) },
      },
    });
  } else if (body.action === 'RECALL') {
    if (contract.status !== 'SENT') throw conflict('Only contracts awaiting the creator’s signature can be recalled.', 'INVALID_CONTRACT_STATE');
    await prisma.$transaction(async (tx) => {
      await tx.sponsorshipContract.update({ where: { id: contract.id }, data: { status: 'DRAFT' } });
      await tx.sponsorshipOpportunity.update({ where: { id: opp.id }, data: { contractStatus: 'DRAFT' } });
      await tx.sponsorshipStageHistory.create({
        data: { opportunityId: opp.id, fromStage: opp.stage, toStage: opp.stage, changedById: actor.id, note: 'Contract recalled for changes.' },
      });
    });
    await audit({ action: 'contract.recalled', entityType: 'SponsorshipContract', entityId: contract.id, metadata: { opportunityId: opp.id }, req });
    await notifyUser({
      userId: creatorUserId,
      type: 'CONTRACT_MILESTONE',
      title: 'Agreement temporarily withdrawn for updates',
      body: `The agreement with ${partnerName} was withdrawn for updates. You will be notified when the updated version is ready to sign.`,
      link: creatorLink,
    });
  } else if (body.action === 'MARK_CREATOR_SIGNED') {
    if (contract.status !== 'SENT') throw conflict('Only contracts sent for signature can be marked as signed.', 'INVALID_CONTRACT_STATE');
    if (body.note.length < 5) throw unprocessable('Record how the creator’s signature was obtained.', { note: 'Explain how the signature was collected (e.g. signed copy received by email on …).' });
    await prisma.$transaction(async (tx) => {
      await tx.sponsorshipContract.update({
        where: { id: contract.id },
        data: { status: 'CREATOR_SIGNED', creatorSignedAt: now, creatorSignedName: 'Signed offline (recorded by staff)' },
      });
      await tx.sponsorshipOpportunity.update({ where: { id: opp.id }, data: { contractStatus: 'CREATOR_SIGNED' } });
      await tx.sponsorshipStageHistory.create({
        data: { opportunityId: opp.id, fromStage: opp.stage, toStage: opp.stage, changedById: actor.id, note: `Creator signature recorded offline. ${body.note}` },
      });
    });
    await audit({ action: 'contract.creator_signature_recorded', entityType: 'SponsorshipContract', entityId: contract.id, metadata: { opportunityId: opp.id, note: body.note }, req });
    await notifyUser({
      userId: creatorUserId,
      type: 'CONTRACT_MILESTONE',
      title: 'Your signature has been recorded',
      body: `We recorded your signature on the ${partnerName} agreement. It will be fully executed once the partner countersigns.`,
      link: creatorLink,
    });
  } else if (body.action === 'EXECUTE') {
    if (contract.status !== 'CREATOR_SIGNED') throw conflict('The creator must have signed before the contract can be fully executed.', 'INVALID_CONTRACT_STATE');
    if (!body.partnerSignedName || body.partnerSignedName.length < 2) {
      throw unprocessable('Enter the name of the partner’s authorised signatory.', { partnerSignedName: 'Required to record countersignature.' });
    }
    if (body.executedDocumentId) {
      const doc = await prisma.document.findUnique({ where: { id: body.executedDocumentId } });
      if (!doc || doc.category !== 'CONTRACT') throw unprocessable('Executed contract document not found.', { executedDocumentId: 'Upload the executed contract PDF first.' });
    }

    await prisma.$transaction(async (tx) => {
      await tx.sponsorshipContract.update({
        where: { id: contract.id },
        data: {
          status: 'FULLY_EXECUTED',
          partnerSignedAt: now,
          partnerSignedName: body.partnerSignedName,
          partnerSignatoryRole: body.partnerSignatoryRole || null,
          executedAt: now,
          executedDocumentId: body.executedDocumentId || contract.executedDocumentId || null,
        },
      });
      await tx.sponsorshipOpportunity.update({ where: { id: opp.id }, data: { contractStatus: 'FULLY_EXECUTED' } });
      await tx.sponsorshipStageHistory.create({
        data: { opportunityId: opp.id, fromStage: opp.stage, toStage: opp.stage, changedById: actor.id, note: `Contract “${contract.title}” countersigned by ${body.partnerSignedName} and fully executed.${body.note ? ` ${body.note}` : ''}` },
      });
      // Commission receivable (idempotent per contract)
      if (contract.commissionCents > 0) {
        const existingCommission = await tx.paymentRecord.findFirst({ where: { contractId: contract.id, kind: 'COMMISSION' } });
        if (!existingCommission) {
          await tx.paymentRecord.create({
            data: {
              opportunityId: opp.id,
              contractId: contract.id,
              kind: 'COMMISSION',
              description: `Commission — ${opp.reference} (${(contract.commissionRateBps / 100).toFixed(2)}% of ${formatMoney(contract.valueCents, contract.currency)})`,
              amountCents: contract.commissionCents,
              currency: contract.currency,
              status: 'OUTSTANDING',
              createdById: actor.id,
            },
          });
        }
      }
    });
    await audit({ action: 'contract.executed', entityType: 'SponsorshipContract', entityId: contract.id, metadata: { opportunityId: opp.id, partnerSignedName: body.partnerSignedName, commissionCents: contract.commissionCents }, req });
    await notifyUser({
      userId: creatorUserId,
      type: 'CONTRACT_MILESTONE',
      title: `Agreement fully executed — ${partnerName}`,
      body: 'Both parties have signed your sponsorship agreement. BackerBridge will confirm the partnership and begin onboarding shortly.',
      link: creatorLink,
      email: {
        subject: `Agreement fully executed — ${partnerName}`,
        category: 'contract',
        heading: 'Your sponsorship agreement is fully executed',
        paragraphs: ['The sponsorship agreement has been signed by both you and the partner. BackerBridge will now confirm the partnership and set up the campaign.'],
        panel: { label: contract.title, lines: [`Sponsor: ${partnerName}`, `Agreement value: ${amount}`] },
        cta: { label: 'View Agreement', url: appLink(creatorLink) },
      },
    });
    await notifyStaffByPermission(
      'opportunities.manage',
      {
        type: 'CONTRACT_MILESTONE',
        title: `Contract fully executed — ${opp.reference}`,
        body: `All parties have signed “${contract.title}”. Confirm the partnership to move to the next stage.`,
        link: `/staff/opportunities/${opp.id}`,
      },
      { excludeUserId: actor.id },
    );
  } else if (body.action === 'TERMINATE') {
    if (contract.status === 'TERMINATED') throw conflict('This contract is already terminated.', 'INVALID_CONTRACT_STATE');
    if (body.note.length < 5) throw unprocessable('Explain why the contract is being terminated.', { note: 'Termination reason is required (at least 5 characters).' });
    const wasShared = !!opp.sharedWithCreatorAt;
    let voidedCommissions = 0;
    await prisma.$transaction(async (tx) => {
      await tx.sponsorshipContract.update({
        where: { id: contract.id },
        data: { status: 'TERMINATED', terminatedAt: now, terminationReason: body.note },
      });
      const latest = latestContract(await tx.sponsorshipContract.findMany({ where: { opportunityId: opp.id } }));
      if (latest?.id === contract.id) {
        await tx.sponsorshipOpportunity.update({ where: { id: opp.id }, data: { contractStatus: 'TERMINATED' } });
      }
      // A terminated contract can no longer generate commission: void any unpaid receivable tied to it.
      const unpaid = await tx.paymentRecord.findMany({ where: { contractId: contract.id, kind: 'COMMISSION', status: 'OUTSTANDING' } });
      if (unpaid.length > 0) {
        voidedCommissions = unpaid.length;
        await tx.paymentRecord.updateMany({
          where: { id: { in: unpaid.map((p) => p.id) } },
          data: { status: 'VOID', notes: `Voided automatically — contract “${contract.title}” was terminated.` },
        });
      }
      await tx.sponsorshipStageHistory.create({
        data: { opportunityId: opp.id, fromStage: opp.stage, toStage: opp.stage, changedById: actor.id, note: `Contract terminated: ${body.note}` },
      });
    });
    await audit(
      {
        action: 'contract.terminated',
        entityType: 'SponsorshipContract',
        entityId: contract.id,
        metadata: { opportunityId: opp.id, reason: body.note, voidedCommissionRecords: voidedCommissions },
        req,
      },
    );
    if (wasShared) {
      await notifyUser({
        userId: creatorUserId,
        type: 'CONTRACT_MILESTONE',
        title: `Agreement terminated — ${partnerName}`,
        body: `The sponsorship agreement “${contract.title}” has been terminated.`,
        link: creatorLink,
        email: {
          subject: `Sponsorship agreement terminated — ${partnerName}`,
          category: 'contract',
          heading: 'Your sponsorship agreement has been terminated',
          paragraphs: ['The following sponsorship agreement has been terminated.', `Reason: ${body.note}`, 'If you have questions, contact your BackerBridge representative through your dashboard.'],
        },
      });
    }
  }

  const fresh = await prisma.sponsorshipContract.findUniqueOrThrow({
    where: { id: contract.id },
    include: { createdBy: { select: { id: true, fullName: true } } },
  });
  res.json({ contract: serializeContract(fresh) });
});

// ---------------------------------------------------------------------------
// Campaign & deliverables
// ---------------------------------------------------------------------------
const campaignSchema = z.object({
  name: z.string().trim().min(3, 'Enter a campaign name.').max(160),
  startDate: optionalDate,
  endDate: optionalDate,
  reportingRequirements: z.string().trim().max(3000).optional().default(''),
  notes: z.string().trim().max(3000).optional().default(''),
});

staffDealsRouter.post('/opportunities/:id/campaign', requirePermission('opportunities.manage'), async (req, res) => {
  const oppId = firstParam(req.params.id) ?? '';
  const opp = await loadOpportunityForMachine(oppId);
  if (!['PARTNERSHIP_CONFIRMED', 'CAMPAIGN_ACTIVE'].includes(opp.stage)) {
    throw conflict('Campaign details can be managed once the partnership is confirmed.', 'INVALID_STAGE');
  }
  const body = parseBody(campaignSchema, req.body);
  const startDate = toDate(body.startDate);
  const endDate = toDate(body.endDate);
  if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
    throw unprocessable('Campaign end date must be on or after the start date.', { endDate: 'Must be on or after the start date.' });
  }
  const data = {
    name: body.name,
    startDate,
    endDate,
    reportingRequirements: body.reportingRequirements || null,
    notes: body.notes || null,
  };
  const campaign = opp.campaign
    ? await prisma.campaign.update({ where: { id: opp.campaign.id }, data, include: { deliverables: { orderBy: { createdAt: 'asc' } } } })
    : await prisma.campaign.create({ data: { ...data, opportunityId: oppId, createdById: req.auth!.user.id }, include: { deliverables: { orderBy: { createdAt: 'asc' } } } });
  await audit({ action: 'campaign.updated', entityType: 'Campaign', entityId: campaign.id, metadata: { opportunityId: oppId }, req });
  if (opp.sharedWithCreatorAt) {
    await notifyUser({
      userId: opp.creatorProfile.userId,
      type: 'CAMPAIGN_UPDATE',
      title: 'Campaign details updated',
      body: `Campaign details for ${opp.partner.name} were updated. Review dates and reporting requirements in your dashboard.`,
      link: `/app/partnerships/${oppId}`,
    });
  }
  res.json({ campaign: { id: campaign.id, name: campaign.name, status: campaign.status, startDate: campaign.startDate, endDate: campaign.endDate, reportingRequirements: campaign.reportingRequirements, notes: campaign.notes } });
});

staffDealsRouter.post('/opportunities/:id/deliverables', requirePermission('opportunities.manage'), async (req, res) => {
  const oppId = firstParam(req.params.id) ?? '';
  const opp = await loadOpportunityForMachine(oppId);
  if (!opp.campaign) throw conflict('No campaign exists for this opportunity yet.', 'NO_CAMPAIGN');
  if (!['PARTNERSHIP_CONFIRMED', 'CAMPAIGN_ACTIVE'].includes(opp.stage)) {
    throw conflict('Deliverables can only be added while the partnership is confirmed or the campaign is active.', 'INVALID_STAGE');
  }
  if (opp.campaign.deliverables.length >= 30) throw conflict('A campaign can have at most 30 deliverables.', 'DELIVERABLE_LIMIT');
  const body = parseBody(
    z.object({
      title: z.string().trim().min(2, 'Enter a deliverable title.').max(140),
      description: z.string().trim().max(2000).optional().default(''),
      dueDate: optionalDate,
    }),
    req.body,
  );
  const deliverable = await prisma.campaignDeliverable.create({
    data: { campaignId: opp.campaign.id, title: body.title, description: body.description || null, dueDate: toDate(body.dueDate) },
  });
  await audit({ action: 'deliverable.created', entityType: 'CampaignDeliverable', entityId: deliverable.id, metadata: { opportunityId: oppId, title: body.title }, req });
  if (opp.sharedWithCreatorAt) {
    await notifyUser({
      userId: opp.creatorProfile.userId,
      type: 'CAMPAIGN_UPDATE',
      title: `New campaign deliverable: ${body.title}`,
      body: `A new deliverable has been added to your ${opp.partner.name} campaign.`,
      link: `/app/partnerships/${oppId}`,
    });
  }
  res.status(201).json({
    deliverable: {
      id: deliverable.id,
      title: deliverable.title,
      description: deliverable.description,
      dueDate: deliverable.dueDate,
      status: deliverable.status,
      createdAt: deliverable.createdAt,
    },
  });
});

staffDealsRouter.patch('/deliverables/:id', requirePermission('opportunities.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const deliverable = await prisma.campaignDeliverable.findUnique({
    where: { id },
    include: { campaign: { include: { opportunity: { include: { creatorProfile: { select: { userId: true } } } } } } },
  });
  if (!deliverable) throw notFound('Deliverable not found.');
  const body = parseBody(
    z.object({
      status: z.enum(['APPROVED', 'REVISION_REQUESTED', 'CANCELLED']),
      note: z.string().trim().max(2000).optional().default(''),
    }),
    req.body,
  );
  if (['COMPLETED', 'CANCELLED'].includes(deliverable.campaign.status)) {
    throw conflict('This campaign is closed; deliverables can no longer be changed.', 'CAMPAIGN_CLOSED');
  }
  const from = deliverable.status;
  const allowed =
    (body.status === 'APPROVED' && from === 'SUBMITTED') ||
    (body.status === 'REVISION_REQUESTED' && from === 'SUBMITTED') ||
    (body.status === 'CANCELLED' && ['PENDING', 'REVISION_REQUESTED'].includes(from));
  if (!allowed) {
    throw conflict(`A deliverable that is ${from.toLowerCase().replace(/_/g, ' ')} cannot be marked ${body.status.toLowerCase().replace(/_/g, ' ')}.`, 'INVALID_DELIVERABLE_STATE');
  }
  if (body.status === 'REVISION_REQUESTED' && body.note.length < 5) {
    throw unprocessable('Explain what needs to be revised.', { note: 'Describe the requested changes (at least 5 characters).' });
  }

  const updated = await prisma.campaignDeliverable.update({
    where: { id },
    data: {
      status: body.status,
      reviewNote: body.note || null,
      reviewedById: req.auth!.user.id,
      reviewedAt: new Date(),
    },
  });
  await audit({ action: 'deliverable.reviewed', entityType: 'CampaignDeliverable', entityId: id, metadata: { from, to: body.status, opportunityId: deliverable.campaign.opportunityId }, req });

  const opp = deliverable.campaign.opportunity;
  if (opp.sharedWithCreatorAt) {
    const title =
      body.status === 'APPROVED' ? `Deliverable approved: ${deliverable.title}` : body.status === 'REVISION_REQUESTED' ? `Revision requested: ${deliverable.title}` : `Deliverable cancelled: ${deliverable.title}`;
    const bodyText =
      body.status === 'APPROVED'
        ? 'Your submission has been approved.'
        : body.status === 'REVISION_REQUESTED'
          ? `BackerBridge requested changes: ${body.note}`
          : 'This deliverable is no longer required.';
    await notifyUser({
      userId: opp.creatorProfile.userId,
      type: 'CAMPAIGN_UPDATE',
      title,
      body: bodyText,
      link: `/app/partnerships/${opp.id}`,
      ...(body.status === 'REVISION_REQUESTED'
        ? {
            email: {
              subject: `Revision requested: ${deliverable.title}`,
              category: 'contract' as const,
              heading: 'A revision has been requested',
              paragraphs: [`BackerBridge reviewed your submission for “${deliverable.title}” and requested changes.`, `Feedback: ${body.note}`, 'Please update the deliverable and resubmit it through your dashboard.'],
              cta: { label: 'Open Partnership', url: appLink(`/app/partnerships/${opp.id}`) },
            },
          }
        : {}),
    });
  }
  res.json({ ok: true, deliverable: { id: updated.id, status: updated.status, reviewNote: updated.reviewNote, reviewedAt: updated.reviewedAt } });
});

// ---------------------------------------------------------------------------
// Payments / commission ledger
// ---------------------------------------------------------------------------
staffDealsRouter.post('/opportunities/:id/payments', requirePermission('opportunities.manage'), async (req, res) => {
  const oppId = firstParam(req.params.id) ?? '';
  const opp = await prisma.sponsorshipOpportunity.findUnique({ where: { id: oppId } });
  if (!opp) throw notFound('Opportunity not found.');
  const body = parseBody(
    z.object({
      kind: z.enum(PAYMENT_KINDS),
      description: z.string().trim().min(3, 'Describe this payment.').max(300),
      amountCents: z.coerce.number().int().min(1, 'Amount must be greater than zero.').max(1_000_000_000_00),
      currency: z.enum(CURRENCIES).optional(),
      dueDate: optionalDate,
      reference: z.string().trim().max(120).optional().default(''),
      notes: z.string().trim().max(2000).optional().default(''),
    }),
    req.body,
  );
  const payment = await prisma.paymentRecord.create({
    data: {
      opportunityId: oppId,
      kind: body.kind,
      description: body.description,
      amountCents: body.amountCents,
      currency: body.currency ?? opp.currency,
      dueDate: toDate(body.dueDate),
      reference: body.reference || null,
      notes: body.notes || null,
      createdById: req.auth!.user.id,
    },
  });
  await audit({ action: 'payment.created', entityType: 'PaymentRecord', entityId: payment.id, metadata: { opportunityId: oppId, kind: body.kind, amountCents: body.amountCents }, req });
  res.status(201).json({
    payment: {
      id: payment.id,
      kind: payment.kind,
      description: payment.description,
      amountCents: payment.amountCents,
      currency: payment.currency,
      status: payment.status,
      dueDate: payment.dueDate,
      paidAt: payment.paidAt,
      reference: payment.reference,
      notes: payment.notes,
      contractId: payment.contractId,
      createdAt: payment.createdAt,
    },
  });
});

staffDealsRouter.patch('/payments/:id', requirePermission('opportunities.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const payment = await prisma.paymentRecord.findUnique({ where: { id } });
  if (!payment) throw notFound('Payment record not found.');
  const body = parseBody(
    z.object({
      status: z.enum(PAYMENT_STATUSES).optional(),
      paidAt: optionalDate,
      dueDate: optionalDate,
      reference: z.string().trim().max(120).optional(),
      notes: z.string().trim().max(2000).optional(),
    }),
    req.body,
  );
  const data: import('@prisma/client').Prisma.PaymentRecordUpdateInput = {};
  if (body.status !== undefined) {
    data.status = body.status;
    if (body.status === 'PAID') {
      if (payment.kind === 'CREATOR_PAYOUT') {
        // BackerBridge's commission must be recorded and settled before creator money is released.
        const commission = await prisma.paymentRecord.count({
          where: { opportunityId: payment.opportunityId, kind: 'COMMISSION', status: { not: 'VOID' } },
        });
        if (commission === 0) {
          throw conflict('Record BackerBridge’s commission for this opportunity before marking a creator payout as paid.', 'COMMISSION_REQUIRED');
        }
        const unsettled = await prisma.paymentRecord.count({
          where: { opportunityId: payment.opportunityId, kind: 'COMMISSION', status: { notIn: ['PAID', 'VOID'] } },
        });
        if (unsettled > 0) {
          throw conflict('BackerBridge’s commission must be paid before the creator payout is released.', 'COMMISSION_SETTLED_REQUIRED');
        }
      }
      data.paidAt = body.paidAt !== undefined ? toDate(body.paidAt) ?? new Date() : payment.paidAt ?? new Date();
    } else {
      data.paidAt = null;
    }
  } else if (body.paidAt !== undefined) {
    data.paidAt = toDate(body.paidAt);
  }
  if (body.dueDate !== undefined) data.dueDate = toDate(body.dueDate);
  if (body.reference !== undefined) data.reference = body.reference || null;
  if (body.notes !== undefined) data.notes = body.notes || null;

  const updated = await prisma.paymentRecord.update({ where: { id }, data });
  await audit({ action: 'payment.updated', entityType: 'PaymentRecord', entityId: id, metadata: { status: updated.status, paidAt: updated.paidAt }, req });
  res.json({
    payment: {
      id: updated.id,
      kind: updated.kind,
      description: updated.description,
      amountCents: updated.amountCents,
      currency: updated.currency,
      status: updated.status,
      dueDate: updated.dueDate,
      paidAt: updated.paidAt,
      reference: updated.reference,
      notes: updated.notes,
      contractId: updated.contractId,
    },
  });
});

// ---------------------------------------------------------------------------
// Affiliate performance reports (operator-reported signups, deposits, wagers)
// ---------------------------------------------------------------------------

const performanceMetric = z.coerce.number().int().min(0).max(1_000_000_000);
const performanceMoney = z.coerce.number().int().min(0).max(1_000_000_000_00);

staffDealsRouter.post('/opportunities/:id/performance', requirePermission('opportunities.manage'), async (req, res) => {
  const oppId = firstParam(req.params.id) ?? '';
  const body = parseBody(
    z.object({
      periodStart: dateString,
      periodEnd: dateString,
      source: z.string().trim().min(3, 'Describe where these figures came from.').max(120),
      signups: performanceMetric,
      firstTimeDepositors: performanceMetric,
      depositsCents: performanceMoney,
      wageredCents: performanceMoney,
      netRevenueCents: performanceMoney,
      currency: z.enum(CURRENCIES),
      notes: z.string().trim().max(2000).optional().default(''),
    }),
    req.body,
  );
  const report = await recordPerformanceReport(
    oppId,
    {
      periodStart: new Date(body.periodStart),
      periodEnd: new Date(body.periodEnd),
      source: body.source,
      signups: body.signups,
      firstTimeDepositors: body.firstTimeDepositors,
      depositsCents: body.depositsCents,
      wageredCents: body.wageredCents,
      netRevenueCents: body.netRevenueCents,
      currency: body.currency,
      notes: body.notes || null,
    },
    req.auth!.user.id,
  );
  await audit({ action: 'performance.reported', entityType: 'AffiliatePerformanceReport', entityId: report.id, metadata: { opportunityId: oppId, periodStart: body.periodStart, periodEnd: body.periodEnd, signups: body.signups, depositsCents: body.depositsCents, wageredCents: body.wageredCents }, req });
  res.status(201).json({ report });
});

staffDealsRouter.patch('/performance/:id', requirePermission('opportunities.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const body = parseBody(
    z.object({
      periodStart: dateString.optional(),
      periodEnd: dateString.optional(),
      source: z.string().trim().min(3).max(120).optional(),
      signups: performanceMetric.optional(),
      firstTimeDepositors: performanceMetric.optional(),
      depositsCents: performanceMoney.optional(),
      wageredCents: performanceMoney.optional(),
      netRevenueCents: performanceMoney.optional(),
      currency: z.enum(CURRENCIES).optional(),
      notes: z.string().trim().max(2000).optional(),
    }),
    req.body,
  );
  const report = await updatePerformanceReport(id, {
    ...body,
    periodStart: body.periodStart ? new Date(body.periodStart) : undefined,
    periodEnd: body.periodEnd ? new Date(body.periodEnd) : undefined,
  });
  await audit({ action: 'performance.updated', entityType: 'AffiliatePerformanceReport', entityId: id, metadata: { opportunityId: report.opportunityId }, req });
  res.json({ report });
});

staffDealsRouter.delete('/performance/:id', requirePermission('opportunities.manage'), async (req, res) => {
  const id = firstParam(req.params.id) ?? '';
  const result = await deletePerformanceReport(id);
  await audit({ action: 'performance.deleted', entityType: 'AffiliatePerformanceReport', entityId: id, metadata: { opportunityId: result.opportunityId }, req });
  res.json({ ok: true });
});

// Unused type import guard
export type { OpportunityStage };
export { CAMPAIGN_TYPE_LABELS };
