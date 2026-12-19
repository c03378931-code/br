import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe2, X } from 'lucide-react';
import { cn } from '../lib/format';
import { countries } from '../lib/countries';

/** Searchable multi-select for countries (ISO alpha-2 codes). */
export function CountryMultiSelect({
  value,
  onChange,
  max,
  placeholder = 'Search countries…',
  invalid,
  disabled,
  id,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  max?: number;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const all = countries();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = all.filter((c) => !value.includes(c.code));
    if (!q) return list;
    return list.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q));
  }, [all, query, value]);

  const atMax = typeof max === 'number' && value.length >= max;

  const toggle = (code: string) => {
    if (value.includes(code)) {
      onChange(value.filter((c) => c !== code));
    } else if (!atMax) {
      onChange([...value, code]);
    }
  };

  const nameOf = (code: string) => all.find((c) => c.code === code)?.name ?? code;

  return (
    <div ref={wrapRef} className="relative">
      <div
        className={cn(
          'input flex min-h-[46px] flex-wrap items-center gap-1.5 py-2 pr-9',
          open && 'border-brand ring-2 ring-brand/25',
          invalid && 'input-error',
          disabled && 'cursor-not-allowed opacity-60',
        )}
        onClick={() => !disabled && setOpen(true)}
      >
        {value.length === 0 ? (
          <span className="flex items-center gap-2 px-0.5 text-sm text-slate-500">
            <Globe2 className="h-4 w-4" /> {placeholder}
          </span>
        ) : (
          value.map((code) => (
            <span key={code} className="inline-flex items-center gap-1 rounded-lg border border-brand/30 bg-brand/10 py-1 pr-1 pl-2 text-xs font-medium text-blue-100">
              {nameOf(code)}
              {!disabled ? (
                <button
                  type="button"
                  aria-label={`Remove ${nameOf(code)}`}
                  className="cursor-pointer rounded p-0.5 text-blue-200/80 hover:bg-white/10 hover:text-white"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle(code);
                  }}
                >
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </span>
          ))
        )}
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-muted" />
      </div>
      <input type="hidden" id={id} value={value.join(',')} readOnly />
      {open && !disabled ? (
        <div className="absolute z-40 mt-1.5 w-full overflow-hidden rounded-xl border border-line bg-card shadow-2xl shadow-black/60">
          <div className="border-b border-line p-2">
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filtered[0] && !atMax) {
                  e.preventDefault();
                  toggle(filtered[0].code);
                  setQuery('');
                }
                if (e.key === 'Escape') setOpen(false);
              }}
              placeholder="Type to search…"
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-brand focus:outline-none"
            />
          </div>
          <div className="max-h-60 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-center text-sm text-muted">{atMax ? 'Selection limit reached.' : 'No countries found.'}</p>
            ) : (
              filtered.slice(0, 120).map((c) => (
                <button
                  key={c.code}
                  type="button"
                  disabled={atMax}
                  onClick={() => {
                    toggle(c.code);
                    setQuery('');
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left text-sm text-slate-200 hover:bg-white/[0.05] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="truncate">
                    {c.name} <span className="ml-1 text-xs text-muted">{c.code}</span>
                  </span>
                  {value.includes(c.code) ? <Check className="h-4 w-4 text-brand" /> : null}
                </button>
              ))
            )}
          </div>
          {typeof max === 'number' ? (
            <div className="border-t border-line px-3 py-2 text-xs text-muted">
              {value.length} of {max} selected{atMax ? ' — remove one to add another' : ''}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
