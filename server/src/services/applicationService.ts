import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/db.js';
import type { Db } from '../lib/db.js';
import { conflict, forbidden, notFound, unprocessable } from '../lib/errors.js';
import { applicationReference } from '../lib/crypto.js';
import { ageFromDob, parseJson } from '../lib/helpers.js';
import {
  APPLICATION_STATUS_LABELS,
  EDITABLE_APPLICATION_STATUSES,
  ROLE_KEYS,
  type ApplicationStatus,
} from '../domain/constants.js';
import {
  applicationDataToRows,
  emptyApplicationData,
  sanitizeDraft,
  sanitizePlatforms,
  validateApplicationForSubmit,
  type ApplicationData,
  type PlatformEntry,
} from '../domain/application.js';
import { audit } from '../lib/audit.js';
import { notifyStaffByPermission, notifyUser } from '../lib/notify.js';
import { getJurisdictionRule } from './compliance.js';
import { autoAssignApplication } from './assignmentService.js';
import { config } from '../config.js';

export const applicationInclude = {
  responses: true,
  socialAccounts: true,
  documents: { orderBy: { createdAt: 'asc' } },
  statusHistory: { orderBy: { createdAt: 'asc' }, include: { changedBy: { select: { fullName: true } } } },
} satisfies Prisma.ApplicationInclude;

export type LoadedApplication = Prisma.ApplicationGetPayload<{ include: typeof applicationInclude }>;

export async function findCreatorApplication(profileId: string, db: Db = prisma): Promise<LoadedApplication | null> {
  return db.application.findFirst({
    where: { creatorProfileId: profileId },
    orderBy: { createdAt: 'desc' },
    include: applicationInclude,
  });
}

/** Build wizard data from stored draft rows (platforms live in a response row until submission). */
export function draftDataFromApplication(app: LoadedApplication | null, prefill: Partial<ApplicationData['personal']> = {}): ApplicationData {
  const base = emptyApplicationData();
  if (!app) {
    base.personal = { ...base.personal, ...prefill };
    return base;
  }
  const raw: Record<string, unknown> = {};
  let draftPlatforms: PlatformEntry[] | null = null;
  for (const row of app.responses) {
    if (row.section === 'platforms' && row.field === 'items') {
      draftPlatforms = sanitizePlatforms(parseJson<unknown>(row.value, []));
      continue;
    }
    const section = (raw[row.section] as Record<string, unknown>) ?? {};
    section[row.field] = parseJson<unknown>(row.value, null);
    raw[row.section] = section;
  }
  if (app.socialAccounts.length > 0 && app.lastSubmittedAt) {
    raw.platforms = app.socialAccounts.map((p) => ({
      platform: p.platform,
      profileUrl: p.profileUrl,
      username: p.username,
      followers: p.followers,
      avgViews: p.avgViews,
      avgLiveViewers: p.avgLiveViewers,
      postingFrequency: p.postingFrequency,
      contentCategory: p.contentCategory,
    }));
  } else {
    raw.platforms = draftPlatforms ?? [];
  }
  const data = sanitizeDraft(raw);
  data.personal = { ...data.personal, ...prefill, email: prefill.email ?? data.personal.email, country: prefill.country ?? data.personal.country };
  return data;
}

export interface SaveDraftResult {
  application: LoadedApplication;
  data: ApplicationData;
}

/** Persist a draft (creates the application record if needed). Works for DRAFT and ADDITIONAL_INFO_REQUIRED. */
export async function saveDraft(
  opts: { userId: string; profileId: string; email: string; country: string; input: unknown; currentStep?: number },
  db: Db = prisma,
): Promise<SaveDraftResult> {
  const data = sanitizeDraft(opts.input);
  // Account-controlled fields cannot be overridden by the wizard payload.
  data.personal.email = opts.email;
  data.personal.country = opts.country;

  let app = await db.application.findFirst({ where: { creatorProfileId: opts.profileId }, orderBy: { createdAt: 'desc' } });
  if (!app) {
    app = await db.application.create({
      data: { creatorProfileId: opts.profileId, status: 'DRAFT', currentStep: clampStep(opts.currentStep) },
    });
  }
  if (!EDITABLE_APPLICATION_STATUSES.includes(app.status)) {
    throw conflict('This application has already been submitted and can no longer be edited.', 'APPLICATION_LOCKED');
  }

  const rows = applicationDataToRows(data);
  rows.push({ section: 'platforms', field: 'items', value: JSON.stringify(data.platforms) });

  await prisma.$transaction(async (tx) => {
    await tx.applicationResponse.deleteMany({ where: { applicationId: app!.id } });
    await tx.applicationResponse.createMany({
      data: rows.map((r) => ({ applicationId: app!.id, section: r.section, field: r.field, value: r.value })),
    });
    await tx.application.update({
      where: { id: app!.id },
      data: { currentStep: clampStep(opts.currentStep), updatedAt: new Date() },
    });
  });

  const fresh = await db.application.findUniqueOrThrow({ where: { id: app.id }, include: applicationInclude });
  return { application: fresh, data };
}

function clampStep(step: number | undefined): number {
  const n = Number(step);
  if (!Number.isFinite(n)) return 1;
  return Math.min(6, Math.max(1, Math.floor(n)));
}

async function uniqueReference(db: Db): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const ref = applicationReference();
    const existing = await db.application.findUnique({ where: { reference: ref }, select: { id: true } });
    if (!existing) return ref;
  }
  throw new Error('Unable to allocate application reference');
}

export interface SubmitResult {
  application: LoadedApplication;
  reference: string;
  resubmission: boolean;
}

/** Validate and submit (or resubmit after an information request) the creator's application. */
export async function submitApplication(
  opts: { userId: string; profileId: string; email: string; country: string; input: unknown; currentStep?: number; req?: import('express').Request },
  db: Db = prisma,
): Promise<SubmitResult> {
  const data = sanitizeDraft(opts.input);
  data.personal.email = opts.email;
  data.personal.country = opts.country;

  const existing = await db.application.findFirst({ where: { creatorProfileId: opts.profileId }, orderBy: { createdAt: 'desc' } });
  if (existing && !EDITABLE_APPLICATION_STATUSES.includes(existing.status)) {
    throw conflict('This application has already been submitted. You can track its status from your dashboard.', 'ALREADY_SUBMITTED');
  }

  const errors = validateApplicationForSubmit(data, { email: opts.email, country: opts.country });

  // Compliance context checks (age + jurisdiction policy evaluated at submission time)
  const profile = await db.creatorProfile.findUnique({ where: { id: opts.profileId } });
  if (!profile) throw notFound('Creator profile not found.');
  const rule = await getJurisdictionRule(opts.country, db);
  const age = ageFromDob(profile.dateOfBirth);
  if (age < rule.minCreatorAge) {
    errors['personal.ageConfirmed'] = `You must be at least ${rule.minCreatorAge} years old for ${rule.name}.`;
  }
  if (!rule.creatorAllowed) {
    errors['personal.country'] = `Creator participation from ${rule.name} is not currently permitted under our eligibility policy.`;
  }
  if (Object.keys(errors).length > 0) {
    throw unprocessable('Please complete the highlighted fields before submitting your application.', errors, 'APPLICATION_INCOMPLETE');
  }

  const now = new Date();
  const resubmission = !!existing?.lastSubmittedAt;
  const reference = existing?.reference ?? (await uniqueReference(db));
  const rows = applicationDataToRows(data);

  const application = await prisma.$transaction(async (tx) => {
    let appId = existing?.id;
    if (!appId) {
      const created = await tx.application.create({
        data: {
          creatorProfileId: opts.profileId,
          status: 'PENDING_REVIEW',
          reference,
          revision: 1,
          currentStep: 6,
          submittedAt: now,
          lastSubmittedAt: now,
        },
      });
      appId = created.id;
    } else {
      await tx.application.update({
        where: { id: appId },
        data: {
          status: 'PENDING_REVIEW',
          reference,
          revision: { increment: resubmission ? 1 : 0 },
          currentStep: 6,
          submittedAt: existing!.submittedAt ?? now,
          lastSubmittedAt: now,
          decisionAt: null,
          decidedById: null,
          statusNote: null,
        },
      });
    }

    // Persist all responses & platform rows (authoritative snapshot at submission)
    await tx.applicationResponse.deleteMany({ where: { applicationId: appId } });
    await tx.applicationResponse.createMany({
      data: rows.map((r) => ({ applicationId: appId!, section: r.section, field: r.field, value: r.value })),
    });
    await tx.socialAccount.deleteMany({ where: { applicationId: appId } });
    for (const p of data.platforms) {
      await tx.socialAccount.create({
        data: {
          applicationId: appId,
          platform: p.platform,
          profileUrl: p.profileUrl,
          username: p.username,
          followers: p.followers ?? 0,
          avgViews: p.avgViews ?? 0,
          avgLiveViewers: p.avgLiveViewers,
          postingFrequency: p.postingFrequency,
          contentCategory: p.contentCategory,
        },
      });
    }
    await tx.applicationStatusHistory.create({
      data: {
        applicationId: appId,
        fromStatus: existing?.status ?? null,
        toStatus: 'PENDING_REVIEW',
        changedById: opts.userId,
        note: resubmission
          ? 'Additional information received — application resubmitted for review.'
          : 'Application submitted and received.',
        visibleToCreator: true,
      },
    });
    // Keep the creator profile's preferred name/country/timezone in sync with the submitted info.
    await tx.creatorProfile.update({
      where: { id: opts.profileId },
      data: {
        preferredName: data.personal.preferredName || profile.preferredName,
        timezone: data.personal.timezone || profile.timezone,
        contactMethod: data.personal.contactMethod,
      },
    });
    return tx.application.findUniqueOrThrow({ where: { id: appId }, include: applicationInclude });
  });

  await audit(
    {
      actorId: opts.userId,
      actorRole: ROLE_KEYS.CREATOR,
      action: resubmission ? 'application.resubmitted' : 'application.submitted',
      entityType: 'Application',
      entityId: application.id,
      metadata: { reference, revision: application.revision },
      req: opts.req,
    },
    db,
  );

  // Notify creator (in-app + email)
  await notifyUser(
    {
      userId: opts.userId,
      type: 'APPLICATION_STATUS',
      title: resubmission ? 'Application resubmitted' : 'Application received',
      body: resubmission
        ? `Your updated application ${reference} has been resubmitted and is pending review.`
        : `We've received your application ${reference}. Our team will review it and keep you updated.`,
      link: '/app/application',
      email: {
        subject: resubmission ? `Application ${reference} resubmitted` : `Application ${reference} received`,
        category: 'application',
        heading: resubmission ? 'Your application has been resubmitted' : 'We’ve received your application',
        paragraphs: [
          resubmission
            ? 'Thank you for providing the requested information. Your updated application is now back with our review team.'
            : 'Thank you for applying to BackerBridge. Your application has been securely received and is now pending review by our team.',
          'Approval confirms eligibility to be considered for suitable sponsorship opportunities — it is not a guarantee of sponsorship.',
          'You can follow progress, read messages and respond to information requests from your BackerBridge dashboard.',
        ],
        panel: { label: 'Application reference', lines: [reference] },
        cta: { label: 'Track Your Application', url: `${process.env.APP_URL ?? 'http://localhost:5173'}/app/application` },
      },
    },
    db,
  );

  // Notify authorised staff
  await notifyStaffByPermission(
    'applications.review',
    {
      type: 'APPLICATION_SUBMITTED',
      title: resubmission ? `Application ${reference} resubmitted` : `New application ${reference}`,
      body: `${application.creatorProfileId ? data.personal.legalName || 'A creator' : 'A creator'} ${resubmission ? 'resubmitted updated information' : 'submitted a new application'} for review.`,
      link: `/staff/applications/${application.id}`,
    },
    { excludeUserId: opts.userId, db },
  );

  // Auto-assign a primary staff owner by workload (round-robin tie-break).
  if (config.autoAssignApplications) {
    await autoAssignApplication({ id: application.id, reference }, { assignedById: opts.userId, db });
  }

  return { application, reference, resubmission };
}

/** Application statuses from which the creator's summary timeline is visible. */
export function creatorTimeline(app: LoadedApplication) {
  return app.statusHistory
    .filter((h) => h.visibleToCreator)
    .map((h) => ({
      id: h.id,
      fromStatus: h.fromStatus,
      fromLabel: h.fromStatus ? (APPLICATION_STATUS_LABELS[h.fromStatus as ApplicationStatus] ?? h.fromStatus) : null,
      toStatus: h.toStatus,
      statusLabel: APPLICATION_STATUS_LABELS[h.toStatus as ApplicationStatus] ?? h.toStatus,
      note: h.note,
      staffName: h.changedBy?.fullName ?? null,
      createdAt: h.createdAt,
    }));
}

export function requireEditable(app: LoadedApplication): void {
  if (!EDITABLE_APPLICATION_STATUSES.includes(app.status)) {
    throw forbidden('This application can no longer be edited.', 'APPLICATION_LOCKED');
  }
}
