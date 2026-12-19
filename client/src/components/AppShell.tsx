import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronDown, LogOut, Menu, Settings, X, type LucideIcon } from 'lucide-react';
import { Logo } from './Logo';
import { Avatar, Badge } from './ui';
import { cn } from '../lib/format';
import { useAuth } from '../lib/auth';
import { useLockBody } from '../lib/hooks';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
  end?: boolean;
  section?: string;
}

export interface ShellProps {
  areaLabel: string;
  nav: NavItem[];
  settingsTo: string;
  notificationsTo: string;
  unreadNotifications?: number;
  banner?: ReactNode;
  children?: ReactNode;
}

function SidebarContent({ nav, onNavigate }: { nav: NavItem[]; onNavigate?: () => void }) {
  const sections: Array<{ name: string; items: NavItem[] }> = [];
  for (const item of nav) {
    const name = item.section ?? '';
    let group = sections.find((s) => s.name === name);
    if (!group) {
      group = { name, items: [] };
      sections.push(group);
    }
    group.items.push(item);
  }

  return (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4" aria-label="Dashboard navigation">
      {sections.map((section) => (
        <div key={section.name || 'main'}>
          {section.name ? <p className="mb-1.5 px-3 text-[10.5px] font-semibold tracking-[0.14em] text-slate-500 uppercase">{section.name}</p> : null}
          <div className="space-y-0.5">
            {section.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) => cn('nav-item', isActive && 'nav-item-active')}
              >
                <item.icon className="h-4.5 w-4.5 shrink-0" aria-hidden />
                <span className="flex-1 truncate">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="rounded-full bg-accent/15 px-1.5 py-0.5 text-[10.5px] font-bold text-cyan-200 tabular-nums">{item.badge > 99 ? '99+' : item.badge}</span>
                ) : null}
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

function UserMenu({ settingsTo }: { settingsTo: string }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  if (!user) return null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-transparent px-2 py-1.5 transition-colors hover:border-line hover:bg-white/[0.03]"
      >
        <Avatar name={user.fullName} className="h-8 w-8 text-[11px]" />
        <span className="hidden min-w-0 text-left md:block">
          <span className="block max-w-[150px] truncate text-[13px] font-semibold text-white">{user.fullName}</span>
          <span className="block text-[11px] text-muted">{user.role.name}</span>
        </span>
        <ChevronDown className={cn('h-4 w-4 text-muted transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-64 animate-fade-in overflow-hidden rounded-xl border border-line bg-card shadow-2xl shadow-black/50"
        >
          <div className="border-b border-line px-4 py-3">
            <p className="truncate text-sm font-semibold text-white">{user.fullName}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge tone="blue">{user.role.name}</Badge>
              {user.mfaEnabled ? <Badge tone="green">2FA on</Badge> : <Badge tone="amber">2FA off</Badge>}
            </div>
          </div>
          <div className="p-1.5">
            <Link
              to={settingsTo}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-slate-200 transition-colors hover:bg-white/[0.05] hover:text-white"
            >
              <Settings className="h-4 w-4 text-muted" aria-hidden /> Settings
            </Link>
            <button
              type="button"
              role="menuitem"
              onClick={async () => {
                setOpen(false);
                await logout();
                navigate('/login', { replace: true });
              }}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-rose-300 transition-colors hover:bg-rose-500/10 hover:text-rose-200"
            >
              <LogOut className="h-4 w-4" aria-hidden /> Sign out
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AppShell({ areaLabel, nav, settingsTo, notificationsTo, unreadNotifications = 0, banner, children }: ShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  useLockBody(mobileOpen);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-base">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] flex-col border-r border-line bg-surface/80 backdrop-blur-xl lg:flex">
        <div className="flex h-[68px] shrink-0 items-center border-b border-line px-5">
          <Link to={nav[0]?.to ?? '/'} className="flex flex-col items-start gap-0.5">
            <Logo className="h-8 w-auto" />
            <span className="ml-1 text-[9px] font-semibold tracking-[0.16em] text-muted uppercase">{areaLabel}</span>
          </Link>
        </div>
        <SidebarContent nav={nav} />
        <div className="shrink-0 border-t border-line p-3">
          <Link to="/" className="nav-item text-[13px]">
            ← Back to public website
          </Link>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-[90] lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-black/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] animate-slide-in flex-col border-r border-line bg-surface shadow-2xl">
            <div className="flex h-[68px] shrink-0 items-center justify-between border-b border-line px-5">
              <Link to={nav[0]?.to ?? '/'} className="flex items-center" onClick={() => setMobileOpen(false)}>
                <Logo className="h-8 w-auto max-w-[190px]" />
              </Link>
              <button type="button" className="btn-icon" onClick={() => setMobileOpen(false)} aria-label="Close navigation">
                <X className="h-5 w-5" />
              </button>
            </div>
            <SidebarContent nav={nav} onNavigate={() => setMobileOpen(false)} />
            <div className="shrink-0 border-t border-line p-3">
              <Link to="/" className="nav-item text-[13px]" onClick={() => setMobileOpen(false)}>
                ← Back to public website
              </Link>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Main column */}
      <div className="flex min-h-screen flex-col lg:pl-[264px]">
        <header className="sticky top-0 z-30 flex h-[68px] shrink-0 items-center justify-between gap-3 border-b border-line bg-base/85 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <button type="button" className="btn-icon lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation menu">
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-semibold text-white lg:hidden">BackerBridge</span>
            <span className="hidden text-[13px] text-muted lg:block">{areaLabel}</span>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <Link
              to={notificationsTo}
              className="btn-icon relative"
              aria-label={`Notifications${unreadNotifications > 0 ? ` (${unreadNotifications} unread)` : ''}`}
            >
              <Bell className="h-4.5 w-4.5" />
              {unreadNotifications > 0 ? (
                <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[9.5px] font-bold text-white ring-2 ring-base">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              ) : null}
            </Link>
            <div className="h-6 w-px bg-line" aria-hidden />
            <UserMenu settingsTo={settingsTo} />
          </div>
        </header>

        {banner}

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto w-full max-w-[1400px]">{children ?? <Outlet />}</div>
        </main>
      </div>
    </div>
  );
}
