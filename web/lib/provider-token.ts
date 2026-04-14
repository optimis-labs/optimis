export const PROVIDER_TOKEN_COOKIE = "oauth_provider_token";
export const PROVIDER_TOKEN_STORAGE_KEY = "oauth_provider_token";

export function resolveProviderToken(
  sessionProviderToken: string | null | undefined,
  persistedProviderToken: string | null | undefined,
): string | null {
  return sessionProviderToken ?? persistedProviderToken ?? null;
}

export function parseProviderTokenCookie(
  cookieHeader: string | null | undefined,
): string | null {
  if (!cookieHeader) {
    return null;
  }

  const parts = cookieHeader.split(/;\s*/);
  for (const part of parts) {
    const [rawName, ...rawValue] = part.split("=");
    if (rawName !== PROVIDER_TOKEN_COOKIE) {
      continue;
    }

    const value = rawValue.join("=");
    if (!value) {
      return null;
    }

    return decodeURIComponent(value);
  }

  return null;
}

export function readStoredProviderToken(
  storage: Pick<Storage, "getItem"> | null | undefined,
): string | null {
  if (!storage) {
    return null;
  }

  return storage.getItem(PROVIDER_TOKEN_STORAGE_KEY);
}

export function writeStoredProviderToken(
  storage: Pick<Storage, "setItem" | "removeItem"> | null | undefined,
  token: string | null,
): void {
  if (!storage) {
    return;
  }

  if (token) {
    storage.setItem(PROVIDER_TOKEN_STORAGE_KEY, token);
    return;
  }

  storage.removeItem(PROVIDER_TOKEN_STORAGE_KEY);
}
