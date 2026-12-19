import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/db.js';
import type { Db } from '../lib/db.js';
import { conflict, notFound, unprocessable } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { appLink } from '../lib/mailer.js';
import { notifyStaffByPermission, notifyUser } from '../lib/notify.js';
import { formatMoney } from '../lib/helpers.js';
import {
  APPLICATION_STATUS_LABELS,
  APPROVED_APPLICATION_STATUSES,
  CAMPAIGN_TYPE_LABELS,
  PARTNERSHIP_STAGES,
  STAGE_LABELS,
  TERMINAL_STAGES,
  type ApplicationStatus,
  type OpportunityStage,
} from '../domain/constants.js';
import {
  evaluateOpportunityEligibility,
  opportunityComplianceInclude,
  type EligibilityResult,
} from './compliance.js';
import {
  getAllowedTransitions,
  isTransitionAllowed,
  resetsCompliance,
  resetsCreatorDecision,
  type MachineContext,
  type TransitionOption,
} from '../domain/opportunityMachine.js';

const machineInclude = {
  ...opportunityComplianceInclude,
  contracts: { orderBy: { createdAt: 'desc' as const } },
  campaign: { include: { deliverables: true } },
} satisfies Prisma.SponsorshipOpportunityInclude;

export type OpportunityForMachine = Prisma.SponsorshipOpportunityGetPayload<{ include: typeof machineInclude }>;

export const opportunityDetailInclude = {
  ...machineInclude,
  creatorProfile: { include: { user: { select: { id: true, email: true, fullName: true } } } },
  partner: { include: { verifications: { orderBy: { createdAt: 'desc' as const } } } },
  application: { include: { responses: true, socialAccounts: true } },
  createdBy: { select: { id: true, fullName: true } },
  assignedTo: { select: { id: true, fullName: true, email: true } },
  complianceReviewedBy: { select: { id: true, fullName: true } },
  stageHistory: { orderBy: { createdAt: 'desc' as const }, include: { changedBy: { select: { id: true, fullName: true } } } },
  payments: { orderBy: { createdAt: 'desc' as const } },
  performanceReports: { orderBy: [{ periodEnd: 'desc' as const }, { createdAt: 'desc' as const }], include: { recordedBy: { select: { fullName: true } } } },
  documents: { orderBy: { createdAt: 'desc' as const } },
  threads: { select: { id: true, subject: true, lastMessageAt: true } },
} satisfies Prisma.SponsorshipOpportunityInclude;

export type OpportunityDetail = Prisma.SponsorshipOpportunityGetPayload<{ include: typeof opportunityDetailInclude }>;

export async function loadOpportunityDetail(id: string, db: Db = prisma): Promise<OpportunityDetail> {
  const opp = await db.sponsorshipOpportunity.findUnique({ where: { id }, include: opportunityDetailInclude });
  if (!opp) throw notFound('Sponsorship opportunity not found.');
  return opp;
}

export async function loadOpportunityForMachine(id: string, db: Db = prisma): Promise<OpportunityForMachine> {
  const opp = await db.sponsorshipOpportunity.findUnique({ where: { id }, include: machineInclude });
  if (!opp) throw notFound('Sponsorship opportunity not found.');
  return opp;
}

export function latestContract<T extends { createdAt: Date; status: string }>(contracts: T[]): T | null {
  return contracts.length ? [...contracts].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] : null;
}

export async function buildMachineContext(opp: OpportunityForMachine, db: Db = prisma): Promise<{ ctx: MachineContext; eligibility: EligibilityResult }> {
  const eligibility = await evaluateOpportunityEligibility(opp, db);
  const contract = latestContract(opp.contracts);
  const deliverables = opp.campaign?.deliverables ?? [];
  const ctx: MachineContext = {
    stage: opp.stage,
    resumeStage: opp.resumeStage,
    creatorDecision: opp.creatorDecision,
    autoOk: eligibility.autoOk,
    blockingReasons: eligibility.blockingReasons,
    complianceValid: eligibility.complianceValid,
    complianceApproved: eligibility.complianceApproved,
    contractFullyExecuted: contract?.status === 'FULLY_EXECUTED',
    campaignExists: !!opp.campaign,
    campaignDeliverablesTotal: deliverables.length,
    campaignDeliverablesOpen: deliverables.filter((d) => !['APPROVED', 'CANCELLED'].includes(d.status)).length,
  };
  return { ctx, eligibility };
}

export async function getTransitionOptions(oppId: string, db: Db = prisma): Promise<{ options: TransitionOption[]; eligibility: EligibilityResult; ctx: MachineContext }> {
  const opp = await loadOpportunityForMachine(oppId, db);
  const { ctx, eligibility } = await buildMachineContext(opp, db);
  return { options: getAllowedTransitions(ctx), eligibility, ctx };
}

/**
 * Keep the creator's application status in sync with the opportunity pipeline.
 * Only touches statuses at/after APPROVED; pre-approval statuses are owned by the review workflow.
 */
export async function syncApplicationPipelineStatus(creatorProfileId: string, db: Db, note?: string): Promise<void> {
  const app = await db.application.findFirst({ where: { creatorProfileId }, orderBy: { createdAt: 'desc' } });
  if (!app || !APPROVED_APPLICATION_STATUSES.includes(app.status)) return;

  const opps = await db.sponsorshipOpportunity.findMany({
    where: { creatorProfileId },
    select: { stage: true, sharedWithCreatorAt: true },
  });

  let target: ApplicationStatus = 'APPROVED';
  if (opps.some((o) => PARTNERSHIP_STAGES.includes(o.stage))) {
    target = 'PARTNERSHIP_CONFIRMED';
  } else if (
    opps.some(
      (o) => o.sharedWithCreatorAt && !['DECLINED', 'CANCELLED', 'CAMPAIGN_COMPLETED'].includes(o.stage),
    )
  ) {
    target = 'OPPORTUNITY_AVAILABLE';
  } else if (opps.some((o) => !['DECLINED', 'CANCELLED'].includes(o.stage))) {
    target = 'PARTNERSHIP_SOURCING';
  }

  if (target === app.status) return;
  await db.application.update({ where: { id: app.id }, data: { status: target } });
  await db.applicationStatusHistory.create({
    data: {
      applicationId: app.id,
      fromStatus: app.status,
      toStatus: target,
      changedById: null,
      note: note ?? `Status updated to ${APPLICATION_STATUS_LABELS[target]}.`,
      visibleToCreator: true,
    },
  });
}

export interface TransitionActor {
  id: string;
  fullName: string;
}

/** Execute a validated stage transition with history, audit, notifications and side effects. */
export async function transitionOpportunity(
  oppId: string,
  target: string,
  note: string | null | undefined,
  actor: TransitionActor,
  req?: import('express').Request,
  db: Db = prisma,
): Promise<{ fromStage: string; toStage: string }> {
  const opp = await loadOpportunityForMachine(oppId, db);
  if (opp.stage === target) throw conflict(`The opportunity is already at ${STAGE_LABELS[target as OpportunityStage] ?? target}.`, 'SAME_STAGE');

  const { ctx } = await buildMachineContext(opp, db);
  const check = isTransitionAllowed(ctx, target);
  if (!check.allowed) {
    throw unprocessable(check.reason ?? 'This stage transition is not allowed.', undefined, 'TRANSITION_BLOCKED');
  }

  const now = new Date();
  const cleanNote = note?.trim() ? note.trim().slice(0, 2000) : null;
  const update: Prisma.SponsorshipOpportunityUpdateInput = {
    stage: target,
    stageChangedAt: now,
  };

  // On hold bookkeeping
  if (target === 'ON_HOLD') {
    if (opp.stage !== 'ON_HOLD') update.resumeStage = opp.stage;
  } else if (opp.stage === 'ON_HOLD') {
    update.resumeStage = null;
  }

  // Offer re-negotiation resets prior creator decision and compliance approval
  const decisionReset = resetsCreatorDecision(target) && target !== 'CREATOR_ELIGIBILITY_CHECKED' && target !== 'SPONSOR_CONTACTED' && target !== 'AWAITING_RESPONSE';
  if (target === 'CREATOR_REVIEWING_OFFER') {
    update.sharedWithCreatorAt = now;
    update.creatorDecision = 'PENDING';
    update.creatorDecisionAt = null;
    update.creatorResponseNote = null;
  } else if (decisionReset && ['NEGOTIATING', 'OFFER_RECEIVED'].includes(target)) {
    if (opp.creatorDecision !== 'PENDING' || opp.sharedWithCreatorAt) {
      update.creatorDecision = 'PENDING';
      update.creatorDecisionAt = null;
      update.creatorResponseNote = null;
      update.sharedWithCreatorAt = null;
    }
  }

  if (resetsCompliance(target) && opp.complianceStatus === 'APPROVED') {
    update.complianceStatus = 'REQUIRED';
    update.complianceChecks = null;
    update.complianceNotes = null;
    update.complianceReviewedAt = null;
    update.complianceReviewedBy = { disconnect: true };
  }

  if (TERMINAL_STAGES.includes(target)) update.closedAt = now;

  await prisma.$transaction(async (tx) => {
    await tx.sponsorshipOpportunity.update({ where: { id: opp.id }, data: update });
    await tx.sponsorshipStageHistory.create({
      data: { opportunityId: opp.id, fromStage: opp.stage, toStage: target, changedById: actor.id, note: cleanNote },
    });

    if (target === 'PARTNERSHIP_CONFIRMED' && !opp.campaign) {
      const creatorName = opp.creatorProfile.preferredName || 'Creator';
      await tx.campaign.create({
        data: {
          opportunityId: opp.id,
          name: `${opp.partner.name} × ${creatorName} — ${CAMPAIGN_TYPE_LABELS[opp.campaignType] ?? opp.campaignType}`,
          status: 'PLANNED',
          createdById: actor.id,
          reportingRequirements: null,
          notes: null,
        },
      });
    }
    if (target === 'CAMPAIGN_ACTIVE' && opp.campaign) {
      await tx.campaign.update({ where: { id: opp.campaign.id }, data: { status: 'LIVE', startedAt: now } });
    }
    if (target === 'CAMPAIGN_COMPLETED' && opp.campaign) {
      await tx.campaign.update({ where: { id: opp.campaign.id }, data: { status: 'COMPLETED', completedAt: now } });
    }
    if (target === 'CANCELLED' && opp.campaign && ['PLANNED', 'LIVE', 'PAUSED'].includes(opp.campaign.status)) {
      await tx.campaign.update({ where: { id: opp.campaign.id }, data: { status: 'CANCELLED' } });
    }
    await syncApplicationPipelineStatus(opp.creatorProfileId, tx);
  });

  await audit(
    {
      actorId: actor.id,
      action: 'opportunity.stage_changed',
      entityType: 'SponsorshipOpportunity',
      entityId: opp.id,
      metadata: { reference: opp.reference, from: opp.stage, to: target, note: cleanNote },
      req,
    },
    db,
  );

  await notifyStageChange(opp, target, cleanNote, actor, db);
  return { fromStage: opp.stage, toStage: target };
}

async function notifyStageChange(
  opp: OpportunityForMachine,
  target: string,
  note: string | null,
  actor: TransitionActor,
  db: Db,
): Promise<void> {
  const creatorUserId = opp.creatorProfile.userId;
  const creatorName = opp.creatorProfile.preferredName || 'the creator';
  const stageLabel = STAGE_LABELS[target as OpportunityStage] ?? target;
  const comp = formatMoney(opp.proposedCompensationCents, opp.currency);
  const typeLabel = CAMPAIGN_TYPE_LABELS[opp.campaignType] ?? opp.campaignType;
  const staffLink = `/staff/opportunities/${opp.id}`;
  const wasShared = !!opp.sharedWithCreatorAt;
  const willBeShared = target === 'CREATOR_REVIEWING_OFFER' || wasShared;

  // ── Creator notifications (never expose internal notes) ──────────────────
  if (willBeShared) {
    switch (target) {
      case 'CREATOR_REVIEWING_OFFER':
        await notifyUser(
          {
            userId: creatorUserId,
            type: 'OPPORTUNITY_AVAILABLE',
            title: `New sponsorship opportunity: ${opp.partner.name}`,
            body: `A ${typeLabel.toLowerCase()} opportunity is available for you to review.`,
            link: '/app/opportunities',
            email: {
              subject: `New sponsorship opportunity from ${opp.partner.name}`,
              category: 'opportunity',
              heading: 'A sponsorship opportunity is ready for review',
              paragraphs: [
                `BackerBridge has identified a potential partnership between you and ${opp.partner.name}.`,
                'Please review the proposed arrangement in your dashboard and accept or decline the offer. Accepting allows BackerBridge to complete compliance review and prepare the agreement.',
              ],
              panel: {
                label: `Offer summary · ${opp.reference}`,
                lines: [`Sponsor: ${opp.partner.name}`, `Type: ${typeLabel}`, `Proposed compensation: ${comp}`, `Duration: ${opp.campaignDuration}`],
              },
              cta: { label: 'Review Sponsorship Offer', url: appLink('/app/opportunities') },
            },
          },
          db,
        );
        break;
      case 'COMPLIANCE_APPROVAL':
        await notifyUser(
          {
            userId: creatorUserId,
            type: 'OPPORTUNITY_UPDATE',
            title: 'Offer accepted — compliance review in progress',
            body: `Your accepted offer with ${opp.partner.name} is undergoing compliance review.`,
            link: '/app/opportunities',
          },
          db,
        );
        break;
      case 'AGREEMENT_PENDING':
        await notifyUser(
          {
            userId: creatorUserId,
            type: 'OPPORTUNITY_UPDATE',
            title: 'Agreement preparation underway',
            body: `BackerBridge is preparing the sponsorship agreement with ${opp.partner.name}. You will be notified when it is ready for your signature.`,
            link: '/app/partnerships',
          },
          db,
        );
        break;
      case 'PARTNERSHIP_CONFIRMED':
        await notifyUser(
          {
            userId: creatorUserId,
            type: 'PARTNERSHIP_CONFIRMED',
            title: `Partnership confirmed with ${opp.partner.name}`,
            body: 'Your sponsorship agreement is fully executed. Campaign planning is underway.',
            link: '/app/partnerships',
            email: {
              subject: `Partnership confirmed — ${opp.partner.name}`,
              category: 'contract',
              heading: 'Your partnership is confirmed',
              paragraphs: [
                `The sponsorship agreement between you and ${opp.partner.name} has been fully executed.`,
                'BackerBridge will coordinate campaign onboarding and deliverables with you through your dashboard.',
              ],
              panel: { label: 'Partnership', lines: [`Sponsor: ${opp.partner.name}`, `Type: ${typeLabel}`, `Agreed value: ${comp}`, `Reference: ${opp.reference}`] },
              cta: { label: 'View Partnership', url: appLink('/app/partnerships') },
            },
          },
          db,
        );
        break;
      case 'CAMPAIGN_ACTIVE':
        await notifyUser(
          {
            userId: creatorUserId,
            type: 'CAMPAIGN_UPDATE',
            title: 'Your campaign is now live',
            body: `The ${opp.partner.name} campaign is active. Check your deliverables and reporting requirements.`,
            link: '/app/partnerships',
            email: {
              subject: `Campaign live — ${opp.partner.name}`,
              category: 'contract',
              heading: 'Your campaign is live',
              paragraphs: ['The campaign is now active. Please review your deliverables and reporting requirements in your dashboard.'],
              cta: { label: 'Open Partnership', url: appLink('/app/partnerships') },
            },
          },
          db,
        );
        break;
      case 'CAMPAIGN_COMPLETED':
        await notifyUser(
          {
            userId: creatorUserId,
            type: 'CAMPAIGN_UPDATE',
            title: 'Campaign completed',
            body: `The ${opp.partner.name} campaign has been marked complete. Thank you for delivering.`,
            link: '/app/partnerships',
            email: {
              subject: `Campaign completed — ${opp.partner.name}`,
              category: 'contract',
              heading: 'Campaign completed',
              paragraphs: ['All deliverables for this campaign have been approved and the campaign is complete. Thank you for working with BackerBridge.'],
              cta: { label: 'View Partnership', url: appLink('/app/partnerships') },
            },
          },
          db,
        );
        break;
      case 'ON_HOLD':
        await notifyUser(
          {
            userId: creatorUserId,
            type: 'OPPORTUNITY_UPDATE',
            title: 'Opportunity placed on hold',
            body: `The opportunity with ${opp.partner.name} is temporarily on hold. BackerBridge will keep you updated.`,
            link: '/app/opportunities',
          },
          db,
        );
        break;
      case 'DECLINED':
      case 'CANCELLED':
        await notifyUser(
          {
            userId: creatorUserId,
            type: 'OPPORTUNITY_UPDATE',
            title: target === 'DECLINED' ? 'Sponsorship opportunity closed' : 'Sponsorship opportunity cancelled',
            body: `The opportunity with ${opp.partner.name} is no longer progressing.`,
            link: '/app/opportunities',
          },
          db,
        );
        break;
      default:
        break;
    }
  }

  // ── Staff notifications (in-app) ─────────────────────────────────────────
  if (['DECLINED', 'ON_HOLD'].includes(target) && actor.id) {
    // creator-driven changes are already visible to staff in-app; still notify deal team
  }
  await notifyStaffByPermission(
    'opportunities.view',
    {
      type: target === 'CREATOR_REVIEWING_OFFER' ? 'OPPORTUNITY_UPDATE' : 'OPPORTUNITY_STAGE',
      title: `Opportunity ${opp.reference}: ${stageLabel}`,
      body: `${creatorName} × ${opp.partner.name}${note ? ` — ${note.slice(0, 200)}` : ''}`,
      link: staffLink,
    },
    { excludeUserId: actor.id, db },
  );
}

export { evaluateOpportunityEligibility };
