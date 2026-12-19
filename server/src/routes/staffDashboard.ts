import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/db.js';
import {
  ciContains,
  countryName,
  firstParam,
  pageArgs,
  paged,
  parseQuery,
  paginationSchema,
} from '../lib/helpers.js';
import { requirePermission } from '../middleware/auth.js';
import {
  APPLICATION_STATUS_LABELS,
  APPROVED_APPLICATION_STATUSES,
  OPPORTUNITY_STAGES,
  PARTNERSHIP_STAGES,
  STAGE_LABELS,
  type ApplicationStatus,
  type OpportunityStage,
} from '../domain/constants.js';
import { evaluateOpportunityEligibility, opportunityComplianceInclude, verificationState } from '../services/compliance.js';
import { staffUnreadMessageCount } from '../services/messageService.js';
import { complianceBadge } from './staffOpportunities.js';

export const staffDashboardRouter = Router();

/** Canonical order of the sponsorship pipeline for dashboard visualisations. */
const STAGE_ORDER: string[] = [...OPPORTUNITY_STAGES];

// ---------------------------------------------------------------------------
// GET /api/staff/dashboard — real, live operational overview
// ---------------------------------------------------------------------------
staffDashboardRouter.get('/dashboard', requirePermission('dashboard.view'), async (req, res) => {
  const user = req.auth!.user;
  const now = new Date();
  const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const [
    pendingReview,
    underReview,
    infoRequired,
    approvedCount,
    openApplications,
    totalSubmitted,
    stageGroups,
    partners,
    unreadMessages,
    newContactMessages,
    recentApplications,
    recentStageHistory,
    myAssigned,
  ] = await Promise.all([
    prisma.application.count({ where: { status: 'PENDING_REVIEW' } }),
    prisma.application.count({ where: { status: 'UNDER_REVIEW' } }),
    prisma.application.count({ where: { status: 'ADDITIONAL_INFO_REQUIRED' } }),
    prisma.application.count({ where: { status: { in: APPROVED_APPLICATION_STATUSES } } }),
    prisma.application.count({ where: { status: { in: ['PENDING_REVIEW', 'UNDER_REVIEW', 'ADDITIONAL_INFO_REQUIRED'] } } }),
    prisma.application.count({ where: { status: { not: 'DRAFT' } } }),
    prisma.sponsorshipOpportunity.groupBy({ by: ['stage'], _count: { _all: true } }),
    prisma.casinoPartner.findMany({
      where: { status: { notIn: ['INACTIVE', 'REJECTED'] } },
      select: { id: true, name: true, status: true, verifications: { select: { status: true, expiresAt: true, verifiedAt: true, authority: true, licenseNumber: true, permittedJurisdictions: true, sourceUrls: true, evidenceSummary: true, revokedAt: true, revocationReason: true, id: true } } },
    }),
    staffUnreadMessageCount(user.id),
    prisma.contactMessage.count({ where: { status: 'NEW' } }),
    prisma.application.findMany({
      where: { status: { not: 'DRAFT' } },
      orderBy: [{ submittedAt: 'desc' }, { updatedAt: 'desc' }],
      take: 6,
      include: {
        creatorProfile: { include: { user: { select: { fullName: true, email: true } } } },
        socialAccounts: { select: { followers: true, platform: true } },
      },
    }),
    prisma.sponsorshipStageHistory.findMany({
      orderBy: { createdAt: 'desc' },
      take: 8,
      include: {
        changedBy: { select: { fullName: true } },
        opportunity: { select: { id: true, reference: true, partner: { select: { name: true } }, creatorProfile: { select: { preferredName: true } } } },
      },
    }),
    prisma.staffAssignment.count({ where: { staffId: user.id, active: true, application: { status: { in: ['PENDING_REVIEW', 'UNDER_REVIEW', 'ADDITIONAL_INFO_REQUIRED'] } } } }),
  ]);

  const stageCount = (stage: string) => stageGroups.find((g) => g.stage === stage)?._count._all ?? 0;
  const closedStages = ['DECLINED', 'CANCELLED', 'CAMPAIGN_COMPLETED'];
  const openStageCounts = stageGroups.filter((g) => !closedStages.includes(g.stage));

  // Partner verification health
  const partnerAlerts: Array<{ id: string; name: string; issue: 'EXPIRING' | 'EXPIRED' | 'REVOKED' | 'NONE'; detail: string; expiresAt: Date | null }> = [];
  let verifiedPartners = 0;
  let activePartners = 0;
  for (const p of partners) {
    const state = verificationState(p.verifications, now);
    if (p.status === 'ACTIVE_PARTNER') activePartners++;
    if (state.state === 'VERIFIED') {
      verifiedPartners++;
      if (state.verification.expiresAt.getTime() <= in30Days.getTime()) {
        partnerAlerts.push({
          id: p.id,
          name: p.name,
          issue: 'EXPIRING',
          detail: `Licence verification expires ${state.verification.expiresAt.toISOString().slice(0, 10)}`,
          expiresAt: state.verification.expiresAt,
        });
      }
    } else if (['VERIFIED', 'ACTIVE_PARTNER'].includes(p.status)) {
      partnerAlerts.push({
        id: p.id,
        name: p.name,
        issue: state.state === 'NONE' ? 'NONE' : state.state === 'REVOKED' ? 'REVOKED' : 'EXPIRED',
        detail:
          state.state === 'EXPIRED'
            ? `Verification expired ${state.verification?.expiresAt.toISOString().slice(0, 10) ?? ''}`
            : state.state === 'REVOKED'
              ? 'Verification was revoked'
              : 'No verification recorded',
        expiresAt: state.verification?.expiresAt ?? null,
      });
    }
  }

  // Opportunities blocked by compliance (auto checks) or awaiting attention
  const openOpps = await prisma.sponsorshipOpportunity.findMany({
    where: { stage: { notIn: ['CAMPAIGN_COMPLETED', 'DECLINED', 'CANCELLED'] } },
    include: {
      ...opportunityComplianceInclude,
      contracts: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
    orderBy: { updatedAt: 'desc' },
  });
  const complianceBlocked: Array<{ id: string; reference: string; partnerName: string; creatorName: string; stage: string; stageLabel: string; reasons: string[] }> = [];
  let awaitingCreator = 0;
  let awaitingComplianceReview = 0;
  for (const o of openOpps) {
    if (o.stage === 'CREATOR_REVIEWING_OFFER' && o.creatorDecision === 'PENDING') awaitingCreator++;
    if (o.stage === 'COMPLIANCE_APPROVAL' && o.complianceStatus !== 'APPROVED') awaitingComplianceReview++;
    const eligibility = await evaluateOpportunityEligibility(o, prisma, now);
    if (!eligibility.autoOk && ['CREATOR_REVIEWING_OFFER', 'COMPLIANCE_APPROVAL', 'AGREEMENT_PENDING', 'PARTNERSHIP_CONFIRMED', 'CAMPAIGN_ACTIVE'].includes(o.stage)) {
      complianceBlocked.push({
        id: o.id,
        reference: o.reference,
        partnerName: o.partner.name,
        creatorName: o.creatorProfile.preferredName ?? 'Creator',
        stage: o.stage,
        stageLabel: STAGE_LABELS[o.stage as OpportunityStage] ?? o.stage,
        reasons: eligibility.blockingReasons,
      });
    }
  }

  const canSeeRevenue = user.roleKey === 'SUPER_ADMIN' || req.auth!.permissions.has('revenue.view');
  let revenue: Array<{ currency: string; outstandingCommissionCents: number; paidCommissionCents: number; outstandingPayoutCents: number }> | null = null;
  if (canSeeRevenue) {
    const payments = await prisma.paymentRecord.findMany({ where: { status: { not: 'VOID' } }, select: { kind: true, status: true, amountCents: true, currency: true } });
    const map = new Map<string, { currency: string; outstandingCommissionCents: number; paidCommissionCents: number; outstandingPayoutCents: number }>();
    for (const p of payments) {
      const row = map.get(p.currency) ?? { currency: p.currency, outstandingCommissionCents: 0, paidCommissionCents: 0, outstandingPayoutCents: 0 };
      if (p.kind === 'COMMISSION' || p.kind === 'ADJUSTMENT') {
        if (p.status === 'PAID') row.paidCommissionCents += p.amountCents;
        else row.outstandingCommissionCents += p.amountCents;
      } else if (p.kind === 'CREATOR_PAYOUT' && p.status !== 'PAID') {
        row.outstandingPayoutCents += p.amountCents;
      }
      map.set(p.currency, row);
    }
    revenue = [...map.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  }

  const canSeeApplications = user.roleKey === 'SUPER_ADMIN' || req.auth!.permissions.has('applications.view');
  const canSeeOpportunities = user.roleKey === 'SUPER_ADMIN' || req.auth!.permissions.has('opportunities.view');
  const canSeePartners = user.roleKey === 'SUPER_ADMIN' || req.auth!.permissions.has('partners.view');
  const canSeeMessages = user.roleKey === 'SUPER_ADMIN' || req.auth!.permissions.has('messages.view');

  res.json({
    generatedAt: now,
    kpis: {
      pendingReview,
      underReview,
      infoRequired,
      approvedCreators: approvedCount,
      openApplications,
      totalSubmitted,
      openOpportunities: openStageCounts.reduce((s, g) => s + g._count._all, 0),
      offersAwaitingCreator: awaitingCreator,
      complianceReviewsDue: awaitingComplianceReview,
      activePartnerships: stageCount('PARTNERSHIP_CONFIRMED') + stageCount('CAMPAIGN_ACTIVE'),
      liveCampaigns: stageCount('CAMPAIGN_ACTIVE'),
      verifiedPartners,
      activePartners,
      complianceBlockedCount: complianceBlocked.length,
      unreadMessages,
      newContactMessages,
      myAssignedApplications: myAssigned,
    },
    pipeline: openStageCounts
      .map((g) => ({ stage: g.stage, label: STAGE_LABELS[g.stage as OpportunityStage] ?? g.stage, count: g._count._all }))
      .sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage)),
    partnerAlerts: partnerAlerts.sort((a, b) => (a.expiresAt?.getTime() ?? 0) - (b.expiresAt?.getTime() ?? 0)).slice(0, 8),
    complianceBlocked: complianceBlocked.slice(0, 8),
    recentApplications: canSeeApplications
      ? recentApplications.map((a) => ({
          id: a.id,
          reference: a.reference,
          status: a.status,
          statusLabel: APPLICATION_STATUS_LABELS[a.status as ApplicationStatus] ?? a.status,
          submittedAt: a.submittedAt ?? a.updatedAt,
          creatorName: a.creatorProfile.user.fullName,
          creatorEmail: a.creatorProfile.user.email,
          country: a.creatorProfile.country,
          countryName: countryName(a.creatorProfile.country),
          followers: a.socialAccounts.reduce((s, x) => s + x.followers, 0),
        }))
      : [],
    recentActivity: canSeeOpportunities
      ? recentStageHistory.map((h) => ({
          id: h.id,
          opportunityId: h.opportunity.id,
          reference: h.opportunity.reference,
          partnerName: h.opportunity.partner.name,
          creatorName: h.opportunity.creatorProfile.preferredName ?? 'Creator',
          fromLabel: h.fromStage ? STAGE_LABELS[h.fromStage as OpportunityStage] ?? h.fromStage : null,
          toLabel: STAGE_LABELS[h.toStage as OpportunityStage] ?? h.toStage,
          note: h.note,
          changedBy: h.changedBy.fullName,
          createdAt: h.createdAt,
        }))
      : [],
    revenue: canSeeRevenue ? revenue : null,
    permissions: {
      applications: canSeeApplications,
      opportunities: canSeeOpportunities,
      partners: canSeePartners,
      messages: canSeeMessages,
      revenue: canSeeRevenue,
    },
  });
});

// ---------------------------------------------------------------------------
// GET /api/staff/team — active staff directory for assignment selectors
// ---------------------------------------------------------------------------
staffDashboardRouter.get('/team', requirePermission('dashboard.view'), async (_req, res) => {
  const members = await prisma.user.findMany({
    where: { status: 'ACTIVE', role: { isStaff: true } },
    select: {
      id: true,
      fullName: true,
      email: true,
      role: { select: { key: true, name: true, permissions: { select: { permission: { select: { key: true } } } } } },
    },
    orderBy: { fullName: 'asc' },
  });
  res.json({
    items: members.map((m) => ({
      id: m.id,
      fullName: m.fullName,
      email: m.email,
      roleKey: m.role.key,
      roleName: m.role.name,
      permissions: m.role.permissions.map((p) => p.permission.key),
    })),
  });
});

// ---------------------------------------------------------------------------
// GET /api/staff/creators — approved creator directory
// ---------------------------------------------------------------------------
staffDashboardRouter.get('/creators', requirePermission('creators.view'), async (req, res) => {
  const q = parseQuery(
    paginationSchema.extend({
      q: z.string().trim().max(120).optional(),
      country: z.string().length(2).optional(),
      platform: z.enum(['YOUTUBE', 'TWITCH', 'KICK', 'TIKTOK', 'INSTAGRAM', 'X', 'OTHER']).optional(),
    }),
    req.query,
  );
  const and: import('@prisma/client').Prisma.ApplicationWhereInput[] = [{ status: { in: APPROVED_APPLICATION_STATUSES } }];
  if (q.country) and.push({ creatorProfile: { country: q.country.toUpperCase() } });
  if (q.platform) and.push({ socialAccounts: { some: { platform: q.platform } } });
  if (q.q) {
    and.push({
      OR: [
        { reference: ciContains(q.q) },
        { creatorProfile: { user: { fullName: ciContains(q.q) } } },
        { creatorProfile: { user: { email: ciContains(q.q) } } },
        { socialAccounts: { some: { username: ciContains(q.q) } } },
      ],
    });
  }
  const where: import('@prisma/client').Prisma.ApplicationWhereInput = { AND: and };
  const [apps, total] = await Promise.all([
    prisma.application.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      ...pageArgs(q.page, q.pageSize),
      include: {
        creatorProfile: { include: { user: { select: { id: true, fullName: true, email: true } } } },
        socialAccounts: true,
        _count: { select: { opportunities: true } },
      },
    }),
    prisma.application.count({ where }),
  ]);
  res.json(
    paged(
      apps.map((a) => {
        const accounts = [...a.socialAccounts].sort((x, y) => y.followers - x.followers);
        return {
          applicationId: a.id,
          reference: a.reference,
          status: a.status,
          statusLabel: APPLICATION_STATUS_LABELS[a.status as ApplicationStatus] ?? a.status,
          creator: {
            userId: a.creatorProfile.user.id,
            profileId: a.creatorProfile.id,
            name: a.creatorProfile.preferredName ?? a.creatorProfile.user.fullName,
            fullName: a.creatorProfile.user.fullName,
            email: a.creatorProfile.user.email,
            country: a.creatorProfile.country,
            countryName: countryName(a.creatorProfile.country),
          },
          platforms: [...new Set(accounts.map((x) => x.platform))],
          totalFollowers: accounts.reduce((s, x) => s + x.followers, 0),
          topCategory: accounts[0]?.contentCategory ?? null,
          scoreTotal: a.scoreTotal,
          opportunitiesCount: a._count.opportunities,
          approvedAt: a.decisionAt,
        };
      }),
      total,
      q.page,
      q.pageSize,
    ),
  );
});

void PARTNERSHIP_STAGES;
