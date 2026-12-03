import { useDocStore } from '../store/documentStore';

/** Zoom (CSS px per PDF pt) that fits the widest page, or the whole active page, in the viewer. */
export function fitZoom(mode: 'width' | 'page'): number | null {
  const scroller = document.querySelector<HTMLElement>('.viewer__scroll');
  const { pages, activePageId } = useDocStore.getState();
  if (!scroller || pages.length === 0) return null;
  const cs = getComputedStyle(scroller);
  const availW = scroller.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const availH = scroller.clientHeight - 48;
  const size = (p: (typeof pages)[number]) =>
    p.rotation === 90 || p.rotation === 270 ? { w: p.height, h: p.width } : { w: p.width, h: p.height };
  if (mode === 'width') {
    const widest = Math.max(...pages.map((p) => size(p).w));
    return availW / widest;
  }
  const page = pages.find((p) => p.id === activePageId) ?? pages[0];
  const s = size(page);
  return Math.min(availW / s.w, availH / s.h);
}

/** Applies a zoom while keeping the point under (clientX, clientY), or the viewer centre, still. */
export function zoomTo(next: number, anchor?: { clientX: number; clientY: number }) {
  const store = useDocStore.getState();
  const scroller = document.querySelector<HTMLElement>('.viewer__scroll');
  const prev = store.zoom;
  store.setZoom(next);
  const applied = useDocStore.getState().zoom;
  if (!scroller || applied === prev) return;
  const rect = scroller.getBoundingClientRect();
  const ax = anchor ? anchor.clientX - rect.left : scroller.clientWidth / 2;
  const ay = anchor ? anchor.clientY - rect.top : scroller.clientHeight / 2;
  const docX = scroller.scrollLeft + ax;
  const docY = scroller.scrollTop + ay;
  const k = applied / prev;
  requestAnimationFrame(() => {
    scroller.scrollLeft = docX * k - ax;
    scroller.scrollTop = docY * k - ay;
  });
}

export function zoomToFit(mode: 'width' | 'page') {
  const z = fitZoom(mode);
  if (z) zoomTo(Math.round(z * 100) / 100);
}
