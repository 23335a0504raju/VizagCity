import { ServiceError } from './types';

/**
 * Client-side usage guard for metered APIs.
 *
 * It caps how many requests this browser makes per day and per minute, and
 * keeps a count the UI can show. It cannot protect the provider's account-wide
 * quota on its own (every visitor has their own counter): that is the job of the
 * server-side proxy (vite.config.ts in development, deploy/ors-proxy.worker.js in
 * production), which enforces a global daily cap.
 */

export interface UsageSnapshot {
  key: string;
  label: string;
  usedToday: number;
  dailyLimit: number;
  lastMinute: number;
  perMinute: number;
}

const STORE = 'vizag.usage.v1';
const listeners = new Set<() => void>();

const today = () => new Date().toISOString().slice(0, 10);

function read(): Record<string, { day: string; count: number }> {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}');
  } catch {
    return {};
  }
}

export class QuotaGuard {
  private readonly recent: number[] = [];

  constructor(
    readonly key: string,
    readonly label: string,
    readonly dailyLimit: number,
    readonly perMinute: number,
  ) {}

  usedToday(): number {
    const rec = read()[this.key];
    return rec && rec.day === today() ? rec.count : 0;
  }

  /** Call before a request; throws a ServiceError if the request would exceed a cap. */
  take(): void {
    const now = Date.now();
    while (this.recent.length && now - this.recent[0] > 60_000) this.recent.shift();
    if (this.usedToday() >= this.dailyLimit) {
      throw new ServiceError(`${this.label}: this browser's daily limit (${this.dailyLimit}) is used up. It resets at midnight UTC.`, 'quota');
    }
    if (this.recent.length >= this.perMinute) {
      throw new ServiceError(`${this.label}: too many requests in the last minute. Try again shortly.`, 'rate');
    }
    this.recent.push(now);
    const all = read();
    const rec = all[this.key];
    all[this.key] = { day: today(), count: rec && rec.day === today() ? rec.count + 1 : 1 };
    try {
      localStorage.setItem(STORE, JSON.stringify(all));
    } catch {
      /* private mode: per-session limits still apply */
    }
    listeners.forEach((l) => l());
  }

  snapshot(): UsageSnapshot {
    const now = Date.now();
    return {
      key: this.key,
      label: this.label,
      usedToday: this.usedToday(),
      dailyLimit: this.dailyLimit,
      lastMinute: this.recent.filter((t) => now - t <= 60_000).length,
      perMinute: this.perMinute,
    };
  }
}

export function onUsageChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
