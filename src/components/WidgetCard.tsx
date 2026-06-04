import { memo } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { WidgetType } from '../types';
import { ClockWidget, NoteWidget } from './widgets';

interface WidgetCardProps {
  id: string;
  type: WidgetType;
  /** Stable handler from the parent (useCallback) — keeps this card memo-safe. */
  onRequestRemove: (id: string) => void;
}

/**
 * The sortable shell (ARCHITECTURE.md §7, §9). Memoized with referentially
 * stable props (`id`, `type`, and a stable `onRequestRemove`), so when the
 * layout changes only the affected cards re-render — and on a clock tick or a
 * note keystroke this card never re-renders at all.
 *
 * It renders the widget by `type` (not via `children`) so the memo boundary
 * isn't broken by a fresh child element on every parent render. Drag listeners
 * are attached only to the handle, so editing a Note or clicking Remove never
 * starts a drag.
 */
export const WidgetCard = memo(function WidgetCard({
  id,
  type,
  onRequestRemove,
}: WidgetCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const label = type === 'clock' ? 'Clock' : 'Note';

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`card${isDragging ? ' card--dragging' : ''}`}
    >
      <header className="card__header">
        <button
          ref={setActivatorNodeRef}
          type="button"
          className="card__handle"
          aria-label={`Drag to reorder ${label}`}
          {...attributes}
          {...listeners}
        >
          <span aria-hidden="true">⠿</span>
        </button>
        <span className="card__title">{label}</span>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => onRequestRemove(id)}
          aria-label={`Remove ${label}`}
        >
          Remove
        </button>
      </header>

      <div className="card__body">
        {type === 'clock' ? <ClockWidget /> : <NoteWidget id={id} />}
      </div>
    </li>
  );
});
