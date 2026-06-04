import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react';
import type { DashboardState, WidgetType } from '../types';
import { EMPTY_DASHBOARD } from '../types';
import { dashboardReducer } from './dashboardReducer';
import { safeGet, safeSet, safeRemove } from '../persistence/storage';
import { LAYOUT_KEY, noteKey } from '../persistence/keys';

/**
 * State wiring (ARCHITECTURE.md §3, §5, ADR-5).
 *
 * Owns the LAYOUT only (order + widgets) via a pure reducer, persists it to
 * localStorage, and exposes use-case actions. Note text and clock time are
 * NOT here — they live in the leaf widgets, so a keystroke or a tick never
 * reaches this provider and therefore never re-renders the list.
 *
 * Two contexts on purpose: components that only dispatch (the Sidebar)
 * subscribe to the stable ACTIONS context and never re-render when the
 * layout changes; only layout consumers subscribe to the STATE context.
 */

export interface DashboardActions {
  addWidget: (type: WidgetType) => void;
  /** Removes the layout node AND cleans up its persisted note text (FR-14). */
  removeWidget: (id: string) => void;
  reorder: (from: number, to: number) => void;
}

const DashboardStateContext = createContext<DashboardState | null>(null);
const DashboardActionsContext = createContext<DashboardActions | null>(null);

/** uuid with a fallback for non-secure contexts where randomUUID is absent. */
function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Type guard so structurally-valid-but-wrong-shape data fails safe (FR-22). */
function isDashboardState(value: unknown): value is DashboardState {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (!Array.isArray(candidate.order)) return false;
  if (!candidate.order.every((id) => typeof id === 'string')) return false;
  if (typeof candidate.widgets !== 'object' || candidate.widgets === null) {
    return false;
  }
  const widgets = candidate.widgets as Record<string, unknown>;
  for (const id of candidate.order as string[]) {
    const widget = widgets[id];
    if (typeof widget !== 'object' || widget === null) return false;
    const w = widget as Record<string, unknown>;
    if (w.id !== id) return false;
    if (w.type !== 'clock' && w.type !== 'note') return false;
  }
  return true;
}

/** Lazy initializer — load persisted layout once, fail safe to empty. */
function initState(): DashboardState {
  return safeGet<DashboardState>(LAYOUT_KEY, EMPTY_DASHBOARD, isDashboardState);
}

export function DashboardProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(dashboardReducer, undefined, initState);

  // Persist layout whenever it changes (FR-18, FR-19). Skip the first run so
  // we don't immediately rewrite the value we just loaded.
  const isFirstRun = useRef(true);
  useEffect(() => {
    if (isFirstRun.current) {
      isFirstRun.current = false;
      return;
    }
    safeSet(LAYOUT_KEY, state);
  }, [state]);

  // dispatch is stable, so these actions are created exactly once.
  const actions = useMemo<DashboardActions>(
    () => ({
      addWidget: (type) =>
        dispatch({ type: 'ADD', widgetType: type, id: createId() }),
      removeWidget: (id) => {
        dispatch({ type: 'REMOVE', id });
        safeRemove(noteKey(id)); // side effect kept out of the pure reducer
      },
      reorder: (from, to) => dispatch({ type: 'REORDER', from, to }),
    }),
    [],
  );

  return (
    <DashboardActionsContext.Provider value={actions}>
      <DashboardStateContext.Provider value={state}>
        {children}
      </DashboardStateContext.Provider>
    </DashboardActionsContext.Provider>
  );
}

export function useDashboardState(): DashboardState {
  const ctx = useContext(DashboardStateContext);
  if (ctx === null) {
    throw new Error('useDashboardState must be used within a DashboardProvider');
  }
  return ctx;
}

export function useDashboardActions(): DashboardActions {
  const ctx = useContext(DashboardActionsContext);
  if (ctx === null) {
    throw new Error('useDashboardActions must be used within a DashboardProvider');
  }
  return ctx;
}
