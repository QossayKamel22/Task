import { useEffect, useRef } from 'react';

/**
 * setInterval with guaranteed cleanup and no stale closures
 * (ARCHITECTURE.md §8, NFR-4 / FR-7).
 *
 * The callback is kept in a ref and refreshed every render, so the interval
 * always calls the latest closure WITHOUT being torn down and recreated each
 * render. The interval id is cleared on unmount, so a removed Clock can never
 * tick again — no timer leaks, no post-removal fires.
 */
export function useInterval(callback: () => void, delayMs: number): void {
  const savedCallback = useRef(callback);

  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  useEffect(() => {
    const id = setInterval(() => savedCallback.current(), delayMs);
    return () => clearInterval(id);
  }, [delayMs]);
}
