/**
 * ADAPTER — the ONLY module that touches localStorage (ARCHITECTURE.md §5,
 * ADR-4). localStorage is treated as a hostile I/O boundary: it can throw
 * (Safari private mode / disabled storage), be full (quota exceeded), or
 * hold corrupt JSON. Every access is wrapped so a storage failure degrades
 * to in-memory operation instead of crashing the UI (NFR-5, FR-22).
 *
 * An optional validate() lets callers reject structurally-valid-JSON that is
 * the wrong shape, so corrupt persisted data fails safe to the fallback
 * rather than poisoning state downstream.
 */

export function safeGet<T>(
  key: string,
  fallback: T,
  validate?: (value: unknown) => value is T,
): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) {
      return fallback;
    }
    const parsed: unknown = JSON.parse(raw);
    if (validate && !validate(parsed)) {
      return fallback; // valid JSON, wrong shape → discard (fail safe)
    }
    return parsed as T;
  } catch {
    // missing / corrupt JSON / access denied → fail safe
    return fallback;
  }
}

/** Returns true on success, false if the write was rejected (e.g. quota). */
export function safeSet(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // quota exceeded / denied: app stays usable in-memory (NFR-5).
    // Hook point for a user-facing toast (see ARCHITECTURE.md §10.3).
    return false;
  }
}

/** Reads a raw string (used for note text, which is not JSON-wrapped). */
export function safeGetString(key: string, fallback: string): string {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw;
  } catch {
    return fallback;
  }
}

/** Writes a raw string. Returns true on success. */
export function safeSetString(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // nothing we can do; ignore.
  }
}
