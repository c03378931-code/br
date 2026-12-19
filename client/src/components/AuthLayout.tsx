import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react';
import { Logo } from './Logo';

/** Split-screen layout for authentication pages. */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  wide,
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-base">
      <div className="pointer-events-none absolute -top-48 -left-40 h-[520px] w-[520px] rounded-full bg-brand/18 blur-[130px]" aria-hidden />
      <div className="pointer-events-none absolute -right-40 -bottom-40 h-[480px] w-[480px] rounded-full bg-accent/10 blur-[130px]" aria-hidden />

      <div className="relative mx-auto grid min-h-screen w-full max-w-[1240px] lg:grid-cols-[0.95fr_1.05fr]">
        {/* Brand panel */}
        <aside className="relative hidden flex-col justify-between overflow-hidden p-10 lg:flex xl:p-14">
          <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden />
          <Link to="/" className="relative inline-flex items-center">
            <Logo className="h-12 w-auto" />
          </Link>

          <div className="relative my-10 max-w-md">
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white/[0.03] px-3.5 py-1.5 text-xs text-slate-300">
              <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden /> A premium sponsorship brokerage
            </span>
            <h2 className="mt-6 font-display text-[34px] leading-[1.12] font-extrabold tracking-tight text-white xl:text-[40px]">
              Your Content.
              <br />
              <span className="gradient-text">Bigger Opportunities.</span>
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-muted">
              BackerBridge connects eligible content creators with regulated gaming brands, helping turn promising channels into professional partnerships.
            </p>

            <div className="mt-9 space-y-3.5">
              {[
                { icon: ShieldCheck, title: 'Compliance-first platform', text: 'Licence verification, jurisdiction rules and age-suitability gates built in.' },
                { icon: BadgeCheck, title: 'Human review of every application', text: 'Structured scoring supports our reviewers — it never replaces them.' },
                { icon: LockKeyhole, title: 'Secure by design', text: 'Protected sessions, private documents and role-based staff access.' },
              ].map((item) => (
                <div key={item.title} className="flex items-start gap-3.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-brand/25 bg-brand/10 text-brand-light">
                    <item.icon className="h-4 w-4" aria-hidden />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-white">{item.title}</p>
                    <p className="mt-0.5 text-[13px] text-muted">{item.text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <p className="relative text-xs text-slate-400">© {new Date().getFullYear()} BackerBridge. Play responsibly. 18+ only.</p>
        </aside>

        {/* Form panel */}
        <main className="flex flex-col px-5 py-8 sm:px-10 lg:justify-center lg:px-12 xl:px-20">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <Link to="/" className="inline-flex items-center">
              <Logo className="h-9 w-auto max-w-[190px]" />
            </Link>
            <Link to="/" className="text-[13px] font-medium text-muted hover:text-white">
              ← Back to site
            </Link>
          </div>
          <div className={wide ? 'mx-auto w-full max-w-xl' : 'mx-auto w-full max-w-[440px]'}>
            <div className="mb-7">
              <h1 className="text-[28px] leading-tight font-bold text-white sm:text-[32px]">{title}</h1>
              {subtitle ? <div className="mt-2 text-sm leading-relaxed text-muted">{subtitle}</div> : null}
            </div>
            {children}
            {footer ? <div className="mt-7 text-center text-sm text-muted">{footer}</div> : null}
            <div className="mt-8 hidden justify-center gap-4 text-xs text-slate-400 lg:flex">
              <Link to="/privacy-policy" className="hover:text-slate-300">
                Privacy Policy
              </Link>
              <span>·</span>
              <Link to="/terms-of-service" className="hover:text-slate-300">
                Terms of Service
              </Link>
              <span>·</span>
              <Link to="/eligibility-requirements" className="hover:text-slate-300">
                Eligibility
              </Link>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
