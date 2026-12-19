import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { AuthLayout } from '../../components/AuthLayout';
import { Alert, Button, Field, Input } from '../../components/ui';
import { ApiError, errorMessage, http } from '../../lib/api';
import { passwordProblems, passwordValid } from '../../lib/password';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const problems = passwordProblems(password);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFields({});
    if (!passwordValid(password)) {
      setError('Please choose a password that meets all the requirements below.');
      return;
    }
    if (password !== confirm) {
      setFields({ confirm: 'Passwords do not match.' });
      return;
    }
    setSubmitting(true);
    try {
      await http.post('/api/auth/reset-password', { token, password });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setFields(err.fields);
      setError(errorMessage(err, 'Unable to reset your password.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Choose a new password"
      subtitle="Your new password will replace the old one and sign out all existing sessions."
      footer={
        <Link to="/login" className="font-semibold text-brand-light hover:text-white">
          ← Back to sign in
        </Link>
      }
    >
      <div className="card p-6 sm:p-7">
        {!token ? (
          <Alert tone="danger" title="Reset link missing">
            This page needs a valid reset link. Please{' '}
            <Link to="/forgot-password" className="underline">
              request a new password reset
            </Link>
            .
          </Alert>
        ) : done ? (
          <div className="flex flex-col items-center py-4 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
              <CheckCircle2 className="h-7 w-7" aria-hidden />
            </span>
            <h2 className="mt-4 text-lg font-semibold text-white">Password updated</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">Your password has been changed and all previous sessions were signed out.</p>
            <Link to="/login" className="btn btn-primary mt-6 w-full">
              Sign in with your new password
            </Link>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-5" noValidate>
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <Field label="New password" htmlFor="rp-password" required error={fields.password}>
              <Input
                id="rp-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 10 characters"
                error={fields.password}
              />
              {password ? (
                <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                  {problems.map((p) => (
                    <li key={p.label} className={p.ok ? 'text-emerald-400' : 'text-muted'}>
                      {p.ok ? '✓' : '•'} {p.label}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Field>
            <Field label="Confirm new password" htmlFor="rp-confirm" required error={fields.confirm}>
              <Input
                id="rp-confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Repeat your new password"
                error={fields.confirm}
              />
            </Field>
            <Button type="submit" loading={submitting} className="w-full" size="lg" leftIcon={<KeyRound className="h-4 w-4" />}>
              Update password
            </Button>
          </form>
        )}
      </div>
    </AuthLayout>
  );
}
