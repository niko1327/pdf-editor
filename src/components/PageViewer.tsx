import { useEffect, useRef } from 'react';
import { useDocStore } from '../store/documentStore';
import { PageCanvas } from './PageCanvas';
import { fitZoom, zoomTo } from '../lib/zoomFit';
import './PageViewer.css';

export function PageViewer() {
  const pages = useDocStore((s) => s.pages);
  const setActivePage = useDocStore((s) => s.setActivePage);
  const fileName = useDocStore((s) => s.fileName);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Open every document at "fit width" (capped so small pages don't balloon).
  useEffect(() => {
    if (!fileName) return;
    const z = fitZoom('width');
    if (z) useDocStore.getState().setZoom(Math.min(2, Math.round(z * 100) / 100));
    scrollRef.current?.scrollTo({ top: 0 });
    // Only on a new document, not on every page change.
  }, [fileName]);

  // Ctrl/Cmd + wheel (and trackpad pinch) zooms around the pointer instead of the browser page.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0015));
      zoomTo(useDocStore.getState().zoom * factor, { clientX: e.clientX, clientY: e.clientY });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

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
