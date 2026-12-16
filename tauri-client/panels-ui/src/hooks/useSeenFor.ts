import { useEffect, useRef } from 'react';

/**
 * Calls `onSeen` once the element has stayed in view for `ms`, and returns the ref to put on it. Scrolling it out of
 * view first cancels the wait, so a glance does not count. Quiet while `active` is false (nothing is watched).
 */
export function useSeenFor<T extends Element>(onSeen: () => void, ms: number, active = true) {
  const ref = useRef<T>(null);
  const latest = useRef(onSeen);
  latest.current = onSeen;
  useEffect(() => {
    const el = ref.current;
    if (!active || !el || typeof IntersectionObserver === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const inView = entries.some((e) => e.isIntersecting);
        clearTimeout(timer);
        timer = inView ? setTimeout(() => latest.current(), ms) : undefined;
      },
      { threshold: 0.5 },
    );
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [active, ms]);
  return ref;
}
