import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/db.js';
import type { Db } from '../lib/db.js';
import { conflict, notFound, unprocessable } from '../lib/errors.js';
import { PARTNERSHIP_VISIBLE_STAGES, STAGE_LABELS, type OpportunityStage } from '../domain/constants.js';

export interface PerformanceInput {
  periodStart: Date;
  periodEnd: Date;
  source: string;
  signups: number;
  firstTimeDepositors: number;
  depositsCents: number;
  wageredCents: number;
  netRevenueCents: number;
  currency: string;
  notes?: string | null;
}

const reportInclude = { recordedBy: { select: { fullName: true } } } satisfies Prisma.AffiliatePerformanceReportInclude;
type ReportRow = Prisma.AffiliatePerformanceReportGetPayload<{ include: typeof reportInclude }>;

export function serializePerformanceReport(r: ReportRow) {
  return {
    id: r.id,
    opportunityId: r.opportunityId,
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    source: r.source,
    signups: r.signups,
    firstTimeDepositors: r.firstTimeDepositors,
    depositsCents: r.depositsCents,
    wageredCents: r.wageredCents,
    netRevenueCents: r.netRevenueCents,
    currency: r.currency,
    notes: r.notes,
    recordedBy: r.recordedBy?.fullName ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function assertPeriod(start: Date, end: Date) {
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw unprocessable('Enter a valid reporting period.', { periodStart: 'Enter a valid start date.', periodEnd: 'Enter a valid end date.' });
  }
  if (end.getTime() <= start.getTime()) {
    throw unprocessable('The period end must be after the period start.', { periodEnd: 'End date must be after the start date.' });
  }
}

/** One opportunity cannot have two reports covering the same days, which would double-count creator totals. */
async function assertNoOverlap(opportunityId: string, start: Date, end: Date, excludeId: string | undefined, db: Db) {
  const overlap = await db.affiliatePerformanceReport.findFirst({
    where: {
      opportunityId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      periodStart: { lt: end },
      periodEnd: { gt: start },
    },
    select: { periodStart: true, periodEnd: true },
  });
  if (overlap) {
    throw conflict(
      'This reporting period overlaps an existing report for the same partnership.',
      'PERFORMANCE_PERIOD_OVERLAP',
    );
  }
}

async function loadReport(id: string, db: Db) {
  const report = await db.affiliatePerformanceReport.findUnique({ where: { id }, include: reportInclude });
  if (!report) throw notFound('Performance report not found.');
  return report;
}

export async function recordPerformanceReport(
  opportunityId: string,
  input: PerformanceInput,
  recordedById: string,
  db: Db = prisma,
) {
  const opportunity = await db.sponsorshipOpportunity.findUnique({
    where: { id: opportunityId },
    select: { id: true, stage: true },
  });
  if (!opportunity) throw notFound('Opportunity not found.');
  if (!PARTNERSHIP_VISIBLE_STAGES.includes(opportunity.stage)) {
    throw conflict(
      'Performance figures can only be recorded once a partnership agreement is in place.',
      'PERFORMANCE_STAGE_INVALID',
    );
  }
  assertPeriod(input.periodStart, input.periodEnd);
  await assertNoOverlap(opportunityId, input.periodStart, input.periodEnd, undefined, db);

  const created = await db.affiliatePerformanceReport.create({
    data: {
      opportunityId,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      source: input.source,
      signups: input.signups,
      firstTimeDepositors: input.firstTimeDepositors,
      depositsCents: input.depositsCents,
      wageredCents: input.wageredCents,
      netRevenueCents: input.netRevenueCents,
      currency: input.currency,
      notes: input.notes ?? null,
      recordedById,
    },
    include: reportInclude,
  });
  return serializePerformanceReport(created);
}

export async function updatePerformanceReport(
  id: string,
  input: Partial<PerformanceInput>,
  db: Db = prisma,
) {
  const existing = await loadReport(id, db);
  const start = input.periodStart ?? existing.periodStart;
  const end = input.periodEnd ?? existing.periodEnd;
  assertPeriod(start, end);
  await assertNoOverlap(existing.opportunityId, start, end, id, db);

  const updated = await db.affiliatePerformanceReport.update({
    where: { id },
    data: {
      periodStart: start,
      periodEnd: end,
      ...(input.source !== undefined ? { source: input.source } : {}),
      ...(input.signups !== undefined ? { signups: input.signups } : {}),
      ...(input.firstTimeDepositors !== undefined ? { firstTimeDepositors: input.firstTimeDepositors } : {}),
      ...(input.depositsCents !== undefined ? { depositsCents: input.depositsCents } : {}),
      ...(input.wageredCents !== undefined ? { wageredCents: input.wageredCents } : {}),
      ...(input.netRevenueCents !== undefined ? { netRevenueCents: input.netRevenueCents } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
    },
    include: reportInclude,
  });
  return serializePerformanceReport(updated);
}

export async function deletePerformanceReport(id: string, db: Db = prisma) {
  const existing = await loadReport(id, db);
  await db.affiliatePerformanceReport.delete({ where: { id } });
  return { id, opportunityId: existing.opportunityId };
}

// ---------------------------------------------------------------------------
// Creator-facing summary
// ---------------------------------------------------------------------------

interface CurrencyTotals {
  currency: string;
  signups: number;
  firstTimeDepositors: number;
  depositsCents: number;
  wageredCents: number;
  netRevenueCents: number;
  reportCount: number;
  lastPeriodEnd: Date;
}

function addToTotals(map: Map<string, CurrencyTotals>, row: { currency: string; signups: number; firstTimeDepositors: number; depositsCents: number; wageredCents: number; netRevenueCents: number; periodEnd: Date }) {
  const current = map.get(row.currency) ?? {
    currency: row.currency,
    signups: 0,
    firstTimeDepositors: 0,
    depositsCents: 0,
    wageredCents: 0,
    netRevenueCents: 0,
    reportCount: 0,
    lastPeriodEnd: row.periodEnd,
  };
  current.signups += row.signups;
  current.firstTimeDepositors += row.firstTimeDepositors;
  current.depositsCents += row.depositsCents;
  current.wageredCents += row.wageredCents;
  current.netRevenueCents += row.netRevenueCents;
  current.reportCount += 1;
  if (row.periodEnd > current.lastPeriodEnd) current.lastPeriodEnd = row.periodEnd;
  map.set(row.currency, current);
}

export async function creatorPerformance(userId: string, db: Db = prisma) {
  const profile = await db.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!profile) return { totals: [], partnerships: [], recent: [] };

  const reports = await db.affiliatePerformanceReport.findMany({
    where: { opportunity: { creatorProfileId: profile.id } },
    include: {
      ...reportInclude,
      opportunity: {
        select: {
          id: true,
          reference: true,
          stage: true,
          partner: { select: { name: true } },
        },
      },
    },
    orderBy: [{ periodEnd: 'desc' }, { createdAt: 'desc' }],
  });

  const totalsByCurrency = new Map<string, CurrencyTotals>();
  const partnershipRows = new Map<string, { id: string; reference: string; partnerName: string; stage: string; stageLabel: string; currency: string; signups: number; firstTimeDepositors: number; depositsCents: number; wageredCents: number; netRevenueCents: number; reportCount: number; lastPeriodEnd: Date }>();

  for (const report of reports) {
    addToTotals(totalsByCurrency, report);
    const key = `${report.opportunityId}:${report.currency}`;
    const row = partnershipRows.get(key) ?? {
      id: report.opportunity.id,
      reference: report.opportunity.reference,
      partnerName: report.opportunity.partner.name,
      stage: report.opportunity.stage,
      stageLabel: STAGE_LABELS[report.opportunity.stage as OpportunityStage] ?? report.opportunity.stage,
      currency: report.currency,
      signups: 0,
      firstTimeDepositors: 0,
      depositsCents: 0,
      wageredCents: 0,
      netRevenueCents: 0,
      reportCount: 0,
      lastPeriodEnd: report.periodEnd,
    };
    row.signups += report.signups;
    row.firstTimeDepositors += report.firstTimeDepositors;
    row.depositsCents += report.depositsCents;
    row.wageredCents += report.wageredCents;
    row.netRevenueCents += report.netRevenueCents;
    row.reportCount += 1;
    if (report.periodEnd > row.lastPeriodEnd) row.lastPeriodEnd = report.periodEnd;
    partnershipRows.set(key, row);
  }

  return {
    totals: [...totalsByCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    partnerships: [...partnershipRows.values()].sort((a, b) => b.lastPeriodEnd.getTime() - a.lastPeriodEnd.getTime()),
    recent: reports.slice(0, 12).map((report) => ({
      ...serializePerformanceReport(report),
      partnerName: report.opportunity.partner.name,
      opportunityReference: report.opportunity.reference,
    })),
  };
}
