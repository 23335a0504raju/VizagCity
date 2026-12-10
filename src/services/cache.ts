/**
 * Small persistent cache for API responses (localStorage, with expiry and a
 * size cap), so repeating a route or a search does not spend quota again.
 */
const PREFIX = 'vizag.cache.v1:';
const MAX_ENTRIES = 60;

export function cacheGet<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return undefined;
    const { exp, value } = JSON.parse(raw) as { exp: number; value: T };
    if (Date.now() > exp) {
      localStorage.removeItem(PREFIX + key);
      return undefined;
    }
    return value;
  } catch {
    return undefined;
  }
}

export function cacheSet<T>(key: string, value: T, ttlMs: number): void {
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
    if (keys.length >= MAX_ENTRIES) {
      const oldest = keys
        .map((k) => ({ k, exp: (JSON.parse(localStorage.getItem(k) ?? '{}') as { exp?: number }).exp ?? 0 }))
        .sort((a, b) => a.exp - b.exp)
        .slice(0, keys.length - MAX_ENTRIES + 1);
      oldest.forEach(({ k }) => localStorage.removeItem(k));
    }
    localStorage.setItem(PREFIX + key, JSON.stringify({ exp: Date.now() + ttlMs, value }));
  } catch {
    /* storage full or unavailable: skip caching */
  }
}
