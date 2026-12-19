import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bell,
  Briefcase,
  CheckCircle2,
  Clock,
  FileText,
  Handshake,
  MapPin,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { Alert, Badge, Button, EmptyState, ErrorState, KpiCard, PageSkeleton, StatusBadge, buttonClass } from '../../components/ui';
import { http } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { countryName } from '../../lib/countries';
import { formatDate, formatMoney, relativeTime } from '../../lib/format';
import type { CreatorOpportunity } from '../../lib/creatorTypes';

interface DashboardResponse {
  profile: { fullName: string; email: string; emailVerified: boolean; preferredName: string | null; country: string; timezone: string };
  application: {
    id: string;
    reference: string;
    status: string;
    statusLabel: string;
    statusNote: string | null;
    submittedAt: string | null;
    updatedAt: string;
    revision: number;
    timeline: Array<{ id: string; fromStatus: string | null; fromLabel: string | null; toStatus: string; statusLabel: string; note: string | null; staffName: string | null; createdAt: string }>;
  } | null;
  representative: { fullName: string; roleName: string; assignedAt: string; contactMethod: string; latestUpdate: string | null } | null;
  stats: { unreadMessages: number; unreadNotifications: number; openOffers: number; activePartnerships: number; documents: number; opportunities: number };
  actions: Array<{ kind: string; title: string; description: string; link: string; cta: string }>;
  opportunities: CreatorOpportunity[];
  partnerships: CreatorOpportunity[];
  notifications: Array<{ id: string; type: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string }>;
}

const ACTION_ICONS: Record<string, typeof FileText> = {
  verify_email: ShieldCheck,
  application: FileText,
  info_required: FileText,
  offer: Sparkles,
  sign_contract: Handshake,
  deliverable: Briefcase,
};

export default function CreatorDashboard() {
  const { user } = useAuth();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['creator', 'dashboard'],
    queryFn: () => http.get<DashboardResponse>('/api/creator/dashboard'),
  });

  if (isLoading) return <PageSkeleton />;
  if (isError || !data) return <ErrorState error={error} onRetry={() => refetch()} />;

  const { profile, application, representative, stats, actions, opportunities, partnerships, notifications } = data;
  const firstName = profile.preferredName || profile.fullName.split(' ')[0] || 'there';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="space-y-6">
      {/* Welcome */}
      <section className="relative overflow-hidden rounded-3xl border border-line bg-gradient-to-br from-brand/15 via-card to-accent/[0.07] p-6 sm:p-8">
        <div className="hero-grid pointer-events-none absolute inset-0 opacity-50" aria-hidden />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="eyebrow">Creator Dashboard</p>
            <h1 className="mt-2.5 text-2xl font-bold text-white sm:text-3xl">
              {greeting}, {firstName}.
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-300">
              {application
                ? application.status === 'DRAFT'
                  ? 'Your application is in progress. Continue where you left off — your answers save automatically.'
                  : 'Track your application, review any offers and manage your partnerships from this dashboard.'
                : 'Welcome to BackerBridge. Start your sponsorship application to be considered for suitable partnerships.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Badge tone={profile.emailVerified ? 'green' : 'amber'} dot>
                {profile.emailVerified ? 'Email verified' : 'Email not verified'}
              </Badge>
              {application ? <StatusBadge status={application.status} label={application.statusLabel} /> : <Badge tone="neutral">No application yet</Badge>}
              {application?.reference ? <Badge tone="blue">Ref {application.reference}</Badge> : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link to="/app/application" className={buttonClass('primary')}>
              <FileText className="h-4 w-4" aria-hidden /> {application && application.status !== 'DRAFT' ? 'View application' : application ? 'Continue application' : 'Start application'}
            </Link>
            <Link to="/app/messages" className={buttonClass('secondary')}>
              <MessageSquareText className="h-4 w-4" aria-hidden /> Messages
            </Link>
          </div>
        </div>
      </section>

      {/* Action items */}
      {actions.length > 0 ? (
        <section>
          <h2 className="mb-3 text-base font-semibold text-white">Needs your attention</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {actions.map((a, i) => {
              const Icon = ACTION_ICONS[a.kind] ?? Sparkles;
              return (
                <div key={`${a.kind}-${i}`} className="card flex flex-col gap-3 p-4.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand/25 bg-brand/10 text-brand-light">
                      <Icon className="h-4.5 w-4.5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">{a.title}</p>
                      <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{a.description}</p>
                    </div>
                  </div>
                  <Link to={a.link} className={buttonClass('secondary', 'sm', 'shrink-0')}>
                    {a.cta} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Stats */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Open offers" value={stats.openOffers} icon={Sparkles} tone="cyan" hint={stats.openOffers ? 'Awaiting your response' : 'Nothing awaiting a decision'} to="/app/opportunities" />
        <KpiCard label="Active partnerships" value={stats.activePartnerships} icon={Handshake} tone="green" hint="Confirmed or active campaigns" to="/app/partnerships" />
        <KpiCard label="Unread messages" value={stats.unreadMessages} icon={MessageSquareText} tone="blue" hint="From the BackerBridge team" to="/app/messages" />
        <KpiCard label="Notifications" value={stats.unreadNotifications} icon={Bell} tone={stats.unreadNotifications ? 'amber' : 'neutral'} hint="Unread updates" to="/app/notifications" />
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-6">
          {/* Application status */}
          <section className="card p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-white">Application status</h2>
              <Link to="/app/application" className="text-[13px] font-medium text-brand-light hover:text-white">
                View details
              </Link>
            </div>
            {application ? (
              <>
                <div className="flex flex-wrap items-center gap-2.5">
                  <StatusBadge status={application.status} label={application.statusLabel} />
                  <span className="text-xs text-muted">
                    {application.submittedAt ? `Submitted ${formatDate(application.submittedAt)}` : `Last updated ${relativeTime(application.updatedAt)}`}
                  </span>
                </div>
                {application.statusNote ? (
                  <Alert tone={application.status === 'ADDITIONAL_INFO_REQUIRED' ? 'warning' : 'info'} className="mt-4">
                    {application.statusNote}
                  </Alert>
                ) : null}
                {application.timeline.length > 0 ? (
                  <ol className="mt-5 space-y-0">
                    {application.timeline.map((h, i) => (
                      <li key={h.id} className="relative flex gap-3.5 pb-5 last:pb-0">
                        {i < application.timeline.length - 1 ? <span className="absolute top-6 left-[9px] h-[calc(100%-16px)] w-px bg-line" aria-hidden /> : null}
                        <span className="relative z-10 mt-1 flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border border-brand/40 bg-base">
                          <span className="h-2 w-2 rounded-full bg-brand" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-100">{h.statusLabel}</p>
                          {h.note ? <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{h.note}</p> : null}
                          <p className="mt-0.5 text-[11.5px] text-slate-500">{relativeTime(h.createdAt)}{h.staffName ? ` · ${h.staffName}` : ''}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="mt-4 text-sm text-muted">No status updates yet. Your application history will appear here after you submit.</p>
                )}
              </>
            ) : (
              <EmptyState
                icon={FileText}
                title="No application started"
                description="Complete our six-section application so our team can assess your channels and audience."
                action={
                  <Link to="/app/application" className={buttonClass('primary')}>
                    Start your application
                  </Link>
                }
                className="border-0 py-6"
              />
            )}
          </section>

          {/* Assigned representative */}
          {representative ? (
            <section className="card p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-white">Your BackerBridge representative</h2>
                <Badge tone="blue">Assigned</Badge>
              </div>
              <div className="mt-4 flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand/15 text-sm font-bold text-brand-light" aria-hidden>
                  {representative.fullName.split(/\s+/).map((part: string) => part[0]).slice(0, 2).join('').toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">{representative.fullName}</p>
                  <p className="mt-0.5 text-xs text-muted">{representative.roleName} · assigned {formatDate(representative.assignedAt)}</p>
                  <p className="mt-2 text-xs text-slate-300">Preferred contact method: {({ EMAIL: 'Email', PHONE: 'Phone', OTHER: 'Other' } as Record<string, string>)[representative.contactMethod] ?? representative.contactMethod}</p>
                  {representative.latestUpdate ? <p className="mt-2 rounded-lg border border-line bg-surface/50 p-2.5 text-xs text-muted">Latest update: {representative.latestUpdate}</p> : null}
                </div>
              </div>
            </section>
          ) : null}

          {/* Opportunities */}
          <section className="card p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-white">Sponsorship opportunities</h2>
              <Link to="/app/opportunities" className="text-[13px] font-medium text-brand-light hover:text-white">
                View all
              </Link>
            </div>
            {opportunities.length === 0 ? (
              <EmptyState
                icon={Sparkles}
                title="No opportunities yet"
                description="Once your application is approved and our team identifies a suitable verified operator, offers will appear here for your review."
                className="border-0 py-6"
              />
            ) : (
              <div className="space-y-3">
                {opportunities.map((o) => (
                  <Link
                    key={o.id}
                    to={o.canRespond ? `/app/opportunities/${o.id}` : o.stage === 'CREATOR_REVIEWING_OFFER' || o.stage === 'COMPLIANCE_APPROVAL' || o.stage === 'DECLINED' || o.stage === 'ON_HOLD' ? `/app/opportunities/${o.id}` : `/app/partnerships/${o.id}`}
                    className="group flex flex-col gap-3 rounded-xl border border-line bg-surface/50 p-4 transition-colors hover:border-brand/40 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-white">{o.partnerName}</p>
                        <StatusBadge status={o.stage} label={o.stageLabel} />
                      </div>
                      <p className="mt-1 text-[13px] text-muted">
                        {o.campaignTypeLabel} · {o.campaignDuration} · Ref {o.reference}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <div className="text-right">
                        <p className="font-display text-base font-bold text-white tabular-nums">{formatMoney(o.proposedCompensationCents, o.currency)}</p>
                        <p className="text-[11px] text-muted">Proposed compensation</p>
                      </div>
                      <ArrowRight className="h-4 w-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-white" aria-hidden />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Partnerships */}
          <section className="card p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-white">Active partnerships</h2>
              <Link to="/app/partnerships" className="text-[13px] font-medium text-brand-light hover:text-white">
                View all
              </Link>
            </div>
            {partnerships.length === 0 ? (
              <EmptyState
                icon={Handshake}
                title="No partnerships yet"
                description="When you accept a suitable offer and the agreement is finalised, your partnership will be tracked here."
                className="border-0 py-6"
              />
            ) : (
              <div className="space-y-3">
                {partnerships.map((p) => (
                  <Link key={p.id} to={`/app/partnerships/${p.id}`} className="group block rounded-xl border border-line bg-surface/50 p-4 transition-colors hover:border-accent/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white">{p.partnerName}</p>
                      <StatusBadge status={p.stage} label={p.stageLabel} />
                    </div>
                    <p className="mt-1 text-[13px] text-muted">
                      {p.campaignTypeLabel} · {formatMoney(p.contract?.valueCents ?? p.proposedCompensationCents, p.contract?.currency ?? p.currency)}
                    </p>
                    {p.contract?.needsSignature ? (
                      <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                        <Clock className="h-3.5 w-3.5" aria-hidden /> Agreement awaiting your signature
                      </p>
                    ) : null}
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="space-y-6">
          {/* Account information */}
          <section className="card p-5 sm:p-6">
            <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-white">
              <User className="h-4.5 w-4.5 text-brand-light" aria-hidden /> Account information
            </h2>
            <dl className="space-y-3.5 text-sm">
              <div>
                <dt className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">Full name</dt>
                <dd className="mt-0.5 text-slate-100">{profile.fullName}</dd>
              </div>
              <div>
                <dt className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">Email</dt>
                <dd className="mt-0.5 flex flex-wrap items-center gap-2 break-all text-slate-100">
                  {profile.email}
                  {profile.emailVerified ? (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Verified
                    </span>
                  ) : (
                    <Link to="/app/settings" className="text-xs font-medium text-amber-300 underline underline-offset-2 hover:text-amber-200">
                      Verify now
                    </Link>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">Country</dt>
                <dd className="mt-0.5 flex items-center gap-1.5 text-slate-100">
                  <MapPin className="h-3.5 w-3.5 text-muted" aria-hidden /> {countryName(profile.country)}
                </dd>
              </div>
              <div>
                <dt className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">Time zone</dt>
                <dd className="mt-0.5 text-slate-100">{profile.timezone}</dd>
              </div>
            </dl>
            <Link to="/app/settings" className={buttonClass('secondary', 'sm', 'mt-5 w-full')}>
              Manage account settings
            </Link>
          </section>

          {/* Recent notifications */}
          <section className="card p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                <Bell className="h-4.5 w-4.5 text-accent" aria-hidden /> Recent notifications
              </h2>
              <Link to="/app/notifications" className="text-[13px] font-medium text-brand-light hover:text-white">
                View all
              </Link>
            </div>
            {notifications.length === 0 ? (
              <p className="py-4 text-sm text-muted">No notifications yet. Important account updates will appear here.</p>
            ) : (
              <ul className="divide-y divide-line">
                {notifications.map((n) => (
                  <li key={n.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start gap-2.5">
                      {!n.readAt ? <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" aria-label="Unread" /> : <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-transparent" />}
                      <div className="min-w-0 flex-1">
                        <p className={n.readAt ? 'text-[13px] text-slate-300' : 'text-[13px] font-semibold text-white'}>{n.title}</p>
                        {n.body ? <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted">{n.body}</p> : null}
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-500">{relativeTime(n.createdAt)}</span>
                          {n.link ? (
                            <Link to={n.link} className="text-[12px] font-medium text-brand-light hover:text-white">
                              Open
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.04] p-4 text-xs leading-relaxed text-amber-100/85">
            <strong className="font-semibold text-amber-200">Play it safe:</strong> BackerBridge will never ask for your account password by email or message.
            Sponsored content must always disclose the partnership and include responsible gambling messaging where required.
            {user?.email ? '' : ''}
          </div>
        </div>
      </div>
    </div>
  );
}
