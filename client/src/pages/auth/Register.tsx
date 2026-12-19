import { useMemo, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, UserPlus } from 'lucide-react';
import { AuthLayout } from '../../components/AuthLayout';
import { Alert, Button, Checkbox, Field, Input, Select } from '../../components/ui';
import { ApiError, errorMessage, http } from '../../lib/api';
import { homePathFor, useAuth, type AuthUser } from '../../lib/auth';
import { countries } from '../../lib/countries';
import { ageFromDob } from '../../lib/format';
import { passwordProblems } from '../../lib/password';
import { useToast } from '../../lib/toast';

export default function Register() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [country, setCountry] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const { user, loading, onAuthenticated } = useAuth();
  const toast = useToast();
  const list = useMemo(() => countries(), []);
  const pwProblems = passwordProblems(password);
  const age = dateOfBirth ? ageFromDob(dateOfBirth) : null;

  if (!loading && user) return <Navigate to={homePathFor(user)} replace />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrors({});
    setBanner(null);
    setSubmitting(true);
    try {
      const res = await http.post<{ user: AuthUser; verificationEmailSent: boolean }>('/api/auth/register', {
        fullName,
        email,
        password,
        country,
        dateOfBirth,
        ageConfirmed,
        termsAccepted,
        website,
      });
      await onAuthenticated();
      toast.success('Welcome to BackerBridge', 'Your account is ready. Please verify your email address to submit your application.');
      navigate('/app', { replace: true, state: { justRegistered: true } });
      void res;
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      setBanner(errorMessage(err, 'Unable to create your account. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      wide
      title="Create your creator account"
      subtitle="Start your sponsorship application. It’s free, takes around 15–20 minutes and your progress saves automatically."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-brand-light hover:text-white">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="card space-y-5 p-6 sm:p-7" noValidate>
        {banner ? <Alert tone="danger">{banner}</Alert> : null}

        <Field label="Full name" htmlFor="reg-name" required error={errors.fullName}>
          <Input id="reg-name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your full legal name" error={errors.fullName} />
        </Field>

        <Field label="Email address" htmlFor="reg-email" required error={errors.email} hint="We’ll send a verification link to this address.">
          <Input
            id="reg-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            error={errors.email}
          />
        </Field>

        <Field label="Password" htmlFor="reg-password" required error={errors.password}>
          <div className="relative">
            <Input
              id="reg-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a strong password"
              className="pr-11"
              error={errors.password}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer rounded-md p-1 text-muted hover:text-white"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {password ? (
            <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
              {pwProblems.map((p) => (
                <li key={p.label} className={p.ok ? 'text-emerald-400' : 'text-muted'}>
                  {p.ok ? '✓' : '•'} {p.label}
                </li>
              ))}
            </ul>
          ) : (
            <p className="field-hint">At least 10 characters, including upper and lower case letters and a number.</p>
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Country of residence" htmlFor="reg-country" required error={errors.country}>
            <Select id="reg-country" value={country} onChange={(e) => setCountry(e.target.value)} error={errors.country}>
              <option value="">Select your country…</option>
              {list.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Date of birth"
            htmlFor="reg-dob"
            required
            error={errors.dateOfBirth}
            hint={age !== null ? `You are ${age} years old. Minimum age is 18 (21 in some jurisdictions).` : 'Used only to confirm you meet minimum age rules.'}
          >
            <Input id="reg-dob" type="date" autoComplete="bday" max={new Date().toISOString().slice(0, 10)} value={dateOfBirth} onChange={(e) => setDateOfBirth(e.target.value)} error={errors.dateOfBirth} />
          </Field>
        </div>

        <div className="space-y-3 rounded-xl border border-line bg-surface/60 p-4">
          <Checkbox
            label={
              <>
                I confirm I meet the minimum age requirement <span className="text-rose-400">*</span>
              </>
            }
            description="I am at least 18 years old, or 21 where required for my jurisdiction or the relevant sponsorship activity."
            checked={ageConfirmed}
            onChange={setAgeConfirmed}
            error={errors.ageConfirmed}
          />
          <Checkbox
            label={
              <>
                I agree to the Terms of Service and Privacy Policy <span className="text-rose-400">*</span>
              </>
            }
            description={
              <>
                I have read and agree to the{' '}
                <Link to="/terms-of-service" target="_blank" className="link">
                  Terms of Service
                </Link>{' '}
                and{' '}
                <Link to="/privacy-policy" target="_blank" className="link">
                  Privacy Policy
                </Link>
                , and I understand that approval confirms eligibility for consideration, not a guarantee of sponsorship.
              </>
            }
            checked={termsAccepted}
            onChange={setTermsAccepted}
            error={errors.termsAccepted}
          />
        </div>

        {/* Honeypot */}
        <div className="hidden" aria-hidden="true">
          <label htmlFor="reg-website">Website</label>
          <input id="reg-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </div>

        <Button type="submit" loading={submitting} className="w-full" size="lg" leftIcon={<UserPlus className="h-4.5 w-4.5" />}>
          Create account
        </Button>
        <p className="text-center text-xs leading-relaxed text-slate-400">
          By creating an account you agree to our Terms of Service. We use rate limiting and anti-bot protections to keep the platform secure.
        </p>
      </form>
    </AuthLayout>
  );
}
