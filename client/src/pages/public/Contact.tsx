import { useState, type FormEvent } from 'react';
import { CheckCircle2, Mail, MessageSquareText, Send, ShieldCheck } from 'lucide-react';
import { PageHero } from '../../components/PublicLayout';
import { Alert, Button, Field, Input, Select, Textarea } from '../../components/ui';
import { ApiError, http } from '../../lib/api';
import { useToast } from '../../lib/toast';

interface FormState {
  name: string;
  email: string;
  userType: 'CREATOR' | 'PARTNER' | 'OTHER';
  subject: string;
  message: string;
  website: string; // honeypot — must stay empty
}

const INITIAL: FormState = { name: '', email: '', userType: 'CREATOR', subject: '', message: '', website: '' };

export default function Contact() {
  const [form, setForm] = useState<FormState>(INITIAL);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const toast = useToast();

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: '' }));
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setBanner(null);
    setErrors({});
    try {
      const res = await http.post<{ ok: boolean; message: string }>('/api/contact', form);
      setSent(res.message);
      setForm(INITIAL);
      toast.success('Message sent', 'Our team will be in touch shortly.');
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      if (err instanceof ApiError) setBanner(err.message);
      else setBanner('Unable to send your message. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PageHero
        eyebrow="Contact"
        title={
          <>
            Let’s talk about <span className="gradient-text">your next partnership.</span>
          </>
        }
        description="Whether you are a creator with a question about applying, an operator exploring sponsorships, or simply want to understand how BackerBridge works — send us a message and our team will respond."
      />

      <section className="py-16 sm:py-20">
        <div className="container-bb grid gap-10 lg:grid-cols-[0.85fr_1.15fr]">
          <div className="space-y-4">
            <div className="card p-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand/10 text-brand-light">
                <MessageSquareText className="h-5 w-5" aria-hidden />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-white">How we can help</h2>
              <ul className="mt-3 space-y-2.5 text-sm text-muted">
                <li>• Questions about eligibility or your application</li>
                <li>• Existing creators needing account support</li>
                <li>• Licensed operators exploring creator partnerships</li>
                <li>• Privacy, compliance or press enquiries</li>
              </ul>
            </div>
            <div className="card p-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
                <Mail className="h-5 w-5" aria-hidden />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-white">Response times</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                We aim to respond to all enquiries within two business days. If your message concerns an application or partnership, please include your
                reference number so we can route it quickly.
              </p>
            </div>
            <div className="card p-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-300">
                <ShieldCheck className="h-5 w-5" aria-hidden />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-white">Your privacy</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Information you send through this form is used only to respond to your enquiry and is handled in line with our Privacy Policy. Please do not
                include passwords or sensitive financial details.
              </p>
            </div>
          </div>

          <div className="card p-6 sm:p-8">
            {sent ? (
              <div className="flex flex-col items-center py-10 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                  <CheckCircle2 className="h-7 w-7" aria-hidden />
                </span>
                <h2 className="mt-5 text-2xl font-bold text-white">Message received</h2>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-muted">{sent}</p>
                <p className="mt-2 text-xs text-slate-500">A confirmation email has been sent to the address you provided.</p>
                <Button variant="secondary" className="mt-6" onClick={() => setSent(null)}>
                  Send another message
                </Button>
              </div>
            ) : (
              <form onSubmit={onSubmit} noValidate>
                <h2 className="text-xl font-bold text-white">Send us a message</h2>
                <p className="mt-1 text-sm text-muted">Fields marked with * are required.</p>

                {banner ? (
                  <Alert tone="danger" className="mt-5">
                    {banner}
                  </Alert>
                ) : null}

                <div className="mt-6 grid gap-4 sm:grid-cols-2">
                  <Field label="Your name" htmlFor="c-name" required error={errors.name}>
                    <Input id="c-name" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Full name" autoComplete="name" error={errors.name} />
                  </Field>
                  <Field label="Email address" htmlFor="c-email" required error={errors.email}>
                    <Input
                      id="c-email"
                      type="email"
                      value={form.email}
                      onChange={(e) => set('email', e.target.value)}
                      placeholder="you@example.com"
                      autoComplete="email"
                      error={errors.email}
                    />
                  </Field>
                  <Field label="I am a…" htmlFor="c-type" required error={errors.userType}>
                    <Select id="c-type" value={form.userType} onChange={(e) => set('userType', e.target.value as FormState['userType'])}>
                      <option value="CREATOR">Content creator</option>
                      <option value="PARTNER">Casino operator / partner</option>
                      <option value="OTHER">Other / general enquiry</option>
                    </Select>
                  </Field>
                  <Field label="Subject" htmlFor="c-subject" required error={errors.subject}>
                    <Input id="c-subject" value={form.subject} onChange={(e) => set('subject', e.target.value)} placeholder="What is this about?" error={errors.subject} />
                  </Field>
                </div>

                <Field label="Message" htmlFor="c-message" required error={errors.message} className="mt-4">
                  <Textarea
                    id="c-message"
                    rows={6}
                    value={form.message}
                    onChange={(e) => set('message', e.target.value)}
                    placeholder="Tell us how we can help…"
                    error={errors.message}
                  />
                </Field>

                {/* Honeypot field — hidden from humans, completed only by bots. */}
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="c-website">Website</label>
                  <input id="c-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set('website', e.target.value)} />
                </div>

                <Button type="submit" loading={submitting} className="mt-6 w-full sm:w-auto" rightIcon={<Send className="h-4 w-4" />}>
                  Send message
                </Button>
                <p className="mt-4 text-xs leading-relaxed text-slate-500">
                  By sending this form you agree to our Privacy Policy. We use anti-spam protections and may rate-limit repeated submissions.
                </p>
              </form>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
