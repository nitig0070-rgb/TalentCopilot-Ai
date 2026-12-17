import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiClient, clearStoredToken, getStoredToken, setStoredToken } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [recruiter, setRecruiter] = useState(null);
  const [loading, setLoading] = useState(true);

  const verifySession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setRecruiter(null);
      setLoading(false);
      return;
    }
    try {
      const res = await apiClient.getCurrentRecruiter();
      setRecruiter(res.recruiter || null);
    } catch {
      clearStoredToken();
      setRecruiter(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    verifySession();
  }, [verifySession]);

  useEffect(() => {
    const handleUnauthorized = () => {
      clearStoredToken();
      setRecruiter(null);
    };
    window.addEventListener('talentpilot:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('talentpilot:unauthorized', handleUnauthorized);
  }, []);

  const login = async ({ email, password }) => {
    const res = await apiClient.loginRecruiter({ email, password });
    setStoredToken(res.token);
    setRecruiter(res.recruiter);
    return res.recruiter;
  };

  const register = async ({ name, email, password, company }) => {
    const res = await apiClient.registerRecruiter({ name, email, password, company });
    setStoredToken(res.token);
    setRecruiter(res.recruiter);
    return res.recruiter;
  };

  const logout = async () => {
    try {
      if (getStoredToken()) {
        await apiClient.logoutRecruiter();
      }
    } catch {
      // Clear local session even if token already expired
    } finally {
      clearStoredToken();
      setRecruiter(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        recruiter,
        loading,
        isAuthenticated: Boolean(recruiter),
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
