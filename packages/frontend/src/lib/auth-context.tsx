"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, getSessionToken, setSessionToken } from "./api";
import type { AccountProfile } from "./types";

interface AuthState {
  account: AccountProfile | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  register: (email: string, password: string, username?: string, primaryWalletAddress?: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!getSessionToken()) {
      setAccount(null);
      setLoading(false);
      return;
    }
    try {
      const profile = await api.get<AccountProfile>("/api/me", true);
      setAccount(profile);
    } catch {
      setSessionToken(null);
      setAccount(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void refresh();
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [refresh]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const data = await api.post<{ account: AccountProfile; session_token: string }>("/api/auth/login", {
        identifier,
        password,
      });
      setSessionToken(data.session_token);
      setAccount(data.account);
    },
    [],
  );

  const register = useCallback(
    async (email: string, password: string, username?: string, primaryWalletAddress?: string) => {
      const data = await api.post<{ account: AccountProfile; session_token: string }>("/api/accounts/register", {
        email,
        password,
        username,
        primary_wallet_address: primaryWalletAddress,
      });
      setSessionToken(data.session_token);
      setAccount(data.account);
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await api.post("/api/auth/logout", {}, true);
    } finally {
      setSessionToken(null);
      setAccount(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ account, loading, login, register, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
