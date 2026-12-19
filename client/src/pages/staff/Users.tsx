import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, MailCheck, Search, ShieldCheck, UserCheck, Users } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, Field, Input, Modal, PageHeader, PageSkeleton, Select, Textarea } from '../../components/ui';
import { errorMessage, http } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';

interface SuspensionSummary {
  id: string;
  reason: string;
  permanent: boolean;
  suspendedUntil: string | null;
  appealStatus: string;
}

interface Account {
  id: string;
  fullName: string;
  email: string;
  status: string;
  roleKey: string;
  roleName: string;
  isStaff: boolean;
  country: string | null;
  activeSessions: number;
  lastLoginAt: string | null;
  createdAt: string;
  suspension: SuspensionSummary | null;
}

interface Suspension {
  id: string;
  reason: string;
  permanent: boolean;
  suspendedUntil: string | null;
  liftedAt: string | null;
  appealStatus: string;
  appealMessage: string | null;
  appealCreatedAt: string | null;
  appealReviewNote: string | null;
  createdAt: string;
  suspendedBy: string | null;
  user: { id: string; fullName: string; email: string; status: string; roleName: string };
}

interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pages: number;
  pageSize: number;
}

const STATUS_TONE: Record<string, 'green' | 'red' | 'amber' | 'neutral'> = {
  ACTIVE: 'green',
  SUSPENDED: 'red',
  INVITED: 'amber',
};

const DURATIONS = [
  ['1', '1 day'],
  ['3', '3 days'],
  ['7', '7 days'],
  ['30', '30 days'],
  ['90', '90 days'],
  ['custom', 'Custom end date'],
  ['permanent', 'Permanent'],
] as const;

export default function StaffUsers() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<Account | null>(null);
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState('7');
  const [customUntil, setCustomUntil] = useState('');
  const [reviewTarget, setReviewTarget] = useState<Suspension | null>(null);
  const [reviewNote, setReviewNote] = useState('');

  const query = useQuery({
    queryKey: ['staff', 'users', q, status, page],
    queryFn: () =>
      http.get<Paged<Account>>('/api/staff/users', {
        q: q || undefined,
        status: status || undefined,
        page,
        pageSize: 25,
      }),
  });
  const appeals = useQuery({
    queryKey: ['staff', 'suspensions', 'pending'],
    queryFn: () => http.get<Paged<Suspension>>('/api/staff/suspensions', { appealStatus: 'PENDING', page: 1, pageSize: 50 }),
  });

  const changeStatus = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: 'ACTIVE' | 'SUSPENDED' }) => {
      if (nextStatus === 'ACTIVE') return http.patch(`/api/staff/users/${encodeURIComponent(id)}/status`, { status: 'ACTIVE' });
      const permanent = duration === 'permanent';
      const suspendedUntil = permanent
        ? undefined
        : duration === 'custom'
          ? new Date(customUntil).toISOString()
          : new Date(Date.now() + Number(duration) * 86_400_000).toISOString();
      return http.patch(`/api/staff/users/${encodeURIComponent(id)}/status`, { status: 'SUSPENDED', reason, permanent, suspendedUntil });
    },
    onSuccess: async (_result, variables) => {
      await qc.invalidateQueries({ queryKey: ['staff', 'users'] });
      await qc.invalidateQueries({ queryKey: ['staff', 'suspensions'] });
      setTarget(null);
      setReason('');
      toast.success(
        variables.nextStatus === 'SUSPENDED' ? 'Account suspended' : 'Account reactivated',
        variables.nextStatus === 'SUSPENDED'
          ? 'All sessions were revoked and a suspension email was sent with the reason and duration.'
          : 'The account can sign in again.',
      );
    },
    onError: (err) => toast.error('Could not update the account', errorMessage(err)),
  });

  const review = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVE' | 'DENY' }) =>
      http.post(`/api/staff/suspensions/${encodeURIComponent(id)}/review`, { decision, note: reviewNote }),
    onSuccess: async (_result, variables) => {
      await qc.invalidateQueries({ queryKey: ['staff', 'suspensions'] });
      await qc.invalidateQueries({ queryKey: ['staff', 'users'] });
      setReviewTarget(null);
      setReviewNote('');
      toast.success(variables.decision === 'APPROVE' ? 'Appeal approved' : 'Appeal declined', variables.decision === 'APPROVE' ? 'The account was reactivated and the person was emailed.' : 'The suspension stays in place. The person was emailed the decision.');
    },
    onError: (err) => toast.error('Could not review the appeal', errorMessage(err)),
  });

  if (query.isLoading) return <PageSkeleton />;
  if (query.isError || !query.data) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;

  const suspending = target?.status !== 'SUSPENDED';
  const appealItems = appeals.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="User accounts"
        description="Suspend an account temporarily or permanently to block access to the website, portal and every API service. Suspensions revoke all sessions and email the person the reason and duration."
      />

      <section className="mb-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white">Suspension appeals</h2>
          <Badge tone={appealItems.length ? 'amber' : 'neutral'}>{appealItems.length} awaiting review</Badge>
        </div>
        {appeals.isLoading ? (
          <p className="text-sm text-muted">Loading appeals…</p>
        ) : appeals.isError ? (
          <p className="text-sm text-rose-300">Appeals could not be loaded.</p>
        ) : appealItems.length ? (
          <div className="space-y-2">
            {appealItems.map((s) => (
              <div key={s.id} className="card flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-white">{s.user.fullName}</p>
                    <Badge tone="amber">Appeal pending</Badge>
                    <Badge tone="neutral">{s.user.roleName}</Badge>
                  </div>
                  <p className="mt-1 truncate text-xs text-muted">{s.user.email} · suspended {formatDateTime(s.createdAt)}</p>
                  <p className="mt-1 text-xs text-slate-300">Suspension reason: {s.reason}</p>
                  <p className="mt-2 rounded-lg border border-line bg-surface/50 p-2.5 text-xs leading-relaxed text-slate-200">“{s.appealMessage}”</p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setReviewTarget(s);
                    setReviewNote('');
                  }}
                >
                  Review appeal
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">No appeals are waiting for review.</p>
        )}
      </section>

      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input
            className="pl-10"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name or email…"
          />
        </div>
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="INVITED">Invited</option>
        </Select>
      </div>

      {query.data.items.length ? (
        <div className="card overflow-hidden">
          <div className="divide-y divide-line">
            {query.data.items.map((account) => (
              <div key={account.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand/15 text-xs font-bold text-brand-light" aria-hidden>
                    {account.fullName.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-white">{account.fullName}</p>
                      <Badge tone={STATUS_TONE[account.status] ?? 'neutral'}>{account.status}</Badge>
                      <Badge tone={account.isStaff ? 'blue' : 'neutral'}>{account.roleName}</Badge>
                      {account.id === user?.id ? <Badge tone="cyan">You</Badge> : null}
                      {account.suspension?.appealStatus === 'PENDING' ? <Badge tone="amber">Appeal pending</Badge> : null}
                    </div>
                    <p className="mt-1 truncate text-xs text-muted">{account.email}{account.country ? ` · ${account.country}` : ''}</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {account.activeSessions} active session{account.activeSessions === 1 ? '' : 's'} · last login {account.lastLoginAt ? formatDateTime(account.lastLoginAt) : 'never'} · joined {formatDateTime(account.createdAt)}
                    </p>
                    {account.suspension ? (
                      <p className="mt-1 text-[11px] text-rose-200">
                        {account.suspension.permanent ? 'Permanently suspended' : account.suspension.suspendedUntil ? `Suspended until ${formatDateTime(account.suspension.suspendedUntil)}` : 'Suspended'}
                        {' · '}{account.suspension.reason}
                      </p>
                    ) : null}
                  </div>
                </div>
                {account.id !== user?.id && account.status !== 'INVITED' ? (
                  <Button
                    size="sm"
                    className="shrink-0 self-start lg:self-auto"
                    variant={account.status === 'SUSPENDED' ? 'success' : 'danger'}
                    leftIcon={account.status === 'SUSPENDED' ? <UserCheck className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setTarget(account);
                      setReason('');
                      setDuration('7');
                      setCustomUntil('');
                    }}
                  >
                    {account.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <EmptyState icon={Users} title="No accounts found" description="Adjust the search or status filter. No sample accounts are generated." />
      )}

      <div className="mt-4 flex items-center justify-between text-xs text-muted">
        <span>{query.data.total} accounts · Page {query.data.page} of {query.data.pages}</span>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <Button size="sm" variant="secondary" disabled={page >= query.data.pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      </div>

      <Modal
        open={!!target}
        onClose={() => setTarget(null)}
        title={suspending ? 'Suspend account' : 'Reactivate account'}
        description={target ? `${target.fullName} · ${target.email}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setTarget(null)}>Cancel</Button>
            <Button
              variant={suspending ? 'danger' : 'success'}
              loading={changeStatus.isPending}
              disabled={suspending && (reason.trim().length < 5 || (duration === 'custom' && !customUntil))}
              onClick={() => target && changeStatus.mutate({ id: target.id, nextStatus: suspending ? 'SUSPENDED' : 'ACTIVE' })}
            >
              {suspending ? 'Suspend access' : 'Reactivate access'}
            </Button>
          </>
        }
      >
        {suspending ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.06] p-3 text-xs leading-relaxed text-rose-100">
              <ShieldCheck className="mb-1 h-4 w-4" aria-hidden />
              The person is signed out everywhere immediately and cannot sign in or use any BackerBridge service until the suspension ends or is lifted. They receive an email with the reason, duration and an appeal link.
            </div>
            <Field label="Reason" required hint="Included in the email and recorded in the audit log.">
              <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Terms violation, fraud investigation, requested account closure…" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Duration" required>
                <Select value={duration} onChange={(e) => setDuration(e.target.value)}>
                  {DURATIONS.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </Select>
              </Field>
              {duration === 'custom' ? (
                <Field label="Ends at" required>
                  <Input type="datetime-local" value={customUntil} onChange={(e) => setCustomUntil(e.target.value)} />
                </Field>
              ) : (
                <div className="flex items-end pb-2.5 text-xs text-muted">
                  {duration === 'permanent' ? 'The account stays blocked until a staff member reactivates it.' : `Ends automatically after ${DURATIONS.find(([v]) => v === duration)?.[1]}.`}
                </div>
              )}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted">This restores normal sign-in and access for the account. Suspended sessions are not restored.</p>
        )}
      </Modal>

      <Modal
        open={!!reviewTarget}
        onClose={() => setReviewTarget(null)}
        title="Review suspension appeal"
        description={reviewTarget ? `${reviewTarget.user.fullName} · ${reviewTarget.user.email}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReviewTarget(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={review.isPending}
              onClick={() => reviewTarget && review.mutate({ id: reviewTarget.id, decision: 'DENY' })}
            >
              Decline appeal
            </Button>
            <Button
              loading={review.isPending}
              onClick={() => reviewTarget && review.mutate({ id: reviewTarget.id, decision: 'APPROVE' })}
            >
              Approve &amp; reactivate
            </Button>
          </>
        }
      >
        {reviewTarget ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-line bg-surface/50 p-3 text-xs leading-relaxed text-slate-300">
              <p><span className="text-muted">Suspension reason:</span> {reviewTarget.reason}</p>
              <p className="mt-1"><span className="text-muted">Duration:</span> {reviewTarget.permanent ? 'Permanent' : reviewTarget.suspendedUntil ? `Until ${formatDateTime(reviewTarget.suspendedUntil)}` : 'Temporary'}</p>
              <p className="mt-1"><span className="text-muted">Appeal submitted:</span> {reviewTarget.appealCreatedAt ? formatDateTime(reviewTarget.appealCreatedAt) : '—'}</p>
            </div>
            <div className="rounded-xl border border-line bg-surface/40 p-3 text-sm leading-relaxed text-slate-200">{reviewTarget.appealMessage}</div>
            <Field label="Decision note" hint="Sent to the person with the decision.">
              <Textarea rows={3} maxLength={1000} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
            </Field>
            <p className="flex items-center gap-1.5 text-xs text-muted"><MailCheck className="h-4 w-4" aria-hidden /> The decision is emailed to the address on the account.</p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
