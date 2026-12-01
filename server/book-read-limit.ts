import { LRUCache } from 'lru-cache';

const windowMs = 60_000;
const readsPerWindow = 120;

/** Returns zero when allowed, or the remaining Retry-After seconds. */
export function createBookReadLimit(now = Date.now) {
  const accounts = new LRUCache<string, { reads: number; resetAt: number }>({ max: 10_000 });

  return (readerId: string) => {
    const time = now();
    const window = accounts.get(readerId);
    if (!window || time >= window.resetAt) {
      accounts.set(readerId, { reads: 1, resetAt: time + windowMs });
      return 0;
    }
    if (window.reads >= readsPerWindow) return Math.ceil((window.resetAt - time) / 1_000);
    window.reads += 1;
    return 0;
  };
}
