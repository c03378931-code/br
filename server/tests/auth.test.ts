import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import {
  ALL_COMPLIANCE_CHECKS as _unused,
  DEFAULT_PASSWORD,
  TestClient,
  createStaff,
  ensureBaseData,
  extractToken,
  latestEmailTo,
  latestEmailsTo,
  newApp,
  prisma,
  registerCreator,
  registerAndVerify,
  resetDb,
  uniqueEmail,
  verifyCreatorEmail,
} from './helpers.js';
import { totp, normalizeRecoveryCode } from '../src/lib/totp.js';
import { ROLE_KEYS } from '../src/domain/constants.js';

void _unused;

let app: ReturnType<typeof newApp>;

beforeAll(async () => {
  app = newApp();
  await ensureBaseData();
});

beforeEach(async () => {
  await resetDb();
});

const validRegister = (overrides: Record<string, unknown> = {}) => ({
  fullName: 'Alex Morgan',
  email: uniqueEmail('reg'),
  password: DEFAULT_PASSWORD,
  country: 'GB',
  dateOfBirth: '1992-05-14',
  ageConfirmed: true,
  termsAccepted: true,
  website: '',
  ...overrides,
});

describe('Registration', () => {
  it('registers a creator, signs them in and sends a verification email', async () => {
    const client = new TestClient(app);
    await client.init();
    const body = validRegister();
    const res = await client.post('/api/auth/register', body);
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe(body.email);
    expect(res.body.user.role.key).toBe(ROLE_KEYS.CREATOR);
    expect(res.body.user.emailVerifiedAt).toBeNull();
    expect(res.body.verificationEmailSent).toBe(true);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: body.email as string }, include: { creatorProfile: true, notificationPreference: true } });
    expect(user.creatorProfile?.country).toBe('GB');
    expect(user.notificationPreference).toBeTruthy();
    // Password is stored hashed with scrypt, never plaintext.
    expect(user.passwordHash).not.toContain(DEFAULT_PASSWORD);
    expect(user.passwordHash.startsWith('scrypt$')).toBe(true);

    const mail = await latestEmailTo(body.email as string, 'verify_email');
    expect(mail).toBeTruthy();
    expect(mail!.text).toContain('/verify-email?token=');

    const me = await client.get('/api/auth/me');
    expect(me.body.user.email).toBe(body.email);

    const auditRow = await prisma.auditLog.findFirst({ where: { action: 'auth.register' } });
    expect(auditRow).toBeTruthy();
  });

  it('rejects duplicate email addresses', async () => {
    const c1 = new TestClient(app);
    await c1.init();
    const body = validRegister();
    expect((await c1.post('/api/auth/register', body)).status).toBe(201);

    const c2 = new TestClient(app);
    await c2.init();
    const dup = await c2.post('/api/auth/register', validRegister({ email: body.email }));
    expect(dup.status).toBe(422);
    expect(dup.body.error.fields.email).toBeTruthy();
  });

  it('rejects weak passwords and missing consents', async () => {
    const client = new TestClient(app);
    await client.init();
    const weak = await client.post('/api/auth/register', validRegister({ password: 'short' }));
    expect(weak.status).toBe(422);
    expect(weak.body.error.fields.password).toBeTruthy();

    const noConsent = await client.post('/api/auth/register', validRegister({ termsAccepted: false, ageConfirmed: false }));
    expect(noConsent.status).toBe(422);
    expect(noConsent.body.error.fields.termsAccepted).toBeTruthy();
    expect(noConsent.body.error.fields.ageConfirmed).toBeTruthy();
  });

  it('enforces minimum age rules per jurisdiction (US requires 21+)', async () => {
    const client = new TestClient(app);
    await client.init();
    // 20-year-old in the US is rejected (US min age 21)
    const tooYoungUs = await client.post('/api/auth/register', validRegister({ country: 'US', dateOfBirth: '2006-01-01' }));
    expect(tooYoungUs.status).toBe(422);
    expect(tooYoungUs.body.error.fields.dateOfBirth).toMatch(/21/);

    // 20-year-old in GB is allowed (default 18+)
    const okGb = await client.post('/api/auth/register', validRegister({ country: 'GB', dateOfBirth: '2006-01-01' }));
    expect(okGb.status).toBe(201);

    // 17-year-old is rejected everywhere
    const minor = await client.post('/api/auth/register', validRegister({ country: 'GB', dateOfBirth: '2009-06-01' }));
    expect(minor.status).toBe(422);
  });

  it('blocks registration from restricted jurisdictions and invalid countries', async () => {
    const client = new TestClient(app);
    await client.init();
    const restricted = await client.post('/api/auth/register', validRegister({ country: 'KP' }));
    expect(restricted.status).toBe(422);
    expect(restricted.body.error.fields.country).toBeTruthy();

    const invalid = await client.post('/api/auth/register', validRegister({ country: 'ZZ' }));
    expect(invalid.status).toBe(422);
  });
});

describe('Email verification', () => {
  it('verifies the email with the token from the email and unlocks gated actions', async () => {
    const creator = await registerCreator(app);
    // Unverified creator cannot submit an application
    const before = await creator.client.post('/api/creator/application/submit', { data: {} });
    expect(before.status).toBe(403);
    expect(before.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const mail = await latestEmailTo(creator.email, 'verify_email');
    const token = extractToken(mail!.text, '/verify-email')!;
    expect(token).toBeTruthy();

    const bad = await creator.client.post('/api/auth/verify-email', { token: 'not-a-real-token-value' });
    expect(bad.status).toBe(400);

    const ok = await creator.client.post('/api/auth/verify-email', { token });
    expect(ok.status).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: creator.userId } });
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);

    // Token cannot be reused
    const reuse = await creator.client.post('/api/auth/verify-email', { token });
    expect(reuse.status).toBe(400);
  });

  it('supports resending the verification email with a cooldown', async () => {
    const creator = await registerCreator(app);
    const immediate = await creator.client.post('/api/auth/resend-verification', {});
    expect(immediate.status).toBe(429);

    // Move the previous token back in time so the resend cooldown passes.
    await prisma.verificationToken.updateMany({ where: { userId: creator.userId }, data: { createdAt: new Date(Date.now() - 5 * 60 * 1000) } });
    await new Promise((r) => setTimeout(r, 10));
    const resent = await creator.client.post('/api/auth/resend-verification', {});
    expect(resent.status).toBe(200);

    const mails = await latestEmailsTo(creator.email, 'verify_email');
    const newestToken = extractToken(mails[0].text, '/verify-email')!;
    const verified = await creator.client.post('/api/auth/verify-email', { token: newestToken });
    expect(verified.status).toBe(200);
  });
});

describe('Login, logout and lockout', () => {
  it('logs in with valid credentials, exposes the session and logs out', async () => {
    const creator = await registerCreator(app);
    const anonClient = new TestClient(app);
    await anonClient.init();
    const anon = await anonClient.get('/api/auth/me');
    expect(anon.body.user).toBeNull();

    const bad = await creator.client.post('/api/auth/login', { email: creator.email, password: 'WrongPassw0rd!23' });
    expect(bad.status).toBe(401);

    const good = await creator.client.post('/api/auth/login', { email: creator.email, password: creator.password });
    expect(good.status).toBe(200);
    expect(good.body.mfaRequired).toBe(false);

    const me = await creator.client.get('/api/auth/me');
    expect(me.body.user.email).toBe(creator.email);
    expect(me.body.permissions).toEqual([]);

    const dash = await creator.client.get('/api/creator/dashboard');
    expect(dash.status).toBe(200);

    const out = await creator.client.post('/api/auth/logout', {});
    expect(out.status).toBe(200);
    const after = await creator.client.get('/api/creator/dashboard');
    expect(after.status).toBe(401);
  });

  it('locks the account after repeated failed attempts', async () => {
    const creator = await registerCreator(app);
    for (let i = 0; i < 4; i++) {
      const res = await creator.client.post('/api/auth/login', { email: creator.email, password: 'WrongPassw0rd!23' });
      expect(res.status).toBe(401);
    }
    const fifth = await creator.client.post('/api/auth/login', { email: creator.email, password: 'WrongPassw0rd!23' });
    expect(fifth.status).toBe(423);
    expect(fifth.body.error.code).toBe('ACCOUNT_LOCKED');

    // Even the correct password is rejected while locked
    const locked = await creator.client.post('/api/auth/login', { email: creator.email, password: creator.password });
    expect(locked.status).toBe(423);
  });
});

describe('Password reset and change', () => {
  it('completes the forgot → reset → login flow and invalidates old sessions', async () => {
    const creator = await registerCreator(app);
    const oldSession = creator.client;

    const unknownClient = new TestClient(app);
    await unknownClient.init();
    const unknown = await unknownClient.post('/api/auth/forgot-password', { email: uniqueEmail('nobody'), website: '' });
    expect(unknown.status).toBe(200);

    const forgot = await oldSession.post('/api/auth/forgot-password', { email: creator.email, website: '' });
    expect(forgot.status).toBe(200);
    expect(forgot.body.message).toMatch(/If an account exists/i);

    const mail = await latestEmailTo(creator.email, 'password_reset');
    expect(mail).toBeTruthy();
    const token = extractToken(mail!.text, '/reset-password')!;
    expect(token).toBeTruthy();

    const newPassword = 'N3wStr0ngPass!2026';
    const reset = await oldSession.post('/api/auth/reset-password', { token, password: newPassword });
    expect(reset.status).toBe(200);

    // Existing session is revoked
    const me = await oldSession.get('/api/auth/me');
    expect(me.body.user).toBeNull();

    // Old password no longer works, new password does
    const fresh = new TestClient(app);
    await fresh.init();
    expect((await fresh.post('/api/auth/login', { email: creator.email, password: creator.password })).status).toBe(401);
    const login = await fresh.post('/api/auth/login', { email: creator.email, password: newPassword });
    expect(login.status).toBe(200);

    // Reset token is single-use
    const reuse = await fresh.post('/api/auth/reset-password', { token, password: 'An0therStr0ngPass!26' });
    expect(reuse.status).toBe(400);
  });

  it('changes password for a signed-in user and revokes other sessions', async () => {
    const creator = await registerAndVerify(app);
    const other = new TestClient(app);
    await other.init();
    expect((await other.post('/api/auth/login', { email: creator.email, password: creator.password })).status).toBe(200);

    const wrong = await creator.client.post('/api/auth/change-password', { currentPassword: 'NotMyPassword1', newPassword: 'N3wStr0ngPass!2026' });
    expect(wrong.status).toBe(422);

    const ok = await creator.client.post('/api/auth/change-password', { currentPassword: creator.password, newPassword: 'N3wStr0ngPass!2026' });
    expect(ok.status).toBe(200);

    // The other session was signed out, the current one remains
    expect((await other.get('/api/auth/me')).body.user).toBeNull();
    expect((await creator.client.get('/api/auth/me')).body.user.email).toBe(creator.email);
  });
});

describe('CSRF protection', () => {
  it('rejects state-changing requests without a valid CSRF token or with a foreign origin', async () => {
    const creator = await registerCreator(app);

    const noHeader = await creator.client.agent.post('/api/auth/logout').send({});
    expect(noHeader.status).toBe(403);
    expect(noHeader.body.error.code).toBe('CSRF_TOKEN');

    const mismatch = await creator.client.agent.post('/api/auth/logout').set('X-CSRF-Token', 'wrong-token').send({});
    expect(mismatch.status).toBe(403);

    const badOrigin = await creator.client.agent
      .post('/api/auth/logout')
      .set('Origin', 'https://evil.example')
      .set('X-CSRF-Token', creator.client.csrf!)
      .send({});
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.body.error.code).toBe('CSRF_ORIGIN');

    // Valid origin + token succeeds
    const ok = await creator.client.agent
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', creator.client.csrf!)
      .send({});
    expect(ok.status).toBe(200);
  });

  it('binds the CSRF token to the authenticated session', async () => {
    const creator = await registerCreator(app);
    // Replace the CSRF cookie so the header and cookie agree (double-submit passes) but the token is not
    // the one bound to this session — the session-bound check must reject it.
    const other = new TestClient(app);
    await other.init();
    const jar = (creator.client.agent as unknown as { jar: { setCookie(cookie: string, url: string, cb?: () => void): unknown } }).jar;
    await new Promise<void>((resolve) => {
      jar.setCookie(`bb_csrf=${other.csrf}; Path=/`, 'http://127.0.0.1/', () => resolve());
      setTimeout(resolve, 30);
    });
    const res = await creator.client.agent.post('/api/auth/logout').set('X-CSRF-Token', other.csrf!).send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_TOKEN');
  });
});

describe('Authorization boundaries & staff MFA', () => {
  it('prevents unauthenticated and cross-role access', async () => {
    const anon = new TestClient(app);
    await anon.init();
    expect((await anon.get('/api/creator/dashboard')).status).toBe(401);
    expect((await anon.get('/api/staff/dashboard')).status).toBe(401);
    expect((await anon.get('/api/account/notifications')).status).toBe(401);

    const creator = await registerAndVerify(app);
    const staffArea = await creator.client.get('/api/staff/dashboard');
    expect(staffArea.status).toBe(403);
    expect(staffArea.body.error.code).toBe('STAFF_ONLY');
    const apps = await creator.client.get('/api/staff/applications');
    expect(apps.status).toBe(403);
    const audit = await creator.client.get('/api/staff/audit-logs');
    expect(audit.status).toBe(403);

    const staff = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    const creatorArea = await staff.client.get('/api/creator/dashboard');
    expect(creatorArea.status).toBe(403);
    expect(creatorArea.body.error.code).toBe('CREATOR_ONLY');
  });

  it('forces staff to enrol MFA before any staff API can be used', async () => {
    const staff = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { mfa: false });
    const blocked = await staff.client.get('/api/staff/dashboard');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('MFA_SETUP_REQUIRED');

    const setup = await staff.client.post('/api/auth/mfa/setup');
    expect(setup.status).toBe(200);
    expect(setup.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    const secret = setup.body.secret as string;

    // Wrong code rejected
    const wrong = await staff.client.post('/api/auth/mfa/enable', { code: '000000' });
    expect(wrong.status).toBe(422);

    const enable = await staff.client.post('/api/auth/mfa/enable', { code: totp(secret) });
    expect(enable.status).toBe(200);
    expect(enable.body.recoveryCodes).toHaveLength(8);

    const ok = await staff.client.get('/api/staff/dashboard');
    expect(ok.status).toBe(200);

    // Staff cannot disable MFA
    const disable = await staff.client.post('/api/auth/mfa/disable', { password: staff.password, code: totp(secret) });
    expect(disable.status).toBe(403);
    expect(disable.body.error.code).toBe('MFA_REQUIRED_FOR_STAFF');
  });

  it('requires TOTP (or a single-use recovery code) at login for MFA-enabled staff', async () => {
    const staff = await createStaff(app, ROLE_KEYS.SUPER_ADMIN);
    await staff.client.post('/api/auth/logout', {});

    const fresh = new TestClient(app);
    await fresh.init();
    const login = await fresh.post('/api/auth/login', { email: staff.email, password: staff.password });
    expect(login.status).toBe(200);
    expect(login.body.mfaRequired).toBe(true);

    // No session yet
    expect((await fresh.get('/api/auth/me')).body.user).toBeNull();
    expect((await fresh.get('/api/staff/dashboard')).status).toBe(401);

    const bad = await fresh.post('/api/auth/mfa/verify', { code: '123456' });
    expect(bad.status).toBe(401);

    const ok = await fresh.post('/api/auth/mfa/verify', { code: totp(staff.secret!) });
    expect(ok.status).toBe(200);
    expect(ok.body.mfaRequired).toBe(false);
    expect((await fresh.get('/api/staff/dashboard')).status).toBe(200);

    // Recovery code login works once
    const second = new TestClient(app);
    await second.init();
    expect((await second.post('/api/auth/login', { email: staff.email, password: staff.password })).body.mfaRequired).toBe(true);
    const recoveryCode = staff.recoveryCodes![0];
    const recovered = await second.post('/api/auth/mfa/verify', { code: recoveryCode });
    expect(recovered.status).toBe(200);
    expect((await second.get('/api/staff/dashboard')).status).toBe(200);

    const third = new TestClient(app);
    await third.init();
    await third.post('/api/auth/login', { email: staff.email, password: staff.password });
    const reused = await third.post('/api/auth/mfa/verify', { code: normalizeRecoveryCode(recoveryCode) });
    expect(reused.status).toBe(401);
  });

  it('accepts a staff invitation, sets a password and requires MFA setup', async () => {
    const admin = await createStaff(app, ROLE_KEYS.SUPER_ADMIN);
    const inviteEmail = uniqueEmail('invited.reviewer');
    const invite = await admin.client.post('/api/staff/staff/invite', {
      fullName: 'Riley Reviewer',
      email: inviteEmail,
      roleKey: ROLE_KEYS.APPLICATION_REVIEWER,
    });
    expect(invite.status).toBe(201);

    const mail = await latestEmailTo(inviteEmail, 'staff_invite');
    expect(mail).toBeTruthy();
    const token = extractToken(mail!.text, '/staff-invite')!;
    expect(token).toBeTruthy();

    // Pending invite cannot log in
    const pending = new TestClient(app);
    await pending.init();
    const pendingLogin = await pending.post('/api/auth/login', { email: inviteEmail, password: 'Wh4teverPass!2026' });
    expect(pendingLogin.status).toBeGreaterThanOrEqual(400);

    const inviteClient = new TestClient(app);
    await inviteClient.init();
    const details = await inviteClient.get(`/api/auth/invite/${token}`);
    expect(details.status).toBe(200);
    expect(details.body.email).toBe(inviteEmail);
    expect(details.body.roleName).toBe('Application Reviewer');

    const accept = await inviteClient.post('/api/auth/accept-invite', { token, password: 'Rev1ewerPass!2026' });
    expect(accept.status).toBe(200);
    expect(accept.body.mfaSetupRequired).toBe(true);

    // Until MFA is enrolled the staff API is locked
    const gated = await inviteClient.get('/api/staff/dashboard');
    expect(gated.status).toBe(403);
    expect(gated.body.error.code).toBe('MFA_SETUP_REQUIRED');

    const setup = await inviteClient.post('/api/auth/mfa/setup');
    const enable = await inviteClient.post('/api/auth/mfa/enable', { code: totp(setup.body.secret) });
    expect(enable.status).toBe(200);
    expect((await inviteClient.get('/api/staff/dashboard')).status).toBe(200);

    // Invitation cannot be reused
    const againClient = new TestClient(app);
    await againClient.init();
    const again = await againClient.post('/api/auth/accept-invite', { token, password: 'An0therPass!2026' });
    expect(again.status).toBe(410);
  });

  it('keeps the audit log append-only at the database level', async () => {
    const creator = await registerCreator(app);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'auth.register' } });
    await expect(prisma.auditLog.update({ where: { id: log.id }, data: { action: 'tampered' } })).rejects.toThrow(/append-only/i);
    await expect(prisma.auditLog.delete({ where: { id: log.id } })).rejects.toThrow(/append-only/i);
    expect(creator.userId).toBeTruthy();
  });
});
