import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/db.js';
import { hashPassword } from '../src/lib/crypto.js';
import { totp } from '../src/lib/totp.js';
import { seedAuthorization, seedJurisdictionRules } from '../src/services/bootstrap.js';
import { ROLE_KEYS } from '../src/domain/constants.js';

export const DEFAULT_PASSWORD = 'Str0ngPassw0rd!2026';

export function newApp(): Express {
  return createApp();
}

// ---------------------------------------------------------------------------
// Database reset
// ---------------------------------------------------------------------------
const BUSINESS_TABLES = [
  'EmailOutbox',
  'AuditLog',
  'ContactMessage',
  'CreatorReview',
  'Notification',
  'NotificationPreference',
  'Document',
  'PaymentRecord',
  'AffiliatePerformanceReport',
  'CasinoAccountLink',
  'AccountSuspension',
  'CampaignDeliverable',
  'Campaign',
  'SponsorshipContract',
  'SponsorshipStageHistory',
  'Message',
  'ThreadParticipant',
  'MessageThread',
  'StaffTask',
  'SponsorshipOpportunity',
  'PartnerContactLog',
  'PartnerVerification',
  'CasinoPartner',
  'ApplicationStatusHistory',
  'StaffAssignment',
  'ApplicationReview',
  'ApplicationResponse',
  'SocialAccount',
  'Application',
  'StaffAvailability',
  'CreatorProfile',
  'MfaChallenge',
  'VerificationToken',
  'Session',
  'User',
];

export async function ensureBaseData(): Promise<void> {
  await seedAuthorization(prisma);
  await seedJurisdictionRules(prisma);
}

/** Wipe all business data between tests. Roles, permissions and jurisdiction rules are preserved. */
export async function resetDb(): Promise<void> {
  // AuditLog is protected by append-only triggers; the test harness drops them solely for cleanup and restores them.
  await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS "audit_logs_no_delete"');
  await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS "audit_logs_no_update"');
  for (const table of BUSINESS_TABLES) {
    await prisma.$executeRawUnsafe(`DELETE FROM "${table}"`);
  }
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER IF NOT EXISTS "audit_logs_no_update" BEFORE UPDATE ON "AuditLog" BEGIN SELECT RAISE(ABORT, 'Audit logs are append-only and cannot be modified'); END;`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER IF NOT EXISTS "audit_logs_no_delete" BEFORE DELETE ON "AuditLog" BEGIN SELECT RAISE(ABORT, 'Audit logs are append-only and cannot be deleted'); END;`,
  );
}

// ---------------------------------------------------------------------------
// HTTP test client (cookie jar + CSRF handling like the real browser client)
// ---------------------------------------------------------------------------
export class TestClient {
  readonly agent: request.Agent;
  csrf: string | null = null;

  constructor(readonly app: Express) {
    this.agent = request.agent(app);
  }

  private capture(res: request.Response): request.Response {
    const raw = res.headers['set-cookie'];
    const list: string[] = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
    for (const cookie of list) {
      const m = /^bb_csrf=([^;]*)/.exec(cookie);
      if (m) this.csrf = m[1] ? decodeURIComponent(m[1]) : null;
    }
    return res;
  }

  private headers(): Record<string, string> {
    return this.csrf ? { 'X-CSRF-Token': this.csrf } : {};
  }

  async init(): Promise<request.Response> {
    const res = await this.agent.get('/api/auth/csrf');
    return this.capture(res);
  }

  get(url: string) {
    return this.agent.get(url).then((res) => this.capture(res));
  }

  post(url: string, body: unknown = {}) {
    return this.agent.post(url).set(this.headers()).send(body as object).then((res) => this.capture(res));
  }

  put(url: string, body: unknown = {}) {
    return this.agent.put(url).set(this.headers()).send(body as object).then((res) => this.capture(res));
  }

  patch(url: string, body: unknown = {}) {
    return this.agent.patch(url).set(this.headers()).send(body as object).then((res) => this.capture(res));
  }

  delete(url: string) {
    return this.agent.delete(url).set(this.headers()).then((res) => this.capture(res));
  }

  /** Multipart upload with CSRF header. */
  async upload(url: string, file: Buffer, filename: string, fields: Record<string, string> = {}, contentType = 'application/octet-stream'): Promise<request.Response> {
    let req = this.agent.post(url).set(this.headers());
    for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
    const res = await req.attach('file', file, { filename, contentType });
    return this.capture(res);
  }
}

export type Client = TestClient;

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
export function uniqueEmail(prefix: string): string {
  return `${prefix}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`;
}

/** Minimal valid 1×1 PNG (magic bytes + IHDR/IDAT/IEND). */
export const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** Minimal PDF document. */
export const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'utf8');

export interface RegisteredCreator {
  client: TestClient;
  email: string;
  password: string;
  fullName: string;
  userId: string;
}

export async function registerCreator(
  app: Express,
  overrides: Partial<{ email: string; fullName: string; password: string; country: string; dateOfBirth: string }> = {},
): Promise<RegisteredCreator> {
  const client = new TestClient(app);
  await client.init();
  const email = overrides.email ?? uniqueEmail('creator');
  const fullName = overrides.fullName ?? 'Alex Morgan';
  const password = overrides.password ?? DEFAULT_PASSWORD;
  const res = await client.post('/api/auth/register', {
    fullName,
    email,
    password,
    country: overrides.country ?? 'GB',
    dateOfBirth: overrides.dateOfBirth ?? '1992-05-14',
    ageConfirmed: true,
    termsAccepted: true,
    website: '',
  });
  if (res.status !== 201) {
    throw new Error(`registerCreator failed (${res.status}): ${JSON.stringify(res.body)}`);
  }
  const userId = (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
  return { client, email, password, fullName, userId };
}

export async function latestEmailTo(to: string, template?: string) {
  const rows = await prisma.emailOutbox.findMany({
    where: { to: to.toLowerCase(), ...(template ? { template } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 5,
  });
  return rows[0] ?? null;
}

export async function latestEmailsTo(to: string, template?: string) {
  return prisma.emailOutbox.findMany({
    where: { to: to.toLowerCase(), ...(template ? { template } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 5,
  });
}

export function extractToken(text: string, pathPattern: string): string | null {
  const re = new RegExp(`${pathPattern}\\?token=([A-Za-z0-9_\\-]+)`);
  const m = re.exec(text);
  return m ? m[1] : null;
}

export async function verifyCreatorEmail(creator: RegisteredCreator): Promise<string> {
  const mail = await latestEmailTo(creator.email, 'verify_email');
  if (!mail) throw new Error('No verification email captured');
  const token = extractToken(mail.text, '/verify-email');
  if (!token) throw new Error('No token in verification email');
  const res = await creator.client.post('/api/auth/verify-email', { token });
  if (res.status !== 200) throw new Error(`verify failed: ${res.status} ${JSON.stringify(res.body)}`);
  return token;
}

export async function registerAndVerify(app: Express, overrides: Parameters<typeof registerCreator>[1] = {}): Promise<RegisteredCreator> {
  const creator = await registerCreator(app, overrides);
  await verifyCreatorEmail(creator);
  return creator;
}

export interface StaffFixture {
  client: TestClient;
  userId: string;
  email: string;
  password: string;
  roleKey: string;
  fullName: string;
  secret?: string;
  recoveryCodes?: string[];
}

/** Create a staff user directly (bypassing email invite), sign in and enrol TOTP MFA. */
export async function createStaff(
  app: Express,
  roleKey: string,
  opts: { email?: string; fullName?: string; mfa?: boolean } = {},
): Promise<StaffFixture> {
  await ensureBaseData();
  const role = await prisma.role.findUniqueOrThrow({ where: { key: roleKey } });
  const email = opts.email ?? uniqueEmail(roleKey.toLowerCase());
  const fullName = opts.fullName ?? `${roleKey.replace(/_/g, ' ')} User`;
  const password = DEFAULT_PASSWORD;
  const user = await prisma.user.create({
    data: {
      email,
      fullName,
      passwordHash: await hashPassword(password),
      roleId: role.id,
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      notificationPreference: { create: {} },
    },
  });

  const client = new TestClient(app);
  await client.init();
  const login = await client.post('/api/auth/login', { email, password });
  if (login.status !== 200) throw new Error(`staff login failed: ${login.status} ${JSON.stringify(login.body)}`);

  const fixture: StaffFixture = { client, userId: user.id, email, password, roleKey, fullName };
  if (opts.mfa !== false) {
    const setup = await client.post('/api/auth/mfa/setup');
    if (setup.status !== 200) throw new Error(`mfa setup failed: ${setup.status} ${JSON.stringify(setup.body)}`);
    const secret: string = setup.body.secret;
    const enable = await client.post('/api/auth/mfa/enable', { code: totp(secret) });
    if (enable.status !== 200) throw new Error(`mfa enable failed: ${enable.status} ${JSON.stringify(enable.body)}`);
    fixture.secret = secret;
    fixture.recoveryCodes = enable.body.recoveryCodes;
  }
  return fixture;
}

export function buildApplicationPayload(
  email: string,
  country: string,
  overrides: {
    personal?: Record<string, unknown>;
    platforms?: Array<Record<string, unknown>>;
    audience?: Record<string, unknown>;
    preferences?: Record<string, unknown>;
    additional?: Record<string, unknown>;
    consents?: Record<string, unknown>;
  } = {},
) {
  return {
    personal: {
      legalName: 'Alex Morgan',
      preferredName: 'Alex',
      email,
      country,
      timezone: 'Europe/London',
      ageConfirmed: true,
      contactMethod: 'EMAIL',
      ...overrides.personal,
    },
    platforms: overrides.platforms ?? [
      {
        platform: 'YOUTUBE',
        profileUrl: 'https://www.youtube.com/@alexplays',
        username: '@alexplays',
        followers: 85000,
        avgViews: 12000,
        avgLiveViewers: null,
        postingFrequency: '2–3 times per week',
        contentCategory: 'Gaming & Esports',
      },
    ],
    audience: {
      primaryCountries: ['GB', 'US'],
      ageDistribution: { U18: 2, '18-20': 8, '21-24': 20, '25-34': 30, '35-44': 20, '45-54': 12, '55+': 8 },
      engagementRate: 4.2,
      contentLanguages: ['English'],
      monthlyReach: 120000,
      notes: '',
      ...overrides.audience,
    },
    preferences: {
      partnershipTypes: ['Fixed sponsorship payment', 'Sponsored video integration'],
      interestedInLivestreams: true,
      interestedInVideoIntegrations: true,
      preferredDuration: '3 months',
      workedWithSponsors: false,
      previousSponsors: '',
      commercialExpectations: 'Looking for fair fixed-fee sponsorships with clear disclosure and reliable payment terms.',
      excludedCategories: '',
      ...overrides.preferences,
    },
    additional: {
      motivation:
        'I enjoy working with brands that respect my audience, and I want a professional partner to manage sponsorship opportunities transparently.',
      ...overrides.additional,
    },
    consents: {
      termsAccepted: true,
      accuracyConfirmed: true,
      gamblingMarketingAck: true,
      disclosureAck: true,
      ...overrides.consents,
    },
  };
}

/** Register a creator, verify email, submit a complete application and approve it via staff APIs. */
export async function createApprovedCreator(
  app: Express,
  staff: StaffFixture,
  opts: { country?: string; dateOfBirth?: string; payloadOverrides?: Parameters<typeof buildApplicationPayload>[2] } = {},
) {
  const country = opts.country ?? 'GB';
  const creator = await registerAndVerify(app, { country, dateOfBirth: opts.dateOfBirth ?? '1992-05-14' });
  const payload = buildApplicationPayload(creator.email, country, opts.payloadOverrides);
  const submit = await creator.client.post('/api/creator/application/submit', { data: payload, currentStep: 6 });
  if (submit.status !== 201) throw new Error(`submit failed: ${submit.status} ${JSON.stringify(submit.body)}`);
  const applicationId: string = submit.body.applicationId;
  const start = await staff.client.post(`/api/staff/applications/${applicationId}/start-review`, {});
  if (start.status !== 200) throw new Error(`start review failed: ${start.status} ${JSON.stringify(start.body)}`);
  const approve = await staff.client.post(`/api/staff/applications/${applicationId}/approve`, { internalNote: 'Looks good' });
  if (approve.status !== 200) throw new Error(`approve failed: ${approve.status} ${JSON.stringify(approve.body)}`);
  return { ...creator, applicationId, reference: submit.body.reference as string, payload };
}

export const PARTNER_PAYLOAD = {
  name: 'Northstar Casino',
  website: 'https://northstar.example',
  contactName: 'Jordan Lee',
  contactRole: 'Partnerships Director',
  contactEmail: 'partners@northstar.example',
  contactPhone: '+44 20 7946 0000',
  operatingJurisdictions: ['GB', 'US'],
  licensingInfo: 'UKGC licence 12345; MGA licence MGA/B2C/123/2020',
  partnershipRequirements: '18+ audiences only. No US-facing campaigns unless state-licensed.',
  preferredCreatorCategories: ['Gaming & Esports'],
  audienceRestrictions: 'No under-18 targeting.',
  notes: 'Introduced via industry conference.',
};

export function verificationPayload(overrides: Partial<Record<string, unknown>> = {}) {
  const now = Date.now();
  return {
    authority: 'UK Gambling Commission',
    licenseNumber: 'UKGC-12345',
    permittedJurisdictions: ['GB', 'US'],
    sourceUrls: ['https://www.gamblingcommission.gov.uk/'],
    evidenceSummary: 'Checked the public licence register entry and licence conditions on the regulator website; licence active and in good standing.',
    verifiedAt: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
    expiresAt: new Date(now + 365 * 24 * 60 * 60 * 1000).toISOString(),
    notes: 'Register checked against licence number.',
    confirmChecked: true,
    ...overrides,
  };
}

export async function createVerifiedPartner(
  staff: StaffFixture,
  overrides: Partial<Record<string, unknown>> = {},
  verificationOverrides: Partial<Record<string, unknown>> = {},
): Promise<{ partnerId: string; name: string }> {
  const payload = { ...PARTNER_PAYLOAD, ...overrides };
  // Ensure unique website/contact email when overriding names across tests
  if (overrides.name && !overrides.website) payload.website = `https://${String(overrides.name).toLowerCase().replace(/[^a-z0-9]+/g, '')}.example`;
  const created = await staff.client.post('/api/staff/partners', payload);
  if (created.status !== 201) throw new Error(`partner create failed: ${created.status} ${JSON.stringify(created.body)}`);
  const partnerId: string = created.body.id;
  const verified = await staff.client.post(`/api/staff/partners/${partnerId}/verifications`, verificationPayload(verificationOverrides));
  if (verified.status !== 201) throw new Error(`verification failed: ${verified.status} ${JSON.stringify(verified.body)}`);
  const status = await staff.client.post(`/api/staff/partners/${partnerId}/status`, { status: 'VERIFIED', note: 'Evidence reviewed' });
  if (status.status !== 200) throw new Error(`status failed: ${status.status} ${JSON.stringify(status.body)}`);
  return { partnerId, name: payload.name };
}

export function opportunityPayload(applicationId: string, partnerId: string, overrides: Partial<Record<string, unknown>> = {}) {
  return {
    applicationId,
    partnerId,
    campaignType: 'FIXED_SPONSORSHIP',
    proposedCompensationCents: 250000,
    currency: 'USD',
    commissionRateBps: 1500,
    deliverables: 'One dedicated sponsored video (60–90 second integration) plus a pinned comment with responsible-gambling messaging and disclosure.',
    campaignDuration: '3 months',
    negotiationNotes: 'Partner prefers a Q3 launch.',
    ...overrides,
  };
}

/** Drive an opportunity from OPPORTUNITY_IDENTIFIED to CREATOR_REVIEWING_OFFER. */
export async function advanceToCreatorReview(staff: StaffFixture, opportunityId: string): Promise<void> {
  for (const stage of [
    'CREATOR_ELIGIBILITY_CHECKED',
    'SPONSOR_CONTACTED',
    'AWAITING_RESPONSE',
    'OFFER_RECEIVED',
    'CREATOR_REVIEWING_OFFER',
  ]) {
    const res = await staff.client.post(`/api/staff/opportunities/${opportunityId}/transition`, { stage, note: `Moving to ${stage}` });
    if (res.status !== 200) throw new Error(`transition to ${stage} failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
}

export const ALL_COMPLIANCE_CHECKS = {
  disclosurePlanConfirmed: true,
  responsibleGamblingConfirmed: true,
  platformRulesConfirmed: true,
  creativeAndTermsReviewed: true,
  jurisdictionRestrictionsConfirmed: true,
};

export { prisma, ROLE_KEYS };
