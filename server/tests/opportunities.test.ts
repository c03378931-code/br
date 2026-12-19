import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import {
  ALL_COMPLIANCE_CHECKS,
  PARTNER_PAYLOAD,
  PDF_BYTES,
  advanceToCreatorReview,
  createApprovedCreator,
  createStaff,
  createVerifiedPartner,
  ensureBaseData,
  latestEmailTo,
  newApp,
  opportunityPayload,
  prisma,
  registerAndVerify,
  registerCreator,
  resetDb,
  ROLE_KEYS,
} from './helpers.js';

let app: ReturnType<typeof newApp>;

beforeAll(async () => {
  app = newApp();
  await ensureBaseData();
});

beforeEach(async () => {
  await resetDb();
});

const DAY = 24 * 60 * 60 * 1000;

async function setupBase() {
  const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
  const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER, { fullName: 'Pat Manager' });
  return { admin, pm };
}

async function setupMatch(
  opts: {
    creator?: Parameters<typeof createApprovedCreator>[2];
    partner?: Partial<Record<string, unknown>>;
    verification?: Partial<Record<string, unknown>>;
    opportunity?: Partial<Record<string, unknown>>;
  } = {},
) {
  const { admin, pm } = await setupBase();
  const creator = await createApprovedCreator(app, admin, opts.creator);
  const partner = await createVerifiedPartner(admin, opts.partner, opts.verification);
  return { admin, pm, creator, partner };
}

async function createOpportunity(
  pm: { client: import('./helpers.js').TestClient },
  creator: { applicationId: string },
  partner: { partnerId: string },
  overrides: Partial<Record<string, unknown>> = {},
) {
  const res = await pm.client.post('/api/staff/opportunities', opportunityPayload(creator.applicationId, partner.partnerId, overrides));
  return res;
}

/** Creates an opportunity and drives it all the way to AGREEMENT_PENDING with compliance approved. */
async function createOpportunityAtAgreementPending(
  opts: {
    creator?: Parameters<typeof createApprovedCreator>[2];
    partner?: Partial<Record<string, unknown>>;
    verification?: Partial<Record<string, unknown>>;
    opportunity?: Partial<Record<string, unknown>>;
  } = {},
) {
  const { admin, pm, creator, partner } = await setupMatch(opts);
  const created = await createOpportunity(pm, creator, partner, opts.opportunity);
  if (created.status !== 201) throw new Error(`opportunity create failed: ${created.status} ${JSON.stringify(created.body)}`);
  const oppId = created.body.id as string;
  const reference = created.body.reference as string;
  await advanceToCreatorReview(pm, oppId);
  const accept = await creator.client.post(`/api/creator/opportunities/${oppId}/respond`, { decision: 'ACCEPTED', note: 'Happy to proceed.' });
  if (accept.status !== 200) throw new Error(`accept failed: ${accept.status} ${JSON.stringify(accept.body)}`);
  const toCompliance = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'COMPLIANCE_APPROVAL', note: 'Offer accepted — starting compliance review.' });
  if (toCompliance.status !== 200) throw new Error(`to compliance failed: ${toCompliance.status} ${JSON.stringify(toCompliance.body)}`);
  const review = await admin.client.post(`/api/staff/opportunities/${oppId}/compliance-review`, {
    checks: ALL_COMPLIANCE_CHECKS,
    notes: 'All eligibility and marketing checks verified against current regulator evidence.',
  });
  if (review.status !== 200) throw new Error(`compliance review failed: ${review.status} ${JSON.stringify(review.body)}`);
  const toAgreement = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'AGREEMENT_PENDING', note: 'Drafting the agreement.' });
  if (toAgreement.status !== 200) throw new Error(`to agreement failed: ${toAgreement.status} ${JSON.stringify(toAgreement.body)}`);
  return { admin, pm, creator, partner, oppId, reference };
}

describe('Opportunity creation & eligibility gates', () => {
  it('requires an approved creator, a currently verified partner, and valid terms', async () => {
    const { admin, pm } = await setupBase();
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    const partner = await createVerifiedPartner(admin);

    // Reviewer has no opportunity permissions
    const forbidden = await reviewer.client.post('/api/staff/opportunities', opportunityPayload('x', partner.partnerId));
    expect(forbidden.status).toBe(403);
    expect((await reviewer.client.get('/api/staff/opportunities')).status).toBe(403);

    // Creator whose application is still pending review
    const pendingCreator = await registerAndVerify(app);
    const pendingSubmit = await pendingCreator.client.post('/api/creator/application/submit', {
      data: (await import('./helpers.js')).buildApplicationPayload(pendingCreator.email, 'GB'),
      currentStep: 6,
    });
    expect(pendingSubmit.status).toBe(201);
    const unapproved = await pm.client.post('/api/staff/opportunities', opportunityPayload(pendingSubmit.body.applicationId, partner.partnerId));
    expect(unapproved.status).toBe(422);
    expect(unapproved.body.error.fields.applicationId).toMatch(/Approve the creator/i);

    // Approved creator but partner is only a prospect (no verification)
    const creator = await createApprovedCreator(app, admin);
    const prospect = await admin.client.post('/api/staff/partners', { ...PARTNER_PAYLOAD, name: 'Prospect Play', contactEmail: 'hello@prospectplay.example', website: 'https://prospectplay.example' });
    expect(prospect.status).toBe(201);
    const unverified = await pm.client.post('/api/staff/opportunities', opportunityPayload(creator.applicationId, prospect.body.id));
    expect(unverified.status).toBe(422);
    expect(unverified.body.error.fields.partnerId).toMatch(/verification/i);

    // Partner with valid verification but still marked CONTACTED must be promoted to Verified/Active first
    const pendingPromote = await createVerifiedPartner(admin, { name: 'Pending Promo', contactEmail: 'x@pendingpromo.example' });
    const promoteVerify = await admin.client.get(`/api/staff/partners/${pendingPromote.partnerId}`);
    expect(promoteVerify.status).toBe(200);
    await prisma.casinoPartner.update({ where: { id: pendingPromote.partnerId }, data: { status: 'CONTACTED' } });
    const wrongStatus = await pm.client.post('/api/staff/opportunities', opportunityPayload(creator.applicationId, pendingPromote.partnerId));
    expect(wrongStatus.status).toBe(422);
    expect(wrongStatus.body.error.fields.partnerId).toMatch(/partner status/i);

    // Invalid commercial terms
    const badTerms = await pm.client.post(
      '/api/staff/opportunities',
      opportunityPayload(creator.applicationId, partner.partnerId, { deliverables: 'short', proposedCompensationCents: -5, commissionRateBps: 99999, campaignType: 'BOGUS' }),
    );
    expect(badTerms.status).toBe(422);
    expect(badTerms.body.error.fields.deliverables).toBeTruthy();
    expect(badTerms.body.error.fields.proposedCompensationCents).toBeTruthy();
    expect(badTerms.body.error.fields.commissionRateBps).toBeTruthy();

    // Valid request succeeds
    const created = await createOpportunity(pm, creator, partner);
    expect(created.status).toBe(201);
    expect(created.body.id).toBeTruthy();
    expect(created.body.reference).toMatch(/^OPP-\d{4}-[A-Z0-9]{5}$/);

    const detail = await pm.client.get(`/api/staff/opportunities/${created.body.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.opportunity.stage).toBe('OPPORTUNITY_IDENTIFIED');
    expect(detail.body.opportunity.complianceStatus).toBe('REQUIRED');
    expect(detail.body.opportunity.proposedCompensationCents).toBe(250000);
    expect(detail.body.opportunity.negotiationNotes).toMatch(/Q3 launch/);
    expect(detail.body.eligibility.autoOk).toBe(true);
    expect(detail.body.eligibility.complianceValid).toBe(false);
    expect(detail.body.stageHistory).toHaveLength(1);
    expect(detail.body.stageHistory[0].toStage).toBe('OPPORTUNITY_IDENTIFIED');
    const next = detail.body.transitions.find((t: { to: string }) => t.to === 'CREATOR_ELIGIBILITY_CHECKED');
    expect(next.allowed).toBe(true);
    expect(detail.body.transitions.some((t: { to: string }) => t.to === 'ON_HOLD')).toBe(true);
    expect(detail.body.transitions.some((t: { to: string }) => t.to === 'CANCELLED')).toBe(true);

    // Audit trail + list endpoint
    expect(await prisma.auditLog.count({ where: { action: 'opportunity.created', entityId: created.body.id } })).toBe(1);
    const list = await pm.client.get(`/api/staff/opportunities?q=${encodeURIComponent('Northstar')}`);
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.items[0].reference).toBe(created.body.reference);
    expect(list.body.items[0].complianceBadge).toBe('PENDING');
    expect(list.body.items[0].partner.name).toBe('Northstar Casino');

    // Assignment: valid staff can be assigned, someone without opportunities.view cannot
    const patched = await pm.client.patch(`/api/staff/opportunities/${created.body.id}`, { assignedToId: reviewer.userId });
    expect(patched.status).toBe(422);
    expect(patched.body.error.fields.assignedToId).toBeTruthy();
    const adminPatch = await admin.client.patch(`/api/staff/opportunities/${created.body.id}`, { assignedToId: pm.userId, negotiationNotes: 'Updated internal note.' });
    expect(adminPatch.status).toBe(200);
    expect(await prisma.notification.count({ where: { userId: pm.userId, type: 'ASSIGNMENT', link: `/staff/opportunities/${created.body.id}` } })).toBe(1);
  });

  it('blocks matching for ineligible audiences, uncovered jurisdictions and restricted markets', async () => {
    const { admin, pm } = await setupBase();

    // 1. Creator with an audience share of 20% under-18s (policy limit is 5%)
    const youngAudience = await createApprovedCreator(app, admin, {
      payloadOverrides: {
        audience: { ageDistribution: { U18: 20, '18-20': 5, '21-24': 15, '25-34': 25, '35-44': 15, '45-54': 12, '55+': 8 } },
      },
    });
    const partnerOk = await createVerifiedPartner(admin, { name: 'Age Aware Casino', contactEmail: 'x@ageaware.example' });
    const audienceBlocked = await pm.client.post('/api/staff/opportunities', opportunityPayload(youngAudience.applicationId, partnerOk.partnerId));
    expect(audienceBlocked.status).toBe(422);
    expect(audienceBlocked.body.error.code).toBe('ELIGIBILITY_BLOCKED');
    expect(audienceBlocked.body.error.message).toMatch(/Audience age suitability/i);
    expect(audienceBlocked.body.error.message).toMatch(/under-18 share 20%/i);

    // 2. Partner licence only covers GB but the creator's audience includes the US
    const creator = await createApprovedCreator(app, admin);
    const gbOnly = await createVerifiedPartner(admin, { name: 'GB Only Casino', contactEmail: 'x@gbonly.example' }, { permittedJurisdictions: ['GB'] });
    const uncovered = await pm.client.post('/api/staff/opportunities', opportunityPayload(creator.applicationId, gbOnly.partnerId));
    expect(uncovered.status).toBe(422);
    expect(uncovered.body.error.code).toBe('ELIGIBILITY_BLOCKED');
    expect(uncovered.body.error.message).toMatch(/Not covered by partner verification/i);

    // 3. Creator residing in a market where creator participation is restricted
    const superAdmin = await createStaff(app, ROLE_KEYS.SUPER_ADMIN);
    const deCreator = await createApprovedCreator(app, admin, { country: 'DE' });
    const dePartner = await createVerifiedPartner(admin, { name: 'Euro Casino', contactEmail: 'x@euro.example' }, { permittedJurisdictions: ['DE', 'GB', 'US'] });
    const deOk = await pm.client.post('/api/staff/opportunities', opportunityPayload(deCreator.applicationId, dePartner.partnerId));
    expect(deOk.status).toBe(201);
    // Only a Super Administrator may change jurisdiction rules
    expect((await admin.client.patch('/api/staff/jurisdictions/DE', { creatorAllowed: false, partnerOperationsAllowed: true, minCreatorAge: 18 })).status).toBe(403);
    try {
      const restrictCreator = await superAdmin.client.patch('/api/staff/jurisdictions/DE', { creatorAllowed: false, partnerOperationsAllowed: true, minCreatorAge: 18, notes: 'Temporarily restricted (test)' });
      expect(restrictCreator.status).toBe(200);
      const blockedByResidence = await pm.client.post('/api/staff/opportunities', opportunityPayload(deCreator.applicationId, dePartner.partnerId));
      expect(blockedByResidence.status).toBe(422);
      expect(blockedByResidence.body.error.code).toBe('ELIGIBILITY_BLOCKED');
      expect(blockedByResidence.body.error.message).toMatch(/Germany is restricted/i);

      // Existing opportunity also becomes blocked live
      const deDetail = await pm.client.get(`/api/staff/opportunities/${deOk.body.id}`);
      expect(deDetail.body.eligibility.autoOk).toBe(false);
      const eligibilityCheck = deDetail.body.eligibility.checks.find((c: { key: string }) => c.key === 'creatorCountryAllowed');
      expect(eligibilityCheck.ok).toBe(false);
      const blockedTransition = await pm.client.post(`/api/staff/opportunities/${deOk.body.id}/transition`, { stage: 'CREATOR_ELIGIBILITY_CHECKED' });
      expect(blockedTransition.status).toBe(422);
      expect(blockedTransition.body.error.code).toBe('TRANSITION_BLOCKED');

      // 4. Partner operations disallowed in an audience jurisdiction
      await superAdmin.client.patch('/api/staff/jurisdictions/DE', { creatorAllowed: true, partnerOperationsAllowed: false, minCreatorAge: 18, notes: 'Partner ops restricted (test)' });
      const blockedByOps = await pm.client.post('/api/staff/opportunities', opportunityPayload(deCreator.applicationId, dePartner.partnerId));
      expect(blockedByOps.status).toBe(422);
      expect(blockedByOps.body.error.code).toBe('ELIGIBILITY_BLOCKED');
      expect(blockedByOps.body.error.message).toMatch(/Restricted by current policy/i);
    } finally {
      await superAdmin.client.patch('/api/staff/jurisdictions/DE', { creatorAllowed: true, partnerOperationsAllowed: true, minCreatorAge: 18, notes: '' });
    }

    // 5. A creator record whose age is below the jurisdiction minimum (simulated data change) is blocked
    const usCreator = await createApprovedCreator(app, admin, { country: 'US' });
    const usPartner = await createVerifiedPartner(admin, { name: 'US Casino', contactEmail: 'x@uscasino.example' }, { permittedJurisdictions: ['GB', 'US'] });
    const underageDob = new Date();
    underageDob.setFullYear(underageDob.getFullYear() - 19);
    await prisma.creatorProfile.update({ where: { userId: usCreator.userId }, data: { dateOfBirth: underageDob } });
    const ageBlocked = await pm.client.post('/api/staff/opportunities', opportunityPayload(usCreator.applicationId, usPartner.partnerId));
    expect(ageBlocked.status).toBe(422);
    expect(ageBlocked.body.error.code).toBe('ELIGIBILITY_BLOCKED');
    expect(ageBlocked.body.error.message).toMatch(/Creator meets minimum age/i);
  });
});

describe('Stage machine, negotiation and compliance gating', () => {
  it('enforces the full compliance path: offer accepted → compliance approval → agreement pending', async () => {
    const { pm, creator, partner } = await setupMatch();
    const created = await createOpportunity(pm, creator, partner);
    expect(created.status).toBe(201);
    const oppId = created.body.id as string;

    // Skipping stages is rejected
    const skip = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'AGREEMENT_PENDING' });
    expect(skip.status).toBe(422);
    expect(skip.body.error.code).toBe('TRANSITION_BLOCKED');
    const same = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'OPPORTUNITY_IDENTIFIED' });
    expect(same.status).toBe(409);
    expect(same.body.error.code).toBe('SAME_STAGE');
    const bogus = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'NOT_A_STAGE' });
    expect(bogus.status).toBe(422);

    // Before sharing, creator cannot see the opportunity at all
    const hidden = await creator.client.get(`/api/creator/opportunities/${oppId}`);
    expect(hidden.status).toBe(404);
    expect((await creator.client.get('/api/creator/opportunities')).body.items).toHaveLength(0);

    // Drive forward to creator review (history recorded for each hop)
    await advanceToCreatorReview(pm, oppId);
    const detail = await pm.client.get(`/api/staff/opportunities/${oppId}`);
    expect(detail.body.opportunity.stage).toBe('CREATOR_REVIEWING_OFFER');
    expect(detail.body.opportunity.sharedWithCreatorAt).not.toBeNull();
    expect(detail.body.stageHistory.length).toBe(6);
    // Internal negotiation notes leaked to staff history note — creator projection must not contain them
    const missingAccept = detail.body.transitions.find((t: { to: string }) => t.to === 'COMPLIANCE_APPROVAL');
    expect(missingAccept.allowed).toBe(false);
    expect(missingAccept.blockedReason).toMatch(/accept the offer/i);
    const blockedCompliance = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'COMPLIANCE_APPROVAL' });
    expect(blockedCompliance.status).toBe(422);
    expect(blockedCompliance.body.error.code).toBe('TRANSITION_BLOCKED');

    // Creator sees the offer and can respond; internal data is never present
    const creatorList = await creator.client.get('/api/creator/opportunities');
    expect(creatorList.body.items).toHaveLength(1);
    const offer = creatorList.body.items[0];
    expect(offer.id).toBe(oppId);
    expect(offer.stage).toBe('CREATOR_REVIEWING_OFFER');
    expect(offer.partnerName).toBe('Northstar Casino');
    expect(offer.canRespond).toBe(true);
    expect(offer.creatorDecision).toBe('PENDING');
    const offerJson = JSON.stringify(creatorList.body);
    expect(offerJson).not.toContain('Q3 launch');
    expect(offerJson).not.toContain('negotiationNotes');
    expect(offerJson).not.toContain('partners@northstar');
    expect(offerJson).not.toContain('UKGC-12345');
    expect(offerJson).not.toContain('complianceNotes');
    expect(offerJson).not.toContain('evidenceSummary');

    // A different creator can neither see nor respond to this offer
    const stranger = await registerAndVerify(app);
    expect((await stranger.client.get(`/api/creator/opportunities/${oppId}`)).status).toBe(404);
    expect((await stranger.client.post(`/api/creator/opportunities/${oppId}/respond`, { decision: 'ACCEPTED' })).status).toBe(404);
    // Creators cannot use staff endpoints
    expect((await creator.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'COMPLIANCE_APPROVAL' })).status).toBe(403);

    // Application pipeline status synced to Opportunity Available once shared
    expect((await creator.client.get('/api/creator/application')).body.application.status).toBe('OPPORTUNITY_AVAILABLE');

    // Invalid decisions rejected
    expect((await creator.client.post(`/api/creator/opportunities/${oppId}/respond`, { decision: 'MAYBE' })).status).toBe(422);

    // Creator accepts
    const accept = await creator.client.post(`/api/creator/opportunities/${oppId}/respond`, { decision: 'ACCEPTED', note: 'Terms work for me.' });
    expect(accept.status).toBe(200);
    expect(accept.body.decision).toBe('ACCEPTED');
    const secondAccept = await creator.client.post(`/api/creator/opportunities/${oppId}/respond`, { decision: 'DECLINED' });
    expect(secondAccept.status).toBe(409);
    expect(secondAccept.body.error.code).toBe('OFFER_NOT_PENDING');
    const afterAccept = await creator.client.get(`/api/creator/opportunities/${oppId}`);
    expect(afterAccept.body.opportunity.canRespond).toBe(false);
    expect(afterAccept.body.opportunity.creatorDecision).toBe('ACCEPTED');

    // Move to compliance approval
    const toCompliance = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'COMPLIANCE_APPROVAL', note: 'Creator accepted.' });
    expect(toCompliance.status).toBe(200);

    // Agreement pending is blocked until compliance is approved
    const prematureAgreement = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'AGREEMENT_PENDING' });
    expect(prematureAgreement.status).toBe(422);
    expect(prematureAgreement.body.error.code).toBe('TRANSITION_BLOCKED');
    expect(prematureAgreement.body.error.message).toMatch(/Compliance approval is required/i);

    // Compliance review is permission-gated: PM cannot approve compliance
    const pmCannotReview = await pm.client.post(`/api/staff/opportunities/${oppId}/compliance-review`, { checks: ALL_COMPLIANCE_CHECKS, notes: 'Trying to approve compliance without permission.' });
    expect(pmCannotReview.status).toBe(403);
    expect(pmCannotReview.body.error.code).toBe('MISSING_PERMISSION');

    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Casey Compliance' });
    // Validation: notes too short and missing attestations
    const shortNotes = await admin.client.post(`/api/staff/opportunities/${oppId}/compliance-review`, { checks: ALL_COMPLIANCE_CHECKS, notes: 'ok' });
    expect(shortNotes.status).toBe(422);
    expect(shortNotes.body.error.fields.notes).toBeTruthy();
    const missingChecks = await admin.client.post(`/api/staff/opportunities/${oppId}/compliance-review`, {
      checks: { ...ALL_COMPLIANCE_CHECKS, responsibleGamblingConfirmed: false, disclosurePlanConfirmed: undefined },
      notes: 'Some checks are still outstanding for this opportunity.',
    });
    expect(missingChecks.status).toBe(422);
    expect(missingChecks.body.error.fields.checks).toBeTruthy();
    expect((await admin.client.get(`/api/staff/opportunities/${oppId}`)).body.opportunity.complianceStatus).toBe('REQUIRED');

    // Approve compliance with all attestations
    const review = await admin.client.post(`/api/staff/opportunities/${oppId}/compliance-review`, {
      checks: ALL_COMPLIANCE_CHECKS,
      notes: 'Verified licence register, jurisdiction coverage, audience age suitability, platform ad policies and responsible-gambling disclosures.',
    });
    expect(review.status).toBe(200);

    const reviewed = await admin.client.get(`/api/staff/opportunities/${oppId}`);
    expect(reviewed.body.opportunity.complianceStatus).toBe('APPROVED');
    expect(reviewed.body.opportunity.complianceReviewedBy.id).toBe(admin.userId);
    expect(reviewed.body.opportunity.complianceReviewedAt).not.toBeNull();
    expect(reviewed.body.eligibility.complianceValid).toBe(true);
    expect(reviewed.body.complianceChecks.disclosurePlanConfirmed).toBe(true);
    const badgeList = await admin.client.get(`/api/staff/opportunities?compliance=valid`);
    expect(badgeList.body.total).toBe(1);
    expect(badgeList.body.items[0].id).toBe(oppId);

    // Audit trail for compliance approval
    expect(await prisma.auditLog.count({ where: { action: 'opportunity.compliance_approved', entityId: oppId } })).toBe(1);

    // Creator projection never contains the compliance rationale
    const creatorNow = await creator.client.get(`/api/creator/opportunities/${oppId}`);
    expect(creatorNow.body.opportunity.stage).toBe('COMPLIANCE_APPROVAL');
    expect(JSON.stringify(creatorNow.body)).not.toContain('Verified licence register');
    expect(JSON.stringify(creatorNow.body)).not.toContain('complianceReviewedBy');

    // Now agreement pending is allowed
    const agreement = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'AGREEMENT_PENDING', note: 'Preparing contract.' });
    expect(agreement.status).toBe(200);
    expect((await pm.client.get(`/api/staff/opportunities/${oppId}`)).body.opportunity.stage).toBe('AGREEMENT_PENDING');
  });

  it('blocks compliance approval when automatic checks fail and recovers once evidence is restored', async () => {
    const { admin, pm, creator, partner } = await setupMatch();
    const created = await createOpportunity(pm, creator, partner);
    const oppId = created.body.id as string;
    await advanceToCreatorReview(pm, oppId);
    await creator.client.post(`/api/creator/opportunities/${oppId}/respond`, { decision: 'ACCEPTED' });
    expect((await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'COMPLIANCE_APPROVAL' })).status).toBe(200);

    // Revoke the partner's licence verification while the deal is in compliance review
    const partnerDetail = await admin.client.get(`/api/staff/partners/${partner.partnerId}`);
    const verificationId = partnerDetail.body.activeVerification.id as string;
    const revoked = await admin.client.post(`/api/staff/partners/${partner.partnerId}/verifications/${verificationId}/revoke`, {
      reason: 'Regulator suspended the licence pending review (test).',
    });
    expect(revoked.status).toBe(200);

    const detail = await admin.client.get(`/api/staff/opportunities/${oppId}`);
    expect(detail.body.eligibility.autoOk).toBe(false);
    expect(detail.body.eligibility.checks.find((c: { key: string }) => c.key === 'partnerVerificationValid').ok).toBe(false);

    // Even an administrator with compliance permission cannot override failed automatic checks
    const blocked = await admin.client.post(`/api/staff/opportunities/${oppId}/compliance-review`, { checks: ALL_COMPLIANCE_CHECKS, notes: 'Attempting to override failed automatic check.' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('COMPLIANCE_BLOCKED');
    expect(blocked.body.error.message).toMatch(/cannot be overridden/i);
    expect((await admin.client.get(`/api/staff/opportunities/${oppId}`)).body.opportunity.complianceStatus).toBe('REQUIRED');

    // Recording a fresh verification restores eligibility and lets compliance proceed
    const { verificationPayload } = await import('./helpers.js');
    const replacement = await admin.client.post(`/api/staff/partners/${partner.partnerId}/verifications`, verificationPayload({ licenseNumber: 'UKGC-99999', notes: 'New licence verified.' }));
    expect(replacement.status).toBe(201);
    const review = await admin.client.post(`/api/staff/opportunities/${oppId}/compliance-review`, {
      checks: ALL_COMPLIANCE_CHECKS,
      notes: 'Replacement licence evidence verified and all checks satisfied.',
    });
    expect(review.status).toBe(200);
    expect((await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'AGREEMENT_PENDING' })).status).toBe(200);
  });

  it('locks commercial terms after acceptance and resets acceptance + compliance when renegotiating', async () => {
    const { admin, pm, creator, partner } = await setupMatch();
    const created = await createOpportunity(pm, creator, partner);
    const oppId = created.body.id as string;
    await advanceToCreatorReview(pm, oppId);

    // Before acceptance terms can be edited; commercial edits are recorded in history
    const editBefore = await pm.client.patch(`/api/staff/opportunities/${oppId}`, { proposedCompensationCents: 300000 });
    expect(editBefore.status).toBe(200);
    const afterEdit = await pm.client.get(`/api/staff/opportunities/${oppId}`);
    expect(afterEdit.body.opportunity.proposedCompensationCents).toBe(300000);
    expect(afterEdit.body.stageHistory[0].note).toBe('Commercial terms updated.');
    expect((await creator.client.get(`/api/creator/opportunities/${oppId}`)).body.opportunity.proposedCompensationCents).toBe(300000);

    // Creator accepts → terms are locked
    expect((await creator.client.post(`/api/creator/opportunities/${oppId}/respond`, { decision: 'ACCEPTED' })).status).toBe(200);
    const locked = await pm.client.patch(`/api/staff/opportunities/${oppId}`, { proposedCompensationCents: 320000 });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('TERMS_LOCKED');
    const lockedDeliverables = await pm.client.patch(`/api/staff/opportunities/${oppId}`, { deliverables: 'Completely different deliverables that were never agreed with the creator.' });
    expect(lockedDeliverables.status).toBe(409);
    // Non-commercial edits remain possible
    const notesOnly = await pm.client.patch(`/api/staff/opportunities/${oppId}`, { negotiationNotes: 'Internal reminder: confirm invoicing contact.' });
    expect(notesOnly.status).toBe(200);

    // Compliance approval, then move back to Negotiating → acceptance & compliance must reset
    expect((await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'COMPLIANCE_APPROVAL' })).status).toBe(200);
    expect(
      (
        await admin.client.post(`/api/staff/opportunities/${oppId}/compliance-review`, {
          checks: ALL_COMPLIANCE_CHECKS,
          notes: 'All checks passed for the first version of the offer.',
        })
      ).status,
    ).toBe(200);
    const back = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'NEGOTIATING', note: 'Renegotiating compensation.' });
    expect(back.status).toBe(200);

    const reset = await prisma.sponsorshipOpportunity.findUniqueOrThrow({ where: { id: oppId } });
    expect(reset.stage).toBe('NEGOTIATING');
    expect(reset.creatorDecision).toBe('PENDING');
    expect(reset.creatorDecisionAt).toBeNull();
    expect(reset.sharedWithCreatorAt).toBeNull();
    expect(reset.complianceStatus).toBe('REQUIRED');
    expect(reset.complianceReviewedAt).toBeNull();
    // While withdrawn the creator no longer sees the opportunity
    expect((await creator.client.get('/api/creator/opportunities')).body.items).toHaveLength(0);

    // Terms are editable again during negotiation; re-share the improved offer and re-accept
    const renegotiated = await pm.client.patch(`/api/staff/opportunities/${oppId}`, { proposedCompensationCents: 350000 });
    expect(renegotiated.status).toBe(200);
    expect((await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'OFFER_RECEIVED' })).status).toBe(200);
    expect((await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'CREATOR_REVIEWING_OFFER' })).status).toBe(200);
    const sharedAgain = await creator.client.get(`/api/creator/opportunities/${oppId}`);
    expect(sharedAgain.body.opportunity.proposedCompensationCents).toBe(350000);
    expect(sharedAgain.body.opportunity.canRespond).toBe(true);
    expect((await creator.client.post(`/api/creator/opportunities/${oppId}/respond`, { decision: 'ACCEPTED' })).status).toBe(200);
    expect((await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'COMPLIANCE_APPROVAL' })).status).toBe(200);

    // Compliance must be re-approved because the offer changed
    const reapprove = await admin.client.post(`/api/staff/opportunities/${oppId}/compliance-review`, {
      checks: ALL_COMPLIANCE_CHECKS,
      notes: 'Re-reviewed compliance for the revised commercial terms.',
    });
    expect(reapprove.status).toBe(200);
    expect((await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'AGREEMENT_PENDING' })).status).toBe(200);
  });

  it('supports declining by the creator, on-hold/resume, cancellation and terminal locks', async () => {
    const { pm, creator, partner } = await setupMatch();
    const created = await createOpportunity(pm, creator, partner);
    const oppId = created.body.id as string;
    await advanceToCreatorReview(pm, oppId);

    // Creator declines the offer
    const decline = await creator.client.post(`/api/creator/opportunities/${oppId}/respond`, { decision: 'DECLINED', note: 'Not a fit for my audience right now.' });
    expect(decline.status).toBe(200);
    const declinedRow = await prisma.sponsorshipOpportunity.findUniqueOrThrow({ where: { id: oppId } });
    expect(declinedRow.stage).toBe('DECLINED');
    expect(declinedRow.closedAt).not.toBeNull();
    expect(declinedRow.creatorDecision).toBe('DECLINED');

    // Creator still sees the outcome but cannot respond again
    const creatorView = await creator.client.get(`/api/creator/opportunities/${oppId}`);
    expect(creatorView.body.opportunity.stage).toBe('DECLINED');
    expect(creatorView.body.opportunity.canRespond).toBe(false);
    expect((await creator.client.post(`/api/creator/opportunities/${oppId}/respond`, { decision: 'ACCEPTED' })).status).toBe(409);

    // Application status reverts to Approved since no active opportunity remains
    expect((await creator.client.get('/api/creator/application')).body.application.status).toBe('APPROVED');

    // Terminal opportunity is locked for staff
    const staffDetail = await pm.client.get(`/api/staff/opportunities/${oppId}`);
    expect(staffDetail.body.transitions).toEqual([]);
    expect((await pm.client.patch(`/api/staff/opportunities/${oppId}`, { negotiationNotes: 'nope' })).status).toBe(409);
    const revive = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'NEGOTIATING' });
    expect(revive.status).toBe(422);

    // Second opportunity: ON_HOLD and resume, then CANCELLED
    const second = await createOpportunity(pm, creator, partner);
    expect(second.status).toBe(201);
    const opp2 = second.body.id as string;
    expect((await pm.client.post(`/api/staff/opportunities/${opp2}/transition`, { stage: 'CREATOR_ELIGIBILITY_CHECKED' })).status).toBe(200);
    expect((await pm.client.post(`/api/staff/opportunities/${opp2}/transition`, { stage: 'SPONSOR_CONTACTED' })).status).toBe(200);
    const hold = await pm.client.post(`/api/staff/opportunities/${opp2}/transition`, { stage: 'ON_HOLD', note: 'Waiting on partner budget confirmation.' });
    expect(hold.status).toBe(200);
    const onHold = await pm.client.get(`/api/staff/opportunities/${opp2}`);
    expect(onHold.body.opportunity.stage).toBe('ON_HOLD');
    expect(onHold.body.opportunity.resumeStage).toBe('SPONSOR_CONTACTED');
    const resumeOption = onHold.body.transitions.find((t: { kind: string }) => t.kind === 'resume');
    expect(resumeOption.to).toBe('SPONSOR_CONTACTED');
    expect(resumeOption.allowed).toBe(true);
    expect((await pm.client.post(`/api/staff/opportunities/${opp2}/transition`, { stage: 'SPONSOR_CONTACTED' })).status).toBe(200);
    const resumed = await prisma.sponsorshipOpportunity.findUniqueOrThrow({ where: { id: opp2 } });
    expect(resumed.stage).toBe('SPONSOR_CONTACTED');
    expect(resumed.resumeStage).toBeNull();

    // Put on hold again and cancel from hold
    expect((await pm.client.post(`/api/staff/opportunities/${opp2}/transition`, { stage: 'ON_HOLD' })).status).toBe(200);
    const cancel = await pm.client.post(`/api/staff/opportunities/${opp2}/transition`, { stage: 'CANCELLED', note: 'Partner withdrew budget.' });
    expect(cancel.status).toBe(200);
    const cancelled = await prisma.sponsorshipOpportunity.findUniqueOrThrow({ where: { id: opp2 } });
    expect(cancelled.stage).toBe('CANCELLED');
    expect(cancelled.closedAt).not.toBeNull();
    expect((await pm.client.post(`/api/staff/opportunities/${opp2}/transition`, { stage: 'CANCELLED' })).status).toBe(409);

    // Staff were notified of the creator's response
    expect(await prisma.notification.count({ where: { userId: pm.userId, type: 'OPPORTUNITY_UPDATE', title: { contains: 'declined offer' } } })).toBe(1);
  });
});

describe('Contracts, campaigns, deliverables, payments and partnerships', () => {
  it('runs the complete deal lifecycle from compliance approval to a completed campaign with commission tracking', async () => {
    const { admin, pm, creator, partner } = await createOpportunityAtAgreementPending();
    const oppId = (await prisma.sponsorshipOpportunity.findFirstOrThrow({ where: { creatorProfile: { userId: creator.userId } } })).id;

    // ── Contract drafting ────────────────────────────────────────────────
    const contractBody = {
      title: 'Northstar Casino × Alex — Sponsored Video Agreement',
      valueCents: 250000,
      paymentTerms: '50% on signature, 50% net-30 after campaign completion.',
      disclosureTerms: 'Creator must include #ad disclosure and responsible-gambling messaging in the sponsored content.',
      effectiveDate: new Date(Date.now() - DAY).toISOString(),
      endDate: new Date(Date.now() + 90 * DAY).toISOString(),
      notes: 'Standard sponsorship terms.',
    };
    const draft = await pm.client.post(`/api/staff/opportunities/${oppId}/contract`, contractBody);
    expect(draft.status).toBe(201);
    const contractId = draft.body.contract.id as string;
    expect(draft.body.contract.status).toBe('DRAFT');
    expect(draft.body.contract.valueCents).toBe(250000);
    expect(draft.body.contract.commissionRateBps).toBe(1500);
    expect(draft.body.contract.commissionCents).toBe(37500);
    expect(draft.body.contract.currency).toBe('USD');

    // One active contract per opportunity
    const duplicate = await pm.client.post(`/api/staff/opportunities/${oppId}/contract`, contractBody);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONTRACT_EXISTS');

    // Draft edits recompute commission; invalid date ranges rejected
    const edited = await pm.client.patch(`/api/staff/contracts/${contractId}`, { valueCents: 300000 });
    expect(edited.status).toBe(200);
    expect(edited.body.contract.commissionCents).toBe(45000);
    const badDates = await pm.client.patch(`/api/staff/contracts/${contractId}`, { effectiveDate: new Date(Date.now() + 10 * DAY).toISOString(), endDate: new Date(Date.now() + 5 * DAY).toISOString() });
    expect(badDates.status).toBe(422);
    const restore = await pm.client.patch(`/api/staff/contracts/${contractId}`, { valueCents: 250000 });
    expect(restore.body.contract.commissionCents).toBe(37500);

    // ── Sending & e-signature ───────────────────────────────────────────
    const send = await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'SEND' });
    expect(send.status).toBe(200);
    expect(send.body.contract.status).toBe('SENT');
    const sentMail = await latestEmailTo(creator.email, 'contract');
    expect(sentMail).toBeTruthy();
    expect(sentMail!.subject).toMatch(/sign your sponsorship agreement/i);
    expect(sentMail!.text).toContain('Northstar Casino');
    expect(await prisma.notification.count({ where: { userId: creator.userId, type: 'CONTRACT_MILESTONE' } })).toBeGreaterThanOrEqual(1);

    // Sent contracts are locked from edits
    const lockedEdit = await pm.client.patch(`/api/staff/contracts/${contractId}`, { valueCents: 999999 });
    expect(lockedEdit.status).toBe(409);
    expect(lockedEdit.body.error.code).toBe('CONTRACT_LOCKED');

    // Creator sees the agreement awaiting signature (and never the internal commission)
    const partnerships = await creator.client.get('/api/creator/partnerships');
    expect(partnerships.status).toBe(200);
    expect(partnerships.body.items).toHaveLength(1);
    const p0 = partnerships.body.items[0];
    expect(p0.stage).toBe('AGREEMENT_PENDING');
    expect(p0.contract.status).toBe('SENT');
    expect(p0.contract.needsSignature).toBe(true);
    expect(JSON.stringify(partnerships.body)).not.toContain('commission');
    expect(JSON.stringify(partnerships.body)).not.toContain('Q3 launch');
    const partnerDetail = await creator.client.get(`/api/creator/partnerships/${oppId}`);
    expect(partnerDetail.status).toBe(200);
    expect(partnerDetail.body.partnership.partnerWebsite).toBe('https://northstar.example');
    expect(partnerDetail.body.partnership.campaign).toBeNull();

    // Consent + signature required
    const noConsent = await creator.client.post(`/api/creator/contracts/${contractId}/sign`, { signatureName: 'Alex Morgan', consent: false });
    expect(noConsent.status).toBe(422);
    const shortName = await creator.client.post(`/api/creator/contracts/${contractId}/sign`, { signatureName: 'A', consent: true });
    expect(shortName.status).toBe(422);
    const sign = await creator.client.post(`/api/creator/contracts/${contractId}/sign`, { signatureName: 'Alex Morgan', consent: true });
    expect(sign.status).toBe(200);
    const signed = await prisma.sponsorshipContract.findUniqueOrThrow({ where: { id: contractId } });
    expect(signed.status).toBe('CREATOR_SIGNED');
    expect(signed.creatorSignedName).toBe('Alex Morgan');
    expect(signed.creatorSignedAt).not.toBeNull();
    // Signing twice is rejected
    const signAgain = await creator.client.post(`/api/creator/contracts/${contractId}/sign`, { signatureName: 'Alex Morgan', consent: true });
    expect(signAgain.status).toBe(409);
    // Another creator cannot sign it
    const other = await registerAndVerify(app);
    expect((await other.client.post(`/api/creator/contracts/${contractId}/sign`, { signatureName: 'Mallory', consent: true })).status).toBe(404);

    // ── Executing the contract ──────────────────────────────────────────
    const noCountersign = await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'EXECUTE' });
    expect(noCountersign.status).toBe(422);
    expect(noCountersign.body.error.fields.partnerSignedName).toBeTruthy();

    // Upload the executed agreement PDF as staff-only evidence
    const upload = await pm.client.upload(`/api/staff/opportunities/${oppId}/files`, PDF_BYTES, 'executed-agreement.pdf', { category: 'CONTRACT' }, 'application/pdf');
    expect(upload.status).toBe(201);
    expect(upload.body.document.visibility).toBe('STAFF_ONLY');
    expect(upload.body.document.category).toBe('CONTRACT');
    const executedDocId = upload.body.document.id as string;
    // Creator cannot download a STAFF_ONLY document (not even their own opportunity's file)
    expect((await creator.client.get(`/api/files/${executedDocId}/download`)).status).toBe(404);
    // Staff with opportunity access can
    expect((await pm.client.get(`/api/files/${executedDocId}/download`)).status).toBe(200);
    // Application Reviewer has no opportunity permissions → cannot read contract files
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    expect((await reviewer.client.get(`/api/files/${executedDocId}/download`)).status).toBe(403);

    const bogusDoc = await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'EXECUTE', partnerSignedName: 'Jordan Lee', executedDocumentId: 'does-not-exist' });
    expect(bogusDoc.status).toBe(422);

    const execute = await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, {
      action: 'EXECUTE',
      partnerSignedName: 'Jordan Lee',
      partnerSignatoryRole: 'Partnerships Director',
      executedDocumentId: executedDocId,
      note: 'Countersigned copy received by email.',
    });
    expect(execute.status).toBe(200);
    expect(execute.body.contract.status).toBe('FULLY_EXECUTED');
    expect(execute.body.contract.partnerSignedName).toBe('Jordan Lee');
    expect(execute.body.contract.executedAt).not.toBeNull();
    expect(execute.body.contract.executedDocumentId).toBe(executedDocId);

    // Commission receivable is created once, tied to the contract
    const commissions = await prisma.paymentRecord.findMany({ where: { opportunityId: oppId, kind: 'COMMISSION' } });
    expect(commissions).toHaveLength(1);
    expect(commissions[0].amountCents).toBe(37500);
    expect(commissions[0].status).toBe('OUTSTANDING');
    expect(commissions[0].currency).toBe('USD');
    expect(commissions[0].contractId).toBe(contractId);
    const executedMail = await latestEmailTo(creator.email, 'contract');
    expect(executedMail!.subject).toMatch(/fully executed/i);

    // ── Partnership confirmed ───────────────────────────────────────────
    const confirm = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'PARTNERSHIP_CONFIRMED', note: 'Agreement executed.' });
    expect(confirm.status).toBe(200);
    let detail = await pm.client.get(`/api/staff/opportunities/${oppId}`);
    expect(detail.body.opportunity.stage).toBe('PARTNERSHIP_CONFIRMED');
    expect(detail.body.opportunity.contractStatus).toBe('FULLY_EXECUTED');
    expect(detail.body.campaign).not.toBeNull();
    expect(detail.body.campaign.status).toBe('PLANNED');

    // Application pipeline status syncs to Partnership Confirmed
    expect((await creator.client.get('/api/creator/application')).body.application.status).toBe('PARTNERSHIP_CONFIRMED');
    const confirmedMail = await latestEmailTo(creator.email, 'contract');
    expect(confirmedMail!.subject).toMatch(/Partnership confirmed/i);

    // ── Campaign setup & deliverables ───────────────────────────────────
    const badCampaign = await pm.client.post(`/api/staff/opportunities/${oppId}/campaign`, {
      name: 'Northstar Q3 Launch',
      startDate: new Date(Date.now() + 10 * DAY).toISOString(),
      endDate: new Date(Date.now() + 5 * DAY).toISOString(),
    });
    expect(badCampaign.status).toBe(422);
    const campaign = await pm.client.post(`/api/staff/opportunities/${oppId}/campaign`, {
      name: 'Northstar Q3 Launch',
      startDate: new Date(Date.now() - DAY).toISOString(),
      endDate: new Date(Date.now() + 60 * DAY).toISOString(),
      reportingRequirements: 'Share analytics screenshots 7 days after the video goes live.',
      notes: 'Script approval required before publication.',
    });
    expect(campaign.status).toBe(200);
    expect(campaign.body.campaign.name).toBe('Northstar Q3 Launch');

    const d1Res = await pm.client.post(`/api/staff/opportunities/${oppId}/deliverables`, {
      title: 'Dedicated sponsored video',
      description: '60–90 second integration with #ad disclosure and responsible-gambling messaging.',
      dueDate: new Date(Date.now() + 21 * DAY).toISOString(),
    });
    expect(d1Res.status).toBe(201);
    const d1 = d1Res.body.deliverable.id as string;
    const d2Res = await pm.client.post(`/api/staff/opportunities/${oppId}/deliverables`, { title: 'Pinned comment with disclosure' });
    expect(d2Res.status).toBe(201);
    const d2 = d2Res.body.deliverable.id as string;

    // Deliverables can't be submitted before the campaign is live
    const earlySubmit = await creator.client.post(`/api/creator/deliverables/${d1}/submit`, { note: 'Trying to submit too early.', url: 'https://www.youtube.com/watch?v=abc123' });
    expect(earlySubmit.status).toBe(409);
    expect(earlySubmit.body.error.code).toBe('CAMPAIGN_NOT_LIVE');

    // Activate campaign
    const activate = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'CAMPAIGN_ACTIVE', note: 'Campaign kickoff.' });
    expect(activate.status).toBe(200);
    detail = await pm.client.get(`/api/staff/opportunities/${oppId}`);
    expect(detail.body.campaign.status).toBe('LIVE');
    expect(detail.body.campaign.startedAt).not.toBeNull();
    expect(await latestEmailTo(creator.email, 'contract')).toMatchObject({ subject: expect.stringMatching(/Campaign live/i) });

    // Staff can't approve an unsubmitted deliverable
    const notSubmitted = await pm.client.patch(`/api/staff/deliverables/${d1}`, { status: 'APPROVED' });
    expect(notSubmitted.status).toBe(409);
    expect(notSubmitted.body.error.code).toBe('INVALID_DELIVERABLE_STATE');

    // Creator submits deliverable 1 (URL validation + success)
    const badUrl = await creator.client.post(`/api/creator/deliverables/${d1}/submit`, { note: 'Published the video.', url: 'javascript:alert(1)' });
    expect(badUrl.status).toBe(422);
    const submit1 = await creator.client.post(`/api/creator/deliverables/${d1}/submit`, { note: 'Published the dedicated video with #ad in the title and description.', url: 'https://www.youtube.com/watch?v=abc123' });
    expect(submit1.status).toBe(200);
    expect((await prisma.campaignDeliverable.findUniqueOrThrow({ where: { id: d1 } })).status).toBe('SUBMITTED');
    // Other creators cannot submit it
    expect((await other.client.post(`/api/creator/deliverables/${d1}/submit`, { note: 'Not mine.' })).status).toBe(404);

    // Staff request a revision (validation + notification + email)
    const shortRevision = await pm.client.patch(`/api/staff/deliverables/${d1}`, { status: 'REVISION_REQUESTED', note: 'x' });
    expect(shortRevision.status).toBe(422);
    const revision = await pm.client.patch(`/api/staff/deliverables/${d1}`, {
      status: 'REVISION_REQUESTED',
      note: 'Please move the responsible-gambling overlay into the first 30 seconds.',
    });
    expect(revision.status).toBe(200);
    expect(revision.body.deliverable.status).toBe('REVISION_REQUESTED');
    const revisionMail = await latestEmailTo(creator.email, 'contract');
    expect(revisionMail!.subject).toMatch(/Revision requested/i);
    expect(revisionMail!.text).toContain('first 30 seconds');

    // Creator resubmits and staff approve
    const resubmit = await creator.client.post(`/api/creator/deliverables/${d1}/submit`, { note: 'Updated the edit with the overlay at 0:12.', url: 'https://www.youtube.com/watch?v=abc124' });
    expect(resubmit.status).toBe(200);
    const approve1 = await pm.client.patch(`/api/staff/deliverables/${d1}`, { status: 'APPROVED', note: 'Overlay confirmed. Approved.' });
    expect(approve1.status).toBe(200);
    expect(approve1.body.deliverable.status).toBe('APPROVED');
    // Approved deliverables cannot be re-reviewed
    expect((await pm.client.patch(`/api/staff/deliverables/${d1}`, { status: 'REVISION_REQUESTED', note: 'Changed my mind here.' })).status).toBe(409);

    // Campaign can't complete while deliverable 2 is still outstanding
    const prematureComplete = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'CAMPAIGN_COMPLETED' });
    expect(prematureComplete.status).toBe(422);
    expect(prematureComplete.body.error.code).toBe('TRANSITION_BLOCKED');
    expect(prematureComplete.body.error.message).toMatch(/deliverable/i);

    // Deliverable 2: creator submits, staff approve
    expect((await creator.client.post(`/api/creator/deliverables/${d2}/submit`, { note: 'Pinned comment published with #ad and 18+ link.' })).status).toBe(200);
    expect((await pm.client.patch(`/api/staff/deliverables/${d2}`, { status: 'APPROVED' })).status).toBe(200);

    // Creator view reflects deliverables and submission state
    const creatorPartnerView = await creator.client.get(`/api/creator/partnerships/${oppId}`);
    expect(creatorPartnerView.status).toBe(200);
    expect(creatorPartnerView.body.partnership.stage).toBe('CAMPAIGN_ACTIVE');
    expect(creatorPartnerView.body.partnership.campaign.deliverables).toHaveLength(2);
    expect(creatorPartnerView.body.partnership.campaign.deliverables.every((d: { status: string; canSubmit: boolean }) => d.status === 'APPROVED' && d.canSubmit === false)).toBe(true);

    // Complete the campaign
    const complete = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'CAMPAIGN_COMPLETED', note: 'Both deliverables approved.' });
    expect(complete.status).toBe(200);
    detail = await pm.client.get(`/api/staff/opportunities/${oppId}`);
    expect(detail.body.opportunity.stage).toBe('CAMPAIGN_COMPLETED');
    expect(detail.body.opportunity.closedAt).not.toBeNull();
    expect(detail.body.campaign.status).toBe('COMPLETED');
    expect(detail.body.campaign.completedAt).not.toBeNull();
    expect(detail.body.transitions).toEqual([]);
    expect(await latestEmailTo(creator.email, 'contract')).toMatchObject({ subject: expect.stringMatching(/Campaign completed/i) });
    // Application status stays Partnership Confirmed
    expect((await creator.client.get('/api/creator/application')).body.application.status).toBe('PARTNERSHIP_CONFIRMED');
    // Deliverables closed
    expect((await creator.client.post(`/api/creator/deliverables/${d2}/submit`, { note: 'Late submission attempt.' })).status).toBe(409);
    expect((await pm.client.patch(`/api/staff/deliverables/${d2}`, { status: 'REVISION_REQUESTED', note: 'Too late for changes.' })).status).toBe(409);

    // ── Payments & revenue ──────────────────────────────────────────────
    const badPay = await pm.client.post(`/api/staff/opportunities/${oppId}/payments`, { kind: 'CREATOR_PAYOUT', description: 'Zero payout', amountCents: 0 });
    expect(badPay.status).toBe(422);
    const badKind = await pm.client.post(`/api/staff/opportunities/${oppId}/payments`, { kind: 'BRIBE', description: 'Invalid kind', amountCents: 100 });
    expect(badKind.status).toBe(422);

    const payout1 = await pm.client.post(`/api/staff/opportunities/${oppId}/payments`, {
      kind: 'CREATOR_PAYOUT',
      description: 'Creator payout — first instalment (50%)',
      amountCents: 125000,
      dueDate: new Date(Date.now() + 7 * DAY).toISOString(),
      reference: 'PO-1001',
    });
    expect(payout1.status).toBe(201);
    expect(payout1.body.payment.status).toBe('OUTSTANDING');
    const payout1Id = payout1.body.payment.id as string;

    // Revenue before payments: commission outstanding, contract executed
    const revBefore = await pm.client.get('/api/staff/revenue');
    expect(revBefore.status).toBe(200);
    let usd = revBefore.body.summaries.find((s: { currency: string }) => s.currency === 'USD');
    expect(usd.commissionOutstandingCents).toBe(37500);
    expect(usd.commissionPaidCents).toBe(0);
    expect(usd.creatorPayoutOutstandingCents).toBe(125000);
    expect(usd.contractValueExecutedCents).toBe(250000);
    expect(usd.paidContractValueCents).toBe(0);

    // Mark commission paid and first payout paid
    const commissionId = commissions[0].id;
    const commissionPaid = await pm.client.patch(`/api/staff/payments/${commissionId}`, { status: 'PAID', reference: 'INV-2026-001' });
    expect(commissionPaid.status).toBe(200);
    expect(commissionPaid.body.payment.status).toBe('PAID');
    expect(commissionPaid.body.payment.paidAt).not.toBeNull();
    const payoutPaid = await pm.client.patch(`/api/staff/payments/${payout1Id}`, { status: 'PAID' });
    expect(payoutPaid.status).toBe(200);
    expect(payoutPaid.body.payment.paidAt).not.toBeNull();

    // Reverting to OUTSTANDING clears paidAt
    const revert = await pm.client.patch(`/api/staff/payments/${payout1Id}`, { status: 'OUTSTANDING' });
    expect(revert.body.payment.paidAt).toBeNull();
    expect((await pm.client.patch(`/api/staff/payments/${payout1Id}`, { status: 'PAID' })).status).toBe(200);

    // Second instalment paid → contract value fully paid out
    const payout2 = await pm.client.post(`/api/staff/opportunities/${oppId}/payments`, { kind: 'CREATOR_PAYOUT', description: 'Creator payout — final instalment', amountCents: 125000 });
    expect(payout2.status).toBe(201);
    expect((await pm.client.patch(`/api/staff/payments/${payout2.body.payment.id}`, { status: 'PAID' })).status).toBe(200);

    // Voided adjustment excluded from totals
    const adj = await pm.client.post(`/api/staff/opportunities/${oppId}/payments`, { kind: 'ADJUSTMENT', description: 'FX adjustment (reversed)', amountCents: 4200 });
    expect(adj.status).toBe(201);
    const voided = await pm.client.patch(`/api/staff/payments/${adj.body.payment.id}`, { status: 'VOID' });
    expect(voided.body.payment.status).toBe('VOID');
    expect(voided.body.payment.paidAt).toBeNull();

    const revAfter = await pm.client.get('/api/staff/revenue');
    usd = revAfter.body.summaries.find((s: { currency: string }) => s.currency === 'USD');
    expect(usd.commissionPaidCents).toBe(37500);
    expect(usd.commissionOutstandingCents).toBe(0);
    expect(usd.creatorPayoutPaidCents).toBe(250000);
    expect(usd.creatorPayoutOutstandingCents).toBe(0);
    expect(usd.adjustmentsCents).toBe(0);
    expect(usd.contractValueExecutedCents).toBe(250000);
    expect(usd.paidContractValueCents).toBe(250000);
    expect(revAfter.body.payments.total).toBe(4);

    const filtered = await pm.client.get('/api/staff/revenue?kind=COMMISSION&status=PAID');
    expect(filtered.body.payments.total).toBe(1);
    expect(filtered.body.payments.items[0].opportunity.reference).toMatch(/^OPP-/);
    expect(filtered.body.payments.items[0].contract.title).toMatch(/Sponsored Video Agreement/);

    // Reviewer cannot view revenue or audit logs
    expect((await reviewer.client.get('/api/staff/revenue')).status).toBe(403);
    expect((await reviewer.client.get('/api/staff/audit-logs')).status).toBe(403);

    // Audit trail covers the lifecycle
    const audit = await admin.client.get('/api/staff/audit-logs?action=contract.executed');
    expect(audit.status).toBe(200);
    expect(audit.body.items.some((r: { entityId: string }) => r.entityId === contractId)).toBe(true);
    const payAudit = await admin.client.get('/api/staff/audit-logs?entityType=PaymentRecord');
    expect(payAudit.body.total).toBeGreaterThanOrEqual(5);

    // Creator messages never contained internal negotiation notes, compliance notes or commission data
    const fullCreatorHistory = JSON.stringify([
      (await creator.client.get('/api/creator/opportunities')).body,
      (await creator.client.get('/api/creator/opportunities/' + oppId)).body,
      creatorPartnerView.body,
      (await creator.client.get('/api/creator/dashboard')).body,
    ]);
    for (const secret of ['Q3 launch', 'negotiationNotes', 'Verified licence register', 'commissionCents', 'commissionRateBps', 'partners@northstar', 'UKGC-12345', 'executed-agreement.pdf']) {
      expect(fullCreatorHistory, `creator surfaces must not contain "${secret}"`).not.toContain(secret);
    }
  });

  it('gates contract creation on stage/compliance and supports recall, offline signature, termination and replacement', async () => {
    const { admin, pm, creator, partner } = await setupMatch();
    const created = await createOpportunity(pm, creator, partner);
    const oppId = created.body.id as string;
    await advanceToCreatorReview(pm, oppId);

    // Not at Agreement Pending yet → contract cannot be drafted
    const tooEarly = await pm.client.post(`/api/staff/opportunities/${oppId}/contract`, { title: 'Premature contract', valueCents: 100000 });
    expect(tooEarly.status).toBe(409);
    expect(tooEarly.body.error.code).toBe('INVALID_STAGE');
    // Campaign endpoints also gated until partnership confirmed
    expect((await pm.client.post(`/api/staff/opportunities/${oppId}/campaign`, { name: 'Too early campaign' })).status).toBe(409);
    expect((await pm.client.post(`/api/staff/opportunities/${oppId}/deliverables`, { title: 'Too early deliverable' })).status).toBe(409);

    // Complete acceptance + compliance + move to agreement stage
    expect((await creator.client.post(`/api/creator/opportunities/${oppId}/respond`, { decision: 'ACCEPTED' })).status).toBe(200);
    expect((await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'COMPLIANCE_APPROVAL' })).status).toBe(200);
    expect(
      (
        await admin.client.post(`/api/staff/opportunities/${oppId}/compliance-review`, {
          checks: ALL_COMPLIANCE_CHECKS,
          notes: 'All compliance checks satisfied for agreement preparation.',
        })
      ).status,
    ).toBe(200);
    expect((await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'AGREEMENT_PENDING' })).status).toBe(200);

    const draft = await pm.client.post(`/api/staff/opportunities/${oppId}/contract`, { title: 'Offline signature agreement', valueCents: 200000, commissionRateBps: 1000 });
    expect(draft.status).toBe(201);
    expect(draft.body.contract.commissionCents).toBe(20000);
    const contractId = draft.body.contract.id as string;

    // Can't execute before send/signature
    expect((await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'EXECUTE', partnerSignedName: 'Jordan Lee' })).status).toBe(409);
    // Send, recall, resend
    expect((await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'SEND' })).status).toBe(200);
    expect((await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'RECALL' })).status).toBe(200);
    expect((await prisma.sponsorshipContract.findUniqueOrThrow({ where: { id: contractId } })).status).toBe('DRAFT');
    expect((await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'RECALL' })).status).toBe(409);
    expect((await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'SEND' })).status).toBe(200);

    // Record offline creator signature (note required)
    const noNote = await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'MARK_CREATOR_SIGNED' });
    expect(noNote.status).toBe(422);
    const offline = await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'MARK_CREATOR_SIGNED', note: 'Signed PDF received by email from the creator on 12 June.' });
    expect(offline.status).toBe(200);
    expect(offline.body.contract.status).toBe('CREATOR_SIGNED');

    // Execute, then terminate: partnership confirmation is blocked without a fully executed contract
    const execute = await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'EXECUTE', partnerSignedName: 'Jordan Lee' });
    expect(execute.status).toBe(200);
    expect(execute.body.contract.status).toBe('FULLY_EXECUTED');
    const terminate = await pm.client.post(`/api/staff/contracts/${contractId}/milestones`, { action: 'TERMINATE', note: 'Partner requested a different contracting entity.' });
    expect(terminate.status).toBe(200);
    expect(terminate.body.contract.status).toBe('TERMINATED');
    expect(terminate.body.contract.terminationReason).toMatch(/contracting entity/);

    const blockedConfirm = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'PARTNERSHIP_CONFIRMED' });
    expect(blockedConfirm.status).toBe(422);
    expect(blockedConfirm.body.error.message).toMatch(/fully executed/i);

    // After termination the creator can still see the terminated agreement in partnerships
    const creatorPartnerships = await creator.client.get('/api/creator/partnerships');
    expect(creatorPartnerships.body.items).toHaveLength(1);
    expect(creatorPartnerships.body.items[0].contract).toBeNull();

    // A replacement contract can be drafted, signed and executed
    const replacement = await pm.client.post(`/api/staff/opportunities/${oppId}/contract`, { title: 'Replacement agreement', valueCents: 200000, commissionRateBps: 1000 });
    expect(replacement.status).toBe(201);
    const contract2 = replacement.body.contract.id as string;
    expect((await pm.client.post(`/api/staff/contracts/${contract2}/milestones`, { action: 'SEND' })).status).toBe(200);
    expect((await creator.client.post(`/api/creator/contracts/${contract2}/sign`, { signatureName: 'Alex Morgan', consent: true })).status).toBe(200);
    expect((await pm.client.post(`/api/staff/contracts/${contract2}/milestones`, { action: 'EXECUTE', partnerSignedName: 'Jordan Lee' })).status).toBe(200);
    const confirm = await pm.client.post(`/api/staff/opportunities/${oppId}/transition`, { stage: 'PARTNERSHIP_CONFIRMED' });
    expect(confirm.status).toBe(200);

    // Terminating the first contract voided its unpaid commission; the replacement contract has its own receivable
    const commissionRows = await prisma.paymentRecord.findMany({ where: { opportunityId: oppId, kind: 'COMMISSION' }, orderBy: { createdAt: 'asc' } });
    expect(commissionRows).toHaveLength(2);
    expect(commissionRows[0].contractId).toBe(contractId);
    expect(commissionRows[0].status).toBe('VOID');
    expect(commissionRows[0].notes).toMatch(/terminated/i);
    expect(commissionRows[1].contractId).toBe(contract2);
    expect(commissionRows[1].amountCents).toBe(20000);
    expect(commissionRows[1].status).toBe('OUTSTANDING');

    // The partnership detail now shows the new contract
    const partnerView = await creator.client.get(`/api/creator/partnerships/${oppId}`);
    expect(partnerView.body.partnership.contract.title).toBe('Replacement agreement');
    expect(partnerView.body.partnership.contract.status).toBe('FULLY_EXECUTED');
    expect(partnerView.body.partnership.campaign.status).toBe('PLANNED');
  });

  it('prevents a creator from seeing another creator’s partnerships and blocks staff from managing closed campaigns', async () => {
    const { pm, creator } = await createOpportunityAtAgreementPending();
    const opp = await prisma.sponsorshipOpportunity.findFirstOrThrow({ where: { creatorProfile: { userId: creator.userId } } });

    // A different creator sees nothing
    const stranger = await registerAndVerify(app);
    const list = await stranger.client.get('/api/creator/partnerships');
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(0);
    expect((await stranger.client.get(`/api/creator/partnerships/${opp.id}`)).status).toBe(404);
    // But the owning creator does see the partnership (agreement stage is visible for signing)
    const own = await creator.client.get('/api/creator/partnerships');
    expect(own.body.items).toHaveLength(1);
    expect(own.body.items[0].id).toBe(opp.id);

    // Cancel the opportunity at agreement stage → terminal and no longer considered a partnership
    const cancel = await pm.client.post(`/api/staff/opportunities/${opp.id}/transition`, { stage: 'CANCELLED', note: 'Both sides agreed not to proceed.' });
    expect(cancel.status).toBe(200);
    expect((await creator.client.get('/api/creator/partnerships')).body.items).toHaveLength(0);
    expect((await pm.client.post(`/api/staff/opportunities/${opp.id}/contract`, { title: 'After cancel', valueCents: 1000 })).status).toBe(409);
  });
});

// Keep unused fixture import referenced for future extension
void PARTNER_PAYLOAD;

describe('Affiliate performance reports', () => {
  it('records operator figures, prevents overlapping periods, feeds the creator dashboard and stays private to the creator', async () => {
    const { admin, pm, creator, oppId } = await createOpportunityAtAgreementPending();

    // Early-stage opportunities cannot carry performance figures.
    const early = await setupMatch();
    const earlyOpp = await createOpportunity(early.pm, early.creator, early.partner);
    expect(earlyOpp.status).toBe(201);
    const tooEarly = await early.pm.client.post(`/api/staff/opportunities/${earlyOpp.body.id}/performance`, {
      periodStart: '2026-11-01',
      periodEnd: '2026-12-01',
      source: 'Operator affiliate report',
      signups: 1,
      firstTimeDepositors: 1,
      depositsCents: 100,
      wageredCents: 100,
      netRevenueCents: 10,
      currency: 'GBP',
    });
    expect(tooEarly.status).toBe(409);
    expect(tooEarly.body.error.code).toBe('PERFORMANCE_STAGE_INVALID');

    const created = await pm.client.post(`/api/staff/opportunities/${oppId}/performance`, {
      periodStart: '2026-11-01',
      periodEnd: '2026-12-01',
      source: 'Operator affiliate report – November',
      signups: 120,
      firstTimeDepositors: 45,
      depositsCents: 500000,
      wageredCents: 2500000,
      netRevenueCents: 75000,
      currency: 'GBP',
      notes: 'November statement',
    });
    expect(created.status).toBe(201);
    const reportId = created.body.report.id as string;
    expect(created.body.report).toMatchObject({ signups: 120, depositsCents: 500000, wageredCents: 2500000, currency: 'GBP' });

    // Overlapping periods are rejected so creator totals can never double-count.
    const overlap = await pm.client.post(`/api/staff/opportunities/${oppId}/performance`, {
      periodStart: '2026-11-15',
      periodEnd: '2026-12-15',
      source: 'Duplicate statement',
      signups: 10,
      firstTimeDepositors: 5,
      depositsCents: 1000,
      wageredCents: 2000,
      netRevenueCents: 100,
      currency: 'GBP',
    });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.code).toBe('PERFORMANCE_PERIOD_OVERLAP');

    // Invalid periods and negative figures are rejected.
    const invalidPeriod = await pm.client.post(`/api/staff/opportunities/${oppId}/performance`, {
      periodStart: '2026-12-01',
      periodEnd: '2026-11-01',
      source: 'Reversed dates',
      signups: 1,
      firstTimeDepositors: 1,
      depositsCents: 1,
      wageredCents: 1,
      netRevenueCents: 1,
      currency: 'GBP',
    });
    expect(invalidPeriod.status).toBe(422);
    const negative = await pm.client.patch(`/api/staff/performance/${reportId}`, { depositsCents: -5 });
    expect(negative.status).toBe(422);

    // The creator sees only their own real totals.
    const performance = await creator.client.get('/api/creator/performance');
    expect(performance.status).toBe(200);
    expect(performance.body.totals).toHaveLength(1);
    expect(performance.body.totals[0]).toMatchObject({
      currency: 'GBP',
      signups: 120,
      firstTimeDepositors: 45,
      depositsCents: 500000,
      wageredCents: 2500000,
      netRevenueCents: 75000,
      reportCount: 1,
    });
    expect(performance.body.partnerships[0]).toMatchObject({ id: oppId, signups: 120, depositsCents: 500000 });
    expect(performance.body.recent[0]).toMatchObject({ source: 'Operator affiliate report – November', recordedBy: 'Pat Manager' });

    const stranger = await registerAndVerify(app);
    expect((await stranger.client.get('/api/creator/performance')).body.totals).toHaveLength(0);
    expect((await creator.client.get(`/api/staff/opportunities/${oppId}`)).status).toBe(403);

    // Staff detail includes the report; edits update the creator totals.
    const detail = await admin.client.get(`/api/staff/opportunities/${oppId}`);
    expect(detail.body.performanceReports).toHaveLength(1);
    expect(detail.body.performanceReports[0]).toMatchObject({ id: reportId, signups: 120, recordedBy: 'Pat Manager' });
    const updated = await pm.client.patch(`/api/staff/performance/${reportId}`, { depositsCents: 600000, signups: 130 });
    expect(updated.status).toBe(200);
    expect(updated.body.report).toMatchObject({ depositsCents: 600000, signups: 130 });
    expect((await creator.client.get('/api/creator/performance')).body.totals[0]).toMatchObject({ depositsCents: 600000, signups: 130 });

    // Deleting removes it from the creator view.
    expect((await pm.client.delete(`/api/staff/performance/${reportId}`)).status).toBe(200);
    expect((await creator.client.get('/api/creator/performance')).body.totals).toHaveLength(0);

    // Audited actions.
    expect(await prisma.auditLog.count({ where: { action: 'performance.reported', entityId: reportId } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'performance.updated', entityId: reportId } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'performance.deleted', entityId: reportId } })).toBe(1);
  });
});

describe('Casino affiliate account links', () => {
  it('lets creators submit affiliate IDs, staff verify them, and keeps them private and audited', async () => {
    const { admin, pm, creator, oppId } = await createOpportunityAtAgreementPending();

    const unverified = await registerCreator(app);
    const blocked = await unverified.client.post('/api/creator/casino-links', { affiliateId: 'UNVERIFIED-1' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const created = await creator.client.post('/api/creator/casino-links', {
      opportunityId: oppId,
      affiliateId: 'BB-ALEX-01',
      affiliateLink: 'https://casino.example/aff/123',
    });
    expect(created.status).toBe(201);
    expect(created.body.link).toMatchObject({ status: 'PENDING', affiliateId: 'BB-ALEX-01' });
    const linkId = created.body.link.id as string;
    expect(created.body.link.partnerName).toBeTruthy();
    expect(created.body.link.opportunityReference).toMatch(/^OPP-/);

    // Duplicates, malformed IDs and non-http links are rejected.
    expect((await creator.client.post('/api/creator/casino-links', { affiliateId: 'BB-ALEX-01' })).status).toBe(409);
    expect((await creator.client.post('/api/creator/casino-links', { affiliateId: 'bad id!' })).status).toBe(422);
    expect((await creator.client.post('/api/creator/casino-links', { affiliateId: 'BB-ALEX-02', affiliateLink: 'javascript:alert(1)' })).status).toBe(422);

    // A different creator cannot attach a link to someone else's partnership.
    const stranger = await registerAndVerify(app);
    expect((await stranger.client.post('/api/creator/casino-links', { opportunityId: oppId, affiliateId: 'OTHER-1' })).status).toBe(404);
    expect((await stranger.client.get('/api/creator/casino-links')).body.items).toHaveLength(0);

    // Staff queue with creator identity; creators are denied staff access.
    const queue = await admin.client.get('/api/staff/casino-links?status=PENDING');
    expect(queue.status).toBe(200);
    expect(queue.body.items).toHaveLength(1);
    expect(queue.body.items[0]).toMatchObject({ affiliateId: 'BB-ALEX-01', creator: { email: creator.email, fullName: 'Alex Morgan' } });
    expect((await admin.client.get(`/api/staff/casino-links?q=${encodeURIComponent('BB-ALEX')}`)).body.total).toBe(1);
    expect((await creator.client.get('/api/staff/casino-links')).status).toBe(403);

    // Verify with a visible note.
    const verified = await pm.client.patch(`/api/staff/casino-links/${linkId}`, { action: 'VERIFY', note: 'Matched in the operator affiliate dashboard.' });
    expect(verified.status).toBe(200);
    expect(verified.body.link).toMatchObject({ status: 'VERIFIED', reviewedBy: 'Pat Manager', reviewNote: 'Matched in the operator affiliate dashboard.' });
    const creatorList = await creator.client.get('/api/creator/casino-links');
    expect(creatorList.body.items[0]).toMatchObject({ status: 'VERIFIED', reviewNote: 'Matched in the operator affiliate dashboard.' });
    expect((await creator.client.delete(`/api/creator/casino-links/${linkId}`)).status).toBe(409);
    expect((await pm.client.patch(`/api/staff/casino-links/${linkId}`, { action: 'VERIFY' })).status).toBe(409);

    // A rejected link can be withdrawn and resubmitted.
    const rejectedLink = await creator.client.post('/api/creator/casino-links', { affiliateId: 'BB-ALEX-02' });
    expect(rejectedLink.status).toBe(201);
    const rejected = await pm.client.patch(`/api/staff/casino-links/${rejectedLink.body.link.id}`, { action: 'REJECT', note: 'ID does not match the operator record.' });
    expect(rejected.body.link.status).toBe('REJECTED');
    expect((await creator.client.delete(`/api/creator/casino-links/${rejectedLink.body.link.id}`)).status).toBe(200);
    expect((await creator.client.post('/api/creator/casino-links', { affiliateId: 'BB-ALEX-02' })).status).toBe(201);

    // Audit trail.
    expect(await prisma.auditLog.count({ where: { action: 'affiliate_link.submitted' } })).toBe(3);
    expect(await prisma.auditLog.count({ where: { action: 'affiliate_link.verified', entityId: linkId } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'affiliate_link.rejected' } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'affiliate_link.withdrawn' } })).toBe(1);
  });
});

describe('BackerBridge commission protection', () => {
  it('blocks releasing a creator payout until the commission is recorded and settled', async () => {
    const { pm, oppId } = await createOpportunityAtAgreementPending();
    const payout = await pm.client.post(`/api/staff/opportunities/${oppId}/payments`, {
      kind: 'CREATOR_PAYOUT',
      description: 'Creator payout before commission',
      amountCents: 10000,
    });
    expect(payout.status).toBe(201);
    const payoutId = payout.body.payment.id as string;

    // No commission recorded yet.
    const none = await pm.client.patch(`/api/staff/payments/${payoutId}`, { status: 'PAID' });
    expect(none.status).toBe(409);
    expect(none.body.error.code).toBe('COMMISSION_REQUIRED');

    // Commission recorded but outstanding.
    const commission = await pm.client.post(`/api/staff/opportunities/${oppId}/payments`, {
      kind: 'COMMISSION',
      description: 'BackerBridge commission',
      amountCents: 1500,
    });
    expect(commission.status).toBe(201);
    const unsettled = await pm.client.patch(`/api/staff/payments/${payoutId}`, { status: 'PAID' });
    expect(unsettled.status).toBe(409);
    expect(unsettled.body.error.code).toBe('COMMISSION_SETTLED_REQUIRED');

    // Once the commission is paid, the payout can be released.
    expect((await pm.client.patch(`/api/staff/payments/${commission.body.payment.id}`, { status: 'PAID' })).status).toBe(200);
    const released = await pm.client.patch(`/api/staff/payments/${payoutId}`, { status: 'PAID' });
    expect(released.status).toBe(200);
    expect(released.body.payment.paidAt).not.toBeNull();
  });
});

describe('Casino partner deletion', () => {
  it('deletes unused partners but blocks partners with sponsorship opportunities', async () => {
    const { admin, partner } = await createOpportunityAtAgreementPending();

    const blocked = await admin.client.delete(`/api/staff/partners/${partner.partnerId}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('PARTNER_HAS_OPPORTUNITIES');

    const spare = await createVerifiedPartner(admin);
    expect((await admin.client.delete(`/api/staff/partners/${spare.partnerId}`)).status).toBe(200);
    expect((await admin.client.get(`/api/staff/partners/${spare.partnerId}`)).status).toBe(404);
    expect(await prisma.auditLog.count({ where: { action: 'partner.deleted', entityId: spare.partnerId } })).toBe(1);

    // Reviewers cannot delete partners.
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    expect((await reviewer.client.delete(`/api/staff/partners/${partner.partnerId}`)).status).toBe(403);
  });
});
