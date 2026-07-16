import { useEffect, useRef, useState } from 'react';

/** True while the element is within `rootMargin` of the viewport. Used to gate expensive
 * pdf.js rendering so only nearby pages are ever rasterized. */
export function useInView<T extends HTMLElement>(rootMargin = '1000px 0px') {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setInView(entry.isIntersecting);
      },
      { rootMargin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [rootMargin]);

  return { ref, inView };
}
