import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/db.js';
import type { Db } from '../lib/db.js';
import { conflict, notFound, unprocessable } from '../lib/errors.js';

export const CASINO_LINK_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
export type CasinoLinkStatus = (typeof CASINO_LINK_STATUSES)[number];

const linkInclude = {
  partner: { select: { id: true, name: true } },
  opportunity: { select: { id: true, reference: true, stage: true } },
  reviewedBy: { select: { fullName: true } },
} satisfies Prisma.CasinoAccountLinkInclude;

type LinkRow = Prisma.CasinoAccountLinkGetPayload<{ include: typeof linkInclude }>;

export function serializeCasinoLink(l: LinkRow) {
  return {
    id: l.id,
    partnerId: l.partnerId,
    partnerName: l.partner?.name ?? null,
    opportunityId: l.opportunityId,
    opportunityReference: l.opportunity?.reference ?? null,
    affiliateId: l.affiliateId,
    affiliateLink: l.affiliateLink,
    status: l.status,
    reviewNote: l.reviewNote,
    reviewedBy: l.reviewedBy?.fullName ?? null,
    reviewedAt: l.reviewedAt,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  };
}

export function normalizeAffiliateId(value: string): string {
  return value.trim();
}

function assertAffiliateId(value: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,119}$/.test(value)) {
    throw unprocessable('Enter the affiliate ID exactly as it appears in your casino affiliate account.', {
      affiliateId: 'Use 2–120 letters, numbers, dots, dashes or underscores.',
    });
  }
}

function normalizeLink(value: string | null | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw unprocessable('Enter a full tracking link starting with https://', { affiliateLink: 'Enter a valid URL.' });
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw unprocessable('Tracking links must use http or https.', { affiliateLink: 'Enter a valid URL.' });
  }
  return url.toString();
}

// ---------------------------------------------------------------------------
// Creator side
// ---------------------------------------------------------------------------

export async function listCreatorCasinoLinks(userId: string, db: Db = prisma) {
  const profile = await db.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!profile) return [];
  const links = await db.casinoAccountLink.findMany({
    where: { creatorProfileId: profile.id },
    include: linkInclude,
    orderBy: { createdAt: 'desc' },
  });
  return links.map(serializeCasinoLink);
}

export async function createCreatorCasinoLink(
  userId: string,
  input: { opportunityId?: string | null; affiliateId: string; affiliateLink?: string | null },
  db: Db = prisma,
) {
  const profile = await db.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!profile) throw notFound('Creator profile not found.');

  const affiliateId = normalizeAffiliateId(input.affiliateId);
  assertAffiliateId(affiliateId);
  const affiliateLink = normalizeLink(input.affiliateLink);

  let partnerId: string | null = null;
  if (input.opportunityId) {
    const opportunity = await db.sponsorshipOpportunity.findUnique({
      where: { id: input.opportunityId },
      select: { id: true, creatorProfileId: true, partnerId: true },
    });
    if (!opportunity || opportunity.creatorProfileId !== profile.id) throw notFound('Partnership not found.');
    partnerId = opportunity.partnerId;
  }

  const duplicate = await db.casinoAccountLink.findFirst({
    where: { creatorProfileId: profile.id, affiliateId },
    select: { id: true },
  });
  if (duplicate) throw conflict('You have already submitted this affiliate ID.', 'AFFILIATE_LINK_EXISTS');

  const created = await db.casinoAccountLink.create({
    data: {
      creatorProfileId: profile.id,
      opportunityId: input.opportunityId || null,
      partnerId,
      affiliateId,
      affiliateLink,
    },
    include: linkInclude,
  });
  return serializeCasinoLink(created);
}

export async function deleteCreatorCasinoLink(userId: string, id: string, db: Db = prisma) {
  const profile = await db.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!profile) throw notFound('Creator profile not found.');
  const link = await db.casinoAccountLink.findUnique({ where: { id } });
  if (!link || link.creatorProfileId !== profile.id) throw notFound('Affiliate link not found.');
  if (link.status === 'VERIFIED') {
    throw conflict('Verified affiliate links can only be removed by BackerBridge staff.', 'AFFILIATE_LINK_VERIFIED');
  }
  await db.casinoAccountLink.delete({ where: { id } });
  return { id };
}

// ---------------------------------------------------------------------------
// Staff side
// ---------------------------------------------------------------------------

export async function listStaffCasinoLinks(
  opts: { status?: CasinoLinkStatus; q?: string; page: number; pageSize: number },
  db: Db = prisma,
) {
  const where: Prisma.CasinoAccountLinkWhereInput = {
    ...(opts.status ? { status: opts.status } : {}),
    ...(opts.q
      ? {
          OR: [
            { affiliateId: { contains: opts.q } },
            { partner: { name: { contains: opts.q } } },
            { creatorProfile: { user: { fullName: { contains: opts.q } } } },
            { creatorProfile: { user: { email: { contains: opts.q } } } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.casinoAccountLink.count({ where }),
    db.casinoAccountLink.findMany({
      where,
      include: {
        ...linkInclude,
        creatorProfile: { include: { user: { select: { fullName: true, email: true } } } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
    }),
  ]);

  return {
    items: rows.map((row) => ({
      ...serializeCasinoLink(row),
      creator: { fullName: row.creatorProfile.user.fullName, email: row.creatorProfile.user.email },
    })),
    total,
    page: opts.page,
    pageSize: opts.pageSize,
    pages: Math.max(1, Math.ceil(total / opts.pageSize)),
  };
}

export async function reviewStaffCasinoLink(
  id: string,
  action: 'VERIFY' | 'REJECT',
  note: string | null | undefined,
  staffId: string,
  db: Db = prisma,
) {
  const link = await db.casinoAccountLink.findUnique({ where: { id } });
  if (!link) throw notFound('Affiliate link not found.');
  if (link.status === 'VERIFIED' && action === 'VERIFY') {
    throw conflict('This affiliate link is already verified.', 'AFFILIATE_LINK_ALREADY_VERIFIED');
  }
  const updated = await db.casinoAccountLink.update({
    where: { id },
    data: {
      status: action === 'VERIFY' ? 'VERIFIED' : 'REJECTED',
      reviewedById: staffId,
      reviewedAt: new Date(),
      reviewNote: note?.trim() || null,
    },
    include: {
      ...linkInclude,
      creatorProfile: { include: { user: { select: { fullName: true, email: true } } } },
    },
  });
  return {
    ...serializeCasinoLink(updated),
    creator: { fullName: updated.creatorProfile.user.fullName, email: updated.creatorProfile.user.email },
  };
}
