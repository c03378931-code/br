import { prisma } from '../lib/db.js';
import { conflict, notFound, unprocessable } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { appLink, sendTemplate } from '../lib/mailer.js';
import { notifyStaffByPermission } from '../lib/notify.js';
import { excerpt } from './messageService.js';

function formatUntil(date: Date): string {
  return `${new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(date)} UTC`;
}

/** Lazily end a temporary suspension whose time has passed. Returns true when it was lifted. */
export async function liftExpiredSuspension(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { status: true, suspendedUntil: true } });
  if (!user || user.status !== 'SUSPENDED' || !user.suspendedUntil || user.suspendedUntil.getTime() > Date.now()) return false;
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { status: 'ACTIVE', suspendedUntil: null } }),
    prisma.accountSuspension.updateMany({ where: { userId, liftedAt: null }, data: { liftedAt: now } }),
  ]);
  await audit({ action: 'user.suspension_expired', entityType: 'User', entityId: userId });
  return true;
}

/** Suspend an account permanently or until a date, revoking all access and emailing the person. */
export async function suspendAccount(
  targetId: string,
  input: { reason: string; permanent: boolean; suspendedUntil?: Date | null },
  actorId: string,
) {
  const now = new Date();
  if (!input.permanent && (!input.suspendedUntil || input.suspendedUntil.getTime() <= now.getTime())) {
    throw unprocessable('Choose a future date for a temporary suspension, or make it permanent.', { suspendedUntil: 'Choose a future date.' });
  }
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, fullName: true, email: true } });
  if (!target) throw notFound('Account not found.');
  const until = input.permanent ? null : input.suspendedUntil!;

  const suspension = await prisma.$transaction(async (tx) => {
    await tx.accountSuspension.updateMany({ where: { userId: targetId, liftedAt: null }, data: { liftedAt: now, liftedById: actorId } });
    await tx.user.update({
      where: { id: targetId },
      data: { status: 'SUSPENDED', suspendedUntil: until, failedLoginAttempts: 0, lockedUntil: null },
    });
    await tx.session.deleteMany({ where: { userId: targetId } });
    await tx.mfaChallenge.deleteMany({ where: { userId: targetId } });
    return tx.accountSuspension.create({
      data: { userId: targetId, reason: input.reason, permanent: input.permanent, suspendedUntil: until, suspendedById: actorId },
    });
  });

  await sendTemplate(target.email, 'account_suspension', 'Your BackerBridge account has been suspended', {
    heading: 'Your account has been suspended',
    paragraphs: [
      input.permanent
        ? 'Your BackerBridge account has been permanently suspended.'
        : `Your BackerBridge account has been suspended until ${formatUntil(until!)}.`,
      `Reason: ${input.reason}`,
      'All active sessions have been signed out. If you believe this is a mistake, you can appeal the decision using the button below.',
    ],
    panel: {
      label: 'Suspension details',
      lines: [input.permanent ? 'Duration: Permanent' : `Duration: Until ${formatUntil(until!)}`, `Account: ${target.email}`],
    },
    cta: { label: 'Appeal Suspension', url: appLink('/appeal-suspension') },
    footnote: 'BackerBridge will never ask for your password by email.',
  });
  return suspension;
}

/** Lift the open suspension for an account (manual reactivation or an approved appeal). */
export async function liftSuspension(userId: string, actorId: string | null) {
  const open = await prisma.accountSuspension.findFirst({ where: { userId, liftedAt: null }, orderBy: { createdAt: 'desc' } });
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { status: 'ACTIVE', suspendedUntil: null } }),
    ...(open ? [prisma.accountSuspension.update({ where: { id: open.id }, data: { liftedAt: now, liftedById: actorId } })] : []),
  ]);
  return open;
}

/**
 * Public appeal submission. Always resolves the same way so the endpoint
 * cannot be used to discover which email addresses have suspended accounts.
 */
export async function submitSuspensionAppeal(email: string, message: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    include: { suspensions: { where: { liftedAt: null }, orderBy: { createdAt: 'desc' }, take: 1 } },
  });
  if (!user) return;
  if (user.status === 'SUSPENDED' && user.suspendedUntil && user.suspendedUntil.getTime() <= Date.now()) {
    await liftExpiredSuspension(user.id);
    return;
  }
  const suspension = user.suspensions[0];
  if (user.status !== 'SUSPENDED' || !suspension || suspension.appealStatus === 'PENDING') return;

  await prisma.accountSuspension.update({
    where: { id: suspension.id },
    data: { appealStatus: 'PENDING', appealMessage: message, appealCreatedAt: new Date() },
  });
  await notifyStaffByPermission('users.manage', {
    type: 'SUSPENSION_APPEAL',
    title: `Suspension appeal from ${user.fullName}`,
    body: excerpt(message, 160),
    link: '/staff/users',
  });
}

export async function reviewSuspensionAppeal(
  suspensionId: string,
  decision: 'APPROVE' | 'DENY',
  note: string,
  actorId: string,
) {
  const suspension = await prisma.accountSuspension.findUnique({
    where: { id: suspensionId },
    include: { user: { select: { id: true, email: true, fullName: true } } },
  });
  if (!suspension) throw notFound('Appeal not found.');
  if (suspension.appealStatus !== 'PENDING') throw conflict('This appeal has already been reviewed.', 'APPEAL_ALREADY_REVIEWED');

  const now = new Date();
  if (decision === 'APPROVE') {
    await prisma.$transaction([
      prisma.accountSuspension.update({
        where: { id: suspensionId },
        data: { appealStatus: 'APPROVED', appealReviewNote: note || null, appealReviewedAt: now, liftedAt: now, liftedById: actorId },
      }),
      prisma.user.update({ where: { id: suspension.userId }, data: { status: 'ACTIVE', suspendedUntil: null } }),
    ]);
  } else {
    await prisma.accountSuspension.update({
      where: { id: suspensionId },
      data: { appealStatus: 'DENIED', appealReviewNote: note || null, appealReviewedAt: now },
    });
  }

  await sendTemplate(
    suspension.user.email,
    'account_suspension_appeal',
    decision === 'APPROVE' ? 'Your BackerBridge suspension appeal was approved' : 'Your BackerBridge suspension appeal was declined',
    {
      heading: decision === 'APPROVE' ? 'Your appeal was approved' : 'Your appeal was declined',
      paragraphs: [
        decision === 'APPROVE'
          ? 'Your BackerBridge account has been reactivated. You can sign in again and continue using the platform.'
          : 'After reviewing your appeal, we have kept your BackerBridge account suspended.',
        ...(note ? [`Note from our team: ${note}`] : []),
      ],
      cta: decision === 'APPROVE' ? { label: 'Sign In', url: appLink('/login') } : undefined,
    },
  );
  return { decision };
}
