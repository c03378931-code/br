import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { FullScreenLoader } from './ui';
import { homePathFor, useAuth } from '../lib/auth';

/**
 * Client-side route guard. Purely for navigation UX — all data and actions are
 * independently authorized by the server.
 */
export function ProtectedRoute({ area, children }: { area: 'creator' | 'staff' | 'staff-mfa'; children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullScreenLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;

  if (area === 'creator') {
    if (user.role.key !== 'CREATOR') return <Navigate to={homePathFor(user)} replace />;
    return <>{children}</>;
  }

  if (!user.role.isStaff) return <Navigate to="/app" replace />;

  if (area === 'staff-mfa') {
    if (user.mfaEnabled) return <Navigate to="/staff" replace />;
    return <>{children}</>;
  }

  if (!user.mfaEnabled) return <Navigate to="/staff/mfa-setup" replace />;
  return <>{children}</>;
}

/** Redirects signed-in users away from auth-only screens (optional helper). */
export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (user) return <Navigate to={homePathFor(user)} replace />;
  return <>{children}</>;
}
