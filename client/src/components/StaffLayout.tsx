import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  Building2,
  ClipboardList,
  FileSearch,
  Handshake,
  Inbox,
  LayoutDashboard,
  Link2,
  MessageSquareText,
  Settings,
  ShieldCheck,
  Star,
  Users,
  Users2,
  UserX,
  Wallet,
} from 'lucide-react';
import { AppShell, type NavItem } from './AppShell';
import { http } from '../lib/api';
import { useAuth } from '../lib/auth';

export function StaffLayout() {
  const { can } = useAuth();

  const threadsQuery = useQuery({
    queryKey: ['staff', 'threads', 'unread-count'],
    queryFn: () => http.get<{ unread: number }>('/api/staff/threads/unread-count'),
    enabled: can('messages.view'),
    refetchInterval: 30_000,
  });
  const notifQuery = useQuery({
    queryKey: ['account', 'notifications', 'unread-count'],
    queryFn: () => http.get<{ unreadCount: number }>('/api/account/notifications', { filter: 'unread', pageSize: 1 }),
    refetchInterval: 30_000,
  });

  const unreadMessages = threadsQuery.data?.unread ?? 0;
  const unreadNotifications = notifQuery.data?.unreadCount ?? 0;

  const nav: NavItem[] = [];
  // Main destinations first, then the complete creator pipeline in workflow order.
  if (can('dashboard.view')) nav.push({ to: '/staff', label: 'Overview', icon: LayoutDashboard, end: true });
  nav.push({ to: '/staff/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications });

  if (can('applications.view')) {
    nav.push({ to: '/staff/applications', label: 'Applications', icon: ClipboardList, section: 'Creator pipeline' });
    nav.push({ to: '/staff/assignments', label: 'My Assigned Creators', icon: Users2 });
  }
  if (can('creators.view')) nav.push({ to: '/staff/creators', label: 'Creators', icon: Users });
  if (can('partners.view')) nav.push({ to: '/staff/partners', label: 'Casino Partners', icon: Building2 });
  if (can('opportunities.view')) nav.push({ to: '/staff/opportunities', label: 'Opportunities & Matching', icon: Handshake });
  if (can('opportunities.view')) nav.push({ to: '/staff/affiliate-links', label: 'Affiliate Accounts', icon: Link2 });
  if (can('applications.review')) nav.push({ to: '/staff/reviews', label: 'Public Creator Reviews', icon: Star });

  if (can('messages.view')) {
    nav.push({ to: '/staff/messages', label: 'Messages', icon: MessageSquareText, badge: unreadMessages, section: 'Communication' });
    nav.push({ to: '/staff/contact', label: 'Contact Inbox', icon: Inbox });
  }
  if (can('revenue.view')) nav.push({ to: '/staff/revenue', label: 'Revenue', icon: Wallet, section: 'Business' });
  if (can('audit.view')) nav.push({ to: '/staff/audit-logs', label: 'Audit Logs', icon: FileSearch, section: 'Administration' });
  if (can('staff.manage')) nav.push({ to: '/staff/team', label: 'Staff & Roles', icon: ShieldCheck, section: 'Administration' });
  if (can('users.manage')) nav.push({ to: '/staff/users', label: 'User Accounts', icon: UserX });
  if (can('settings.manage')) nav.push({ to: '/staff/settings', label: 'Jurisdiction Rules', icon: Settings });

  void Activity;

  return <AppShell areaLabel="Staff Portal" nav={nav} settingsTo="/staff/notifications" notificationsTo="/staff/notifications" unreadNotifications={unreadNotifications} />;
}
