import { prisma } from '../lib/db.js';
import type { Db } from '../lib/db.js';
import { audit } from '../lib/audit.js';
import { notifyStaffByPermission, notifyUser } from '../lib/notify.js';

/** Application statuses that no longer count toward a staff member's active workload. */
export const CLOSED_APPLICATION_STATUSES = ['REJECTED', 'PARTNERSHIP_CONFIRMED'];

export interface StaffWorkloadRow {
  id: string;
  fullName: string;
  email: string;
  roleKey: string;
  roleName: string;
  status: string;
  canReceiveApplications: boolean;
  available: boolean;
  maxActiveWorkload: number;
  specialisations: string | null;
  activeCount: number;
  pendingReviews: number;
  awaitingCreator: number;
  awaitingCasinoMatch: number;
  negotiations: number;
  activePartnerships: number;
  rejected: number;
  overdueTasks: number;
  lastAssignedAt: Date | null;
}

/** Per-staff workload used by the assignment engine and the administrator workload dashboard. */
export async function staffWorkload(db: Db = prisma): Promise<{ items: StaffWorkloadRow[]; unassignedApplications: number }> {
  const [staff, statusRows, activeAssignments, lastAssignments, overdueTasks, unassignedApplications] = await Promise.all([
    db.user.findMany({
      where: { role: { isStaff: true } },
      select: {
        id: true,
        fullName: true,
        email: true,
        status: true,
        role: { select: { key: true, name: true, permissions: { include: { permission: { select: { key: true } } } } } },
        staffAvailability: { select: { available: true, maxActiveWorkload: true, specialisations: true } },
      },
      orderBy: { fullName: 'asc' },
    }),
    db.application.groupBy({
      by: ['assignedToId', 'status'],
      where: { assignedToId: { not: null } },
      _count: { _all: true },
    }),
    db.staffAssignment.groupBy({
      by: ['staffId'],
      where: { active: true, application: { status: { notIn: CLOSED_APPLICATION_STATUSES } } },
      _count: { _all: true },
    }),
    db.staffAssignment.groupBy({ by: ['staffId'], _max: { createdAt: true } }),
    db.staffTask.groupBy({ by: ['assignedToId'], where: { status: 'OPEN', dueDate: { lt: new Date() } }, _count: { _all: true } }),
    db.application.count({ where: { assignedToId: null, status: { notIn: ['DRAFT', ...CLOSED_APPLICATION_STATUSES] } } }),
  ]);

  const counts = new Map<string, Record<string, number>>();
  for (const row of statusRows) {
    if (!row.assignedToId) continue;
    const set = counts.get(row.assignedToId) ?? {};
    set[row.status] = row._count._all;
    counts.set(row.assignedToId, set);
  }
  const activeMap = new Map(activeAssignments.map((r) => [r.staffId, r._count._all]));
  const lastMap = new Map(lastAssignments.map((r) => [r.staffId, r._max.createdAt]));
  const overdueMap = new Map(overdueTasks.map((r) => [r.assignedToId, r._count._all]));

  const items = staff.map((member) => {
    const set = counts.get(member.id) ?? {};
    const sum = (...keys: string[]) => keys.reduce((total, key) => total + (set[key] ?? 0), 0);
    const canReceiveApplications =
      member.role.key === 'SUPER_ADMIN' || member.role.permissions.some((p) => p.permission.key === 'applications.review');
    return {
      id: member.id,
      fullName: member.fullName,
      email: member.email,
      roleKey: member.role.key,
      roleName: member.role.name,
      status: member.status,
      canReceiveApplications,
      available: member.staffAvailability?.available ?? true,
      maxActiveWorkload: member.staffAvailability?.maxActiveWorkload ?? 20,
      specialisations: member.staffAvailability?.specialisations ?? null,
      activeCount: activeMap.get(member.id) ?? 0,
      pendingReviews: sum('PENDING_REVIEW', 'UNDER_REVIEW'),
      awaitingCreator: sum('ADDITIONAL_INFO_REQUIRED'),
      awaitingCasinoMatch: sum('APPROVED', 'PARTNERSHIP_SOURCING'),
      negotiations: sum('OPPORTUNITY_AVAILABLE'),
      activePartnerships: sum('PARTNERSHIP_CONFIRMED'),
      rejected: sum('REJECTED'),
      overdueTasks: overdueMap.get(member.id) ?? 0,
      lastAssignedAt: lastMap.get(member.id) ?? null,
    };
  });

  return { items, unassignedApplications };
}

/**
 * Least-load auto-assignment with round-robin tie-break: among eligible staff with
 * the fewest active applications, the one whose last assignment is oldest goes first.
 * Returns the assigned staff id, or null when every eligible staff member is at capacity.
 */
export async function autoAssignApplication(
  application: { id: string; reference: string | null },
  opts: { assignedById: string; db?: Db } = { assignedById: '' },
): Promise<string | null> {
  const db = opts.db ?? prisma;

  const existing = await db.staffAssignment.findFirst({ where: { applicationId: application.id, active: true }, select: { staffId: true } });
  if (existing) return existing.staffId;

  const { items } = await staffWorkload(db);
  const eligible = items
    .filter((s) => s.status === 'ACTIVE' && s.canReceiveApplications && s.available && s.activeCount < s.maxActiveWorkload)
    .sort((a, b) => {
      if (a.activeCount !== b.activeCount) return a.activeCount - b.activeCount;
      const aLast = a.lastAssignedAt?.getTime() ?? 0;
      const bLast = b.lastAssignedAt?.getTime() ?? 0;
      if (aLast !== bLast) return aLast - bLast;
      return a.fullName.localeCompare(b.fullName);
    });
  const chosen = eligible[0];
  const ref = application.reference ?? 'application';

  if (!chosen) {
    await notifyStaffByPermission('applications.assign', {
      type: 'ASSIGNMENT',
      title: `Application ${ref} needs a staff assignee`,
      body: 'No eligible staff member is available for automatic assignment. Please assign this application manually.',
      link: `/staff/applications/${application.id}`,
    });
    return null;
  }

  try {
    await prisma.$transaction(async (tx) => {
      const active = await tx.staffAssignment.findFirst({ where: { applicationId: application.id, active: true }, select: { id: true } });
      if (active) return;
      await tx.staffAssignment.create({
        data: {
          applicationId: application.id,
          staffId: chosen.id,
          assignedById: opts.assignedById || chosen.id,
          autoAssigned: true,
          note: 'Automatically assigned by workload balancing',
        },
      });
      await tx.application.update({ where: { id: application.id }, data: { assignedToId: chosen.id } });
    });
  } catch {
    // A concurrent submission may have assigned it first; the partial unique index is the final guard.
    const winner = await db.staffAssignment.findFirst({ where: { applicationId: application.id, active: true }, select: { staffId: true } });
    return winner?.staffId ?? null;
  }

  await audit(
    {
      actorId: opts.assignedById || null,
      action: 'application.auto_assigned',
      entityType: 'Application',
      entityId: application.id,
      metadata: { reference: application.reference, assignedTo: chosen.id },
    },
    db,
  );
  await notifyUser(
    {
      userId: chosen.id,
      type: 'ASSIGNMENT',
      title: `Application ${ref} assigned to you`,
      body: 'This application was automatically assigned to you based on current workload. Please review it and set a follow-up if needed.',
      link: `/staff/applications/${application.id}`,
    },
    db,
  );
  return chosen.id;
}
