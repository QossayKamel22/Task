# Software Requirements Specification (SRS)
## Draggable Widget Dashboard

| Field | Value |
|-------|-------|
| Document type | Software Requirements Specification |
| Project | Senior React Technical Assessment |
| Version | 1.0 |
| Status | Baseline |
| Time budget | 2 hours (strict) |
| Primary evaluation axis | Architecture decisions over UI polish |

---

## 1. Introduction

### 1.1 Purpose
This document specifies the functional and non-functional requirements for a **Draggable Widget Dashboard**: a single-page React application that lets a user compose a dashboard from reorderable widgets, where both the layout and per-widget content survive a full page refresh. It is the authoritative reference for implementation, self-review, and acceptance.

### 1.2 Scope
The application is a **client-only** SPA. There is no backend, no authentication, and no network API. All state is held in memory during a session and mirrored to `localStorage` for durability. Two widget types are supported: a **Clock** (live, self-updating) and a **Note** (user-editable text). The user adds, reorders, and removes widgets; the dashboard reconstructs itself identically on reload.

The defining engineering constraint: **the Clock's per-second tick must not re-render any other widget.** This isolation requirement, not visual design, is the core of what the deliverable is judged on.

### 1.3 Definitions, Acronyms, Abbreviations
| Term | Meaning |
|------|---------|
| Widget | A self-contained card on the dashboard; either a Clock or a Note. |
| Clock widget | A widget that displays the current time and updates once per second. |
| Note widget | A widget containing an editable `textarea` whose content persists. |
| Sidebar | The control panel holding the "Add Clock" / "Add Note" actions. |
| Reorder | Changing widget position via drag-and-drop. |
| Persistence | Writing state to `localStorage` and restoring it on load. |
| Re-render isolation | A state change in one widget not triggering renders in siblings. |
| DnD | Drag and drop. |
| SRS | Software Requirements Specification (this document). |

### 1.4 References
- React 18 documentation — concurrent rendering, `memo`, `useRef`, `useSyncExternalStore`.
- `@dnd-kit/sortable` — pre-approved drag-and-drop library.
- Vite — build tool and dev server.
- Web Storage API (`localStorage`) — persistence layer.
- TypeScript `strict` compiler mode.

### 1.5 Constraints summary
Hard time limit of **2 hours**. Correctness and architecture take priority over completeness of polish. Requirements marked **MUST** are mandatory for acceptance; those marked **SHOULD** are quality expectations; **OUT OF SCOPE** items must not consume time.

---

## 2. Overall Description

### 2.1 Product Perspective
A standalone, self-contained frontend artifact. It depends on no server and ships as static assets. The persistence boundary is the browser's `localStorage`; this is the only "external system," and it is treated as an unreliable I/O boundary (may throw, may be full, may contain corrupt data).

```
┌────────────────────────────────────────────────┐
│  Browser (single page)                          │
│                                                 │
│  ┌──────────┐   ┌───────────────────────────┐   │
│  │ Sidebar  │   │ Dashboard (sortable list) │   │
│  │ Add Clock│   │  ┌─────┐ ┌─────┐ ┌─────┐   │   │
│  │ Add Note │   │  │Clock│ │Note │ │Note │   │   │
│  └──────────┘   │  └─────┘ └─────┘ └─────┘   │   │
│        │        └───────────────────────────┘   │
│        ▼                    │                    │
│  ┌──────────────────────────▼──────────────┐    │
│  │ State container (widget list + order)    │    │
│  └──────────────────────────┬──────────────┘    │
│                             ▼                    │
│                  ┌────────────────────┐          │
│                  │   localStorage     │  ← boundary (may fail)
│                  └────────────────────┘          │
└────────────────────────────────────────────────┘
```

### 2.2 Product Functions (summary)
1. Add a Clock or Note widget from the sidebar.
2. Display each widget as a card with a Remove control.
3. Confirm before removing a widget.
4. Reorder widgets by drag-and-drop.
5. Edit Note content; auto-save it per widget.
6. Persist the full dashboard (widget set, order, note content).
7. Restore the full dashboard on refresh.
8. Tick the Clock every second **in isolation**.

### 2.3 User Characteristics
A single anonymous user per browser. No roles, no permissions, no multi-user concerns. Assumes a desktop browser with `localStorage` available.

### 2.4 Constraints (mandatory tech stack)
| # | Constraint | Rule |
|---|-----------|------|
| C-1 | Framework | React 18+ (MUST). |
| C-2 | Build tool | Vite (MUST). |
| C-3 | Drag-and-drop | `@dnd-kit/sortable` only (MUST). No other DnD library. |
| C-4 | Styling | Plain CSS only (MUST). **No** MUI, Chakra, Ant Design, or Tailwind. |
| C-5 | Persistence | `localStorage` (MUST). No IndexedDB, no backend. |
| C-6 | Typing | TypeScript with `strict: true` (MUST). No `any` to bypass strictness. |

### 2.5 Assumptions and Dependencies
- `localStorage` is available; if access throws (private mode, quota), the app degrades gracefully and stays usable in-memory.
- A single browser tab is the expected usage; cross-tab synchronization is **not** required.
- Modern evergreen browser supporting React 18 and the DnD library.

---

## 3. Functional Requirements

> Convention: each requirement is testable and uniquely identified. "The system shall…" denotes a MUST unless tagged otherwise.

### 3.1 Widget creation
- **FR-1 (MUST)** — The system shall present a sidebar containing an **"Add Clock"** button and an **"Add Note"** button.
- **FR-2 (MUST)** — Activating "Add Clock" shall append a new Clock widget to the dashboard.
- **FR-3 (MUST)** — Activating "Add Note" shall append a new Note widget with empty content to the dashboard.
- **FR-4 (MUST)** — Each created widget shall receive a stable, unique identifier that persists across reorders and reloads (e.g. `crypto.randomUUID()`).

### 3.2 Clock widget
- **FR-5 (MUST)** — A Clock widget shall display the current time and update its display once per second.
- **FR-6 (MUST)** — The Clock's per-second update shall **not** cause any other widget (Clock or Note) to re-render. *(See NFR-1; this is the central evaluated behavior.)*
- **FR-7 (MUST)** — On unmount/removal, the Clock shall clear its interval/timer so no timer leaks or fires after removal. *(See NFR-4.)*

### 3.3 Note widget
- **FR-8 (MUST)** — A Note widget shall render an editable `textarea`.
- **FR-9 (MUST)** — Editing a Note's content shall auto-save that content to `localStorage`, scoped per widget (keyed by widget id). No explicit "Save" button is required.
- **FR-10 (SHOULD)** — Note auto-save should avoid writing on every keystroke where avoidable (e.g. debounced or batched), while still guaranteeing the latest content is persisted.
- **FR-11 (MUST)** — Editing one Note shall not re-render unrelated widgets.

### 3.4 Widget removal
- **FR-12 (MUST)** — Each widget shall display a **"Remove"** control.
- **FR-13 (MUST)** — Activating Remove shall open a **confirmation dialog** before any deletion occurs.
- **FR-14 (MUST)** — Confirming shall remove the widget from the dashboard and from persisted state (including its Note content, if any).
- **FR-15 (MUST)** — Cancelling shall leave the widget and its state unchanged.

### 3.5 Reordering
- **FR-16 (MUST)** — The user shall be able to reorder widgets via drag-and-drop using `@dnd-kit/sortable`.
- **FR-17 (MUST)** — Reordering shall preserve each widget's identity and content (a moved Note keeps its text; a moved Clock keeps ticking). Order is a property of the list, not of widget content.
- **FR-18 (MUST)** — The new order shall be persisted immediately after a successful drop.

### 3.6 Persistence and restoration
- **FR-19 (MUST)** — The system shall persist the complete dashboard state to `localStorage`: the set of widgets, their order, their types, and Note content.
- **FR-20 (MUST)** — On page load/refresh, the system shall restore the full dashboard identically: same widgets, same order, same Note content.
- **FR-21 (MUST)** — On load, if persisted data is missing, the app shall start from a valid empty (or default) dashboard without error.
- **FR-22 (MUST)** — On load, if persisted data is present but malformed/corrupt, the app shall fail safe (ignore the corrupt value, start clean) rather than crash. *(See NFR-5.)*

---

## 4. Non-Functional Requirements

### 4.1 Performance (the decisive requirement)
- **NFR-1 (MUST)** — **Render isolation:** a Clock tick shall re-render only that Clock. Siblings shall not re-render. This must be demonstrable in the React DevTools Profiler: a recorded session of clock ticks shows **only Clock components** highlighting/committing.
- **NFR-2 (SHOULD)** — Adding, removing, or reordering should not cause a full unrelated subtree to re-render beyond what the structural change requires.

### 4.2 State and data quality
- **NFR-3 (MUST)** — **State shape and immutability:** state updates shall be immutable (no in-place mutation of arrays/objects in state). The state shape shall separate concerns so that high-frequency data (the ticking time) is not stored in the same reactive node as the widget list. *(See §5.)*

### 4.3 Side-effect hygiene
- **NFR-4 (MUST)** — **Cleanup of side effects:** every `setInterval`/`setTimeout`/event listener/subscription shall be torn down in its effect's cleanup. No timer or listener shall survive widget removal or unmount.

### 4.4 Persistence robustness
- **NFR-5 (MUST)** — **localStorage error handling:** all reads/writes shall be wrapped so that exceptions (quota exceeded, access denied, `JSON.parse` failure) are caught and handled. A storage failure shall not crash the UI; the app remains usable in-memory.

### 4.5 Code organization
- **NFR-6 (MUST)** — **Separated concerns:** persistence logic, the timer/clock source, state management, and presentational widgets shall live in distinct modules/units. No widget component shall contain inline `localStorage.setItem` scattered through render logic; persistence is a dedicated layer.
- **NFR-7 (MUST)** — TypeScript `strict` shall pass with no type errors and without `any`-casts used to silence strictness.

### 4.6 Memoization
- **NFR-8 (MUST)** — **Memoization strategy:** widget components shall be wrapped to prevent re-render on unrelated parent updates (e.g. `React.memo` with stable props and stable callback references via `useCallback`). Props passed to memoized widgets shall be referentially stable across unrelated updates.

---

## 5. Data Model / Recommended State Shape

> The SRS prescribes *that* concerns be separated (NFR-3); this section records the recommended shape the implementation should satisfy. The key principle: **the ticking time is never stored in the widget-list state.**

```ts
type WidgetType = 'clock' | 'note';

interface WidgetBase {
  id: string;        // stable uuid, survives reorder + reload
  type: WidgetType;
}

// Note content is NOT stored inline in the list node that drives
// reorder; it is persisted per-widget so editing text never forces
// the list (and thus every card) to re-render.
type Widget = WidgetBase; // { id, type } only — minimal, stable

interface DashboardState {
  order: string[];                 // widget ids, in display order
  widgets: Record<string, Widget>; // id -> { id, type }
}
```

**Separation rules expressed by this shape:**
1. **List state** (`order` + `widgets`) changes only on add / remove / reorder — low frequency.
2. **Note content** is owned/persisted per widget id (e.g. its own storage key or a separate `notes` map read by the Note component), so a keystroke does not mutate the list state and does not re-render siblings.
3. **Time** is never in React state at the dashboard level. The Clock derives time from its own local source (interval inside the Clock component, or an external store the Clock alone subscribes to), so a tick touches only the Clock.

Persistence keys (illustrative):
```
dashboard:layout        -> JSON.stringify(DashboardState)
dashboard:note:<id>     -> raw note text for widget <id>
```

---

## 6. External Interface Requirements

### 6.1 User interface
- **UI-1 (MUST)** — Layout has two regions: a sidebar (add controls) and a dashboard area (widget cards).
- **UI-2 (MUST)** — Each widget renders as a card with: type-appropriate content, a drag handle/affordance, and a Remove control.
- **UI-3 (MUST)** — The remove confirmation is a visible dialog with confirm and cancel actions.
- **UI-4 (SHOULD)** — Styling is plain CSS, functional and legible. Visual beauty is explicitly **not** evaluated (see §9).

### 6.2 Software interfaces
- **SI-1** — `localStorage` (Web Storage API) is the sole persistence interface.
- **SI-2** — `@dnd-kit/sortable` provides the reorder interaction.

---

## 7. Deliverables and Submission

- **D-1 (MUST)** — A **GitHub repository** containing the complete, runnable project (`npm install && npm run dev`).
- **D-2 (MUST)** — A **screenshot of the React DevTools Profiler** demonstrating that during clock ticks, **only the Clock re-renders** (evidence for NFR-1).
- **D-3 (MUST)** — An **`ARCHITECTURE.md`** answering:
  1. How was state structured to **preserve settings on reorder**?
  2. How was the Clock prevented from **re-rendering other widgets**?
  3. What would be **improved with 30 more minutes**?

---

## 8. Acceptance Criteria / Verification Matrix

| ID | Requirement | Verification method | Pass condition |
|----|-------------|---------------------|----------------|
| AC-1 | FR-1…FR-4 | Manual | Both add buttons create the correct widget type with a unique id. |
| AC-2 | FR-5 | Manual | Clock display advances every second. |
| AC-3 | FR-6 / NFR-1 | DevTools Profiler | During ticks, only Clock components commit; siblings do not. |
| AC-4 | FR-7 / NFR-4 | Code + manual | Interval cleared on unmount; no post-removal ticks/leaks. |
| AC-5 | FR-8…FR-11 | Manual | Note edits persist per widget; editing one Note doesn't re-render others. |
| AC-6 | FR-12…FR-15 | Manual | Remove always confirms; confirm deletes, cancel preserves. |
| AC-7 | FR-16…FR-18 | Manual | DnD reorders; identity/content preserved; order persisted. |
| AC-8 | FR-19…FR-22 | Manual | Refresh restores widgets+order+notes; corrupt/missing data fails safe. |
| AC-9 | NFR-3 | Code review | Immutable updates; time/content separated from list state. |
| AC-10 | NFR-5 | Code review + manual | Storage ops wrapped in try/catch; failure doesn't crash UI. |
| AC-11 | NFR-6/NFR-7 | Code review + `tsc` | Concerns separated into modules; `strict` passes, no `any`. |
| AC-12 | D-1…D-3 | Inspection | Repo runs; profiler screenshot present; ARCHITECTURE.md answers all 3. |

---

## 9. Out of Scope (do not spend time)
- Visual design / CSS aesthetics beyond functional legibility.
- Responsive / mobile layout.
- Unit tests (nice-to-have, optional — not required for acceptance).
- Any edge cases beyond the described features (cross-tab sync, undo, widget settings panels, theming, accessibility audits, i18n, etc.).
- Backend, authentication, or networked persistence.

---

## 10. Evaluation Rubric → Requirement Traceability

| Evaluated criterion | Backed by |
|---------------------|-----------|
| State shape and immutability | NFR-3, §5 |
| Component memoization strategy | NFR-8, FR-6, FR-11 |
| Cleanup of side effects | NFR-4, FR-7 |
| localStorage error handling | NFR-5, FR-22 |
| Code organization (separated concerns) | NFR-6, NFR-7, §5 |

---

## 11. Time-Box Plan (advisory, 2h)
| Phase | Budget | Output |
|-------|--------|--------|
| Scaffold (Vite + TS strict + dnd-kit) | 15 min | Running shell, types, folders. |
| State + persistence layer | 25 min | Store, immutable reducers, storage module with try/catch. |
| Widgets (Clock isolated, Note autosave) | 35 min | Memoized widgets; clock tick isolation proven. |
| DnD reorder + persistence of order | 20 min | Sortable list, order persists. |
| Remove + confirm dialog | 10 min | Confirmation flow. |
| Profiler capture + ARCHITECTURE.md | 15 min | Screenshot + write-up (3 answers). |

> **Risk note:** NFR-1 (clock render isolation) is the requirement most likely to fail silently. Budget the Profiler check *before* polish — if siblings re-render on tick, the isolation/memoization design is wrong and must be fixed first.
