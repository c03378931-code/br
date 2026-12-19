import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck, UserCheck } from 'lucide-react';
import { AuthLayout } from '../../components/AuthLayout';
import { Alert, Button, Field, Input, Spinner } from '../../components/ui';
import { ApiError, errorMessage, http } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { passwordProblems, passwordValid } from '../../lib/password';
import { useToast } from '../../lib/toast';

interface InviteInfo {
  fullName: string;
  email: string;
  roleName: string;
}

export default function AcceptInvite() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const started = useRef(false);
  const navigate = useNavigate();
  const { onAuthenticated } = useAuth();
  const toast = useToast();
  const problems = passwordProblems(password);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!token) {
      setLoadError('This invitation link is missing its token.');
      setLoading(false);
      return;
    }
    http
      .get<InviteInfo>(`/api/auth/invite/${encodeURIComponent(token)}`)
      .then((res) => setInfo(res))
      .catch((err) => setLoadError(errorMessage(err, 'This invitation link is invalid or has expired.')))
      .finally(() => setLoading(false));
  }, [token]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFields({});
    if (!passwordValid(password)) {
      setError('Please choose a password that meets all the requirements.');
      return;
    }
    if (password !== confirm) {
      setFields({ confirm: 'Passwords do not match.' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await http.post<{ mfaSetupRequired: boolean }>('/api/auth/accept-invite', { token, password });
      await onAuthenticated();
      toast.success('Invitation accepted', 'Your staff account is active. Set up two-factor authentication to continue.');
      navigate(res.mfaSetupRequired ? '/staff/mfa-setup' : '/staff', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.fields) setFields(err.fields);
      setError(errorMessage(err, 'Unable to accept the invitation.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Accept your staff invitation"
      subtitle="You have been invited to join the BackerBridge staff portal. Create a password to activate your account."
      footer={
        <Link to="/login" className="font-semibold text-brand-light hover:text-white">
          Already activated? Sign in
        </Link>
      }
    >
      <div className="card p-6 sm:p-7">
        {loading ? (
          <div className="flex items-center justify-center gap-3 py-10 text-sm text-muted">
            <Spinner className="h-5 w-5 text-brand" /> Checking invitation…
          </div>
        ) : loadError || !info ? (
          <Alert tone="danger" title="Invitation unavailable">
            {loadError ?? 'This invitation could not be found.'} Ask a Super Administrator to send a new invitation.
          </Alert>
        ) : (
          <form onSubmit={onSubmit} className="space-y-5" noValidate>
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <div className="flex items-start gap-3 rounded-xl border border-brand/20 bg-brand/[0.06] p-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-brand-light">
                <UserCheck className="h-4.5 w-4.5" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">{info.fullName}</p>
                <p className="truncate text-[13px] text-muted">{info.email}</p>
                <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent/10 px-2.5 py-0.5 text-[11.5px] font-semibold text-cyan-200">
                  <ShieldCheck className="h-3 w-3" aria-hidden /> {info.roleName}
                </p>
              </div>
            </div>

            <Field label="Create a password" htmlFor="inv-password" required error={fields.password}>
              <Input
                id="inv-password"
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
              ) : (
                <p className="field-hint">At least 10 characters, including upper and lower case letters and a number.</p>
              )}
            </Field>
            <Field label="Confirm password" htmlFor="inv-confirm" required error={fields.confirm}>
              <Input
                id="inv-confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Repeat your password"
                error={fields.confirm}
              />
            </Field>
            <Button type="submit" loading={submitting} className="w-full" size="lg">
              Activate staff account
            </Button>
            <p className="text-center text-xs leading-relaxed text-slate-400">
              After activation you will be asked to set up an authenticator app. Two-factor authentication is mandatory for all staff accounts.
            </p>
          </form>
        )}
      </div>
    </AuthLayout>
  );
}
