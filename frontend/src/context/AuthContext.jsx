import React, { createContext, useContext, useState, useEffect } from 'react';
import { api, USE_MOCK } from '../services/api';
import { clearAiApiKey } from '../utils/fileTools';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    async function initSession() {
      if (USE_MOCK) {
        const active = api.getCurrentUser();
        if (mounted) {
          setUser(
            active || {
              id: 1,
              nama: 'Pemilik Apotek',
              email: 'admin@apotek.local',
              role: 'admin',
            }
          );
          setLoading(false);
        }
        return;
      }

      // Mode live Supabase/Express: verifikasi JWT tersimpan lewat GET /api/v1/auth/me
      const verified = typeof api.verifySession === 'function'
        ? await api.verifySession()
        : api.getCurrentUser();
      if (mounted) {
        setUser(verified);
        setLoading(false);
      }
    }

    initSession();

    const handleUnauthorized = () => {
      clearAiApiKey();
      if (mounted) setUser(null);
    };
    window.addEventListener('simaaf:unauthorized', handleUnauthorized);

    return () => {
      mounted = false;
      window.removeEventListener('simaaf:unauthorized', handleUnauthorized);
    };
  }, []);

  const login = async (email, password) => {
    const res = await api.login(email, password);
    setUser(res.data);
    return res.data;
  };

  const logout = () => {
    clearAiApiKey();
    api.logout();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, loading, isAdmin: user?.role === 'admin' }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
