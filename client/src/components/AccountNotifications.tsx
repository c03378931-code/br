import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, Check, CheckCheck, ChevronRight, Mail, Settings2, Trash2 } from 'lucide-react';
import { Alert, Button, EmptyState, ErrorState, Modal, PageHeader, PageSkeleton, Pagination, Tabs, Toggle } from './ui';
import { http } from '../lib/api';
import { cn, formatDateTime, relativeTime } from '../lib/format';
import { useToast } from '../lib/toast';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

interface NotificationPage {
  items: NotificationItem[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  unreadCount: number;
}

interface Preferences {
  emailApplicationUpdates: boolean;
  emailMessages: boolean;
  emailOpportunities: boolean;
  emailContractMilestones: boolean;
}

const TYPE_TONES: Record<string, string> = {
  APPLICATION_UPDATE: 'bg-brand/10 text-brand-light border-brand/25',
  APPLICATION_DECISION: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
  INFO_REQUESTED: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  MESSAGE: 'bg-accent/10 text-accent border-accent/25',
  OPPORTUNITY_UPDATE: 'bg-violet-500/10 text-violet-300 border-violet-500/25',
  CONTRACT_MILESTONE: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25',
  CAMPAIGN_UPDATE: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
  ASSIGNMENT: 'bg-blue-500/10 text-blue-300 border-blue-500/25',
  CONTACT_MESSAGE: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
};

export function AccountNotificationsPage({ isStaff = false }: { isStaff?: boolean }) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const [showPrefs, setShowPrefs] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();

  const listQuery = useQuery({
    queryKey: ['account', 'notifications', filter, page],
    queryFn: () => http.get<NotificationPage>('/api/account/notifications', { filter, page, pageSize: 15 }),
  });

  const prefsQuery = useQuery({
    queryKey: ['account', 'preferences'],
    queryFn: () => http.get<{ preferences: Preferences }>('/api/account/preferences'),
    enabled: showPrefs,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['account', 'notifications'] });
  };

  const markRead = useMutation({
    mutationFn: (id: string) => http.post(`/api/account/notifications/${id}/read`),
    onSuccess: invalidate,
    onError: () => toast.error('Could not update notification'),
  });

  const markAll = useMutation({
    mutationFn: () => http.post('/api/account/notifications/read-all'),
    onSuccess: () => {
      invalidate();
      toast.success('All notifications marked as read');
    },
    onError: () => toast.error('Could not mark notifications as read'),
  });

  const savePrefs = useMutation({
    mutationFn: (patch: Partial<Preferences>) => http.patch<{ preferences: Preferences }>('/api/account/preferences', patch),
    onSuccess: (res) => {
      qc.setQueryData(['account', 'preferences'], res);
      toast.success('Notification preferences updated');
    },
    onError: () => toast.error('Could not update preferences'),
  });

  const clearNotifications = useMutation({
    mutationFn: (filter: 'all' | 'read') => http.delete<{ ok: boolean; deleted: number }>(`/api/account/notifications?filter=${filter}`),
    onSuccess: (res) => {
      invalidate();
      setClearOpen(false);
      toast.success('Notifications cleared', `${res.deleted} notification${res.deleted === 1 ? '' : 's'} removed.`);
    },
    onError: () => toast.error('Could not clear notifications'),
  });

  const removeNotification = useMutation({
    mutationFn: (id: string) => http.delete(`/api/account/notifications/${id}`),
    onSuccess: invalidate,
    onError: () => toast.error('Could not remove notification'),
  });

  const data = listQuery.data;

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Important updates about your application, messages, opportunities and campaigns."
        actions={
          <>
            <Button variant="secondary" leftIcon={<Settings2 className="h-4 w-4" />} onClick={() => setShowPrefs((v) => !v)}>
              {showPrefs ? 'Hide preferences' : 'Email preferences'}
            </Button>
            <Button variant="secondary" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setClearOpen(true)}>
              Clear
            </Button>
            <Button
              variant="primary"
              leftIcon={<CheckCheck className="h-4 w-4" />}
              disabled={!data?.unreadCount}
              loading={markAll.isPending}
              onClick={() => markAll.mutate()}
            >
              Mark all as read
            </Button>
          </>
        }
      />

      {showPrefs ? (
        <div className="card mb-6 p-5 sm:p-6">
          <div className="mb-2 flex items-center gap-2">
            <Mail className="h-4.5 w-4.5 text-accent" aria-hidden />
            <h2 className="text-base font-semibold text-white">Email notification preferences</h2>
          </div>
          <p className="mb-3 text-[13px] text-muted">
            In-platform notifications are always recorded. Choose which categories also trigger an email to your verified address.
          </p>
          {prefsQuery.isLoading ? (
            <div className="space-y-2 py-2">
              <div className="skeleton h-10 w-full" />
              <div className="skeleton h-10 w-full" />
            </div>
          ) : prefsQuery.data ? (
            <div className="divide-y divide-line">
              {(
                [
                  ['emailApplicationUpdates', 'Application updates', 'Status changes, information requests and decisions on your application.'],
                  ['emailMessages', 'New messages', 'When our team or a creator sends you a new message in a thread.'],
                  ['emailOpportunities', 'Opportunity updates', 'New offers, offer responses and opportunity stage changes that involve you.'],
                  ['emailContractMilestones', 'Contract milestones', 'Agreements sent for signature, counter-signatures and contract execution.'],
                ] as Array<[keyof Preferences, string, string]>
              ).map(([key, label, desc]) => (
                <Toggle
                  key={key}
                  label={label}
                  description={desc}
                  checked={prefsQuery.data.preferences[key]}
                  disabled={savePrefs.isPending}
                  onChange={(v) => savePrefs.mutate({ [key]: v })}
                />
              ))}
            </div>
          ) : prefsQuery.isError ? (
            <Alert tone="danger">Unable to load preferences. Please try again.</Alert>
          ) : null}
        </div>
      ) : null}

      <Tabs
        className="mb-5 max-w-xs"
        active={filter}
        onChange={(k) => {
          setFilter(k as 'all' | 'unread');
          setPage(1);
        }}
        tabs={[
          { key: 'all', label: 'All', count: filter === 'all' ? data?.total : undefined },
          { key: 'unread', label: 'Unread', count: data?.unreadCount },
        ]}
      />

      {listQuery.isLoading ? (
        <PageSkeleton />
      ) : listQuery.isError ? (
        <ErrorState error={listQuery.error} onRetry={() => listQuery.refetch()} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon={filter === 'unread' ? BellOff : Bell}
          title={filter === 'unread' ? 'You’re all caught up' : 'No notifications yet'}
          description={
            filter === 'unread'
              ? 'There are no unread notifications in your account right now.'
              : isStaff
                ? 'Staff notifications for assignments, applications, messages and opportunities will appear here.'
                : 'Updates about your application, messages and opportunities will appear here as they happen.'
          }
        />
      ) : (
        <>
          <div className="card divide-y divide-line overflow-hidden">
            {data.items.map((n) => {
              const unread = !n.readAt;
              return (
                <div key={n.id} className={cn('flex items-start gap-3.5 p-4 transition-colors sm:p-5', unread ? 'bg-brand/[0.035]' : 'hover:bg-white/[0.02]')}>
                  <span
                    className={cn(
                      'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
                      TYPE_TONES[n.type] ?? 'border-line bg-white/[0.04] text-muted',
                    )}
                  >
                    <Bell className="h-4 w-4" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                      <p className={cn('text-sm', unread ? 'font-semibold text-white' : 'font-medium text-slate-300')}>
                        {unread ? <span className="mr-2 inline-block h-2 w-2 rounded-full bg-accent align-middle" aria-label="Unread" /> : null}
                        {n.title}
                      </p>
                      <time className="shrink-0 text-[11.5px] text-muted" dateTime={n.createdAt} title={formatDateTime(n.createdAt)}>
                        {relativeTime(n.createdAt)}
                      </time>
                    </div>
                    {n.body ? <p className="mt-1 text-[13px] leading-relaxed text-muted">{n.body}</p> : null}
                    <div className="mt-2.5 flex flex-wrap items-center gap-3">
                      {n.link ? (
                        <Link
                          to={n.link}
                          onClick={() => unread && markRead.mutate(n.id)}
                          className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-light hover:text-white"
                        >
                          Open <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                        </Link>
                      ) : null}
                      {unread ? (
                        <button
                          type="button"
                          onClick={() => markRead.mutate(n.id)}
                          className="inline-flex cursor-pointer items-center gap-1 text-[13px] font-medium text-muted transition-colors hover:text-white"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden /> Mark as read
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => removeNotification.mutate(n.id)}
                        className="inline-flex cursor-pointer items-center gap-1 text-[13px] font-medium text-muted transition-colors hover:text-rose-300"
                        aria-label={`Delete notification: ${n.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} className="mt-4" />
        </>
      )}

      <Modal
        open={clearOpen}
        onClose={() => setClearOpen(false)}
        title="Clear notifications"
        description="Choose what to remove. This cannot be undone."
        footer={
          <>
            <Button variant="secondary" onClick={() => setClearOpen(false)}>Cancel</Button>
            <Button variant="secondary" loading={clearNotifications.isPending} onClick={() => clearNotifications.mutate('read')}>Clear read</Button>
            <Button variant="danger" loading={clearNotifications.isPending} onClick={() => clearNotifications.mutate('all')}>Clear all</Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          “Clear read” removes only notifications you have already opened and keeps unread ones. “Clear all” removes every notification from your account.
          Notifications are also removed one at a time with the Delete action on each item.
        </p>
      </Modal>
    </>
  );
}
