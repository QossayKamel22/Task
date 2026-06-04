import { memo, useEffect, useState, type ChangeEvent } from 'react';
import { useDebouncedCallback } from '../../hooks/useDebouncedCallback';
import { safeGetString, safeSetString } from '../../persistence/storage';
import { noteKey } from '../../persistence/keys';

const AUTOSAVE_DELAY_MS = 400;

interface NoteWidgetProps {
  id: string;
}

/**
 * Note (FR-8..FR-11). Text lives HERE, as leaf-local state, and is persisted
 * under its own key `dashboard:note:<id>`. A keystroke is a leaf-local
 * `setState` plus a debounced write — the layout state is never touched, so
 * editing one note never re-renders siblings (NFR-1, FR-11).
 *
 * Autosave is debounced (FR-10) and flushed on unmount (via the hook) and on
 * page hide (below), so the final edit is never lost (NFR-4).
 */
export const NoteWidget = memo(function NoteWidget({ id }: NoteWidgetProps) {
  const [text, setText] = useState<string>(() => safeGetString(noteKey(id), ''));

  const persist = useDebouncedCallback((value: string) => {
    safeSetString(noteKey(id), value);
  }, AUTOSAVE_DELAY_MS);

  // Flush pending text if the tab is hidden/closed mid-debounce.
  useEffect(() => {
    const flushIfHidden = () => {
      if (document.visibilityState === 'hidden') persist.flush();
    };
    const flush = () => persist.flush();
    document.addEventListener('visibilitychange', flushIfHidden);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', flushIfHidden);
      window.removeEventListener('pagehide', flush);
    };
  }, [persist]);

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const value = event.target.value;
    setText(value);
    persist.call(value);
  };

  return (
    <textarea
      className="note"
      value={text}
      onChange={handleChange}
      placeholder="Write a note…"
      aria-label="Note content"
      spellCheck
    />
  );
});
