import { useCallback, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useDashboardActions, useDashboardState } from '../state/DashboardContext';
import { WidgetCard } from './WidgetCard';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * Renders `order` as a sortable list and owns the remove-confirmation flow
 * (ARCHITECTURE.md §6). The remove handler is a stable `useCallback`, so the
 * memoized cards stay isolated; opening the dialog re-renders this component
 * but the cards skip (their props are unchanged).
 */
export function Dashboard() {
  const { order, widgets } = useDashboardState();
  const { reorder, removeWidget } = useDashboardActions();

  const [pendingId, setPendingId] = useState<string | null>(null);

  // Pointer needs a small drag distance so clicks/edits don't start a drag;
  // KeyboardSensor makes reordering operable without a mouse (a11y).
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const from = order.indexOf(String(active.id));
      const to = order.indexOf(String(over.id));
      if (from !== -1 && to !== -1) reorder(from, to);
    },
    [order, reorder],
  );

  // Stable across renders — pendingId is read via functional updater, not closure.
  const requestRemove = useCallback((id: string) => setPendingId(id), []);
  const cancelRemove = useCallback(() => setPendingId(null), []);
  const confirmRemove = useCallback(() => {
    setPendingId((current) => {
      if (current) removeWidget(current);
      return null;
    });
  }, [removeWidget]);

  const pendingType = pendingId ? widgets[pendingId]?.type : undefined;

  return (
    <section className="dashboard" aria-label="Widget dashboard">
      {order.length === 0 ? (
        <div className="empty">
          <p className="empty__title">No widgets yet</p>
          <p className="empty__hint">
            Add a Clock or a Note from the sidebar to get started.
          </p>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={order} strategy={verticalListSortingStrategy}>
            <ul className="dashboard__grid">
              {order.map((id) => {
                const widget = widgets[id];
                if (!widget) return null;
                return (
                  <WidgetCard
                    key={id}
                    id={id}
                    type={widget.type}
                    onRequestRemove={requestRemove}
                  />
                );
              })}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      <ConfirmDialog
        open={pendingId !== null}
        title={`Remove ${pendingType ?? 'widget'}?`}
        message="This permanently deletes the widget and its saved content. This cannot be undone."
        onConfirm={confirmRemove}
        onCancel={cancelRemove}
      />
    </section>
  );
}
