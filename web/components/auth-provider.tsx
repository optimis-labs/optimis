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

const DEMO_MODE =
  typeof process !== "undefined" && process.env.NEXT_PUBLIC_DEMO_MODE === "1";

const DEMO_USER = {
  id: "demo-user",
  email: "demo@acme.dev",
  user_metadata: { full_name: "Demo User", avatar_url: null },
} as unknown as User;

function hasDemoSessionCookie(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie
    .split(";")
    .some((c) => c.trim().startsWith("optimis-demo-session=1"));
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Initial state must be deterministic across server + client to avoid
  // hydration mismatch — cookie inspection happens after mount.
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const supabase = createClient();

  useEffect(() => {
    if (DEMO_MODE) {
      if (hasDemoSessionCookie()) {
        setUser(DEMO_USER);
        setAccessToken("demo-token");
        setApiToken("demo-token");
      } else {
        setApiToken(null);
      }
      setProviderToken(null);
      setLoading(false);
      return;
    }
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
