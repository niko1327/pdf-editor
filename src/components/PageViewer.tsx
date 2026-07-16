import { useEffect, useRef } from 'react';
import { useDocStore } from '../store/documentStore';
import { PageCanvas } from './PageCanvas';
import './PageViewer.css';

export function PageViewer() {
  const pages = useDocStore((s) => s.pages);
  const setActivePage = useDocStore((s) => s.setActivePage);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const ratios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.pageId;
          if (id) ratios.set(id, entry.intersectionRatio);
        }
        let bestId: string | null = null;
        let best = 0;
        for (const [id, ratio] of ratios) {
          if (ratio > best) {
            best = ratio;
            bestId = id;
          }
        }
        if (bestId) setActivePage(bestId);
      },
      { root, threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    const els = root.querySelectorAll('[data-page-id]');
    for (const el of els) observer.observe(el);
    return () => observer.disconnect();
  }, [pages, setActivePage]);

  return (
    <main className="viewer">
      <div className="viewer__scroll" ref={scrollRef}>
        <div className="viewer__pages">
          {pages.map((meta, index) => (
            <PageCanvas key={meta.id} meta={meta} index={index} />
          ))}
        </div>
      </div>
    </main>
  );
}
