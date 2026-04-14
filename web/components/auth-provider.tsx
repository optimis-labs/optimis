"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { setApiToken, setProviderToken } from "@/lib/api";
import {
  parseProviderTokenCookie,
  readStoredProviderToken,
  resolveProviderToken,
  writeStoredProviderToken,
} from "@/lib/provider-token";
import type { User } from "@supabase/supabase-js";

const AuthContext = createContext<{
  user: User | null;
  accessToken: string | null;
  loading: boolean;
}>({
  user: null,
  accessToken: null,
  loading: true,
});

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const supabase = createClient();

  useEffect(() => {
    const persistedProviderToken = () => {
      const cookieToken = parseProviderTokenCookie(document.cookie);
      const storedToken = readStoredProviderToken(window.localStorage);
      return cookieToken ?? storedToken;
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setAccessToken(session?.access_token ?? null);
      setApiToken(session?.access_token ?? null);
      const providerToken = session
        ? resolveProviderToken(session.provider_token, persistedProviderToken())
        : null;
      writeStoredProviderToken(window.localStorage, providerToken);
      setProviderToken(providerToken);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setAccessToken(session?.access_token ?? null);
      setApiToken(session?.access_token ?? null);
      const providerToken = session
        ? resolveProviderToken(session.provider_token, persistedProviderToken())
        : null;
      writeStoredProviderToken(window.localStorage, providerToken);
      setProviderToken(providerToken);
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  return (
    <AuthContext.Provider value={{ user, accessToken, loading }}>
      {children}
    </AuthContext.Provider>
  );
}
