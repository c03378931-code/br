import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { AuthLayout } from '../../components/AuthLayout';
import { Alert, Button, Field, Input } from '../../components/ui';
import { ApiError, errorMessage, http } from '../../lib/api';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFields({});
    setSubmitting(true);
    try {
      const res = await http.post<{ ok: boolean; message: string }>('/api/auth/forgot-password', { email, website: '' });
      setSent(res.message);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setFields(err.fields);
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="Enter the email address linked to your account and we’ll send you a secure reset link."
      footer={
        <Link to="/login" className="font-semibold text-brand-light hover:text-white">
          ← Back to sign in
        </Link>
      }
    >
      <div className="card p-6 sm:p-7">
        {sent ? (
          <div className="flex flex-col items-center py-4 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
              <MailCheck className="h-7 w-7" aria-hidden />
            </span>
            <h2 className="mt-4 text-lg font-semibold text-white">Check your inbox</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">{sent}</p>
            <p className="mt-3 text-xs text-slate-400">The link expires in one hour. Check your spam folder if it does not arrive within a few minutes.</p>
            <Link to="/login" className="btn btn-secondary mt-6 w-full">
              Return to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-5" noValidate>
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <Field label="Email address" htmlFor="fp-email" required error={fields.email}>
              <Input id="fp-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" error={fields.email} />
            </Field>
            <Button type="submit" loading={submitting} className="w-full" size="lg">
              Send reset link
            </Button>
          </form>
        )}
      </div>
    </AuthLayout>
  );
}
