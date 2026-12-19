import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Scale, ShieldCheck } from 'lucide-react';
import { PageHero } from '../../components/PublicLayout';
import { Alert, Button, Field, Input, Textarea } from '../../components/ui';
import { ApiError, http } from '../../lib/api';

export default function AppealSuspension() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState(''); // honeypot
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setBanner(null);
    setErrors({});
    try {
      const res = await http.post<{ ok: boolean; message: string }>('/api/suspension-appeals', { email, message, website });
      setSent(res.message);
      setEmail('');
      setMessage('');
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      setBanner(err instanceof ApiError ? err.message : 'Unable to send your appeal. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PageHero
        eyebrow="Account appeal"
        title={
          <>
            Appeal a <span className="gradient-text">suspension.</span>
          </>
        }
        description="If your BackerBridge account was suspended and you believe it was a mistake, send us an appeal. Our team reviews every appeal and replies by email."
      />

      <section className="py-16 sm:py-20">
        <div className="container-bb grid gap-10 lg:grid-cols-[0.85fr_1.15fr]">
          <div className="space-y-4">
            <div className="card p-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand/10 text-brand-light">
                <Scale className="h-5 w-5" aria-hidden />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-white">How appeals work</h2>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-muted">
                <li>Use the email address on the suspended account.</li>
                <li>Explain what happened and why the suspension should be reconsidered.</li>
                <li>A staff member reviews your appeal and emails you the decision.</li>
                <li>If approved, your account is reactivated and you can sign in again.</li>
              </ul>
            </div>
            <div className="card p-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-300">
                <ShieldCheck className="h-5 w-5" aria-hidden />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-white">Temporary suspensions</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Temporary suspensions end automatically at the time shown in your suspension email. You do not need to appeal to regain access once it expires.
              </p>
            </div>
          </div>

          <div>
            {sent ? (
              <div className="card p-6 sm:p-8">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-300">
                  <CheckCircle2 className="h-5.5 w-5.5" aria-hidden />
                </span>
                <h2 className="mt-4 text-xl font-bold text-white">Appeal received</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">{sent}</p>
                <Link to="/" className="link mt-5 inline-block text-sm">
                  Return to the homepage
                </Link>
              </div>
            ) : (
              <form className="card space-y-5 p-6 sm:p-8" onSubmit={onSubmit} noValidate>
                <div>
                  <h2 className="text-xl font-bold text-white">Submit an appeal</h2>
                  <p className="mt-1 text-sm text-muted">We reply to the email address you enter here. Do not include passwords or identity documents.</p>
                </div>
                {banner ? <Alert tone="danger">{banner}</Alert> : null}
                <Field label="Email address on the account" required error={errors.email}>
                  <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" />
                </Field>
                <Field label="Why should we reconsider?" required hint="At least 10 characters." error={errors.message}>
                  <Textarea rows={6} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Explain what happened and anything we should take into account…" />
                </Field>
                <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} />
                <Button type="submit" size="lg" loading={submitting} disabled={!email.includes('@') || message.trim().length < 10}>
                  Send appeal
                </Button>
                <p className="text-xs leading-relaxed text-slate-400">
                  For privacy, we respond the same way whether or not an account exists. Check the email address you entered, including its spam folder.
                </p>
              </form>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
