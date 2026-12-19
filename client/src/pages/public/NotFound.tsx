import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="relative flex min-h-[70vh] items-center justify-center overflow-hidden px-5 py-20">
      <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative text-center">
        <span className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl border border-brand/25 bg-brand/10 text-brand-light">
          <Compass className="h-6 w-6" aria-hidden />
        </span>
        <p className="font-display text-6xl font-extrabold text-white/15">404</p>
        <h1 className="mt-3 text-2xl font-bold text-white sm:text-3xl">This page could not be found</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
          The link may be out of date, or the page may have moved. Let’s get you back to familiar ground.
        </p>
        <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link to="/" className="btn btn-primary">
            Back to Home
          </Link>
          <Link to="/contact" className="btn btn-secondary">
            Contact Support
          </Link>
        </div>
      </div>
    </div>
  );
}
