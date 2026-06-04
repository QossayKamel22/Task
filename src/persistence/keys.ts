/**
 * Single source of truth for localStorage keys (NFR-6) — no magic strings
 * scattered through the app. The schema version lets a future shape change
 * invalidate old data deliberately instead of crashing on it.
 */

export const SCHEMA_VERSION = 1;

/** The full dashboard layout (order + widgets). */
export const LAYOUT_KEY = `dashboard:layout:v${SCHEMA_VERSION}`;

/** Per-note text, scoped by widget id (FR-9). */
export const noteKey = (id: string): string => `dashboard:note:${id}`;
