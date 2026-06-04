import { useCallback, useEffect, useMemo, useRef } from 'react';

export interface DebouncedCallback<A extends unknown[]> {
  /** Schedule the callback to run after `delayMs` of quiet. */
  call: (...args: A) => void;
  /** Run any pending call immediately (used on page hide). */
  flush: () => void;
  /** Drop any pending call without running it. */
  cancel: () => void;
}

export interface DebounceOptions {
  /**
   * Run the pending call when the owner unmounts. Default `true`.
   *
   * Set `false` when an unmount means the target is being *destroyed* (e.g.
   * a Note being removed): flushing would write the value back right after
   * the caller deleted it. Either way the pending timer is always cleared on
   * unmount, so a scheduled write can never fire after the component is gone.
   */
  flushOnUnmount?: boolean;
}

/**
 * A debounced callback (ARCHITECTURE.md §8, FR-10 / NFR-4). Debouncing keeps
 * us off localStorage on every keystroke. On unmount the pending timer is
 * always cleared (no post-unmount writes); `flushOnUnmount` decides whether
 * the last pending value is persisted first. NoteWidget opts OUT of the
 * flush because its only unmount is a removal, and relies on its `pagehide`
 * listener to persist the final edit when the tab closes instead.
 */
export function useDebouncedCallback<A extends unknown[]>(
  callback: (...args: A) => void,
  delayMs: number,
  options?: DebounceOptions,
): DebouncedCallback<A> {
  const flushOnUnmount = options?.flushOnUnmount ?? true;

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

  // On unmount: flush the last edit (default) or just drop it (flushOnUnmount
  // = false). `cancel` and `flush` both clear the timer, so either way no
  // scheduled write can fire after the component is gone.
  useEffect(() => {
    return () => {
      if (flushOnUnmount) flush();
      else cancel();
    };
  }, [flush, cancel, flushOnUnmount]);

  return useMemo(() => ({ call, flush, cancel }), [call, flush, cancel]);
}
