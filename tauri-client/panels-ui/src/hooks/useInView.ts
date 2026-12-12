import { useEffect, useRef, useState } from 'react';

/**
 * Whether an element has come near the screen (once true, it stays true), so a long list loads its pictures only as
 * they scroll into view (second review, 2026-12-12). Without IntersectionObserver everything counts as in view.
 */
export function useInView<T extends Element>(margin = '200px') {
  const ref = useRef<T | null>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin: margin },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen, margin]);
  return { ref, seen };
}
