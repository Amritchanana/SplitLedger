import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { User, meApi, logoutApi } from '../api/authApi';
import { ApiError, cancelApiRequests } from '../api/apiClient';
interface AuthContextType {
  user: User | null; loading: boolean; authError: string;
  login: (user: User) => void; logout: () => Promise<void>; isAuthenticated: boolean;
}
const AuthContext = createContext<AuthContextType | null>(null);
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const client = useQueryClient();
  const reset = useCallback(() => { cancelApiRequests(); void client.cancelQueries(); client.clear(); setUser(null); }, [client]);
  useEffect(() => {
    localStorage.removeItem('token'); localStorage.removeItem('user');
    let active = true;
    meApi().then(result => { if (active) setUser(result.user); }).catch(error => {
      if (active && !(error instanceof ApiError && error.status === 401)) setAuthError('Unable to check your session. Check the connection and refresh.');
    }).finally(() => { if (active) setLoading(false); });
    const expired = () => { reset(); setAuthError('Your session expired. Please log in again.'); };
    window.addEventListener('splitledger:session-expired', expired);
    return () => { active = false; window.removeEventListener('splitledger:session-expired', expired); };
  }, [reset]);
  const login = useCallback((next: User) => { reset(); setAuthError(''); setUser(next); }, [reset]);
  const logout = useCallback(async () => {
    try { await logoutApi(); reset(); setAuthError(''); }
    catch { setAuthError('Logout could not be completed. Please retry to revoke your session.'); }
  }, [reset]);
  return <AuthContext.Provider value={{ user, loading, authError, login, logout, isAuthenticated: !!user }}>{children}</AuthContext.Provider>;
}
export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error('Auth provider is missing'); return value; }
