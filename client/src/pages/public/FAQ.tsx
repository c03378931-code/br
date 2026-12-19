import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Search } from 'lucide-react';
import { PageHero } from '../../components/PublicLayout';
import { cn } from '../../lib/format';

interface FaqItem {
  q: string;
  a: string;
  category: string;
}

const FAQS: FaqItem[] = [
  {
    category: 'Applying',
    q: 'Who can apply to BackerBridge?',
    a: 'Content creators aged 18 or over (or 21 where required by the applicable market or platform) with an established presence on one or more supported platforms. Your audience must be predominantly adult and located in jurisdictions that BackerBridge can support for gaming-related sponsorships. Full details are set out in our Eligibility Requirements.',
  },
  {
    category: 'Applying',
    q: 'Does applying cost anything?',
    a: 'No. Creating an account and submitting an application is free. BackerBridge earns an agreed commission from the operator side when a sponsorship agreement is executed; this is disclosed in the sponsorship agreement.',
  },
  {
    category: 'Applying',
    q: 'How long does the application take?',
    a: 'Most creators complete the six sections in around 15–20 minutes if they have their analytics to hand. Your progress saves automatically, so you can leave and return at any time before submitting.',
  },
  {
    category: 'Applying',
    q: 'What happens after I submit?',
    a: 'Your application receives a unique reference and its status changes to Pending Review. Authorized staff are notified, and a reviewer will assess your application — moving it to Under Review. If we need more information we will request it through your account and dashboard.',
  },
  {
    category: 'Applying',
    q: 'Does approval guarantee a sponsorship?',
    a: 'No. Approval means you have passed our initial eligibility review and are eligible to be considered for suitable opportunities. Sponsorships depend on a verified operator being active in your audience’s markets and on mutually acceptable terms.',
  },
  {
    category: 'Eligibility & Compliance',
    q: 'Why do you ask for audience age distribution?',
    a: 'Gambling marketing must not target minors. We assess the share of your audience under 18 and, for markets where the minimum age is 21, the share under 21. Campaigns whose audiences fail applicable age suitability thresholds are blocked by the platform.',
  },
  {
    category: 'Eligibility & Compliance',
    q: 'Which countries are supported?',
    a: 'Support depends on two things: whether the creator’s country and audience markets are supported by BackerBridge policy, and whether the operator holds a valid licence covering those jurisdictions. Some jurisdictions are restricted outright, and operators cannot be matched where their permitted jurisdictions do not cover your audience.',
  },
  {
    category: 'Eligibility & Compliance',
    q: 'How do you verify casino operators?',
    a: 'No partner is automatically classified as licensed. A compliance reviewer records the licensing authority, licence number, official source evidence, permitted jurisdictions, verification date and expiry date. If a verification expires or is revoked, related opportunities are automatically blocked until resolved.',
  },
  {
    category: 'Eligibility & Compliance',
    q: 'Who reviews the compliance requirements?',
    a: 'Our staff complete structured compliance attestations covering disclosure plans, responsible gambling messaging, platform advertising rules, creative and terms review, and jurisdiction restrictions before an agreement can be drafted. A qualified legal or compliance professional must independently review jurisdiction-specific requirements before real-money sponsorships become operational.',
  },
  {
    category: 'Opportunities & Campaigns',
    q: 'How will I know when there is an opportunity for me?',
    a: 'When an offer is ready for your review, you will see it in your dashboard, receive a notification, and can open it under Opportunities. You can accept or decline — nothing progresses without your decision.',
  },
  {
    category: 'Opportunities & Campaigns',
    q: 'What happens after I accept an offer?',
    a: 'Our compliance team completes the required checks, prepares the sponsorship agreement and sends it to you for electronic signature in your account. Once both parties have signed, the partnership is confirmed and the campaign can be planned and activated.',
  },
  {
    category: 'Opportunities & Campaigns',
    q: 'What disclosures are required in sponsored content?',
    a: 'All sponsored content must clearly disclose the commercial relationship (for example, “Ad” or “Sponsored by…”) in line with platform rules and applicable advertising law, and must include responsible gambling messaging where required. Specific obligations are set out in your agreement and campaign instructions.',
  },
  {
    category: 'Opportunities & Campaigns',
    q: 'Who can see my personal information?',
    a: 'Your application and documents are visible only to you and authorized BackerBridge staff with the relevant permissions. Operators see the information needed to evaluate a sponsorship; private partner contacts, internal notes and negotiation records are never exposed to creators. See our Privacy Policy for details.',
  },
  {
    category: 'Account & Security',
    q: 'How do I keep my account secure?',
    a: 'Use a strong, unique password of at least 10 characters with upper and lower case letters and a number. We also support optional two-factor authentication for creators, and mandatory multi-factor authentication for all staff accounts.',
  },
  {
    category: 'Account & Security',
    q: 'Can I delete my account or data?',
    a: 'You can contact us to request access, correction or deletion of your personal data, subject to legal and record-keeping obligations. See the Privacy Policy and Contact page for how to get in touch.',
  },
];

const CATEGORIES = ['All', 'Applying', 'Eligibility & Compliance', 'Opportunities & Campaigns', 'Account & Security'];

export default function FAQ() {
  const [cat, setCat] = useState('All');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<number | null>(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FAQS.filter((f) => (cat === 'All' || f.category === cat) && (!q || f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q)));
  }, [cat, query]);

  return (
    <>
      <PageHero
        eyebrow="FAQ"
        title={
          <>
            Questions, <span className="gradient-text">answered clearly.</span>
          </>
        }
        description="Everything you need to know about applying, eligibility, compliance, opportunities and account security. Can’t find what you are looking for? Our team is happy to help."
      />

      <section className="py-16 sm:py-20">
        <div className="container-bb max-w-4xl">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCat(c)}
                  className={cn(
                    'cursor-pointer rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors',
                    cat === c ? 'border-brand bg-brand text-white' : 'border-line bg-surface text-muted hover:border-slate-600 hover:text-white',
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="relative sm:w-60">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search questions…"
                aria-label="Search frequently asked questions"
                className="input py-2 pl-9 text-[13.5px]"
              />
            </div>
          </div>

          <div className="mt-8 space-y-3">
            {filtered.length === 0 ? (
              <div className="card p-10 text-center">
                <p className="text-sm font-medium text-white">No questions match your search.</p>
                <p className="mt-1 text-sm text-muted">
                  Try a different term or{' '}
                  <Link to="/contact" className="link">
                    contact our team
                  </Link>
                  .
                </p>
              </div>
            ) : (
              filtered.map((f, i) => {
                const isOpen = open === i;
                return (
                  <div key={f.q} className={cn('card overflow-hidden transition-colors', isOpen && 'border-brand/35')}>
                    <button
                      type="button"
                      onClick={() => setOpen(isOpen ? null : i)}
                      aria-expanded={isOpen}
                      className="flex w-full cursor-pointer items-center justify-between gap-4 px-5 py-4.5 text-left sm:px-6"
                    >
                      <span>
                        <span className="mb-1 block text-[11px] font-semibold tracking-wider text-accent uppercase">{f.category}</span>
                        <span className="text-[15px] font-semibold text-white sm:text-base">{f.q}</span>
                      </span>
                      <ChevronDown className={cn('h-5 w-5 shrink-0 text-muted transition-transform duration-300', isOpen && 'rotate-180 text-brand-light')} aria-hidden />
                    </button>
                    <div className={cn('grid transition-all duration-300 ease-out', isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}>
                      <div className="overflow-hidden">
                        <p className="px-5 pb-5 text-sm leading-relaxed text-muted sm:px-6">{f.a}</p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="card mt-12 flex flex-col items-center justify-between gap-4 p-6 text-center sm:flex-row sm:text-left">
            <div>
              <h2 className="text-lg font-semibold text-white">Still have a question?</h2>
              <p className="mt-1 text-sm text-muted">Our team aims to respond to all enquiries within two business days.</p>
            </div>
            <Link to="/contact" className="btn btn-primary shrink-0 group">
              Contact Us <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
