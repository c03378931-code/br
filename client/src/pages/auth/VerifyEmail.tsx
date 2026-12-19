import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, MailCheck, XCircle } from 'lucide-react';
import { AuthLayout } from '../../components/AuthLayout';
import { Alert, Button, Spinner } from '../../components/ui';
import { errorMessage, http } from '../../lib/api';
import { useAuth } from '../../lib/auth';

type State = 'working' | 'success' | 'error' | 'missing';

export default function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<State>(token ? 'working' : 'missing');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState<string | null>(null);
  const started = useRef(false);
  const { user, refresh, onAuthenticated } = useAuth();

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    (async () => {
      try {
        const res = await http.post<{ ok: boolean; email: string }>('/api/auth/verify-email', { token });
        setEmail(res.email);
        setState('success');
        if (user) await onAuthenticated();
        else await refresh();
      } catch (err) {
        setMessage(errorMessage(err, 'This verification link is invalid or has expired.'));
        setState('error');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const resend = async () => {
    setResending(true);
    setResent(null);
    try {
      await http.post('/api/auth/resend-verification');
      setResent('A new verification email has been sent. Please check your inbox.');
    } catch (err) {
      setResent(errorMessage(err, 'Unable to resend the verification email.'));
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout
      title={state === 'success' ? 'Email verified' : 'Verify your email address'}
      subtitle={
        state === 'success'
          ? 'Thank you — your email address is confirmed. You can now submit your sponsorship application and exchange messages with our team.'
          : 'We sent you a verification link. Click it from your inbox to confirm your address.'
      }
      footer={
        <Link to={user ? '/app' : '/login'} className="font-semibold text-brand-light hover:text-white">
          {user ? 'Go to your dashboard' : 'Back to sign in'}
        </Link>
      }
    >
      <div className="card p-7">
        {state === 'working' ? (
          <div className="flex flex-col items-center py-8 text-center">
            <Spinner className="h-7 w-7 text-brand" />
            <p className="mt-4 text-sm text-muted">Verifying your email address…</p>
          </div>
        ) : null}

        {state === 'success' ? (
          <div className="flex flex-col items-center py-6 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
              <MailCheck className="h-7 w-7" aria-hidden />
            </span>
            <h2 className="mt-4 text-lg font-semibold text-white">Address confirmed</h2>
            <p className="mt-2 text-sm text-muted">
              <span className="font-medium text-slate-200">{email}</span> is now verified on your account.
            </p>
            <Link to={user ? '/app' : '/login'} className="btn btn-primary mt-6 w-full">
              {user ? 'Continue to Dashboard' : 'Sign in to your account'}
            </Link>
          </div>
        ) : null}

        {state === 'missing' ? (
          <div className="flex flex-col items-center py-6 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
              <CheckCircle2 className="h-7 w-7" aria-hidden />
            </span>
            <h2 className="mt-4 text-lg font-semibold text-white">Verification link missing</h2>
            <p className="mt-2 text-sm text-muted">Open the verification link from your email, or request a new one below.</p>
          </div>
        ) : null}

        {state === 'error' ? (
          <div className="flex flex-col items-center py-6 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300">
              <XCircle className="h-7 w-7" aria-hidden />
            </span>
            <h2 className="mt-4 text-lg font-semibold text-white">Link could not be verified</h2>
            <p className="mt-2 text-sm text-muted">{message}</p>
            {!user ? (
              <Link to="/login" className="btn btn-secondary mt-6 w-full">
                Sign in to request a new link
              </Link>
            ) : null}
          </div>
        ) : null}

        {user && !user.emailVerifiedAt && state !== 'success' ? (
          <div className="mt-5 border-t border-line pt-5">
            {resent ? <Alert tone={resent.startsWith('A new') ? 'success' : 'danger'} className="mb-4">{resent}</Alert> : null}
            <Button variant="secondary" className="w-full" loading={resending} onClick={resend}>
              Resend verification email
            </Button>
          </div>
        ) : null}
      </div>
    </AuthLayout>
  );
}
