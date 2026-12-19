import { Link } from 'react-router-dom';
import { cn } from '../lib/format';

/** Official BackerBridge app mark, used where a compact icon is needed. */
export function LogoMark({ className, variant = 'dark' }: { className?: string; variant?: 'dark' | 'blue' | 'transparent' }) {
  const source = variant === 'blue' ? '/brand/mark-blue.svg' : variant === 'transparent' ? '/brand/mark-transparent.svg' : '/brand/mark-dark.svg';
  return <img src={source} alt="" aria-hidden="true" className={cn('h-9 w-9 shrink-0', className)} draggable={false} />;
}

/** Official BackerBridge wordmark. Add tagline=true for the full lockup. */
export function Logo({ className, compact, tagline = false, to }: { className?: string; compact?: boolean; tagline?: boolean; to?: string }) {
  const source = compact
    ? '/brand/mark-dark.svg'
    : tagline
      ? '/brand/wordmark-dark.svg'
      : '/brand/wordmark-compact-dark.svg';
  const content = compact ? (
    <LogoMark className={cn('h-9 w-9', className)} />
  ) : (
    <img
      src={source}
      alt={tagline ? 'BackerBridge — Connecting Creators With Opportunity' : 'BackerBridge'}
      className={cn('h-10 w-auto max-w-full', className)}
      draggable={false}
    />
  );
  if (to) return <Link to={to} className="inline-flex shrink-0 items-center">{content}</Link>;
  return content;
}
