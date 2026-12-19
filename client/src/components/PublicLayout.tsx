import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowRight, Gift, Menu, Snowflake, TreePine, X } from 'lucide-react';
import { Logo } from './Logo';
import { HolidaySnowfall } from './HolidaySnowfall';
import { cn } from '../lib/format';
import { useAuth } from '../lib/auth';

const NAV_LINKS = [
  { to: '/', label: 'Home', end: true },
  { to: '/how-it-works', label: 'How It Works' },
  { to: '/for-creators', label: 'For Creators' },
  { to: '/for-partners', label: 'For Partners' },
  { to: '/about', label: 'About Us' },
  { to: '/faq', label: 'FAQ' },
  { to: '/contact', label: 'Contact' },
];

export function PublicLayout() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();
  const { user, isStaff, loading } = useAuth();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const dashboardLink = user ? (isStaff ? '/staff' : '/app') : null;

  return (
    <div className="holiday-shell flex min-h-screen flex-col bg-base">
      <HolidaySnowfall />
      <div className="holiday-announcement" role="note">
        <div className="container-bb flex min-h-9 items-center justify-center gap-2 text-center text-[11px] font-semibold tracking-wide text-slate-200 sm:text-xs">
          <Snowflake className="h-3.5 w-3.5 text-cyan-200" aria-hidden />
          <span>Season’s greetings from BackerBridge</span>
          <Gift className="h-3.5 w-3.5 text-rose-200" aria-hidden />
        </div>
      </div>
      <header
        className={cn(
          'sticky top-0 z-50 border-b transition-all duration-300',
          scrolled ? 'border-line/80 bg-base/85 shadow-lg shadow-black/20 backdrop-blur-xl' : 'border-transparent bg-transparent',
        )}
      >
        <div className="container-bb flex h-[72px] items-center justify-between gap-4">
          <Link to="/" className="shrink-0">
            <Logo />
          </Link>

          <nav className="hidden items-center gap-0.5 xl:flex" aria-label="Primary">
            {NAV_LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) =>
                  cn(
                    'rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors',
                    isActive ? 'text-white' : 'text-muted hover:bg-white/[0.04] hover:text-white',
                  )
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>

          <div className="hidden items-center gap-2.5 xl:flex">
            {!loading && dashboardLink ? (
              <Link to={dashboardLink} className="btn btn-secondary text-[13.5px]">
                Dashboard
              </Link>
            ) : (
              <Link to="/login" className="btn btn-ghost text-[13.5px]">
                Login
              </Link>
            )}
            <Link to="/register" className="btn btn-primary group text-[13.5px]">
              Apply Now
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </div>

          <button
            type="button"
            className="btn-icon xl:hidden"
            aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {open ? (
          <div className="animate-fade-in border-t border-line bg-surface/98 backdrop-blur-xl xl:hidden">
            <nav className="container-bb flex flex-col gap-1 py-4" aria-label="Mobile">
              {NAV_LINKS.map((link) => (
                <NavLink
                  key={link.to}
                  to={link.to}
                  end={link.end}
                  className={({ isActive }) =>
                    cn(
                      'rounded-xl px-3.5 py-2.5 text-[15px] font-medium transition-colors',
                      isActive ? 'bg-brand/12 text-white' : 'text-muted hover:bg-white/[0.04] hover:text-white',
                    )
                  }
                >
                  {link.label}
                </NavLink>
              ))}
              <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-line pt-4">
                {!loading && dashboardLink ? (
                  <Link to={dashboardLink} className="btn btn-secondary">
                    Dashboard
                  </Link>
                ) : (
                  <Link to="/login" className="btn btn-secondary">
                    Login
                  </Link>
                )}
                <Link to="/register" className="btn btn-primary">
                  Apply Now
                </Link>
              </div>
            </nav>
          </div>
        ) : null}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <PublicFooter />
    </div>
  );
}

export function PublicFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-line bg-surface/70">
      <div className="container-bb py-14">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Logo className="h-10 w-auto" />
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">
              BackerBridge is a sponsorship brokerage platform connecting eligible content creators with licensed online casino operators through
              structured, compliant and professionally managed partnerships.
            </p>
            <p className="mt-4 text-xs leading-relaxed text-slate-400">
              BackerBridge is not a gambling operator and does not accept wagers. All sponsorship partners are independently verified before any
              opportunity is shared.
            </p>
          </div>
          <div>
            <h3 className="text-[12px] font-semibold tracking-[0.14em] text-slate-300 uppercase">Company</h3>
            <ul className="mt-4 space-y-2.5 text-sm">
              {[
                { to: '/about', label: 'About Us' },
                { to: '/how-it-works', label: 'How It Works' },
                { to: '/for-creators', label: 'For Creators' },
                { to: '/for-partners', label: 'For Partners' },
                { to: '/contact', label: 'Contact' },
              ].map((l) => (
                <li key={l.to}>
                  <Link to={l.to} className="text-muted transition-colors hover:text-white">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-[12px] font-semibold tracking-[0.14em] text-slate-300 uppercase">Legal</h3>
            <ul className="mt-4 space-y-2.5 text-sm">
              {[
                { to: '/privacy-policy', label: 'Privacy Policy' },
                { to: '/terms-of-service', label: 'Terms of Service' },
                { to: '/cookie-policy', label: 'Cookie Policy' },
                { to: '/responsible-marketing-policy', label: 'Responsible Marketing Policy' },
                { to: '/eligibility-requirements', label: 'Eligibility Requirements' },
              ].map((l) => (
                <li key={l.to}>
                  <Link to={l.to} className="text-muted transition-colors hover:text-white">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-[12px] font-semibold tracking-[0.14em] text-slate-300 uppercase">Get Started</h3>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link to="/register" className="text-muted transition-colors hover:text-white">
                  Apply for Sponsorship
                </Link>
              </li>
              <li>
                <Link to="/login" className="text-muted transition-colors hover:text-white">
                  Creator Login
                </Link>
              </li>
              <li>
                <Link to="/faq" className="text-muted transition-colors hover:text-white">
                  Frequently Asked Questions
                </Link>
              </li>
              <li>
                <Link to="/contact" className="text-muted transition-colors hover:text-white">
                  Partner Enquiries
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 rounded-2xl border border-amber-500/20 bg-amber-500/[0.04] p-5 text-[13px] leading-relaxed text-slate-300">
          <strong className="font-semibold text-amber-200">Responsible gaming notice:</strong> Gambling involves financial risk and is not suitable
          for everyone. BackerBridge only coordinates sponsorships for lawful, age-appropriate audiences in permitted jurisdictions. A qualified legal
          or compliance professional must review jurisdiction-specific requirements before any real-money gambling sponsorship becomes operational.
          Creators must never target minors or promote gambling irresponsibly.
        </div>

        <div className="holiday-footer-note mt-6 flex items-center justify-center gap-2 rounded-xl border border-emerald-500/15 bg-emerald-500/[0.035] py-3 text-xs text-slate-300">
          <TreePine className="h-3.5 w-3.5 text-emerald-300" aria-hidden />
          <span>Wishing our creator community a safe and joyful holiday season.</span>
          <Snowflake className="h-3.5 w-3.5 text-cyan-200" aria-hidden />
        </div>

        <div className="mt-8 flex flex-col items-start justify-between gap-3 border-t border-line pt-6 text-xs text-slate-400 sm:flex-row sm:items-center">
          <p>© {year} BackerBridge. All rights reserved. Connecting Creators With Opportunity.</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <Link to="/privacy-policy" className="transition-colors hover:text-slate-300">
              Privacy
            </Link>
            <Link to="/terms-of-service" className="transition-colors hover:text-slate-300">
              Terms
            </Link>
            <Link to="/cookie-policy" className="transition-colors hover:text-slate-300">
              Cookies
            </Link>
            <Link to="/eligibility-requirements" className="transition-colors hover:text-slate-300">
              Eligibility
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}

/** Shared page hero for inner public pages. */
export function PageHero({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden border-b border-line/70">
      <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden />
      <div
        className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[820px] -translate-x-1/2 rounded-full bg-brand/20 blur-[120px]"
        aria-hidden
      />
      <div className="container-bb relative py-16 sm:py-20">
        {eyebrow ? <p className="eyebrow mb-4">{eyebrow}</p> : null}
        <h1 className="max-w-3xl text-4xl leading-[1.08] font-extrabold tracking-tight text-white sm:text-5xl">{title}</h1>
        {description ? <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">{description}</p> : null}
        {children ? <div className="mt-8">{children}</div> : null}
      </div>
    </section>
  );
}
