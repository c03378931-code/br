import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { CheckCircle2, Copy, KeyRound, ShieldCheck, Smartphone } from 'lucide-react';
import { AuthLayout } from '../../components/AuthLayout';
import { Alert, Button, Field, Input } from '../../components/ui';
import { ApiError, errorMessage, http } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useCopy } from '../../lib/hooks';
import { useToast } from '../../lib/toast';

interface SetupResponse {
  secret: string;
  otpauthUrl: string;
  qrDataUrl: string;
}

export default function MfaSetup() {
  const { user, loading, refresh, logout, isStaff } = useAuth();
  const [setup, setSetup] = useState<SetupResponse | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [confirmedSaved, setConfirmedSaved] = useState(false);
  const { copied, copy } = useCopy();
  const navigate = useNavigate();
  const toast = useToast();
  const started = useRef(false);
  const lastUserId = useRef<string | null>(null);

  useEffect(() => {
    if (!user || user.mfaEnabled || recoveryCodes) return;
    if (started.current && lastUserId.current === user.id) return;
    started.current = true;
    lastUserId.current = user.id;
    setStarting(true);
    setSetupError(null);
    http
      .post<SetupResponse>('/api/auth/mfa/setup')
      .then((res) => setSetup(res))
      .catch((err) => {
        if (err instanceof ApiError && err.code === 'MFA_ALREADY_ENABLED') {
          void refresh();
        } else {
          setSetupError(errorMessage(err, 'Unable to start two-factor setup.'));
        }
      })
      .finally(() => setStarting(false));
  }, [user, recoveryCodes, refresh]);

  if (!loading && !user) return <Navigate to="/login" replace />;
  if (!loading && user?.mfaEnabled && !recoveryCodes) {
    return <Navigate to={isStaff ? '/staff' : '/app'} replace />;
  }

  const onEnable = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldError(undefined);
    setSubmitting(true);
    try {
      const res = await http.post<{ ok: boolean; recoveryCodes: string[] }>('/api/auth/mfa/enable', { code: code.trim() });
      setRecoveryCodes(res.recoveryCodes);
      await refresh();
    } catch (err) {
      if (err instanceof ApiError && err.fields?.code) setFieldError(err.fields.code);
      setError(errorMessage(err, 'Unable to enable two-factor authentication.'));
    } finally {
      setSubmitting(false);
    }
  };

  const finish = () => {
    toast.success('Two-factor authentication enabled', 'Your account is now protected with an authenticator app.');
    navigate(isStaff ? '/staff' : '/app', { replace: true });
  };

  if (recoveryCodes) {
    return (
      <AuthLayout
        title="Save your recovery codes"
        subtitle="Store these single-use codes somewhere safe. They are the only way to sign in if you lose access to your authenticator app."
        footer={
          <button
            type="button"
            className="cursor-pointer font-medium text-muted hover:text-white"
            onClick={async () => {
              await logout();
              navigate('/login', { replace: true });
            }}
          >
            Sign out
          </button>
        }
      >
        <div className="card space-y-5 p-6 sm:p-7">
          <Alert tone="warning" title="These codes are shown only once">
            Each code can be used once. Do not share them with anyone.
          </Alert>
          <div className="grid grid-cols-2 gap-2.5">
            {recoveryCodes.map((c) => (
              <code key={c} className="rounded-lg border border-line bg-surface px-3 py-2.5 text-center font-mono text-sm tracking-wider text-slate-100">
                {c}
              </code>
            ))}
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Button
              variant="secondary"
              className="flex-1"
              leftIcon={copied ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              onClick={() => copy(recoveryCodes.join('\n'))}
            >
              {copied ? 'Copied' : 'Copy codes'}
            </Button>
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                const blob = new Blob([`BackerBridge recovery codes for ${user?.email ?? ''}\n\n${recoveryCodes.join('\n')}\n`], { type: 'text/plain' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'backerbridge-recovery-codes.txt';
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 10000);
              }}
            >
              Download .txt
            </Button>
          </div>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface/60 p-4 text-sm">
            <input type="checkbox" checked={confirmedSaved} onChange={(e) => setConfirmedSaved(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#3B82F6]" />
            <span className="text-slate-200">I have saved these recovery codes in a secure place.</span>
          </label>
          <Button className="w-full" size="lg" disabled={!confirmedSaved} onClick={finish}>
            {isStaff ? 'Continue to Staff Portal' : 'Continue to Dashboard'}
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Set up two-factor authentication"
      subtitle={
        isStaff
          ? 'Two-factor authentication is required for all staff accounts before you can access the staff portal.'
          : 'Add an extra layer of security to your account with an authenticator app.'
      }
      footer={
        <button
          type="button"
          className="cursor-pointer font-medium text-muted hover:text-white"
          onClick={async () => {
            await logout();
            navigate('/login', { replace: true });
          }}
        >
          Sign out
        </button>
      }
    >
      <div className="card space-y-6 p-6 sm:p-7">
        {setupError ? <Alert tone="danger">{setupError}</Alert> : null}
        {starting || !setup ? (
          <div className="flex items-center justify-center gap-3 py-10 text-sm text-muted">
            <ShieldCheck className="h-5 w-5 animate-pulse text-brand" /> Preparing your secure setup…
          </div>
        ) : (
          <>
            <ol className="space-y-3 text-sm text-slate-200">
              <li className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand/15 text-xs font-bold text-blue-200">1</span>
                <span>
                  Install an authenticator app such as <strong className="text-white">Google Authenticator</strong>, <strong className="text-white">Microsoft Authenticator</strong>,{' '}
                  <strong className="text-white">1Password</strong> or <strong className="text-white">Authy</strong>.
                </span>
              </li>
              <li className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand/15 text-xs font-bold text-blue-200">2</span>
                <span>Scan the QR code below, or enter the setup key manually.</span>
              </li>
              <li className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand/15 text-xs font-bold text-blue-200">3</span>
                <span>Enter the 6-digit code shown in the app to confirm setup.</span>
              </li>
            </ol>

            <div className="flex flex-col items-center gap-5 rounded-2xl border border-line bg-surface/60 p-5 sm:flex-row">
              <div className="shrink-0 rounded-2xl bg-white p-2.5 shadow-lg">
                <img src={setup.qrDataUrl} alt="QR code for authenticator app setup" className="h-44 w-44" />
              </div>
              <div className="min-w-0 flex-1 text-center sm:text-left">
                <p className="flex items-center justify-center gap-1.5 text-[13px] font-semibold text-white sm:justify-start">
                  <Smartphone className="h-4 w-4 text-accent" aria-hidden /> Can’t scan the code?
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted">Enter this setup key in your authenticator app instead:</p>
                <code className="mt-2.5 block rounded-lg border border-line bg-base px-3 py-2.5 font-mono text-[13px] break-all text-cyan-200 select-all">{setup.secret}</code>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2.5"
                  leftIcon={copied ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  onClick={() => copy(setup.secret)}
                >
                  {copied ? 'Copied' : 'Copy setup key'}
                </Button>
              </div>
            </div>

            <form onSubmit={onEnable} className="space-y-4" noValidate>
              {error ? <Alert tone="danger">{error}</Alert> : null}
              <Field label="Enter the 6-digit code from your app" htmlFor="mfa-setup-code" required error={fieldError}>
                <Input
                  id="mfa-setup-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="text-center font-mono text-lg tracking-[0.4em]"
                  error={fieldError}
                />
              </Field>
              <Button type="submit" loading={submitting} className="w-full" size="lg" leftIcon={<KeyRound className="h-4 w-4" />} disabled={code.length !== 6}>
                Verify and enable two-factor authentication
              </Button>
            </form>
          </>
        )}
      </div>
    </AuthLayout>
  );
}
