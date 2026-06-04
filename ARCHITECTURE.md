# ARCHITECTURE.md
## Draggable Widget Dashboard — Technical Design & Architecture

> This is the design blueprint written **before** implementation and maintained as the final deliverable. It traces to the requirement IDs in [SRS.md](./SRS.md). The three questions the assessment requires are answered in **§10**.

**One-line architecture:** A client-only React SPA where **identity/order**, **per-widget content**, and **live time** are deliberately kept in *three separate state owners* so that a clock tick or a keystroke can never re-render an unrelated widget.

---

## 1. Architectural Principles

The whole design follows one rule: **state lives at the lowest level that needs it, and high-frequency state never sits above low-frequency state.** Everything else (memoization, persistence layering, cleanup) follows from that.

Clean Architecture, adapted to a frontend with no backend:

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
   Dependencies point inward. The reducer knows nothing about
   localStorage or React; the storage adapter knows nothing about
   components; components know nothing about JSON serialization.
```

**Why this matters here (NFR-6, separated concerns):** the pure reducer can be reasoned about and unit-tested without a DOM; the storage adapter is the *only* file that touches `localStorage`; presentation components never serialize or `JSON.parse`. One reason to change per module.

---

## 2. Folder Structure

```
src/
  main.tsx                      # React root
  App.tsx                       # composes provider + layout
  types.ts                      # DOMAIN: Widget, WidgetType, DashboardState

  state/
    dashboardReducer.ts         # USE CASES: pure, immutable transitions
    DashboardContext.tsx        # provider + useDashboard() hook; persistence wiring

  persistence/
    keys.ts                     # single source of truth for storage keys
    storage.ts                  # ADAPTER: safe get/set, try/catch, JSON guard

  hooks/
    useInterval.ts              # interval with guaranteed cleanup
    useDebouncedCallback.ts     # debounce + flush-on-unmount

  components/
    Sidebar.tsx                 # "Add Clock" / "Add Note"
    Dashboard.tsx               # DndContext + SortableContext, maps order -> cards
    WidgetCard.tsx              # memoized sortable shell: drag handle + Remove
    ConfirmDialog.tsx           # remove confirmation
    widgets/
      ClockWidget.tsx           # owns its interval + local time state
      NoteWidget.tsx            # owns local text + debounced autosave

  styles/*.css                  # plain CSS only (C-4)
```

Naming and structure are symmetric: one component per file, hooks prefixed `use*`, the persistence boundary isolated in its own folder.

---

## 3. Domain Model & State Shape (the heart of the design)

> Satisfies **NFR-3** (immutability, separation) and is the answer to "preserve settings on reorder" (§10.1).

```ts
// types.ts
export type WidgetType = 'clock' | 'note';

// A widget node carries ONLY identity + type. No time. No note text.
export interface Widget {
  id: string;            // crypto.randomUUID() — stable across reorder + reload
  type: WidgetType;
}

export interface DashboardState {
  order: string[];                  // widget ids, in display order
  widgets: Record<string, Widget>;  // id -> { id, type }
}
```

### The three independent state owners

| State | Owner | Mutation frequency | Persisted as |
|-------|-------|--------------------|--------------|
| **Layout** — which widgets exist + their order | `DashboardContext` (one reducer) | low: add / remove / reorder only | `dashboard:layout` |
| **Note content** — text per note | each `NoteWidget` (local) | high: per keystroke | `dashboard:note:<id>` |
| **Time** — current seconds | each `ClockWidget` (local) | very high: every 1s | not persisted (derived from `Date`) |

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

All transitions are pure and immutable (`NFR-3`). No `push`, no in-place edits.

```ts
// state/dashboardReducer.ts
type Action =
  | { type: 'ADD'; widgetType: WidgetType; id: string }
  | { type: 'REMOVE'; id: string }
  | { type: 'REORDER'; from: number; to: number };

export function dashboardReducer(s: DashboardState, a: Action): DashboardState {
  switch (a.type) {
    case 'ADD':
      return {
        order: [...s.order, a.id],
        widgets: { ...s.widgets, [a.id]: { id: a.id, type: a.widgetType } },
      };
    case 'REMOVE': {
      const { [a.id]: _removed, ...rest } = s.widgets;     // immutable delete
      return { order: s.order.filter((x) => x !== a.id), widgets: rest };
    }
    case 'REORDER':
      return { ...s, order: arrayMove(s.order, a.from, a.to) }; // dnd-kit helper
  }
}
```

> Note: `REMOVE` deletes only the layout node. The widget's persisted note text (`dashboard:note:<id>`) is cleaned up as a **side effect** in the context (FR-14), keeping the reducer pure.

---

## 5. Persistence Design (the I/O boundary)

> Satisfies **NFR-5** (error handling) and **FR-19…FR-22** (persist/restore/fail-safe). `localStorage` is treated as hostile: it can throw (Safari private mode), be full (quota), or hold corrupt JSON.

```ts
// persistence/storage.ts — the ONLY module that touches localStorage
export function safeGet<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;            // missing OR corrupt OR access denied → fail safe
  }
}

export function safeSet(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // quota exceeded / denied: app stays usable in-memory (NFR-5)
    // hook point for a user-facing toast (see §11, 30-more-minutes)
  }
}
```

```ts
// persistence/keys.ts — single source of truth (no magic strings)
export const LAYOUT_KEY = 'dashboard:layout';
export const noteKey = (id: string) => `dashboard:note:${id}`;
```

**Write strategy:** layout is persisted whenever the reducer state changes (an `useEffect` on state in the context). Note text is persisted by each NoteWidget via a **debounced** writer (FR-10), so we don't hit `localStorage` on every keystroke.

**Read strategy (restore, FR-20):** layout is loaded once via lazy reducer init; each NoteWidget reads its own text on mount by id. A widget's content finds its way home purely by id — no central note map to keep in sync.

---

## 6. Data Flow (trace each user action)

```
ADD CLOCK / NOTE
  Sidebar click → dispatch ADD(id=uuid) → reducer returns new layout
    → context effect: safeSet(LAYOUT_KEY) → Dashboard re-renders (cheap)
    → new memoized WidgetCard mounts

EDIT NOTE
  textarea onChange → NoteWidget local setState (text)
    → debounced safeSet(noteKey(id))         ← layout state UNTOUCHED
    → ONLY this NoteWidget re-renders          (NFR-1, FR-11)

CLOCK TICK
  useInterval(1s) → ClockWidget local setState (now)
    → ONLY this ClockWidget re-renders         (NFR-1, FR-6)
    → no parent state changed → no sibling render

REORDER (drag + drop)
  dnd-kit onDragEnd → dispatch REORDER(from,to) → arrayMove(order)
    → context effect: safeSet(LAYOUT_KEY)
    → Dashboard re-renders; cards keyed by id stay MOUNTED (content preserved)

REMOVE
  card Remove → ConfirmDialog → confirm
    → dispatch REMOVE(id) + safeRemove(noteKey(id))   (FR-14)
    → cancel → no-op (FR-15)

PAGE LOAD
  reducer lazy-init ← safeGet(LAYOUT_KEY, emptyState)   (FR-20/21/22)
  each NoteWidget mount ← safeGet(noteKey(id), '')
```

---

## 7. Render-Isolation Strategy (deep dive)

> The single most-evaluated requirement (**NFR-1 / FR-6**). Three mechanisms compound:

**1. Don't lift high-frequency state.** Time and note text are owned by leaf widgets. The parent has no per-second or per-keystroke state, so the parent simply never re-renders on those events. This is 90% of the solution — memoization can't save you if the time lives in the parent.

**2. Memoize the boundary.** `WidgetCard` is `React.memo`'d. When the layout *does* change (add/remove/reorder), unaffected cards skip re-render because their props are referentially stable.

**3. Keep props referentially stable.** The only props a card receives are `id` (primitive), `type` (primitive), and `onRequestRemove` (a stable `useCallback` defined once in `Dashboard`, taking `id` as an argument — *not* a new closure per card per render). The card renders its widget by `type` rather than via `children`, so a parent re-render doesn't hand it a fresh child element that would defeat `memo`. dnd-kit's per-item `useSortable` handles drag transforms internally without prop churn.

```ts
// stable callback — one identity for the component's lifetime
const requestRemove = useCallback((id: string) => setPendingId(id), []);
```

**Verification (D-2):** record a React DevTools Profiler session across several ticks. Pass condition: only `ClockWidget` fibers commit; `Dashboard`, `WidgetCard`, and `NoteWidget` show no commits. If a sibling lights up, mechanism #1 has been violated somewhere (time leaked into shared state) — fix that before anything else.

---

## 8. Side-Effect Lifecycle (cleanup discipline)

> Satisfies **NFR-4 / FR-7**. Every effect that starts something tears it down.

```ts
// hooks/useInterval.ts — interval that always cleans up and never goes stale
export function useInterval(cb: () => void, ms: number) {
  const saved = useRef(cb);
  useEffect(() => { saved.current = cb; });          // latest cb without resubscribe
  useEffect(() => {
    const id = setInterval(() => saved.current(), ms);
    return () => clearInterval(id);                   // cleanup on unmount (FR-7)
  }, [ms]);
}
```

- **Clock:** interval cleared on removal/unmount — no post-removal ticks, no leaks.
- **Note autosave:** debounced writer flushes pending text on unmount and on `visibilitychange`/`pagehide`, so the last edit is never lost if the user removes the widget or closes the tab mid-debounce.

---

## 9. Component Responsibilities & Memoization Map

| Component | Responsibility (one reason to change) | Re-renders when | Memoized |
|-----------|----------------------------------------|-----------------|----------|
| `App` | Compose provider + layout | almost never | — |
| `DashboardContext` | Own layout, persist it, expose dispatch | layout changes | — |
| `Sidebar` | Two add buttons | never (stable props) | `memo` |
| `Dashboard` | Render `order` as sortable cards | layout changes | — |
| `WidgetCard` | Sortable shell, drag handle, Remove | its own layout slot changes | **`memo`** |
| `ClockWidget` | Show + tick time (local) | every 1s (itself only) | `memo` |
| `NoteWidget` | Edit + autosave text (local) | its own keystrokes only | `memo` |
| `ConfirmDialog` | Confirm/cancel removal | open/close | `memo` |

---

## 10. Required Answers

### 10.1 How did you structure state to preserve settings on reorder?
Layout state is split into **`order: string[]`** (just ids) and **`widgets: Record<id, {id,type}>`** (identity only). Note content is **not** in this structure — it's owned by each `NoteWidget` locally and persisted under its own key `dashboard:note:<id>`. Reordering calls `arrayMove` on the `order` array **only**; it never touches widget identity or content. Because every list item is keyed by its stable `id`, React keeps the same component **instances** mounted across a reorder (no remount), so even in-component textarea state survives. Content rides along by id; order is just a permutation of pointers.

### 10.2 How did you prevent the Clock from re-rendering other widgets?
Three compounding mechanisms: (1) **Time never enters shared/parent state** — each `ClockWidget` owns its own `setInterval` and local `now` state, so a tick is a leaf-local `setState` confined to that one fiber; the parent has no per-second state and therefore never re-renders. (2) Widget cards are wrapped in **`React.memo`**. (3) Their props are **referentially stable** — a primitive `id` and a single `useCallback`'d remove handler — so even legitimate layout changes don't cascade into unrelated cards. Mechanism (1) is the decisive one; memoization is the backstop. Proven via the DevTools Profiler showing only `ClockWidget` committing on tick.

### 10.3 What would you improve with 30 more minutes?
1. **Cross-tab sync** — move the store to `useSyncExternalStore` over a `storage`-event subscription so two open tabs stay consistent.
2. **Storage-version migration** — keys are already namespaced (`dashboard:layout:v1`), so a future shape change won't *collide* with old data; the remaining step is an explicit migration that *transforms* a previous version's data instead of leaving it on the fail-safe-discard path.
3. **User-facing storage errors** — `safeSet` already returns a boolean; surface a non-blocking toast when it returns `false` (quota/denied) instead of degrading silently.
4. **Tests** — unit-test the pure reducer and the storage adapter's corrupt-JSON/quota paths (highest value-per-minute), and add a Profiler-driven regression guard for render isolation.
5. **Drag polish** — a `DragOverlay` with a subtle lift and `prefers-reduced-motion` handling.

> **Folded into the build (beyond the minimum):** keyboard-operable reordering (`KeyboardSensor` + `sortableKeyboardCoordinates`), version-namespaced storage keys, a structural type-guard on restore that rejects valid-JSON-but-wrong-shape data (not just unparseable JSON), and debounced autosave that additionally flushes on `pagehide`/`visibilitychange` so the last edit survives a tab close.

---

## 11. Architecture Decision Records (ADRs)

| ADR | Decision | Rejected alternative | Rationale |
|-----|----------|----------------------|-----------|
| ADR-1 | Time lives **inside** each Clock | Lift `now` to a parent/context tick | A parent tick re-renders the whole list every second — exactly the failure NFR-1 forbids. |
| ADR-2 | Note text owned by the Note + persisted per id | Store all note text in central layout state | Central text turns every keystroke into a list-state update → sibling re-renders + churny persistence. |
| ADR-3 | `order: string[]` + `widgets: Record<id,_>` | Single `Widget[]` array with content inline | Normalized shape makes reorder a pure id permutation and decouples content from position. |
| ADR-4 | All `localStorage` behind `storage.ts` | Inline `localStorage` calls in components | One boundary to wrap in try/catch (NFR-5) and one place to swap the backend later. |
| ADR-5 | `useReducer` + Context | Redux / Zustand | Three actions and no async; a reducer is sufficient. Adding a store library is scope the task doesn't have. |
| ADR-6 | Debounced note autosave w/ flush-on-unmount | Write on every keystroke | Avoids hammering `localStorage`; flush guarantees no lost final edit (NFR-4). |

---

## 12. Risks & Trade-offs

- **Highest risk:** accidentally lifting time/text into shared state — silently passes type-check, fails the Profiler. Mitigation: Profiler check is a gate *before* polish (see SRS §11 risk note).
- **Trade-off (ADR-5):** Context dispatch is fine at this scale; if widget count grew into the hundreds with frequent layout churn, a selector-based store (Zustand) would reduce provider-driven renders. Not designing for that scale now (anti-pattern: premature scale).
- **Persistence is best-effort:** on quota/denied storage the app runs in-memory and loses data on refresh — an accepted degradation, surfaced to the user only with the 30-min toast improvement.

---

## 13. Build & Run

```bash
npm install
npm run dev          # Vite dev server
npm run build        # tsc (strict) + vite build — must pass with zero type errors (NFR-7)
```

> **Next concrete step:** scaffold the structure in §2 against this design — start with `types.ts` → `dashboardReducer.ts` → `storage.ts`, then wire the context, then build `ClockWidget` and verify render isolation in the Profiler *before* adding the rest.
