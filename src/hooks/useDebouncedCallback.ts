import { useCallback, useEffect, useMemo, useRef } from 'react';

export interface DebouncedCallback<A extends unknown[]> {
  /** Schedule the callback to run after `delayMs` of quiet. */
  call: (...args: A) => void;
  /** Run any pending call immediately (used on unmount / page hide). */
  flush: () => void;
  /** Drop any pending call without running it. */
  cancel: () => void;
}

/**
 * A debounced callback that FLUSHES on unmount (ARCHITECTURE.md §8, FR-10 /
 * NFR-4). Debouncing keeps us off localStorage on every keystroke; the
 * flush-on-unmount guarantees the final edit is still persisted if the user
 * removes the note or the component unmounts mid-debounce. NoteWidget also
 * flushes on `pagehide` so closing the tab doesn't lose the last edit.
 */
export function useDebouncedCallback<A extends unknown[]>(
  callback: (...args: A) => void,
  delayMs: number,
): DebouncedCallback<A> {
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingArgsRef = useRef<A | null>(null);

  const clearTimer = useCallback(() => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const flush = useCallback(() => {
    clearTimer();
    const args = pendingArgsRef.current;
    if (args !== null) {
      pendingArgsRef.current = null;
      callbackRef.current(...args);
    }
  }, [clearTimer]);

  const cancel = useCallback(() => {
    clearTimer();
    pendingArgsRef.current = null;
  }, [clearTimer]);

  const call = useCallback(
    (...args: A) => {
      pendingArgsRef.current = args;
      clearTimer();
      timeoutRef.current = setTimeout(() => {
        timeoutRef.current = null;
        const pending = pendingArgsRef.current;
        pendingArgsRef.current = null;
        if (pending !== null) {
          callbackRef.current(...pending);
        }
      }, delayMs);
    },
    [clearTimer, delayMs],
  );

  // Flush any pending write when the owner unmounts so the last edit survives.
  useEffect(() => flush, [flush]);

  return useMemo(() => ({ call, flush, cancel }), [call, flush, cancel]);
}
