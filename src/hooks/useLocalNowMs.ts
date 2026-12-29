import { useEffect, useState } from 'react';
import { getMsUntilNextLocalWeekBoundary } from '../domain/progress';

/**
 * Tracks current epoch ms and automatically refreshes at the next local Monday 00:00 boundary,
 * as well as on window focus and tab visibility changes.
 */
export function useLocalNowMs(): number {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let timerId: number | null = null;

    const schedule = () => {
      const current = Date.now();
      const delay = Math.min(getMsUntilNextLocalWeekBoundary(current), 2_147_483_647);
      timerId = window.setTimeout(() => {
        setNowMs(Date.now());
        schedule();
      }, delay);
    };

    const refresh = () => {
      setNowMs(Date.now());
      if (timerId !== null) window.clearTimeout(timerId);
      schedule();
    };

    schedule();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return nowMs;
}
