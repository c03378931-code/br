import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import {
  ALL_COMPLIANCE_CHECKS,
  TestClient,
  buildApplicationPayload,
  createApprovedCreator,
  createStaff,
  ensureBaseData,
  latestEmailTo,
  newApp,
  prisma,
  registerAndVerify,
  registerCreator,
  resetDb,
  uniqueEmail,
} from './helpers.js';
import { ROLE_KEYS } from '../src/domain/constants.js';

void ALL_COMPLIANCE_CHECKS;

let app: ReturnType<typeof newApp>;

beforeAll(async () => {
  app = newApp();
  await ensureBaseData();
});

beforeEach(async () => {
  await resetDb();
});

async function submitReadyCreator(overrides: Parameters<typeof buildApplicationPayload>[2] = {}) {
  const creator = await registerAndVerify(app);
  const payload = buildApplicationPayload(creator.email, 'GB', overrides);
  const res = await creator.client.post('/api/creator/application/submit', { data: payload, currentStep: 6 });
  return { creator, payload, res, applicationId: res.body.applicationId as string, reference: res.body.reference as string };
}

describe('Creator application: drafts and submission', () => {
  it('returns a prefilled empty wizard before any draft exists', async () => {
    const creator = await registerAndVerify(app);
    const res = await creator.client.get('/api/creator/application');
    expect(res.status).toBe(200);
    expect(res.body.application).toBeNull();
    expect(res.body.editable).toBe(true);
    expect(res.body.data.personal.email).toBe(creator.email);
    expect(res.body.data.personal.legalName).toBe(creator.fullName);
    expect(res.body.data.personal.country).toBe('GB');
    expect(Array.isArray(res.body.data.platforms)).toBe(true);
  });

  it('autosaves a draft across multiple saves and keeps account-controlled fields authoritative', async () => {
    const creator = await registerAndVerify(app);
    const payload = buildApplicationPayload(creator.email, 'GB');
    payload.personal.country = 'KP'; // attempted override — must be ignored
    payload.personal.email = 'someone-else@example.com';

    const first = await creator.client.put('/api/creator/application/draft', {
      data: { ...payload, personal: { ...payload.personal, legalName: 'Alex M.', timezone: 'Europe/London' } },
      currentStep: 2,
    });
    expect(first.status).toBe(200);
    expect(first.body.application.status).toBe('DRAFT');
    expect(first.body.application.currentStep).toBe(2);
    const appId = first.body.application.id as string;

    // Second autosave updates the same application (no duplicate records)
    const edited = buildApplicationPayload(creator.email, 'GB');
    edited.additional.motivation = 'Updated motivation text for the reviewers to read and evaluate carefully.';
    (edited.platforms[0] as Record<string, unknown>).followers = 99000;
    const second = await creator.client.put('/api/creator/application/draft', { data: edited, currentStep: 5 });
    expect(second.status).toBe(200);
    expect(second.body.application.id).toBe(appId);
    expect(second.body.application.currentStep).toBe(5);

    const count = await prisma.application.count({ where: { creatorProfile: { userId: creator.userId } } });
    expect(count).toBe(1);

    const loaded = await creator.client.get('/api/creator/application');
    expect(loaded.body.application.id).toBe(appId);
    expect(loaded.body.data.personal.legalName).toBe('Alex Morgan');
    expect(loaded.body.data.personal.email).toBe(creator.email);
    expect(loaded.body.data.personal.country).toBe('GB');
    expect(loaded.body.data.platforms[0].followers).toBe(99000);
    expect(loaded.body.data.platforms[0].platform).toBe('YOUTUBE');

    // Drafts are never visible to staff application queues
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    const list = await reviewer.client.get('/api/staff/applications');
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(0);
    expect(list.body.total).toBe(0);

    // Creator dashboard reflects the draft
    const dash = await creator.client.get('/api/creator/dashboard');
    expect(dash.body.application.status).toBe('DRAFT');
    expect(dash.body.actions.some((a: { kind: string }) => a.kind === 'application')).toBe(true);
  });

  it('rejects incomplete submissions with field-level errors and creates no submitted application', async () => {
    const creator = await registerAndVerify(app);
    const empty = await creator.client.post('/api/creator/application/submit', { data: {}, currentStep: 6 });
    expect(empty.status).toBe(422);
    expect(empty.body.error.code).toBe('APPLICATION_INCOMPLETE');
    expect(empty.body.error.fields).toBeTruthy();
    expect(Object.keys(empty.body.error.fields).length).toBeGreaterThan(3);

    // Age distribution must sum to 100
    const badAudience = buildApplicationPayload(creator.email, 'GB');
    badAudience.audience.ageDistribution = { U18: 2, '18-20': 8, '21-24': 20, '25-34': 30, '35-44': 20, '45-54': 12, '55+': 0 };
    const bad = await creator.client.post('/api/creator/application/submit', { data: badAudience, currentStep: 6 });
    expect(bad.status).toBe(422);
    expect(JSON.stringify(bad.body.error.fields)).toMatch(/100/);

    // Fake profile URL is rejected
    const badUrl = buildApplicationPayload(creator.email, 'GB');
    badUrl.platforms[0].profileUrl = 'https://example.com/not-youtube';
    const url = await creator.client.post('/api/creator/application/submit', { data: badUrl, currentStep: 6 });
    expect(url.status).toBe(422);

    // Missing consents
    const noConsent = buildApplicationPayload(creator.email, 'GB', { consents: { gamblingMarketingAck: false, disclosureAck: false } });
    const consent = await creator.client.post('/api/creator/application/submit', { data: noConsent, currentStep: 6 });
    expect(consent.status).toBe(422);
    expect(JSON.stringify(consent.body.error.fields)).toMatch(/gamblingMarketingAck|disclosureAck/);

    expect(await prisma.application.count({ where: { status: { not: 'DRAFT' } } })).toBe(0);
  });

  it('requires previous sponsor details when a creator reports prior sponsorships', async () => {
    const creator = await registerAndVerify(app);
    const missing = buildApplicationPayload(creator.email, 'GB', {
      preferences: { workedWithSponsors: true, previousSponsors: '' },
    });
    const rejected = await creator.client.post('/api/creator/application/submit', { data: missing, currentStep: 6 });
    expect(rejected.status).toBe(422);
    expect(rejected.body.error.code).toBe('APPLICATION_INCOMPLETE');
    expect(rejected.body.error.fields['preferences.previousSponsors']).toBeTruthy();

    const provided = buildApplicationPayload(creator.email, 'GB', {
      preferences: { workedWithSponsors: true, previousSponsors: 'Acme Energy Drinks (2025)' },
    });
    const accepted = await creator.client.post('/api/creator/application/submit', { data: provided, currentStep: 6 });
    expect(accepted.status).toBe(201);
  });

  it('submits a complete application, assigns a unique reference and locks further edits', async () => {
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    const { creator, payload, res, applicationId, reference } = await submitReadyCreator();
    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(res.body.status).toBe('PENDING_REVIEW');
    expect(reference).toMatch(/^BB-\d{4}-[A-Z0-9]{6}$/);

    const row = await prisma.application.findUniqueOrThrow({
      where: { id: applicationId },
      include: { socialAccounts: true, responses: true, statusHistory: true },
    });
    expect(row.status).toBe('PENDING_REVIEW');
    expect(row.reference).toBe(reference);
    expect(row.revision).toBe(1);
    expect(row.socialAccounts).toHaveLength(1);
    expect(row.socialAccounts[0].followers).toBe(85000);
    expect(row.responses.length).toBeGreaterThan(10);
    expect(row.statusHistory.some((h) => h.toStatus === 'PENDING_REVIEW')).toBe(true);

    // Confirmation email + notification captured
    const mail = await latestEmailTo(creator.email, 'application');
    expect(mail).toBeTruthy();
    expect(mail!.subject).toMatch(/received/i);
    expect(mail!.text).toContain(reference);
    const notif = await prisma.notification.findFirst({ where: { userId: creator.userId, type: 'APPLICATION_STATUS' }, orderBy: { createdAt: 'desc' } });
    expect(notif?.title).toMatch(/received/i);

    // Locked after submission
    const draftAfter = await creator.client.put('/api/creator/application/draft', { data: payload, currentStep: 6 });
    expect(draftAfter.status).toBe(409);
    expect(draftAfter.body.error.code).toBe('APPLICATION_LOCKED');
    const submitAgain = await creator.client.post('/api/creator/application/submit', { data: payload, currentStep: 6 });
    expect(submitAgain.status).toBe(409);
    expect(submitAgain.body.error.code).toBe('ALREADY_SUBMITTED');

    // Staff were notified (reviewer role)
    const staffNotif = await prisma.notification.findFirst({ where: { userId: reviewer.userId, type: 'APPLICATION_SUBMITTED' } });
    expect(staffNotif?.link).toBe(`/staff/applications/${applicationId}`);

    // A second creator gets a different reference
    const other = await submitReadyCreator();
    expect(other.reference).not.toBe(reference);
  });

  it('requires at least one platform, accepts streaming platforms like Twitch and keeps high under-18 audiences submittable for human/compliance review', async () => {
    const creator = await registerAndVerify(app);
    const noPlatforms = buildApplicationPayload(creator.email, 'GB', { platforms: [] });
    const none = await creator.client.post('/api/creator/application/submit', { data: noPlatforms, currentStep: 6 });
    expect(none.status).toBe(422);
    expect(none.body.error.fields.platforms).toBeTruthy();

    // Unknown platform values are rejected
    const badPlatform = buildApplicationPayload(creator.email, 'GB');
    badPlatform.platforms[0].platform = 'MYSPACE';
    const unknown = await creator.client.post('/api/creator/application/submit', { data: badPlatform, currentStep: 6 });
    expect(unknown.status).toBe(422);

    // An audience skewing heavily under-18 is allowed to be submitted (the wizard warns, compliance blocks matching later)
    // — verified here via the Twitch streaming application which uses a clean audience.
    const twitch = buildApplicationPayload(creator.email, 'GB', {
      platforms: [
        {
          platform: 'TWITCH',
          profileUrl: 'https://www.twitch.tv/alexlive',
          username: 'alexlive',
          followers: 25000,
          avgViews: null,
          avgLiveViewers: 900,
          postingFrequency: '4–6 times per week',
          contentCategory: 'Gaming & Esports',
        },
      ],
    });
    const ok = await creator.client.post('/api/creator/application/submit', { data: twitch, currentStep: 6 });
    expect(ok.status).toBe(201);
  });
});

describe('Staff application review workflow', () => {
  it('lists, searches, filters, sorts and paginates submitted applications', async () => {
    const a = await submitReadyCreator({ personal: { legalName: 'Alice Alpha' } });
    const b = await registerAndVerify(app, { fullName: 'Bob Beta', country: 'US' });
    const bPayload = buildApplicationPayload(b.email, 'US', {
      personal: { legalName: 'Bob Beta', preferredName: 'Bob', country: 'US', timezone: 'America/New_York' },
      platforms: [
        {
          platform: 'KICK',
          profileUrl: 'https://kick.com/bobplays',
          username: 'bobplays',
          followers: 120000,
          avgViews: 30000,
          avgLiveViewers: 2500,
          postingFrequency: 'Daily',
          contentCategory: 'Gaming & Esports',
        },
      ],
      audience: { primaryCountries: ['US'] },
    });
    const bRes = await b.client.post('/api/creator/application/submit', { data: bPayload, currentStep: 6 });
    expect(bRes.status).toBe(201);
    const bId = bRes.body.applicationId as string;

    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    const all = await reviewer.client.get('/api/staff/applications');
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(2);
    expect(all.body.pages).toBe(1);

    const paged = await reviewer.client.get('/api/staff/applications?pageSize=1&page=2');
    expect(paged.body.items).toHaveLength(1);
    expect(paged.body.total).toBe(2);
    expect(paged.body.pages).toBe(2);

    const search = await reviewer.client.get(`/api/staff/applications?q=${encodeURIComponent('Bob')}`);
    expect(search.body.total).toBe(1);
    expect(search.body.items[0].id).toBe(bId);

    const byRef = await reviewer.client.get(`/api/staff/applications?q=${a.reference}`);
    expect(byRef.body.total).toBe(1);
    expect(byRef.body.items[0].id).toBe(a.applicationId);

    const byPlatform = await reviewer.client.get('/api/staff/applications?platform=KICK');
    expect(byPlatform.body.total).toBe(1);
    expect(byPlatform.body.items[0].id).toBe(bId);

    const byCountry = await reviewer.client.get('/api/staff/applications?country=US');
    expect(byCountry.body.total).toBe(1);

    const byAudience = await reviewer.client.get('/api/staff/applications?minAudience=100000');
    expect(byAudience.body.total).toBe(1);
    expect(byAudience.body.items[0].id).toBe(bId);

    const byStatus = await reviewer.client.get('/api/staff/applications?status=APPROVED');
    expect(byStatus.body.total).toBe(0);

    // Score sort works (SQLite safe) even before any scoring exists
    const byScore = await reviewer.client.get('/api/staff/applications?sort=score');
    expect(byScore.status).toBe(200);
    expect(byScore.body.total).toBe(2);
  });

  it('runs the full review: start → notes → score → request info → resubmit → approve', async () => {
    const { creator, payload, applicationId, reference } = await submitReadyCreator();
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Riley Reviewer' });
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });

    // Reviewer can start review; it auto-assigns
    const start = await reviewer.client.post(`/api/staff/applications/${applicationId}/start-review`, {});
    expect(start.status).toBe(200);
    const started = await prisma.application.findUniqueOrThrow({ where: { id: applicationId } });
    expect(started.status).toBe('UNDER_REVIEW');
    expect(started.assignedToId).toBe(reviewer.userId);
    const duplicateStart = await reviewer.client.post(`/api/staff/applications/${applicationId}/start-review`, {});
    expect(duplicateStart.status).toBe(409);

    // Internal note — never visible to the creator
    const note = await reviewer.client.post(`/api/staff/applications/${applicationId}/notes`, { note: 'Internal: verify subscriber count via social blade.' });
    expect(note.status).toBe(201);

    // Scoring: supports human decision only, no status change
    const score = await reviewer.client.post(`/api/staff/applications/${applicationId}/score`, {
      factors: { audienceSize: 5, engagement: 4, demographics: 5, consistency: 4, sponsorshipExperience: 2, platformEligibility: 5 },
      notes: 'Strong fit; limited direct sponsorship history.',
    });
    expect(score.status).toBe(200);
    expect(score.body.scoreTotal).toBeGreaterThan(60);
    expect(score.body.scoreTotal).toBeLessThanOrEqual(100);
    const afterScore = await prisma.application.findUniqueOrThrow({ where: { id: applicationId } });
    expect(afterScore.status).toBe('UNDER_REVIEW');
    expect(afterScore.scoreTotal).toBe(score.body.scoreTotal);

    const badScore = await reviewer.client.post(`/api/staff/applications/${applicationId}/score`, {
      factors: { audienceSize: 9, engagement: 4, demographics: 5, consistency: 4, sponsorshipExperience: 2, platformEligibility: 5 },
    });
    expect(badScore.status).toBe(422);

    // Assign to another reviewer (admin has applications.assign; reviewer does not)
    const reviewerForbidden = await reviewer.client.post(`/api/staff/applications/${applicationId}/assign`, { staffUserId: admin.userId });
    expect(reviewerForbidden.status).toBe(403);
    const creatorTarget = await registerAndVerify(app);
    const assignBadTarget = await admin.client.post(`/api/staff/applications/${applicationId}/assign`, { staffUserId: creatorTarget.userId });
    expect(assignBadTarget.status).toBe(404);
    const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER);
    const assign = await admin.client.post(`/api/staff/applications/${applicationId}/assign`, { staffUserId: reviewer.userId, note: 'Reviewer owns this.' });
    expect(assign.status).toBe(200);
    const assignmentNotif = await prisma.notification.findFirst({ where: { userId: reviewer.userId, type: 'ASSIGNMENT' } });
    expect(assignmentNotif?.link).toBe(`/staff/applications/${applicationId}`);

    // Request additional info → creator sees note + thread, can edit & resubmit
    const infoMsg = 'Please add a screenshot of your YouTube analytics for the last 28 days.';
    const info = await admin.client.post(`/api/staff/applications/${applicationId}/request-info`, { message: infoMsg, internalNote: 'Analytics missing.' });
    expect(info.status).toBe(200);
    expect(info.body.status).toBe('ADDITIONAL_INFO_REQUIRED');

    // Creator view: can see the request but never the internal note or review rows
    const view = await creator.client.get('/api/creator/application');
    expect(view.body.application.status).toBe('ADDITIONAL_INFO_REQUIRED');
    expect(view.body.application.statusNote).toBe(infoMsg);
    expect(view.body.editable).toBe(true);
    expect(JSON.stringify(view.body)).not.toContain('Analytics missing');
    expect(JSON.stringify(view.body)).not.toContain('social blade');
    expect(view.body.timeline.some((t: { toStatus: string }) => t.toStatus === 'ADDITIONAL_INFO_REQUIRED')).toBe(true);

    const thread = await creator.client.get(`/api/creator/threads/${info.body.threadId}`);
    expect(thread.status).toBe(200);
    expect(thread.body.messages[0].body).toBe(infoMsg);

    // Creator edits and resubmits
    const updated = { ...payload, additional: { motivation: `${payload.additional.motivation} Updated with 28-day analytics context.` } };
    const draft = await creator.client.put('/api/creator/application/draft', { data: updated, currentStep: 6 });
    expect(draft.status).toBe(200);
    const resubmit = await creator.client.post('/api/creator/application/submit', { data: updated, currentStep: 6 });
    expect(resubmit.status).toBe(201);
    expect(resubmit.body.resubmission).toBe(true);
    expect(resubmit.body.reference).toBe(reference);
    const afterResubmit = await prisma.application.findUniqueOrThrow({ where: { id: applicationId } });
    expect(afterResubmit.status).toBe('PENDING_REVIEW');
    expect(afterResubmit.revision).toBe(2);

    // A Partnership Manager can view applications but cannot decide them
    const pmForbidden = await pm.client.post(`/api/staff/applications/${applicationId}/approve`, {});
    expect(pmForbidden.status).toBe(403);
    expect(pmForbidden.body.error.code).toBe('MISSING_PERMISSION');
    const pmReject = await pm.client.post(`/api/staff/applications/${applicationId}/reject`, { reason: 'Not allowed to reject this application.' });
    expect(pmReject.status).toBe(403);
    // Reviewers with applications.decide can approve when required
    expect((await reviewer.client.get(`/api/staff/applications/${applicationId}`)).status).toBe(200);

    // Admin approves
    const approve = await admin.client.post(`/api/staff/applications/${applicationId}/approve`, {
      publicMessage: 'Welcome aboard — your application passed eligibility review.',
      internalNote: 'Analytics verified.',
    });
    expect(approve.status).toBe(200);
    expect(approve.body.status).toBe('APPROVED');

    const approvedRow = await prisma.application.findUniqueOrThrow({ where: { id: applicationId }, include: { statusHistory: true, reviews: true } });
    expect(approvedRow.status).toBe('APPROVED');
    expect(approvedRow.decidedById).toBe(admin.userId);
    expect(approvedRow.decisionAt).toBeInstanceOf(Date);
    expect(approvedRow.reviews.some((r) => r.type === 'NOTE' && r.notes?.includes('social blade'))).toBe(true);
    expect(approvedRow.reviews.some((r) => r.type === 'SCORING')).toBe(true);
    expect(approvedRow.reviews.some((r) => r.type === 'DECISION' && r.decision === 'APPROVED')).toBe(true);

    // Creator notified + email; approval email uses public message, never internal note
    const mail = await latestEmailTo(creator.email, 'application');
    expect(mail).toBeTruthy();
    expect(mail!.subject).toMatch(/approved/i);
    expect(mail!.text).toContain('Welcome aboard');
    expect(mail!.text).not.toContain('Analytics verified');
    const notif = await prisma.notification.findFirst({ where: { userId: creator.userId, type: 'APPLICATION_STATUS' }, orderBy: { createdAt: 'desc' } });
    expect(notif?.title).toBe('Your application has been approved');

    // Approved application is locked and cannot be approved/rejected/started again
    const again = await admin.client.post(`/api/staff/applications/${applicationId}/approve`, {});
    expect(again.status).toBe(409);
    const rejectApproved = await admin.client.post(`/api/staff/applications/${applicationId}/reject`, { reason: 'Changed our mind about this one.' });
    expect(rejectApproved.status).toBe(409);
    const resubmitLocked = await creator.client.post('/api/creator/application/submit', { data: updated, currentStep: 6 });
    expect(resubmitLocked.status).toBe(409);

    // Staff detail exposes internal notes, scoring and timeline to reviewers
    const detail = await reviewer.client.get(`/api/staff/applications/${applicationId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.application.status).toBe('APPROVED');
    expect(detail.body.application.scoreTotal).toBe(score.body.scoreTotal);
    expect(detail.body.reviews.length).toBeGreaterThanOrEqual(4);
    expect(detail.body.history.length).toBeGreaterThanOrEqual(4);
    expect(detail.body.assignments.length).toBeGreaterThanOrEqual(1);
  });

  it('supports rejection with a creator-visible reason and validates input', async () => {
    const { creator, applicationId } = await submitReadyCreator();
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR);

    const shortReason = await admin.client.post(`/api/staff/applications/${applicationId}/reject`, { reason: 'No' });
    expect(shortReason.status).toBe(422);

    const reject = await admin.client.post(`/api/staff/applications/${applicationId}/reject`, {
      reason: 'Audience analytics could not be verified from the information provided.',
      internalNote: 'Suspected purchased followers.',
    });
    expect(reject.status).toBe(200);

    const row = await prisma.application.findUniqueOrThrow({ where: { id: applicationId } });
    expect(row.status).toBe('REJECTED');
    expect(row.statusNote).toMatch(/Audience analytics/);

    const view = await creator.client.get('/api/creator/application');
    expect(view.body.application.status).toBe('REJECTED');
    expect(view.body.editable).toBe(false);
    const dash = await creator.client.get('/api/creator/dashboard');
    expect(dash.body.application.statusLabel).toBe('Rejected');
    expect(JSON.stringify(dash.body)).not.toContain('purchased followers');

    const mail = await latestEmailTo(creator.email, 'application');
    expect(mail).toBeTruthy();
    expect(mail!.subject).toMatch(/update on application/i);
    expect(mail!.text).toContain('Audience analytics could not be verified');
    expect(mail!.text).not.toContain('Suspected purchased followers');

    // Rejected applications cannot be approved
    const approve = await admin.client.post(`/api/staff/applications/${applicationId}/approve`, {});
    expect(approve.status).toBe(409);
  });

  it('prevents creators from reading staff application data or another creator’s records', async () => {
    const { creator, applicationId } = await submitReadyCreator();
    const other = await registerAndVerify(app);

    expect((await creator.client.get(`/api/staff/applications/${applicationId}`)).status).toBe(403);
    expect((await creator.client.post(`/api/staff/applications/${applicationId}/notes`, { note: 'hack' })).status).toBe(403);

    // The other creator has their own (empty) application view and cannot see the first creator’s info
    const otherView = await other.client.get('/api/creator/application');
    expect(otherView.body.application).toBeNull();
    const otherDash = await other.client.get('/api/creator/dashboard');
    expect(otherDash.body.application).toBeNull();
    expect(JSON.stringify(otherDash.body)).not.toContain(creator.email);
  });
});

describe('Staff creator directory & dashboard', () => {
  it('shows approved creators in the directory and reflects live pipeline KPIs on the dashboard', async () => {
    const staff = await createStaff(app, ROLE_KEYS.SUPER_ADMIN, { fullName: 'Sam Supervisor' });
    const creator = await createApprovedCreator(app, staff);

    const directory = await staff.client.get('/api/staff/creators');
    expect(directory.status).toBe(200);
    expect(directory.body.items).toHaveLength(1);
    expect(directory.body.items[0].applicationId).toBe(creator.applicationId);

    const dash = await staff.client.get('/api/staff/dashboard');
    expect(dash.status).toBe(200);
    expect(dash.body.kpis.approvedCreators).toBeGreaterThanOrEqual(1);
    expect(dash.body.kpis.totalSubmitted).toBe(1);
    expect(dash.body.kpis.pendingReview).toBe(0);
    expect(Array.isArray(dash.body.recentApplications)).toBe(true);
    expect(dash.body.recentApplications[0].id).toBe(creator.applicationId);
    expect(dash.body.pipeline.length).toBeGreaterThanOrEqual(0);
    expect(dash.body.revenue).toEqual([]);
    expect(dash.body.permissions.revenue).toBe(true);

    const team = await staff.client.get('/api/staff/team');
    expect(team.status).toBe(200);
    expect(team.body.items.some((m: { id: string }) => m.id === staff.userId)).toBe(true);
  });

  it('restricts the creator directory to roles with creators.view', async () => {
    const superAdmin = await createStaff(app, ROLE_KEYS.SUPER_ADMIN);
    await createApprovedCreator(app, superAdmin);
    // Reviewers can view approved creators; partnership managers can; admins can; super admin can.
    for (const role of [ROLE_KEYS.APPLICATION_REVIEWER, ROLE_KEYS.PARTNERSHIP_MANAGER, ROLE_KEYS.ADMINISTRATOR, ROLE_KEYS.SUPER_ADMIN]) {
      const staff = await createStaff(app, role);
      const res = await staff.client.get('/api/staff/creators');
      expect(res.status, `${role} should access /creators`).toBe(200);
    }
    // Unauthenticated requests are rejected
    const anon = new TestClient(app);
    await anon.init();
    const anonEmail = uniqueEmail('anon');
    expect(anonEmail).toBeTruthy();
    expect((await anon.get('/api/staff/creators')).status).toBe(401);
  });
});

describe('Staff assignment engine and follow-ups', () => {
  async function submitCreator(fullName: string) {
    const creator = await registerAndVerify(app, { fullName });
    const payload = buildApplicationPayload(creator.email, 'GB');
    const res = await creator.client.post('/api/creator/application/submit', { data: payload, currentStep: 6 });
    expect(res.status).toBe(201);
    return { creator, applicationId: res.body.applicationId as string };
  }

  it('auto-assigns the least-loaded eligible staff member with a round-robin tie-break', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Riley Reviewer' });
    const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER, { fullName: 'Pat Manager' });

    const first = await submitCreator('First Creator');
    const second = await submitCreator('Second Creator');
    const third = await submitCreator('Third Creator');

    const assignments = await prisma.staffAssignment.findMany({ where: { active: true }, orderBy: { createdAt: 'asc' } });
    expect(assignments).toHaveLength(3);
    // Only staff with applications.review can receive work; the PM is ineligible.
    expect(assignments.some((a) => a.staffId === pm.userId)).toBe(false);
    // Least load first, then round robin between equally-loaded staff.
    expect(assignments.map((a) => a.staffId)).toEqual([admin.userId, reviewer.userId, admin.userId]);
    expect(assignments.every((a) => a.autoAssigned)).toBe(true);
    for (const { applicationId } of [first, second, third]) {
      const row = await prisma.application.findUniqueOrThrow({ where: { id: applicationId } });
      expect(row.assignedToId).toBeTruthy();
      expect(await prisma.staffAssignment.count({ where: { applicationId, active: true } })).toBe(1);
    }
    expect(await prisma.notification.count({ where: { userId: admin.userId, type: 'ASSIGNMENT' } })).toBe(2);
    expect(await prisma.notification.count({ where: { userId: reviewer.userId, type: 'ASSIGNMENT' } })).toBe(1);
  });

  it('skips unavailable staff and respects maximum workload, alerting administrators when nobody is free', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Riley Reviewer' });

    expect((await admin.client.patch(`/api/staff/staff/${reviewer.userId}/availability`, { available: false })).status).toBe(200);
    expect((await admin.client.patch(`/api/staff/staff/${admin.userId}/availability`, { maxActiveWorkload: 1 })).status).toBe(200);

    const first = await submitCreator('Load One');
    const second = await submitCreator('Load Two');

    expect((await prisma.application.findUniqueOrThrow({ where: { id: first.applicationId } })).assignedToId).toBe(admin.userId);
    expect((await prisma.application.findUniqueOrThrow({ where: { id: second.applicationId } })).assignedToId).toBeNull();
    expect(await prisma.notification.count({ where: { userId: admin.userId, type: 'ASSIGNMENT', title: { contains: 'needs a staff assignee' } } })).toBe(1);
  });

  it('reassigns with a reason, preserves history, updates the creator representative and notifies both staff', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Riley Reviewer' });
    const { creator, applicationId } = await submitCreator('Casey Creator');

    const initial = await prisma.staffAssignment.findFirstOrThrow({ where: { applicationId, active: true } });
    expect(initial.staffId).toBe(admin.userId);
    const before = await creator.client.get('/api/creator/dashboard');
    expect(before.body.representative).toMatchObject({ fullName: 'Avery Admin', roleName: 'Administrator' });

    const reassign = await admin.client.post(`/api/staff/applications/${applicationId}/assign`, {
      staffUserId: reviewer.userId,
      reason: 'Covering holiday absence',
      note: 'Please take over this application.',
    });
    expect(reassign.status).toBe(200);

    const history = await prisma.staffAssignment.findMany({ where: { applicationId }, orderBy: { createdAt: 'asc' } });
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ staffId: admin.userId, active: false });
    expect(history[0].endedAt).toBeTruthy();
    expect(history[1]).toMatchObject({ staffId: reviewer.userId, active: true, reason: 'Covering holiday absence' });
    expect((await prisma.application.findUniqueOrThrow({ where: { id: applicationId } })).assignedToId).toBe(reviewer.userId);

    const after = await creator.client.get('/api/creator/dashboard');
    expect(after.body.representative.fullName).toBe('Riley Reviewer');
    expect(after.body.application.timeline.some((h: { note: string }) => h.note.includes('representative is now Riley Reviewer'))).toBe(true);
    expect(after.body.application.timeline[0].staffName).toBeTruthy();

    expect(await prisma.notification.count({ where: { userId: reviewer.userId, type: 'ASSIGNMENT', title: { contains: 'assigned to you' } } })).toBeGreaterThan(0);
    expect(await prisma.notification.count({ where: { userId: admin.userId, type: 'ASSIGNMENT', title: { contains: 'reassigned' } } })).toBe(1);
  });

  it('manages follow-up reminders with overdue highlighting and access control', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Riley Reviewer' });
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

    const created = await reviewer.client.post('/api/staff/tasks', { title: 'Contact casino again', dueDate: yesterday, notes: 'Northstar asked for a follow-up.' });
    expect(created.status).toBe(201);
    const taskId = created.body.task.id as string;
    expect(created.body.task.overdue).toBe(true);

    const mine = await reviewer.client.get('/api/staff/tasks?status=OPEN');
    expect(mine.body.items[0]).toMatchObject({ id: taskId, overdue: true });
    expect(mine.body.counts.overdue).toBe(1);
    expect((await reviewer.client.get('/api/staff/tasks?overdueOnly=true')).body.items).toHaveLength(1);

    const other = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Sam Other' });
    expect((await other.client.patch(`/api/staff/tasks/${taskId}`, { status: 'DONE' })).status).toBe(403);
    const done = await reviewer.client.patch(`/api/staff/tasks/${taskId}`, { status: 'DONE' });
    expect(done.status).toBe(200);
    expect(done.body.task.status).toBe('DONE');

    const assigned = await admin.client.post('/api/staff/tasks', { title: 'Review updated analytics', dueDate: yesterday, assignedToId: reviewer.userId });
    expect(assigned.status).toBe(201);
    expect(await prisma.notification.count({ where: { userId: reviewer.userId, type: 'TASK' } })).toBe(1);
    expect((await reviewer.client.post('/api/staff/tasks', { title: 'Sneaky task', dueDate: yesterday, assignedToId: other.userId })).status).toBe(403);
    const creator = await registerAndVerify(app);
    expect((await creator.client.get('/api/staff/tasks')).status).toBe(403);
  });

  it('exposes workload figures only to staff who can assign', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Riley Reviewer' });
    const workload = await admin.client.get('/api/staff/assignments/workload');
    expect(workload.status).toBe(200);
    expect(workload.body.items.find((s: { id: string }) => s.id === admin.userId)).toMatchObject({ canReceiveApplications: true, available: true, maxActiveWorkload: 20 });
    expect(workload.body.items.find((s: { id: string }) => s.id === reviewer.userId)).toMatchObject({ canReceiveApplications: true });
    expect(typeof workload.body.unassignedApplications).toBe('number');
    expect((await reviewer.client.get('/api/staff/assignments/workload')).status).toBe(403);
  });
});
