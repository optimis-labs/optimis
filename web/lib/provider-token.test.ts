import test from "node:test";
import assert from "node:assert/strict";

import {
  parseProviderTokenCookie,
  readStoredProviderToken,
  resolveProviderToken,
  writeStoredProviderToken,
} from "./provider-token.ts";

test("resolveProviderToken prefers the session token but falls back to persisted state", () => {
  assert.equal(resolveProviderToken("session-token", "persisted-token"), "session-token");
  assert.equal(resolveProviderToken(undefined, "persisted-token"), "persisted-token");
  assert.equal(resolveProviderToken(null, null), null);
});

test("parseProviderTokenCookie extracts the provider token cookie", () => {
  const cookieHeader = "sb-auth-token=abc; oauth_provider_token=gho_123%2Fabc; theme=dark";

  assert.equal(parseProviderTokenCookie(cookieHeader), "gho_123/abc");
  assert.equal(parseProviderTokenCookie("theme=dark"), null);
  assert.equal(parseProviderTokenCookie(null), null);
});

test("stored provider token helpers persist and clear the token", () => {
  const state = new Map<string, string>();
  const storage = {
    getItem(key: string) {
      return state.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      state.set(key, value);
    },
    removeItem(key: string) {
      state.delete(key);
    },
  };

  writeStoredProviderToken(storage, "gho_456");
  assert.equal(readStoredProviderToken(storage), "gho_456");

  writeStoredProviderToken(storage, null);
  assert.equal(readStoredProviderToken(storage), null);
});
