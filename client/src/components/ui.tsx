import {
  useEffect,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  RefreshCw,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cn, errText, humanize } from '../lib/format';
import { useLockBody } from '../lib/hooks';

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'cyan';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BTN_VARIANT: Record<ButtonVariant, string> = {
  primary: 'btn-primary',
  secondary: 'btn-secondary',
  ghost: 'btn-ghost',
  danger: 'btn-danger',
  success: 'btn-success',
  cyan: 'btn-cyan',
};
const BTN_SIZE: Record<ButtonSize, string> = { sm: 'btn-sm', md: '', lg: 'btn-lg' };

export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', extra?: string): string {
  return cn('btn', BTN_VARIANT[variant], BTN_SIZE[size], extra);
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('h-4 w-4 animate-spin', className)} aria-hidden />;
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

export function Button({ variant = 'primary', size = 'md', loading, leftIcon, rightIcon, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} disabled={disabled || loading} {...rest}>
      {loading ? <Spinner /> : leftIcon}
      {children}
      {!loading && rightIcon}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Form primitives
// ---------------------------------------------------------------------------
export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  children,
  className,
  optional,
}: {
  label?: ReactNode;
  htmlFor?: string;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  children: ReactNode;
  className?: string;
  optional?: boolean;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      {label ? (
        <label htmlFor={htmlFor} className="label">
          {label}
          {required ? <span className="ml-0.5 text-rose-400">*</span> : null}
          {optional ? <span className="ml-1.5 text-xs font-normal text-muted">(optional)</span> : null}
        </label>
      ) : null}
      {children}
      {error ? <p className="field-error">{error}</p> : hint && !error ? <div className="field-hint">{hint}</div> : null}
    </div>
  );
}

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: string;
  invalid?: boolean;
}

export function Input({ error, invalid, className, id, ...rest }: InputProps) {
  const autoId = useId();
  return (
    <input
      id={id ?? autoId}
      aria-invalid={invalid || !!error || undefined}
      className={cn('input', (invalid || error) && 'input-error', className)}
      {...rest}
    />
  );
}

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: string;
  invalid?: boolean;
}

export function Textarea({ error, invalid, className, id, ...rest }: TextareaProps) {
  const autoId = useId();
  return (
    <textarea
      id={id ?? autoId}
      aria-invalid={invalid || !!error || undefined}
      className={cn('textarea', (invalid || error) && 'input-error', className)}
      {...rest}
    />
  );
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  error?: string;
  invalid?: boolean;
}

export function Select({ error, invalid, className, id, children, ...rest }: SelectProps) {
  const autoId = useId();
  return (
    <select
      id={id ?? autoId}
      aria-invalid={invalid || !!error || undefined}
      className={cn('select', (invalid || error) && 'input-error', className)}
      {...rest}
    >
      {children}
    </select>
  );
}

export function Checkbox({
  label,
  description,
  checked,
  onChange,
  disabled,
  error,
  className,
}: {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  error?: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className={cn('flex cursor-pointer items-start gap-3 text-sm', disabled && 'cursor-not-allowed opacity-60')}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-line bg-surface accent-[#3B82F6]"
        />
        <span className="min-w-0">
          <span className="font-medium text-slate-100">{label}</span>
          {description ? <span className="mt-0.5 block text-[13px] leading-relaxed text-muted">{description}</span> : null}
        </span>
      </label>
      {error ? <p className="field-error ml-7">{error}</p> : null}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-100">{label}</p>
        {description ? <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{description}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50',
          checked ? 'border-brand bg-brand' : 'border-line bg-surface',
        )}
      >
        <span className={cn('absolute top-0.5 left-0.5 h-4.5 w-4.5 rounded-full bg-white shadow transition-transform', checked && 'translate-x-5')} />
      </button>
    </div>
  );
}

export function YesNo({
  value,
  onChange,
  error,
}: {
  value: boolean | null;
  onChange: (v: boolean) => void;
  error?: string;
}) {
  return (
    <div>
      <div className="inline-flex rounded-xl border border-line bg-surface p-1" role="group">
        {[
          { v: true, label: 'Yes' },
          { v: false, label: 'No' },
        ].map((opt) => (
          <button
            key={opt.label}
            type="button"
            onClick={() => onChange(opt.v)}
            aria-pressed={value === opt.v}
            className={cn(
              'cursor-pointer rounded-lg px-4 py-1.5 text-sm font-medium transition-colors',
              value === opt.v ? 'bg-brand text-white shadow' : 'text-muted hover:text-white',
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
      {error ? <p className="field-error">{error}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------
export type Tone = 'neutral' | 'blue' | 'cyan' | 'green' | 'amber' | 'red' | 'violet';

const TONE_BADGE: Record<Tone, string> = {
  neutral: 'border-line bg-white/[0.04] text-slate-300',
  blue: 'border-brand/30 bg-brand/10 text-blue-300',
  cyan: 'border-accent/30 bg-accent/10 text-cyan-300',
  green: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  amber: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  red: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  violet: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
};

export function Badge({
  tone = 'neutral',
  children,
  dot,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span className={cn('badge', TONE_BADGE[tone], className)}>
      {dot ? <span className="badge-dot" /> : null}
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, Tone> = {
  // Application
  DRAFT: 'neutral',
  PENDING_REVIEW: 'amber',
  UNDER_REVIEW: 'blue',
  ADDITIONAL_INFO_REQUIRED: 'amber',
  APPROVED: 'green',
  REJECTED: 'red',
  PARTNERSHIP_SOURCING: 'violet',
  OPPORTUNITY_AVAILABLE: 'cyan',
  PARTNERSHIP_CONFIRMED: 'green',
  // Opportunity
  OPPORTUNITY_IDENTIFIED: 'neutral',
  CREATOR_ELIGIBILITY_CHECKED: 'blue',
  SPONSOR_CONTACTED: 'blue',
  AWAITING_RESPONSE: 'amber',
  NEGOTIATING: 'violet',
  OFFER_RECEIVED: 'violet',
  CREATOR_REVIEWING_OFFER: 'cyan',
  COMPLIANCE_APPROVAL: 'violet',
  AGREEMENT_PENDING: 'amber',
  CAMPAIGN_ACTIVE: 'green',
  CAMPAIGN_COMPLETED: 'green',
  DECLINED: 'red',
  CANCELLED: 'red',
  ON_HOLD: 'amber',
  // Partner
  PROSPECT: 'neutral',
  CONTACTED: 'blue',
  IN_DISCUSSION: 'violet',
  VERIFIED: 'cyan',
  ACTIVE_PARTNER: 'green',
  INACTIVE: 'amber',
  // Compliance / verification
  VALID: 'green',
  PENDING: 'amber',
  BLOCKED: 'red',
  INVALID: 'red',
  EXPIRED: 'red',
  REVOKED: 'red',
  NONE: 'neutral',
  REQUIRED: 'amber',
  // Contract
  SENT: 'amber',
  CREATOR_SIGNED: 'blue',
  FULLY_EXECUTED: 'green',
  TERMINATED: 'red',
  // Payment
  OUTSTANDING: 'amber',
  PAID: 'green',
  VOID: 'neutral',
  // Deliverable / campaign
  SUBMITTED: 'blue',
  REVISION_REQUESTED: 'amber',
  PLANNED: 'blue',
  LIVE: 'green',
  PAUSED: 'amber',
  COMPLETED: 'green',
  // Partner verification states
  VERIFIED_STATE: 'green',
};

const STATUS_LABEL_OVERRIDES: Record<string, string> = {
  FULLY_EXECUTED: 'Fully Executed',
  CREATOR_SIGNED: 'Signed by Creator',
  ON_HOLD: 'On Hold',
  IN_DISCUSSION: 'In Discussion',
  ACTIVE_PARTNER: 'Active Partner',
  CREATOR_REVIEWING_OFFER: 'Creator Reviewing Offer',
  COMPLIANCE_APPROVAL: 'Compliance Approval',
  AGREEMENT_PENDING: 'Agreement Pending',
};

export function statusLabel(status: string): string {
  return STATUS_LABEL_OVERRIDES[status] ?? humanize(status);
}

export function StatusBadge({ status, label, className }: { status: string | null | undefined; label?: string | null; className?: string }) {
  const key = (status ?? 'NONE').toUpperCase();
  const tone = STATUS_TONES[key] ?? 'neutral';
  return (
    <Badge tone={tone} dot className={className}>
      {label ?? statusLabel(key)}
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------
export function Alert({
  tone = 'info',
  title,
  children,
  className,
  icon,
  action,
}: {
  tone?: 'info' | 'success' | 'warning' | 'danger';
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  const styles = {
    info: 'border-brand/25 bg-brand/[0.07] text-blue-100',
    success: 'border-emerald-500/25 bg-emerald-500/[0.07] text-emerald-100',
    warning: 'border-amber-500/30 bg-amber-500/[0.08] text-amber-100',
    danger: 'border-rose-500/30 bg-rose-500/[0.08] text-rose-100',
  }[tone];
  const icons = { info: Info, success: CheckCircle2, warning: AlertTriangle, danger: AlertCircle };
  const Icon = icons[tone];
  const iconColor = { info: 'text-brand-light', success: 'text-emerald-400', warning: 'text-amber-400', danger: 'text-rose-400' }[tone];
  return (
    <div className={cn('flex items-start gap-3 rounded-xl border p-3.5 text-sm', styles, className)} role={tone === 'danger' ? 'alert' : undefined}>
      <span className={cn('mt-0.5 shrink-0', iconColor)}>{icon ?? <Icon className="h-4.5 w-4.5" aria-hidden />}</span>
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn('text-[13px] leading-relaxed opacity-90', title && 'mt-1')}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Layout helpers
// ---------------------------------------------------------------------------
export function PageHeader({
  title,
  description,
  actions,
  backTo,
  backLabel,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  backTo?: string;
  backLabel?: string;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {backTo ? (
          <Link to={backTo} className="mb-2 inline-flex items-center gap-1 text-[13px] font-medium text-muted transition-colors hover:text-white">
            <ChevronLeft className="h-4 w-4" /> {backLabel ?? 'Back'}
          </Link>
        ) : null}
        {eyebrow ? <div className="mb-1.5">{eyebrow}</div> : null}
        <h1 className="text-2xl font-bold text-white sm:text-[28px]">{title}</h1>
        {description ? <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SectionHeading({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-4 flex flex-wrap items-end justify-between gap-3', className)}>
      <div>
        <h2 className="text-base font-semibold text-white">{title}</h2>
        {description ? <p className="mt-0.5 text-[13px] text-muted">{description}</p> : null}
      </div>
      {actions}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  icon: Icon,
  hint,
  to,
  tone = 'blue',
}: {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  hint?: ReactNode;
  to?: string;
  tone?: Tone;
}) {
  const iconTone: Record<Tone, string> = {
    neutral: 'bg-white/[0.05] text-slate-300',
    blue: 'bg-brand/12 text-blue-300',
    cyan: 'bg-accent/10 text-cyan-300',
    green: 'bg-emerald-500/10 text-emerald-300',
    amber: 'bg-amber-500/10 text-amber-300',
    red: 'bg-rose-500/10 text-rose-300',
    violet: 'bg-violet-500/10 text-violet-300',
  };
  const inner = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12.5px] font-medium text-muted">{label}</p>
        {Icon ? (
          <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', iconTone[tone])}>
            <Icon className="h-4.5 w-4.5" aria-hidden />
          </span>
        ) : null}
      </div>
      <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </>
  );
  if (to) {
    return (
      <Link to={to} className="card block p-4.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-brand/40 hover:bg-card/80 sm:p-5">
        {inner}
      </Link>
    );
  }
  return <div className="card p-4.5 sm:p-5">{inner}</div>;
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  hideClose,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  hideClose?: boolean;
}) {
  useLockBody(open);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const widths = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Dialog'}>
      <div className="absolute inset-0 animate-fade-in bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div
        className={cn(
          'relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-card shadow-2xl shadow-black/60 animate-fade-up sm:rounded-2xl',
          widths[size],
        )}
      >
        {title || !hideClose ? (
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
            <div className="min-w-0">
              {title ? <h2 className="text-lg font-semibold text-white">{title}</h2> : null}
              {description ? <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p> : null}
            </div>
            {!hideClose ? (
              <button type="button" onClick={onClose} className="btn-icon -mr-1.5 shrink-0" aria-label="Close dialog">
                <X className="h-4.5 w-4.5" />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface/60 px-5 py-4 sm:px-6">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  description,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  loading,
  confirmDisabled,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ButtonVariant;
  loading?: boolean;
  confirmDisabled?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={loading} disabled={confirmDisabled}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Feedback states
// ---------------------------------------------------------------------------
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-12 text-center', className)}>
      {Icon ? (
        <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.04] text-muted">
          <Icon className="h-5.5 w-5.5" aria-hidden />
        </span>
      ) : null}
      <h3 className="text-base font-semibold text-white">{title}</h3>
      {description ? <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-2xl border border-rose-500/25 bg-rose-500/[0.05] px-6 py-10 text-center', className)}>
      <AlertCircle className="mb-3 h-7 w-7 text-rose-400" aria-hidden />
      <h3 className="text-base font-semibold text-white">We couldn't load this</h3>
      <p className="mt-1.5 max-w-md text-sm text-muted">{errText(error)}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function LoadingBlock({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return (
    <div className={cn('flex items-center justify-center gap-3 py-16 text-sm text-muted', className)} role="status">
      <Spinner className="h-5 w-5 text-brand" /> {label}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-5" aria-hidden>
      <div className="skeleton h-8 w-56" />
      <div className="skeleton h-4 w-80 max-w-full" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card p-5">
            <div className="skeleton h-3.5 w-24" />
            <div className="skeleton mt-4 h-7 w-16" />
          </div>
        ))}
      </div>
      <div className="card space-y-3 p-5">
        <div className="skeleton h-4 w-40" />
        <div className="skeleton h-3.5 w-full" />
        <div className="skeleton h-3.5 w-5/6" />
        <div className="skeleton h-3.5 w-2/3" />
      </div>
    </div>
  );
}

export function FullScreenLoader({ label = 'Loading BackerBridge…' }: { label?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-base">
      <div className="flex flex-col items-center gap-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/30 bg-brand/10">
          <Spinner className="h-5 w-5 text-brand" />
        </div>
        <p className="text-sm text-muted">{label}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Navigation helpers
// ---------------------------------------------------------------------------
export function Pagination({
  page,
  pages,
  total,
  onPage,
  className,
}: {
  page: number;
  pages: number;
  total?: number;
  onPage: (page: number) => void;
  className?: string;
}) {
  if (pages <= 1 && !total) return null;
  const canPrev = page > 1;
  const canNext = page < pages;
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 pt-2', className)}>
      <p className="text-xs text-muted">
        {typeof total === 'number' ? `${total} result${total === 1 ? '' : 's'} · ` : ''}
        Page {page} of {Math.max(1, pages)}
      </p>
      <div className="flex items-center gap-1.5">
        <button type="button" className="btn btn-secondary btn-sm" disabled={!canPrev} onClick={() => onPage(page - 1)}>
          <ChevronLeft className="h-3.5 w-3.5" /> Previous
        </button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={!canNext} onClick={() => onPage(page + 1)}>
          Next <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export interface TabItem {
  key: string;
  label: ReactNode;
  count?: number;
}

export function Tabs({ tabs, active, onChange, className }: { tabs: TabItem[]; active: string; onChange: (key: string) => void; className?: string }) {
  return (
    <div className={cn('flex flex-wrap gap-1 overflow-x-auto rounded-xl border border-line bg-surface/70 p-1', className)} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={active === t.key}
          onClick={() => onChange(t.key)}
          className={cn(
            'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors',
            active === t.key ? 'bg-card text-white shadow-sm ring-1 ring-line' : 'text-muted hover:text-white',
          )}
        >
          {t.label}
          {typeof t.count === 'number' ? (
            <span className={cn('rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums', active === t.key ? 'bg-brand/20 text-blue-200' : 'bg-white/[0.06] text-muted')}>
              {t.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export function Avatar({ name, className }: { name: string | null | undefined; className?: string }) {
  const label = (name ?? '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <span className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-brand/25 bg-gradient-to-br from-brand/25 to-accent/15 text-xs font-bold text-blue-100', className)}>
      {label || '?'}
    </span>
  );
}

export function CopyButton({ text, label = 'Copy', className }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        } catch {
          /* clipboard unavailable */
        }
      }}
    >
      {copied ? 'Copied' : label}
    </Button>
  );
}

export function DefinitionList({ items, className }: { items: Array<{ label: ReactNode; value: ReactNode; hidden?: boolean }>; className?: string }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-4 sm:grid-cols-2', className)}>
      {items
        .filter((i) => !i.hidden)
        .map((i, idx) => (
          <div key={idx} className="min-w-0">
            <dt className="text-[11.5px] font-semibold tracking-[0.06em] text-muted uppercase">{i.label}</dt>
            <dd className="mt-1 text-sm break-words text-slate-100">{i.value}</dd>
          </div>
        ))}
    </dl>
  );
}

export function ProgressBar({ value, tone = 'blue', className }: { value: number; tone?: 'blue' | 'green' | 'amber' | 'red' | 'cyan'; className?: string }) {
  const colors = { blue: 'bg-brand', green: 'bg-emerald-400', amber: 'bg-amber-400', red: 'bg-rose-400', cyan: 'bg-accent' };
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]', className)}>
      <div className={cn('h-full rounded-full transition-all duration-500', colors[tone])} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function SummaryRow({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-4 py-2.5 text-sm', className)}>
      <span className="shrink-0 text-muted">{label}</span>
      <span className="min-w-0 text-right font-medium text-slate-100">{children}</span>
    </div>
  );
}
