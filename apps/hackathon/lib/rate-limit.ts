const windows = new Map<string, { count: number; until: number }>();

/**
 * In-memory fixed-window limiter: at most `max` requests per key per window. The map is capped
 * at 10,000 keys; when full, expired windows are evicted and new keys are refused if still full.
 */
export function allowRequest(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const current = windows.get(key);
  if (current && current.until > now) {
    if (current.count >= max) return false;
    current.count++;
    return true;
  }
  if (windows.size >= 10_000) {
    for (const [entry, window] of windows) {
      if (window.until <= now) windows.delete(entry);
    }
    if (windows.size >= 10_000) return false;
  }
  windows.set(key, { count: 1, until: now + windowMs });
  return true;
}
