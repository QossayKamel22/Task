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
 * Autosave is debounced (FR-10). On a tab hide/close the pending edit is
 * flushed so it is never lost (below). It deliberately does NOT flush on
 * unmount: a NoteWidget only ever unmounts when it is being removed, and
 * flushing then would re-persist the note the caller just deleted (FR-14).
 */
export const NoteWidget = memo(function NoteWidget({ id }: NoteWidgetProps) {
  const [text, setText] = useState<string>(() => safeGetString(noteKey(id), ''));

  const persist = useDebouncedCallback(
    (value: string) => {
      safeSetString(noteKey(id), value);
    },
    AUTOSAVE_DELAY_MS,
    { flushOnUnmount: false },
  );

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
