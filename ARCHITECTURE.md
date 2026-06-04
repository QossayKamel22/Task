# ARCHITECTURE.md
## Draggable Widget Dashboard — Technical Design & Architecture

> Architecture document for the client-only React widget dashboard. It is kept in sync with the code in `src/`; requirement IDs (`FR-*`, `NFR-*`, `C-*`, `UI-*`) referenced here are mirrored in the source comments. The three questions the assessment asks are answered in **§10**.

**One-line architecture:** A client-only React SPA where **layout (identity + order)**, **per-note content**, and **live clock time** are deliberately kept in *three separate state owners*, so a clock tick or a keystroke can never re-render an unrelated widget.

---

## 1. Architectural Principles

The whole design follows one rule: **state lives at the lowest level that needs it, and high-frequency state never sits above low-frequency state.** Memoization, persistence layering, and cleanup all follow from that.

Clean Architecture, adapted to a frontend with no backend — dependencies point inward:

```
┌──────────────────────────────────────────────────────────────┐
│  Frameworks & Drivers   React • Vite • @dnd-kit • localStorage │  ← swappable details
│  ┌────────────────────────────────────────────────────────┐   │
│  │  Interface Adapters                                     │   │
│  │  components/* (presentation)   persistence/storage.ts   │   │  ← translate in/out
│  │  ┌──────────────────────────────────────────────────┐  │   │
│  │  │  Application logic                               │  │   │
│  │  │  state/dashboardReducer.ts (pure transitions)    │  │   │  ← use cases
│  │  │  ┌────────────────────────────────────────────┐  │  │   │
│  │  │  │  Domain                                     │  │  │   │
│  │  │  │  types.ts  (Widget, DashboardState)         │  │  │   │  ← stable core
│  │  │  └────────────────────────────────────────────┘  │  │   │
│  │  └──────────────────────────────────────────────────┘  │   │
│  └────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────┘
   The reducer knows nothing about localStorage or React; the storage
   adapter knows nothing about components; components know nothing about
   JSON serialization. The reducer even inlines its own `arrayMove` so the
   use-case layer has *zero* dependency on the @dnd-kit driver.
```

**Why this matters here (NFR-6, separation of concerns):** the pure reducer can be reasoned about and unit-tested without a DOM; the storage adapter is the *only* file that touches `localStorage`; presentation components never serialize or `JSON.parse`. One reason to change per module.

---

## 2. Folder Structure

```
src/
  main.tsx                      # React root (StrictMode) + #root guard
  App.tsx                       # composition root: provider + two-region layout
  types.ts                      # DOMAIN: WidgetType, Widget, DashboardState, EMPTY_DASHBOARD

  state/
    dashboardReducer.ts         # USE CASES: pure, immutable transitions (+ inlined arrayMove)
    DashboardContext.tsx        # provider + persistence wiring; two contexts (state / actions)

  persistence/
    keys.ts                     # single source of truth for storage keys (+ schema version)
    storage.ts                  # ADAPTER: the only module that touches localStorage

  hooks/
    useInterval.ts              # interval with guaranteed cleanup, no stale closures
    useDebouncedCallback.ts     # debounce with call/flush/cancel + configurable unmount behavior

  components/
    Sidebar.tsx                 # "Add Clock" / "Add Note" (actions-only consumer)
    Dashboard.tsx               # DndContext + SortableContext; owns remove-confirm flow
    WidgetCard.tsx              # memoized sortable shell: drag handle + Remove
    ConfirmDialog.tsx           # remove-confirmation dialog (Escape / backdrop cancel)
    widgets/
      index.ts                  # barrel re-export
      ClockWidget.tsx           # owns its interval + local time state
      NoteWidget.tsx            # owns local text + debounced autosave

  styles/
    tokens.css                  # design tokens
    index.css                   # plain CSS only (C-4)
```

One component per file, hooks prefixed `use*`, and the persistence boundary isolated in its own folder.

---

## 3. Domain Model & State Shape (the heart of the design)

> Satisfies **NFR-3** (immutability, separation) and is the answer to "preserve settings on reorder" (§10.1).

```ts
// types.ts
export type WidgetType = 'clock' | 'note';

// A widget node carries ONLY identity + type. No time. No note text.
export interface Widget {
  id: string;            // crypto.randomUUID() — stable across reorder + reload (FR-4)
  type: WidgetType;
}

export interface DashboardState {
  order: string[];                  // widget ids, in display order
  widgets: Record<string, Widget>;  // id -> { id, type } (normalized)
}

export const EMPTY_DASHBOARD: DashboardState = { order: [], widgets: {} };
```

### The three independent state owners

| State | Owner | Mutation frequency | Persisted as |
|-------|-------|--------------------|--------------|
| **Layout** — which widgets exist + their order | `DashboardContext` (one reducer) | low: add / remove / reorder | `dashboard:layout:v1` (JSON) |
| **Note content** — text per note | each `NoteWidget` (local) | high: per keystroke | `dashboard:note:<id>` (raw string) |
| **Time** — current second | each `ClockWidget` (local) | very high: every 1s | not persisted (derived from `Date`) |

This split is the entire performance strategy. Because content and time live *below* the layout in the tree — owned by leaf widgets, not the parent — a keystroke or a tick is a leaf-local `setState`. It cannot bubble up, so it cannot ripple down into siblings.

```
        DashboardContext (layout: order + widgets)        ← changes rarely
                          │
                     Dashboard (maps order → cards)
              ┌───────────┼───────────┐
        WidgetCard    WidgetCard    WidgetCard            ← React.memo
           │             │             │
       ClockWidget   NoteWidget    NoteWidget
       (own time)   (own text)    (own text)             ← high-freq state lives HERE
```

---

## 4. State Transitions (use cases)

All transitions are pure and immutable (**NFR-3**). No `push`, no in-place edits on `state`. The reducer **inlines `arrayMove`** rather than importing it from `@dnd-kit`, so the use-case layer keeps zero dependency on the DnD driver (dependencies point inward, §1).

```ts
// state/dashboardReducer.ts
type DashboardAction =
  | { type: 'ADD'; widgetType: WidgetType; id: string }
  | { type: 'REMOVE'; id: string }
  | { type: 'REORDER'; from: number; to: number };

function arrayMove<T>(array: readonly T[], from: number, to: number): T[] {
  const next = array.slice();
  const moved = next.splice(from, 1);
  next.splice(to, 0, ...moved);
  return next;
}

export function dashboardReducer(s: DashboardState, a: DashboardAction): DashboardState {
  switch (a.type) {
    case 'ADD':
      if (s.widgets[a.id]) return s;                       // uuid collision guard → no new ref
      return {
        order: [...s.order, a.id],
        widgets: { ...s.widgets, [a.id]: { id: a.id, type: a.widgetType } },
      };
    case 'REMOVE': {
      if (!s.widgets[a.id]) return s;                      // nothing to remove → no new ref
      const widgets = { ...s.widgets };
      delete widgets[a.id];                                // mutates the COPY, not state
      return { order: s.order.filter((x) => x !== a.id), widgets };
    }
    case 'REORDER': {
      const { from, to } = a;
      if (from === to || from < 0 || to < 0 ||
          from >= s.order.length || to >= s.order.length) return s;  // bounds / no-op guard
      return { ...s, order: arrayMove(s.order, from, to) };
    }
    default: {
      const _exhaustive: never = a;                        // new action ⇒ compile error
      return _exhaustive;
    }
  }
}
```

> **`REMOVE` deletes only the layout node.** The widget's persisted note text (`dashboard:note:<id>`) is cleaned up as a **side effect** in the context (FR-14), keeping the reducer pure and deterministic.
>
> Every no-op case returns the **same** `state` reference, so React's referential checks and the persistence effect don't fire on a meaningless dispatch.

---

## 5. Persistence Design (the I/O boundary)

> Satisfies **NFR-5** (error handling) and **FR-18…FR-22** (persist / restore / fail-safe). `localStorage` is treated as a hostile boundary: it can throw (Safari private mode / disabled storage), be full (quota exceeded), or hold corrupt JSON.

```ts
// persistence/keys.ts — single source of truth (no magic strings)
export const SCHEMA_VERSION = 1;
export const LAYOUT_KEY = `dashboard:layout:v${SCHEMA_VERSION}`;  // → 'dashboard:layout:v1'
export const noteKey = (id: string) => `dashboard:note:${id}`;   // per-note, scoped by id (FR-9)
```

```ts
// persistence/storage.ts — the ONLY module that touches localStorage
// JSON values (layout): get with an optional type-guard, set returns success.
export function safeGet<T>(key: string, fallback: T,
                           validate?: (v: unknown) => v is T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (validate && !validate(parsed)) return fallback;   // valid JSON, wrong shape → discard
    return parsed as T;
  } catch {
    return fallback;                                        // missing / corrupt / denied → fail safe
  }
}
export function safeSet(key: string, value: unknown): boolean { /* try/catch → boolean */ }

// Raw strings (note text is NOT JSON-wrapped): safeGetString / safeSetString.
// Cleanup: safeRemove(key) swallows errors.
```

**Shape validation (FR-22).** The layout is restored through `isDashboardState`, a structural type-guard that rejects *valid-JSON-but-wrong-shape* data (e.g. `order` not an array, a widget whose `type` is neither `'clock'` nor `'note'`, or a `widget.id` that disagrees with its key). Bad data fails safe to `EMPTY_DASHBOARD` instead of poisoning state downstream.

**Write strategy (FR-18, FR-19).** Layout is persisted in a `useEffect` on reducer state — but the effect **skips its first run** (an `isFirstRun` ref) so the value just loaded is not immediately rewritten. Note text is persisted by each `NoteWidget` via a **debounced** writer (FR-10), so we don't hit `localStorage` on every keystroke.

**Read strategy (restore, FR-20).** Layout is loaded once via the reducer's lazy initializer (`useReducer(reducer, undefined, initState)`). Each `NoteWidget` reads its own text on mount by id. A widget's content finds its way home purely by id — there is no central note map to keep in sync.

**ID generation.** `createId()` uses `crypto.randomUUID()` when available and falls back to a timestamp+random string in non-secure contexts where it is absent, so the app still functions over plain HTTP.

---

## 6. Data Flow (trace each user action)

```
ADD CLOCK / NOTE
  Sidebar click → actions.addWidget(type) → dispatch ADD(id = createId())
    → reducer returns new layout → context effect: safeSet(LAYOUT_KEY)
    → Dashboard re-renders (cheap) → new memoized WidgetCard mounts

EDIT NOTE
  textarea onChange → NoteWidget local setState(text) + persist.call(value)
    → debounced safeSetString(noteKey(id))     ← layout state UNTOUCHED
    → ONLY this NoteWidget re-renders            (NFR-1, FR-11)

CLOCK TICK
  useInterval(1s) → ClockWidget local setState(now)
    → ONLY this ClockWidget re-renders           (NFR-1, FR-6)
    → no parent state changed → no sibling render

REORDER (drag + drop)
  dnd-kit onDragEnd → order.indexOf(active/over) → dispatch REORDER(from, to)
    → arrayMove(order) → context effect: safeSet(LAYOUT_KEY)
    → Dashboard re-renders; cards keyed by id stay MOUNTED (content preserved)

REMOVE
  card Remove → Dashboard sets pendingId → ConfirmDialog opens
    → confirm → dispatch REMOVE(id) + safeRemove(noteKey(id))   (FR-14)
    → cancel / Escape / backdrop → no-op                         (FR-15)

PAGE LOAD
  reducer lazy-init ← safeGet(LAYOUT_KEY, EMPTY_DASHBOARD, isDashboardState)  (FR-20/21/22)
  each NoteWidget mount ← safeGetString(noteKey(id), '')
```

---

## 7. Render-Isolation Strategy (deep dive)

> The single most-evaluated requirement (**NFR-1 / FR-6**). Four mechanisms compound:

**1. Don't lift high-frequency state.** Time and note text are owned by leaf widgets. The parent has no per-second or per-keystroke state, so it simply never re-renders on those events. This is ~90% of the solution — memoization can't save you if the time lives in the parent.

**2. Split the context in two.** `DashboardContext` exposes **two** contexts: a `State` context (the layout) and an `Actions` context (the stable `addWidget`/`removeWidget`/`reorder`, built once via `useMemo([])` because `dispatch` is stable). The `Sidebar` subscribes to **actions only**, so it never re-renders when the layout changes — only true layout consumers subscribe to state.

**3. Memoize the boundary.** `WidgetCard` is `React.memo`'d. When the layout *does* change (add/remove/reorder), unaffected cards skip re-render because their props are referentially stable.

**4. Keep props referentially stable.** A card receives only `id` (primitive), `type` (primitive), and `onRequestRemove` (a single `useCallback` defined once in `Dashboard`, taking `id` as an argument — *not* a new closure per card per render). The card renders its widget **by `type`** rather than via `children`, so a parent re-render doesn't hand it a fresh child element that would defeat `memo`. dnd-kit's per-item `useSortable` handles drag transforms internally without prop churn.

```ts
// Dashboard.tsx — stable handlers; pendingId read via functional updater, not closure
const requestRemove = useCallback((id: string) => setPendingId(id), []);
const confirmRemove = useCallback(() => {
  setPendingId((current) => { if (current) removeWidget(current); return null; });
}, [removeWidget]);
```

**Verification (D-2):** record a React DevTools Profiler session across several ticks. Pass condition: only `ClockWidget` fibers commit; `Dashboard`, `WidgetCard`, and `NoteWidget` show no commits. If a sibling lights up, mechanism #1 was violated (time leaked into shared state) — fix that before anything else.

---

## 8. Side-Effect Lifecycle (cleanup discipline)

> Satisfies **NFR-4 / FR-7**. Every effect that starts something tears it down — and a scheduled write can never fire after its component is gone.

```ts
// hooks/useInterval.ts — interval that always cleans up and never goes stale
export function useInterval(cb: () => void, ms: number) {
  const saved = useRef(cb);
  useEffect(() => { saved.current = cb; }, [cb]);     // latest cb without resubscribe
  useEffect(() => {
    const id = setInterval(() => saved.current(), ms);
    return () => clearInterval(id);                    // cleanup on unmount (FR-7)
  }, [ms]);
}
```

- **Clock:** the interval is cleared on removal/unmount — no post-removal ticks, no timer leaks.
- **Note autosave:** `useDebouncedCallback` exposes `call` / `flush` / `cancel`. On unmount it **always clears the pending timer**, so no write can fire after the widget is gone. Whether it *flushes the last value first* is controlled by `flushOnUnmount`.

  **`NoteWidget` opts OUT of flush-on-unmount (`flushOnUnmount: false`).** A `NoteWidget` only ever unmounts when it is being **removed** — flushing on that unmount would re-persist the note the user just deleted (the "note-removal persistence race" this design specifically avoids, FR-14). Instead, the final edit is protected by `visibilitychange` / `pagehide` listeners that flush pending text when the **tab** is hidden or closed mid-debounce. Removal deletes; tab-close persists; the two no longer collide.

---

## 9. Component Responsibilities & Memoization Map

| Component | Responsibility (one reason to change) | Re-renders when | Memoized |
|-----------|----------------------------------------|-----------------|----------|
| `App` | Compose provider + two-region layout | almost never | — |
| `DashboardProvider` | Own layout, persist it, expose actions | layout changes | — |
| `Sidebar` | Two add buttons | never (actions-only consumer) | `memo` |
| `Dashboard` | Render `order` as sortable cards; own remove-confirm flow | layout / dialog open-close | — |
| `WidgetCard` | Sortable shell, drag handle, Remove | its own layout slot changes | **`memo`** |
| `ClockWidget` | Show + tick time (local) | every 1s (itself only) | `memo` |
| `NoteWidget` | Edit + autosave text (local) | its own keystrokes only | `memo` |
| `ConfirmDialog` | Confirm / cancel removal | open / close | `memo` |

**Accessibility woven in:** a `KeyboardSensor` + `sortableKeyboardCoordinates` make reordering operable without a mouse; the `PointerSensor` uses a 4px activation distance so a click/edit never accidentally starts a drag; drag listeners are bound to the handle only; `ConfirmDialog` is a labelled `role="dialog"` with `aria-modal`, Escape-to-cancel, and focus on the confirm button.

---

## 10. Required Answers

### 10.1 How did you structure state to preserve settings on reorder?
Layout state is split into **`order: string[]`** (just ids) and **`widgets: Record<id, {id, type}>`** (identity only). Note content is **not** in this structure — it is owned by each `NoteWidget` locally and persisted under its own key `dashboard:note:<id>`. Reordering calls `arrayMove` on the **`order` array only**; it never touches widget identity or content. Because every list item is keyed by its stable `id`, React keeps the same component **instances** mounted across a reorder (no remount), so even in-component textarea state survives. Content rides along by id; order is just a permutation of pointers.

### 10.2 How did you prevent the Clock from re-rendering other widgets?
Compounding mechanisms, with one decisive: (1) **Time never enters shared/parent state** — each `ClockWidget` owns its own `setInterval` and local `now`, so a tick is a leaf-local `setState` confined to that one fiber; the parent has no per-second state and never re-renders. (2) The context is **split into state vs. actions**, so dispatch-only consumers (the Sidebar) don't re-render on layout change. (3) Cards are wrapped in **`React.memo`**. (4) Their props are **referentially stable** — primitive `id`/`type` and one `useCallback`'d remove handler. Mechanism (1) is the one that matters; the rest are backstops. Proven via the DevTools Profiler showing only `ClockWidget` committing on a tick.

### 10.3 What would you improve with 30 more minutes?
1. **Cross-tab sync** — move the store to `useSyncExternalStore` over a `storage`-event subscription so two open tabs stay consistent.
2. **Storage-version migration** — keys are already namespaced (`dashboard:layout:v1`), so a future shape change won't *collide* with old data; the remaining step is an explicit migration that *transforms* a previous version's data instead of leaving it on the fail-safe-discard path.
3. **User-facing storage errors** — `safeSet` already returns a boolean; surface a non-blocking toast when it returns `false` (quota/denied) instead of degrading silently.
4. **Tests** — unit-test the pure reducer (incl. the no-op/guard branches) and the storage adapter's corrupt-JSON / wrong-shape / quota paths (highest value-per-minute), plus a Profiler-driven regression guard for render isolation.
5. **Drag polish** — a `DragOverlay` with a subtle lift and `prefers-reduced-motion` handling.

> **Folded into the build (beyond the minimum):** keyboard-operable reordering, version-namespaced storage keys, a structural type-guard on restore that rejects valid-JSON-but-wrong-shape data (not just unparseable JSON), a reducer that inlines its own `arrayMove` to stay independent of the DnD driver, and debounced autosave that flushes on `pagehide`/`visibilitychange` while deliberately **not** flushing on removal — so a deleted note can't resurrect itself.

---

## 11. Architecture Decision Records (ADRs)

| ADR | Decision | Rejected alternative | Rationale |
|-----|----------|----------------------|-----------|
| ADR-1 | Time lives **inside** each Clock | Lift `now` to a parent/context tick | A parent tick re-renders the whole list every second — exactly the failure NFR-1 forbids. |
| ADR-2 | Note text owned by the Note + persisted per id | Store all note text in central layout state | Central text turns every keystroke into a list-state update → sibling re-renders + churny persistence. |
| ADR-3 | `order: string[]` + `widgets: Record<id,_>` | Single `Widget[]` array with content inline | Normalized shape makes reorder a pure id permutation and decouples content from position. |
| ADR-4 | All `localStorage` behind `storage.ts` | Inline `localStorage` calls in components | One boundary to wrap in try/catch (NFR-5) and one place to swap the backend later. |
| ADR-5 | `useReducer` + **two** Contexts (state / actions) | Single context, or Redux / Zustand | Three actions, no async ⇒ a reducer suffices; splitting state from actions keeps dispatch-only consumers render-isolated without a store library. |
| ADR-6 | Debounced note autosave, **no flush on removal** | Flush on every unmount, or write per keystroke | Avoids hammering `localStorage`; flushing on a removal unmount would re-persist a just-deleted note. Tab-close is covered by `pagehide`/`visibilitychange` instead (FR-14, NFR-4). |
| ADR-7 | Reducer inlines `arrayMove` | Import `arrayMove` from `@dnd-kit/sortable` | Keeps the use-case layer free of any DnD-driver dependency; the driver stays a swappable detail. |

---

## 12. Risks & Trade-offs

- **Highest risk:** accidentally lifting time/text into shared state — it silently passes type-check but fails the Profiler. Mitigation: the Profiler check is a gate *before* any polish.
- **Trade-off (ADR-5):** Context dispatch is fine at this scale; if widget count grew into the hundreds with frequent layout churn, a selector-based store (Zustand) would further reduce provider-driven renders. Not designing for that scale now (anti-pattern: premature scale).
- **Persistence is best-effort:** on quota/denied storage the app runs in-memory and loses data on refresh — an accepted degradation, surfaced to the user only with the 30-min toast improvement (§10.3).

---

## 13. Build & Run

```bash
npm install
npm run dev          # Vite dev server
npm run build        # tsc -b (strict) + vite build — must pass with zero type errors (NFR-7)
npm run preview      # serve the production build locally
npm run typecheck    # tsc -b --noEmit
```

**Toolchain:** React 18 + Vite 5 + TypeScript 5 (strict). `tsconfig.app.json` enables `strict` plus `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `noImplicitOverride` — no `any` escape hatches (C-6 / NFR-7). Styling is plain CSS only (C-4). The app mounts in `StrictMode`, and `main.tsx` throws if `#root` is missing rather than failing silently.
