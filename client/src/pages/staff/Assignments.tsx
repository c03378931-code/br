import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, ClipboardList, Users } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, Field, Input, PageHeader, PageSkeleton, Select, StatusBadge, Textarea } from '../../components/ui';
import { errorMessage, http } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDate, relativeTime } from '../../lib/format';
import { useToast } from '../../lib/toast';

interface AssignedApp {
  id: string;
  reference: string | null;
  status: string;
  statusLabel: string;
  submittedAt: string | null;
  updatedAt: string;
  creator: { fullName: string; preferredName: string | null; email: string; countryName: string };
  totalFollowers: number;
  assignedTo: { id: string; fullName: string } | null;
}

interface StaffTask {
  id: string;
  title: string;
  notes: string | null;
  dueDate: string;
  status: string;
  overdue: boolean;
  application: { id: string; reference: string | null } | null;
  opportunity: { id: string; reference: string } | null;
  createdBy: string | null;
}

interface WorkloadRow {
  id: string;
  fullName: string;
  email: string;
  roleName: string;
  status: string;
  canReceiveApplications: boolean;
  available: boolean;
  maxActiveWorkload: number;
  activeCount: number;
  pendingReviews: number;
  awaitingCreator: number;
  awaitingCasinoMatch: number;
  negotiations: number;
  activePartnerships: number;
  overdueTasks: number;
}

const APPLICATION_FILTERS = [
  ['', 'All assigned'],
  ['PENDING_REVIEW,UNDER_REVIEW', 'Pending review'],
  ['ADDITIONAL_INFO_REQUIRED', 'Awaiting creator information'],
  ['APPROVED,PARTNERSHIP_SOURCING', 'Approved · awaiting casino match'],
  ['OPPORTUNITY_AVAILABLE', 'Negotiating sponsorship'],
  ['PARTNERSHIP_CONFIRMED', 'Active partnership'],
  ['REJECTED', 'Rejected'],
];

export default function StaffAssignments() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [statusFilter, setStatusFilter] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [taskNotes, setTaskNotes] = useState('');
  const [taskApplicationId, setTaskApplicationId] = useState('');

  const appsQuery = useQuery({
    queryKey: ['staff', 'assignments', 'applications', statusFilter],
    queryFn: () =>
      http.get<{ items: AssignedApp[]; total: number }>('/api/staff/applications', {
        assignedTo: 'me',
        status: statusFilter || undefined,
        page: 1,
        pageSize: 100,
      }),
  });
  const tasksQuery = useQuery({
    queryKey: ['staff', 'assignments', 'tasks'],
    queryFn: () => http.get<{ items: StaffTask[]; counts: { open: number; overdue: number } }>('/api/staff/tasks', { status: 'OPEN' }),
  });
  const workloadQuery = useQuery({
    queryKey: ['staff', 'assignments', 'workload'],
    queryFn: () => http.get<{ items: WorkloadRow[]; unassignedApplications: number }>('/api/staff/assignments/workload'),
    enabled: can('applications.assign'),
  });

  const createTask = useMutation({
    mutationFn: () =>
      http.post('/api/staff/tasks', {
        title: taskTitle,
        dueDate: taskDue,
        notes: taskNotes,
        applicationId: taskApplicationId || null,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['staff', 'assignments', 'tasks'] });
      setTaskTitle('');
      setTaskDue('');
      setTaskNotes('');
      setTaskApplicationId('');
      toast.success('Follow-up created');
    },
    onError: (err) => toast.error('Could not create follow-up', errorMessage(err)),
  });
  const updateTask = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'DONE' | 'CANCELLED' }) => http.patch(`/api/staff/tasks/${encodeURIComponent(id)}`, { status }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['staff', 'assignments', 'tasks'] });
      toast.success('Follow-up updated');
    },
    onError: (err) => toast.error('Could not update follow-up', errorMessage(err)),
  });

  if (appsQuery.isLoading || tasksQuery.isLoading) return <PageSkeleton />;
  if (appsQuery.isError || tasksQuery.isError || !appsQuery.data || !tasksQuery.data) {
    return <ErrorState error={appsQuery.error ?? tasksQuery.error} onRetry={() => { void appsQuery.refetch(); void tasksQuery.refetch(); }} />;
  }

  const apps = appsQuery.data.items;
  const tasks = tasksQuery.data.items;

  return (
    <div>
      <PageHeader
        title="My assigned creators"
        description="Applications you are responsible for. Keep follow-ups current so nothing is forgotten."
      />

      <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-6">
          <section className="card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">Assigned applications</h2>
                <p className="mt-1 text-xs text-muted">{appsQuery.data.total} matching your filter.</p>
              </div>
              <Select className="w-auto min-w-56" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                {APPLICATION_FILTERS.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
            </div>
            {apps.length ? (
              <div className="divide-y divide-line">
                {apps.map((a) => (
                  <div key={a.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link to={`/staff/applications/${a.id}`} className="text-sm font-semibold text-white hover:text-brand-light">
                          {a.creator.fullName}
                        </Link>
                        <StatusBadge status={a.status} label={a.statusLabel} />
                      </div>
                      <p className="mt-1 truncate text-xs text-muted">
                        {a.reference ?? 'No reference'} · {a.creator.email} · {a.creator.countryName} · {a.totalFollowers.toLocaleString()} followers
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Submitted {a.submittedAt ? formatDate(a.submittedAt) : 'not yet'} · last activity {relativeTime(a.updatedAt)}
                      </p>
                    </div>
                    <Link to={`/staff/applications/${a.id}`} className="shrink-0 text-xs font-medium text-brand-light hover:text-white">
                      Open application
                    </Link>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={Users}
                title="No applications assigned to you"
                description="Administrators can assign applications to you from the applications queue."
                className="border-0 py-6"
              />
            )}
          </section>

          {can('applications.assign') && workloadQuery.data ? (
            <section className="card p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">Staff workload</h2>
                  <p className="mt-1 text-xs text-muted">Assignment capacity, current load and availability. {workloadQuery.data.unassignedApplications} unassigned application(s) waiting.</p>
                </div>
                <Badge tone={workloadQuery.data.unassignedApplications ? 'amber' : 'green'}>
                  {workloadQuery.data.unassignedApplications ? 'Needs assignment' : 'Queue clear'}
                </Badge>
              </div>
              <div className="space-y-3">
                {workloadQuery.data.items.map((row) => (
                  <WorkloadItem key={row.id} row={row} />
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <div className="space-y-6">
          <section className="card p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-white">Follow-ups</h2>
              <Badge tone={tasksQuery.data.counts.overdue ? 'red' : 'neutral'}>
                {tasksQuery.data.counts.overdue} overdue · {tasksQuery.data.counts.open} open
              </Badge>
            </div>
            {tasks.length ? (
              <div className="mt-4 space-y-2">
                {tasks.map((t) => (
                  <div key={t.id} className={`rounded-xl border p-3 ${t.overdue ? 'border-rose-500/35 bg-rose-500/[0.06]' : 'border-line bg-surface/40'}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-white">{t.title}</p>
                      <Badge tone={t.overdue ? 'red' : 'amber'}>{t.overdue ? 'Overdue' : `Due ${formatDate(t.dueDate)}`}</Badge>
                    </div>
                    {t.notes ? <p className="mt-1 text-xs text-muted">{t.notes}</p> : null}
                    <p className="mt-1 text-[11px] text-slate-500">
                      {t.application ? <Link className="link" to={`/staff/applications/${t.application.id}`}>{t.application.reference ?? 'Application'}</Link> : null}
                      {t.application && t.opportunity ? ' · ' : null}
                      {t.opportunity ? t.opportunity.reference : null}
                      {!t.application && !t.opportunity ? 'General reminder' : ''}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" variant="success" loading={updateTask.isPending} onClick={() => updateTask.mutate({ id: t.id, status: 'DONE' })}>Done</Button>
                      <Button size="sm" variant="secondary" loading={updateTask.isPending} onClick={() => updateTask.mutate({ id: t.id, status: 'CANCELLED' })}>Cancel</Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon={CalendarClock} title="No open follow-ups" description="Create a reminder so a casino follow-up or creator request is not missed." className="border-0 py-6" />
            )}

            <div className="mt-5 space-y-3 border-t border-line pt-4">
              <Field label="Follow-up title" required>
                <Input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} maxLength={200} placeholder="e.g. Contact casino again" />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Due date" required>
                  <Input type="date" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} />
                </Field>
                <Field label="Related application" optional>
                  <Select value={taskApplicationId} onChange={(e) => setTaskApplicationId(e.target.value)}>
                    <option value="">General reminder</option>
                    {apps.map((a) => (
                      <option key={a.id} value={a.id}>{a.creator.fullName} · {a.reference ?? a.id}</option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="Notes" optional>
                <Textarea rows={2} value={taskNotes} onChange={(e) => setTaskNotes(e.target.value)} maxLength={1000} />
              </Field>
              <Button loading={createTask.isPending} disabled={taskTitle.trim().length < 3 || !taskDue} onClick={() => createTask.mutate()}>
                Add follow-up
              </Button>
            </div>
          </section>

          <section className="card p-5">
            <h2 className="text-base font-semibold text-white">Application tracking</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">Creators see their current status, your name as their representative, and every creator-visible update in their dashboard timeline.</p>
            <div className="mt-3 flex items-center gap-2 text-xs text-slate-300">
              <ClipboardList className="h-4 w-4 text-brand-light" aria-hidden />
              Status changes are recorded automatically with the responsible staff member.
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function WorkloadItem({ row }: { row: WorkloadRow }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [available, setAvailable] = useState(row.available);
  const [max, setMax] = useState(String(row.maxActiveWorkload));
  const save = useMutation({
    mutationFn: () => http.patch(`/api/staff/staff/${encodeURIComponent(row.id)}/availability`, { available, maxActiveWorkload: Number(max) }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['staff', 'assignments', 'workload'] });
      toast.success('Availability saved');
    },
    onError: (err) => toast.error('Could not save availability', errorMessage(err)),
  });
  const atCapacity = row.activeCount >= row.maxActiveWorkload;
  return (
    <div className="rounded-xl border border-line bg-surface/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white">{row.fullName}</p>
          <p className="mt-0.5 truncate text-xs text-muted">{row.email} · {row.roleName}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={row.activeCount === 0 ? 'neutral' : atCapacity ? 'red' : 'blue'}>{row.activeCount} active</Badge>
          {row.overdueTasks ? <Badge tone="red">{row.overdueTasks} overdue</Badge> : null}
          <Badge tone={row.available ? 'green' : 'amber'}>{row.available ? 'Available' : 'Unavailable'}</Badge>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
        <span>Pending review: {row.pendingReviews}</span>
        <span>Awaiting creator: {row.awaitingCreator}</span>
        <span>Awaiting match: {row.awaitingCasinoMatch}</span>
        <span>Negotiating: {row.negotiations}</span>
        <span>Partnerships: {row.activePartnerships}</span>
      </div>
      {row.canReceiveApplications ? (
        <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3">
          <Field label="Available for assignment" className="min-w-40">
            <Select value={available ? 'yes' : 'no'} onChange={(e) => setAvailable(e.target.value === 'yes')}>
              <option value="yes">Available</option>
              <option value="no">Unavailable</option>
            </Select>
          </Field>
          <Field label="Max active workload" className="w-36">
            <Input type="number" min={1} max={200} value={max} onChange={(e) => setMax(e.target.value)} />
          </Field>
          <Button size="sm" variant="secondary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-slate-500">This role cannot receive applications.</p>
      )}
    </div>
  );
}
