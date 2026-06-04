import { memo } from 'react';
import { useDashboardActions } from '../state/DashboardContext';

/**
 * Add controls (FR-1..FR-3). Subscribes ONLY to the stable actions context,
 * so it never re-renders when the layout changes (ARCHITECTURE.md §9).
 */
export const Sidebar = memo(function Sidebar() {
  const { addWidget } = useDashboardActions();

  return (
    <aside className="sidebar">
      <div className="sidebar__brand">
        <span className="sidebar__brand-mark" aria-hidden="true" />
        <span className="sidebar__brand-name">Dashboard</span>
      </div>

      <nav className="sidebar__actions" aria-label="Add widgets">
        <button
          type="button"
          className="btn btn--primary btn--block"
          onClick={() => addWidget('clock')}
        >
          + Add Clock
        </button>
        <button
          type="button"
          className="btn btn--secondary btn--block"
          onClick={() => addWidget('note')}
        >
          + Add Note
        </button>
      </nav>

      <p className="sidebar__hint">
        Drag the <span aria-hidden="true">⠿</span> handle to reorder. Notes and
        order survive a refresh.
      </p>
    </aside>
  );
});
