import type { Prisma } from '@prisma/client';
import {
  CAMPAIGN_TYPE_LABELS,
  CONTRACT_STATUS_LABELS,
  STAGE_LABELS,
  type OpportunityStage,
} from '../domain/constants.js';

export const creatorOpportunityInclude = {
  partner: { select: { name: true } },
  contracts: { where: { status: { not: 'TERMINATED' } }, orderBy: { createdAt: 'desc' }, take: 1 },
  campaign: { include: { deliverables: { orderBy: { createdAt: 'asc' } } } },
} satisfies Prisma.SponsorshipOpportunityInclude;

export type CreatorOpportunityRow = Prisma.SponsorshipOpportunityGetPayload<{ include: typeof creatorOpportunityInclude }>;

/** Safe, creator-facing projection of an opportunity. Never exposes internal notes, compliance details or partner contacts. */
export function serializeCreatorOpportunity(opp: CreatorOpportunityRow) {
  const contract = opp.contracts[0] ?? null;
  const stage = opp.stage as OpportunityStage;
  const canRespond = opp.stage === 'CREATOR_REVIEWING_OFFER' && opp.creatorDecision === 'PENDING';
  const campaignStatus = opp.campaign?.status ?? null;
  return {
    id: opp.id,
    reference: opp.reference,
    partnerName: opp.partner.name,
    campaignType: opp.campaignType,
    campaignTypeLabel: CAMPAIGN_TYPE_LABELS[opp.campaignType] ?? opp.campaignType,
    proposedCompensationCents: opp.proposedCompensationCents,
    currency: opp.currency,
    deliverables: opp.deliverables,
    campaignDuration: opp.campaignDuration,
    stage: opp.stage,
    stageLabel: STAGE_LABELS[stage] ?? opp.stage,
    creatorDecision: opp.creatorDecision,
    creatorDecisionAt: opp.creatorDecisionAt,
    creatorResponseNote: opp.creatorResponseNote,
    sharedWithCreatorAt: opp.sharedWithCreatorAt,
    createdAt: opp.createdAt,
    updatedAt: opp.updatedAt,
    closedAt: opp.closedAt,
    canRespond,
    contract: contract
      ? {
          id: contract.id,
          title: contract.title,
          status: contract.status,
          statusLabel: CONTRACT_STATUS_LABELS[contract.status] ?? contract.status,
          valueCents: contract.valueCents,
          currency: contract.currency,
          paymentTerms: contract.paymentTerms,
          disclosureTerms: contract.disclosureTerms,
          effectiveDate: contract.effectiveDate,
          endDate: contract.endDate,
          creatorSignedAt: contract.creatorSignedAt,
          creatorSignedName: contract.creatorSignedName,
          executedAt: contract.executedAt,
          needsSignature: contract.status === 'SENT',
        }
      : null,
    campaign: opp.campaign
      ? {
          id: opp.campaign.id,
          name: opp.campaign.name,
          status: opp.campaign.status,
          startDate: opp.campaign.startDate,
          endDate: opp.campaign.endDate,
          reportingRequirements: opp.campaign.reportingRequirements,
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
            canSubmit: (d.status === 'PENDING' || d.status === 'REVISION_REQUESTED') && opp.campaign?.status !== 'COMPLETED' && opp.campaign?.status !== 'CANCELLED',
          })),
        }
      : null,
    campaignStatus,
  };
}
