import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { AuthLayout } from '../../components/AuthLayout';
import { Alert, Button, Field, Input } from '../../components/ui';
import { ApiError, errorMessage, http } from '../../lib/api';
import { homePathFor, useAuth, type AuthUser } from '../../lib/auth';
import { useToast } from '../../lib/toast';

interface LoginResponse {
  mfaRequired: boolean;
  user?: AuthUser;
}

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [mfaStep, setMfaStep] = useState(false);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const navigate = useNavigate();
  const { user, loading, onAuthenticated } = useAuth();
  const toast = useToast();

  if (!loading && user && !mfaStep) return <Navigate to={homePathFor(user)} replace />;

  const finishLogin = async (targetUser: AuthUser | undefined) => {
    await onAuthenticated();
    const dest = targetUser ? homePathFor(targetUser) : '/app';
    if (targetUser?.role.isStaff && targetUser.mfaEnabled) {
      toast.success('Welcome back', 'Signed in to the staff portal.');
    }
    navigate(dest, { replace: true });
  };

  const onPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await http.post<LoginResponse>('/api/auth/login', { email, password, website: '' });
      if (res.mfaRequired) {
        setMfaStep(true);
        setCode('');
        setUseRecovery(false);
      } else {
        await finishLogin(res.user);
      }
    } catch (err) {
      if (err instanceof ApiError && err.fields) setFieldErrors(err.fields);
      setError(errorMessage(err, 'Unable to sign in. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const onMfaSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await http.post<LoginResponse>('/api/auth/mfa/verify', { code: code.trim() });
      await finishLogin(res.user);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setFieldErrors(err.fields);
      setError(errorMessage(err, 'Verification failed. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (mfaStep) {
    return (
      <AuthLayout
        title="Two-factor verification"
        subtitle={
          <>
            Enter the 6-digit code from your authenticator app for <span className="font-medium text-slate-200">{email}</span>.
          </>
        }
        footer={
          <button
            type="button"
            className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-brand-light hover:text-white"
            onClick={() => {
              setMfaStep(false);
              setError(null);
              setCode('');
            }}
          >
            <ArrowLeft className="h-4 w-4" /> Use a different account
          </button>
        }
      >
        <form onSubmit={onMfaSubmit} className="card space-y-5 p-6 sm:p-7" noValidate>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div className="flex items-center gap-3 rounded-xl border border-accent/20 bg-accent/[0.05] p-3.5 text-[13px] text-slate-300">
            <ShieldCheck className="h-5 w-5 shrink-0 text-accent" aria-hidden />
            Two-factor authentication protects your account and is required for all staff.
          </div>
          <Field
            label={useRecovery ? 'Recovery code' : 'Authenticator code'}
            htmlFor="mfa-code"
            required
            error={fieldErrors.code}
            hint={useRecovery ? 'Enter one of the single-use recovery codes you saved during setup.' : 'Open your authenticator app and enter the current 6-digit code.'}
          >
            <Input
              id="mfa-code"
              autoFocus
              inputMode={useRecovery ? 'text' : 'numeric'}
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(useRecovery ? e.target.value.toUpperCase() : e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
              placeholder={useRecovery ? 'XXXX-XXXX' : '000000'}
              className="text-center font-mono text-lg tracking-[0.35em]"
              error={fieldErrors.code}
            />
          </Field>
          <Button type="submit" loading={submitting} className="w-full" leftIcon={<KeyRound className="h-4 w-4" />}>
            Verify and sign in
          </Button>
          <button
            type="button"
            onClick={() => {
              setUseRecovery((v) => !v);
              setCode('');
              setError(null);
            }}
            className="w-full cursor-pointer text-center text-[13px] font-medium text-muted transition-colors hover:text-white"
          >
            {useRecovery ? 'Use an authenticator code instead' : 'Lost your device? Use a recovery code'}
          </button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to track your application, review offers and manage your partnerships."
      footer={
        <>
          New to BackerBridge?{' '}
          <Link to="/register" className="font-semibold text-brand-light hover:text-white">
            Apply for Sponsorship
          </Link>
        </>
      }
    >
      <form onSubmit={onPasswordSubmit} className="card space-y-5 p-6 sm:p-7" noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field label="Email address" htmlFor="login-email" required error={fieldErrors.email}>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="pl-10"
              error={fieldErrors.email}
            />
          </div>
        </Field>
        <Field
          label="Password"
          htmlFor="login-password"
          required
          error={fieldErrors.password}
          hint={
            <span className="flex justify-end">
              <Link to="/forgot-password" className="font-medium text-brand-light hover:text-white">
                Forgot password?
              </Link>
            </span>
          }
        >
          <div className="relative">
            <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input
              id="login-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your password"
              className="pl-10"
              error={fieldErrors.password}
            />
          </div>
        </Field>

        {/* Honeypot for bots */}
        <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />

        <Button type="submit" loading={submitting} className="w-full" size="lg">
          Sign in
        </Button>
        <p className="text-center text-xs leading-relaxed text-slate-400">
          Staff members: sign in here with your invited account. You will be asked for your authenticator code and must enable two-factor authentication
          before accessing the staff portal.
        </p>
        <p className="text-center text-xs leading-relaxed text-slate-400">
          Account suspended?{' '}
          <Link to="/appeal-suspension" className="font-semibold text-brand-light hover:text-white">
            Appeal the decision
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
