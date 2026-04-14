import { createHash } from "crypto";

interface CacheEntry<T> {
  hash: string;
  data: T;
  timestamp: number;
}

/**
 * Hash the raw git diff output. If the hash matches the last call, return the
 * cached API response. Otherwise null (cache miss).
 *
 * Single-entry cache: we only care about the current branch state. When the
 * diff changes, the old entry is worthless anyway.
 */
export class EstimateCache<T> {
  private entry: CacheEntry<T> | null = null;

  private hash(raw: string): string {
    return createHash("sha256").update(raw).digest("hex");
  }

  get(raw: string): T | null {
    if (!this.entry) return null;
    const h = this.hash(raw);
    if (h === this.entry.hash) return this.entry.data;
    return null;
  }

  set(raw: string, data: T): void {
    this.entry = {
      hash: this.hash(raw),
      data,
      timestamp: Date.now(),
    };
  }

  clear(): void {
    this.entry = null;
  }
}
