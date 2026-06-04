import type { DashboardState, WidgetType } from '../types';

/**
 * Pure, immutable move of one element from `from` to `to`. Inlined here (not
 * imported from @dnd-kit) so the use-case layer keeps zero dependencies on
 * the DnD driver — dependencies point inward (ARCHITECTURE.md §1).
 */
function arrayMove<T>(array: readonly T[], from: number, to: number): T[] {
  const next = array.slice();
  const moved = next.splice(from, 1);
  next.splice(to, 0, ...moved);
  return next;
}

/**
 * USE CASES — pure, immutable transitions on the layout (ARCHITECTURE.md §4).
 *
 * This reducer knows nothing about React, localStorage, or the DOM. Every
 * case returns a new object/array (no push, no in-place edits) so that
 * React's referential checks and the persistence effect both behave
 * predictably (NFR-3). Side effects (uuid creation, note-key cleanup) live
 * in the context layer, keeping these transitions deterministic and unit-able.
 */
export type DashboardAction =
  | { type: 'ADD'; widgetType: WidgetType; id: string }
  | { type: 'REMOVE'; id: string }
  | { type: 'REORDER'; from: number; to: number };

export function dashboardReducer(
  state: DashboardState,
  action: DashboardAction,
): DashboardState {
  switch (action.type) {
    case 'ADD': {
      if (state.widgets[action.id]) {
        return state; // id collision is impossible with uuids; guard anyway
      }
      return {
        order: [...state.order, action.id],
        widgets: {
          ...state.widgets,
          [action.id]: { id: action.id, type: action.widgetType },
        },
      };
    }

    case 'REMOVE': {
      if (!state.widgets[action.id]) {
        return state; // nothing to remove — avoid producing a new reference
      }
      const widgets = { ...state.widgets };
      delete widgets[action.id]; // mutates the *copy*, not state — still immutable
      return {
        order: state.order.filter((id) => id !== action.id),
        widgets,
      };
    }

    case 'REORDER': {
      const { from, to } = action;
      if (
        from === to ||
        from < 0 ||
        to < 0 ||
        from >= state.order.length ||
        to >= state.order.length
      ) {
        return state;
      }
      return { ...state, order: arrayMove(state.order, from, to) };
    }

    default: {
      // Exhaustiveness guard: a new action type becomes a compile error here.
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}
