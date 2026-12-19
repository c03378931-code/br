import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  Briefcase,
  FileText,
  Handshake,
  LayoutDashboard,
  MailCheck,
  MessageSquareText,
  Settings,
  Sparkles,
} from 'lucide-react';
import { AppShell, type NavItem } from './AppShell';
import { http } from '../lib/api';
import { useAuth } from '../lib/auth';

interface ThreadSummary {
  id: string;
  unread?: boolean;
}

export function CreatorLayout() {
  const { user } = useAuth();

  const threadsQuery = useQuery({
    queryKey: ['creator', 'threads'],
    queryFn: () => http.get<{ items: ThreadSummary[] }>('/api/creator/threads'),
    refetchInterval: 30_000,
  });
  const notifQuery = useQuery({
    queryKey: ['account', 'notifications', 'unread-count'],
    queryFn: () => http.get<{ unreadCount: number }>('/api/account/notifications', { filter: 'unread', pageSize: 1 }),
    refetchInterval: 30_000,
  });

  const unreadMessages = (threadsQuery.data?.items ?? []).filter((t) => t.unread).length;
  const unreadNotifications = notifQuery.data?.unreadCount ?? 0;

  const nav: NavItem[] = [
    { to: '/app', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/app/application', label: 'My Application', icon: FileText },
    { to: '/app/opportunities', label: 'Opportunities', icon: Sparkles },
    { to: '/app/partnerships', label: 'Partnerships', icon: Handshake },
    { to: '/app/performance', label: 'Performance', icon: BarChart3 },
    { to: '/app/messages', label: 'Messages', icon: MessageSquareText, badge: unreadMessages },
    { to: '/app/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { to: '/app/settings', label: 'Settings', icon: Settings },
  ];

  void Briefcase;

  const banner =
    user && !user.emailVerifiedAt ? (
      <div className="border-b border-amber-500/25 bg-amber-500/[0.08] px-4 py-2.5 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2 text-[13px] text-amber-100">
          <span className="inline-flex items-center gap-2">
            <MailCheck className="h-4 w-4 shrink-0 text-amber-300" aria-hidden />
            Please verify your email address to submit your application and send messages.
          </span>
          <span className="flex items-center gap-3">
            <Link to="/app/settings" className="font-semibold text-amber-200 underline underline-offset-4 hover:text-white">
              Resend verification email
            </Link>
            {(import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV ? (
              <Link to="/dev/outbox" className="font-semibold text-amber-200 underline underline-offset-4 hover:text-white">
                Dev email outbox
              </Link>
            ) : null}
          </span>
        </div>
      </div>
    ) : null;

  return <AppShell areaLabel="Creator Portal" nav={nav} settingsTo="/app/settings" notificationsTo="/app/notifications" unreadNotifications={unreadNotifications} banner={banner} />;
}
