import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowLeft, ArrowRight, BadgeCheck, Building2, CheckCircle2, ClipboardList, Clock3, FileText, Handshake, Inbox, MessageSquareText, Search, ShieldAlert, Users, Wallet } from 'lucide-react';
import { Alert, Badge, Button, DefinitionList, EmptyState, ErrorState, Field, Input, KpiCard, Modal, PageHeader, PageSkeleton, Select, StatusBadge, Textarea, buttonClass } from '../../components/ui';
import { MessageComposer, ThreadMessageList, type ThreadMessage } from '../../components/messages';
import { errorMessage, http } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { countryName } from '../../lib/countries';
import { cn, formatDate, formatMoney, formatDateTime, humanize, relativeTime } from '../../lib/format';
import type { CreatorOpportunity } from '../../lib/creatorTypes';
import { useToast } from '../../lib/toast';

interface PageData { items?: unknown[]; total?: number; page?: number; pages?: number; [key: string]: unknown; }

export function PortalDataPage({ title, endpoint, kind = 'list' }: { title: string; endpoint: string; kind?: 'list' | 'detail' | 'profile' }) {
  const params = useParams();
  const location = useLocation();
  const id = params.id;
  const queryPath = kind === 'detail' && id ? `${endpoint}/${encodeURIComponent(id)}` : endpoint;
  const [search, setSearch] = useState('');
  const query = useQuery({ queryKey: ['portal-data', queryPath], queryFn: () => http.get<PageData>(queryPath) });
  const data = query.data;
  const values = useMemo(() => {
    if (!data) return [];
    if (Array.isArray(data.items)) return data.items;
    const record = data as Record<string, unknown>;
    return Object.entries(record).filter(([k, v]) => k !== 'items' && v && typeof v === 'object' && Array.isArray(v)).flatMap(([, v]) => v as unknown[]);
  }, [data]);
  const filtered = values.filter((x) => !search || JSON.stringify(x).toLowerCase().includes(search.toLowerCase()));

  if (query.isLoading) return <PageSkeleton />;
  if (query.isError || !data) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const record = data as Record<string, unknown>;
  const entries = Object.entries(record).filter(([k]) => k !== 'items');
  const listMode = kind === 'list' || (kind === 'detail' && !id);
  const itemName = title.replace(/s$/, '');

  return <>
    <PageHeader title={id ? `${itemName} details` : title} description={id ? `Record ${id}` : 'Live information from your BackerBridge workspace.'} backTo={id ? location.pathname.replace(/\/[^/]+$/, '') : undefined} />
    {!id && listMode ? <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div className="relative w-full max-w-sm"><Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${title.toLowerCase()}…`} className="pl-9" /></div><Badge tone="neutral">{typeof data.total === 'number' ? `${data.total} records` : `${values.length} records loaded`}</Badge></div> : null}
    {listMode ? <RecordList records={filtered} title={title} /> : <div className="space-y-5">{entries.map(([key, value]) => <RecordBlock key={key} name={key} value={value} />)}</div>}
  </>;
}

function RecordList({ records, title }: { records: unknown[]; title: string }) {
  if (!records.length) return <EmptyState icon={ClipboardList} title={`No ${title.toLowerCase()} found`} description="Records will appear here when they exist. This view does not display sample or placeholder activity." />;
  return <div className="grid gap-3">{records.map((item, i) => <RecordCard key={String((item as any)?.id ?? i)} value={item} />)}</div>;
}
function RecordCard({ value }: { value: unknown }) {
  if (value === null || typeof value !== 'object') return <div className="card p-4 text-sm text-muted">{String(value)}</div>;
  const record = value as Record<string, unknown>;
  const id = typeof record.id === 'string' ? record.id : undefined;
  const primary = String(record.name ?? record.reference ?? record.title ?? record.subject ?? record.fullName ?? record.code ?? record.action ?? 'Record');
  const status = String(record.status ?? record.stage ?? record.verificationState ?? '');
  const secondary = String(record.email ?? record.partnerName ?? record.creatorName ?? record.countryName ?? record.label ?? record.description ?? '');
  const detailPath = id ? `${window.location.pathname.replace(/\/$/, '')}/${id}` : undefined;
  return <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="truncate text-sm font-semibold text-white">{primary}</h3>{status ? <StatusBadge status={status} /> : null}</div>{secondary ? <p className="mt-1 truncate text-xs text-muted">{secondary}</p> : null}<p className="mt-1 text-[11px] text-slate-500">{String(record.reference ?? id ?? '')}</p></div><div className="flex shrink-0 items-center gap-3">{typeof record.proposedCompensationCents === 'number' ? <span className="text-sm font-bold text-white">{formatMoney(record.proposedCompensationCents, String(record.currency ?? 'USD'))}</span> : null}{typeof record.updatedAt === 'string' ? <span className="text-xs text-muted">{relativeTime(record.updatedAt)}</span> : null}{detailPath ? <Link to={detailPath} className={buttonClass('secondary', 'sm')}>Open <ArrowRight className="h-3.5 w-3.5" /></Link> : null}</div></div>;
}
function RecordBlock({ name, value }: { name: string; value: unknown }) {
  if (Array.isArray(value)) return <section className="card p-5"><h2 className="mb-3 text-sm font-semibold text-white">{humanize(name)}</h2>{value.length ? <div className="space-y-2">{value.map((item, i) => <RecordCard key={String((item as any)?.id ?? i)} value={item} />)}</div> : <p className="text-sm text-muted">No records.</p>}</section>;
  if (value && typeof value === 'object') return <section className="card p-5"><h2 className="mb-4 text-sm font-semibold text-white">{humanize(name)}</h2><DefinitionList items={Object.entries(value as Record<string, unknown>).filter(([, v]) => v === null || ['string','number','boolean'].includes(typeof v)).map(([k, v]) => ({ label: humanize(k), value: typeof v === 'boolean' ? v ? 'Yes' : 'No' : v == null || v === '' ? '—' : String(v) }))} /></section>;
  return <section className="card p-5"><h2 className="text-sm font-semibold text-white">{humanize(name)}</h2><p className="mt-2 text-sm text-slate-200">{value == null ? '—' : String(value)}</p></section>;
}

interface StaffDashboard {
  generatedAt: string;
  kpis: Record<string, number>;
  pipeline: Array<{ stage: string; label: string; count: number }>;
  partnerAlerts: Array<{ id: string; name: string; issue: string; detail: string }>;
  complianceBlocked: Array<{ id: string; reference: string; partnerName: string; creatorName: string; stageLabel: string; reasons: string[] }>;
  recentApplications: Array<{ id: string; reference: string; status: string; statusLabel: string; submittedAt: string | null; creatorName: string; creatorEmail: string; country: string; followers: number }>;
  recentActivity: Array<{ id: string; opportunityId: string; reference: string; partnerName: string; creatorName: string; fromLabel: string | null; toLabel: string; note: string | null; changedBy: string; createdAt: string }>;
  revenue: Array<{ currency: string; outstandingCommissionCents: number; paidCommissionCents: number; outstandingPayoutCents: number }> | null;
  permissions: Record<string, boolean>;
}
export function StaffOverview() {
  const q = useQuery({ queryKey: ['staff', 'dashboard'], queryFn: () => http.get<StaffDashboard>('/api/staff/dashboard') });
  if (q.isLoading) return <PageSkeleton />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const cards = [
    ['Pending review', d.kpis.pendingReview, ClipboardList, 'amber', '/staff/applications'],
    ['Under review', d.kpis.underReview, Activity, 'blue', '/staff/applications'],
    ['Approved creators', d.kpis.approvedCreators, Users, 'green', '/staff/creators'],
    ['Open opportunities', d.kpis.openOpportunities, Handshake, 'cyan', '/staff/opportunities'],
    ['Active partnerships', d.kpis.activePartnerships, Building2, 'violet', '/staff/opportunities'],
    ['Unread messages', d.kpis.unreadMessages, MessageSquareText, 'blue', '/staff/messages'],
    ['Compliance blocked', d.kpis.complianceBlockedCount, ShieldAlert, 'red', '/staff/opportunities'],
    ['New contact messages', d.kpis.newContactMessages, Inbox, 'amber', '/staff/contact'],
  ] as const;
  return <div>
    <PageHeader title="Staff overview" description={`Live operational summary · generated ${formatDateTime(d.generatedAt)}`} />
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards.map(([label, value, icon, tone, to]) => <KpiCard key={label} label={label} value={value} icon={icon} tone={tone as any} to={to} />)}</div>
    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <section className="card p-5"><div className="mb-4 flex items-center justify-between"><h2 className="text-base font-semibold text-white">Application pipeline</h2><Link to="/staff/applications" className="link text-xs">Open applications</Link></div>{d.pipeline.length ? <div className="space-y-3">{d.pipeline.map((x) => <div key={x.stage} className="flex items-center justify-between gap-3 border-b border-line/70 pb-2 last:border-0"><span className="text-sm text-slate-300">{x.label}</span><Badge tone={x.count ? 'blue' : 'neutral'}>{x.count}</Badge></div>)}</div> : <EmptyState title="No pipeline data" description="Application stages will appear here when applications exist." className="border-0 py-6" />}</section>
      <section className="card p-5"><div className="mb-4 flex items-center justify-between"><h2 className="text-base font-semibold text-white">Recent applications</h2><Link to="/staff/applications" className="link text-xs">View all</Link></div>{d.recentApplications.length ? <div className="space-y-3">{d.recentApplications.map((a) => <Link key={a.id} to={`/staff/applications/${a.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface/50 p-3 hover:border-brand/40"><div className="min-w-0"><p className="truncate text-sm font-semibold text-white">{a.creatorName}</p><p className="mt-0.5 truncate text-xs text-muted">{a.reference} · {countryName(a.country)} · {a.followers.toLocaleString()} followers</p></div><StatusBadge status={a.status} label={a.statusLabel} /></Link>)}</div> : <EmptyState icon={ClipboardList} title="No applications yet" description="New submissions will appear here. No sample metrics are displayed." className="border-0 py-6" />}</section>
      <section className="card p-5"><h2 className="mb-4 text-base font-semibold text-white">Compliance items needing attention</h2>{d.complianceBlocked.length ? <div className="space-y-3">{d.complianceBlocked.map((o) => <Link key={o.id} to={`/staff/opportunities/${o.id}`} className="block rounded-xl border border-rose-500/20 bg-rose-500/[0.04] p-3"><div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-semibold text-white">{o.partnerName} · {o.creatorName}</p><Badge tone="red">{o.stageLabel}</Badge></div><p className="mt-1 text-xs text-muted">{o.reference} · {o.reasons.join('; ')}</p></Link>)}</div> : <EmptyState icon={BadgeCheck} title="No blocked opportunities" description="This reflects the current compliance engine output; human review is still required." className="border-0 py-6" />}</section>
      <section className="card p-5"><div className="mb-4 flex items-center justify-between"><h2 className="text-base font-semibold text-white">Revenue snapshot</h2><Link to="/staff/revenue" className="link text-xs">View ledger</Link></div>{d.revenue?.length ? <div className="space-y-3">{d.revenue.map((r) => <div key={r.currency} className="grid gap-3 rounded-xl border border-line bg-surface/50 p-3 sm:grid-cols-3"><div><p className="text-xs text-muted">{r.currency} commission outstanding</p><p className="mt-1 text-sm font-bold text-white">{formatMoney(r.outstandingCommissionCents, r.currency)}</p></div><div><p className="text-xs text-muted">Commission paid</p><p className="mt-1 text-sm font-bold text-emerald-300">{formatMoney(r.paidCommissionCents, r.currency)}</p></div><div><p className="text-xs text-muted">Creator payouts due</p><p className="mt-1 text-sm font-bold text-amber-300">{formatMoney(r.outstandingPayoutCents, r.currency)}</p></div></div>)}</div> : <EmptyState icon={Wallet} title="No revenue recorded" description="Revenue figures appear after executed contracts and payment records are created." className="border-0 py-6" />}</section>
    </div>
  </div>;
}

interface ThreadSummary { id: string; subject: string; applicationReference?: string | null; lastMessageAt?: string | null; createdAt: string; unread?: boolean; lastMessage?: { preview: string; senderIsStaff?: boolean; internal?: boolean; createdAt: string }; creator?: { fullName: string; email: string }; }
interface ThreadResponse { id: string; subject: string; applicationReference?: string | null; creator?: { fullName: string; email: string }; application?: { reference: string } | null; opportunity?: { reference: string } | null; messages: ThreadMessage[]; }
interface MessageRecipient { id: string; fullName: string; email: string; roleKey: string; roleName: string; isStaff: boolean; }
function Messages({ staff }: { staff: boolean }) {
  const { threadId } = useParams();
  const prefix = staff ? '/api/staff' : '/api/creator';
  const listQuery = useQuery({ queryKey: [staff ? 'staff' : 'creator', 'threads'], queryFn: () => http.get<{ items: ThreadSummary[] }>(`${prefix}/threads`), refetchInterval: 30_000 });
  const threadQuery = useQuery({ queryKey: [staff ? 'staff' : 'creator', 'thread', threadId], queryFn: () => http.get<ThreadResponse>(`${prefix}/threads/${encodeURIComponent(threadId!)}`), enabled: !!threadId });
  const qc = useQueryClient();
  const toast = useToast();
  const { user, can } = useAuth();
  const current = threadQuery.data;
  const navigate = useNavigate();
  const [newThreadOpen, setNewThreadOpen] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newBody, setNewBody] = useState('');
  const [recipientSearch, setRecipientSearch] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const recipientQuery = useQuery({
    queryKey: ['staff', 'message-users', recipientSearch.trim()],
    queryFn: () => http.get<{ items: MessageRecipient[] }>(`/api/staff/message-users?q=${encodeURIComponent(recipientSearch.trim())}`),
    enabled: staff && newThreadOpen && recipientSearch.trim().length >= 2,
  });
  const startThread = useMutation({
    mutationFn: () => staff
      ? http.post<{ id: string }>('/api/staff/threads', { recipientUserId: recipientId, subject: newSubject, body: newBody })
      : http.post<{ id: string }>('/api/creator/threads', { subject: newSubject, body: newBody }),
    onSuccess: async (result) => {
      await qc.invalidateQueries({ queryKey: [staff ? 'staff' : 'creator', 'threads'] });
      setNewThreadOpen(false);
      setNewSubject('');
      setNewBody('');
      setRecipientSearch('');
      setRecipientId('');
      navigate(`${staff ? '/staff' : '/app'}/messages/${result.id}`);
      toast.success('Conversation started');
    },
    onError: (err) => toast.error('Could not start conversation', errorMessage(err)),
  });
  const send = async (payload: { body: string; internal: boolean; attachmentIds: string[] }) => {
    await http.post(`${prefix}/threads/${encodeURIComponent(threadId!)}/messages`, staff ? { body: payload.body, internal: payload.internal, attachmentIds: payload.attachmentIds } : { body: payload.body, attachmentIds: payload.attachmentIds });
    await qc.invalidateQueries({ queryKey: [staff ? 'staff' : 'creator', 'thread', threadId] });
    await qc.invalidateQueries({ queryKey: [staff ? 'staff' : 'creator', 'threads'] });
    toast.success(payload.internal ? 'Internal note saved' : 'Message sent');
  };
  if (listQuery.isLoading || (threadId && threadQuery.isLoading)) return <PageSkeleton />;
  if (listQuery.isError || (threadId && threadQuery.isError)) return <ErrorState error={listQuery.error ?? threadQuery.error} onRetry={() => { void listQuery.refetch(); if (threadId) void threadQuery.refetch(); }} />;
  const items = listQuery.data?.items ?? [];
  return <>
  <div className="grid min-h-[calc(100vh-180px)] gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
    <section className="card flex min-h-0 flex-col overflow-hidden"><div className="flex items-center justify-between gap-2 border-b border-line p-4"><div><h1 className="text-lg font-semibold text-white">Messages</h1><p className="mt-1 text-xs text-muted">Private, secure conversations</p></div>{!staff || can('messages.send') ? <Button size="sm" variant="secondary" disabled={!staff && !user?.emailVerifiedAt} onClick={() => setNewThreadOpen(true)}>New message</Button> : null}</div>{items.length ? <div className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">{items.map((t) => <Link key={t.id} to={`${staff ? '/staff' : '/app'}/messages/${t.id}`} className={`block p-4 transition-colors hover:bg-white/[0.03] ${threadId === t.id ? 'bg-brand/[0.07]' : ''}`}><div className="flex items-start justify-between gap-2"><p className="truncate text-sm font-semibold text-white">{t.subject || 'Conversation'}</p>{t.unread ? <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-accent" aria-label="Unread" /> : null}</div>{staff && t.creator ? <p className="mt-1 text-xs text-muted">{t.creator.fullName}</p> : null}<p className="mt-1 line-clamp-2 text-xs text-muted">{t.lastMessage?.preview ?? 'No message preview'}</p><p className="mt-2 text-[10.5px] text-slate-500">{t.lastMessageAt ? relativeTime(t.lastMessageAt) : relativeTime(t.createdAt)}{t.applicationReference ? ` · ${t.applicationReference}` : ''}</p></Link>)}</div> : <EmptyState icon={Inbox} title="No conversations yet" description={staff ? 'Conversations with creators and team members will appear here. Use New message to start one.' : 'Messages from the BackerBridge team will appear here.'} className="m-3 border-0" />}</section>
    <section className="card flex min-h-[500px] min-w-0 flex-col overflow-hidden">{!threadId || !current ? <div className="flex flex-1 flex-col items-center justify-center p-8 text-center"><MessageSquareText className="h-8 w-8 text-muted" /><h2 className="mt-3 text-base font-semibold text-white">Select a conversation</h2><p className="mt-1 max-w-sm text-sm text-muted">Choose a message thread to read its history and reply securely.</p></div> : <><div className="border-b border-line p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-semibold text-white">{current.subject}</h2><p className="mt-1 text-xs text-muted">{staff ? `${current.creator?.fullName ?? 'Creator'} · ${current.creator?.email ?? ''}` : current.applicationReference ?? current.application?.reference ?? 'BackerBridge support'}</p></div><Link to={staff ? '/staff/messages' : '/app/messages'} className="text-xs text-brand-light hover:text-white">All messages</Link></div></div><div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5"><ThreadMessageList messages={current.messages ?? []} viewer={staff ? 'staff' : 'creator'} /></div><div className="border-t border-line p-3 sm:p-4"><MessageComposer onSend={send} uploadPath={`${prefix}/files`} deletePathBase={staff ? undefined : '/api/creator/files'} allowInternal={staff && can('messages.send')} disabled={!staff && !user?.emailVerifiedAt} disabledNote="Verify your email address before sending messages." /></div></>}</section>
  </div>
  <Modal open={newThreadOpen} onClose={() => setNewThreadOpen(false)} title="Start a conversation" description={staff ? 'Send a private message to an active creator or team member. Do not include passwords or sensitive identity documents.' : 'Send a private message to the BackerBridge team. Do not include passwords or sensitive identity documents.'} footer={<><Button variant="secondary" onClick={() => setNewThreadOpen(false)}>Cancel</Button><Button loading={startThread.isPending} disabled={newSubject.trim().length < 3 || !newBody.trim() || (staff && !recipientId)} onClick={() => startThread.mutate()}>Send message</Button></>}>
    <div className="space-y-4">
      {staff ? <Field label="Recipient" required hint="Search active accounts by name or email.">
        <Input value={recipientSearch} onChange={(e) => { setRecipientSearch(e.target.value); setRecipientId(''); }} placeholder="Search name or email…" autoComplete="off" />
        <div className="mt-2 max-h-44 overflow-y-auto rounded-xl border border-line bg-surface/40 p-1.5">
          {recipientSearch.trim().length < 2 ? <p className="px-2 py-2 text-xs text-muted">Type at least 2 characters to find a recipient.</p>
            : recipientQuery.isLoading ? <p className="px-2 py-2 text-xs text-muted">Searching…</p>
            : recipientQuery.isError ? <p className="px-2 py-2 text-xs text-rose-300">Search failed. Try again.</p>
            : !(recipientQuery.data?.items ?? []).length ? <p className="px-2 py-2 text-xs text-muted">No matching active accounts.</p>
            : recipientQuery.data!.items.map((person) => <button key={person.id} type="button" onClick={() => setRecipientId(person.id)} className={cn('flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors', recipientId === person.id ? 'bg-brand/15 text-white' : 'text-slate-200 hover:bg-white/[0.05]')}><span className="min-w-0"><span className="block truncate font-medium">{person.fullName}</span><span className="block truncate text-xs text-muted">{person.email}</span></span><Badge tone={person.isStaff ? 'blue' : 'neutral'}>{person.isStaff ? person.roleName : 'Creator'}</Badge></button>)}
        </div>
        {recipientId ? <p className="mt-2 text-xs text-emerald-300">Recipient selected.</p> : null}
      </Field> : null}
      <Field label="Subject" required><Input value={newSubject} onChange={(e) => setNewSubject(e.target.value)} maxLength={120} /></Field>
      <Field label="Message" required><Textarea rows={5} value={newBody} onChange={(e) => setNewBody(e.target.value)} maxLength={5000} /></Field>
    </div>
  </Modal>
  </>;
}
export function CreatorMessages() { return <Messages staff={false} />; }
export function StaffMessages() { return <Messages staff />; }

function OpportunityCard({ o, partnership = false }: { o: CreatorOpportunity; partnership?: boolean }) {
  const to = partnership ? `/app/partnerships/${o.id}` : `/app/opportunities/${o.id}`;
  return <Link to={to} className="card group flex flex-col gap-3 p-4 transition-colors hover:border-brand/40 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-white">{o.partnerName}</h3><StatusBadge status={o.stage} label={o.stageLabel} /></div><p className="mt-1 text-xs text-muted">{o.campaignTypeLabel} · {o.campaignDuration} · {o.reference}</p></div><div className="flex items-center justify-between gap-3 sm:justify-end"><span className="text-sm font-bold text-white">{formatMoney(o.contract?.valueCents ?? o.proposedCompensationCents, o.contract?.currency ?? o.currency)}</span><ArrowRight className="h-4 w-4 text-muted group-hover:text-white" /></div></Link>;
}
export function CreatorOpportunities() {
  const { id } = useParams(); const qc = useQueryClient(); const toast = useToast(); const [note, setNote] = useState('');
  const list = useQuery({ queryKey: ['creator', 'opportunities'], queryFn: () => http.get<{ items: CreatorOpportunity[] }>('/api/creator/opportunities'), enabled: !id });
  const detail = useQuery({ queryKey: ['creator', 'opportunity', id], queryFn: () => http.get<{ opportunity: CreatorOpportunity }>(`/api/creator/opportunities/${encodeURIComponent(id!)}`), enabled: !!id });
  const respond = useMutation({ mutationFn: (decision: 'ACCEPTED' | 'DECLINED') => http.post(`/api/creator/opportunities/${encodeURIComponent(id!)}/respond`, { decision, note }), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['creator', 'opportunity', id] }); void qc.invalidateQueries({ queryKey: ['creator', 'opportunities'] }); toast.success('Response recorded'); }, onError: (e) => toast.error('Could not respond', String(e)) });
  if (list.isLoading || detail.isLoading) return <PageSkeleton />;
  if (list.isError || detail.isError) return <ErrorState error={list.error ?? detail.error} onRetry={() => { void list.refetch(); void detail.refetch(); }} />;
  if (id) {
    const o = detail.data?.opportunity; if (!o) return <EmptyState title="Opportunity not found" />;
    return <><PageHeader title={o.partnerName} description={`${o.campaignTypeLabel} · reference ${o.reference}`} backTo="/app/opportunities" /><section className="card p-5"><div className="flex flex-wrap items-center justify-between gap-3"><StatusBadge status={o.stage} label={o.stageLabel} /><p className="font-display text-xl font-bold text-white">{formatMoney(o.proposedCompensationCents, o.currency)}</p></div><DefinitionList className="mt-5" items={[{label:'Campaign type',value:o.campaignTypeLabel},{label:'Duration',value:o.campaignDuration},{label:'Deliverables',value:o.deliverables},{label:'Created',value:formatDate(o.createdAt)}]} /></section>{o.canRespond ? <section className="card mt-5 p-5"><h2 className="text-base font-semibold text-white">Your response</h2><p className="mt-1 text-sm text-muted">Review the proposal and tell us whether you would like to proceed. Your response does not finalize a contract.</p><Field label="Optional note" className="mt-4"><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></Field><div className="mt-4 flex flex-wrap gap-2"><Button variant="success" loading={respond.isPending} onClick={() => respond.mutate('ACCEPTED')}>Accept offer</Button><Button variant="danger" loading={respond.isPending} onClick={() => respond.mutate('DECLINED')}>Decline offer</Button></div></section> : null}<Alert tone="info" className="mt-5">Private partner contact details and internal negotiation notes are not shown in this creator view.</Alert></>;
  }
  const items = list.data?.items ?? []; return <><PageHeader title="Opportunities" description="Review offers shared with you by the BackerBridge team." />{items.length ? <div className="space-y-3">{items.map((o) => <OpportunityCard key={o.id} o={o} />)}</div> : <EmptyState icon={Handshake} title="No opportunities yet" description="Suitable opportunities will appear here after your application is reviewed and a verified partner is identified." />}</>;
}

export function CreatorPartnerships() {
  const { id } = useParams(); const qc = useQueryClient(); const toast = useToast();
  const list = useQuery({ queryKey: ['creator', 'partnerships'], queryFn: () => http.get<{ items: CreatorOpportunity[] }>('/api/creator/partnerships'), enabled: !id });
  const detail = useQuery({ queryKey: ['creator', 'partnership', id], queryFn: () => http.get<{ partnership: CreatorOpportunity }>(`/api/creator/partnerships/${encodeURIComponent(id!)}`), enabled: !!id });
  const [signatureName, setSignatureName] = useState(''); const [confirmSign, setConfirmSign] = useState(false);
  const sign = useMutation({ mutationFn: (contractId: string) => http.post(`/api/creator/contracts/${encodeURIComponent(contractId)}/sign`, { signatureName, consent: true }), onSuccess: () => { setConfirmSign(false); void qc.invalidateQueries({ queryKey: ['creator','partnership',id] }); void qc.invalidateQueries({ queryKey: ['creator','partnerships'] }); toast.success('Agreement signed'); }, onError: (e) => toast.error('Unable to sign agreement', String(e)) });
  if (list.isLoading || detail.isLoading) return <PageSkeleton />;
  if (list.isError || detail.isError) return <ErrorState error={list.error ?? detail.error} onRetry={() => { void list.refetch(); void detail.refetch(); }} />;
  if (!id) { const items = list.data?.items ?? []; return <><PageHeader title="Partnerships" description="Track confirmed agreements, campaign details and deliverables." />{items.length ? <div className="space-y-3">{items.map((o) => <OpportunityCard key={o.id} o={o} partnership />)}</div> : <EmptyState icon={Handshake} title="No partnerships yet" description="When an agreement is finalized, your partnership and campaign records will appear here." />}</>; }
  const p = detail.data?.partnership; if (!p) return <EmptyState title="Partnership not found" />;
  return <><PageHeader title={p.partnerName} description={`${p.campaignTypeLabel} · ${p.reference}`} backTo="/app/partnerships" /><div className="grid gap-5 xl:grid-cols-2"><section className="card p-5"><div className="flex items-center justify-between gap-3"><h2 className="font-semibold text-white">Agreement</h2><StatusBadge status={p.contract?.status ?? p.stage} /></div>{p.contract ? <><DefinitionList className="mt-4" items={[{label:'Contract',value:p.contract.title},{label:'Value',value:formatMoney(p.contract.valueCents,p.contract.currency)},{label:'Payment terms',value:p.contract.paymentTerms ?? '—'},{label:'Effective date',value:p.contract.effectiveDate ? formatDate(p.contract.effectiveDate) : '—'},{label:'End date',value:p.contract.endDate ? formatDate(p.contract.endDate) : '—'},{label:'Disclosure terms',value:p.contract.disclosureTerms ?? '—'}]} />{p.contract.needsSignature ? <div className="mt-5 border-t border-line pt-4"><Alert tone="warning" title="Signature required">Review the agreement and disclosure terms before signing electronically.</Alert><Field label="Your full name" required className="mt-4"><Input value={signatureName} onChange={(e) => setSignatureName(e.target.value)} autoComplete="name" /></Field>{confirmSign ? <div className="mt-4 flex flex-wrap gap-2"><Button loading={sign.isPending} disabled={!signatureName.trim()} onClick={() => sign.mutate(p.contract!.id)}>Confirm signature</Button><Button variant="secondary" onClick={() => setConfirmSign(false)}>Cancel</Button></div> : <Button className="mt-4" disabled={!signatureName.trim()} onClick={() => setConfirmSign(true)}>Review and sign</Button>}</div> : null}</> : <p className="mt-3 text-sm text-muted">No agreement is available yet.</p>}</section><section className="card p-5"><h2 className="font-semibold text-white">Campaign & deliverables</h2>{p.campaign ? <div className="mt-4 space-y-3">{p.campaign.deliverables.map((d) => <DeliverableItem key={d.id} deliverable={d} onSubmitted={() => { void qc.invalidateQueries({ queryKey: ['creator','partnership',id] }); toast.success('Deliverable submitted'); }} />)}{!p.campaign.deliverables.length ? <p className="text-sm text-muted">No deliverables have been added to this campaign.</p> : null}</div> : <p className="mt-3 text-sm text-muted">Campaign setup is pending.</p>}</section></div></>;
}
function DeliverableItem({ deliverable, onSubmitted }: { deliverable: CreatorOpportunity['campaign'] extends infer C ? any : never; onSubmitted: () => void }) {
  const [note, setNote] = useState(''); const [url, setUrl] = useState(''); const [busy, setBusy] = useState(false); const toast = useToast();
  const d = deliverable as { id:string; title:string; description:string|null; dueDate:string|null; status:string; canSubmit:boolean; submissionNote:string|null; submissionUrl:string|null };
  const submit = async () => { setBusy(true); try { await http.post(`/api/creator/deliverables/${encodeURIComponent(d.id)}/submit`, { note, url: url || undefined }); onSubmitted(); } catch(e) { toast.error('Unable to submit deliverable', String(e)); } finally { setBusy(false); } };
  return <div className="rounded-xl border border-line bg-surface/50 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-white">{d.title}</p><StatusBadge status={d.status} /></div>{d.description ? <p className="mt-1 text-xs text-muted">{d.description}</p> : null}{d.dueDate ? <p className="mt-2 text-xs text-muted">Due {formatDate(d.dueDate)}</p> : null}{d.canSubmit ? <div className="mt-3 space-y-2"><Field label="Submission note"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field><Field label="Published content URL (optional)"><Input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></Field><Button size="sm" loading={busy} onClick={() => void submit()}>Submit deliverable</Button></div> : d.submissionNote || d.submissionUrl ? <p className="mt-3 text-xs text-muted">{d.submissionNote} {d.submissionUrl ? <a href={d.submissionUrl} target="_blank" rel="noreferrer" className="link">View submitted URL</a> : null}</p> : null}</div>;
}
