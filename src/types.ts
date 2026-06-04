/**
 * DOMAIN — the stable core (ARCHITECTURE.md §3).
 *
 * A widget node carries ONLY identity + type. It deliberately holds no
 * time and no note text: high-frequency state (a clock tick, a keystroke)
 * is owned by the leaf widgets, never by this list state. Keeping content
 * out of the list is what lets a tick or an edit avoid re-rendering siblings
 * (NFR-1, NFR-3).
 */

export type WidgetType = 'clock' | 'note';

export interface Widget {
  /** crypto.randomUUID() — stable across reorder and reload (FR-4). */
  id: string;
  type: WidgetType;
}

export interface DashboardState {
  /** Widget ids in display order — reorder is a pure permutation of this. */
  order: string[];
  /** id -> { id, type }. Normalized so reorder never touches identity. */
  widgets: Record<string, Widget>;
}

export const EMPTY_DASHBOARD: DashboardState = {
  order: [],
  widgets: {},
};
