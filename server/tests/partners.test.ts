import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import {
  PARTNER_PAYLOAD,
  createApprovedCreator,
  createStaff,
  createVerifiedPartner,
  ensureBaseData,
  newApp,
  PNG_BYTES,
  prisma,
  registerAndVerify,
  resetDb,
  verificationPayload,
} from './helpers.js';
import { ROLE_KEYS } from '../src/domain/constants.js';

let app: ReturnType<typeof newApp>;

beforeAll(async () => {
  app = newApp();
  await ensureBaseData();
});

beforeEach(async () => {
  await resetDb();
});

describe('Casino partner management', () => {
  it('creates a partner prospect (defaulting to PROSPECT, never auto-classified as licensed) and validates input', async () => {
    const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER);

    const bad = await pm.client.post('/api/staff/partners', { ...PARTNER_PAYLOAD, website: 'not-a-url', contactEmail: 'nope' });
    expect(bad.status).toBe(422);
    expect(bad.body.error.fields.website).toBeTruthy();
    expect(bad.body.error.fields.contactEmail).toBeTruthy();

    const badCountry = await pm.client.post('/api/staff/partners', { ...PARTNER_PAYLOAD, operatingJurisdictions: ['ZZ'] });
    expect(badCountry.status).toBe(422);

    const created = await pm.client.post('/api/staff/partners', PARTNER_PAYLOAD);
    expect(created.status).toBe(201);
    expect(created.body.id).toBeTruthy();

    const detail = await pm.client.get(`/api/staff/partners/${created.body.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.partner.status).toBe('PROSPECT');
    expect(detail.body.partner.verifiedAt).toBeNull();
    expect(detail.body.verificationState).toBe('NONE');
    expect(detail.body.activeVerification).toBeNull();
    expect(detail.body.partner.operatingJurisdictions).toEqual(['GB', 'US']);
    expect(detail.body.partner.preferredCreatorCategories).toEqual(['Gaming & Esports']);
    expect(detail.body.verifications).toEqual([]);

    // Audit trail records creation
    const auditRow = await prisma.auditLog.findFirst({ where: { action: 'partner.created', entityId: created.body.id } });
    expect(auditRow).toBeTruthy();

    // Editing partner fields works and is audited
    const patch = await pm.client.patch(`/api/staff/partners/${created.body.id}`, { partnershipRequirements: 'Updated requirements', preferredCreatorCategories: ['Gaming & Esports', 'Sports'] });
    expect(patch.status).toBe(200);
    const after = await pm.client.get(`/api/staff/partners/${created.body.id}`);
    expect(after.body.partner.partnershipRequirements).toBe('Updated requirements');
    expect(after.body.partner.preferredCreatorCategories).toEqual(['Gaming & Esports', 'Sports']);
    expect(await prisma.auditLog.count({ where: { action: 'partner.updated', entityId: created.body.id } })).toBe(1);
  });

  it('refuses to mark a partner Verified or Active without a current licence verification', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR);
    const created = await admin.client.post('/api/staff/partners', PARTNER_PAYLOAD);
    const id = created.body.id as string;

    for (const status of ['VERIFIED', 'ACTIVE_PARTNER']) {
      const res = await admin.client.post(`/api/staff/partners/${id}/status`, { status, note: 'Trying to skip verification' });
      expect(res.status).toBe(422);
      expect(res.body.error.fields.status).toBeTruthy();
    }
    const row = await prisma.casinoPartner.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('PROSPECT');

    // Other statuses can be set without verification
    const contacted = await admin.client.post(`/api/staff/partners/${id}/status`, { status: 'CONTACTED' });
    expect(contacted.status).toBe(200);
    const same = await admin.client.post(`/api/staff/partners/${id}/status`, { status: 'CONTACTED' });
    expect(same.status).toBe(409);
    const inactive = await admin.client.post(`/api/staff/partners/${id}/status`, { status: 'INACTIVE', note: 'Went quiet' });
    expect(inactive.status).toBe(200);
  });

  it('enforces who can manage vs verify partners (RBAC)', async () => {
    const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER);
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR);
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);

    const created = await pm.client.post('/api/staff/partners', PARTNER_PAYLOAD);
    expect(created.status).toBe(201);
    const id = created.body.id as string;

    // Reviewer has no partner permissions at all
    expect((await reviewer.client.get('/api/staff/partners')).status).toBe(403);
    expect((await reviewer.client.post('/api/staff/partners', PARTNER_PAYLOAD)).status).toBe(403);

    // PM can manage the partner record but cannot record or revoke licence verification
    const pmVerify = await pm.client.post(`/api/staff/partners/${id}/verifications`, verificationPayload());
    expect(pmVerify.status).toBe(403);
    expect(pmVerify.body.error.code).toBe('MISSING_PERMISSION');

    // Admin records the verification
    const verified = await admin.client.post(`/api/staff/partners/${id}/verifications`, verificationPayload());
    expect(verified.status).toBe(201);
    const verificationId = verified.body.verification.id as string;

    // PM cannot revoke verification
    const pmRevoke = await pm.client.post(`/api/staff/partners/${id}/verifications/${verificationId}/revoke`, { reason: 'Not allowed' });
    expect(pmRevoke.status).toBe(403);

    // PM can use the recorded verification to move the partner to ACTIVE_PARTNER
    const active = await pm.client.post(`/api/staff/partners/${id}/status`, { status: 'ACTIVE_PARTNER', note: 'Ready for campaigns' });
    expect(active.status).toBe(200);
  });

  it('validates verification evidence fields and rejects unsupported/restricted jurisdictions', async () => {
    const admin = await createStaff(app, ROLE_KEYS.SUPER_ADMIN);
    const created = await admin.client.post('/api/staff/partners', PARTNER_PAYLOAD);
    const id = created.body.id as string;
    const url = `/api/staff/partners/${id}/verifications`;

    const noConfirm = await admin.client.post(url, verificationPayload({ confirmChecked: false }));
    expect(noConfirm.status).toBe(422);
    expect(noConfirm.body.error.fields.confirmChecked).toBeTruthy();

    const noSources = await admin.client.post(url, verificationPayload({ sourceUrls: [] }));
    expect(noSources.status).toBe(422);
    expect(noSources.body.error.fields.sourceUrls).toBeTruthy();

    const shortEvidence = await admin.client.post(url, verificationPayload({ evidenceSummary: 'Checked it.' }));
    expect(shortEvidence.status).toBe(422);
    expect(shortEvidence.body.error.fields.evidenceSummary).toBeTruthy();

    const noJurisdictions = await admin.client.post(url, verificationPayload({ permittedJurisdictions: [] }));
    expect(noJurisdictions.status).toBe(422);

    // Restricted jurisdictions are blocked by policy (fail closed)
    for (const restricted of ['KP', 'IR', 'SY', 'CU', 'RU', 'BY']) {
      const res = await admin.client.post(url, verificationPayload({ permittedJurisdictions: ['GB', restricted] }));
      expect(res.status, `${restricted} should be rejected`).toBe(422);
      expect(res.body.error.fields.permittedJurisdictions).toBeTruthy();
    }

    // Unknown / invalid country codes are rejected
    const bogus = await admin.client.post(url, verificationPayload({ permittedJurisdictions: ['ZZ'] }));
    expect(bogus.status).toBe(422);

    // Dates: future verification date, expiry before verification, already expired
    const now = Date.now();
    const future = await admin.client.post(url, verificationPayload({ verifiedAt: new Date(now + 5 * 24 * 60 * 60 * 1000).toISOString() }));
    expect(future.status).toBe(422);
    const inverted = await admin.client.post(
      url,
      verificationPayload({
        verifiedAt: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
        expiresAt: new Date(now - 48 * 60 * 60 * 1000).toISOString(),
      }),
    );
    expect(inverted.status).toBe(422);
    const expired = await admin.client.post(
      url,
      verificationPayload({
        verifiedAt: new Date(now - 60 * 24 * 60 * 60 * 1000).toISOString(),
        expiresAt: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
      }),
    );
    expect(expired.status).toBe(422);

    expect(await prisma.partnerVerification.count()).toBe(0);

    // Non-authoritative-looking URL schemes are rejected
    const badUrl = await admin.client.post(url, verificationPayload({ sourceUrls: ['javascript:alert(1)'] }));
    expect(badUrl.status).toBe(422);

    // A valid record succeeds and the partner detail reflects it
    const ok = await admin.client.post(url, verificationPayload({ permittedJurisdictions: ['GB', 'US', 'DE'] }));
    expect(ok.status).toBe(201);
    expect(ok.body.verification.status).toBe('VALID');
    expect(ok.body.verification.permittedJurisdictions).toEqual(['GB', 'US', 'DE']);

    const detail = await admin.client.get(`/api/staff/partners/${id}`);
    expect(detail.body.verificationState).toBe('VERIFIED');
    expect(detail.body.activeVerification.authority).toBe('UK Gambling Commission');
    expect(detail.body.jurisdictionInfo.permitted.map((j: { code: string }) => j.code)).toEqual(['GB', 'US', 'DE']);
    expect(detail.body.partner.verifiedAt).not.toBeNull();
    // Recording verification alone never changes the partner's status automatically
    expect(detail.body.partner.status).toBe('PROSPECT');
  });

  it('blocks promotion after a verification is revoked and surfaces the state change', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR);
    const created = await admin.client.post('/api/staff/partners', PARTNER_PAYLOAD);
    const id = created.body.id as string;
    const verification = await admin.client.post(`/api/staff/partners/${id}/verifications`, verificationPayload());
    const verificationId = verification.body.verification.id as string;
    expect((await admin.client.post(`/api/staff/partners/${id}/status`, { status: 'VERIFIED' })).status).toBe(200);

    const shortReason = await admin.client.post(`/api/staff/partners/${id}/verifications/${verificationId}/revoke`, { reason: 'x' });
    expect(shortReason.status).toBe(422);

    const revoked = await admin.client.post(`/api/staff/partners/${id}/verifications/${verificationId}/revoke`, {
      reason: 'Licence suspended by regulator pending review.',
    });
    expect(revoked.status).toBe(200);

    const again = await admin.client.post(`/api/staff/partners/${id}/verifications/${verificationId}/revoke`, { reason: 'Duplicate revoke attempt.' });
    expect(again.status).toBe(409);

    const detail = await admin.client.get(`/api/staff/partners/${id}`);
    expect(detail.body.verificationState).toBe('REVOKED');
    expect(detail.body.activeVerification).toBeNull();
    expect(detail.body.verifications[0].revocationReason).toMatch(/suspended/);

    // Re-marking VERIFIED requires a new current verification
    const reverify = await admin.client.post(`/api/staff/partners/${id}/status`, { status: 'PROSPECT' });
    expect(reverify.status).toBe(200);
    const blocked = await admin.client.post(`/api/staff/partners/${id}/status`, { status: 'VERIFIED' });
    expect(blocked.status).toBe(422);

    // A replacement verification restores the ability to verify the partner
    const replacement = await admin.client.post(`/api/staff/partners/${id}/verifications`, verificationPayload({ licenseNumber: 'UKGC-67890', notes: 'Replacement after review' }));
    expect(replacement.status).toBe(201);
    const restored = await admin.client.post(`/api/staff/partners/${id}/status`, { status: 'VERIFIED' });
    expect(restored.status).toBe(200);
  });

  it('treats expired verification as not verified (expiry enforced live)', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR);
    const created = await admin.client.post('/api/staff/partners', PARTNER_PAYLOAD);
    const id = created.body.id as string;
    const verification = await admin.client.post(`/api/staff/partners/${id}/verifications`, verificationPayload());
    expect((await admin.client.post(`/api/staff/partners/${id}/status`, { status: 'VERIFIED' })).status).toBe(200);

    // Simulate time passing beyond the expiry date
    await prisma.partnerVerification.update({ where: { id: verification.body.verification.id }, data: { expiresAt: new Date(Date.now() - 60_000) } });

    const detail = await admin.client.get(`/api/staff/partners/${id}`);
    expect(detail.body.verificationState).toBe('EXPIRED');
    expect(detail.body.activeVerification).toBeNull();

    // Dashboard raises a partner alert for the stale "VERIFIED" partner
    const dash = await admin.client.get('/api/staff/dashboard');
    expect(dash.body.partnerAlerts.some((a: { id: string; issue: string }) => a.id === id && a.issue === 'EXPIRED')).toBe(true);
    expect(dash.body.kpis.verifiedPartners).toBe(0);

    // Trying to promote to ACTIVE_PARTNER with the expired verification fails
    const active = await admin.client.post(`/api/staff/partners/${id}/status`, { status: 'ACTIVE_PARTNER' });
    expect(active.status).toBe(422);
  });

  it('logs contact history, auto-advances a Prospect to Contacted, and stores private evidence files', async () => {
    const pm = await createStaff(app, ROLE_KEYS.PARTNERSHIP_MANAGER);
    const created = await pm.client.post('/api/staff/partners', PARTNER_PAYLOAD);
    const id = created.body.id as string;

    const future = await pm.client.post(`/api/staff/partners/${id}/contacts`, {
      contactDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
      channel: 'EMAIL',
      summary: 'Future contact',
    });
    expect(future.status).toBe(422);

    const logged = await pm.client.post(`/api/staff/partners/${id}/contacts`, {
      contactDate: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      channel: 'EMAIL',
      summary: 'Introduced BackerBridge and shared creator network overview.',
      outcome: 'Interested — follow up next week.',
    });
    expect(logged.status).toBe(201);
    expect(logged.body.contact.staff.id).toBe(pm.userId);

    const detail = await pm.client.get(`/api/staff/partners/${id}`);
    expect(detail.body.partner.status).toBe('CONTACTED');
    expect(detail.body.contactLogs.length).toBe(1);
    expect(detail.body.contactLogs[0].summary).toMatch(/Introduced BackerBridge/);

    // Evidence upload (PDF/PNG only, magic-byte checked) is stored staff-only
    const upload = await pm.client.upload(`/api/staff/partners/${id}/files`, PNG_BYTES, 'licence-register.png', { category: 'PARTNER_EVIDENCE' }, 'image/png');
    expect(upload.status).toBe(201);
    expect(upload.body.document.visibility).toBe('STAFF_ONLY');
    const docId = upload.body.document.id as string;

    // A creator cannot download partner evidence
    const creator = await registerAndVerify(app);
    const creatorDownload = await creator.client.get(`/api/files/${docId}/download`);
    expect(creatorDownload.status).toBe(404);
    // Staff with partners.view can
    const reviewer = await createStaff(app, ROLE_KEYS.APPLICATION_REVIEWER);
    expect((await reviewer.client.get(`/api/files/${docId}/download`)).status).toBe(403);
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR);
    expect((await admin.client.get(`/api/files/${docId}/download`)).status).toBe(200);
  });

  it('lists partners with search and filters, and never exposes partners to creators', async () => {
    const admin = await createStaff(app, ROLE_KEYS.ADMINISTRATOR);
    await createVerifiedPartner(admin, { name: 'Northstar Casino' });
    const pending = await admin.client.post('/api/staff/partners', { ...PARTNER_PAYLOAD, name: 'Lumen Play', contactEmail: 'hello@lumen.example', website: 'https://lumen.example' });

    const all = await admin.client.get('/api/staff/partners');
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(2);

    const valid = await admin.client.get('/api/staff/partners?verified=valid');
    expect(valid.body.total).toBe(1);
    expect(valid.body.items[0].name).toBe('Northstar Casino');
    expect(valid.body.items[0].verification).toBe('VERIFIED');

    const none = await admin.client.get('/api/staff/partners?verified=none');
    expect(none.body.total).toBe(1);
    expect(none.body.items[0].id).toBe(pending.body.id);

    const search = await admin.client.get('/api/staff/partners?q=lumen');
    expect(search.body.total).toBe(1);

    const byJurisdiction = await admin.client.get('/api/staff/partners?jurisdiction=GB');
    expect(byJurisdiction.body.total).toBe(2);

    // Creators are forbidden from partner endpoints
    const creator = await createApprovedCreator(app, admin);
    expect((await creator.client.get('/api/staff/partners')).status).toBe(403);
    expect((await creator.client.get('/api/staff/partners?q=northstar')).status).toBe(403);
  });
});
