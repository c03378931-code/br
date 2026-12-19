import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import {
  ALL_COMPLIANCE_CHECKS,
  PARTNER_PAYLOAD,
  TestClient,
  buildApplicationPayload,
  createApprovedCreator,
  createStaff,
  createVerifiedPartner,
  ensureBaseData,
  latestEmailTo,
  newApp,
  prisma,
  registerAndVerify,
  registerCreator,
  resetDb,
  ROLE_KEYS,
  type StaffFixture,
} from './helpers.js';
import { totp } from '../src/lib/totp.js';

let app: ReturnType<typeof newApp>;

beforeAll(async () => {
  app = newApp();
  await ensureBaseData();
});

beforeEach(async () => {
  await resetDb();
});

/** Fresh browser-like login for a staff member with MFA enabled. */
async function mfaLogin(email: string, password: string, secret: string): Promise<TestClient> {
  const client = new TestClient(app);
  await client.init();
  const login = await client.post('/api/auth/login', { email, password });
  expect(login.status).toBe(200);
  expect(login.body.mfaRequired).toBe(true);
  const verify = await client.post('/api/auth/mfa/verify', { code: totp(secret) });
  expect(verify.status).toBe(200);
  return client;
}

describe('Role-based access control', () => {
  it('enforces the role × permission matrix consistently across staff read endpoints', async () => {
    const superAdmin = await createStaff(app, ROLE_KEYS.SUPER_ADMIN);
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR);
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER);

    const roster: Array<{ role: string; staff: StaffFixture }> = [
      { role: 'SUPER_ADMIN', staff: superAdmin },
      { role: 'ADMINISTRATOR', staff: admin },
      { role: 'APPLICATION_REVIEWER', staff: reviewer },
      { role: 'PARTNERSHIP_MANAGER', staff: pm },
    ];

    const checks: Array<{ path: string; allowed: Record<string, boolean> }> = [
      { path: '/api/staff/dashboard', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: true, APPLICATION_REVIEWER: true, PARTNERSHIP_MANAGER: true } },
      { path: '/api/staff/applications', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: true, APPLICATION_REVIEWER: true, PARTNERSHIP_MANAGER: true } },
      { path: '/api/staff/creators', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: true, APPLICATION_REVIEWER: true, PARTNERSHIP_MANAGER: true } },
      { path: '/api/staff/partners', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: true, APPLICATION_REVIEWER: false, PARTNERSHIP_MANAGER: true } },
      { path: '/api/staff/opportunities', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: true, APPLICATION_REVIEWER: false, PARTNERSHIP_MANAGER: true } },
      { path: '/api/staff/threads', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: true, APPLICATION_REVIEWER: true, PARTNERSHIP_MANAGER: true } },
      { path: '/api/staff/revenue', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: true, APPLICATION_REVIEWER: false, PARTNERSHIP_MANAGER: true } },
      { path: '/api/staff/audit-logs', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: true, APPLICATION_REVIEWER: false, PARTNERSHIP_MANAGER: false } },
      { path: '/api/staff/staff', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: false, APPLICATION_REVIEWER: false, PARTNERSHIP_MANAGER: false } },
      { path: '/api/staff/roles', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: false, APPLICATION_REVIEWER: false, PARTNERSHIP_MANAGER: false } },
      { path: '/api/staff/jurisdictions', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: false, APPLICATION_REVIEWER: false, PARTNERSHIP_MANAGER: false } },
      { path: '/api/staff/team', allowed: { SUPER_ADMIN: true, ADMINISTRATOR: true, APPLICATION_REVIEWER: true, PARTNERSHIP_MANAGER: true } },
    ];

    for (const check of checks) {
      for (const { role, staff } of roster) {
        const res = await staff.client.get(check.path);
        const expected = check.allowed[role];
        expect(res.status, `${role} GET ${check.path} → expected ${expected ? 200 : 403}, got ${res.status}`).toBe(expected ? 200 : 403);
        if (!expected) expect(res.body.error.code, `${role} GET ${check.path}`).toBe('MISSING_PERMISSION');
      }
    }
  });

  it('blocks write operations that exceed a role’s permissions and rejects creators and anonymous users on staff APIs', async () => {
    const superAdmin = await createStaff(app, ROLE_KEYS.SUPER_ADMIN);
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR);
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER);
    const creator = await createApprovedCreator(app, admin);

    const partner = await pm.client.post('/api/staff/partners', { ...PARTNER_PAYLOAD, name: 'Matrix Casino', contactEmail: 'x@matrix.example', website: 'https://matrix.example' });
    expect(partner.status).toBe(201);
    const partnerId = partner.body.id as string;

    // Only partners.verify holders may record licence evidence (PM manages partners but cannot verify)
    const verificationBody = {
      authority: 'UK Gambling Commission',
      licenseNumber: 'UKGC-1',
      permittedJurisdictions: ['GB', 'US'],
      sourceUrls: ['https://www.gamblingcommission.gov.uk/'],
      evidenceSummary: 'Checked the public licence register entry and licence conditions on the regulator website; licence active.',
      verifiedAt: new Date(Date.now() - 86_400_000).toISOString(),
      expiresAt: new Date(Date.now() + 86_400_000 * 365).toISOString(),
      confirmChecked: true,
    };
    expect((await reviewer.client.post(`/api/staff/partners/${partnerId}/verifications`, verificationBody)).status).toBe(403);
    expect((await pm.client.post(`/api/staff/partners/${partnerId}/verifications`, verificationBody)).status).toBe(403);
    expect((await admin.client.post(`/api/staff/partners/${partnerId}/verifications`, verificationBody)).status).toBe(201);
    expect((await superAdmin.client.post('/api/staff/partners', { ...PARTNER_PAYLOAD, name: 'Super Casino', contactEmail: 'x@super.example', website: 'https://super.example' })).status).toBe(201);

    // Reviewer cannot manage partners or opportunities; PM cannot decide applications or self-promote
    expect((await reviewer.client.post('/api/staff/partners', { ...PARTNER_PAYLOAD, name: 'Nope', contactEmail: 'n@nope.example', website: 'https://nope.example' })).status).toBe(403);
    expect((await reviewer.client.post('/api/staff/opportunities', {})).status).toBe(403);
    expect((await reviewer.client.post(`/api/staff/partners/${partnerId}/status`, { status: 'CONTACTED' })).status).toBe(403);
    expect((await pm.client.post(`/api/staff/applications/${creator.applicationId}/approve`, {})).status).toBe(403);
    expect((await pm.client.post(`/api/staff/applications/${creator.applicationId}/reject`, { reason: 'Not allowed to reject this one.' })).status).toBe(403);
    expect((await pm.client.post(`/api/staff/applications/${creator.applicationId}/notes`, { note: 'Not allowed' })).status).toBe(403);
    expect((await pm.client.post(`/api/staff/opportunities/any-id/compliance-review`, { checks: ALL_COMPLIANCE_CHECKS, notes: 'Not allowed to do this.' })).body.error.code).toBe('MISSING_PERMISSION');
    expect((await reviewer.client.post('/api/staff/opportunities/any-id/compliance-review', { checks: ALL_COMPLIANCE_CHECKS, notes: 'Not allowed to do this.' })).status).toBe(403);
    expect((await admin.client.post('/api/staff/staff/invite', { fullName: 'Sneaky Admin', email: 'sneaky@example.com', roleKey: 'SUPER_ADMIN' })).status).toBe(403);
    expect((await pm.client.patch(`/api/staff/staff/${pm.userId}`, { roleKey: 'SUPER_ADMIN' })).status).toBe(403);
    expect((await pm.client.patch(`/api/staff/staff/${pm.userId}`, { roleKey: 'ADMINISTRATOR' })).status).toBe(403);
    expect((await pm.client.post(`/api/staff/staff/${pm.userId}/reset-mfa`)).status).toBe(403);
    expect((await pm.client.patch('/api/staff/jurisdictions/GB', { creatorAllowed: false, partnerOperationsAllowed: false, minCreatorAge: 21 })).status).toBe(403);
    // PM cannot send staff-only notes to a creator thread it cannot view? PM can message; but PM can't manage staff.
    expect((await pm.client.get('/api/staff/audit-logs')).status).toBe(403);

    // Creators are rejected from every staff area
    const staffPaths = [
      '/api/staff/dashboard',
      '/api/staff/applications',
      '/api/staff/creators',
      '/api/staff/partners',
      '/api/staff/opportunities',
      '/api/staff/threads',
      '/api/staff/revenue',
      '/api/staff/audit-logs',
      '/api/staff/staff',
      '/api/staff/roles',
      '/api/staff/jurisdictions',
      '/api/staff/team',
      '/api/staff/contact-messages',
    ];
    for (const path of staffPaths) {
      const res = await creator.client.get(path);
      expect(res.status, `creator GET ${path}`).toBe(403);
      expect(res.body.error.code, `creator GET ${path}`).toBe('STAFF_ONLY');
    }
    expect((await creator.client.post('/api/staff/staff/invite', { fullName: 'X Y', email: 'xy@example.com', roleKey: 'ADMINISTRATOR' })).status).toBe(403);

    // Staff cannot use creator-only areas
    for (const path of ['/api/creator/dashboard', '/api/creator/application', '/api/creator/opportunities', '/api/creator/partnerships', '/api/creator/threads']) {
      const res = await admin.client.get(path);
      expect(res.status, `staff GET ${path}`).toBe(403);
      expect(res.body.error.code, `staff GET ${path}`).toBe('CREATOR_ONLY');
    }
    expect((await admin.client.post('/api/creator/application/draft', { data: {} })).status).toBe(403);

    // Anonymous users receive 401 everywhere protected
    const anon = new TestClient(app);
    await anon.init();
    expect((await anon.get('/api/staff/dashboard')).status).toBe(401);
    expect((await anon.get('/api/creator/dashboard')).status).toBe(401);
    expect((await anon.get('/api/account/notifications')).status).toBe(401);
    expect((await anon.get('/api/auth/me')).body.user).toBeNull();
  });

  it('blocks staff without MFA from staff and shared account APIs until TOTP is enrolled', async () => {
    const staff = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { mfa: false });

    const blockedDash = await staff.client.get('/api/staff/dashboard');
    expect(blockedDash.status).toBe(403);
    expect(blockedDash.body.error.code).toBe('MFA_SETUP_REQUIRED');
    const blockedAccount = await staff.client.get('/api/account/notifications');
    expect(blockedAccount.status).toBe(403);
    expect(blockedAccount.body.error.code).toBe('MFA_SETUP_REQUIRED');

    // Enrol TOTP
    const setup = await staff.client.post('/api/auth/mfa/setup');
    expect(setup.status).toBe(200);
    expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const enable = await staff.client.post('/api/auth/mfa/enable', { code: totp(setup.body.secret) });
    expect(enable.status).toBe(200);
    expect(enable.body.recoveryCodes).toHaveLength(8);

    expect((await staff.client.get('/api/staff/dashboard')).status).toBe(200);
    expect((await staff.client.get('/api/account/notifications')).status).toBe(200);

    // Staff can never disable MFA
    const disable = await staff.client.post('/api/auth/mfa/disable', {});
    expect(disable.status).toBe(403);
    expect(disable.body.error.code).toBe('MFA_REQUIRED_FOR_STAFF');

    // A new login requires the second factor
    const fresh = new TestClient(app);
    await fresh.init();
    const login = await fresh.post('/api/auth/login', { email: staff.email, password: staff.password });
    expect(login.status).toBe(200);
    expect(login.body.mfaRequired).toBe(true);
    expect((await fresh.get('/api/staff/dashboard')).status).toBe(401);
    const verify = await fresh.post('/api/auth/mfa/verify', { code: totp(setup.body.secret) });
    expect(verify.status).toBe(200);
    expect(verify.body.user.role.key).toBe('APPLICATION_REVIEWER');
    expect(verify.body.user.email).toBe(staff.email);
    expect((await fresh.get('/api/staff/dashboard')).status).toBe(200);
  });
});

describe('Staff administration', () => {
  it('lets a Super Administrator invite staff, change roles, suspend accounts and reset MFA — with guards', async () => {
    const superAdmin = await createStaff(app, ROLE_KEYS.SUPER_ADMIN, { fullName: 'Sam Supervisor' });
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Riley Reviewer' });
    const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER, { fullName: 'Pat Manager' });

    // Roles & staff directory
    const roles = await superAdmin.client.get('/api/staff/roles');
    expect(roles.status).toBe(200);
    expect(roles.body.items).toHaveLength(5);
    const superRole = roles.body.items.find((r: { key: string }) => r.key === 'SUPER_ADMIN');
    expect(superRole.permissions.length).toBe(19);
    expect(roles.body.items.find((r: { key: string }) => r.key === 'CREATOR').permissions).toHaveLength(0);
    expect(roles.body.items.find((r: { key: string }) => r.key === 'APPLICATION_REVIEWER').permissions.map((p: { key: string }) => p.key)).toContain('applications.decide');

    const staffList = await superAdmin.client.get('/api/staff/staff');
    expect(staffList.status).toBe(200);
    expect(staffList.body.items).toHaveLength(4);
    expect(staffList.body.items.every((u: { mfaEnabled: boolean }) => u.mfaEnabled)).toBe(true);
    expect(staffList.body.items.some((u: { id: string; roleKey: string }) => u.id === superAdmin.userId && u.roleKey === 'SUPER_ADMIN')).toBe(true);

    // Administrators cannot use staff management
    expect((await admin.client.get('/api/staff/staff')).status).toBe(403);

    // —— Invitations ——
    const newEmail = 'new.reviewer@example.com';
    const invite = await superAdmin.client.post('/api/staff/staff/invite', { fullName: 'New Reviewer', email: newEmail, roleKey: 'APPLICATION_REVIEWER' });
    expect(invite.status).toBe(201);
    expect(invite.body.roleKey).toBe('APPLICATION_REVIEWER');
    const invitedId = invite.body.id as string;
    const inviteMail = await prisma.emailOutbox.findFirst({ where: { to: newEmail, template: 'staff_invite' }, orderBy: { createdAt: 'desc' } });
    expect(inviteMail).toBeTruthy();
    const tokenMatch = /\/staff-invite\?token=([A-Za-z0-9_\-]+)/.exec(inviteMail!.text);
    expect(tokenMatch).toBeTruthy();
    const firstToken = tokenMatch![1];
    expect(await prisma.auditLog.count({ where: { action: 'staff.invited', entityId: invitedId } })).toBe(1);
    expect((await superAdmin.client.post('/api/staff/staff/invite', { fullName: 'Duplicate', email: newEmail, roleKey: 'APPLICATION_REVIEWER' })).status).toBe(422);
    expect((await superAdmin.client.post('/api/staff/staff/invite', { fullName: 'Bad Role', email: 'badrole@example.com', roleKey: 'CREATOR' })).status).toBe(422);
    expect((await superAdmin.client.post('/api/staff/staff/invite', { fullName: 'Bad Email', email: 'not-an-email', roleKey: 'ADMINISTRATOR' })).status).toBe(422);

    // Pending invite cannot log in; can't be edited until accepted
    const pendingClient = new TestClient(app);
    await pendingClient.init();
    const pendingLogin = await pendingClient.post('/api/auth/login', { email: newEmail, password: 'WhateverPassw0rd!2026' });
    expect(pendingLogin.status).toBe(401);
    const patchInvited = await superAdmin.client.patch(`/api/staff/staff/${invitedId}`, { roleKey: 'ADMINISTRATOR' });
    expect(patchInvited.status).toBe(409);
    expect(patchInvited.body.error.code).toBe('INVITE_PENDING');

    // Resend invalidates the previous link and issues a new one
    const resend = await superAdmin.client.post(`/api/staff/staff/${invitedId}/resend-invite`);
    expect(resend.status).toBe(200);
    expect((await pendingClient.get(`/api/auth/invite/${firstToken}`)).status).toBe(410);
    const secondMail = await prisma.emailOutbox.findFirst({ where: { to: newEmail, template: 'staff_invite' }, orderBy: { createdAt: 'desc' } });
    const secondToken = /\/staff-invite\?token=([A-Za-z0-9_\-]+)/.exec(secondMail!.text)![1];
    expect(secondToken).not.toBe(firstToken);
    const inviteInfo = await pendingClient.get(`/api/auth/invite/${secondToken}`);
    expect(inviteInfo.status).toBe(200);
    expect(inviteInfo.body.email).toBe(newEmail);
    expect(inviteInfo.body.roleName).toBe('Application Reviewer');
    expect(await prisma.auditLog.count({ where: { action: 'staff.invite_resent', entityId: invitedId } })).toBe(1);
    // Once active, resend is rejected
    const accept = await pendingClient.post('/api/auth/accept-invite', { token: secondToken, password: 'NewReviewer!Passw0rd2026' });
    expect(accept.status).toBe(200);
    expect(accept.body.mfaSetupRequired).toBe(true);
    expect((await superAdmin.client.post(`/api/staff/staff/${invitedId}/resend-invite`)).status).toBe(409);
    // The new staff account still can't use staff APIs before MFA setup
    expect((await pendingClient.get('/api/staff/dashboard')).body.error.code).toBe('MFA_SETUP_REQUIRED');

    // —— Self-modification guards ——
    const selfRole = await superAdmin.client.patch(`/api/staff/staff/${superAdmin.userId}`, { roleKey: 'ADMINISTRATOR' });
    expect(selfRole.status).toBe(409);
    expect(selfRole.body.error.code).toBe('SELF_MODIFICATION');
    const selfSuspend = await superAdmin.client.patch(`/api/staff/staff/${superAdmin.userId}`, { status: 'SUSPENDED' });
    expect(selfSuspend.status).toBe(409);
    expect(selfSuspend.body.error.code).toBe('SELF_MODIFICATION');
    const selfReset = await superAdmin.client.post(`/api/staff/staff/${superAdmin.userId}/reset-mfa`);
    expect(selfReset.status).toBe(409);
    expect(selfReset.body.error.code).toBe('SELF_MODIFICATION');
    const emptyPatch = await superAdmin.client.patch(`/api/staff/staff/${pm.userId}`, { note: 'Just a note' });
    expect(emptyPatch.status).toBe(400);
    expect((await superAdmin.client.post(`/api/staff/staff/${admin.userId}/reset-mfa`)).status).toBe(200);
    const resetNotStaff = await superAdmin.client.post('/api/staff/staff/not-a-real-id/reset-mfa');
    expect(resetNotStaff.status).toBe(404);

    // —— Role change revokes sessions and takes effect on next login ——
    const promote = await superAdmin.client.patch(`/api/staff/staff/${pm.userId}`, { roleKey: 'ADMINISTRATOR', note: 'Expanding responsibilities' });
    expect(promote.status).toBe(200);
    expect((await pm.client.get('/api/staff/dashboard')).status).toBe(401); // sessions revoked
    const pmRelogin = await mfaLogin(pm.email, pm.password, pm.secret!);
    expect((await pmRelogin.get('/api/staff/audit-logs')).status).toBe(200);
    const promoteAudit = await prisma.auditLog.findFirst({ where: { action: 'staff.updated', entityId: pm.userId }, orderBy: { createdAt: 'desc' } });
    expect(promoteAudit).toBeTruthy();
    expect(JSON.parse(promoteAudit!.metadata!).roleFrom).toBe('PARTNERSHIP_MANAGER');
    expect(JSON.parse(promoteAudit!.metadata!).roleTo).toBe('ADMINISTRATOR');

    // Audit logs are admin-visible but staff-admin endpoints still require staff.manage
    expect((await pmRelogin.get('/api/staff/staff')).status).toBe(403);

    // —— Suspension revokes sessions and blocks login ——
    const suspend = await superAdmin.client.patch(`/api/staff/staff/${reviewer.userId}`, { status: 'SUSPENDED', note: 'Left the team' });
    expect(suspend.status).toBe(200);
    expect((await reviewer.client.get('/api/staff/dashboard')).status).toBe(401);
    const suspendedLogin = new TestClient(app);
    await suspendedLogin.init();
    const blocked = await suspendedLogin.post('/api/auth/login', { email: reviewer.email, password: reviewer.password });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('ACCOUNT_SUSPENDED');
    // Reactivate and log back in with MFA
    expect((await superAdmin.client.patch(`/api/staff/staff/${reviewer.userId}`, { status: 'ACTIVE' })).status).toBe(200);
    const reviewerAgain = await mfaLogin(reviewer.email, reviewer.password, reviewer.secret!);
    expect((await reviewerAgain.get('/api/staff/dashboard')).status).toBe(200);

    // —— Reset MFA forces the staff member to re-enrol ——
    const resetMfa = await superAdmin.client.post(`/api/staff/staff/${reviewer.userId}/reset-mfa`);
    expect(resetMfa.status).toBe(200);
    expect((await reviewerAgain.get('/api/staff/dashboard')).status).toBe(401);
    const refreshed = await prisma.user.findUniqueOrThrow({ where: { id: reviewer.userId } });
    expect(refreshed.mfaEnabled).toBe(false);
    expect(refreshed.mfaSecretEnc).toBeNull();
    expect(refreshed.mfaRecoveryCodeHashes).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'staff.mfa_reset', entityId: reviewer.userId } })).toBe(1);
    // Login now succeeds without a second factor but staff APIs demand enrolment again
    const afterReset = new TestClient(app);
    await afterReset.init();
    const loginNoMfa = await afterReset.post('/api/auth/login', { email: reviewer.email, password: reviewer.password });
    expect(loginNoMfa.status).toBe(200);
    expect(loginNoMfa.body.mfaRequired).toBe(false);
    const afterResetDash = await afterReset.get('/api/staff/dashboard');
    expect(afterResetDash.body.error.code).toBe('MFA_SETUP_REQUIRED');
  });
});

describe('Role member directory', () => {
  it('lists role members with names, emails and real partnership counts', async () => {
    const superAdmin = await createStaff(app, ROLE_KEYS.SUPER_ADMIN, { fullName: 'Sam Supervisor' });
    const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER, { fullName: 'Pat Manager' });
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Riley Reviewer' });
    const creator = await createApprovedCreator(app, superAdmin);
    const partner = await createVerifiedPartner(superAdmin);
    const profile = await prisma.creatorProfile.findUniqueOrThrow({ where: { userId: creator.userId } });

    await prisma.sponsorshipOpportunity.create({
      data: {
        reference: 'BB-ROLE-TEST-0001',
        creatorProfileId: profile.id,
        partnerId: partner.partnerId,
        createdById: superAdmin.userId,
        assignedToId: pm.userId,
        campaignType: 'FIXED_SPONSORSHIP',
        deliverables: 'One sponsored video',
        campaignDuration: '1 month',
        stage: 'PARTNERSHIP_CONFIRMED',
        sharedWithCreatorAt: new Date(),
      },
    });
    // An earlier-stage opportunity is not a partnership and must not be counted.
    await prisma.sponsorshipOpportunity.create({
      data: {
        reference: 'BB-ROLE-TEST-0002',
        creatorProfileId: profile.id,
        partnerId: partner.partnerId,
        createdById: superAdmin.userId,
        assignedToId: reviewer.userId,
        campaignType: 'FIXED_SPONSORSHIP',
        deliverables: 'Draft concept',
        campaignDuration: '1 month',
        stage: 'NEGOTIATING',
      },
    });

    const members = await superAdmin.client.get('/api/staff/roles/PARTNERSHIP_MANAGER/users');
    expect(members.status).toBe(200);
    expect(members.body.items).toEqual([
      expect.objectContaining({
        id: pm.userId,
        fullName: 'Pat Manager',
        email: pm.email,
        partnershipCount: 1,
        hasPartnerships: true,
      }),
    ]);
    expect(members.body.items[0].partnershipStages).toContain('Partnership Confirmed');

    const found = await superAdmin.client.get(`/api/staff/roles/CREATOR/users?q=${encodeURIComponent(creator.email)}`);
    expect(found.status).toBe(200);
    expect(found.body.items).toHaveLength(1);
    expect(found.body.items[0]).toMatchObject({ id: creator.userId, email: creator.email, partnershipCount: 1, hasPartnerships: true });

    const reviewers = await superAdmin.client.get('/api/staff/roles/APPLICATION_REVIEWER/users');
    expect(reviewers.body.items[0]).toMatchObject({ id: reviewer.userId, partnershipCount: 0, hasPartnerships: false });
    expect((await superAdmin.client.get('/api/staff/roles/NOT_A_ROLE/users')).status).toBe(404);
    expect((await reviewer.client.get('/api/staff/roles/CREATOR/users')).status).toBe(403);
  });
});

describe('Jurisdiction compliance settings', () => {
  it('lists, searches and filters jurisdiction rules, validates edits, audits changes and applies them immediately', async () => {
    const superAdmin = await createStaff(app, ROLE_KEYS.SUPER_ADMIN);
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR);

    const all = await superAdmin.client.get('/api/staff/jurisdictions?pageSize=10');
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(249);
    expect(all.body.items.length).toBeLessThanOrEqual(10);
    expect(all.body.summary.total).toBe(249);
    expect(all.body.summary.restricted).toBeGreaterThanOrEqual(5);
    expect(all.body.summary.age21).toBeGreaterThanOrEqual(1);

    const search = await superAdmin.client.get('/api/staff/jurisdictions?q=Germany');
    expect(search.body.total).toBe(1);
    expect(search.body.items[0]).toMatchObject({ code: 'DE', creatorAllowed: true, partnerOperationsAllowed: true, minCreatorAge: 18 });

    const us = await superAdmin.client.get('/api/staff/jurisdictions?q=United%20States&pageSize=50');
    const usRule = us.body.items.find((r: { code: string }) => r.code === 'US');
    expect(usRule).toBeTruthy();
    expect(usRule.minCreatorAge).toBe(21);
    expect(usRule.notes).toBeTruthy();
    // Exact ISO code search
    const usExact = await superAdmin.client.get('/api/staff/jurisdictions?q=us');
    expect(usExact.body.items.some((r: { code: string }) => r.code === 'US')).toBe(true);

    const restricted = await superAdmin.client.get('/api/staff/jurisdictions?filter=creator_restricted&pageSize=100');
    expect(restricted.body.total).toBeGreaterThanOrEqual(5);
    expect(restricted.body.items.every((r: { creatorAllowed: boolean }) => r.creatorAllowed === false)).toBe(true);
    expect(restricted.body.items.some((r: { code: string }) => r.code === 'KP')).toBe(true);
    const age21 = await superAdmin.client.get('/api/staff/jurisdictions?filter=age21&pageSize=100');
    expect(age21.body.items.some((r: { code: string }) => r.code === 'US')).toBe(true);
    expect(age21.body.items.every((r: { minCreatorAge: number }) => r.minCreatorAge >= 21)).toBe(true);
    const partnerRestricted = await superAdmin.client.get('/api/staff/jurisdictions?filter=partner_restricted&pageSize=100');
    expect(partnerRestricted.body.items.some((r: { code: string }) => r.code === 'RU')).toBe(true);
    expect((await superAdmin.client.get('/api/staff/jurisdictions?filter=bogus')).status).toBe(422);
    // Admins cannot access compliance settings
    expect((await admin.client.get('/api/staff/jurisdictions')).status).toBe(403);

    // Validation
    const tooYoung = await superAdmin.client.patch('/api/staff/jurisdictions/DE', { creatorAllowed: true, partnerOperationsAllowed: true, minCreatorAge: 17 });
    expect(tooYoung.status).toBe(422);
    expect(tooYoung.body.error.fields.minCreatorAge).toBeTruthy();
    const tooOld = await superAdmin.client.patch('/api/staff/jurisdictions/DE', { creatorAllowed: true, partnerOperationsAllowed: true, minCreatorAge: 30 });
    expect(tooOld.status).toBe(422);
    expect((await superAdmin.client.patch('/api/staff/jurisdictions/ZZ', { creatorAllowed: true, partnerOperationsAllowed: true, minCreatorAge: 18 })).status).toBe(404);
    const missing = await superAdmin.client.patch('/api/staff/jurisdictions/DE', { creatorAllowed: true });
    expect(missing.status).toBe(422);

    try {
      // Restrict creator registration for Germany — takes effect immediately
      const restrict = await superAdmin.client.patch('/api/staff/jurisdictions/DE', {
        creatorAllowed: false,
        partnerOperationsAllowed: true,
        minCreatorAge: 18,
        notes: 'Registration paused pending legal review (test).',
      });
      expect(restrict.status).toBe(200);
      expect(restrict.body.jurisdiction).toMatchObject({ code: 'DE', creatorAllowed: false, partnerOperationsAllowed: true, minCreatorAge: 18 });
      expect(restrict.body.jurisdiction.updatedBy).toBe(superAdmin.fullName);
      expect(restrict.body.jurisdiction.notes).toMatch(/legal review/);

      const auditRow = await prisma.auditLog.findFirst({ where: { action: 'settings.jurisdiction_updated', entityId: 'DE' }, orderBy: { createdAt: 'desc' } });
      expect(auditRow).toBeTruthy();
      const meta = JSON.parse(auditRow!.metadata!);
      expect(meta.before.creatorAllowed).toBe(true);
      expect(meta.after.creatorAllowed).toBe(false);

      const blockedClient = new TestClient(app);
      await blockedClient.init();
      const blockedReg = await blockedClient.post('/api/auth/register', {
        fullName: 'Greta German',
        email: 'greta.blocked@example.com',
        password: 'Str0ngPassw0rd!2026',
        country: 'DE',
        dateOfBirth: '1992-05-14',
        ageConfirmed: true,
        termsAccepted: true,
        website: '',
      });
      expect(blockedReg.status).toBe(422);
      expect(blockedReg.body.error.fields.country).toMatch(/not currently supported/i);
      const blockedLogin = await blockedClient.post('/api/auth/login', { email: 'greta.blocked@example.com', password: 'Str0ngPassw0rd!2026' });
      expect(blockedLogin.status).toBe(401);

      // Minimum-age override: restrict France to 21+ and check a 19-year-old is refused while a 25-year-old succeeds
      const frAge = await superAdmin.client.patch('/api/staff/jurisdictions/FR', { creatorAllowed: true, partnerOperationsAllowed: true, minCreatorAge: 21, notes: 'Age override test' });
      expect(frAge.status).toBe(200);
      const nineteen = new Date();
      nineteen.setFullYear(nineteen.getFullYear() - 19);
      const youngClient = new TestClient(app);
      await youngClient.init();
      const youngReg = await youngClient.post('/api/auth/register', {
        fullName: 'Luc Young',
        email: 'luc.young@example.com',
        password: 'Str0ngPassw0rd!2026',
        country: 'FR',
        dateOfBirth: nineteen.toISOString().slice(0, 10),
        ageConfirmed: true,
        termsAccepted: true,
        website: '',
      });
      expect(youngReg.status).toBe(422);
      expect(youngReg.body.error.fields.dateOfBirth).toMatch(/21/);
      const french = await registerCreator(app, { country: 'FR', fullName: 'Claire France', dateOfBirth: '1990-02-02' });
      expect(french.userId).toBeTruthy();
    } finally {
      await superAdmin.client.patch('/api/staff/jurisdictions/DE', { creatorAllowed: true, partnerOperationsAllowed: true, minCreatorAge: 18, notes: '' });
      await superAdmin.client.patch('/api/staff/jurisdictions/FR', { creatorAllowed: true, partnerOperationsAllowed: true, minCreatorAge: 18, notes: '' });
    }

    // Restored: German creators can register again
    const greta = await registerCreator(app, { country: 'DE', fullName: 'Greta German' });
    expect(greta.userId).toBeTruthy();
  });
});

describe('Audit log access & approved creator directory', () => {
  it('provides filtered, paginated access to the immutable audit log only to permitted roles', async () => {
    const superAdmin = await createStaff(app, ROLE_KEYS.SUPER_ADMIN, { fullName: 'Sam Supervisor' });
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER);

    expect((await reviewer.client.get('/api/staff/audit-logs')).status).toBe(403);
    expect((await pm.client.get('/api/staff/audit-logs')).status).toBe(403);

    // Generate auditable events via real APIs
    expect((await admin.client.post('/api/staff/partners', { ...PARTNER_PAYLOAD, name: 'Northstar Casino', contactEmail: 'x@northstar.example' })).status).toBe(201);
    expect((await admin.client.post('/api/staff/partners', { ...PARTNER_PAYLOAD, name: 'Lumen Play', website: 'https://lumen.example', contactEmail: 'x@lumen.example' })).status).toBe(201);
    const creator = await registerAndVerify(app);

    const list = await admin.client.get('/api/staff/audit-logs');
    expect(list.status).toBe(200);
    expect(list.body.total).toBeGreaterThanOrEqual(4);
    expect(list.body.items[0].createdAt).toBeTruthy();
    expect(list.body.items[0].action).toBeTruthy();
    expect(Array.isArray(list.body.actions)).toBe(true);
    expect(list.body.actions).toContain('partner.created');

    const partnersOnly = await admin.client.get('/api/staff/audit-logs?action=partner.created');
    expect(partnersOnly.body.total).toBe(2);
    expect(partnersOnly.body.items.every((r: { action: string }) => r.action === 'partner.created')).toBe(true);
    expect(partnersOnly.body.items[0].actor).toMatchObject({ id: admin.userId, fullName: 'Avery Admin', roleName: 'Administrator' });
    expect(partnersOnly.body.items[0].metadata).toHaveProperty('name');

    const search = await admin.client.get('/api/staff/audit-logs?q=Lumen');
    expect(search.body.total).toBe(1);
    expect(search.body.items[0].metadata.name).toBe('Lumen Play');

    const byEntity = await admin.client.get('/api/staff/audit-logs?entityType=CasinoPartner');
    expect(byEntity.body.total).toBe(2);
    const none = await admin.client.get('/api/staff/audit-logs?entityType=SponsorshipOpportunity');
    expect(none.body.total).toBe(0);

    // Pagination
    const page1 = await admin.client.get('/api/staff/audit-logs?action=partner.created&pageSize=1&page=1');
    expect(page1.body.items).toHaveLength(1);
    expect(page1.body.pages).toBe(2);
    expect(page1.body.total).toBe(2);
    const page2 = await admin.client.get('/api/staff/audit-logs?action=partner.created&pageSize=1&page=2');
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0].id).not.toBe(page1.body.items[0].id);

    // Date range filters
    const future = await admin.client.get(`/api/staff/audit-logs?from=${encodeURIComponent(new Date(Date.now() + 86_400_000).toISOString())}`);
    expect(future.body.total).toBe(0);
    const today = await admin.client.get(`/api/staff/audit-logs?from=${encodeURIComponent(new Date(Date.now() - 3_600_000).toISOString())}&to=${encodeURIComponent(new Date(Date.now() + 60_000).toISOString())}`);
    expect(today.body.total).toBeGreaterThanOrEqual(4);
    // Invalid date parameters are ignored rather than crashing
    expect((await admin.client.get('/api/staff/audit-logs?from=not-a-date')).status).toBe(200);

    // Actor filter (includes the admin's own sign-in + MFA enrolment plus the two partner records)
    const byActor = await admin.client.get(`/api/staff/audit-logs?actorId=${admin.userId}&pageSize=50`);
    expect(byActor.body.total).toBeGreaterThanOrEqual(4);
    expect(byActor.body.items.every((r: { actor: { id: string } | null }) => r.actor?.id === admin.userId)).toBe(true);
    expect(byActor.body.items.filter((r: { action: string }) => r.action === 'partner.created')).toHaveLength(2);
    const otherActor = await admin.client.get(`/api/staff/audit-logs?actorId=${reviewer.userId}`);
    expect(otherActor.body.total).toBeGreaterThanOrEqual(1); // reviewer's own login/MFA enrol
    expect(otherActor.body.items.every((r: { actor: { id: string } | null }) => r.actor?.id === reviewer.userId)).toBe(true);

    // Audit records for registration events include the creator's own account, not staff-only data leaks
    const regEvents = await admin.client.get('/api/staff/audit-logs?action=auth.register');
    expect(regEvents.body.total).toBe(1);
    expect(JSON.stringify(regEvents.body)).not.toContain(creator.password);
    expect(JSON.stringify(regEvents.body)).not.toContain('passwordHash');

    // There is no API to mutate or delete audit entries
    expect((await superAdmin.client.delete('/api/staff/audit-logs')).status).toBe(404);
    expect((await superAdmin.client.patch('/api/staff/audit-logs', { action: 'tamper' })).status).toBe(404);
    // Super Admin can also read
    expect((await superAdmin.client.get('/api/staff/audit-logs')).status).toBe(200);
  });

  it('scopes the approved creator directory with search, country, platform and pagination', async () => {
    const superAdmin = await createStaff(app, ROLE_KEYS.SUPER_ADMIN);
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR);

    // Creator 1 (GB, YouTube)
    const alice = await createApprovedCreator(app, admin, { payloadOverrides: { personal: { legalName: 'Alice Alpha', preferredName: 'Alice', email: 'placeholder@example.com' } } });
    // Creator 2 (US, Kick) — registered and approved manually for custom name/platform
    const bob = await registerAndVerify(app, { fullName: 'Bob Beta', country: 'US' });
    const bobPayload = buildApplicationPayload(bob.email, 'US', {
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
    const bobSubmit = await bob.client.post('/api/creator/application/submit', { data: bobPayload, currentStep: 6 });
    expect(bobSubmit.status).toBe(201);
    const bobAppId = bobSubmit.body.applicationId as string;
    expect((await superAdmin.client.post(`/api/staff/applications/${bobAppId}/start-review`, {})).status).toBe(200);
    expect((await superAdmin.client.post(`/api/staff/applications/${bobAppId}/approve`, {})).status).toBe(200);

    const all = await reviewer.client.get('/api/staff/creators');
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(2);
    const bobItem = all.body.items.find((i: { applicationId: string }) => i.applicationId === bobAppId);
    expect(bobItem.creator).toMatchObject({ name: 'Bob', fullName: 'Bob Beta', email: bob.email, country: 'US', countryName: 'United States' });
    expect(bobItem.platforms).toEqual(['KICK']);
    expect(bobItem.totalFollowers).toBe(120000);
    expect(bobItem.opportunitiesCount).toBe(0);
    expect(bobItem.approvedAt).toBeTruthy();

    const byName = await reviewer.client.get('/api/staff/creators?q=Bob');
    expect(byName.body.total).toBe(1);
    expect(byName.body.items[0].applicationId).toBe(bobAppId);
    const byUsername = await reviewer.client.get('/api/staff/creators?q=bobplays');
    expect(byUsername.body.total).toBe(1);
    const byRef = await reviewer.client.get(`/api/staff/creators?q=${alice.reference}`);
    expect(byRef.body.total).toBe(1);
    expect(byRef.body.items[0].applicationId).toBe(alice.applicationId);
    expect((await reviewer.client.get('/api/staff/creators?country=US')).body.total).toBe(1);
    expect((await reviewer.client.get('/api/staff/creators?country=GB')).body.total).toBe(1);
    expect((await reviewer.client.get('/api/staff/creators?platform=KICK')).body.total).toBe(1);
    expect((await reviewer.client.get('/api/staff/creators?platform=YOUTUBE')).body.total).toBe(1);
    const paged = await reviewer.client.get('/api/staff/creators?pageSize=1&page=1');
    expect(paged.body.items).toHaveLength(1);
    expect(paged.body.pages).toBe(2);
    expect(paged.body.total).toBe(2);
    expect((await reviewer.client.get('/api/staff/creators?platform=MYSPACE')).status).toBe(422);

    // Pending creators are not listed
    const pending = await registerAndVerify(app);
    expect((await pending.client.post('/api/creator/application/submit', { data: buildApplicationPayload(pending.email, 'GB'), currentStep: 6 })).status).toBe(201);
    expect((await reviewer.client.get('/api/staff/creators')).body.total).toBe(2);
  });
});

describe('User account suspension', () => {
  it('suspends any account, revokes access everywhere and allows reactivation', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const creator = await registerAndVerify(app, { fullName: 'Blocked Creator' });
    expect((await creator.client.get('/api/creator/dashboard')).status).toBe(200);

    const list = await admin.client.get(`/api/staff/users?q=${encodeURIComponent(creator.email)}`);
    expect(list.status).toBe(200);
    const account = list.body.items.find((u: { email: string }) => u.email === creator.email);
    expect(account).toMatchObject({ status: 'ACTIVE', isStaff: false, roleKey: 'CREATOR' });
    expect(account.activeSessions).toBeGreaterThanOrEqual(1);

    const suspended = await admin.client.patch(`/api/staff/users/${creator.userId}/status`, { status: 'SUSPENDED', reason: 'Terms violation' });
    expect(suspended.status).toBe(200);
    expect(suspended.body.status).toBe('SUSPENDED');

    // The existing session stops working immediately.
    expect((await creator.client.get('/api/creator/dashboard')).status).toBe(401);
    // And the account cannot sign in again.
    const blockedLogin = await creator.client.post('/api/auth/login', { email: creator.email, password: creator.password });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.error.code).toBe('ACCOUNT_SUSPENDED');
    expect(await prisma.session.count({ where: { userId: creator.userId } })).toBe(0);

    // Reactivation restores sign-in.
    expect((await admin.client.patch(`/api/staff/users/${creator.userId}/status`, { status: 'ACTIVE' })).status).toBe(200);
    const login = await creator.client.post('/api/auth/login', { email: creator.email, password: creator.password });
    expect(login.status).toBe(200);
    expect((await creator.client.get('/api/creator/dashboard')).status).toBe(200);

    expect(await prisma.auditLog.count({ where: { action: 'user.suspended', entityId: creator.userId } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'user.reactivated', entityId: creator.userId } })).toBe(1);
  });

  it('refuses self-suspension and enforces the users.manage permission', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER, { fullName: 'Riley Reviewer' });

    expect((await reviewer.client.get('/api/staff/users')).status).toBe(403);
    expect((await reviewer.client.patch(`/api/staff/users/${admin.userId}/status`, { status: 'SUSPENDED' })).status).toBe(403);

    const self = await admin.client.patch(`/api/staff/users/${admin.userId}/status`, { status: 'SUSPENDED' });
    expect(self.status).toBe(409);
    expect(self.body.error.code).toBe('SELF_STATUS_CHANGE');
  });

  it('suspends for a set period with an email, and supports appeals that staff can approve', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const creator = await registerAndVerify(app, { fullName: 'Tara Timed' });
    const until = new Date(Date.now() + 3 * 86_400_000);

    const suspended = await admin.client.patch(`/api/staff/users/${creator.userId}/status`, {
      status: 'SUSPENDED',
      reason: 'Spam links sent in messages',
      permanent: false,
      suspendedUntil: until.toISOString(),
    });
    expect(suspended.status).toBe(200);

    const mail = await latestEmailTo(creator.email, 'account_suspension');
    expect(mail).toBeTruthy();
    expect(mail!.text).toContain('Spam links sent in messages');
    expect(mail!.text).toMatch(/Until/);
    expect(mail!.text).toContain('/appeal-suspension');

    const suspension = await prisma.accountSuspension.findFirstOrThrow({ where: { userId: creator.userId, liftedAt: null } });
    expect(suspension.permanent).toBe(false);
    expect(suspension.suspendedUntil?.getTime()).toBe(until.getTime());

    // The suspended person appeals without signing in.
    const appeal = await creator.client.post('/api/suspension-appeals', {
      email: creator.email,
      message: 'I did not send those links; my account may have been compromised.',
    });
    expect(appeal.status).toBe(201);
    expect(appeal.body.ok).toBe(true);
    expect((await prisma.accountSuspension.findUniqueOrThrow({ where: { id: suspension.id } })).appealStatus).toBe('PENDING');
    // Unknown addresses receive exactly the same response.
    const unknown = await creator.client.post('/api/suspension-appeals', { email: 'nobody@example.com', message: 'Please review this appeal request.' });
    expect(unknown.status).toBe(201);
    expect(unknown.body).toEqual(appeal.body);

    // Staff review queue and approval.
    const queue = await admin.client.get('/api/staff/suspensions?appealStatus=PENDING');
    expect(queue.status).toBe(200);
    expect(queue.body.items[0]).toMatchObject({ id: suspension.id, user: { email: creator.email } });
    const approved = await admin.client.post(`/api/staff/suspensions/${suspension.id}/review`, {
      decision: 'APPROVE',
      note: 'Account appeared compromised; access restored.',
    });
    expect(approved.status).toBe(200);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: creator.userId } });
    expect(after.status).toBe('ACTIVE');
    expect(after.suspendedUntil).toBeNull();
    const decisionMail = await latestEmailTo(creator.email, 'account_suspension_appeal');
    expect(decisionMail!.text).toMatch(/reactivated/i);
    expect((await creator.client.post('/api/auth/login', { email: creator.email, password: creator.password })).status).toBe(200);
  });

  it('ends a temporary suspension automatically when the period elapses', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const creator = await registerAndVerify(app, { fullName: 'Otto Expiry' });
    const until = new Date(Date.now() + 86_400_000);
    expect((await admin.client.patch(`/api/staff/users/${creator.userId}/status`, {
      status: 'SUSPENDED',
      reason: 'Cooling-off period',
      permanent: false,
      suspendedUntil: until.toISOString(),
    })).status).toBe(200);
    expect((await creator.client.post('/api/auth/login', { email: creator.email, password: creator.password })).status).toBe(403);

    // Simulate the period passing.
    await prisma.user.update({ where: { id: creator.userId }, data: { suspendedUntil: new Date(Date.now() - 60_000) } });
    const login = await creator.client.post('/api/auth/login', { email: creator.email, password: creator.password });
    expect(login.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: creator.userId } })).status).toBe('ACTIVE');
    expect(await prisma.auditLog.count({ where: { action: 'user.suspension_expired', entityId: creator.userId } })).toBe(1);
  });

  it('validates suspension input and keeps denied appeals suspended', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR, { fullName: 'Avery Admin' });
    const creator = await registerAndVerify(app, { fullName: 'Dee Denied' });

    expect((await admin.client.patch(`/api/staff/users/${creator.userId}/status`, { status: 'SUSPENDED', reason: 'x' })).status).toBe(422);
    expect((await admin.client.patch(`/api/staff/users/${creator.userId}/status`, { status: 'SUSPENDED', reason: 'Repeated abuse', permanent: false })).status).toBe(422);
    expect((await admin.client.patch(`/api/staff/users/${creator.userId}/status`, { status: 'SUSPENDED', reason: 'Repeated abuse', permanent: false, suspendedUntil: new Date(Date.now() - 60_000).toISOString() })).status).toBe(422);

    expect((await admin.client.patch(`/api/staff/users/${creator.userId}/status`, { status: 'SUSPENDED', reason: 'Repeated abuse', permanent: false, suspendedUntil: new Date(Date.now() + 86_400_000).toISOString() })).status).toBe(200);
    const suspension = await prisma.accountSuspension.findFirstOrThrow({ where: { userId: creator.userId, liftedAt: null } });
    await creator.client.post('/api/suspension-appeals', { email: creator.email, message: 'I would like another chance, this was a mistake.' });
    expect((await admin.client.post(`/api/staff/suspensions/${suspension.id}/review`, { decision: 'DENY', note: 'Pattern of abuse confirmed.' })).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: creator.userId } })).status).toBe('SUSPENDED');
    expect((await prisma.accountSuspension.findUniqueOrThrow({ where: { id: suspension.id } })).appealStatus).toBe('DENIED');
    // An appeal can only be reviewed once.
    expect((await admin.client.post(`/api/staff/suspensions/${suspension.id}/review`, { decision: 'APPROVE' })).status).toBe(409);
  });
});
