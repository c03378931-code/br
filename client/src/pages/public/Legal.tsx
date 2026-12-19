import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, FileText } from 'lucide-react';
import { PageHero } from '../../components/PublicLayout';

const LAST_UPDATED = '18 December 2026';

function LegalShell({
  title,
  eyebrow,
  intro,
  children,
}: {
  title: string;
  eyebrow: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <>
      <PageHero eyebrow={eyebrow} title={title} description={intro} />
      <section className="py-14 sm:py-16">
        <div className="container-bb grid gap-10 lg:grid-cols-[240px_1fr]">
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="card p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <FileText className="h-4 w-4 text-accent" aria-hidden /> Legal & Compliance
              </div>
              <p className="mt-1.5 text-xs text-muted">Last updated: {LAST_UPDATED}</p>
              <nav className="mt-4 flex flex-col gap-1 text-[13px]" aria-label="Legal documents">
                {[
                  { to: '/privacy-policy', label: 'Privacy Policy' },
                  { to: '/terms-of-service', label: 'Terms of Service' },
                  { to: '/cookie-policy', label: 'Cookie Policy' },
                  { to: '/responsible-marketing-policy', label: 'Responsible Marketing Policy' },
                  { to: '/eligibility-requirements', label: 'Eligibility Requirements' },
                ].map((l) => (
                  <Link key={l.to} to={l.to} className="rounded-lg px-2.5 py-2 text-muted transition-colors hover:bg-white/[0.04] hover:text-white">
                    {l.label}
                  </Link>
                ))}
              </nav>
            </div>
            <div className="mt-4 rounded-2xl border border-amber-500/25 bg-amber-500/[0.05] p-4 text-xs leading-relaxed text-amber-100/90">
              <AlertTriangle className="mb-2 h-4 w-4 text-amber-300" aria-hidden />
              These documents are templates prepared for the BackerBridge platform. They must be reviewed and adapted by a qualified lawyer or compliance
              professional for your operating jurisdictions before launch.
            </div>
          </aside>
          <article className="prose-bb min-w-0 max-w-3xl">{children}</article>
        </div>
      </section>
    </>
  );
}

export function PrivacyPolicy() {
  return (
    <LegalShell
      eyebrow="Legal"
      title="Privacy Policy"
      intro="How BackerBridge collects, uses, shares and protects personal information when you use our website and platform."
    >
      <p>
        This Privacy Policy explains how BackerBridge (“BackerBridge”, “we”, “us” or “our”) handles personal information collected through our website,
        creator accounts, application process and partnership management platform. We are committed to handling personal data lawfully, fairly and
        transparently.
      </p>

      <h2>1. Information we collect</h2>
      <ul>
        <li>
          <strong>Account information:</strong> full name, email address, country of residence, date of birth confirmation, password (stored only as a salted
          cryptographic hash), and two-factor authentication data if you enable it.
        </li>
        <li>
          <strong>Application information:</strong> preferred name, time zone, contact preference, social media profiles, follower and viewing statistics,
          audience geography and age distribution, engagement metrics, content languages, sponsorship preferences, motivations and supporting documents or
          analytics screenshots you upload.
        </li>
        <li>
          <strong>Partnership information:</strong> offers, decisions, contract signatures, campaign deliverables, payment records and messages exchanged with
          our team.
        </li>
        <li>
          <strong>Technical information:</strong> IP address, browser user agent, session identifiers, CSRF tokens and security/audit logs generated when you
          use the platform.
        </li>
        <li>
          <strong>Partner and contact information:</strong> if you contact us as an operator or enquirer, the details you provide, including business contact
          details and licensing information.
        </li>
      </ul>

      <h2>2. How we use information</h2>
      <ul>
        <li>To create and administer your account and authenticate you securely.</li>
        <li>To assess creator applications, verify eligibility, and make and record review decisions.</li>
        <li>To source and manage sponsorship opportunities, agreements, campaigns and payments.</li>
        <li>To verify operator licensing and maintain compliance records.</li>
        <li>To send transactional emails and in-platform notifications you have not opted out of where they are necessary to operate the service.</li>
        <li>To detect fraud, abuse and security incidents, enforce our terms and maintain audit trails.</li>
        <li>To comply with legal, regulatory and record-keeping obligations.</li>
      </ul>

      <h2>3. Legal bases</h2>
      <p>
        Depending on your jurisdiction, we process personal data on the basis of: performance of a contract with you (operating your account and the
        application process); our legitimate interests (operating and improving a compliant sponsorship brokerage, preventing fraud and securing the
        platform); your consent (where required, for example optional communications or analytics); and compliance with legal obligations.
      </p>

      <h2>4. Sharing of information</h2>
      <p>We do not sell personal information. We share information only as needed:</p>
      <ul>
        <li>
          <strong>With authorized BackerBridge staff</strong> under role-based access controls. Internal notes, compliance work product and negotiation records
          are restricted to staff and never shown in creator accounts.
        </li>
        <li>
          <strong>With licensed operators</strong> in the context of a specific opportunity — only the information reasonably necessary to evaluate and
          deliver the sponsorship. Private operator contact details are not disclosed to creators without authorization.
        </li>
        <li>
          <strong>With service providers</strong> who host our infrastructure, deliver email or provide security services under appropriate confidentiality
          obligations.
        </li>
        <li>
          <strong>Where required by law</strong>, regulation, court order or to protect the rights, safety and property of BackerBridge, our users or others.
        </li>
      </ul>

      <h2>5. International transfers</h2>
      <p>
        BackerBridge may process information in countries other than your own. Where we transfer personal data internationally, we take steps to ensure an
        appropriate level of protection through contractual safeguards and provider arrangements.
      </p>

      <h2>6. Data retention</h2>
      <p>
        We retain account and application data for as long as your account is active and as needed to evaluate your application. Partnership, contract,
        tax, compliance and audit records may be retained for longer periods where required by law or legitimate record-keeping needs. When data is no longer
        needed, we delete or anonymise it. Audit logs are immutable during their retention period by design.
      </p>

      <h2>7. Security</h2>
      <p>
        We use administrative, technical and organisational safeguards, including server-side authorisation, hashed passwords, session management, CSRF
        protection, rate limiting, encryption of sensitive secrets, private file storage, mandatory multi-factor authentication for staff and append-only
        audit logging. No method of transmission or storage is completely secure, and we cannot guarantee absolute security.
      </p>

      <h2>8. Your rights</h2>
      <p>
        Subject to applicable law, you may have the right to access, correct, delete, restrict or object to processing of your personal data, to data
        portability, and to withdraw consent. You can update some information directly in your account or contact us through our Contact page. You may also
        have the right to complain to your local data protection authority.
      </p>

      <h2>9. Children</h2>
      <p>
        The platform is not intended for anyone under 18 (or the minimum age required in their jurisdiction). We do not knowingly collect personal data from
        minors. If we become aware that a minor has registered, we will suspend the account and delete the data as appropriate.
      </p>

      <h2>10. Changes and contact</h2>
      <p>
        We may update this Privacy Policy from time to time; material changes will be communicated through the platform or by email where appropriate. For
        privacy questions or requests, please <Link to="/contact">contact us</Link>.
      </p>
    </LegalShell>
  );
}

export function TermsOfService() {
  return (
    <LegalShell
      eyebrow="Legal"
      title="Terms of Service"
      intro="The terms governing use of the BackerBridge website, creator accounts, application process and partnership management platform."
    >
      <p>
        These Terms of Service (“Terms”) form a binding agreement between you and BackerBridge governing your use of our website and platform (together, the
        “Services”). By registering an account or using the Services, you agree to these Terms. If you do not agree, do not use the Services.
      </p>

      <h2>1. The Services</h2>
      <p>
        BackerBridge is a sponsorship brokerage platform that connects eligible content creators with licensed online casino operators. We review
        applications, verify operator licensing, coordinate negotiations and provide tools to manage sponsorship agreements, campaigns and payments. BackerBridge
        is not a gambling operator, does not accept wagers and does not provide legal, tax or financial advice.
      </p>

      <h2>2. Eligibility and accounts</h2>
      <ul>
        <li>You must be at least 18 years old (or 21 where required for the relevant market or activity) and legally able to enter contracts in your jurisdiction.</li>
        <li>You must provide accurate, current and complete information and keep it up to date.</li>
        <li>You are responsible for safeguarding your credentials and for all activity under your account. Notify us promptly of suspected unauthorized access.</li>
        <li>Staff accounts are provisioned by invitation only and require multi-factor authentication. Attempting to access areas you are not authorized to use is prohibited.</li>
      </ul>

      <h2>3. Applications and eligibility decisions</h2>
      <ul>
        <li>Submitting an application does not create any entitlement to a sponsorship.</li>
        <li>Approval indicates that a creator has passed initial eligibility review and may be considered for opportunities. It is not a guarantee of sponsorship.</li>
        <li>We may request additional information, decline applications, suspend review or withdraw eligibility where information is inaccurate, incomplete or raises compliance concerns.</li>
        <li>All decisions are made by authorized staff. Automated scoring supports — and never replaces — human judgement.</li>
      </ul>

      <h2>4. Sponsorship opportunities and agreements</h2>
      <ul>
        <li>Opportunities are shared through your account and may be accepted or declined at your discretion.</li>
        <li>No sponsorship is binding until a written sponsorship agreement is executed by both the creator and the operator (or as otherwise set out in the agreement).</li>
        <li>Sponsorship agreements may contain additional terms regarding compensation, deliverables, disclosure requirements, responsible gambling messaging, payment, confidentiality, termination and commission payable to BackerBridge.</li>
        <li>You are responsible for performing your obligations under any agreement you sign and for complying with applicable platform rules and advertising law.</li>
      </ul>

      <h2>5. Compliance and responsible marketing</h2>
      <ul>
        <li>You must comply with our Responsible Marketing Policy and Eligibility Requirements, as updated from time to time.</li>
        <li>You must not target minors, misrepresent gambling or present it as a way to solve financial difficulties.</li>
        <li>All sponsored content must clearly disclose the commercial relationship and include responsible gambling messaging where required.</li>
        <li>We may suspend or cancel any application, opportunity or campaign where unresolved compliance requirements arise, without liability except as expressly provided in an executed agreement.</li>
      </ul>

      <h2>6. Content and acceptable use</h2>
      <p>You must not misuse the Services, including by:</p>
      <ul>
        <li>uploading unlawful, infringing, malicious or deceptive content;</li>
        <li>impersonating another person or misrepresenting your identity, audience metrics or affiliations;</li>
        <li>attempting to gain unauthorized access to accounts, data or systems, probing or bypassing security controls;</li>
        <li>using automated means to scrape, spam or overload the Services;</li>
        <li>uploading malware or files that do not match their stated format.</li>
      </ul>

      <h2>7. Documents and electronic signatures</h2>
      <p>
        Documents you upload remain yours, but you grant us a limited licence to store, review and share them with authorized staff and relevant operators as
        needed to provide the Services. Electronic signatures recorded in the platform are intended to be binding; you must ensure you are authorized to sign
        for the party you represent.
      </p>

      <h2>8. Fees and commission</h2>
      <p>
        Applying to BackerBridge is free for creators. Where BackerBridge is entitled to a commission or service fee, the rate and basis are disclosed in the
        applicable sponsorship agreement before it is signed.
      </p>

      <h2>9. Disclaimers and limitation of liability</h2>
      <p>
        The Services are provided “as is” and “as available”. To the maximum extent permitted by law, we disclaim implied warranties, including fitness for a
        particular purpose and non-infringement. We do not warrant that any operator is or will remain licensed, that any opportunity will be available, or
        that content will achieve any particular result. To the maximum extent permitted by law, BackerBridge will not be liable for indirect, incidental,
        special, consequential or punitive damages, or for loss of profits, revenue or data. Nothing in these Terms excludes liability that cannot lawfully
        be excluded.
      </p>

      <h2>10. Suspension and termination</h2>
      <p>
        We may suspend or terminate access to the Services at any time if you breach these Terms, if required for compliance or security reasons, or where an
        account is inactive or fraudulent. You may stop using the Services at any time. Provisions that by their nature should survive termination will
        survive.
      </p>

      <h2>11. Changes to these Terms</h2>
      <p>
        We may update these Terms from time to time. Material changes will be notified through the platform or by email. Continued use of the Services after
        changes take effect constitutes acceptance.
      </p>

      <h2>12. Governing law and contact</h2>
      <p>
        These Terms are governed by the laws of the jurisdiction in which BackerBridge is established, without regard to conflict-of-laws principles. Nothing
        in these Terms limits mandatory consumer protections available to you in your country of residence. Questions about these Terms can be sent via our{' '}
        <Link to="/contact">Contact page</Link>.
      </p>
    </LegalShell>
  );
}

export function CookiePolicy() {
  return (
    <LegalShell
      eyebrow="Legal"
      title="Cookie Policy"
      intro="How BackerBridge uses cookies and similar technologies to operate a secure, authenticated platform."
    >
      <p>
        This Cookie Policy explains how BackerBridge uses cookies and similar technologies when you visit our website or use the platform. Cookies are small
        text files stored on your device by your browser.
      </p>

      <h2>1. Cookies we use</h2>
      <p>BackerBridge is designed to operate with only strictly necessary cookies. We do not use advertising or third-party tracking cookies.</p>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Purpose</th>
            <th>Type</th>
            <th>Duration</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>bb_session</code>
            </td>
            <td>Maintains your authenticated session securely. HttpOnly; not readable by JavaScript.</td>
            <td>Strictly necessary</td>
            <td>Session / sliding expiry</td>
          </tr>
          <tr>
            <td>
              <code>bb_csrf</code>
            </td>
            <td>Double-submit protection token used to prevent cross-site request forgery on state-changing requests.</td>
            <td>Strictly necessary</td>
            <td>Up to 7 days</td>
          </tr>
          <tr>
            <td>
              <code>bb_mfa</code>
            </td>
            <td>Temporary challenge token issued between password verification and multi-factor authentication. HttpOnly.</td>
            <td>Strictly necessary</td>
            <td>Short-lived (minutes)</td>
          </tr>
        </tbody>
      </table>

      <h2>2. Local storage</h2>
      <p>
        We may use browser storage for limited functional purposes, such as retaining interface preferences. We do not use local storage to track you across
        other websites.
      </p>

      <h2>3. Third-party cookies</h2>
      <p>
        We do not set third-party advertising cookies. Fonts and application assets are served from our own infrastructure. If we introduce analytics or
        embedded third-party services in future, we will update this policy and request consent where required.
      </p>

      <h2>4. Managing cookies</h2>
      <p>
        Most browsers allow you to view, block or delete cookies through their settings. Because the cookies above are strictly necessary for signing in and
        protecting your account, blocking them will prevent you from logging in or using the platform.
      </p>

      <h2>5. Changes and contact</h2>
      <p>
        We may update this Cookie Policy from time to time. For questions, please <Link to="/contact">contact us</Link>.
      </p>
    </LegalShell>
  );
}

export function ResponsibleMarketingPolicy() {
  return (
    <LegalShell
      eyebrow="Compliance"
      title="Responsible Marketing Policy"
      intro="The standards every BackerBridge creator and operator partner is expected to meet when promoting online gambling services."
    >
      <p>
        BackerBridge operates in a heavily regulated category. This Responsible Marketing Policy sets out the minimum standards that apply to all sponsored
        content coordinated through the platform. Sponsorship agreements may impose additional requirements. Failure to comply may result in suspension of an
        opportunity, withholding of campaign activation and termination of a partnership.
      </p>

      <h2>1. Core principles</h2>
      <ul>
        <li>
          <strong>Never target minors.</strong> Gambling promotions must not be directed at, appeal to, or be placed where they are likely to be seen
          predominantly by people under 18, or under 21 in markets where that is the minimum age.
        </li>
        <li>
          <strong>Only permitted markets.</strong> Promotions must only be directed at audiences in jurisdictions covered by BackerBridge policy and by the
          operator’s verified licence.
        </li>
        <li>
          <strong>Honest and balanced claims.</strong> Do not mislead about odds, winnings, bonuses, risk or the likelihood of success. Do not imply gambling is
          a way to make money or solve financial problems.
        </li>
        <li>
          <strong>Clear disclosure.</strong> Every sponsored placement must be clearly identified as advertising in a way that is hard to miss.
        </li>
        <li>
          <strong>Responsible gambling messaging.</strong> Include responsible gambling information and links to support organisations where required by
          applicable law, regulation or the operator’s requirements.
        </li>
      </ul>

      <h2>2. Prohibited content and practices</h2>
      <ul>
        <li>Featuring or targeting minors, or using youth-oriented themes, characters or influencers to promote gambling.</li>
        <li>Suggesting that gambling is a source of income, an investment or a solution to debt or hardship.</li>
        <li>Pressuring viewers to gamble, or presenting gambling as a normal part of daily life without qualification.</li>
        <li>Promoting unlicensed operators or unverified brands.</li>
        <li>Failing to disclose a commercial relationship, or disguising paid promotion as independent opinion.</li>
        <li>Omitted or misleading terms on bonuses, “risk-free” bets or “guaranteed” wins.</li>
        <li>Content that appeals strongly to children or uses cartoon or game-style imagery designed to attract minors.</li>
      </ul>

      <h2>3. Platform-specific advertising rules</h2>
      <p>
        Social and video platforms impose their own restrictions on gambling-related promotion, some of which require prior authorization, age-gating or
        prohibit the content entirely. Creators are responsible for complying with the rules of each platform they publish on, and staff must confirm platform
        rules as part of the compliance review before any agreement is drafted.
      </p>

      <h2>4. Audience suitability thresholds</h2>
      <p>BackerBridge applies the following baseline thresholds at the application and opportunity level:</p>
      <ul>
        <li>Audiences with more than 5% of members under 18 are not eligible for gambling-related campaigns.</li>
        <li>For markets where the minimum age is 21, audiences with more than 15% of members under 21 are not eligible for that market.</li>
        <li>Applications must include primary audience countries and age distribution data; incomplete audience data blocks campaign progression.</li>
      </ul>

      <h2>5. Human review and compliance gates</h2>
      <p>
        Before a sponsorship agreement can be drafted, an authorized compliance reviewer must record written attestations covering: disclosure plan; responsible
        gambling messaging; platform advertising rules; creative and terms review; and jurisdiction restrictions. The platform blocks contract creation and
        campaign progression while these gates are unresolved, and does not allow staff to bypass them by simply changing a status.
      </p>

      <h2>6. Jurisdiction-specific requirements</h2>
      <p>
        Rules differ significantly between countries and even between states or provinces. BackerBridge maintains a jurisdiction register with baseline
        restrictions and minimum ages, but it is a configurable operational tool — not legal advice. A qualified legal or compliance professional must review
        jurisdiction-specific requirements and operator licence evidence before real-money gambling sponsorships become operational.
      </p>

      <h2>7. Reporting concerns</h2>
      <p>
        If you believe a BackerBridge campaign or creator is breaching this policy, please <Link to="/contact">contact us</Link> immediately. We investigate
        all reports and may pause campaigns while reviewing.
      </p>
    </LegalShell>
  );
}

export function EligibilityRequirements() {
  return (
    <LegalShell
      eyebrow="Compliance"
      title="Eligibility Requirements"
      intro="Who can apply to BackerBridge, what we assess, and the jurisdiction and age rules that determine whether a sponsorship can proceed."
    >
      <p>
        BackerBridge works only with creators and operators that can participate in regulated gaming sponsorships responsibly. The requirements below are
        applied during application review and again at the opportunity, compliance and contract stages. Meeting them does not guarantee a sponsorship.
      </p>

      <h2>1. Creator eligibility</h2>
      <ul>
        <li>
          <strong>Age:</strong> you must be at least 18 years old. For creators resident in the United States, and in any market where the minimum age for
          gambling or gambling advertising is higher, the minimum age is 21 (or the applicable higher age).
        </li>
        <li>
          <strong>Location:</strong> you must reside in a supported jurisdiction. We are unable to accept applications from residents of restricted
          jurisdictions.
        </li>
        <li>
          <strong>Platforms:</strong> you must maintain at least one active channel on a supported platform (YouTube, Twitch, Kick, TikTok, Instagram, X or
          another platform we approve) and provide accurate profile links and metrics.
        </li>
        <li>
          <strong>Audience:</strong> your audience must be predominantly adult, and your primary audience countries must be supported for the relevant
          sponsorship.
        </li>
        <li>
          <strong>Verification:</strong> you must verify your email address and be willing to provide supporting evidence of audience analytics or identity
          where reasonably requested.
        </li>
        <li>
          <strong>Content standards:</strong> your content must be lawful, original or properly licensed, and free from hate speech, harassment, sexual
          content involving minors, or other material unsuitable for brand sponsorship.
        </li>
      </ul>

      <h2>2. Restricted jurisdictions</h2>
      <p>
        BackerBridge does not support creator applications or partner operations connected with restricted jurisdictions. The current baseline restrictions
        include North Korea, Iran, Syria, Cuba, Russia and Belarus. Other jurisdictions may be restricted in the platform register from time to time. Where a
        creator’s residence or primary audience is in a restricted jurisdiction, the related opportunity is blocked automatically.
      </p>

      <h2>3. Audience age suitability</h2>
      <ul>
        <li>Under-18 audience share must not exceed <strong>5%</strong> for any gambling-related campaign.</li>
        <li>For markets with a minimum age of 21, the under-21 audience share must not exceed <strong>15%</strong> for that market.</li>
        <li>Audience age distribution and primary audience countries must be submitted before an application can be approved or an opportunity can proceed.</li>
        <li>Campaigns involving minors or audiences that fail applicable age suitability rules are never permitted.</li>
      </ul>

      <h2>4. Operator (partner) eligibility</h2>
      <ul>
        <li>The operator must hold, and provide authoritative evidence of, a valid gaming licence in every jurisdiction where it intends to promote.</li>
        <li>BackerBridge staff must complete a formal verification recording licensing authority, licence number, source evidence, permitted jurisdictions, verification date and expiry date.</li>
        <li>No operator is automatically classified as licensed. A partner record without a current, valid verification can never be matched with an opportunity.</li>
        <li>Operators must be in <em>Verified</em> or <em>Active Partner</em> status and must have permitted jurisdictions covering the creator’s country and every primary audience country.</li>
        <li>Expired or revoked verifications immediately invalidate eligibility; opportunities affected are blocked and flagged for staff review.</li>
        <li>Operators must commit to responsible marketing, clear disclosure of BackerBridge’s commission arrangements and lawful promotion in their licensed markets.</li>
      </ul>

      <h2>5. Opportunity-level assessments</h2>
      <p>For every opportunity, the platform automatically evaluates and displays:</p>
      <ul>
        <li>Creator application is in an approved status (Approved, Partnership Sourcing, Opportunity Available or Partnership Confirmed).</li>
        <li>Creator meets the applicable age requirement for their own and their audience’s jurisdictions.</li>
        <li>Creator country and all primary audience countries are allowed and not restricted.</li>
        <li>Operator verification is valid, unexpired and in an eligible partner status.</li>
        <li>Audience data is complete and passes age suitability thresholds.</li>
        <li>Permitted operator jurisdictions cover the creator’s country and all audience countries.</li>
        <li>A compliance reviewer has completed all five required attestations with supporting notes.</li>
      </ul>

      <h2>6. Ongoing obligations</h2>
      <p>
        Eligibility is not a one-time check. Changes in your audience, country, platforms, content, or applicable law may affect your eligibility or an
        active campaign. You must notify BackerBridge promptly of any material change. Campaigns may be paused or terminated where continued performance would
        breach compliance requirements or platform rules.
      </p>

      <h2>7. Legal review requirement</h2>
      <p>
        The rules summarised here are a baseline operational policy. Gambling and advertising laws vary by country, state and platform and change frequently.
        A qualified legal or compliance professional must review jurisdiction-specific requirements, operator licence evidence and agreement terms before real
        gambling sponsorships become operational.
      </p>
    </LegalShell>
  );
}
