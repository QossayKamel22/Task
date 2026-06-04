# Draggable Widget Dashboard

A client-only React SPA that composes a dashboard from reorderable **Clock** and **Note** widgets. Layout, order, and note content all survive a full page refresh via `localStorage`.

The defining engineering constraint — and the thing this project is judged on — is **render isolation**: a Clock's per-second tick must re-render *only that Clock*, never any sibling widget.

> Specs: [SRS.md](./SRS.md) (requirements) · [ARCHITECTURE.md](./ARCHITECTURE.md) (design + the three required answers).

---

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc -b (strict) + vite build — zero type errors
npm run preview    # serve the production build
npm run typecheck  # type-check only
```

Requires Node 18+ (developed on Node 22).

---

## How the core requirement is met

State is split across **three independent owners** so high-frequency updates can never ripple outward:

| State | Owner | Frequency | Persisted as |
|-------|-------|-----------|--------------|
| Layout (which widgets + order) | `DashboardContext` (one reducer) | low — add/remove/reorder | `dashboard:layout:v1` |
| Note text | each `NoteWidget` (local) | high — per keystroke | `dashboard:note:<id>` |
| Time | each `ClockWidget` (local) | very high — every 1s | not persisted |

Because time and text live in the **leaf** widgets, a tick or a keystroke is a leaf-local `setState` — it has nothing above it to re-render. `React.memo` on `WidgetCard` is the backstop for the *layout* changes (add/remove/reorder), kept effective by referentially stable props (`id`, `type`, and a `useCallback`'d remove handler). Full rationale in [ARCHITECTURE.md §3 and §7](./ARCHITECTURE.md).

---

## Verifying render isolation (the D-2 deliverable)

This needs a real browser + the React DevTools extension — it can't be captured headlessly.

1. `npm run dev` and open `http://localhost:5173`.
2. Add **two or three** widgets — mix Clocks and Notes.
3. Open React DevTools → **Profiler** tab → enable **"Highlight updates when components render"** (and/or click **Record**).
4. Watch for ~3 seconds without touching anything.

**Pass condition:** only `ClockWidget` fibers highlight/commit each second. `Dashboard`, `WidgetCard`, and `NoteWidget` must show **no** commits on tick. Capture that frame as the screenshot for D-2.

If a sibling lights up, the time has leaked into shared/parent state — fix that before anything else (it's the one failure mode the whole design exists to prevent).

---

## Feature map

- **Add / remove** Clock and Note widgets from the sidebar (FR-1–FR-4, FR-12).
- **Remove always confirms** via a dialog; cancel is a no-op (FR-13–FR-15).
- **Drag to reorder** via `@dnd-kit/sortable` — mouse *and* keyboard (grab the ⠿ handle); identity and content are preserved across a move (FR-16–FR-18).
- **Note autosave** is debounced and flushed on unmount / tab-hide, so the last edit is never lost (FR-9, FR-10, NFR-4).
- **Persistence is fail-safe**: missing, unparseable, or wrong-shape data all degrade to a clean empty dashboard rather than crashing; a storage failure leaves the app usable in memory (FR-21, FR-22, NFR-5).

---

## Tech & constraints

React 18 · Vite · TypeScript `strict` (no `any`) · `@dnd-kit/sortable` · plain CSS · `localStorage`. No backend, no auth, no UI framework — per [SRS §2.4](./SRS.md).

## Project structure

```
src/
  types.ts                      domain: Widget, DashboardState
  state/
    dashboardReducer.ts         pure, immutable layout transitions
    DashboardContext.tsx        provider + state/actions hooks + persistence
  persistence/
    keys.ts                     storage keys (single source of truth)
    storage.ts                  the ONLY module that touches localStorage
  hooks/
    useInterval.ts              interval with guaranteed cleanup
    useDebouncedCallback.ts     debounce + flush-on-unmount
  components/
    Sidebar.tsx  Dashboard.tsx  WidgetCard.tsx  ConfirmDialog.tsx
    widgets/ClockWidget.tsx  widgets/NoteWidget.tsx
  styles/                       plain CSS + design tokens
```
