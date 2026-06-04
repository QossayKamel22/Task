import { memo, useState } from 'react';
import { useInterval } from '../../hooks/useInterval';

/**
 * Clock (FR-5..FR-7). Time lives HERE, as leaf-local state — never in a
 * parent or context. A tick is a `setState` confined to this fiber, so it
 * re-renders ONLY this Clock; siblings and the list are untouched (NFR-1).
 * The interval is cleared on unmount by useInterval (NFR-4 / FR-7).
 */
export const ClockWidget = memo(function ClockWidget() {
  const [now, setNow] = useState<Date>(() => new Date());
  useInterval(() => setNow(new Date()), 1000);

  const time = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const date = now.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="clock">
      <time className="clock__time" dateTime={now.toISOString()}>
        {time}
      </time>
      <span className="clock__date">{date}</span>
    </div>
  );
});
