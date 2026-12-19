import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from './api';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  status: string;
  emailVerifiedAt: string | null;
  mfaEnabled: boolean;
  createdAt?: string;
  role: { key: string; name: string; isStaff: boolean };
}

export interface MeResponse {
  user: AuthUser | null;
  permissions: string[];
  csrfToken: string | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  permissions: string[];
  loading: boolean;
  isStaff: boolean;
  isCreator: boolean;
  can: (permission: string) => boolean;
  refresh: () => Promise<void>;
  onAuthenticated: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();

  const meQuery = useQuery<MeResponse>({
    queryKey: ['me'],
    queryFn: () => http.get<MeResponse>('/api/auth/me'),
    staleTime: 20_000,
    retry: false,
  });

  const user = meQuery.data?.user ?? null;
  const permissions = useMemo(() => meQuery.data?.permissions ?? [], [meQuery.data?.permissions]);

  useEffect(() => {
    const onUnauthorized = () => {
      qc.setQueryData<MeResponse>(['me'], { user: null, permissions: [], csrfToken: null });
    };
    window.addEventListener('bb:unauthorized', onUnauthorized);
    return () => window.removeEventListener('bb:unauthorized', onUnauthorized);
  }, [qc]);

  const refresh = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ['me'] });
  }, [qc]);

  const onAuthenticated = useCallback(async () => {
    // Drop any cached data from a previous session before loading the new identity.
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    await qc.invalidateQueries({ queryKey: ['me'] });
    await qc.refetchQueries({ queryKey: ['me'] });
  }, [qc]);

  const logout = useCallback(async () => {
    try {
      await http.post('/api/auth/logout');
    } catch {
      /* clearing local state regardless */
    }
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    await qc.invalidateQueries({ queryKey: ['me'] });
  }, [qc]);

  const can = useCallback(
    (permission: string) => {
      if (!user) return false;
      if (user.role.key === 'SUPER_ADMIN') return true;
      return permissions.includes(permission);
    },
    [user, permissions],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      permissions,
      loading: meQuery.isLoading,
      isStaff: !!user?.role.isStaff,
      isCreator: user?.role.key === 'CREATOR',
      can,
      refresh,
      onAuthenticated,
      logout,
    }),
    [user, permissions, meQuery.isLoading, can, refresh, onAuthenticated, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Where a signed-in user should land after authentication. */
export function homePathFor(user: AuthUser | null | undefined): string {
  if (!user) return '/login';
  if (user.role.isStaff) return user.mfaEnabled ? '/staff' : '/staff/mfa-setup';
  return '/app';
}
