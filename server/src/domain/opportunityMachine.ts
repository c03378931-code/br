import { OPPORTUNITY_STAGES, STAGE_LABELS, TERMINAL_STAGES } from './constants.js';

/**
 * Sponsorship opportunity stage machine.
 * Pure rules; the service layer adds persistence, notifications and audit.
 */

const FORWARD: Record<string, string[]> = {
  OPPORTUNITY_IDENTIFIED: ['CREATOR_ELIGIBILITY_CHECKED'],
  CREATOR_ELIGIBILITY_CHECKED: ['SPONSOR_CONTACTED'],
  SPONSOR_CONTACTED: ['AWAITING_RESPONSE', 'NEGOTIATING'],
  AWAITING_RESPONSE: ['NEGOTIATING', 'OFFER_RECEIVED'],
  NEGOTIATING: ['OFFER_RECEIVED', 'AWAITING_RESPONSE'],
  OFFER_RECEIVED: ['CREATOR_REVIEWING_OFFER', 'NEGOTIATING'],
  CREATOR_REVIEWING_OFFER: ['COMPLIANCE_APPROVAL', 'NEGOTIATING'],
  COMPLIANCE_APPROVAL: ['AGREEMENT_PENDING', 'NEGOTIATING'],
  AGREEMENT_PENDING: ['PARTNERSHIP_CONFIRMED'],
  PARTNERSHIP_CONFIRMED: ['CAMPAIGN_ACTIVE'],
  CAMPAIGN_ACTIVE: ['CAMPAIGN_COMPLETED'],
};

/** Stages that are at or beyond the creator-facing offer. */
const STAGE_INDEX = new Map<string, number>(OPPORTUNITY_STAGES.map((s, i) => [s, i]));
export const IDX = {
  IDENTIFIED: 0,
  ELIGIBILITY: 1,
  SPONSOR_CONTACTED: 2,
  AWAITING: 3,
  NEGOTIATING: 4,
  OFFER_RECEIVED: 5,
  CREATOR_REVIEWING: 6,
  COMPLIANCE: 7,
  AGREEMENT: 8,
  CONFIRMED: 9,
  ACTIVE: 10,
  COMPLETED: 11,
} as const;

export interface MachineContext {
  stage: string;
  resumeStage: string | null;
  creatorDecision: string;
  autoOk: boolean;
  blockingReasons: string[];
  complianceValid: boolean;
  complianceApproved: boolean;
  contractFullyExecuted: boolean;
  campaignExists: boolean;
  campaignDeliverablesTotal: number;
  campaignDeliverablesOpen: number;
}

export interface TransitionOption {
  to: string;
  label: string;
  kind: 'forward' | 'back' | 'hold' | 'resume' | 'terminal';
  allowed: boolean;
  blockedReason?: string;
}

export function isTerminalStage(stage: string): boolean {
  return TERMINAL_STAGES.includes(stage);
}

/** Reason a target stage cannot be entered right now (undefined when allowed). */
export function entryBlockReason(target: string, ctx: MachineContext): string | undefined {
  switch (target) {
    case 'CREATOR_ELIGIBILITY_CHECKED':
      if (!ctx.autoOk) return `Eligibility checks are not satisfied: ${ctx.blockingReasons.join(' ')}`;
      return undefined;
    case 'CREATOR_REVIEWING_OFFER':
      if (!ctx.autoOk) return `Compliance pre-checks must pass before sharing an offer: ${ctx.blockingReasons.join(' ')}`;
      if (ctx.creatorDecision !== 'PENDING') return 'The creator has already responded to the current offer.';
      return undefined;
    case 'COMPLIANCE_APPROVAL':
      if (ctx.creatorDecision !== 'ACCEPTED') return 'The creator must accept the offer before compliance approval.';
      return undefined;
    case 'AGREEMENT_PENDING':
      if (!ctx.complianceValid) {
        return ctx.complianceApproved
          ? `Compliance approval is no longer valid: ${ctx.blockingReasons.join(' ')}`
          : 'Compliance approval is required first.';
      }
      return undefined;
    case 'PARTNERSHIP_CONFIRMED':
      if (!ctx.complianceValid) {
        return ctx.complianceApproved
          ? `Compliance approval is no longer valid: ${ctx.blockingReasons.join(' ')}`
          : 'Compliance approval is required first.';
      }
      if (ctx.creatorDecision !== 'ACCEPTED') return 'The creator must have accepted the offer.';
      if (!ctx.contractFullyExecuted) return 'The sponsorship contract must be fully executed first.';
      return undefined;
    case 'CAMPAIGN_ACTIVE':
      if (!ctx.complianceValid) {
        return ctx.complianceApproved
          ? `Compliance approval is no longer valid: ${ctx.blockingReasons.join(' ')}`
          : 'Compliance approval is required first.';
      }
      if (!ctx.contractFullyExecuted) return 'The sponsorship contract must be fully executed first.';
      if (!ctx.campaignExists) return 'Create the campaign record before activating the campaign.';
      return undefined;
    case 'CAMPAIGN_COMPLETED':
      if (!ctx.contractFullyExecuted) return 'The sponsorship contract must be fully executed.';
      if (!ctx.campaignExists) return 'No campaign record exists.';
      if (ctx.campaignDeliverablesTotal === 0) return 'Add campaign deliverables and have them approved before completing the campaign.';
      if (ctx.campaignDeliverablesOpen > 0) return `${ctx.campaignDeliverablesOpen} deliverable(s) are not yet approved or cancelled.`;
      return undefined;
    default:
      return undefined;
  }
}

/** All transitions offered for the current stage, with blocked ones explained. */
export function getAllowedTransitions(ctx: MachineContext): TransitionOption[] {
  if (isTerminalStage(ctx.stage)) return [];
  const out: TransitionOption[] = [];
  const seen = new Set<string>();

  const push = (to: string, kind: TransitionOption['kind']) => {
    if (seen.has(to)) return;
    seen.add(to);
    const reason = entryBlockReason(to, ctx);
    out.push({ to, label: STAGE_LABELS[to as keyof typeof STAGE_LABELS] ?? to, kind, allowed: !reason, blockedReason: reason });
  };

  if (ctx.stage === 'ON_HOLD') {
    if (ctx.resumeStage && !TERMINAL_STAGES.includes(ctx.resumeStage) && ctx.resumeStage !== 'ON_HOLD') {
      push(ctx.resumeStage, 'resume');
    }
    push('CANCELLED', 'terminal');
    if ((STAGE_INDEX.get(ctx.resumeStage ?? '') ?? 0) <= IDX.COMPLIANCE) push('DECLINED', 'terminal');
    return out;
  }

  const forward = FORWARD[ctx.stage] ?? [];
  for (const to of forward) {
    const kind: TransitionOption['kind'] = (STAGE_INDEX.get(to) ?? 0) < (STAGE_INDEX.get(ctx.stage) ?? 0) ? 'back' : 'forward';
    push(to, kind);
  }

  push('ON_HOLD', 'hold');

  const idx = STAGE_INDEX.get(ctx.stage) ?? 0;
  if (idx <= IDX.COMPLIANCE) push('DECLINED', 'terminal');
  push('CANCELLED', 'terminal');
  return out;
}

export function isTransitionAllowed(ctx: MachineContext, target: string): { allowed: boolean; reason?: string; kind?: TransitionOption['kind'] } {
  const options = getAllowedTransitions(ctx);
  const found = options.find((o) => o.to === target);
  if (!found) return { allowed: false, reason: `No transition from ${STAGE_LABELS[ctx.stage as keyof typeof STAGE_LABELS] ?? ctx.stage} to ${STAGE_LABELS[target as keyof typeof STAGE_LABELS] ?? target}.` };
  return { allowed: found.allowed, reason: found.blockedReason, kind: found.kind };
}

/** Stages whose entry resets creator decision (offer is being re-negotiated). */
export function resetsCreatorDecision(target: string): boolean {
  const idx = STAGE_INDEX.get(target);
  return idx !== undefined && idx <= IDX.OFFER_RECEIVED;
}

/** Stages whose entry invalidates any prior compliance approval. */
export function resetsCompliance(target: string): boolean {
  const idx = STAGE_INDEX.get(target);
  return idx !== undefined && idx < IDX.COMPLIANCE;
}
