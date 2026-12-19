import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ROLE_KEYS } from '../src/domain/constants.js';
import {
  buildApplicationPayload,
  createStaff,
  ensureBaseData,
  newApp,
  registerAndVerify,
  resetDb,
  TestClient,
} from './helpers.js';

let app: ReturnType<typeof newApp>;

beforeAll(async () => {
  app = newApp();
  await ensureBaseData();
});

beforeEach(async () => {
  await resetDb();
});

const reviewPayload = {
  displayName: 'Alex M.',
  rating: 5,
  title: 'Clear communication throughout my application',
  body: 'The application steps were easy to follow and the team kept me informed during the review.',
  consentToPublish: true,
};

async function creatorWithSubmittedApplication() {
  const creator = await registerAndVerify(app, { fullName: 'Alex Morgan' });
  const payload = buildApplicationPayload(creator.email, 'GB');
  const submitted = await creator.client.post('/api/creator/application/submit', { data: payload, currentStep: 6 });
  expect(submitted.status).toBe(201);
  return creator;
}

describe('Creator experience reviews', () => {
  it('accepts eligible creator feedback privately and publishes only after staff moderation', async () => {
    const creator = await creatorWithSubmittedApplication();
    const eligibility = await creator.client.get('/api/creator/reviews/me');
    expect(eligibility.status).toBe(200);
    expect(eligibility.body).toMatchObject({ hasEligibleExperience: true, canSubmit: true, review: null });

    const submitted = await creator.client.post('/api/creator/reviews', reviewPayload);
    expect(submitted.status).toBe(201);
    expect(submitted.body.review.status).toBe('PENDING');

    const publicBefore = await new TestClient(app).get('/api/reviews');
    expect(publicBefore.status).toBe(200);
    expect(publicBefore.body).toMatchObject({ items: [], total: 0, averageRating: null });

    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Riley Reviewer' });
    const queue = await reviewer.client.get('/api/staff/reviews?status=PENDING');
    expect(queue.status).toBe(200);
    expect(queue.body.total).toBe(1);
    expect(queue.body.items[0]).toMatchObject({ title: reviewPayload.title, creator: { email: creator.email } });

    const approved = await reviewer.client.patch(`/api/staff/reviews/${submitted.body.review.id}`, { status: 'APPROVED' });
    expect(approved.status).toBe(200);
    const publicAfter = await new TestClient(app).get('/api/reviews');
    expect(publicAfter.status).toBe(200);
    expect(publicAfter.body).toMatchObject({ total: 1, averageRating: 5 });
    expect(publicAfter.body.items[0]).toMatchObject({ displayName: 'Alex M.', title: reviewPayload.title, rating: 5 });
    expect(JSON.stringify(publicAfter.body)).not.toContain(creator.email);
    expect((await creator.client.get('/api/creator/reviews/me')).body.canSubmit).toBe(false);
    expect((await creator.client.post('/api/creator/reviews', reviewPayload)).status).toBe(409);
  });

  it('rejects reviews without a submitted application and enforces moderation permissions', async () => {
    const creator = await registerAndVerify(app);
    const noApplication = await creator.client.post('/api/creator/reviews', reviewPayload);
    expect(noApplication.status).toBe(403);

    const submittedCreator = await creatorWithSubmittedApplication();
    const submitted = await submittedCreator.client.post('/api/creator/reviews', reviewPayload);
    expect(submitted.status).toBe(201);
    const manager = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER);
    const forbidden = await manager.client.get('/api/staff/reviews');
    expect(forbidden.status).toBe(403);

    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    const reject = await reviewer.client.patch(`/api/staff/reviews/${submitted.body.review.id}`, { status: 'REJECTED', moderationNote: 'Please remove confidential details.' });
    expect(reject.status).toBe(200);
    const recheck = await submittedCreator.client.get('/api/creator/reviews/me');
    expect(recheck.body.review.status).toBe('REJECTED');
    expect(recheck.body.canSubmit).toBe(true);
  });

  it('requires authentication and verified creator email', async () => {
    const anonymous = new TestClient(app);
    await anonymous.init();
    expect((await anonymous.post('/api/creator/reviews', reviewPayload)).status).toBe(401);

    const unverified = await registerAndVerify(app);
    // Remove verification in the test fixture to validate the server-side guard.
    const { prisma } = await import('../src/lib/db.js');
    await prisma.user.update({ where: { id: unverified.userId }, data: { emailVerifiedAt: null } });
    const response = await unverified.client.post('/api/creator/reviews', reviewPayload);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });
});
